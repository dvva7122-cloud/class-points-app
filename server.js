'use strict';

require('dotenv').config();

const express    = require('express');
const http       = require('http');
const bcrypt     = require('bcryptjs');
const jwt        = require('jsonwebtoken');
const rateLimit  = require('express-rate-limit');
const compression= require('compression');
const path       = require('path');
const db         = require('./database');

// ─── Kiểm tra biến môi trường bắt buộc ────────────────────────────────────
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('[FATAL] JWT_SECRET chưa được cấu hình hoặc quá ngắn (>= 32 ký tự).');
  process.exit(1);
}
if (!process.env.ADMIN_PASSWORD_HASH) {
  console.error('[FATAL] ADMIN_PASSWORD_HASH chưa được cấu hình. Chạy: npm run setup');
  process.exit(1);
}

const app  = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 3000;


// ─── Middleware chung ─────────────────────────────────────────────────────
// Bật nén Gzip/Brotli cho toàn bộ response (bỏ qua SSE để tránh bị proxy buffer làm trễ real-time)
app.use(compression({
  filter: (req, res) => {
    if (req.path === '/api/events') return false;
    return compression.filter(req, res);
  }
}));
app.use(express.json({ limit: '10mb' }));

// Cấu hình Cache-Control cho file tĩnh (tiết kiệm băng thông Render)
app.use(express.static(path.join(__dirname, 'public'), {
  maxAge: '14d',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    } else {
      res.setHeader('Cache-Control', 'public, max-age=1209600, immutable');
    }
  }
}));

// ─── Rate limiter: tối đa 5 lần thử/15 phút per IP ──────────────────────
const loginLimiter = rateLimit({
  windowMs : 15 * 60 * 1000,
  max      : 5,
  message  : { error: 'Quá nhiều lần thử đăng nhập. Vui lòng thử lại sau 15 phút.' },
  standardHeaders : true,
  legacyHeaders   : false,
});
// ─── Middleware: xác thực JWT Admin ──────────────────────────────────────
function requireAdmin(req, res, next) {
  const auth = req.headers['authorization'];
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Không có quyền truy cập.' });
  }
  const token = auth.slice(7);
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (decoded.role !== 'admin') {
      return res.status(403).json({ error: 'Không đủ quyền.' });
    }
    req.admin = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc token không hợp lệ.' });
  }
}

// ─── Helpers: làm sạch & kiểm tra đầu vào ────────────────────────────────
function sanitize(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();
}

function validateName(raw) {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim();
  if (clean.length === 0 || clean.length > 100) return null;
  return sanitize(clean);
}

function generateId(prefix = '') {
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function emptyGrades() {
  return {
    hk1: { hs1: [null, null, null, null], hs2: null, hs3: null },
    hk2: { hs1: [null, null, null, null], hs2: null, hs3: null }
  };
}

function validateGradeValue(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = parseFloat(v);
  if (isNaN(n) || n < 0 || n > 10) return null;
  return Math.round(n * 100) / 100; // tối đa 2 chữ số thập phân
}

function sanitizeGrades(raw) {
  const g = emptyGrades();
  if (!raw || typeof raw !== 'object') return g;
  for (const hk of ['hk1', 'hk2']) {
    if (raw[hk] && typeof raw[hk] === 'object') {
      if (Array.isArray(raw[hk].hs1)) {
        for (let i = 0; i < 4; i++) {
          g[hk].hs1[i] = validateGradeValue(raw[hk].hs1[i]);
        }
      }
      g[hk].hs2 = validateGradeValue(raw[hk].hs2);
      g[hk].hs3 = validateGradeValue(raw[hk].hs3);
    }
  }
  return g;
}

let clients = [];

function broadcast(data, excludeClientId = null) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  clients.forEach(client => {
    // Không gửi lại cho chính client vừa kích hoạt thao tác cộng điểm
    if (excludeClientId && client.clientId && client.clientId === excludeClientId) {
      return;
    }
    try {
      client.res.write(payload);
    } catch (_) {}
  });
}

// Phát số người đang online đến TẤT CẢ client (admin sẽ tự lọc hiển thị ở frontend)
function broadcastOnlineCount() {
  const payload = `data: ${JSON.stringify({ type: 'ONLINE_COUNT', count: clients.length })}\n\n`;
  clients.forEach(client => {
    try {
      client.res.write(payload);
    } catch (_) {}
  });
}

// Định kỳ gửi gói tin giữ kết nối (Heartbeat / Keep-alive) mỗi 20s
// Giúp tránh bị proxy Render / Nginx tự động ngắt kết nối khi không có hoạt động
setInterval(() => {
  clients.forEach(client => {
    try {
      client.res.write(':keepalive\n\n');
    } catch (_) {}
  });
}, 20000);

// Endpoint SSE phục vụ Real-time đồng bộ tức thì đa thiết bị
app.get('/api/events', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // Tắt buffer proxy trên Nginx/Cloud
  res.flushHeaders();
  
  // Gửi thông báo kết nối thành công ngay lập tức
  res.write(':connected\n\n');
  
  const queryClientId = req.query.clientId || null;
  const client = { id: Date.now() + Math.random(), clientId: queryClientId, res };
  clients.push(client);
  
  // Thông báo số người online mới cho tất cả (bao gồm client mới vừa kết nối)
  broadcastOnlineCount();

  // Khi kết nối bị đóng, xóa client khỏi mảng
  req.on('close', () => {
    clients = clients.filter(c => c.id !== client.id);
    // Cập nhật lại số người online sau khi client ngắt kết nối
    broadcastOnlineCount();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: XÁC THỰC
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/admin/login
app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const { password } = req.body;
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập mật khẩu.' });
  }

  const hash = process.env.ADMIN_PASSWORD_HASH;
  const match = await bcrypt.compare(password, hash);
  if (!match) {
    await new Promise(r => setTimeout(r, 500));
    return res.status(401).json({ error: 'Mật khẩu không đúng.' });
  }

  const token = jwt.sign({ role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '2h' });
  res.json({ token });
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: CÀI ĐẶT
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/settings  (public)
app.get('/api/settings', async (req, res) => {
  try {
    const settingsColl = db.getSettingsCollection();
    const s = await settingsColl.findOne({ _id: 'global' });
    res.json({
      title         : s ? (s.title          || '🍊COLLECTED') : '🍊COLLECTED',
      theme         : s ? (s.theme          || 'default')     : 'default',
      useFrames     : s ? (s.useFrames      || false)         : false,
      customBg      : s ? (s.customBg       || null)          : null,
      lockRedeemHk1 : s ? (s.lockRedeemHk1  || false)         : false,
      lockRedeemHk2 : s ? (s.lockRedeemHk2  || false)         : false,
    });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/settings  (admin only)
app.patch('/api/settings', requireAdmin, async (req, res) => {
  const update = {};

  if (req.body.title !== undefined) {
    const validTitle = validateName(req.body.title);
    if (!validTitle) return res.status(400).json({ error: 'Tiêu đề không hợp lệ.' });
    update.title = validTitle;
  }

  if (req.body.theme !== undefined) {
    const allowed = ['default', 'tet', 'christmas', 'halloween'];
    if (!allowed.includes(req.body.theme)) return res.status(400).json({ error: 'Theme không hợp lệ.' });
    update.theme = req.body.theme;
  }

  if (req.body.useFrames !== undefined) {
    update.useFrames = Boolean(req.body.useFrames);
  }

  if (req.body.lockRedeemHk1 !== undefined) {
    update.lockRedeemHk1 = Boolean(req.body.lockRedeemHk1);
  }

  if (req.body.lockRedeemHk2 !== undefined) {
    update.lockRedeemHk2 = Boolean(req.body.lockRedeemHk2);
  }

  if (req.body.customBg !== undefined) {
    // null = xoá ảnh nền, string = base64 data URL
    if (req.body.customBg !== null && typeof req.body.customBg !== 'string') {
      return res.status(400).json({ error: 'Ảnh nền không hợp lệ.' });
    }
    // Giới hạn kích thước ~3MB (base64)
    if (req.body.customBg && req.body.customBg.length > 4 * 1024 * 1024) {
      return res.status(400).json({ error: 'Ảnh quá lớn. Vui lòng dùng ảnh nhỏ hơn 3MB.' });
    }
    update.customBg = req.body.customBg;
  }

  if (Object.keys(update).length === 0) {
    return res.status(400).json({ error: 'Không có dữ liệu cần cập nhật.' });
  }

  try {
    const settingsColl = db.getSettingsCollection();
    await settingsColl.updateOne(
      { _id: 'global' },
      { $set: update },
      { upsert: true }
    );
    broadcast({ type: 'SETTINGS_CHANGED' });
    res.json({ success: true, ...update });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: LỚP HỌC
// ═══════════════════════════════════════════════════════════════════════════

// GET /api/classes  (public)
// ⚡ Loại bỏ imageUrl khỏi events & announcements để giảm băng thông
// Ảnh sẽ được tải riêng qua /api/classes/:classId/events/:eventId/image
app.get('/api/classes', async (req, res) => {
  try {
    const classesColl = db.getClassesCollection();
    const classes = await classesColl.find({}).sort({ order: 1, created_at: 1 }).toArray();
    
    const result = classes.map(c => {
      delete c._id;
      // Strip imageUrl từ events (chỉ giữ id, created_at, hasImage flag)
      if (Array.isArray(c.events)) {
        c.events = c.events.map(e => ({
          id: e.id,
          created_at: e.created_at,
          hasImage: !!(e.imageUrl)
        }));
      }
      // Strip imageUrl từ announcements (chỉ giữ metadata text)
      if (Array.isArray(c.announcements)) {
        c.announcements = c.announcements.map(a => ({
          id: a.id,
          content: a.content,
          createdAt: a.createdAt,
          hasImage: !!(a.imageUrl)
        }));
      }
      return c;
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// GET /api/classes/:classId/events/:eventId/image  (public) - Tải ảnh sự kiện riêng lẻ
app.get('/api/classes/:classId/events/:eventId/image', async (req, res) => {
  const { classId, eventId } = req.params;
  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { events: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    const evt = (cls.events || []).find(e => e.id === eventId);
    if (!evt || !evt.imageUrl) return res.status(404).json({ error: 'Không tìm thấy ảnh.' });
    res.json({ imageUrl: evt.imageUrl });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// GET /api/classes/:classId/announcements/:annId/image  (public) - Tải ảnh thông báo riêng lẻ
app.get('/api/classes/:classId/announcements/:annId/image', async (req, res) => {
  const { classId, annId } = req.params;
  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { announcements: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    const ann = (cls.announcements || []).find(a => a.id === annId);
    if (!ann || !ann.imageUrl) return res.status(404).json({ error: 'Không tìm thấy ảnh.' });
    res.json({ imageUrl: ann.imageUrl });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// POST /api/classes  (admin)
app.post('/api/classes', requireAdmin, async (req, res) => {
  const validName = validateName(req.body.name);
  if (!validName) return res.status(400).json({ error: 'Tên lớp không hợp lệ.' });

  try {
    const classesColl = db.getClassesCollection();
    // Get max order
    const lastClass = await classesColl.find({}).sort({ order: -1 }).limit(1).toArray();
    const newOrder = (lastClass.length > 0 && lastClass[0].order !== undefined) ? lastClass[0].order + 1 : 0;

    const newClass = { 
      id: generateId('c'), 
      name: validName, 
      created_at: Date.now(), 
      order: newOrder,
      students: [] 
    };

    await classesColl.insertOne(newClass);
    delete newClass._id;
    broadcast({ type: 'DATA_CHANGED' });
    res.status(201).json(newClass);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/:classId  (admin)
app.patch('/api/classes/:classId', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const updateData = {};
  
  if (req.body.name !== undefined) {
    const validName = validateName(req.body.name);
    if (!validName) return res.status(400).json({ error: 'Tên lớp không hợp lệ.' });
    updateData.name = validName;
  }
  
  if (req.body.isHidden !== undefined) {
    updateData.isHidden = !!req.body.isHidden;
  }
  
  if (req.body.gifUrl !== undefined) {
    updateData.gifUrl = req.body.gifUrl; // có thể là null (để xóa gif)
  }

  if (req.body.gifUrls !== undefined) {
    updateData.gifUrls = Array.isArray(req.body.gifUrls) ? req.body.gifUrls : [];
  }

  if (req.body.seatingChart !== undefined) {
    updateData.seatingChart = req.body.seatingChart;
  }

  if (Object.keys(updateData).length === 0) {
    return res.status(400).json({ error: 'Không có dữ liệu cập nhật.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.findOneAndUpdate(
      { id: classId },
      { $set: updateData },
      { returnDocument: 'after' }
    );

    if (!result) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    delete result._id;
    broadcast({ type: 'DATA_CHANGED' });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// DELETE /api/classes/:classId  (admin)
app.delete('/api/classes/:classId', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.deleteOne({ id: classId });
    if (result.deletedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/reorder (admin)
app.patch('/api/classes/reorder', requireAdmin, async (req, res) => {
  const { classIds } = req.body;
  if (!Array.isArray(classIds)) {
    return res.status(400).json({ error: 'Dữ liệu không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    // Bulk write to update order
    const bulkOps = classIds.map((id, index) => ({
      updateOne: {
        filter: { id: id },
        update: { $set: { order: index } }
      }
    }));

    if (bulkOps.length > 0) {
      await classesColl.bulkWrite(bulkOps);
      broadcast({ type: 'DATA_CHANGED' });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: HỌC SINH
// ═══════════════════════════════════════════════════════════════════════════

// PATCH /api/classes/:classId/students/reorder (admin) - Đổi thứ tự học sinh
app.patch('/api/classes/:classId/students/reorder', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { studentIds } = req.body;
  if (!Array.isArray(studentIds)) {
    return res.status(400).json({ error: 'Dữ liệu không hợp lệ.' });
  }
  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    // Sắp xếp lại mảng students theo thứ tự studentIds
    const studentMap = new Map(cls.students.map(s => [s.id, s]));
    const reordered = studentIds.map(id => studentMap.get(id)).filter(Boolean);
    // Thêm các học sinh không có trong studentIds vào cuối (nếu có)
    cls.students.forEach(s => { if (!studentIds.includes(s.id)) reordered.push(s); });

    await classesColl.updateOne({ id: classId }, { $set: { students: reordered } });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// POST /api/classes/:classId/students  (admin) - Thêm 1 học sinh
app.post('/api/classes/:classId/students', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const validName = validateName(req.body.name);
  if (!validName) return res.status(400).json({ error: 'Tên học sinh không hợp lệ.' });

  const dob = typeof req.body.dob === 'string' ? req.body.dob.trim() : null;
  const code = typeof req.body.code === 'string' ? req.body.code.trim() : null;

  try {
    const classesColl = db.getClassesCollection();
    const newStudent = { id: generateId('s'), name: validName, code: code, dob: dob, points: 0, streak: 0, created_at: Date.now() };

    // Tự động tạo passwordHash từ mã HS + ngày sinh (nếu có cả 2)
    if (code && dob) {
      const rawPassword = String(code).toLowerCase() + String(dob).trim().replace(/\//g, '');
      newStudent.passwordHash = await bcrypt.hash(rawPassword, 10);
    }
    
    const result = await classesColl.updateOne(
      { id: classId },
      { $push: { students: newStudent } }
    );

    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.status(201).json(newStudent);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// POST /api/classes/:classId/students/bulk  (admin) - Nhập hàng loạt từ Excel
app.post('/api/classes/:classId/students/bulk', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { students } = req.body;
  if (!Array.isArray(students) || students.length === 0) {
    return res.status(400).json({ error: 'Danh sách học sinh không hợp lệ.' });
  }
  if (students.length > 200) {
    return res.status(400).json({ error: 'Tối đa 200 học sinh mỗi lần nhập.' });
  }

  const newStudents = [];
  for (const raw of students) {
    let rawName = typeof raw === 'string' ? raw : raw.name;
    let rawDob = (typeof raw === 'object' && raw.dob) ? String(raw.dob).trim() : null;
    
    const validName = validateName(rawName);
    if (!validName) continue;
    const rawCode = (typeof raw === 'object' && raw.code) ? String(raw.code).trim() : null;
    let passwordHash = null;
    if (rawCode && rawDob) {
      const rawPassword = String(rawCode).toLowerCase() + String(rawDob).trim().replace(/\//g, '');
      passwordHash = await bcrypt.hash(rawPassword, 10);
    }
    // Parse grades nếu có
    const rawGrades = (typeof raw === 'object' && raw.grades) ? sanitizeGrades(raw.grades) : emptyGrades();
    newStudents.push({
      id: generateId('s'),
      name: validName,
      code: rawCode,
      dob: rawDob,
      points: 0,
      streak: 0,
      passwordHash: passwordHash,
      grades: rawGrades,
      created_at: Date.now()
    });
  }

  if (newStudents.length === 0) {
    return res.json({ success: true, added: 0 });
  }

  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId },
      { $push: { students: { $each: newStudents } } }
    );
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true, added: newStudents.length });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/:classId/students/bulk-codes (admin) - Cập nhật hàng loạt mã học sinh
app.patch('/api/classes/:classId/students/bulk-codes', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { updates } = req.body;
  if (!Array.isArray(updates) || updates.length === 0) {
    return res.status(400).json({ error: 'Dữ liệu cập nhật không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    const updateMap = new Map();
    for (const item of updates) {
      if (item && item.id) {
        const cleanCode = item.code !== undefined && item.code !== null ? String(item.code).trim() : '';
        updateMap.set(String(item.id), cleanCode || null);
      }
    }

    let updatedCount = 0;
    for (const student of cls.students) {
      if (updateMap.has(student.id)) {
        const newCode = updateMap.get(student.id);
        student.code = newCode;

        if (student.code && student.dob) {
          const rawPassword = String(student.code).toLowerCase() + String(student.dob).trim().replace(/\//g, '');
          student.passwordHash = await bcrypt.hash(rawPassword, 10);
        } else {
          student.passwordHash = null;
        }
        updatedCount++;
      }
    }

    await classesColl.updateOne(
      { id: classId },
      { $set: { students: cls.students } }
    );

    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true, count: updatedCount });
  } catch (err) {
    console.error('Error in bulk-codes:', err);
    res.status(500).json({ error: 'Lỗi server khi cập nhật mã học sinh.' });
  }
});

// PATCH /api/classes/:classId/students/:studentId  (admin) - Đổi tên
app.patch('/api/classes/:classId/students/:studentId', requireAdmin, async (req, res) => {
  const { classId, studentId } = req.params;
  
  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    
    const student = cls.students.find(s => s.id === studentId);
    if (!student) return res.status(404).json({ error: 'Không tìm thấy học sinh.' });

    let updated = false;
    if (req.body.name !== undefined) {
      const validName = validateName(req.body.name);
      if (!validName) return res.status(400).json({ error: 'Tên học sinh không hợp lệ.' });
      student.name = validName;
      updated = true;
    }
    if (req.body.dob !== undefined) {
      student.dob = req.body.dob ? String(req.body.dob).trim() : null;
      updated = true;
    }
    if (req.body.code !== undefined) {
      student.code = req.body.code ? String(req.body.code).trim() : null;
      updated = true;
    }
    
    if (!updated) {
      return res.status(400).json({ error: 'Không có dữ liệu cập nhật.' });
    }

    // Re-generate password hash if both code and dob exist
    if (student.code && student.dob) {
      const rawPassword = String(student.code).toLowerCase() + String(student.dob).trim().replace(/\//g, '');
      student.passwordHash = await bcrypt.hash(rawPassword, 10);
    } else {
      student.passwordHash = null;
    }

    await classesColl.updateOne(
      { id: classId, 'students.id': studentId },
      { $set: { 'students.$': student } }
    );

    broadcast({ type: 'DATA_CHANGED' });
    res.json(student);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// DELETE /api/classes/:classId/students/:studentId  (admin)
// DELETE /api/classes/:classId/students (admin) - Xóa tất cả học sinh
app.delete('/api/classes/:classId/students', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId },
      { $set: { students: [] } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp' });
    
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    console.error('DELETE all students error:', err);
    res.status(500).json({ error: 'Lỗi server: ' + err.message });
  }
});

app.delete('/api/classes/:classId/students/:studentId', requireAdmin, async (req, res) => {
  const { classId, studentId } = req.params;
  
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId },
      { $pull: { students: { id: studentId } } }
    );
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    if (result.modifiedCount === 0) return res.status(404).json({ error: 'Không tìm thấy học sinh.' });
    
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// POST /api/classes/:classId/students/:studentId/verify-password  (public) - Xác thực mật khẩu học sinh
app.post('/api/classes/:classId/students/:studentId/verify-password', async (req, res) => {
  const { classId, studentId } = req.params;
  const { password } = req.body;
  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập mật khẩu.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    const student = cls.students.find(s => s.id === studentId);
    if (!student) return res.status(404).json({ error: 'Không tìm thấy học sinh.' });
    if (!student.passwordHash) return res.status(400).json({ error: 'Học sinh chưa được thiết lập mật khẩu (cần có Mã HS + Ngày sinh).' });

    // So sánh mật khẩu (chuyển toàn bộ về chữ thường để không phân biệt hoa/thường)
    const match = await bcrypt.compare(password.toLowerCase(), student.passwordHash);
    if (!match) {
      await new Promise(r => setTimeout(r, 300)); // Chống brute-force
      return res.status(401).json({ error: 'Mật khẩu không đúng.' });
    }

    res.json({ success: true, studentName: student.name, grades: student.grades || emptyGrades(), points: student.points });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// Helpers cho quy đổi điểm HS1 (Phương án A)
function findTargetSlotIndex(arr) {
  if (!Array.isArray(arr)) return 0;
  for (let i = 0; i < 4; i++) {
    if (arr[i] === null || arr[i] === undefined) return i;
  }
  let lowestIdx = -1;
  let lowestVal = 11;
  for (let i = 0; i < 4; i++) {
    if (arr[i] !== null && arr[i] < 10) {
      if (arr[i] < lowestVal) {
        lowestVal = arr[i];
        lowestIdx = i;
      }
    }
  }
  return lowestIdx;
}

function getCostForDelta(mark, delta) {
  const start = Math.max(0, (mark === null || mark === undefined) ? 0 : mark);
  const end = Math.min(10.0, Math.round((start + delta) * 100) / 100);
  if (end <= start) return 0;

  const tiers = [
    { min: 0.0, max: 5.0, rate: 1 },
    { min: 5.0, max: 7.0, rate: 2 },
    { min: 7.0, max: 8.0, rate: 4 },
    { min: 8.0, max: 9.0, rate: 8 },
    { min: 9.0, max: 10.0, rate: 24 }
  ];

  let totalCost = 0;
  for (const t of tiers) {
    const overlapStart = Math.max(start, t.min);
    const overlapEnd = Math.min(end, t.max);
    if (overlapEnd > overlapStart) {
      const span = overlapEnd - overlapStart;
      totalCost += span * t.rate;
    }
  }

  return Math.max(1, Math.round(totalCost));
}

// POST /api/classes/:classId/students/:studentId/redeem-hs1  (public - xác thực mật khẩu học sinh)
app.post('/api/classes/:classId/students/:studentId/redeem-hs1', async (req, res) => {
  const { classId, studentId } = req.params;
  const { password, semKey, delta, targetSlotIndex } = req.body;

  if (typeof password !== 'string' || !password) {
    return res.status(400).json({ error: 'Vui lòng nhập mật khẩu xác nhận.' });
  }
  if (!['hk1', 'hk2'].includes(semKey)) {
    return res.status(400).json({ error: 'Học kỳ không hợp lệ.' });
  }
  const numericDelta = parseFloat(delta);
  if (isNaN(numericDelta) || numericDelta <= 0 || numericDelta > 10.0) {
    return res.status(400).json({ error: 'Mức điểm quy đổi không hợp lệ.' });
  }

  try {
    // Kiểm tra cài đặt khóa quy đổi của Giáo viên
    const settingsColl = db.getSettingsCollection();
    const globalSettings = await settingsColl.findOne({ _id: 'global' });
    if (semKey === 'hk1' && globalSettings && globalSettings.lockRedeemHk1) {
      return res.status(400).json({ error: 'Học kỳ I đã bị giáo viên khóa chức năng quy đổi điểm.' });
    }
    if (semKey === 'hk2' && globalSettings && globalSettings.lockRedeemHk2) {
      return res.status(400).json({ error: 'Học kỳ II đã bị giáo viên khóa chức năng quy đổi điểm.' });
    }

    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    const student = cls.students.find(s => s.id === studentId);
    if (!student) return res.status(404).json({ error: 'Không tìm thấy học sinh.' });
    // Admin bypass: nếu password là 'ADMIN', xác thực qua JWT admin token
    let isAdminRedeem = false;
    if (password === 'ADMIN') {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Admin cần đăng nhập để thao tác.' });
      }
      try {
        const decoded = jwt.verify(authHeader.split(' ')[1], process.env.JWT_SECRET);
        if (decoded && decoded.role === 'admin') {
          isAdminRedeem = true;
        } else {
          return res.status(403).json({ error: 'Không đủ quyền Admin.' });
        }
      } catch (e) {
        return res.status(401).json({ error: 'Token admin không hợp lệ hoặc đã hết hạn.' });
      }
    }

    if (!isAdminRedeem) {
      if (!student.passwordHash) return res.status(400).json({ error: 'Học sinh chưa được thiết lập mật khẩu.' });

      const match = await bcrypt.compare(password.toLowerCase(), student.passwordHash);
      if (!match) {
        return res.status(401).json({ error: 'Mật khẩu không đúng.' });
      }
    }

    if (!student.grades) student.grades = emptyGrades();
    if (!student.grades[semKey]) student.grades[semKey] = { hs1: [null, null, null, null], hs2: null, hs3: null };
    if (!Array.isArray(student.grades[semKey].hs1)) student.grades[semKey].hs1 = [null, null, null, null];

    const hs1Array = student.grades[semKey].hs1;

    // Xác định ô điểm cần gánh (nếu chỉ định ô cụ thể hoặc tự động theo Phương án A)
    let targetIdx = -1;
    if (targetSlotIndex !== undefined && targetSlotIndex !== null && !isNaN(parseInt(targetSlotIndex, 10))) {
      const idx = parseInt(targetSlotIndex, 10);
      if (idx >= 0 && idx < 4 && (hs1Array[idx] === null || hs1Array[idx] < 10)) {
        targetIdx = idx;
      }
    }
    if (targetIdx === -1) {
      targetIdx = findTargetSlotIndex(hs1Array);
    }
    if (targetIdx === -1) {
      return res.status(400).json({ error: 'Tất cả 4 cột điểm HS1 học kỳ này đã đạt 10.0 điểm.' });
    }

    const curMark = hs1Array[targetIdx] || 0;
    const cost = getCostForDelta(curMark, numericDelta);
    const currentPoints = student.points || 0;
    if (currentPoints < cost) {
      return res.status(400).json({ error: `Số Quả Cam không đủ! Cần ${cost} 🍊 nhưng bạn chỉ có ${currentPoints} 🍊.` });
    }

    let newVal = curMark + numericDelta;
    let overflowVal = 0;
    if (newVal > 10.0) {
      overflowVal = Math.round((newVal - 10.0) * 100) / 100;
      newVal = 10.0;
    }
    hs1Array[targetIdx] = Math.round(newVal * 100) / 100;

    if (overflowVal > 0) {
      const nextIdx = findTargetSlotIndex(hs1Array);
      if (nextIdx !== -1) {
        const nextCur = hs1Array[nextIdx] || 0;
        hs1Array[nextIdx] = Math.min(10.0, Math.round((nextCur + overflowVal) * 100) / 100);
      }
    }

    student.points = currentPoints - cost;

    const historyEntry = {
      historyId: Date.now().toString() + '_' + Math.floor(Math.random() * 10000),
      studentId,
      studentName: student.name,
      change: -cost,
      reason: isAdminRedeem ? 'Giáo viên đổi điểm' : 'Học sinh đổi điểm',
      ts: Date.now()
    };

    await classesColl.updateOne(
      { id: classId, 'students.id': studentId },
      { 
        $set: {
          'students.$.points': student.points,
          'students.$.grades': student.grades
        },
        $push: { history: historyEntry }
      }
    );

    const senderClientId = req.headers['x-client-id'] || null;
    broadcast({ type: 'DATA_CHANGED' }, senderClientId);
    res.json({ success: true, points: student.points, grades: student.grades, historyEntry });
  } catch (err) {
    console.error('Redeem error:', err);
    res.status(500).json({ error: 'Lỗi server khi quy đổi điểm.' });
  }
});

// PATCH /api/classes/:classId/students/:studentId/grades  (admin) - Cập nhật điểm học sinh
app.patch('/api/classes/:classId/students/:studentId/grades', requireAdmin, async (req, res) => {
  const { classId, studentId } = req.params;
  const grades = sanitizeGrades(req.body.grades);

  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.findOneAndUpdate(
      { id: classId, 'students.id': studentId },
      { $set: { 'students.$.grades': grades } },
      { returnDocument: 'after' }
    );

    if (!result) return res.status(404).json({ error: 'Không tìm thấy học sinh hoặc lớp.' });
    
    const updatedStudent = result.students.find(s => s.id === studentId);
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true, grades: updatedStudent.grades });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// POST /api/classes/:classId/import-grades  (admin) - Import điểm hàng loạt từ Excel
app.post('/api/classes/:classId/import-grades', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { studentsGrades } = req.body; // [ { code/name, grades: {...} } ]
  if (!Array.isArray(studentsGrades) || studentsGrades.length === 0) {
    return res.status(400).json({ error: 'Dữ liệu điểm không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const cls = await classesColl.findOne({ id: classId }, { projection: { students: 1 } });
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    let updated = 0;
    for (const item of studentsGrades) {
      // Tìm học sinh theo mã (ưu tiên) hoặc tên
      let student = null;
      if (item.code) {
        student = cls.students.find(s => s.code && s.code.toLowerCase() === String(item.code).toLowerCase().trim());
      }
      if (!student && item.name) {
        const searchName = String(item.name).trim().toLowerCase();
        student = cls.students.find(s => s.name.toLowerCase() === searchName);
      }
      if (!student) continue;

      student.grades = sanitizeGrades(item.grades);
      updated++;
    }

    // Lưu toàn bộ lớp
    await classesColl.updateOne({ id: classId }, { $set: { students: cls.students } });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true, updated });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/:classId/students/:studentId/points  (admin)
app.patch('/api/classes/:classId/students/:studentId/points', requireAdmin, async (req, res) => {
  const { classId, studentId } = req.params;
  const change = parseInt(req.body.change, 10);
  if (isNaN(change) || change === 0 || Math.abs(change) > 100) {
    return res.status(400).json({ error: 'Thay đổi điểm không hợp lệ.' });
  }

  // Lấy tên học sinh từ body gửi lên (nếu có)
  const reqStudentName = (typeof req.body.studentName === 'string' && req.body.studentName.trim()) 
    ? req.body.studentName.trim() 
    : '';

  try {
    const classesColl = db.getClassesCollection();

    // Lấy thông tin học sinh (tên & chuỗi hiện tại) với projection tối giản
    const existingClass = await classesColl.findOne(
      { id: classId, 'students.id': studentId },
      { projection: { 'students.$': 1 } }
    );
    const existingStudent = existingClass && existingClass.students && existingClass.students[0];
    if (!existingStudent) {
      return res.status(404).json({ error: 'Không tìm thấy học sinh.' });
    }

    const studentName = reqStudentName || existingStudent.name || 'Học sinh';
    const currentStreak = (typeof existingStudent.streak === 'number' && existingStudent.streak > 0)
      ? existingStudent.streak
      : 0;

    // Tính chuỗi mới: cộng -> +1 chuỗi (mỗi mốc 10 thưởng +1, 20 thưởng +2, 30 thưởng +3...); trừ -> reset về 0
    const newStreak = change > 0 ? currentStreak + 1 : 0;
    const streakBonus = (change > 0 && newStreak % 10 === 0) ? Math.floor(newStreak / 10) : 0;
    const totalPointsDelta = change + streakBonus;

    const now = Date.now();
    const historyEntry = {
      historyId: now.toString() + '_' + Math.floor(Math.random() * 10000),
      studentId,
      studentName,
      change,
      reason: '',
      ts: now
    };

    const historyEntries = [historyEntry];
    let bonusHistoryEntry = null;
    if (streakBonus > 0) {
      bonusHistoryEntry = {
        historyId: (now + 1).toString() + '_' + Math.floor(Math.random() * 10000),
        studentId,
        studentName,
        change: streakBonus,
        reason: `🔥 Thưởng chuỗi x${newStreak}`,
        ts: now + 1
      };
      historyEntries.push(bonusHistoryEntry);
    }

    // Dùng $inc nguyên tử để chống Race Condition khi cộng điểm dồn dập
    // Dùng projection chỉ lấy đúng học sinh vừa cập nhật (tránh tải toàn bộ ảnh/history từ MongoDB)
    const result = await classesColl.findOneAndUpdate(
      { id: classId, 'students.id': studentId },
      { 
        $inc: { 'students.$.points': totalPointsDelta },
        $set: { 'students.$.streak': newStreak },
        $push: { history: { $each: historyEntries } }
      },
      {
        returnDocument: 'after',
        projection: { students: { $elemMatch: { id: studentId } } }
      }
    );

    // Support cả MongoDB driver v3 (result.value) và v4/v5 (result trực tiếp)
    const doc = result && result.value ? result.value : result;
    if (!doc) {
      return res.status(404).json({ error: 'Không tìm thấy học sinh.' });
    }

    const updatedStudent = doc.students && doc.students.find(s => s.id === studentId);
    const finalPoints = updatedStudent ? updatedStudent.points : 0;
    const finalStreak = (updatedStudent && typeof updatedStudent.streak === 'number') ? updatedStudent.streak : newStreak;

    // Không broadcast lại cho người vừa ấn cộng điểm (họ đã cập nhật giao diện ngay lập tức)
    // Giúp loại bỏ hoàn toàn hiện tượng nghẽn tải lại dữ liệu vòng lặp
    const senderClientId = req.headers['x-client-id'] || null;
    broadcast({ type: 'DATA_CHANGED' }, senderClientId);
    res.json({
      id: studentId,
      points: finalPoints,
      streak: finalStreak,
      streakBonus,
      historyEntry,
      bonusHistoryEntry
    });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server: ' + err.message });
  }
});

// PATCH /api/classes/:classId/history/:historyId (admin)
app.patch('/api/classes/:classId/history/:historyId', requireAdmin, async (req, res) => {
  const { classId, historyId } = req.params;
  const { reason } = req.body;
  if (typeof reason !== 'string') {
    return res.status(400).json({ error: 'Lý do không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId, 'history.historyId': historyId },
      { $set: { 'history.$.reason': reason.trim() } }
    );
    if (result.matchedCount === 0) {
      return res.status(404).json({ error: 'Không tìm thấy lịch sử.' });
    }
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: THÔNG BÁO (ANNOUNCEMENTS)
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/classes/:classId/announcements  (admin) - Tạo thông báo mới
app.post('/api/classes/:classId/announcements', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { content, imageUrl } = req.body;
  if (!content || typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'Nội dung thông báo không được để trống.' });
  }
  if (imageUrl && (typeof imageUrl !== 'string' || !imageUrl.startsWith('data:image/'))) {
    return res.status(400).json({ error: 'Ảnh không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const newAnn = {
      id: generateId('ann'),
      content: content.trim(),
      imageUrl: imageUrl || null,
      createdAt: Date.now()
    };
    const result = await classesColl.updateOne(
      { id: classId },
      { $push: { announcements: newAnn } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.status(201).json(newAnn);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/:classId/announcements/:annId  (admin) - Sửa thông báo
app.patch('/api/classes/:classId/announcements/:annId', requireAdmin, async (req, res) => {
  const { classId, annId } = req.params;
  const { content, imageUrl } = req.body;
  if (!content || typeof content !== 'string' || !content.trim()) {
    return res.status(400).json({ error: 'Nội dung thông báo không được để trống.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId, 'announcements.id': annId },
      {
        $set: {
          'announcements.$.content': content.trim(),
          'announcements.$.imageUrl': imageUrl || null
        }
      }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy thông báo.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// DELETE /api/classes/:classId/announcements/:annId  (admin) - Xóa thông báo
app.delete('/api/classes/:classId/announcements/:annId', requireAdmin, async (req, res) => {
  const { classId, annId } = req.params;
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId },
      { $pull: { announcements: { id: annId } } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// ═══════════════════════════════════════════════════════════════════════════
//  API: SỰ KIỆN (UPCOMING EVENTS)
// ═══════════════════════════════════════════════════════════════════════════

// POST /api/classes/:classId/events  (admin) - Thêm ảnh sự kiện
app.post('/api/classes/:classId/events', requireAdmin, async (req, res) => {
  const { classId } = req.params;
  const { imageUrl } = req.body;
  if (!imageUrl || typeof imageUrl !== 'string' || !imageUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Ảnh sự kiện không hợp lệ.' });
  }

  try {
    const classesColl = db.getClassesCollection();
    const newEvent = { id: generateId('e'), imageUrl, created_at: Date.now() };
    
    const result = await classesColl.updateOne(
      { id: classId },
      { $push: { events: newEvent } }
    );

    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    broadcast({ type: 'DATA_CHANGED' });
    res.status(201).json(newEvent);
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// PATCH /api/classes/:classId/events/:eventId  (admin) - Cập nhật ảnh sự kiện (annotated)
app.patch('/api/classes/:classId/events/:eventId', requireAdmin, async (req, res) => {
  const { classId, eventId } = req.params;
  const { imageUrl } = req.body;
  if (!imageUrl || typeof imageUrl !== 'string' || !imageUrl.startsWith('data:image/')) {
    return res.status(400).json({ error: 'imageUrl không hợp lệ.' });
  }
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId, 'events.id': eventId },
      { $set: { 'events.$.imageUrl': imageUrl } }
    );
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy sự kiện.' });
    // Broadcast nhẹ (không dùng DATA_CHANGED để tránh client reload đè mất annotation)
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server: ' + err.message });
  }
});

// DELETE /api/classes/:classId/events/:eventId  (admin) - Xóa ảnh sự kiện
app.delete('/api/classes/:classId/events/:eventId', requireAdmin, async (req, res) => {
  const { classId, eventId } = req.params;
  
  try {
    const classesColl = db.getClassesCollection();
    const result = await classesColl.updateOne(
      { id: classId },
      { $pull: { events: { id: eventId } } }
    );
    
    if (result.matchedCount === 0) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    if (result.modifiedCount === 0) return res.status(404).json({ error: 'Không tìm thấy sự kiện.' });
    
    broadcast({ type: 'DATA_CHANGED' });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: 'Lỗi server' });
  }
});

// ─── 404 fallback ────────────────────────────────────────────────────────
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API không tồn tại.' });
  }
  // SPA fallback
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// ─── Khởi động ────────────────────────────────────────────────────────────
db.connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`✅ Server đang chạy tại http://localhost:${PORT}`);
  });
});
