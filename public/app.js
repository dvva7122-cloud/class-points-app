'use strict';

// ─── State ────────────────────────────────────────────────────────────────
let appData        = [];       // [{id, name, students:[{id, name, points}]}]
let currentClassId = null;
let currentSection = 'collected';
let isAdmin        = false;
let isEditingMode  = false;
let globalSettings = { lockRedeemHk1: false, lockRedeemHk2: false };

async function doStudentPrivatePopup(classId, student) {
  const res = await showCustomPrompt(`Khóa bảo mật: ${student.name}`, [
    { key: 'password', label: 'Nhập mật khẩu (Mã HS + Ngày sinh)', type: 'password' }
  ]);
  if (!res || !res.password) return;

  try {
    const verifyRes = await api('POST', `/api/classes/${classId}/students/${student.id}/verify-password`, { password: res.password });
    if (verifyRes.success) {
      const modal = document.getElementById('student-popup-modal');
      const body  = document.getElementById('student-popup-body');
      const grades = verifyRes.grades;
      const points = verifyRes.points;

      renderGradeReport(body, student, grades, points, classId, res.password);

      modal.classList.add('show');
      document.getElementById('student-popup-close').onclick = () => modal.classList.remove('show');
    }
  } catch (err) {
    showError(err.message);
  }
}

// Tính trung bình học kỳ: (Tổng HS1 + HS2×2 + HS3×3) / (n + 2 + 3)
function calcSemesterAvg(sem) {
  if (!sem) return null;
  const hs1Scores = (sem.hs1 || []).filter(v => v !== null && v !== undefined);
  const hs2 = sem.hs2;
  const hs3 = sem.hs3;
  if (hs1Scores.length === 0 && hs2 === null && hs3 === null) return null;

  let totalWeight = 0, totalScore = 0;
  hs1Scores.forEach(v => { totalScore += v * 1; totalWeight += 1; });
  if (hs2 !== null && hs2 !== undefined) { totalScore += hs2 * 2; totalWeight += 2; }
  if (hs3 !== null && hs3 !== undefined) { totalScore += hs3 * 3; totalWeight += 3; }
  if (totalWeight === 0) return null;
  return Math.round((totalScore / totalWeight) * 100) / 100;
}

function renderGradeReport(container, student, grades, points, classId, studentPassword = null) {
  container.innerHTML = `
    <div style="width: 100%; display: flex; justify-content: center;">
      <div class="grade-report-title-wrap">
          <h3>BẢNG ĐIỂM HỌC SINH</h3>
          <div class="dots-under">
             <span class="dot d1"></span><span class="dot d2"></span><span class="dot d3"></span>
          </div>
      </div>
    </div>
  `;

  // Admin toolbar (nếu đang là admin)
  if (isAdmin) {
    const toolbar = document.createElement('div');
    toolbar.className = 'grade-admin-toolbar';

    const importBtn = document.createElement('button');
    importBtn.className = 'btn-grade-action btn-import-excel';
    importBtn.innerHTML = '<i class="fa-solid fa-file-excel"></i> Import điểm từ Excel';
    importBtn.onclick = () => doImportGradesExcel(classId);
    toolbar.appendChild(importBtn);

    const templateBtn = document.createElement('button');
    templateBtn.className = 'btn-grade-action btn-download-template';
    templateBtn.innerHTML = '<i class="fa-solid fa-download"></i> Tải file mẫu điểm';
    templateBtn.onclick = () => doDownloadGradeTemplate(classId);
    toolbar.appendChild(templateBtn);

    const lockHk1Btn = document.createElement('button');
    lockHk1Btn.className = `btn-grade-action ${globalSettings.lockRedeemHk1 ? 'btn-lock-active' : ''}`;
    lockHk1Btn.innerHTML = globalSettings.lockRedeemHk1 ? '<i class="fa-solid fa-lock"></i> Đã khóa quy đổi HK1' : '<i class="fa-solid fa-lock-open"></i> Khóa quy đổi HK1';
    lockHk1Btn.onclick = async () => {
      try {
        const patchRes = await api('PATCH', '/api/settings', { lockRedeemHk1: !globalSettings.lockRedeemHk1 });
        globalSettings.lockRedeemHk1 = patchRes.lockRedeemHk1;
        showSuccess(`Đã ${globalSettings.lockRedeemHk1 ? 'KHÓA' : 'MỞ'} quy đổi điểm cho Học kỳ I.`);
        renderGradeReport(container, student, grades, points, classId, studentPassword);
      } catch (err) { showError(err.message); }
    };
    toolbar.appendChild(lockHk1Btn);

    const lockHk2Btn = document.createElement('button');
    lockHk2Btn.className = `btn-grade-action ${globalSettings.lockRedeemHk2 ? 'btn-lock-active' : ''}`;
    lockHk2Btn.innerHTML = globalSettings.lockRedeemHk2 ? '<i class="fa-solid fa-lock"></i> Đã khóa quy đổi HK2' : '<i class="fa-solid fa-lock-open"></i> Khóa quy đổi HK2';
    lockHk2Btn.onclick = async () => {
      try {
        const patchRes = await api('PATCH', '/api/settings', { lockRedeemHk2: !globalSettings.lockRedeemHk2 });
        globalSettings.lockRedeemHk2 = patchRes.lockRedeemHk2;
        showSuccess(`Đã ${globalSettings.lockRedeemHk2 ? 'KHÓA' : 'MỞ'} quy đổi điểm cho Học kỳ II.`);
        renderGradeReport(container, student, grades, points, classId, studentPassword);
      } catch (err) { showError(err.message); }
    };
    toolbar.appendChild(lockHk2Btn);

    container.appendChild(toolbar);
  }

  const report = document.createElement('div');
  report.className = 'grade-report';

  // Tính trước trung bình năm học để hiển thị bên trái
  const hk1Data = grades && grades.hk1 ? grades.hk1 : null;
  const hk2Data = grades && grades.hk2 ? grades.hk2 : null;
  const avgHk1 = calcSemesterAvg(hk1Data);
  const avgHk2 = calcSemesterAvg(hk2Data);
  let yearlyAvg = null;
  if (avgHk1 !== null && avgHk2 !== null) {
      yearlyAvg = Math.round(((avgHk1 + avgHk2 * 2) / 3) * 100) / 100;
  } else if (avgHk2 !== null) {
      yearlyAvg = avgHk2;
  } else if (avgHk1 !== null) {
      yearlyAvg = avgHk1;
  }

  // === LEFT: Thông tin học sinh ===
  const left = document.createElement('div');
  left.className = 'grade-report-left';

  const nameEl = document.createElement('div');
  nameEl.className = 'grade-report-name';
  nameEl.textContent = student.name;
  left.appendChild(nameEl);

  const pointsEl = document.createElement('div');
  pointsEl.className = 'grade-report-points-simple';
  pointsEl.innerHTML = `<span class="pts-val">${points}</span><span class="pts-emoji">🍊</span>`;
  left.appendChild(pointsEl);

  const yearlyBox = document.createElement('div');
  yearlyBox.className = 'yearly-box-compact';
  yearlyBox.innerHTML = `
    <div class="yearly-trophy"><i class="fa-solid fa-trophy"></i></div>
    <div class="yearly-title">TRUNG BÌNH NĂM</div>
    <div class="yearly-score">${yearlyAvg !== null ? yearlyAvg.toFixed(2) : '—'}</div>
  `;
  left.appendChild(yearlyBox);

  report.appendChild(left);

  // === RIGHT/MIDDLE: Bảng điểm 2 học kỳ ===
  const middle = document.createElement('div');
  middle.className = 'grade-report-middle';

  const semesters = [
    { key: 'hk1', label: 'HỌC KỲ I', icon: '📘', headerClass: 'sem-hk1' },
    { key: 'hk2', label: 'HỌC KỲ II', icon: '📗', headerClass: 'sem-hk2' }
  ];

  semesters.forEach(sem => {
    const semData = (grades && grades[sem.key]) || { hs1: [null, null, null, null], hs2: null, hs3: null };
    const isSemLocked = (sem.key === 'hk1' && globalSettings.lockRedeemHk1) || (sem.key === 'hk2' && globalSettings.lockRedeemHk2);
    const section = document.createElement('div');
    section.className = 'semester-section';

    // Header
    const header = document.createElement('div');
    header.className = `semester-header ${sem.headerClass}`;
    header.innerHTML = `<span class="sem-icon">${sem.icon}</span> ${sem.label}${isSemLocked ? ' <span class="sem-lock-tag"><i class="fa-solid fa-lock"></i> Đã khóa quy đổi</span>' : ''}`;
    section.appendChild(header);

    // Table
    const table = document.createElement('table');
    table.className = 'grade-table';

    // Thead — 2 rows
    const thead = document.createElement('thead');

    // Row 1: group headers
    const tr1 = document.createElement('tr');
    const th1_hs1 = document.createElement('th');
    th1_hs1.className = 'col-group-header';
    th1_hs1.colSpan = 4;
    th1_hs1.textContent = 'ĐIỂM HỆ SỐ 1';
    tr1.appendChild(th1_hs1);

    const th1_hs2 = document.createElement('th');
    th1_hs2.className = 'col-group-header';
    th1_hs2.rowSpan = 2;
    th1_hs2.innerHTML = 'ĐIỂM HỆ SỐ 2<br><small>(Thi giữa kì)</small>';
    tr1.appendChild(th1_hs2);

    const th1_hs3 = document.createElement('th');
    th1_hs3.className = 'col-group-header';
    th1_hs3.rowSpan = 2;
    th1_hs3.innerHTML = 'ĐIỂM HỆ SỐ 3<br><small>(Thi cuối kì)</small>';
    tr1.appendChild(th1_hs3);

    const th1_avg = document.createElement('th');
    th1_avg.className = 'col-group-header';
    th1_avg.rowSpan = 2;
    th1_avg.innerHTML = 'ĐIỂM TRUNG BÌNH<br>HỌC KỲ';
    tr1.appendChild(th1_avg);

    thead.appendChild(tr1);

    // Row 2: sub headers for HS1
    const tr2 = document.createElement('tr');
    for (let i = 1; i <= 4; i++) {
      const th = document.createElement('th');
      th.textContent = `Điểm ${i}`;
      tr2.appendChild(th);
    }
    thead.appendChild(tr2);

    table.appendChild(thead);

    // Tbody
    const tbody = document.createElement('tbody');
    const tr = document.createElement('tr');

    // 4 cột HS1
    for (let i = 0; i < 4; i++) {
      const td = document.createElement('td');
      const val = semData.hs1 ? semData.hs1[i] : null;
      renderGradeCell(td, val, isAdmin, (newVal) => {
        if (!grades[sem.key]) grades[sem.key] = { hs1: [null, null, null, null], hs2: null, hs3: null };
        if (!grades[sem.key].hs1) grades[sem.key].hs1 = [null, null, null, null];
        grades[sem.key].hs1[i] = newVal;
        saveGradesAndRefresh(classId, student, grades, container, points);
      });

      if (isAdmin) {
        td.classList.add('grade-cell-hover-admin');
        const adminActions = document.createElement('div');
        adminActions.className = 'admin-cell-hover-actions';

        if (points > 0 && (val === null || val < 10.0)) {
          const quickRedeemBtn = document.createElement('button');
          quickRedeemBtn.className = 'cell-action-btn btn-action-redeem';
          quickRedeemBtn.title = '🍊 Quy đổi điểm thưởng cho học sinh';
          quickRedeemBtn.innerHTML = '<i class="fa-solid fa-plus"></i>🍊';
          quickRedeemBtn.onclick = (e) => {
            e.stopPropagation();
            showRedeemHs1Modal(classId, student, grades, points, 'ADMIN', (updatedGrades, updatedPoints) => {
              renderGradeReport(container, student, updatedGrades, updatedPoints, classId, studentPassword);
            }, sem.key, i);
          };
          adminActions.appendChild(quickRedeemBtn);
        }

        const quickEditBtn = document.createElement('button');
        quickEditBtn.className = 'cell-action-btn btn-action-edit';
        quickEditBtn.title = '✏️ Sửa điểm trực tiếp';
        quickEditBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
        quickEditBtn.onclick = (e) => {
          e.stopPropagation();
          td.click();
        };
        adminActions.appendChild(quickEditBtn);

        td.appendChild(adminActions);
      } else if (studentPassword && points > 0 && !isSemLocked && (val === null || val < 10.0)) {
        td.classList.add('grade-cell-hover-redeem');
        const quickBtn = document.createElement('button');
        quickBtn.className = 'cell-quick-redeem-btn';
        quickBtn.title = `Bấm để quy đổi 🍊 cộng điểm vào Ô HS1 số ${i + 1}`;
        quickBtn.innerHTML = '<i class="fa-solid fa-plus"></i>🍊';
        quickBtn.onclick = (e) => {
          e.stopPropagation();
          showRedeemHs1Modal(classId, student, grades, points, studentPassword, (updatedGrades, updatedPoints) => {
            renderGradeReport(container, student, updatedGrades, updatedPoints, classId, studentPassword);
          }, sem.key, i);
        };
        td.appendChild(quickBtn);
      }

      tr.appendChild(td);
    }

    // HS2
    const tdHs2 = document.createElement('td');
    renderGradeCell(tdHs2, semData.hs2, isAdmin, (newVal) => {
      if (!grades[sem.key]) grades[sem.key] = { hs1: [null, null, null, null], hs2: null, hs3: null };
      grades[sem.key].hs2 = newVal;
      saveGradesAndRefresh(classId, student, grades, container, points);
    });
    tr.appendChild(tdHs2);

    // HS3
    const tdHs3 = document.createElement('td');
    renderGradeCell(tdHs3, semData.hs3, isAdmin, (newVal) => {
      if (!grades[sem.key]) grades[sem.key] = { hs1: [null, null, null, null], hs2: null, hs3: null };
      grades[sem.key].hs3 = newVal;
      saveGradesAndRefresh(classId, student, grades, container, points);
    });
    tr.appendChild(tdHs3);

    // TB
    const tdAvg = document.createElement('td');
    tdAvg.className = 'td-avg';
    const avg = calcSemesterAvg(semData);
    tdAvg.textContent = avg !== null ? avg.toFixed(2) : '—';
    tr.appendChild(tdAvg);

    tbody.appendChild(tr);
    table.appendChild(tbody);
    section.appendChild(table);
    middle.appendChild(section);
  });

  report.appendChild(middle);
  container.appendChild(report);
}

function renderGradeCell(td, value, editable, onSave) {
  if (value !== null && value !== undefined) {
    td.textContent = value;
  } else {
    td.textContent = '—';
    td.classList.add('td-empty');
  }

  if (editable) {
    td.classList.add('grade-cell-editable');
    td.addEventListener('click', () => {
      const currentVal = value;
      const input = document.createElement('input');
      input.type = 'number';
      input.step = '0.1';
      input.min = '0';
      input.max = '10';
      input.className = 'grade-cell-input';
      input.value = currentVal !== null && currentVal !== undefined ? currentVal : '';
      
      td.textContent = '';
      td.classList.remove('td-empty');
      td.appendChild(input);
      input.focus();
      input.select();

      const apply = () => {
        const raw = input.value.trim();
        let newVal = null;
        if (raw !== '') {
          const n = parseFloat(raw);
          if (!isNaN(n) && n >= 0 && n <= 10) {
            newVal = Math.round(n * 100) / 100;
          }
        }
        onSave(newVal);
      };

      input.addEventListener('blur', apply);
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
        if (e.key === 'Escape') {
          // Revert
          td.textContent = currentVal !== null && currentVal !== undefined ? currentVal : '—';
          if (currentVal === null || currentVal === undefined) td.classList.add('td-empty');
        }
      });
    });
  }
}

async function saveGradesAndRefresh(classId, student, grades, container, points) {
  try {
    await api('PATCH', `/api/classes/${classId}/students/${student.id}/grades`, { grades });
    renderGradeReport(container, student, grades, points, classId);
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

function showRedeemHs1Modal(classId, student, grades, points, studentPassword, onSuccess, defaultSemKey = 'hk1', defaultTargetSlotIdx = null) {
  const modal = document.createElement('div');
  modal.className = 'redeem-modal-overlay';
  
  let currentSemKey = defaultSemKey;
  let selectedDelta = 1.0;

  function findTargetSlotIndex(arr) {
    if (!Array.isArray(arr)) return 0;
    for (let i = 0; i < 4; i++) {
      if (arr[i] === null || arr[i] === undefined) return i;
    }
    let lowestIdx = -1;
    let lowestVal = 11;
    for (let i = 0; i < 4; i++) {
      if (arr[i] !== null && arr[i] < 10) {
        if (arr[i] < lowestVal) { lowestVal = arr[i]; lowestIdx = i; }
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

  function calcMaxPossibleGrade(mark, availablePoints) {
    const origMark = Math.max(0, (mark === null || mark === undefined) ? 0 : mark);
    let cur = origMark;
    let bestMark = origMark;
    let bestCost = 0;

    while (cur < 10.0) {
      const nextMark = Math.min(10.0, Math.round((cur + 0.25) * 100) / 100);
      const delta = Math.round((nextMark - origMark) * 100) / 100;
      const costForTotalDelta = getCostForDelta(origMark, delta);
      if (costForTotalDelta <= availablePoints) {
        bestMark = nextMark;
        bestCost = costForTotalDelta;
        cur = nextMark;
      } else {
        break;
      }
    }

    const added = Math.round((bestMark - origMark) * 100) / 100;

    return {
      maxGrade: Math.round(bestMark * 100) / 100,
      costUsed: bestCost,
      addedPoints: added
    };
  }

  const modalContent = document.createElement('div');
  modalContent.className = 'redeem-modal-card';
  modal.appendChild(modalContent);
  document.body.appendChild(modal);

  function updateModalBody() {
    const semData = (grades && grades[currentSemKey]) || { hs1: [null, null, null, null] };
    const hs1Array = semData.hs1 || [null, null, null, null];
    
    const isLocked = (currentSemKey === 'hk1' && globalSettings.lockRedeemHk1) || (currentSemKey === 'hk2' && globalSettings.lockRedeemHk2);

    let targetIdx = -1;
    if (defaultTargetSlotIdx !== null && currentSemKey === defaultSemKey && hs1Array[defaultTargetSlotIdx] !== undefined && (hs1Array[defaultTargetSlotIdx] === null || hs1Array[defaultTargetSlotIdx] < 10)) {
      targetIdx = defaultTargetSlotIdx;
    } else {
      targetIdx = findTargetSlotIndex(hs1Array);
    }

    let targetInfoText = '';
    let curMark = 0;
    let disabledAll = false;

    if (isLocked) {
      targetInfoText = `<span style="color: #ef4444; font-weight: bold;"><i class="fa-solid fa-lock"></i> ${currentSemKey === 'hk1' ? 'Học kỳ I' : 'Học kỳ II'} đã bị giáo viên khóa chức năng quy đổi điểm!</span>`;
      disabledAll = true;
    } else if (targetIdx === -1) {
      targetInfoText = `<span style="color: #ef4444; font-weight: bold;">Tất cả 4 ô HS1 (${currentSemKey === 'hk1' ? 'HK1' : 'HK2'}) đã đạt 10.0!</span>`;
      disabledAll = true;
    } else {
      curMark = hs1Array[targetIdx] !== null && hs1Array[targetIdx] !== undefined ? hs1Array[targetIdx] : 0;
      targetInfoText = `🎯 Cột điểm quy đổi: <b>Ô HS1 (cột ${targetIdx + 1})</b> — Điểm hiện tại: <b>${curMark}đ</b>`;
    }

    const maxInfo = calcMaxPossibleGrade(curMark, points);

    const deltas = [0.25, 0.5, 1.0];
    if (maxInfo.addedPoints > 0 && !deltas.includes(maxInfo.addedPoints)) {
      deltas.push(maxInfo.addedPoints);
    }

    let optionsHtml = '';
    let activeCost = 0;
    let activeNewMark = curMark;

    deltas.forEach(d => {
      const c = getCostForDelta(curMark, d);
      const isSelected = (d === selectedDelta);
      const isAffordable = (points >= c) && !disabledAll;
      const isMaxOption = (d === maxInfo.addedPoints && !([0.25, 0.5, 1.0].includes(d)));
      
      if (isSelected && isAffordable) {
        activeCost = c;
        activeNewMark = Math.min(10.0, Math.round((curMark + d) * 100) / 100);
      }

      optionsHtml += `
        <label class="redeem-option-card ${isMaxOption ? 'max-option-highlight' : ''} ${isSelected ? 'selected' : ''} ${!isAffordable ? 'disabled' : ''}">
          <input type="radio" name="redeem-delta" value="${d}" ${isSelected ? 'checked' : ''} ${!isAffordable ? 'disabled' : ''}>
          <div class="option-label">+${d.toFixed(2)} đ</div>
          <div class="option-cost">(Cần ${c} 🍊)</div>
        </label>
      `;
    });

    const remPoints = Math.max(0, points - activeCost);

    modalContent.innerHTML = `
      <div class="redeem-modal-header">
        <h3><i class="fa-solid fa-gift"></i> QUY ĐỔI ĐIỂM THƯỞNG HS1</h3>
        <button class="redeem-modal-close">&times;</button>
      </div>
      <div class="redeem-modal-body">
        <div class="redeem-sem-selector">
          <button class="sem-btn sem-hk1 ${currentSemKey === 'hk1' ? 'active' : ''}" data-sem="hk1">📘 HỌC KỲ I ${globalSettings.lockRedeemHk1 ? '🔒' : ''}</button>
          <button class="sem-btn sem-hk2 ${currentSemKey === 'hk2' ? 'active' : ''}" data-sem="hk2">📗 HỌC KỲ II ${globalSettings.lockRedeemHk2 ? '🔒' : ''}</button>
        </div>

        <div class="redeem-info-banner">
          <div>🍊 Điểm thưởng hiện có: <b>${points} Quả Cam</b></div>
          <div>${targetInfoText}</div>
        </div>

        ${!disabledAll ? `
          <div class="redeem-max-card">
            <div class="max-text">
              💡 <b>Khả năng quy đổi cao nhất:</b> Với <b>${points} 🍊</b> hiện có, ô này có thể cộng thêm <b style="color: #1d4ed8; font-size: 1.02rem;">+${maxInfo.addedPoints.toFixed(2)}đ</b> để đạt <b style="color: #15803d; font-size: 1.05rem;">${maxInfo.maxGrade.toFixed(2)}đ</b> (Cần <b>${maxInfo.costUsed} 🍊</b>)
            </div>
            ${maxInfo.addedPoints > 0 ? `
              ${selectedDelta !== maxInfo.addedPoints ? `
                <button class="btn-quick-max" id="btn-select-max-delta">Chọn mức này</button>
              ` : '<span style="color: #16a34a; font-weight: 800; font-size: 0.85rem;"><i class="fa-solid fa-circle-check"></i> Đã chọn</span>'}
            ` : ''}
          </div>

          <div class="redeem-section-title">Chọn mức điểm muốn đổi:</div>
          <div class="redeem-options-grid" style="grid-template-columns: repeat(${deltas.length > 3 ? 4 : 3}, 1fr);">
            ${optionsHtml}
          </div>

          <div class="redeem-preview-card">
            <div>➔ Sau khi đổi: Ô HS1 số ${targetIdx + 1} sẽ tăng lên <b style="color: #2563eb; font-size: 1.1rem;">${activeNewMark}đ</b></div>
            <div>➔ Số Quả Cam còn lại: <b style="color: #d97706;">${remPoints} 🍊</b></div>
          </div>
        ` : ''}

        <div class="redeem-actions">
          <button class="btn-redeem-cancel">Hủy</button>
          <button class="btn-redeem-confirm" ${disabledAll || points < activeCost || activeCost === 0 ? 'disabled' : ''}>
            <i class="fa-solid fa-check"></i> XÁC NHẬN ĐỔI
          </button>
        </div>
      </div>
    `;

    modalContent.querySelector('.redeem-modal-close').onclick = () => document.body.removeChild(modal);
    modalContent.querySelector('.btn-redeem-cancel').onclick = () => document.body.removeChild(modal);

    const maxBtn = modalContent.querySelector('#btn-select-max-delta');
    if (maxBtn) {
      maxBtn.onclick = () => {
        selectedDelta = maxInfo.addedPoints;
        updateModalBody();
      };
    }

    modalContent.querySelectorAll('.sem-btn').forEach(btn => {
      btn.onclick = () => {
        currentSemKey = btn.dataset.sem;
        updateModalBody();
      };
    });

    modalContent.querySelectorAll('input[name="redeem-delta"]').forEach(input => {
      input.onchange = () => {
        selectedDelta = parseFloat(input.value);
        updateModalBody();
      };
    });

    const confirmBtn = modalContent.querySelector('.btn-redeem-confirm');
    if (confirmBtn) {
      confirmBtn.onclick = async () => {
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang xử lý...';
        try {
          const res = await api('POST', `/api/classes/${classId}/students/${student.id}/redeem-hs1`, {
            password: studentPassword,
            semKey: currentSemKey,
            delta: selectedDelta,
            targetSlotIndex: targetIdx
          });
          if (res.success) {
            showSuccess(`Quy đổi thành công! Ô HS1 số ${targetIdx + 1} đã được cộng +${selectedDelta}đ.`);
            document.body.removeChild(modal);

            // Cập nhật appData local & bảng Lịch sử điểm
            const cls = appData.find(c => c.id === classId);
            if (cls) {
              const s = (cls.students || []).find(st => st.id === student.id);
              if (s) {
                s.points = res.points;
                s.grades = res.grades;
              }
              if (res.historyEntry) {
                if (!cls.history) cls.history = [];
                cls.history.push(res.historyEntry);
              }
              updateCrowns(cls);
              scheduleRenderHistoryPanel(classId);
            }

            onSuccess(res.grades, res.points);
          }
        } catch (err) {
          showError(err.message || 'Lỗi quy đổi điểm.');
          confirmBtn.disabled = false;
          confirmBtn.innerHTML = '<i class="fa-solid fa-check"></i> XÁC NHẬN ĐỔI';
        }
      };
    }
  }

  updateModalBody();
}

// Import điểm từ Excel (Admin)
function doImportGradesExcel(classId, onComplete = null) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.xlsx,.xls';
  input.onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async function(evt) {
      try {
        const wb = XLSX.read(evt.target.result, { type: 'binary' });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        const rows = XLSX.utils.sheet_to_json(sheet, { header: 1 });

        if (!rows || rows.length < 2) {
          showError('File Excel trống hoặc không đọc được.');
          return;
        }

        const header = rows[0];
        // Tìm cột mã HS và cột tên
        let codeCol = -1, nameCol = -1;
        for (let i = 0; i < header.length; i++) {
          const h = String(header[i] || '').toLowerCase();
          if (h.includes('mã') || h.includes('code')) codeCol = i;
          if (h.includes('tên') || h.includes('name') || h.includes('họ')) nameCol = i;
        }
        if (nameCol === -1) nameCol = codeCol !== -1 ? 1 : 0;

        // Tìm các cột điểm theo header: HK1 Điểm 1..4, HK1 Giữa kì, HK1 Cuối kì, HK2 tương tự
        const gradeColNames = [
          'hk1 điểm 1', 'hk1 điểm 2', 'hk1 điểm 3', 'hk1 điểm 4',
          'hk1 giữa kì', 'hk1 cuối kì',
          'hk2 điểm 1', 'hk2 điểm 2', 'hk2 điểm 3', 'hk2 điểm 4',
          'hk2 giữa kì', 'hk2 cuối kì'
        ];
        const gradeCols = gradeColNames.map(name => {
          for (let i = 0; i < header.length; i++) {
            if (String(header[i] || '').toLowerCase().trim() === name) return i;
          }
          return -1;
        });

        const studentsGrades = [];
        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          const code = codeCol !== -1 && row[codeCol] ? String(row[codeCol]).trim() : null;
          const name = row[nameCol] ? String(row[nameCol]).trim() : null;
          if (!code && !name) continue;

          const g = (idx) => {
            if (idx === -1 || row[idx] === undefined || row[idx] === null || row[idx] === '') return null;
            const str = String(row[idx]).replace(',', '.').trim();
            const n = parseFloat(str);
            return (!isNaN(n) && n >= 0 && n <= 10) ? Math.round(n * 100) / 100 : null;
          };

          studentsGrades.push({
            code, name,
            grades: {
              hk1: {
                hs1: [g(gradeCols[0]), g(gradeCols[1]), g(gradeCols[2]), g(gradeCols[3])],
                hs2: g(gradeCols[4]),
                hs3: g(gradeCols[5])
              },
              hk2: {
                hs1: [g(gradeCols[6]), g(gradeCols[7]), g(gradeCols[8]), g(gradeCols[9])],
                hs2: g(gradeCols[10]),
                hs3: g(gradeCols[11])
              }
            }
          });
        }

        if (studentsGrades.length === 0) {
          showError('Không tìm thấy dữ liệu điểm trong file.');
          return;
        }

        const res = await api('POST', `/api/classes/${classId}/import-grades`, { studentsGrades });
        alert(`✅ Đã cập nhật điểm cho ${res.updated} học sinh!`);
        // Reload dữ liệu
        await loadAllData();
        renderCurrentClass();
        if (onComplete) onComplete();
      } catch (err) {
        if (err.message !== 'Unauthorized') showError('Lỗi import: ' + err.message);
      }
    };
    reader.readAsBinaryString(file);
  };
  input.click();
}

// Tải file mẫu Excel điểm
function doDownloadGradeTemplate(classId) {
  const cls = appData.find(c => c.id === classId);
  const headers = [
    'Mã học sinh', 'Họ và tên',
    'HK1 Điểm 1', 'HK1 Điểm 2', 'HK1 Điểm 3', 'HK1 Điểm 4',
    'HK1 Giữa kì', 'HK1 Cuối kì',
    'HK2 Điểm 1', 'HK2 Điểm 2', 'HK2 Điểm 3', 'HK2 Điểm 4',
    'HK2 Giữa kì', 'HK2 Cuối kì'
  ];

  // Helper định dạng điểm số dạng text/chuỗi luôn có dấu chấm (.)
  const formatGrade = (val) => {
    if (val === null || val === undefined || val === '') return '';
    const n = typeof val === 'number' ? val : parseFloat(String(val).replace(',', '.'));
    if (isNaN(n)) return '';
    return String(n); // Chuỗi với dấu chấm, ví dụ "8.5", "9"
  };

  const data = [];
  if (cls && cls.students) {
    cls.students.forEach(s => {
      const g = s.grades || { hk1: { hs1: [null,null,null,null], hs2: null, hs3: null }, hk2: { hs1: [null,null,null,null], hs2: null, hs3: null } };
      const hk1Hs1 = (g.hk1 && g.hk1.hs1) || [null,null,null,null];
      const hk2Hs1 = (g.hk2 && g.hk2.hs1) || [null,null,null,null];
      data.push([
        s.code || '', s.name,
        formatGrade(hk1Hs1[0]), formatGrade(hk1Hs1[1]), formatGrade(hk1Hs1[2]), formatGrade(hk1Hs1[3]),
        formatGrade(g.hk1 ? g.hk1.hs2 : null), formatGrade(g.hk1 ? g.hk1.hs3 : null),
        formatGrade(hk2Hs1[0]), formatGrade(hk2Hs1[1]), formatGrade(hk2Hs1[2]), formatGrade(hk2Hs1[3]),
        formatGrade(g.hk2 ? g.hk2.hs2 : null), formatGrade(g.hk2 ? g.hk2.hs3 : null)
      ]);
    });
  }

  // Thêm dòng mẫu nếu lớp rỗng (dạng chuỗi với dấu chấm)
  if (data.length === 0) {
    data.push(['HS001', 'Nguyễn Văn A', '8.5', '9.0', '7.5', '8.0', '8.5', '9.0', '8.0', '8.5', '9.0', '8.5', '8.5', '9.5']);
  }

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([headers, ...data]);
  
  // Thử thêm màu sắc cơ bản cho header nếu thư viện hỗ trợ style
  for (let c = 0; c < 14; c++) {
    const cellRef = XLSX.utils.encode_cell({ r: 0, c: c });
    if (!ws[cellRef]) continue;
    ws[cellRef].s = {
      font: { bold: true, color: { rgb: "FFFFFF" } },
      fill: { fgColor: { rgb: c < 2 ? "475569" : (c < 8 ? "3B82F6" : "10B981") } },
      alignment: { horizontal: "center" }
    };
  }

  // Đảm bảo tất cả các ô điểm từ cột thứ 3 trở đi đều có định dạng Text dạng chuỗi với dấu chấm (.)
  for (let r = 1; r <= data.length; r++) {
    for (let c = 2; c < 14; c++) {
      const cellRef = XLSX.utils.encode_cell({ r, c });
      if (ws[cellRef]) {
        const strVal = String(ws[cellRef].v !== undefined && ws[cellRef].v !== null ? ws[cellRef].v : '').replace(',', '.');
        ws[cellRef].t = 's'; // Ép kiểu string/text
        ws[cellRef].v = strVal;
        ws[cellRef].w = strVal;
        ws[cellRef].z = '@'; // Format Text trong Excel
      }
    }
  }

  ws['!cols'] = [
    { wch: 14 }, { wch: 24 },
    { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 11 },
    { wch: 13 }, { wch: 13 },
    { wch: 11 }, { wch: 11 }, { wch: 11 }, { wch: 11 },
    { wch: 13 }, { wch: 13 }
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Bang diem');
  XLSX.writeFile(wb, 'Mau_nhap_diem.xlsx');
}


// ─── Token helpers ────────────────────────────────────────────────────────
function getToken() {
  return sessionStorage.getItem('adminToken');
}
function setToken(token) {
  sessionStorage.setItem('adminToken', token);
}
function clearToken() {
  sessionStorage.removeItem('adminToken');
}

// Định danh phiên làm việc của trình duyệt này (Client ID)
// Giúp server nhận biết để không gửi ngược SSE về chính máy đang thao tác
const currentSessionClientId = 'client_' + Math.random().toString(36).substring(2, 11) + Date.now().toString(36);

// --- API helper ---
async function api(method, path, body) {
  const headers = { 
    'Content-Type': 'application/json',
    'x-client-id': currentSessionClientId
  };
  const token   = getToken();
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // Bỏ qua lỗi 401/403 (không tính là hết hạn session) đối với API đăng nhập và API xác thực mật khẩu
  if ((res.status === 401 || res.status === 403) && path !== '/api/admin/login' && !path.includes('/verify-password') && !path.includes('/redeem-hs1')) {
    handleSessionExpired();
    throw new Error('Unauthorized');
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Loi server ${res.status}`);
  return data;
}

function handleSessionExpired() {
  clearToken();
  isAdmin = false;
  isEditingMode = false;
  updateAdminUI();
  renderCurrentClass();
  document.getElementById('session-expired-modal').classList.add('show');
}


// ─── Theme state (chỉ lưu local để tránh chớp màn hình khi tải trang, bản thật lấy từ server) ──
let themeState = { name: 'default', useFrames: false, customBg: null };

async function saveThemeToServer(patch) {
  try {
    await api('PATCH', '/api/settings', patch);
    Object.assign(themeState, patch);
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

function applyTheme() {
  document.body.className = `theme-${themeState.name}`;
  if (isAdmin) document.body.classList.add('is-admin');
  if (isEditingMode) document.body.classList.add('is-editing');

  const checkbox = document.getElementById('toggle-frames');
  if (checkbox) checkbox.checked = themeState.useFrames;

  const appBg       = document.getElementById('app-background');
  const clearBgBtn  = document.getElementById('clear-custom-bg');

  if (themeState.customBg) {
    appBg.style.backgroundImage = `url(${themeState.customBg})`;
    document.body.classList.add('custom-bg-active');
    if (clearBgBtn) clearBgBtn.style.display = 'inline-block';
  } else {
    appBg.style.backgroundImage = '';
    document.body.classList.remove('custom-bg-active');
    if (clearBgBtn) clearBgBtn.style.display = 'none';
  }

  document.querySelectorAll('.theme-option').forEach(opt => {
    opt.classList.toggle('selected', opt.dataset.theme === themeState.name);
  });

  // Nếu rời khỏi giao diện Tết thì gỡ ngay biểu cảm Tết (nếu đang hiển thị)
  if (themeState.name !== 'tet' && typeof window.resetMascotTetReaction === 'function') {
    window.resetMascotTetReaction();
  }
}

// ─── Render helpers (dùng createElement thay vì innerHTML để chống XSS) ──
function createEl(tag, opts = {}) {
  const el = document.createElement(tag);
  if (opts.id) el.id = opts.id;
  if (opts.className) el.className = opts.className;
  if (opts.text !== undefined) el.textContent = opts.text;
  if (opts.title) el.title = opts.title;
  if (opts.attrs) Object.entries(opts.attrs).forEach(([k, v]) => el.setAttribute(k, v));
  return el;
}

function renderClassTabs() {
  const container = document.getElementById('class-tabs');
  container.innerHTML = '';

  let draggedItem = null;

  appData.forEach((cls, index) => {
    // Ẩn lớp nếu không phải chế độ chỉnh sửa (áp dụng cho cả khách và admin đang xem)
    if (!isEditingMode && cls.isHidden) return;

    const btn = createEl('button', { className: `tab-btn${cls.id === currentClassId ? ' active' : ''}`, text: cls.name });
    
    // Đánh dấu lớp ẩn bằng icon
    if (cls.isHidden) {
      btn.innerHTML = `<i class="fa-solid fa-eye-slash" style="margin-right: 4px; font-size: 0.8em;"></i> ` + cls.name;
      btn.style.opacity = '0.6';
    }
    
    btn.dataset.index = index;
    btn.dataset.id = cls.id;

    if (isEditingMode) {
      btn.setAttribute('draggable', 'true');
      btn.style.cursor = 'grab';

      btn.addEventListener('dragstart', function(e) {
        draggedItem = this;
        setTimeout(() => this.classList.add('dragging'), 0);
      });

      btn.addEventListener('dragend', function() {
        this.classList.remove('dragging');
        document.querySelectorAll('.tab-btn').forEach(el => el.classList.remove('drag-over'));
        draggedItem = null;
      });

      btn.addEventListener('dragover', function(e) {
        e.preventDefault();
        if (this !== draggedItem) {
          this.classList.add('drag-over');
        }
      });

      btn.addEventListener('dragleave', function() {
        this.classList.remove('drag-over');
      });

      btn.addEventListener('drop', async function(e) {
        e.preventDefault();
        this.classList.remove('drag-over');
        if (this !== draggedItem) {
          const fromIndex = parseInt(draggedItem.dataset.index, 10);
          const toIndex = parseInt(this.dataset.index, 10);
          
          // Reorder locally
          const movedClass = appData.splice(fromIndex, 1)[0];
          appData.splice(toIndex, 0, movedClass);
          
          renderClassTabs();

          // Sync with server
          try {
            const classIds = appData.map(c => c.id);
            await api('PATCH', '/api/classes/reorder', { classIds });
          } catch (err) {
            if (err.message !== 'Unauthorized') showError('Lỗi khi lưu vị trí lớp: ' + err.message);
          }
        }
      });
    }

    btn.addEventListener('click', () => {
      currentClassId = cls.id;
      renderClassTabs();
      renderCurrentClass();
    });
    container.appendChild(btn);
  });
}

function getCurrentClass() {
  return appData.find(c => c.id === currentClassId) || null;
}

function renderCurrentClass() {
  const cls            = getCurrentClass();
  const nameEl         = document.getElementById('current-class-name');
  const gridEl         = document.getElementById('student-grid');
  const classInfoEl    = document.querySelector('.class-info');
  const addContainer   = document.getElementById('add-student-container');
  const eventsContainer = document.getElementById('events-container');
  const sectionTabsEl = document.getElementById('section-tabs');

  if (!cls) {
    classInfoEl.style.display = 'none';
    addContainer.style.display = 'none';
    sectionTabsEl.style.display = 'none';
    gridEl.innerHTML = '';
    eventsContainer.innerHTML = '';
    const p = createEl('p', { text: 'Chưa có lớp học nào. Hãy tạo một lớp mới!', className: 'empty-msg' });
    p.style.cssText = 'text-align:center;width:100%;color:#888;';
    gridEl.appendChild(p);
    return;
  }

  classInfoEl.style.display = 'flex';
  sectionTabsEl.style.display = 'flex';
  if (addContainer) addContainer.style.display = '';
  nameEl.textContent = cls.name;
  
  const hideBtn = document.getElementById('toggle-hide-class-btn');
  if (hideBtn) {
    if (cls.isHidden) {
      hideBtn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
      hideBtn.style.color = '#ef4444'; // Red-ish to indicate hidden
      hideBtn.title = 'Lớp này đang bị Ẩn (Nhấn để Hiện)';
    } else {
      hideBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
      hideBtn.style.color = '#10b981'; // Green-ish to indicate visible
      hideBtn.title = 'Lớp này đang Hiện (Nhấn để Ẩn)';
    }
  }

  // Render multi GIFs/images beside class name
  const gifsContainer = document.getElementById('current-class-gifs');
  if (gifsContainer) {
    gifsContainer.innerHTML = '';
    let urls = Array.isArray(cls.gifUrls) ? [...cls.gifUrls] : [];
    if (cls.gifUrl && !urls.includes(cls.gifUrl)) urls.unshift(cls.gifUrl);

    urls.forEach((url, index) => {
      if (!url) return;
      const itemWrapper = document.createElement('div');
      itemWrapper.style.cssText = 'position: relative; display: inline-block; margin-left: 4px;';

      const img = document.createElement('img');
      img.src = url;
      img.alt = 'Trang trí lớp';
      img.style.cssText = 'max-height: 55px; vertical-align: middle; object-fit: contain; background: transparent; border: none; outline: none;';
      itemWrapper.appendChild(img);

      if (isAdmin && isEditingMode) {
        const deleteBtn = document.createElement('button');
        deleteBtn.innerHTML = '×';
        deleteBtn.title = 'Xóa ảnh này';
        deleteBtn.style.cssText = 'position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; border-radius: 50%; background: #FF4D4D; color: white; border: 2px solid white; font-size: 14px; font-weight: bold; cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 2px 5px rgba(0,0,0,0.3); padding: 0; line-height: 1; z-index: 10; transition: transform 0.15s ease;';
        deleteBtn.onmouseover = () => deleteBtn.style.transform = 'scale(1.2)';
        deleteBtn.onmouseout = () => deleteBtn.style.transform = 'scale(1)';

        deleteBtn.onclick = async (e) => {
          e.stopPropagation();
          urls.splice(index, 1);
          try {
            const patchRes = await api('PATCH', '/api/classes/' + currentClassId, {
              gifUrls: urls,
              gifUrl: urls[0] || null
            });
            cls.gifUrls = patchRes.gifUrls;
            cls.gifUrl = patchRes.gifUrl;
            renderCurrentClass();
          } catch (err) {
            if (err.message !== 'Unauthorized') showError(err.message);
          }
        };
        itemWrapper.appendChild(deleteBtn);
      }
      gifsContainer.appendChild(itemWrapper);
    });
  }

  gridEl.innerHTML = '';

  if (cls.students.length === 0) {
    const p = createEl('p', { text: 'Lớp này chưa có học sinh.' });
    p.style.cssText = 'text-align:center;width:100%;color:#888;';
    gridEl.appendChild(p);
  } else {
    const allPts = cls.students.map(s => s.points);
    const maxPts = Math.max(...allPts);
    const allSame = allPts.every(p => p === allPts[0]);
    // If all students have the same score, set maxPts to -1 so nobody gets the crown
    const effectiveMax = allSame ? -1 : maxPts;
    cls.students.forEach(student => renderStudentCard(student, cls.id, effectiveMax));

    // ─── Drag-to-reorder học sinh (chỉ khi admin bật chỉnh sửa) ───
    if (isAdmin && isEditingMode) {
      let dragSrcId = null;

      gridEl.querySelectorAll('.student-card').forEach(card => {
        card.setAttribute('draggable', 'true');

        card.addEventListener('dragstart', function(e) {
          // Không kích hoạt kéo thả thẻ nếu người dùng đang bấm nút hoặc input
          if (e.target.closest('button') || e.target.tagName === 'INPUT') {
            e.preventDefault();
            return;
          }
          dragSrcId = this.dataset.studentId;
          setTimeout(() => this.classList.add('student-dragging'), 0);
          e.dataTransfer.effectAllowed = 'move';
        });

        card.addEventListener('dragend', function() {
          this.classList.remove('student-dragging');
          gridEl.querySelectorAll('.student-card').forEach(c => c.classList.remove('student-drag-over'));
          dragSrcId = null;
        });

        card.addEventListener('dragover', function(e) {
          e.preventDefault();
          e.dataTransfer.dropEffect = 'move';
          if (this.dataset.studentId !== dragSrcId) {
            gridEl.querySelectorAll('.student-card').forEach(c => c.classList.remove('student-drag-over'));
            this.classList.add('student-drag-over');
          }
        });

        card.addEventListener('dragleave', function() {
          this.classList.remove('student-drag-over');
        });

        card.addEventListener('drop', async function(e) {
          e.preventDefault();
          this.classList.remove('student-drag-over');
          const toId = this.dataset.studentId;
          if (!dragSrcId || dragSrcId === toId) return;

          // Reorder locally
          const clsObj = appData.find(c => c.id === cls.id);
          if (!clsObj) return;
          const fromIdx = clsObj.students.findIndex(s => s.id === dragSrcId);
          const toIdx   = clsObj.students.findIndex(s => s.id === toId);
          if (fromIdx === -1 || toIdx === -1) return;
          const [moved] = clsObj.students.splice(fromIdx, 1);
          clsObj.students.splice(toIdx, 0, moved);

          // Re-render ngay lập tức (không cần chờ server)
          renderCurrentClass();

          // Sync lên server
          try {
            const studentIds = clsObj.students.map(s => s.id);
            await api('PATCH', `/api/classes/${cls.id}/students/reorder`, { studentIds });
          } catch (err) {
            if (err.message !== 'Unauthorized') showError('Lỗi khi lưu thứ tự học sinh: ' + err.message);
          }
        });
      });
    }
  }
  
  renderSeatingChart(cls);
  renderEvents(cls);
  renderAnnouncements(cls);
  renderWheel(cls);
  renderDuckRaceSection(cls);

  // Cập nhật lịch sử điểm cho mọi người (kể cả không phải admin)
  renderHistoryPanel(cls.id);

  // Đảm bảo hiển thị đúng section hiện tại
  switchSection(currentSection);
}

// ─── Events (Upcoming Events) ─────────────────────────────────────────────

// Lưu ảnh đã chỉnh sửa lên server
async function doSaveEventImage(classId, eventId, dataUrl) {
  try {
    const cls = appData.find(c => c.id === classId);
    if (!cls) return;
    const evt = cls.events && cls.events.find(e => e.id === eventId);
    if (!evt) return;
    // Update in memory immediately
    evt.imageUrl = dataUrl;
    // Call the correct API endpoint
    const token = getToken();
    const resp = await fetch('/api/classes/' + classId + '/events/' + eventId, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({ imageUrl: dataUrl })
    });
    if (!resp.ok) {
      const errData = await resp.json().catch(() => ({}));
      throw new Error(errData.error || 'Server trả về lỗi ' + resp.status);
    }
    showCustomAlert('Đã lưu', 'Ảnh và nét vẽ đã được lưu thành công!');
  } catch (err) {
    showCustomAlert('Lỗi', 'Không thể lưu ảnh: ' + err.message);
  }
}


// ──────────────────────────────────────────────────────────────
//  IMAGE EDITOR (Fabric.js)
// ──────────────────────────────────────────────────────────────
let _fabricCanvas = null;
let _editorSaveCallback = null;
let _editorHasChanges = false;
let _undoHistory = [];
let _isHistoryLocked = false;

function saveEditorHistory() {
  if (_isHistoryLocked || !_fabricCanvas) return;
  _undoHistory.push(JSON.stringify(_fabricCanvas.toJSON()));
  if (_undoHistory.length > 50) _undoHistory.shift();
}

function undoEditorHistory() {
  if (_undoHistory.length <= 1 || !_fabricCanvas) return;
  _isHistoryLocked = true;
  _undoHistory.pop(); // remove current state
  const prevState = _undoHistory[_undoHistory.length - 1];
  _fabricCanvas.loadFromJSON(prevState, function() {
    _fabricCanvas.renderAll();
    _isHistoryLocked = false;
    _editorHasChanges = true;
  });
}

function openImageEditor(imageUrl, onSave) {
  _editorSaveCallback = onSave;
  _editorHasChanges = false;
  _undoHistory = [];
  _isHistoryLocked = false;

  const modal = document.getElementById('image-editor-modal');
  modal.classList.add('show');

  // Dispose previous instance
  if (_fabricCanvas) {
    _fabricCanvas.dispose();
    _fabricCanvas = null;
  }

  // Load image first to get original dimensions
  const tempImg = new Image();
  tempImg.crossOrigin = 'Anonymous';
  tempImg.onload = () => {
    const origW = tempImg.naturalWidth;
    const origH = tempImg.naturalHeight;

    // Canvas = original image size (preserve quality 1:1)
    _fabricCanvas = new fabric.Canvas('image-editor-canvas', {
      width: origW,
      height: origH,
      backgroundColor: '#ffffff',
      enableRetinaScaling: false, // Prevents GPU buffer flickering on 4K Touch TV displays
      renderOnAddRemove: true,
      stateful: false // Disables heavy internal object state tracking per touch stroke
    });

    // GPU Hardware Acceleration fix for Touch TVs
    if (_fabricCanvas.upperCanvasEl) {
      _fabricCanvas.upperCanvasEl.style.transform = 'translateZ(0)';
      _fabricCanvas.upperCanvasEl.style.willChange = 'transform';
      _fabricCanvas.upperCanvasEl.style.backfaceVisibility = 'hidden';
      _fabricCanvas.upperCanvasEl.style.touchAction = 'none';
    }
    if (_fabricCanvas.lowerCanvasEl) {
      _fabricCanvas.lowerCanvasEl.style.transform = 'translateZ(0)';
      _fabricCanvas.lowerCanvasEl.style.willChange = 'transform';
      _fabricCanvas.lowerCanvasEl.style.backfaceVisibility = 'hidden';
    }

    // Load as background at full 1:1 quality (no scaling)
    fabric.Image.fromURL(imageUrl, (img) => {
      img.set({ left: 0, top: 0, selectable: false, evented: false, scaleX: 1, scaleY: 1 });
      _fabricCanvas.add(img);
      _fabricCanvas.sendToBack(img);
      _fabricCanvas.renderAll();
      saveEditorHistory(); // Save initial state
    }, { crossOrigin: 'Anonymous' });

    // Debounced history save to prevent lag during rapid touch stroke additions
    let historyDebounceTimer = null;
    const debouncedSaveHistory = () => {
      _editorHasChanges = true;
      if (historyDebounceTimer) clearTimeout(historyDebounceTimer);
      historyDebounceTimer = setTimeout(() => {
        saveEditorHistory();
      }, 300);
    };

    _fabricCanvas.on('object:added', debouncedSaveHistory);
    _fabricCanvas.on('object:modified', debouncedSaveHistory);
    _fabricCanvas.on('object:removed', debouncedSaveHistory);

    // Disable object selection while free drawing for smooth touch performance
    _fabricCanvas.on('mouse:down', () => {
      if (_fabricCanvas.isDrawingMode) {
        _fabricCanvas.skipTargetFind = true;
      }
    });
    _fabricCanvas.on('mouse:up', () => {
      _fabricCanvas.skipTargetFind = false;
    });
    
    // Disable interaction for non-admin (view only)
    if (!isAdmin) {
      _fabricCanvas.selection = false;
      _fabricCanvas.isDrawingMode = false;
      _fabricCanvas.forEachObject(obj => { obj.selectable = false; obj.evented = false; });
    }

    // Show/hide tools based on role
    const adminTools = document.getElementById('editor-admin-tools');
    const saveBtn = document.getElementById('editor-save-btn');
    const roleBadge = document.getElementById('editor-role-badge');
    if (isAdmin) {
      if (adminTools) adminTools.style.display = 'flex';
      if (saveBtn) saveBtn.style.display = 'flex';
      if (roleBadge) { roleBadge.textContent = '👑 Admin'; roleBadge.style.background = '#c05621'; roleBadge.style.color = '#fff'; }
    } else {
      if (adminTools) adminTools.style.display = 'none';
      if (saveBtn) saveBtn.style.display = 'none';
      if (roleBadge) { roleBadge.textContent = '👁️ Xem'; roleBadge.style.background = '#2d3748'; roleBadge.style.color = '#a0aec0'; }
    }

    // Toolbar bindings
    setupEditorToolbar(origW, origH);

    // Close button
    document.getElementById('editor-close-btn').onclick = () => closeImageEditor(false);

    // Save button (admin only)
    document.getElementById('editor-save-btn').onclick = () => saveImageEditor(origW, origH);
  };
  tempImg.onerror = () => {
    showCustomAlert('Lỗi', 'Không thể tải ảnh để chỉnh sửa. Vui lòng thử lại.');
  };
  tempImg.src = imageUrl;
}

function setupEditorToolbar(origW, origH) {
  const drawBtn = document.getElementById('editor-draw-btn');
  const eraserBtn = document.getElementById('editor-eraser-btn');
  const colorPicker = document.getElementById('editor-color-picker');
  const textBtn = document.getElementById('editor-text-btn');
  const emojiBtn = document.getElementById('editor-emoji-btn');
  const zoomInBtn = document.getElementById('editor-zoom-in-btn');
  const zoomOutBtn = document.getElementById('editor-zoom-out-btn');
  const resetZoomBtn = document.getElementById('editor-reset-zoom-btn');

  // Helper: deactivate all draw modes
  function setDrawMode(mode) {
    _fabricCanvas.isDrawingMode = false;
    drawBtn.classList.remove('active');
    if (eraserBtn) eraserBtn.classList.remove('active');
    if (mode === 'draw') {
      _fabricCanvas.isDrawingMode = true;
      _fabricCanvas.freeDrawingBrush = new fabric.PencilBrush(_fabricCanvas);
      _fabricCanvas.freeDrawingBrush.color = colorPicker.value;
      _fabricCanvas.freeDrawingBrush.width = 4;
      drawBtn.classList.add('active');
      // Khi vẽ: tắt cursor grab để dùng cursor bút
      const cc = document.getElementById('editor-canvas-container');
      if (cc) cc.style.cursor = 'crosshair';
    } else if (mode === 'eraser') {
      _fabricCanvas.isDrawingMode = true;
      // Simulate eraser with white wide brush
      _fabricCanvas.freeDrawingBrush = new fabric.PencilBrush(_fabricCanvas);
      _fabricCanvas.freeDrawingBrush.color = '#ffffff';
      _fabricCanvas.freeDrawingBrush.width = 22;
      if (eraserBtn) eraserBtn.classList.add('active');
      const cc = document.getElementById('editor-canvas-container');
      if (cc) cc.style.cursor = 'cell';
    } else {
      // Chế độ bình thường: trả về grab nếu đang zoom
      const cc = document.getElementById('editor-canvas-container');
      if (cc) cc.style.cursor = 'default';
    }
  }

  // Draw toggle
  let currentMode = 'none';
  drawBtn.onclick = () => {
    currentMode = currentMode === 'draw' ? 'none' : 'draw';
    setDrawMode(currentMode);
  };

  // Eraser toggle
  if (eraserBtn) {
    eraserBtn.onclick = () => {
      currentMode = currentMode === 'eraser' ? 'none' : 'eraser';
      setDrawMode(currentMode);
    };
  }

  // Color picker — applies to both free drawing and selected objects
  colorPicker.oninput = () => {
    if (_fabricCanvas.isDrawingMode && currentMode === 'draw') {
      _fabricCanvas.freeDrawingBrush.color = colorPicker.value;
    }
    const active = _fabricCanvas.getActiveObject();
    if (active) {
      if (active.type === 'i-text' || active.type === 'text') {
        active.set('fill', colorPicker.value);
      } else {
        active.set('stroke', colorPicker.value);
      }
      _fabricCanvas.renderAll();
    }
  };

  // Add text
  textBtn.onclick = () => {
    currentMode = 'none';
    setDrawMode('none');
    const text = new fabric.IText('Gõ nội dung vào đây...', {
      left: 100, top: 100,
      fontFamily: 'Arial',
      fill: colorPicker.value,
      fontSize: 24,
      editable: true
    });
    _fabricCanvas.add(text);
    _fabricCanvas.setActiveObject(text);
    text.enterEditing();
    _fabricCanvas.renderAll();
  };

  // Emoji picker panel
  emojiBtn.onclick = () => {
    currentMode = 'none';
    setDrawMode('none');
    showEmojiPicker(colorPicker.value);
  };

  // Undo button
  const undoBtn = document.getElementById('editor-undo-btn');
  if (undoBtn) {
    undoBtn.onclick = () => undoEditorHistory();
  }

  // Zoom — tự động tính toán tỷ lệ phóng to tối đa vừa khít màn hình
  const canvasContainer = document.getElementById('editor-canvas-container');
  
  // Kích thước khả dụng của khung chứa
  const containerW = canvasContainer.clientWidth || (window.innerWidth * 0.96);
  const containerH = canvasContainer.clientHeight || (window.innerHeight * 0.85);
  // Tính tỷ lệ để ảnh phóng to nhất có thể theo cả chiều ngang và dọc
  const fitZoom = Math.min((containerW - 24) / origW, (containerH - 24) / origH);
  const defaultZoom = Math.max(parseFloat(fitZoom.toFixed(2)), 0.1);
  let currentZoom = defaultZoom;

  function isCanvasOverflowing() {
    return (origW * currentZoom > canvasContainer.clientWidth) || (origH * currentZoom > canvasContainer.clientHeight);
  }

  // Cập nhật applyZoom để luôn khởi tạo brush (sửa lỗi Fabric không nhận sự kiện khi chưa dùng bút)
  function applyZoom(zoom) {
    currentZoom = zoom;
    _fabricCanvas.setZoom(currentZoom);
    
    const newWidth = origW * currentZoom;
    const newHeight = origH * currentZoom;
    
    _fabricCanvas.setDimensions({
      width: newWidth,
      height: newHeight
    });
    
    // Khởi tạo brush ảo để đánh thức các sự kiện chuột của Fabric
    if (!_fabricCanvas.freeDrawingBrush) {
      _fabricCanvas.freeDrawingBrush = new fabric.PencilBrush(_fabricCanvas);
    }
    
    // Tắt flex center nếu canvas to hơn container để thanh cuộn hoạt động đúng từ góc trên trái
    // Nếu canvas nhỏ hơn container, bật lại flex center để ảnh luôn nằm giữa
    if (newWidth > canvasContainer.clientWidth || newHeight > canvasContainer.clientHeight) {
      canvasContainer.style.display = 'block';
      canvasContainer.style.cursor = 'grab';
    } else {
      canvasContainer.style.display = 'flex';
      canvasContainer.style.alignItems = 'center';
      canvasContainer.style.justifyContent = 'center';
      canvasContainer.style.cursor = 'default';
    }
  }

  // Áp dụng zoom cực đại vừa khít màn hình ngay khi mở ảnh
  applyZoom(currentZoom);

  zoomInBtn.onclick = () => applyZoom(Math.min(currentZoom + 0.25, 5));
  zoomOutBtn.onclick = () => applyZoom(Math.max(currentZoom - 0.25, 0.1));
  resetZoomBtn.onclick = () => {
    applyZoom(defaultZoom);
    canvasContainer.scrollLeft = 0;
    canvasContainer.scrollTop = 0;
  };

  // ── Drag-to-Pan (kéo ảnh sau khi zoom) - Dùng chuẩn Fabric ──────────────────────
  
  _fabricCanvas.on('mouse:down', function(opt) {
    if (this.isDrawingMode || !isCanvasOverflowing()) return;
    
    // Bỏ qua nếu click trúng object (chữ, sticker)
    if (opt.target && opt.target.selectable !== false) return;

    this.isDragging = true;
    this.selection = false;
    const e = opt.e;
    this.lastPosX = e.clientX !== undefined ? e.clientX : (e.touches ? e.touches[0].clientX : 0);
    this.lastPosY = e.clientY !== undefined ? e.clientY : (e.touches ? e.touches[0].clientY : 0);
    canvasContainer.style.cursor = 'grabbing';
  });

  _fabricCanvas.on('mouse:move', function(opt) {
    if (!this.isDragging) return;
    const e = opt.e;
    const clientX = e.clientX !== undefined ? e.clientX : (e.touches ? e.touches[0].clientX : 0);
    const clientY = e.clientY !== undefined ? e.clientY : (e.touches ? e.touches[0].clientY : 0);
    
    const dx = clientX - this.lastPosX;
    const dy = clientY - this.lastPosY;
    
    canvasContainer.scrollLeft -= dx;
    canvasContainer.scrollTop -= dy;
    
    this.lastPosX = clientX;
    this.lastPosY = clientY;
  });

  _fabricCanvas.on('mouse:up', function(opt) {
    if (!this.isDragging) return;
    this.isDragging = false;
    canvasContainer.style.cursor = isCanvasOverflowing() ? 'grab' : 'default';
    if (isAdmin && !this.isDrawingMode) {
      this.selection = true;
    }
  });

  // ── Delete/Backspace key: remove selected objects ─────────────────────────
  function handleEditorKeyDown(e) {
    const modal = document.getElementById('image-editor-modal');
    if (!modal || !modal.classList.contains('show')) return;
    if (!_fabricCanvas) return;
    // Don't delete while typing inside text box
    const active = _fabricCanvas.getActiveObject();
    if (active && (active.type === 'i-text' || active.type === 'text') && active.isEditing) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'Z')) {
      undoEditorHistory();
      e.preventDefault();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      const selected = _fabricCanvas.getActiveObjects();
      if (selected && selected.length > 0) {
        // Don't allow deleting the background image (selectable = false)
        selected.forEach(obj => {
          if (obj.selectable !== false) _fabricCanvas.remove(obj);
        });
        _fabricCanvas.discardActiveObject();
        _fabricCanvas.renderAll();
        _editorHasChanges = true;
        e.preventDefault();
      }
    }
  }
  // Remove old listener if any, then add fresh
  document.removeEventListener('keydown', window._editorKeyHandler);
  window._editorKeyHandler = handleEditorKeyDown;
  document.addEventListener('keydown', window._editorKeyHandler);
}

function showEmojiPicker(color) {
  // Remove existing picker
  const old = document.getElementById('emoji-picker-panel');
  if (old) { old.remove(); return; }

  const emojis = ["😀","😂","😍","🥰","😎","🤩","😜","🤔","😴","🤗","🎉","🎊","🎈","🎁","🏆","🥇","⭐","🌟","💯","🔥","❤️","💙","💚","💛","💜","🖤","💖","💝","💪","👏","📚","📖","✏️","📝","🖊️","📐","📏","🎒","🏫","📓","🌸","🌺","🌻","🌈","☀️","🌙","⛅","🍎","🍊","🍋","🐶","🐱","🐼","🐨","🐸","🦊","🐝","🦋","🌴","🌵","🚀","🎸","🎮","🎯","🏅","🛸","💡","🔮","🌍","🏖️","👋","✌️","🤙","🙌","🫶","🤝","🙏","💪","🎓","🧠"];

  const panel = document.createElement('div');
  panel.id = 'emoji-picker-panel';
  panel.style.cssText = `
    position: fixed; z-index: 99999;
    top: 70px; left: 50%; transform: translateX(-50%);
    background: #1a202c; border: 1px solid #4a5568; border-radius: 12px;
    padding: 12px; display: flex; flex-wrap: wrap; gap: 6px;
    max-width: 380px; max-height: 260px; overflow-y: auto;
    box-shadow: 0 8px 30px rgba(0,0,0,0.5);
  `;

  emojis.forEach(emoji => {
    const btn = document.createElement('button');
    btn.textContent = emoji;
    btn.style.cssText = 'font-size: 1.5rem; background: transparent; border: none; cursor: pointer; padding: 4px; border-radius: 4px; transition: background 0.15s;';
    btn.onmouseover = () => btn.style.background = '#4a5568';
    btn.onmouseout = () => btn.style.background = 'transparent';
    btn.onclick = () => {
      const text = new fabric.IText(emoji, {
        left: 120, top: 120,
        fontSize: 36,
        selectable: true
      });
      _fabricCanvas.add(text);
      _fabricCanvas.setActiveObject(text);
      _fabricCanvas.renderAll();
      panel.remove();
    };
    panel.appendChild(btn);
  });

  // Close on outside click
  setTimeout(() => {
    document.addEventListener('click', function outsideHandler(e) {
      if (!panel.contains(e.target) && e.target.id !== 'editor-emoji-btn') {
        panel.remove();
        document.removeEventListener('click', outsideHandler);
      }
    });
  }, 100);

  document.body.appendChild(panel);
}

function closeImageEditor(skipConfirm) {
  if (!skipConfirm && _editorHasChanges && isAdmin) {
    // Boost confirm modal z-index ABOVE image editor modal so it appears on top
    const alertModal = document.getElementById('custom-alert-modal');
    if (alertModal) {
      alertModal.style.zIndex = '11000';
    }
    showConfirmModal(
      'Bạn muốn lưu trước khi thoát?',
      'Các thay đổi chưa được lưu sẽ bị mất nếu bạn thoát.',
      () => {
        if (alertModal) alertModal.style.zIndex = '';
        saveImageEditor();
      },
      () => {
        if (alertModal) alertModal.style.zIndex = '';
        _editorHasChanges = false;
        closeImageEditor(true);
      },
      'Lưu & Thoát',
      'Thoát không lưu'
    );
    return;
  }
  const modal = document.getElementById('image-editor-modal');
  modal.classList.remove('show');
  const old = document.getElementById('emoji-picker-panel');
  if (old) old.remove();
  if (_fabricCanvas) {
    _fabricCanvas.dispose();
    _fabricCanvas = null;
  }
  _editorSaveCallback = null;
  _editorHasChanges = false;
}

function saveImageEditor(origW, origH) {
  if (!_fabricCanvas) return;
  // Reset zoom to 1 before exporting to get the correct resolution
  const prevZoom = _fabricCanvas.getZoom();
  _fabricCanvas.setZoom(1);
  const w = origW || _fabricCanvas.getWidth();
  const h = origH || _fabricCanvas.getHeight();
  _fabricCanvas.setDimensions({ width: w, height: h });
  const dataUrl = _fabricCanvas.toDataURL({
    format: 'jpeg',
    quality: 0.92,
    width: w,
    height: h,
    left: 0,
    top: 0
  });
  // Restore zoom after export
  _fabricCanvas.setZoom(prevZoom);
  if (_editorSaveCallback) _editorSaveCallback(dataUrl);
  _editorHasChanges = false;
  closeImageEditor(true);
}

// Generic confirm modal (two buttons)
function showConfirmModal(title, message, onConfirm, onCancel, confirmText = 'Đồng ý', cancelText = 'Hủy') {
  const existing = document.getElementById('custom-alert-modal');
  if (!existing) return;

  document.getElementById('custom-alert-title').textContent = title;
  document.getElementById('custom-alert-message').textContent = message;
  document.getElementById('custom-alert-icon').textContent = '❓';

  const okBtn = document.getElementById('custom-alert-ok-btn');
  okBtn.textContent = confirmText;
  
  // Clean up previous event listeners by cloning if necessary, but here we just overwrite onclick
  okBtn.onclick = () => {
    existing.classList.remove('show');
    if (onConfirm) onConfirm();
    setTimeout(() => { 
      okBtn.textContent = 'Đóng'; 
      document.getElementById('custom-alert-icon').textContent = '⚠️';
    }, 300);
  };

  let cancelBtn = document.getElementById('custom-alert-cancel-btn');
  if (!cancelBtn) {
    cancelBtn = document.createElement('button');
    cancelBtn.id = 'custom-alert-cancel-btn';
    cancelBtn.className = okBtn.className;
    cancelBtn.style.background = '#6b7280';
    cancelBtn.style.flex = '1';
    cancelBtn.style.margin = '0';
    cancelBtn.style.color = 'white';
    cancelBtn.style.border = 'none';
    cancelBtn.style.padding = '11px 24px';
    cancelBtn.style.borderRadius = '10px';
    cancelBtn.style.fontWeight = '700';
    cancelBtn.style.fontSize = '0.95rem';
    cancelBtn.style.cursor = 'pointer';
    cancelBtn.style.transition = 'transform 0.15s';
    okBtn.parentNode.insertBefore(cancelBtn, okBtn);
  }
  
  cancelBtn.textContent = cancelText;
  cancelBtn.style.display = 'flex';
  cancelBtn.style.justifyContent = 'center';
  cancelBtn.style.alignItems = 'center';
  cancelBtn.onclick = () => {
    existing.classList.remove('show');
    cancelBtn.style.display = 'none';
    if (onCancel) onCancel();
    setTimeout(() => { 
      document.getElementById('custom-alert-icon').textContent = '⚠️'; 
    }, 300);
  };

  existing.classList.add('show');
}

function rotateHandbookImage(classId, evt, degrees, imgElement) {
  const tempImg = new Image();
  tempImg.crossOrigin = 'Anonymous';
  tempImg.onload = () => {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    
    if (degrees === 90 || degrees === -90) {
      canvas.width = tempImg.height;
      canvas.height = tempImg.width;
    } else {
      canvas.width = tempImg.width;
      canvas.height = tempImg.height;
    }
    
    if (degrees === 90) {
      ctx.translate(tempImg.height, 0);
      ctx.rotate(90 * Math.PI / 180);
    } else if (degrees === -90) {
      ctx.translate(0, tempImg.width);
      ctx.rotate(-90 * Math.PI / 180);
    } else if (degrees === 180) {
      ctx.translate(tempImg.width, tempImg.height);
      ctx.rotate(180 * Math.PI / 180);
    }
    
    ctx.drawImage(tempImg, 0, 0);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.95);
    
    evt.imageUrl = dataUrl;
    imgElement.src = dataUrl;
    
    doSaveEventImage(classId, evt.id, dataUrl);
  };
  tempImg.src = evt.imageUrl;
}

// ─── Thông Báo (Announcements) ────────────────────────────────────────────

// State for announcement modal
let _annModalClassId = null;
let _annEditId       = null;
let _annImageData    = null; // base64 data URL

function _annFormatDate(ts) {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const yy = d.getFullYear();
  return `${hh}:${mm} – ${dd}/${mo}/${yy}`;
}

function _linkify(htmlText) {
  // 1. Process Markdown links: [text](url)
  let html = htmlText.replace(/\[([^\]]+)\]\((https?:\/\/[^\s\)]+)\)/g, (match, p1, p2) => {
    return `<a href="${p2}" target="_blank" rel="noopener noreferrer">${p1}</a>`;
  });
  
  // 2. Process raw URLs that are not already inside <a> tags
  html = html.replace(/<a\b[^>]*>.*?<\/a>|(https?:\/\/[^\s]+)/gi, (match, url) => {
    if (!url) return match; // It was an <a> tag
    const display = url.length > 60 ? url.substring(0, 57) + '...' : url;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${display}</a>`;
  });
  
  return html;
}

function openAnnouncementModal(classId, editAnn = null) {
  _annModalClassId = classId;
  _annEditId       = editAnn ? editAnn.id : null;
  _annImageData    = editAnn ? editAnn.imageUrl : null;

  const modal    = document.getElementById('announcement-modal');
  const title    = document.getElementById('announcement-modal-title');
  const textarea = document.getElementById('announcement-content');
  const preview  = document.getElementById('announcement-image-preview');
  const previewC = document.getElementById('announcement-image-preview-container');
  const linkPopover = document.getElementById('ann-link-popover');

  title.textContent   = editAnn ? 'Sửa thông báo' : 'Tạo thông báo mới';
  textarea.value      = editAnn ? editAnn.content : '';
  linkPopover.style.display = 'none'; // reset popover

  if (_annImageData) {
    preview.src                = _annImageData;
    previewC.style.display     = 'block';
  } else {
    preview.src                = '';
    previewC.style.display     = 'none';
  }

  modal.classList.add('show');
  textarea.focus();
}

function closeAnnouncementModal() {
  document.getElementById('announcement-modal').classList.remove('show');
  _annModalClassId = null;
  _annEditId       = null;
  _annImageData    = null;
}

async function saveAnnouncement() {
  const content = document.getElementById('announcement-content').value.trim();
  if (!content) {
    document.getElementById('announcement-content').focus();
    return;
  }
  const classId = _annModalClassId;
  const saveBtn = document.getElementById('announcement-save-btn');
  saveBtn.disabled   = true;
  saveBtn.textContent = '⏳ Đang lưu...';

  try {
    if (_annEditId) {
      await api('PATCH', `/api/classes/${classId}/announcements/${_annEditId}`, {
        content,
        imageUrl: _annImageData || null
      });
      const cls = appData.find(c => c.id === classId);
      if (cls && cls.announcements) {
        const ann = cls.announcements.find(a => a.id === _annEditId);
        if (ann) { ann.content = content; ann.imageUrl = _annImageData || null; }
      }
    } else {
      const newAnn = await api('POST', `/api/classes/${classId}/announcements`, {
        content,
        imageUrl: _annImageData || null
      });
      const cls = appData.find(c => c.id === classId);
      if (cls) {
        if (!cls.announcements) cls.announcements = [];
        cls.announcements.push(newAnn);
      }
    }
    closeAnnouncementModal();
    renderAnnouncements(appData.find(c => c.id === classId));
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  } finally {
    saveBtn.disabled    = false;
    saveBtn.textContent = 'Lưu thông báo';
  }
}

async function deleteAnnouncement(classId, annId) {
  if (!confirm('Bạn có chắc muốn xóa thông báo này không?')) return;
  try {
    await api('DELETE', `/api/classes/${classId}/announcements/${annId}`);
    const cls = appData.find(c => c.id === classId);
    if (cls && cls.announcements) {
      cls.announcements = cls.announcements.filter(a => a.id !== annId);
    }
    renderAnnouncements(cls);
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

function renderAnnouncements(cls) {
  const container = document.getElementById('announcements-container');
  if (!container) return;
  container.innerHTML = '';

  const anns = (cls && cls.announcements) ? [...cls.announcements] : [];
  // Sort newest first
  anns.sort((a, b) => b.createdAt - a.createdAt);

  const hasAnns = anns.length > 0;
  if (!hasAnns && !isAdmin) return; // Ẩn section khi không có gì và không phải admin

  const section = document.createElement('div');
  section.className = 'announcements-section';

  // Header
  const header = document.createElement('div');
  header.className = 'announcements-header';
  const h2 = document.createElement('h2');
  h2.innerHTML = '<span class="ann-icon">📢</span> Bảng Tin Lớp Học';
  header.appendChild(h2);

  if (isAdmin) {
    const addBtn = document.createElement('button');
    addBtn.className = 'add-announcement-btn admin-only';
    addBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Đăng thông báo';
    addBtn.onclick = () => openAnnouncementModal(cls.id);
    header.appendChild(addBtn);
  }
  section.appendChild(header);

  // List
  const list = document.createElement('div');
  list.className = 'announcements-list';

  if (!hasAnns) {
    const empty = document.createElement('div');
    empty.className = 'announcements-empty';
    empty.innerHTML = '<span class="empty-icon">📭</span><p>Chưa có thông báo nào. Nhấn <strong>+ Đăng thông báo</strong> để thêm!</p>';
    list.appendChild(empty);
  } else {
    anns.forEach(ann => {
      const card = document.createElement('div');
      card.className = 'announcement-card';

      // Card header
      const cardHeader = document.createElement('div');
      cardHeader.className = 'announcement-card-header';

      const timeEl = document.createElement('div');
      timeEl.className = 'announcement-time';
      timeEl.innerHTML = `<i class="fa-regular fa-clock"></i> ${_annFormatDate(ann.createdAt)}`;
      cardHeader.appendChild(timeEl);

      if (isAdmin) {
        const actions = document.createElement('div');
        actions.className = 'announcement-actions';

        const editBtn = document.createElement('button');
        editBtn.className = 'ann-action-btn ann-edit-btn';
        editBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
        editBtn.title = 'Sửa thông báo';
        editBtn.onclick = () => openAnnouncementModal(cls.id, ann);
        actions.appendChild(editBtn);

        const delBtn = document.createElement('button');
        delBtn.className = 'ann-action-btn ann-delete-btn';
        delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
        delBtn.title = 'Xóa thông báo';
        delBtn.onclick = () => deleteAnnouncement(cls.id, ann.id);
        actions.appendChild(delBtn);

        cardHeader.appendChild(actions);
      }
      card.appendChild(cardHeader);

      // Content (with linkify)
      const contentEl = document.createElement('div');
      contentEl.className = 'announcement-content';
      contentEl.innerHTML = _linkify(ann.content.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'));
      card.appendChild(contentEl);

      // Image
      if (ann.imageUrl || ann.hasImage) {
        if (ann.imageUrl) {
          // Đã có ảnh trong bộ nhớ cục bộ → hiện ngay
          const img = document.createElement('img');
          img.className = 'announcement-image';
          img.src = ann.imageUrl;
          img.alt = 'Ảnh thông báo';
          img.onclick = () => window.open(ann.imageUrl, '_blank');
          card.appendChild(img);
        } else {
          // ⚡ Lazy load ảnh thông báo khi vào màn hình
          const imgWrapper = document.createElement('div');
          imgWrapper.style.cssText = 'min-height:80px;display:flex;align-items:center;justify-content:center;background:#f1f5f9;border-radius:8px;margin-top:8px;';
          imgWrapper.innerHTML = '<i class="fa-solid fa-image" style="font-size:1.5rem;color:#94a3b8"></i>';

          const observer = new IntersectionObserver((entries, obs) => {
            entries.forEach(async entry => {
              if (!entry.isIntersecting) return;
              obs.disconnect();
              try {
                const data = await api('GET', `/api/classes/${cls.id}/announcements/${ann.id}/image`);
                ann.imageUrl = data.imageUrl;
                const img = document.createElement('img');
                img.className = 'announcement-image';
                img.src = data.imageUrl;
                img.alt = 'Ảnh thông báo';
                img.onclick = () => window.open(data.imageUrl, '_blank');
                imgWrapper.replaceWith(img);
              } catch (_) {}
            });
          }, { threshold: 0.1 });
          observer.observe(imgWrapper);
          card.appendChild(imgWrapper);
        }
      }

      list.appendChild(card);
    });
  }

  section.appendChild(list);
  container.appendChild(section);
}

// ─── Setup Announcement Modal Events ─────────────────────────────────────
function setupAnnouncementModal() {
  document.getElementById('announcement-cancel-btn').addEventListener('click', closeAnnouncementModal);
  document.getElementById('announcement-cancel-btn-2').addEventListener('click', closeAnnouncementModal);
  document.getElementById('announcement-save-btn').addEventListener('click', saveAnnouncement);

  document.getElementById('announcement-upload-btn').addEventListener('click', () => {
    document.getElementById('announcement-file-input').click();
  });

  document.getElementById('announcement-file-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      showError('Ảnh quá lớn. Vui lòng chọn ảnh nhỏ hơn 4MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      _annImageData = ev.target.result;
      document.getElementById('announcement-image-preview').src = _annImageData;
      document.getElementById('announcement-image-preview-container').style.display = 'block';
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  });

  document.getElementById('announcement-remove-image-btn').addEventListener('click', () => {
    _annImageData = null;
    document.getElementById('announcement-image-preview').src = '';
    document.getElementById('announcement-image-preview-container').style.display = 'none';
  });

  // --- Link Popover Logic ---
  const insertLinkBtn = document.getElementById('ann-insert-link-btn');
  const linkPopover = document.getElementById('ann-link-popover');
  const linkCancelBtn = document.getElementById('ann-link-cancel-btn');
  const linkInsertBtn = document.getElementById('ann-link-insert-btn');
  const linkText = document.getElementById('ann-link-text');
  const linkUrl = document.getElementById('ann-link-url');
  const textarea = document.getElementById('announcement-content');

  insertLinkBtn.addEventListener('click', () => {
    linkPopover.style.display = 'block';
    // Lấy bôi đen hiện tại (nếu có) làm chữ mặc định
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selection = textarea.value.substring(start, end);
    linkText.value = selection || '';
    linkUrl.value = '';
    if (selection) {
      linkUrl.focus();
    } else {
      linkText.focus();
    }
  });

  linkCancelBtn.addEventListener('click', () => {
    linkPopover.style.display = 'none';
  });

  linkInsertBtn.addEventListener('click', () => {
    const text = linkText.value.trim() || 'link';
    const url = linkUrl.value.trim();
    if (!url) {
      showError('Vui lòng nhập URL hợp lệ.');
      return;
    }
    const markdownLink = `[${text}](${url})`;
    
    // Chèn vào vị trí con trỏ
    const startPos = textarea.selectionStart;
    const endPos = textarea.selectionEnd;
    const val = textarea.value;
    textarea.value = val.substring(0, startPos) + markdownLink + val.substring(endPos, val.length);
    
    linkPopover.style.display = 'none';
    textarea.focus();
    // Di chuyển con trỏ ra sau link vừa chèn
    textarea.selectionStart = textarea.selectionEnd = startPos + markdownLink.length;
  });

  // Đóng modal khi click nền
  document.getElementById('announcement-modal').addEventListener('click', (e) => {
    if (e.target.id === 'announcement-modal') closeAnnouncementModal();
  });
}

function renderEvents(cls) {
  const container = document.getElementById('events-container');
  container.innerHTML = '';

  const hasEvents = cls.events && cls.events.length > 0;
  
  // Chỉ hiển thị nếu có sự kiện hoặc đang là admin
  if (!hasEvents && !isAdmin) return;

  const section = createEl('div', { className: 'events-section' });
  const header = createEl('div', { className: 'events-header' });
  const title = createEl('h2', { text: '📚 Sổ Tay Lớp Học 📓' });
  header.appendChild(title);

  if (isAdmin) {
    const addBtn = createEl('button', { className: 'add-event-btn admin-only', text: '+ Thêm ảnh' });
    addBtn.id = `add-event-btn-${cls.id}`;
    addBtn.addEventListener('click', () => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'image/*';
      input.onchange = (e) => {
        const file = e.target.files[0];
        if (file) doAddEvent(cls.id, file);
      };
      input.click();
    });
    header.appendChild(addBtn);
  }

  section.appendChild(header);

  if (hasEvents) {
    const grid = createEl('div', { className: 'events-grid' });
    cls.events.forEach(evt => {
      const card = createEl('div', { className: 'event-card' });
      const img = createEl('img', { className: 'event-img' });
      img.style.cursor = 'pointer';

      // ⚡ Lazy load: ảnh chỉ được tải khi hiển thị (tiết kiệm băng thông)
      if (evt.imageUrl && evt.imageUrl.startsWith('data:image/')) {
        // Đã có ảnh trong bộ nhớ cục bộ (annotation chưa lưu) → dùng luôn
        img.src = evt.imageUrl;
      } else {
        // Dùng IntersectionObserver để tải ảnh khi card vào màn hình
        img.src = '';
        img.dataset.eventId = evt.id;
        img.dataset.classId = cls.id;
        img.dataset.lazy = '1';
        img.style.background = '#f1f5f9';
        img.style.minHeight = '120px';
        // Hiện placeholder spinner
        const placeholder = createEl('div', { className: 'event-img-placeholder' });
        placeholder.innerHTML = '<i class="fa-solid fa-image" style="font-size:2rem;color:#94a3b8"></i><br><span style="font-size:0.75rem;color:#94a3b8">Đang tải...</span>';
        card.appendChild(placeholder);

        const observer = new IntersectionObserver((entries, obs) => {
          entries.forEach(async entry => {
            if (!entry.isIntersecting) return;
            obs.disconnect();
            try {
              const data = await api('GET', `/api/classes/${cls.id}/events/${evt.id}/image`);
              evt.imageUrl = data.imageUrl; // cache vào memory
              img.src = data.imageUrl;
              placeholder.remove();
            } catch (_) {
              placeholder.innerHTML = '<i class="fa-solid fa-image-slash" style="font-size:1.5rem;color:#ef4444"></i><br><span style="font-size:0.75rem;color:#ef4444">Lỗi tải ảnh</span>';
            }
          });
        }, { threshold: 0.1 });
        observer.observe(card);
      }
      
      // Overlay hint "✏️ Chỉnh sửa"
      const overlay = createEl('div', { className: 'event-card-hover-overlay' });
      overlay.innerHTML = '<i class="fa-solid fa-pen-to-square"></i>';

      card.appendChild(img);
      card.appendChild(overlay);

      card.addEventListener('click', (e) => {
        if (e.target.closest('.btn-delete-event') || e.target.closest('.btn-rotate-event')) return;
        openImageEditor(evt.imageUrl, (newDataUrl) => {
          evt.imageUrl = newDataUrl;
          img.src = newDataUrl; // Cập nhật trực tiếp ảnh trên DOM mà không vẽ lại cả trang
          doSaveEventImage(cls.id, evt.id, newDataUrl);
        });
      });

      if (isAdmin) {
        const rotLeftBtn = createEl('button', { className: 'btn-rotate-event btn-rotate-left admin-only', title: 'Quay trái 90°' });
        rotLeftBtn.innerHTML = '<i class="fa-solid fa-rotate-left"></i>';
        rotLeftBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          rotateHandbookImage(cls.id, evt, -90, img);
        });

        const rotRightBtn = createEl('button', { className: 'btn-rotate-event btn-rotate-right admin-only', title: 'Quay phải 90°' });
        rotRightBtn.innerHTML = '<i class="fa-solid fa-rotate-right"></i>';
        rotRightBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          rotateHandbookImage(cls.id, evt, 90, img);
        });

        const delBtn = createEl('button', { className: 'btn-delete-event admin-only', title: 'Xóa ảnh' });
        delBtn.innerHTML = '<i class="fa-solid fa-xmark"></i>';
        delBtn.addEventListener('click', () => {
          showConfirmModal(
            'Xác nhận xóa',
            'Bạn có chắc chắn muốn xóa ảnh này không?',
            () => { doDeleteEvent(cls.id, evt.id); },
            null,
            'Xóa',
            'Hủy'
          );
        });
        card.appendChild(rotLeftBtn);
        card.appendChild(rotRightBtn);
        card.appendChild(delBtn);
      }
      grid.appendChild(card);
    });
    section.appendChild(grid);
  } else {
    const emptyMsg = createEl('p', { text: 'Chưa có sự kiện nào.', className: 'empty-msg' });
    emptyMsg.style.color = '#888';
    section.appendChild(emptyMsg);
  }

  container.appendChild(section);
  updateAdminUI(); // Đảm bảo ẩn/hiện đúng theo mode
}

async function doAddEvent(classId, file) {
  if (!file) return;

  // Hiển thị trạng thái đang xử lý trên nút để tránh người dùng bấm liên tục
  const addBtn = document.getElementById(`add-event-btn-${classId}`) || document.querySelector('.add-event-btn');
  const originalText = addBtn ? addBtn.innerHTML : '+ Thêm ảnh';
  if (addBtn) {
    addBtn.disabled = true;
    addBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang tải...';
  }

  // Helper hàm nén ảnh chống tràn bộ nhớ trên điện thoại
  const compressImageFile = (imageFile) => {
    return new Promise((resolve, reject) => {
      // Dùng ObjectURL thay vì FileReader.readAsDataURL để tránh ngốn RAM khi file ảnh gốc 10MB-20MB
      const objectUrl = URL.createObjectURL(imageFile);
      const img = new Image();

      img.onload = () => {
        try {
          URL.revokeObjectURL(objectUrl); // Giải phóng RAM điện thoại ngay lập tức

          const canvas = document.createElement('canvas');
          const MAX_WIDTH = 1200;
          const MAX_HEIGHT = 1200;
          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;

          if (width > height) {
            if (width > MAX_WIDTH) {
              height = Math.round((height * MAX_WIDTH) / width);
              width = MAX_WIDTH;
            }
          } else {
            if (height > MAX_HEIGHT) {
              width = Math.round((width * MAX_HEIGHT) / height);
              height = MAX_HEIGHT;
            }
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
          }

          // Vẽ ảnh lên canvas
          ctx.drawImage(img, 0, 0, width, height);

          // Nén chuẩn JPEG chất lượng 0.75 (dung lượng chỉ ~150KB - 300KB)
          const dataUrl = canvas.toDataURL('image/jpeg', 0.75);
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };

      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        reject(new Error('Không thể đọc file ảnh từ camera. Vui lòng thử lại.'));
      };

      img.src = objectUrl;
    });
  };

  try {
    const dataUrl = await compressImageFile(file);
    const newEvent = await api('POST', `/api/classes/${classId}/events`, { imageUrl: dataUrl });
    const cls = appData.find(c => c.id === classId);
    if (cls) {
      if (!cls.events) cls.events = [];
      cls.events.push(newEvent);
      renderEvents(cls);
    }
  } catch (err) {
    showError(err.message || 'Lỗi khi tải ảnh lên. Vui lòng kiểm tra kết nối mạng và thử lại.');
  } finally {
    if (addBtn) {
      addBtn.disabled = false;
      addBtn.innerHTML = originalText;
    }
  }
}

async function doDeleteEvent(classId, eventId) {
  try {
    await api('DELETE', `/api/classes/${classId}/events/${eventId}`);
    const cls = appData.find(c => c.id === classId);
    if (cls && cls.events) {
      cls.events = cls.events.filter(e => e.id !== eventId);
      renderEvents(cls);
    }
  } catch (err) {
    showError(err.message);
  }
}

async function doMoveStudent(classId, studentId, direction) {
  const cls = appData.find(c => c.id === classId);
  if (!cls || !cls.students || cls.students.length <= 1) return;

  const curIdx = cls.students.findIndex(s => s.id === studentId);
  if (curIdx === -1) return;

  const targetIdx = curIdx + direction;
  if (targetIdx < 0 || targetIdx >= cls.students.length) return; // Đã ở đầu hoặc cuối danh sách

  // Hoán đổi vị trí trong mảng cls.students
  const moved = cls.students.splice(curIdx, 1)[0];
  cls.students.splice(targetIdx, 0, moved);

  // Render lại giao diện ngay lập tức
  renderCurrentClass();

  // Đồng bộ lên server
  try {
    const studentIds = cls.students.map(s => s.id);
    await api('PATCH', `/api/classes/${classId}/students/reorder`, { studentIds });
  } catch (err) {
    if (err.message !== 'Unauthorized') showError('Lỗi lưu thứ tự học sinh: ' + err.message);
  }
}

function renderStudentCard(student, classId, maxPts) {
  const gridEl   = document.getElementById('student-grid');
  const isTop    = maxPts > 0 && student.points === maxPts;

  const today = new Date();
  const d = String(today.getDate()).padStart(2, '0');
  const m = String(today.getMonth() + 1).padStart(2, '0');
  const todayStr = `${d}/${m}`;
  let isBirthday = false;
  if (student.dob) {
    const dobParts = student.dob.split('/');
    if (dobParts.length >= 2) {
      const dobStr = `${dobParts[0].padStart(2, '0')}/${dobParts[1].padStart(2, '0')}`;
      if (dobStr === todayStr) isBirthday = true;
    }
  }

  const card = createEl('div', {
    id: `student-card-${student.id}`,
    className: `student-card ${themeState.useFrames ? 'with-frame' : ''} ${isTop ? 'is-top' : ''} ${isBirthday ? 'is-birthday' : ''} ${student.points < 0 ? 'is-negative' : ''}`,
  });
  card.dataset.studentId = student.id;

  // Tầng 0: Nút sửa / di chuyển / xóa lơ lửng
  const absLayer = createEl('div', { className: 'absolute-buttons admin-edit-only' });
  
  // 1. Nút Sửa tên
  const editBtn = createEl('button', { className: 'action-icon edit-icon', title: 'Đổi tên' });
  editBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
  editBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    doEditStudentName(classId, student.id, student.name);
  });
  
  // 2. Tab Di chuyển ở GIỮA (giữa nút sửa tên và xóa)
  const moveTab = createEl('div', { className: 'student-move-tab', title: 'Di chuyển vị trí học sinh' });
  
  const moveLeftBtn = createEl('button', {
    className: 'move-nav-btn move-left-btn',
    title: 'Di chuyển sang trái (lên trước)',
    type: 'button'
  });
  moveLeftBtn.innerHTML = '<i class="fa-solid fa-caret-left"></i>';
  moveLeftBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    doMoveStudent(classId, student.id, -1);
  });

  const dragGrip = createEl('div', {
    className: 'move-drag-grip',
    title: 'Kéo giữ để đổi vị trí tự do'
  });
  dragGrip.innerHTML = '<i class="fa-solid fa-grip-vertical"></i>';

  const moveRightBtn = createEl('button', {
    className: 'move-nav-btn move-right-btn',
    title: 'Di chuyển sang phải (về sau)',
    type: 'button'
  });
  moveRightBtn.innerHTML = '<i class="fa-solid fa-caret-right"></i>';
  moveRightBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    doMoveStudent(classId, student.id, 1);
  });

  moveTab.appendChild(moveLeftBtn);
  moveTab.appendChild(dragGrip);
  moveTab.appendChild(moveRightBtn);

  // 3. Nút Xóa
  const delBtn = createEl('button', { className: 'action-icon delete-icon', title: 'Xóa học sinh' });
  delBtn.innerHTML = '<i class="fa-solid fa-trash"></i>';
  delBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    doDeleteStudent(classId, student.id, student.name);
  });
  
  absLayer.appendChild(editBtn);
  absLayer.appendChild(moveTab);
  absLayer.appendChild(delBtn);
  card.appendChild(absLayer);

  // Huy hiệu Chuỗi (Streak) góc phải trên của thẻ học sinh
  updateStudentStreakDOM(card, student.streak);

  // Tầng 1: Khu vực Biểu tượng
  const iconsContainer = createEl('div', { className: 'icons-container student-icons-container' });
  if (isTop) {
    const crown = createEl('span', { className: 'crown-icon', text: '👑', title: 'Người cao điểm nhất' });
    iconsContainer.appendChild(crown);
  }
  if (isBirthday) {
    const cake = createEl('span', { className: 'birthday-icon', text: '🎂', title: 'Chúc mừng sinh nhật!' });
    iconsContainer.appendChild(cake);
  }
  card.appendChild(iconsContainer);

  // Tầng 2: Tên Học Sinh
  const nameRow = createEl('div', { className: 'student-name-container' });
  const nameEl = createEl('div', { className: 'student-name', text: student.name });
  nameRow.appendChild(nameEl);
  card.appendChild(nameRow);

  // Điểm (click để nhập trực tiếp khi là admin)
  const pointsRow = createEl('div', { className: 'points-display' });
  pointsRow.id = `points-${student.id}`;
  
  const pointVal = createEl('span', { className: 'point-val', text: String(student.points) });
  pointsRow.appendChild(pointVal);
  pointsRow.appendChild(document.createTextNode(' '));
  
  const emojiToUse = student.points < 0 ? '🍄' : '🍊';
  const orangeEmoji = createEl('span', { className: 'orange-emoji', text: emojiToUse });
  pointsRow.appendChild(orangeEmoji);

  if (isAdmin) {
    pointsRow.style.cursor = 'pointer';
    pointsRow.title = 'Nhấn để nhập điểm';
    pointsRow.addEventListener('click', (e) => {
      if (document.body.classList.contains('is-editing')) return;
      if (e.target.tagName === 'INPUT') return; 

      const oldPoints = student.points;
      const input = document.createElement('input');
      input.type = 'number';
      input.value = oldPoints;
      input.style.cssText = `
        width: 80px; font-size: 2.5rem; font-weight: 800;
        border: 2px solid #FF9800; border-radius: 10px;
        text-align: center; padding: 2px 6px; color: #F57C00;
        background: #FFF4E3; outline: none;
      `;
      pointsRow.replaceChild(input, pointVal);
      input.focus();
      input.select();

      const applyChange = () => {
        const newVal = parseInt(input.value, 10);
        pointsRow.replaceChild(pointVal, input);
        if (!isNaN(newVal) && newVal !== oldPoints) {
          const change = newVal - oldPoints;
          doUpdatePoints(classId, student.id, change);
        }
      };
      input.addEventListener('blur', applyChange);
      input.addEventListener('keydown', ev => {
        if (ev.key === 'Enter') { ev.preventDefault(); input.blur(); }
        if (ev.key === 'Escape') { input.value = oldPoints; input.blur(); }
      });
    });
  }

  card.appendChild(pointsRow);

  // Click handler cho thẻ học sinh -> Mở hộp bí mật (trừ khi click vào input hoặc các nút thao tác)
  card.addEventListener('click', (e) => {
    if (isEditingMode) return; // Không mở popup học sinh khi đang bật chế độ chỉnh sửa
    // Bỏ qua nếu click vào các thành phần thao tác
    if (e.target.closest('button') || e.target.closest('.points-display') || e.target.closest('.student-move-tab') || e.target.tagName === 'INPUT') return;
    doStudentPrivatePopup(classId, student);
  });

  // Nút +/- (hiện khi is-admin, không cần is-editing)
  const actionRow = createEl('div', { className: 'action-buttons admin-only' });

  const minusBtn = createEl('button', { className: 'btn-action btn-minus', text: '-' });
  minusBtn.addEventListener('click', () => doUpdatePoints(classId, student.id, -1));
  actionRow.appendChild(minusBtn);

  const plusBtn = createEl('button', { className: 'btn-action btn-plus', text: '+' });
  plusBtn.addEventListener('click', () => doUpdatePoints(classId, student.id, 1));
  actionRow.appendChild(plusBtn);

  card.appendChild(actionRow);
  document.getElementById('student-grid').appendChild(card);
}



// ─── Actions → gọi API (không sửa data client mà re-fetch sau khi thành công) ──

// ─── Optimistic points update với Debounce ────────────────────────────────
// Lưu thay đổi điểm đang chờ gửi (chưa sync với server)
const pendingPointsChange = {}; // { studentId: { classId, accumulated, timer, historyEntry } }
const pointsRequestSeq = {};    // { studentId: number } chống response cũ ghi đè thao tác mới
let _historyDirty = false;
let _historyRenderTimer = null;

function scheduleRenderHistoryPanel(classId) {
  const panel = document.getElementById('history-panel');
  if (panel && panel.classList.contains('minimized')) {
    _historyDirty = true;
    return;
  }
  clearTimeout(_historyRenderTimer);
  _historyRenderTimer = setTimeout(() => {
    renderHistoryPanel(classId);
  }, 100);
}

// ─── Lịch sử điểm (Server-synced) ────────────────────────────────────────

function _todayStr(timestamp) {
  const now = timestamp ? new Date(timestamp) : new Date();
  const d = String(now.getDate()).padStart(2, '0');
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const y = now.getFullYear();
  return `${d}/${m}/${y}`;
}

function _formatDateYYYYMMDD(timestamp) {
  const d = timestamp ? new Date(timestamp) : new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function saveToHistory(classId, studentName, change, studentId = null, pendingObj = null) {
  const cls = appData.find(c => c.id === classId);
  if (!cls) return;
  if (!cls.history) cls.history = [];

  // Nếu có pendingObj thì tự động gộp lịch sử theo chuỗi bấm liên tiếp
  if (pendingObj) {
    const accumulated = pendingObj.accumulated;

    // Nếu điểm tổng kết sau khi bấm về 0 (ví dụ bấm +1 rồi -1):
    if (accumulated === 0) {
      if (pendingObj.historyEntry) {
        const idx = cls.history.indexOf(pendingObj.historyEntry);
        if (idx !== -1) cls.history.splice(idx, 1);
        pendingObj.historyEntry = null;
      }
      scheduleRenderHistoryPanel(classId);
      return;
    }

    // Nếu đã có dòng lịch sử trong đợt bấm này -> cập nhật điểm cộng dồn (thay vì sinh dòng mới)
    if (pendingObj.historyEntry && cls.history.includes(pendingObj.historyEntry)) {
      pendingObj.historyEntry.change = accumulated;
      pendingObj.historyEntry.ts = Date.now();
    } else {
      // Tạo dòng lịch sử mới cho đợt bấm này
      const newEntry = {
        historyId: 'opt_' + Date.now(),
        studentId: studentId || 'optimistic',
        studentName: studentName,
        change: accumulated,
        reason: '',
        ts: Date.now()
      };
      cls.history.push(newEntry);
      pendingObj.historyEntry = newEntry;
    }
  } else {
    cls.history.push({
      historyId: 'opt_' + Date.now(),
      studentId: studentId || 'optimistic',
      studentName: studentName,
      change: change,
      reason: '',
      ts: Date.now()
    });
  }

  scheduleRenderHistoryPanel(classId);
}

function renderHistoryPanel(classId) {
  const panel = document.getElementById('history-panel');
  if (panel && panel.classList.contains('minimized')) {
    _historyDirty = true;
    return;
  }
  _historyDirty = false;

  const content = document.getElementById('history-content');
  const listEl = document.getElementById('history-list');
  const searchInput = document.getElementById('history-search-input');
  const dateFilter = document.getElementById('history-date-filter');
  const typeFilter = document.getElementById('history-type-filter');
  const clearDateBtn = document.getElementById('history-clear-date-btn');
  if (!content || !listEl || !searchInput) return;

  const cls = appData.find(c => c.id === classId);
  let entries = (cls && cls.history) ? [...cls.history] : [];

  // Lọc 2 tuần
  const cutoff = Date.now() - 14 * 24 * 60 * 60 * 1000;
  entries = entries.filter(e => e.ts >= cutoff);

  // Lọc theo search (nếu có)
  const query = searchInput.value.toLowerCase().trim();
  if (query) {
    entries = entries.filter(e => (e.studentName || e.name || '').toLowerCase().includes(query));
  }

  // Lọc theo ngày chọn (nếu có)
  const dateVal = dateFilter ? dateFilter.value : '';
  if (clearDateBtn) {
    clearDateBtn.style.display = dateVal ? 'flex' : 'none';
  }
  if (dateVal) {
    entries = entries.filter(e => _formatDateYYYYMMDD(e.ts) === dateVal);
  }

  // Lọc theo loại điểm (tất cả / cộng / trừ)
  const typeVal = typeFilter ? typeFilter.value : 'all';
  if (typeVal === 'plus') {
    entries = entries.filter(e => e.change > 0);
  } else if (typeVal === 'minus') {
    entries = entries.filter(e => e.change < 0);
  }

  // Sắp xếp giảm dần (mới nhất lên trên)
  entries.sort((a, b) => b.ts - a.ts);

  const isFiltered = query || dateVal || (typeVal !== 'all');
  if (entries.length === 0) {
    listEl.innerHTML = '';
    const empty = document.createElement('div');
    empty.className = 'history-empty';
    empty.textContent = isFiltered ? 'Không tìm thấy kết quả phù hợp.' : 'Chưa có thay đổi điểm nào.';
    listEl.appendChild(empty);
    return;
  }

  // Nhóm theo ngày
  const groups = {};
  entries.forEach(e => {
    const dateStr = _todayStr(e.ts);
    if (!groups[dateStr]) groups[dateStr] = [];
    groups[dateStr].push(e);
  });

  const frag = document.createDocumentFragment();
  Object.keys(groups).forEach(date => {
    const group = document.createElement('div');
    group.className = 'history-date-group';

    const label = document.createElement('div');
    label.className = 'history-date-label';
    label.textContent = `📅 ${date}`;
    group.appendChild(label);

    groups[date].forEach(entry => {
      const row = document.createElement('div');
      row.className = 'history-entry';

      const nameChangeWrapper = document.createElement('div');
      nameChangeWrapper.style.display = 'flex';
      nameChangeWrapper.style.alignItems = 'center';
      nameChangeWrapper.style.justifyContent = 'space-between';
      nameChangeWrapper.style.flex = '1';

      const name = document.createElement('span');
      name.className = 'history-entry-name';
      // Nếu tên đang là placeholder "Học sinh" hoặc bị rỗng, tự động tra cứu tên thật theo studentId
      let displayName = entry.studentName || entry.name;
      if (!displayName || displayName === 'Học sinh') {
        const foundStudent = cls && cls.students && cls.students.find(s => s.id === entry.studentId);
        if (foundStudent && foundStudent.name) {
          displayName = foundStudent.name;
        }
      }
      name.textContent = displayName || 'Học sinh';

      const change = document.createElement('span');
      const isPositive = entry.change > 0;
      change.className = `history-entry-change ${isPositive ? 'positive' : 'negative'}`;
      change.textContent = `${isPositive ? '+' : ''}${entry.change} 🍊`;

      nameChangeWrapper.appendChild(name);
      nameChangeWrapper.appendChild(change);
      
      row.appendChild(nameChangeWrapper);

      const actionWrapper = document.createElement('div');
      actionWrapper.style.display = 'flex';
      actionWrapper.style.alignItems = 'center';
      actionWrapper.style.gap = '6px';
      actionWrapper.style.marginLeft = '10px';

      if (entry.reason && entry.reason.trim() !== '') {
        const reasonIcon = document.createElement('span');
        reasonIcon.className = 'history-reason-icon tooltip-wrapper';
        reasonIcon.textContent = '💬';
        
        const tooltip = document.createElement('span');
        tooltip.className = 'tooltip-text';
        tooltip.textContent = entry.reason;
        
        reasonIcon.appendChild(tooltip);
        actionWrapper.appendChild(reasonIcon);
      }

      if (isAdmin && entry.historyId) {
        const editBtn = document.createElement('button');
        editBtn.className = 'history-edit-btn';
        editBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
        editBtn.title = 'Sửa lý do';
        editBtn.onclick = async () => {
          const res = await showCustomPrompt('Nhập lý do cộng/trừ điểm:', [
            { key: 'reason', label: 'Lý do', type: 'text', value: entry.reason || '' }
          ]);
          if (res && res.reason !== undefined) {
            doEditHistoryReason(classId, entry.historyId, res.reason);
          }
        };
        actionWrapper.appendChild(editBtn);
      }

      if (actionWrapper.children.length > 0) {
        row.appendChild(actionWrapper);
      }

      group.appendChild(row);
    });

    frag.appendChild(group);
  });

  listEl.replaceChildren(frag);
}

async function doEditHistoryReason(classId, historyId, reason) {
  if (historyId.startsWith('opt_')) {
    alert('Vui lòng đợi 1 chút để dữ liệu được đồng bộ trước khi sửa lý do.');
    return;
  }

  // Update locally first for snappiness
  const cls = appData.find(c => c.id === classId);
  if (cls && cls.history) {
    const entry = cls.history.find(e => e.historyId === historyId);
    if (entry) {
      entry.reason = reason;
      renderHistoryPanel(classId);
    }
  }

  try {
    const token = getToken();
    const res = await fetch(`/api/classes/${classId}/history/${historyId}`, {
      method: 'PATCH',
      headers: { 
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ reason })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
  } catch (err) {
    alert('Lỗi cập nhật lý do: ' + err.message);
  }
}

function doUpdatePoints(classId, studentId, change) {
  const cls     = appData.find(c => c.id === classId);
  const student = cls && cls.students.find(s => s.id === studentId);
  if (!student) return;

  // Kích hoạt biểu cảm Mascot (Cộng -> Quả cam trên đầu 🍊, Trừ -> Tức giận 😡)
  if (typeof window.triggerMascotReaction === 'function') {
    if (change > 0) window.triggerMascotReaction('plus');
    else if (change < 0) window.triggerMascotReaction('minus');
  }

  // 1. Cập nhật state local & DOM ngay lập tức (không chờ server)
  student.points = student.points + change;
  const display = document.getElementById(`points-${studentId}`);
  if (display) {
    const valSpan = display.querySelector('.point-val');
    if (valSpan) valSpan.textContent = student.points;
    const emojiSpan = display.querySelector('.orange-emoji');
    const targetEmoji = student.points < 0 ? '🍄' : '🍊';
    if (emojiSpan && emojiSpan.textContent !== targetEmoji) emojiSpan.textContent = targetEmoji;
    display.classList.remove('pop');
    if (display._popRafId) cancelAnimationFrame(display._popRafId);
    display._popRafId = requestAnimationFrame(() => {
      display._popRafId = null;
      display.classList.add('pop');
    });
  }
  
  const cardEl = document.getElementById(`student-card-${studentId}`);
  if (cardEl) {
    if (student.points < 0) cardEl.classList.add('is-negative');
    else cardEl.classList.remove('is-negative');
  }

  // 2. Gom thay đổi vào hàng chờ (Debounce)
  if (!pendingPointsChange[studentId]) {
    pendingPointsChange[studentId] = {
      classId,
      accumulated: 0,
      baseStreak: (typeof student.streak === 'number' && student.streak > 0) ? student.streak : 0,
      timer: null,
      historyEntry: null
    };
  }
  const pendingRef = pendingPointsChange[studentId];
  pendingRef.accumulated += change;

  // Cập nhật preview chuỗi trên thẻ (cộng liên tiếp trong đợt tính là +1; trừ -> reset về 0)
  if (pendingRef.accumulated > 0) {
    student.streak = pendingRef.baseStreak + 1;
  } else if (pendingRef.accumulated < 0) {
    student.streak = 0;
  } else {
    student.streak = pendingRef.baseStreak;
  }
  if (cardEl) updateStudentStreakDOM(cardEl, student.streak);

  // Tự động gộp lịch sử điểm theo đợt bấm liên tiếp (+ rồi + tự thành +2)
  saveToHistory(classId, student.name, change, studentId, pendingRef);

  // 3. Debounce tối ưu: 350ms (vừa gộp nhanh vừa phản hồi mượt mà lên server)
  clearTimeout(pendingRef.timer);
  pendingRef.timer = setTimeout(async () => {
    const pending = pendingPointsChange[studentId];
    if (!pending) return;
    if (pending.accumulated === 0) {
      delete pendingPointsChange[studentId];
      return;
    }

    const totalChange = pending.accumulated;
    const optHistoryEntry = pending.historyEntry;
    delete pendingPointsChange[studentId]; // xóa khỏi hàng chờ

    const reqSeq = (pointsRequestSeq[studentId] || 0) + 1;
    pointsRequestSeq[studentId] = reqSeq;

    try {
      const res = await api('PATCH', `/api/classes/${classId}/students/${studentId}/points`, { 
        change: totalChange,
        studentName: student.name 
      });

      // Cập nhật historyId thật từ server để có thể sửa lý do ngay
      if (optHistoryEntry && res.historyEntry && res.historyEntry.historyId) {
        optHistoryEntry.historyId = res.historyEntry.historyId;
        optHistoryEntry.ts = res.historyEntry.ts;
      }
      if (res.bonusHistoryEntry && cls) {
        if (!cls.history) cls.history = [];
        cls.history.push(res.bonusHistoryEntry);
      }
      if ((optHistoryEntry && res.historyEntry) || res.bonusHistoryEntry) {
        scheduleRenderHistoryPanel(classId);
      }

      // Chỉ đồng bộ điểm & chuỗi từ response nếu đây là request mới nhất VÀ không có bấm mới đang chờ
      if (pointsRequestSeq[studentId] === reqSeq && !pendingPointsChange[studentId]) {
        const s = cls && cls.students.find(s => s.id === studentId);
        if (s) {
          if (typeof res.streak === 'number') s.streak = res.streak;
          if (typeof res.points === 'number' && res.points !== s.points) {
            s.points = res.points;
            const d = document.getElementById(`points-${studentId}`);
            if (d) {
              const pv = d.querySelector('.point-val');
              if (pv) pv.textContent = res.points;
              if (res.streakBonus > 0) {
                d.classList.remove('pop');
                requestAnimationFrame(() => d.classList.add('pop'));
              }
            }
          }
        }
        // Cập nhật crown & streak badge trực tiếp trên DOM mà không vẽ lại cả trang (chống nháy)
        updateCrowns(cls);

        // Cập nhật bảng điểm tổng hợp nếu đang mở
        const masterModal = document.getElementById('admin-grades-modal');
        if (masterModal && masterModal.classList.contains('show')) {
          if (res.streakBonus > 0) {
            renderMasterTable();
          } else {
            const masterRow = masterModal.querySelector(`tr[data-student-id="${studentId}"]`);
            if (masterRow && s) {
              const mPts = masterRow.querySelector('.pts-text-display');
              if (mPts) mPts.textContent = `${s.points || 0} 🍊`;
              const mStreak = masterRow.querySelector('.master-streak-pill');
              setStreakElementState(mStreak, s.streak);
            }
          }
        }
      }

      if (typeof res.streakBonus === 'number' && res.streakBonus > 0) {
        showSuccess(`🔥 Chúc mừng ${student.name} đạt chuỗi x${res.streak}! Thưởng thêm +${res.streakBonus} 🍊`);
      }
    } catch (err) {
      if (err.message !== 'Unauthorized') {
        showError('Lỗi cập nhật điểm: ' + err.message);
        // Chỉ tải lại dữ liệu khi thực sự xảy ra lỗi mạng/server
        await loadAllData();
        renderCurrentClass();
      }
    }
  }, 350);
}

// Helper trả về tên class tier theo số chuỗi
function getStreakTierClass(val) {
  if (val >= 50) return ' tier-50';
  if (val >= 40) return ' tier-40';
  if (val >= 30) return ' tier-30';
  if (val >= 20) return ' tier-20';
  if (val >= 10) return ' tier-10';
  return '';
}

// Helper áp class tier màu cho badge/pill chuỗi (1-9: mặc định, 10-19, 20-29, 30-39, 40-49, 50+)
function applyStreakTierClasses(el, val) {
  if (!el) return;
  el.classList.toggle('tier-10', val >= 10 && val < 20);
  el.classList.toggle('tier-20', val >= 20 && val < 30);
  el.classList.toggle('tier-30', val >= 30 && val < 40);
  el.classList.toggle('tier-40', val >= 40 && val < 50);
  el.classList.toggle('tier-50', val >= 50);
}

// Cập nhật nội dung & tier cho badge/pill chuỗi mà không khởi động lại animation ngọn lửa
function setStreakElementState(el, streak) {
  if (!el) return;
  const val = (typeof streak === 'number' && streak > 0) ? streak : 0;
  if (val <= 0) {
    el.style.display = 'none';
    return;
  }
  el.style.display = 'inline-flex';
  let fireSpan = el.querySelector('.streak-fire');
  let countSpan = el.querySelector('.streak-count');
  if (!fireSpan || !countSpan) {
    el.innerHTML = '<span class="streak-fire">🔥</span><span class="streak-count"></span>';
    countSpan = el.querySelector('.streak-count');
  }
  const countText = `x${val}`;
  if (countSpan.textContent !== countText) countSpan.textContent = countText;
  applyStreakTierClasses(el, val);
}

// Cập nhật badge chuỗi 🔥 xN ở góc phải trên của thẻ học sinh
function updateStudentStreakDOM(card, streak) {
  if (!card) return;
  const val = (typeof streak === 'number' && streak > 0) ? streak : 0;
  let badge = card.querySelector('.streak-badge');
  if (val <= 0) {
    if (badge) badge.style.display = 'none';
    return;
  }
  if (!badge) {
    badge = createEl('div', { className: 'streak-badge', title: 'Chuỗi cộng điểm liên tiếp' });
    card.appendChild(badge);
  }
  setStreakElementState(badge, val);
}

// Cập nhật biểu tượng vương miện và hiệu ứng card mà KHÔNG làm nháy trang (No DOM rebuild)
function updateCrowns(cls) {
  if (!cls || !cls.students || cls.students.length === 0) return;
  const allPts = cls.students.map(s => s.points);
  const maxPts = Math.max(...allPts);
  const allSame = allPts.every(p => p === allPts[0]);
  const effectiveMax = allSame ? -1 : maxPts;

  cls.students.forEach(s => {
    const card = document.getElementById(`student-card-${s.id}`);
    if (!card) return;
    const isTop = effectiveMax > 0 && s.points === effectiveMax;
    
    // Highlight top student card (chỉ thay đổi khi khác trạng thái)
    if (isTop !== card.classList.contains('is-top')) {
      card.classList.toggle('is-top', isTop);
    }

    // Toggle is-negative class
    const isNeg = s.points < 0;
    if (isNeg !== card.classList.contains('is-negative')) {
      card.classList.toggle('is-negative', isNeg);
    }

    // Cập nhật emoji: âm → nấm, dương → cam
    const emojiSpan = card.querySelector('.orange-emoji');
    const targetEmoji = isNeg ? '🍄' : '🍊';
    if (emojiSpan && emojiSpan.textContent !== targetEmoji) emojiSpan.textContent = targetEmoji;

    // Cập nhật số điểm hiển thị
    const pointVal = card.querySelector('.point-val');
    const ptsStr = String(s.points);
    if (pointVal && pointVal.textContent !== ptsStr) pointVal.textContent = ptsStr;

    // Cập nhật badge chuỗi 🔥 xN
    updateStudentStreakDOM(card, s.streak);

    // Toggle crown icon in icons container
    const iconsContainer = card.querySelector('.student-icons-container');
    if (iconsContainer) {
      let crown = iconsContainer.querySelector('.crown-icon');
      if (isTop) {
        if (!crown) {
          crown = createEl('span', { className: 'crown-icon', text: '👑', title: 'Người cao điểm nhất' });
          iconsContainer.appendChild(crown);
        }
      } else {
        if (crown) crown.remove();
      }
    }
  });
}



// ─── Custom Modal System ──────────────────────────────────────────────────
function showCustomPrompt(title, fields) {
  return new Promise((resolve) => {
    const modal = document.getElementById('custom-prompt-modal');
    if (!modal) {
      // Fallback nếu không tìm thấy modal
      const res = {};
      for (const field of fields) {
        const val = prompt(field.label, field.value || '');
        if (val === null) return resolve(null);
        res[field.key] = val;
      }
      return resolve(res);
    }
    
    document.getElementById('custom-prompt-title').textContent = title;
    const body = document.getElementById('custom-prompt-body');
    body.innerHTML = '';
    
    const inputs = [];
    fields.forEach(field => {
      const group = createEl('div', { className: 'prompt-input-group' });
      const label = createEl('label', { text: field.label });
      
      let input;
      if (field.type === 'password') {
        const wrapper = createEl('div');
        wrapper.className = 'password-input-wrapper';
        wrapper.style.position = 'relative';
        wrapper.style.display = 'flex';
        wrapper.style.alignItems = 'center';
        wrapper.style.width = '100%';
        
        input = createEl('input');
        input.type = 'password';
        input.style.width = '100%';
        input.style.paddingRight = '35px';
        
        const toggleBtn = createEl('button');
        toggleBtn.type = 'button';
        toggleBtn.className = 'password-toggle-btn';
        toggleBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
        toggleBtn.style.position = 'absolute';
        toggleBtn.style.right = '12px';
        toggleBtn.style.top = '50%';
        toggleBtn.style.transform = 'translateY(-50%)';
        toggleBtn.style.background = 'none';
        toggleBtn.style.border = 'none';
        toggleBtn.style.cursor = 'pointer';
        toggleBtn.style.color = '#777';
        toggleBtn.style.padding = '0';
        toggleBtn.style.fontSize = '14px';
        toggleBtn.style.zIndex = '5';
        
        toggleBtn.addEventListener('click', () => {
          if (input.type === 'password') {
            input.type = 'text';
            toggleBtn.innerHTML = '<i class="fa-solid fa-eye-slash"></i>';
          } else {
            input.type = 'password';
            toggleBtn.innerHTML = '<i class="fa-solid fa-eye"></i>';
          }
        });
        
        if (field.value) input.value = field.value;
        if (field.placeholder) input.placeholder = field.placeholder;
        
        wrapper.appendChild(input);
        wrapper.appendChild(toggleBtn);
        group.appendChild(label);
        group.appendChild(wrapper);
      } else {
        input = createEl('input');
        input.type = field.type || 'text';
        if (field.value) input.value = field.value;
        if (field.placeholder) input.placeholder = field.placeholder;
        group.appendChild(label);
        group.appendChild(input);
      }
      
      input.addEventListener('keydown', e => {
        if (e.key === 'Enter') submitBtn.click();
        if (e.key === 'Escape') cancelBtn.click();
      });

      body.appendChild(group);
      inputs.push({ key: field.key, el: input });
    });

    const cancelBtn = document.getElementById('custom-prompt-cancel');
    const submitBtn = document.getElementById('custom-prompt-submit');
    
    const cleanup = () => {
      cancelBtn.onclick = null;
      submitBtn.onclick = null;
      modal.classList.remove('show');
    };

    cancelBtn.onclick = () => {
      cleanup();
      resolve(null);
    };

    submitBtn.onclick = () => {
      const result = {};
      inputs.forEach(i => result[i.key] = i.el.value.trim());
      cleanup();
      resolve(result);
    };

    modal.classList.add('show');
    if (inputs.length > 0) inputs[0].el.focus();
  });
}

async function doEditStudentName(classId, studentId, currentName) {
  const cls = appData.find(c => c.id === classId);
  const student = cls && cls.students.find(s => s.id === studentId);
  
  const res = await showCustomPrompt('Sửa thông tin học sinh', [
    { key: 'code', label: 'Mã học sinh', value: student ? (student.code || '') : '' },
    { key: 'name', label: 'Tên học sinh', value: student ? student.name : currentName },
    { key: 'dob', label: 'Ngày sinh (Ví dụ: 15/08)', value: student ? (student.dob || '') : '', placeholder: 'DD/MM hoặc DD/MM/YYYY' }
  ]);
  if (!res || !res.name) return;
  
  try {
    const patchRes = await api('PATCH', `/api/classes/${classId}/students/${studentId}`, { name: res.name, dob: res.dob, code: res.code });
    if (student) {
      student.name = patchRes.name;
      student.dob = patchRes.dob;
      student.code = patchRes.code;
    }
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doDeleteStudent(classId, studentId, name) {
  if (!confirm(`Bạn có chắc chắn muốn xóa học sinh "${name}" không?`)) return;
  try {
    await api('DELETE', `/api/classes/${classId}/students/${studentId}`);
    const cls = appData.find(c => c.id === classId);
    if (cls) {
      cls.students = cls.students.filter(s => s.id !== studentId);
    }
    if (wheelCurrentClassId === classId) {
      wheelActiveStudents = wheelActiveStudents.filter(s => s.id !== studentId);
    }
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doAddStudent() {
  const res = await showCustomPrompt('Thêm học sinh mới', [
    { key: 'code', label: 'Mã học sinh', placeholder: 'Ví dụ: HS001' },
    { key: 'name', label: 'Tên học sinh' },
    { key: 'dob', label: 'Ngày sinh (DD/MM/YYYY)', placeholder: 'Ví dụ: 15/05/2012' }
  ]);
  if (!res || !res.name) return;

  try {
    const newStudent = await api('POST', `/api/classes/${currentClassId}/students`, { name: res.name, dob: res.dob, code: res.code });
    const cls  = appData.find(c => c.id === currentClassId);
    if (cls) cls.students.push(newStudent);
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doEditClassName() {
  const cls = getCurrentClass();
  if (!cls) return;
  const res = await showCustomPrompt('Sửa tên lớp', [
    { key: 'name', label: 'Tên lớp', value: cls.name }
  ]);
  if (!res || !res.name) return;
  try {
    const patchRes = await api('PATCH', `/api/classes/${currentClassId}`, { name: res.name });
    cls.name = patchRes.name;
    renderClassTabs();
    document.getElementById('current-class-name').textContent = patchRes.name;
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doEditClassGif() {
  const cls = getCurrentClass();
  if (!cls) return;
  const res = await showCustomPrompt('Thêm ảnh/GIF trang trí lớp', [
    { key: 'url', label: 'Nhập link ảnh hoặc GIF mới', value: '' }
  ]);
  if (!res || !res.url || !res.url.trim()) return; // Cancel or empty

  const newUrl = res.url.trim();
  let urls = Array.isArray(cls.gifUrls) ? [...cls.gifUrls] : [];
  if (cls.gifUrl && !urls.includes(cls.gifUrl)) urls.unshift(cls.gifUrl);
  
  // Append new URL (support multiple images added rightwards)
  urls.push(newUrl);

  try {
    const patchRes = await api('PATCH', `/api/classes/${currentClassId}`, {
      gifUrls: urls,
      gifUrl: urls[0] || null
    });
    cls.gifUrls = patchRes.gifUrls;
    cls.gifUrl = patchRes.gifUrl;
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doToggleHideClass() {
  const cls = getCurrentClass();
  if (!cls) return;
  const isCurrentlyHidden = !!cls.isHidden;
  const newStatus = !isCurrentlyHidden;
  
  try {
    const patchRes = await api('PATCH', `/api/classes/${currentClassId}`, { isHidden: newStatus });
    cls.isHidden = newStatus;
    renderClassTabs();
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doDeleteClass() {
  const cls = getCurrentClass();
  if (!cls) return;
  if (!confirm(`Bạn có chắc chắn muốn xóa toàn bộ "${cls.name}" không? Thao tác này không thể hoàn tác.`)) return;
  try {
    await api('DELETE', `/api/classes/${currentClassId}`);
    appData = appData.filter(c => c.id !== currentClassId);
    currentClassId = appData.length > 0 ? appData[0].id : null;
    renderClassTabs();
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doAddClass() {
  const res = await showCustomPrompt('Thêm lớp mới', [
    { key: 'name', label: 'Tên lớp' }
  ]);
  if (!res || !res.name) return;
  try {
    const newClass = await api('POST', '/api/classes', { name: res.name });
    appData.push(newClass);
    currentClassId = newClass.id;
    renderClassTabs();
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

async function doEditTitle() {
  const current = document.getElementById('app-main-title').textContent;
  const res = await showCustomPrompt('Đổi Tiêu Đề', [
    { key: 'title', label: 'Tiêu đề trang web', value: current }
  ]);
  if (!res || !res.title) return;
  try {
    const patchRes = await api('PATCH', '/api/settings', { title: res.title });
    document.getElementById('app-main-title').textContent = patchRes.title;
    localStorage.setItem('classPointsTitle', patchRes.title);
  } catch (err) {
    if (err.message !== 'Unauthorized') showError(err.message);
  }
}

// ─── Excel Import ─────────────────────────────────────────────────────────
async function handleExcelUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async function (evt) {
    try {
      const wb       = XLSX.read(evt.target.result, { type: 'binary' });
      const sheet    = wb.Sheets[wb.SheetNames[0]];
      const rows     = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true });

      if (!rows || rows.length === 0) {
        alert('File Excel trống hoặc không đọc được.');
        return;
      }

      // Tìm cột tên, cột ngày sinh và cột mã học sinh
      let nameCol = -1;
      let dobCol = -1;
      let codeCol = -1;
      const header = rows[0];
      for (let i = 0; i < header.length; i++) {
        const h = String(header[i] || '').toLowerCase();
        if (h.includes('tên') || h.includes('name') || h.includes('họ')) {
          nameCol = i;
        }
        if (h.includes('sinh') || h.includes('dob') || h.includes('birthday')) {
          dobCol = i;
        }
        if (h.includes('mã') || h.includes('code') || h.includes('id')) {
          codeCol = i;
        }
      }
      // Nếu không tìm thấy cột tên, thử cột đầu tiên hoặc cột thứ hai
      if (nameCol === -1) nameCol = codeCol !== -1 ? 1 : 0;

      const studentsToImport = [];
      for (let i = 1; i < rows.length; i++) {
        const val = rows[i][nameCol];
        if (val) {
          const studentObj = { name: String(val).trim() };
          if (dobCol !== -1 && rows[i][dobCol]) {
            let dobVal = rows[i][dobCol];
            if (typeof dobVal === 'number' && dobVal > 0 && dobVal < 100000) {
              // Excel serial date number → convert directly, no timezone issues
              const dateInfo = XLSX.SSF.parse_date_code(dobVal);
              const d = String(dateInfo.d).padStart(2, '0');
              const m = String(dateInfo.m).padStart(2, '0');
              const y = dateInfo.y;
              studentObj.dob = `${d}/${m}/${y}`;
            } else {
              studentObj.dob = String(dobVal).trim();
            }
          }
          if (codeCol !== -1 && rows[i][codeCol]) {
            studentObj.code = String(rows[i][codeCol]).trim();
          }
          studentsToImport.push(studentObj);
        }
      }

      if (studentsToImport.length === 0) {
        alert('Không tìm thấy tên học sinh trong file.');
        return;
      }

      const res = await api('POST', `/api/classes/${currentClassId}/students/bulk`, { students: studentsToImport });
      alert(`Đã thêm thành công ${res.added} học sinh!`);
      // Reload data
      await loadAllData();
      renderCurrentClass();
    } catch (err) {
      if (err.message !== 'Unauthorized') alert('Lỗi: ' + err.message);
    }
  };
  reader.readAsBinaryString(file);
  e.target.value = '';
}

// ─── Sửa nhanh Mã Học Sinh hàng loạt ─────────────────────────────────────
function openBulkCodeModal() {
  const cls = getCurrentClass();
  if (!cls) return;
  if (!cls.students || cls.students.length === 0) {
    alert('Lớp học chưa có học sinh nào.');
    return;
  }

  const modal = document.getElementById('bulk-code-modal');
  const tbody = document.getElementById('bulk-code-tbody');
  if (!modal || !tbody) return;

  tbody.innerHTML = '';

  cls.students.forEach((s, idx) => {
    const tr = document.createElement('tr');
    tr.className = 'bulk-code-row';

    const tdIdx = document.createElement('td');
    tdIdx.style.cssText = 'text-align: center; color: #64748B; font-weight: 600;';
    tdIdx.textContent = idx + 1;
    tr.appendChild(tdIdx);

    const tdName = document.createElement('td');
    tdName.style.cssText = 'font-weight: 600; color: #1E293B;';
    tdName.textContent = s.name;
    tr.appendChild(tdName);

    const tdInput = document.createElement('td');
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'bulk-code-input';
    input.dataset.studentId = s.id;
    input.value = s.code || '';
    input.placeholder = 'Nhập mã...';
    input.spellcheck = false;

    // Phím tắt Enter / Mũi tên để di chuyển nhanh
    input.addEventListener('keydown', (e) => {
      const inputs = Array.from(tbody.querySelectorAll('.bulk-code-input'));
      const currentIndex = inputs.indexOf(input);

      if (e.key === 'Enter' || e.key === 'ArrowDown') {
        e.preventDefault();
        if (currentIndex < inputs.length - 1) {
          inputs[currentIndex + 1].focus();
          inputs[currentIndex + 1].select();
        }
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (currentIndex > 0) {
          inputs[currentIndex - 1].focus();
          inputs[currentIndex - 1].select();
        }
      }
    });

    // Smart paste: Nếu copy nhiều dòng từ Excel thì điền tự động lần lượt xuống các ô dưới
    input.addEventListener('paste', (e) => {
      const text = (e.clipboardData || window.clipboardData).getData('text');
      if (!text) return;
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
      if (lines.length > 1) {
        e.preventDefault();
        const inputs = Array.from(tbody.querySelectorAll('.bulk-code-input'));
        const currentIndex = inputs.indexOf(input);
        for (let k = 0; k < lines.length; k++) {
          if (currentIndex + k < inputs.length) {
            inputs[currentIndex + k].value = lines[k];
            inputs[currentIndex + k].classList.add('highlight-change');
          }
        }
      } else {
        input.classList.add('highlight-change');
      }
    });

    input.addEventListener('input', () => {
      input.classList.add('highlight-change');
    });

    tdInput.appendChild(input);
    tr.appendChild(tdInput);
    tbody.appendChild(tr);
  });

  modal.classList.add('show');

  // Focus ô đầu tiên
  setTimeout(() => {
    const firstInput = tbody.querySelector('.bulk-code-input');
    if (firstInput) {
      firstInput.focus();
      firstInput.select();
    }
  }, 100);
}

function closeBulkCodeModal() {
  const modal = document.getElementById('bulk-code-modal');
  if (modal) modal.classList.remove('show');
}

async function doSaveBulkCodes() {
  if (!currentClassId) return;
  const tbody = document.getElementById('bulk-code-tbody');
  if (!tbody) return;

  const inputs = Array.from(tbody.querySelectorAll('.bulk-code-input'));
  const updates = inputs.map(inp => ({
    id: inp.dataset.studentId,
    code: inp.value.trim()
  }));

  const saveBtn = document.getElementById('save-bulk-code-btn');
  const originalText = saveBtn.innerHTML;
  saveBtn.disabled = true;
  saveBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Đang lưu...';

  try {
    const res = await api('PATCH', `/api/classes/${currentClassId}/students/bulk-codes`, { updates });
    closeBulkCodeModal();
    alert(`Đã cập nhật mã thành công cho ${res.count} học sinh!`);
    await loadAllData();
    renderCurrentClass();
  } catch (err) {
    if (err.message !== 'Unauthorized') showError('Lỗi cập nhật mã: ' + err.message);
  } finally {
    saveBtn.disabled = false;
    saveBtn.innerHTML = originalText;
  }
}

function autoFillBulkCodes() {
  const tbody = document.getElementById('bulk-code-tbody');
  const prefixInput = document.getElementById('bulk-code-prefix');
  if (!tbody || !prefixInput) return;

  const prefix = prefixInput.value.trim();
  const inputs = Array.from(tbody.querySelectorAll('.bulk-code-input'));
  const padLength = inputs.length >= 100 ? 3 : 2;

  inputs.forEach((inp, idx) => {
    const num = String(idx + 1).padStart(padLength, '0');
    inp.value = prefix ? `${prefix}${num}` : num;
    inp.classList.add('highlight-change');
  });
}

function clearAllBulkCodes() {
  const tbody = document.getElementById('bulk-code-tbody');
  if (!tbody) return;
  if (!confirm('Bạn có chắc chắn muốn xóa trống tất cả ô mã học sinh?')) return;
  const inputs = Array.from(tbody.querySelectorAll('.bulk-code-input'));
  inputs.forEach(inp => {
    inp.value = '';
    inp.classList.add('highlight-change');
  });
}

// ─── Auth ─────────────────────────────────────────────────────────────────
async function verifyPassword() {
  const pwd      = document.getElementById('admin-password').value;
  const errorEl  = document.getElementById('password-error');
  errorEl.style.display = 'none';

  if (!pwd) return;

  // Theo dõi số lần thử (client-side, max 5 khớp với server rate limiter)
  if (typeof window._loginAttempts === 'undefined') window._loginAttempts = 0;
  const MAX_ATTEMPTS = 5;

  try {
    const res = await api('POST', '/api/admin/login', { password: pwd });
    window._loginAttempts = 0; // reset khi đăng nhập thành công
    setToken(res.token);
    isAdmin = true;
    document.getElementById('password-modal').classList.remove('show');
    updateAdminUI();
    renderClassTabs();
    renderCurrentClass();
  } catch (err) {
    window._loginAttempts++;
    const remaining = Math.max(0, MAX_ATTEMPTS - window._loginAttempts);
    let msg = '🔐 Sai mật khẩu!';
    if (remaining > 0) {
      msg += ` Còn ${remaining} lần thử.`;
    } else {
      msg = '🔒 Đã vượt quá số lần thử. Vui lòng chờ 15 phút rồi thử lại.';
    }
    // Nếu server trả về thông báo quá nhiều lần thử (rate limit)
    if (err.message && err.message.includes('nhiều')) {
      msg = '🔒 Quá nhiều lần thử sai. Vui lòng chờ 15 phút rồi thử lại.';
    }
    errorEl.textContent = msg;
    errorEl.style.display = 'block';
  }
}

function doLogout() {
  clearToken();
  isAdmin = false;
  isEditingMode = false;
  
  if (currentSection === 'games') {
    currentSection = 'collected';
  }
  
  updateAdminUI();
  renderClassTabs();
  renderCurrentClass();
}

// ─── Admin UI ─────────────────────────────────────────────────────────────
function updateAdminUI() {
  const toggleBtn      = document.getElementById('admin-toggle');
  const editModeToggle = document.getElementById('edit-mode-toggle');

  const conversionTable = document.getElementById('conversion-table');

  if (isAdmin) {
    document.body.classList.add('is-admin');
    toggleBtn.classList.add('unlocked');
    toggleBtn.innerHTML = '<i class="fa-solid fa-lock-open"></i>';
    editModeToggle.style.display = 'inline-flex';
    if (conversionTable) conversionTable.style.display = 'block';

    if (isEditingMode) {
      document.body.classList.add('is-editing');
      editModeToggle.innerHTML = '<i class="fa-solid fa-user-gear"></i> Tắt Chỉnh Sửa';
      editModeToggle.style.background = '#ff9800';
      editModeToggle.style.color      = 'white';
    } else {
      document.body.classList.remove('is-editing');
      editModeToggle.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> Bật Chỉnh Sửa';
      editModeToggle.style.background = 'white';
      editModeToggle.style.color      = '#ff9800';
    }
  } else {
    document.body.classList.remove('is-admin', 'is-editing');
    toggleBtn.classList.remove('unlocked');
    toggleBtn.innerHTML = '<i class="fa-solid fa-lock"></i>';
    editModeToggle.style.display = 'none';
    isEditingMode = false;
    if (conversionTable) conversionTable.style.display = 'none';
  }
}

// ─── Data loading ─────────────────────────────────────────────────────────
async function loadAllData() {
  // Giữ lại các imageUrl đã được tải về bộ nhớ (lazy-loaded) khỏi bị xóa khi SSE reload
  const localImageCache = {}; // { classId: { eventId: dataUrl } }
  if (appData && appData.length > 0) {
    appData.forEach(cls => {
      if (cls.events && cls.events.length > 0) {
        cls.events.forEach(evt => {
          if (evt.imageUrl && evt.imageUrl.startsWith('data:image/')) {
            if (!localImageCache[cls.id]) localImageCache[cls.id] = {};
            localImageCache[cls.id][evt.id] = evt.imageUrl;
          }
        });
      }
    });
  }

  appData = await api('GET', '/api/classes');

  // Phục hồi lại các ảnh đã lazy-load vào data mới (tránh tải lại không cần thiết)
  if (Object.keys(localImageCache).length > 0) {
    appData.forEach(cls => {
      if (localImageCache[cls.id] && cls.events) {
        cls.events.forEach(evt => {
          if (localImageCache[cls.id][evt.id]) {
            evt.imageUrl = localImageCache[cls.id][evt.id];
          }
        });
      }
    });
  }

  const visibleClasses = isEditingMode ? appData : appData.filter(c => !c.isHidden);
  
  if (!currentClassId && visibleClasses.length > 0) {
    currentClassId = visibleClasses[0].id;
  }
  
  if (currentClassId && !appData.find(c => c.id === currentClassId)) {
    currentClassId = visibleClasses.length > 0 ? visibleClasses[0].id : null;
  }
  
  // Nếu class đang chọn bị ẩn mà đang ở chế độ xem thì nhảy sang lớp khác
  const currentObj = appData.find(c => c.id === currentClassId);
  if (currentObj && currentObj.isHidden && !isEditingMode && visibleClasses.length > 0) {
    currentClassId = visibleClasses[0].id;
  }
}

async function loadTitle() {
  try {
    const res = await api('GET', '/api/settings');
    if (res.title) {
      document.getElementById('app-main-title').textContent = res.title;
      localStorage.setItem('classPointsTitle', res.title);
    }
  } catch (_) {}
}

function switchSection(section) {
  // Bỏ chặn Random tab nếu không phải admin
  if (section === 'games' && !isAdmin) {
    section = 'collected';
  }
  currentSection = section;

  // Cập nhật tab active
  document.querySelectorAll('.section-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.section === section);
  });

  // Hiển thị/ẩn panel
  document.querySelectorAll('.section-panel').forEach(panel => {
    panel.classList.toggle('active', panel.dataset.section === section);
  });
}

// ─── Admin Master Grade Sheet Modal ───────────────────────────────────────
function openAdminGradesModal() {
  const modal = document.getElementById('admin-grades-modal');
  if (!modal) return;
  const body = document.getElementById('admin-grades-body');
  const searchInput = document.getElementById('admin-grades-search');
  const closeBtn = document.getElementById('admin-grades-close');

  modal.classList.add('show');

  closeBtn.onclick = () => modal.classList.remove('show');

  // Toolbar buttons
  const importBtn = document.getElementById('btn-admin-grades-import');
  const templateBtn = document.getElementById('btn-admin-grades-template');
  const lockHk1Btn = document.getElementById('btn-admin-grades-lock-hk1');
  const lockHk2Btn = document.getElementById('btn-admin-grades-lock-hk2');

  function updateLockButtons() {
    if (lockHk1Btn) {
      if (globalSettings.lockRedeemHk1) {
        lockHk1Btn.className = 'btn-grade-action btn-lock-active';
        lockHk1Btn.style.background = 'linear-gradient(135deg, #ef4444, #dc2626)';
        lockHk1Btn.style.color = '#fff';
        lockHk1Btn.style.boxShadow = '0 2px 8px rgba(239, 68, 68, 0.3)';
        lockHk1Btn.innerHTML = '<i class="fa-solid fa-lock"></i> Đã khóa quy đổi HK1';
      } else {
        lockHk1Btn.className = 'btn-grade-action';
        lockHk1Btn.style.background = 'linear-gradient(135deg, #3b82f6, #2563eb)';
        lockHk1Btn.style.color = '#fff';
        lockHk1Btn.style.boxShadow = '0 2px 8px rgba(59, 130, 246, 0.25)';
        lockHk1Btn.innerHTML = '<i class="fa-solid fa-lock-open"></i> Khóa quy đổi HK1';
      }
    }

    if (lockHk2Btn) {
      if (globalSettings.lockRedeemHk2) {
        lockHk2Btn.className = 'btn-grade-action btn-lock-active';
        lockHk2Btn.style.background = 'linear-gradient(135deg, #ef4444, #dc2626)';
        lockHk2Btn.style.color = '#fff';
        lockHk2Btn.style.boxShadow = '0 2px 8px rgba(239, 68, 68, 0.3)';
        lockHk2Btn.innerHTML = '<i class="fa-solid fa-lock"></i> Đã khóa quy đổi HK2';
      } else {
        lockHk2Btn.className = 'btn-grade-action';
        lockHk2Btn.style.background = 'linear-gradient(135deg, #10b981, #059669)';
        lockHk2Btn.style.color = '#fff';
        lockHk2Btn.style.boxShadow = '0 2px 8px rgba(16, 185, 129, 0.25)';
        lockHk2Btn.innerHTML = '<i class="fa-solid fa-lock-open"></i> Khóa quy đổi HK2';
      }
    }
  }

  if (importBtn) {
    importBtn.onclick = () => {
      const cls = getCurrentClass();
      if (!cls) return;
      doImportGradesExcel(cls.id, () => renderMasterTable());
    };
  }
  if (templateBtn) {
    templateBtn.onclick = () => {
      const cls = getCurrentClass();
      if (!cls) return;
      doDownloadGradeTemplate(cls.id);
    };
  }

  if (lockHk1Btn) {
    lockHk1Btn.onclick = async () => {
      try {
        const patchRes = await api('PATCH', '/api/settings', { lockRedeemHk1: !globalSettings.lockRedeemHk1 });
        globalSettings.lockRedeemHk1 = patchRes.lockRedeemHk1;
        showSuccess(`Đã ${globalSettings.lockRedeemHk1 ? 'KHÓA' : 'MỞ'} quy đổi điểm cho Học kỳ I.`);
        updateLockButtons();
        renderMasterTable();
      } catch (err) { showError(err.message); }
    };
  }

  if (lockHk2Btn) {
    lockHk2Btn.onclick = async () => {
      try {
        const patchRes = await api('PATCH', '/api/settings', { lockRedeemHk2: !globalSettings.lockRedeemHk2 });
        globalSettings.lockRedeemHk2 = patchRes.lockRedeemHk2;
        showSuccess(`Đã ${globalSettings.lockRedeemHk2 ? 'KHÓA' : 'MỞ'} quy đổi điểm cho Học kỳ II.`);
        updateLockButtons();
        renderMasterTable();
      } catch (err) { showError(err.message); }
    };
  }

  updateLockButtons();


  function renderMasterTable() {
    const cls = getCurrentClass();
    if (!cls || !cls.students || cls.students.length === 0) {
      body.innerHTML = '<div style="text-align: center; padding: 40px; color: #94a3b8; font-weight: 700;">Không có học sinh nào trong lớp này.</div>';
      return;
    }

    const searchTerm = (searchInput.value || '').trim().toLowerCase();
    const filteredStudents = cls.students.filter(s => {
      if (!searchTerm) return true;
      return (s.name || '').toLowerCase().includes(searchTerm) || (s.code || '').toLowerCase().includes(searchTerm);
    });

    const hk1LockBadge = globalSettings.lockRedeemHk1 ? ' <span style="color: #ef4444; font-size: 0.85rem;" title="Đã khóa quy đổi/cộng điểm HK1"><i class="fa-solid fa-lock"></i></span>' : '';
    const hk2LockBadge = globalSettings.lockRedeemHk2 ? ' <span style="color: #ef4444; font-size: 0.85rem;" title="Đã khóa quy đổi/cộng điểm HK2"><i class="fa-solid fa-lock"></i></span>' : '';

    let html = `
      <table class="admin-master-grade-table">
        <thead>
          <tr>
            <th rowspan="2" style="min-width: 170px;">STT & Học sinh</th>
            <th rowspan="2" style="min-width: 100px;">Điểm thưởng 🍊</th>
            <th colspan="7" style="background: #eff6ff; color: #1d4ed8;">HỌC KỲ I${hk1LockBadge}</th>
            <th colspan="7" style="background: #ecfdf5; color: #047857;">HỌC KỲ II${hk2LockBadge}</th>
            <th rowspan="2" style="min-width: 70px; background: #fff7ed; color: #c2410c;">TB NĂM</th>
          </tr>
          <tr>
            <!-- HK1 -->
            <th style="background: #eff6ff;">HS1 - 1</th>
            <th style="background: #eff6ff;">HS1 - 2</th>
            <th style="background: #eff6ff;">HS1 - 3</th>
            <th style="background: #eff6ff;">HS1 - 4</th>
            <th style="background: #dbeafe;">HS2 (Giữa)</th>
            <th style="background: #bfdbfe;">HS3 (Cuối)</th>
            <th style="background: #93c5fd; color: #1e3a8a;">TB HK1</th>
            <!-- HK2 -->
            <th style="background: #ecfdf5;">HS1 - 1</th>
            <th style="background: #ecfdf5;">HS1 - 2</th>
            <th style="background: #ecfdf5;">HS1 - 3</th>
            <th style="background: #ecfdf5;">HS1 - 4</th>
            <th style="background: #d1fae5;">HS2 (Giữa)</th>
            <th style="background: #a7f3d0;">HS3 (Cuối)</th>
            <th style="background: #6ee7b7; color: #064e3b;">TB HK2</th>
          </tr>
        </thead>
        <tbody>
    `;

    body.innerHTML = html + '</tbody></table>';
    const tbody = body.querySelector('tbody');

    filteredStudents.forEach((student, idx) => {
      const tr = document.createElement('tr');
      tr.dataset.studentId = student.id;

      // 1. Info Cell
      const tdInfo = document.createElement('td');
      const curStreak = (typeof student.streak === 'number' && student.streak > 0) ? student.streak : 0;
      const tierCls = getStreakTierClass(curStreak);
      tdInfo.innerHTML = `
        <div class="admin-master-student-info" style="display: flex; align-items: center; gap: 8px;">
          <div style="display: flex; flex-direction: column; align-items: center; justify-content: center; min-width: 22px;">
            <button class="btn-master-move-up" title="Đẩy học sinh lên trên" style="border:none; background:none; cursor:pointer; color:#94a3b8; font-size:11px; padding:0; line-height:1; ${idx === 0 ? 'visibility:hidden;' : ''}"><i class="fa-solid fa-chevron-up"></i></button>
            <span style="font-size: 0.75rem; font-weight: 800; color: #94a3b8; line-height: 1.2;">${idx + 1}</span>
            <button class="btn-master-move-down" title="Đẩy học sinh xuống dưới" style="border:none; background:none; cursor:pointer; color:#94a3b8; font-size:11px; padding:0; line-height:1; ${idx === filteredStudents.length - 1 ? 'visibility:hidden;' : ''}"><i class="fa-solid fa-chevron-down"></i></button>
          </div>
          <div>
            <div style="font-weight: 800; color: #1e293b; cursor: pointer;" title="Bấm để xem chi tiết học sinh">${student.name}<span class="master-streak-pill${tierCls}" style="${curStreak > 0 ? '' : 'display:none;'}"><span class="streak-fire">🔥</span><span class="streak-count">x${curStreak}</span></span></div>
            ${student.code ? `<div style="font-size: 0.72rem; color: #64748b;">Mã: ${student.code}</div>` : ''}
          </div>
        </div>
      `;

      const btnMoveUp = tdInfo.querySelector('.btn-master-move-up');
      if (btnMoveUp) {
        btnMoveUp.onclick = async (e) => {
          e.stopPropagation();
          await doMoveStudent(cls.id, student.id, -1);
          renderMasterTable();
        };
      }
      const btnMoveDown = tdInfo.querySelector('.btn-master-move-down');
      if (btnMoveDown) {
        btnMoveDown.onclick = async (e) => {
          e.stopPropagation();
          await doMoveStudent(cls.id, student.id, 1);
          renderMasterTable();
        };
      }
      tdInfo.querySelector('div > div').onclick = () => {
        const popupModal = document.getElementById('student-popup-modal');
        const popupBody = document.getElementById('student-popup-body');
        if (popupModal && popupBody) {
          popupModal.classList.add('show');
          renderGradeReport(popupBody, student, student.grades, student.points || 0, cls.id, 'ADMIN');
        }
      };
      tr.appendChild(tdInfo);

      // 2. Points Cell 🍊
      const tdPoints = document.createElement('td');
      const ptsVal = student.points || 0;
      tdPoints.innerHTML = `
        <div class="admin-master-pts-box">
          <button class="admin-master-pts-btn btn-minus-pts" title="Trừ 1 điểm 🍊">-</button>
          <span class="pts-text-display" title="Bấm vào để nhập số điểm 🍊 trực tiếp" style="cursor: pointer; padding: 2px 5px; border-radius: 6px; font-weight: 800; user-select: none;">${ptsVal} 🍊</span>
          <button class="admin-master-pts-btn btn-plus-pts" title="Cộng 1 điểm 🍊">+</button>
        </div>
      `;
      const ptsDisplay = tdPoints.querySelector('.pts-text-display');
      const streakPill = tr.querySelector('.master-streak-pill');
      const updateMasterPtsCell = (oldPts) => {
        const newPts = student.points || 0;
        if (streakPill) {
          setStreakElementState(streakPill, student.streak);
        }
        if ((oldPts > 0) !== (newPts > 0)) {
          // Chỉ vẽ lại bảng khi trạng thái >0 thay đổi (để ẩn/hiện nút +🍊 ở các ô HS1)
          renderMasterTable();
        } else if (ptsDisplay) {
          ptsDisplay.textContent = `${newPts} 🍊`;
        }
      };
      tdPoints.querySelector('.btn-minus-pts').onclick = (e) => {
        e.stopPropagation();
        const oldPts = student.points || 0;
        doUpdatePoints(cls.id, student.id, -1);
        updateMasterPtsCell(oldPts);
      };
      tdPoints.querySelector('.btn-plus-pts').onclick = (e) => {
        e.stopPropagation();
        const oldPts = student.points || 0;
        doUpdatePoints(cls.id, student.id, 1);
        updateMasterPtsCell(oldPts);
      };

      // Click trực tiếp vào số điểm để sửa bằng cách gõ số
      if (ptsDisplay) {
        ptsDisplay.onclick = (e) => {
          e.stopPropagation();
          const input = document.createElement('input');
          input.type = 'number';
          input.className = 'admin-master-pts-input';
          input.value = ptsVal;
          input.min = '0';
          input.style.cssText = 'width: 52px; text-align: center; font-weight: 800; font-size: 0.85rem; border: 1.5px solid #f57c00; border-radius: 6px; padding: 1px 2px; outline: none; background: #ffffff; color: #1e293b; margin: 0 2px;';

          let submitted = false;
          const finishEdit = async () => {
            if (submitted) return;
            submitted = true;
            let targetVal = parseInt(input.value);
            if (isNaN(targetVal) || targetVal < 0) targetVal = 0;
            const delta = targetVal - ptsVal;
            if (delta !== 0) {
              await doUpdatePoints(cls.id, student.id, delta);
            }
            renderMasterTable();
          };

          input.onkeydown = (evt) => {
            if (evt.key === 'Enter') {
              evt.preventDefault();
              finishEdit();
            } else if (evt.key === 'Escape') {
              submitted = true;
              renderMasterTable();
            }
          };

          input.onblur = finishEdit;

          ptsDisplay.replaceWith(input);
          input.focus();
          input.select();
        };
      }

      tr.appendChild(tdPoints);

      // Grades data helper
      const grades = student.grades || { hk1: { hs1: [null, null, null, null], hs2: null, hs3: null }, hk2: { hs1: [null, null, null, null], hs2: null, hs3: null } };
      
      const setupHs1HoverActions = (td, semKey, slotIdx, val) => {
        td.classList.add('grade-cell-hover-admin');
        const adminActions = document.createElement('div');
        adminActions.className = 'admin-cell-hover-actions';

        const isSemLocked = (semKey === 'hk1' && globalSettings.lockRedeemHk1) || (semKey === 'hk2' && globalSettings.lockRedeemHk2);

        if (!isSemLocked && (student.points || 0) > 0 && (val === null || val < 10.0)) {
          const quickRedeemBtn = document.createElement('button');
          quickRedeemBtn.className = 'cell-action-btn btn-action-redeem';
          quickRedeemBtn.title = '🍊 Quy đổi điểm thưởng cho học sinh';
          quickRedeemBtn.innerHTML = '<i class="fa-solid fa-plus"></i>🍊';
          quickRedeemBtn.onclick = (e) => {
            e.stopPropagation();
            showRedeemHs1Modal(cls.id, student, student.grades, student.points || 0, 'ADMIN', (updatedGrades, updatedPoints) => {
              student.grades = updatedGrades;
              student.points = updatedPoints;
              renderMasterTable();
            }, semKey, slotIdx);
          };
          adminActions.appendChild(quickRedeemBtn);
        }

        const quickEditBtn = document.createElement('button');
        quickEditBtn.className = 'cell-action-btn btn-action-edit';
        quickEditBtn.title = '✏️ Sửa điểm trực tiếp';
        quickEditBtn.innerHTML = '<i class="fa-solid fa-pen"></i>';
        quickEditBtn.onclick = (e) => {
          e.stopPropagation();
          td.click();
        };
        adminActions.appendChild(quickEditBtn);
        td.appendChild(adminActions);
      };

      // === HK1 Cells ===
      const hk1 = grades.hk1 || { hs1: [null, null, null, null], hs2: null, hs3: null };
      for (let i = 0; i < 4; i++) {
        const td = document.createElement('td');
        const val = hk1.hs1 ? hk1.hs1[i] : null;
        renderGradeCell(td, val, true, (newVal) => {
          if (!grades.hk1) grades.hk1 = { hs1: [null, null, null, null], hs2: null, hs3: null };
          if (!grades.hk1.hs1) grades.hk1.hs1 = [null, null, null, null];
          grades.hk1.hs1[i] = newVal;
          saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
          renderMasterTable();
        });
        setupHs1HoverActions(td, 'hk1', i, val);
        tr.appendChild(td);
      }

      // HK1 HS2
      const tdHk1Hs2 = document.createElement('td');
      renderGradeCell(tdHk1Hs2, hk1.hs2, true, (newVal) => {
        if (!grades.hk1) grades.hk1 = { hs1: [null, null, null, null], hs2: null, hs3: null };
        grades.hk1.hs2 = newVal;
        saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
        renderMasterTable();
      });
      tr.appendChild(tdHk1Hs2);

      // HK1 HS3
      const tdHk1Hs3 = document.createElement('td');
      renderGradeCell(tdHk1Hs3, hk1.hs3, true, (newVal) => {
        if (!grades.hk1) grades.hk1 = { hs1: [null, null, null, null], hs2: null, hs3: null };
        grades.hk1.hs3 = newVal;
        saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
        renderMasterTable();
      });
      tr.appendChild(tdHk1Hs3);

      // HK1 TB
      const tdHk1Avg = document.createElement('td');
      const avg1 = calcSemesterAvg(hk1);
      tdHk1Avg.style.fontWeight = '800';
      tdHk1Avg.style.color = '#1d4ed8';
      tdHk1Avg.textContent = avg1 !== null ? avg1.toFixed(2) : '—';
      tr.appendChild(tdHk1Avg);

      // === HK2 Cells ===
      const hk2 = grades.hk2 || { hs1: [null, null, null, null], hs2: null, hs3: null };
      for (let i = 0; i < 4; i++) {
        const td = document.createElement('td');
        const val = hk2.hs1 ? hk2.hs1[i] : null;
        renderGradeCell(td, val, true, (newVal) => {
          if (!grades.hk2) grades.hk2 = { hs1: [null, null, null, null], hs2: null, hs3: null };
          if (!grades.hk2.hs1) grades.hk2.hs1 = [null, null, null, null];
          grades.hk2.hs1[i] = newVal;
          saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
          renderMasterTable();
        });
        setupHs1HoverActions(td, 'hk2', i, val);
        tr.appendChild(td);
      }

      // HK2 HS2
      const tdHk2Hs2 = document.createElement('td');
      renderGradeCell(tdHk2Hs2, hk2.hs2, true, (newVal) => {
        if (!grades.hk2) grades.hk2 = { hs1: [null, null, null, null], hs2: null, hs3: null };
        grades.hk2.hs2 = newVal;
        saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
        renderMasterTable();
      });
      tr.appendChild(tdHk2Hs2);

      // HK2 HS3
      const tdHk2Hs3 = document.createElement('td');
      renderGradeCell(tdHk2Hs3, hk2.hs3, true, (newVal) => {
        if (!grades.hk2) grades.hk2 = { hs1: [null, null, null, null], hs2: null, hs3: null };
        grades.hk2.hs3 = newVal;
        saveGradesAndRefresh(cls.id, student, grades, document.createElement('div'), student.points || 0);
        renderMasterTable();
      });
      tr.appendChild(tdHk2Hs3);

      // HK2 TB
      const tdHk2Avg = document.createElement('td');
      const avg2 = calcSemesterAvg(hk2);
      tdHk2Avg.style.fontWeight = '800';
      tdHk2Avg.style.color = '#047857';
      tdHk2Avg.textContent = avg2 !== null ? avg2.toFixed(2) : '—';
      tr.appendChild(tdHk2Avg);

      // === Yearly Avg ===
      const tdYearly = document.createElement('td');
      tdYearly.style.fontWeight = '800';
      tdYearly.style.color = '#c2410c';
      let yAvg = null;
      if (avg1 !== null && avg2 !== null) {
        yAvg = Math.round(((avg1 + avg2 * 2) / 3) * 100) / 100;
      } else if (avg2 !== null) {
        yAvg = avg2;
      } else if (avg1 !== null) {
        yAvg = avg1;
      }
      tdYearly.textContent = yAvg !== null ? yAvg.toFixed(2) : '—';
      tr.appendChild(tdYearly);

      tbody.appendChild(tr);
    });
  }

  searchInput.oninput = renderMasterTable;
  renderMasterTable();
}

// ─── Event Wiring ─────────────────────────────────────────────────────────
function setupListeners() {
  document.querySelectorAll('.section-tab').forEach(tab => {
    tab.addEventListener('click', () => switchSection(tab.dataset.section));
  });

  const openAdminGradesBtn = document.getElementById('btn-open-admin-grades');
  if (openAdminGradesBtn) {
    openAdminGradesBtn.addEventListener('click', openAdminGradesModal);
  }

  document.getElementById('history-search-input').addEventListener('input', () => {
    if (currentClassId) renderHistoryPanel(currentClassId);
  });

  const dateFilterInput = document.getElementById('history-date-filter');
  if (dateFilterInput) {
    dateFilterInput.addEventListener('change', () => {
      if (currentClassId) renderHistoryPanel(currentClassId);
    });
  }

  const typeFilterSelect = document.getElementById('history-type-filter');
  if (typeFilterSelect) {
    typeFilterSelect.addEventListener('change', () => {
      if (currentClassId) renderHistoryPanel(currentClassId);
    });
  }

  const clearDateBtn = document.getElementById('history-clear-date-btn');
  if (clearDateBtn) {
    clearDateBtn.addEventListener('click', () => {
      if (dateFilterInput) dateFilterInput.value = '';
      if (currentClassId) renderHistoryPanel(currentClassId);
    });
  }

  // Admin toggle
  document.getElementById('admin-toggle').addEventListener('click', () => {
    if (isAdmin) {
      doLogout();
    } else {
      const modal = document.getElementById('password-modal');
      modal.classList.add('show');
      document.getElementById('admin-password').value = '';
      document.getElementById('password-error').style.display = 'none';
      document.getElementById('admin-password').focus();
    }
  });

  document.getElementById('close-modal').addEventListener('click', () => {
    document.getElementById('password-modal').classList.remove('show');
  });

  document.getElementById('submit-password').addEventListener('click', verifyPassword);
  document.getElementById('admin-password').addEventListener('keypress', e => {
    if (e.key === 'Enter') verifyPassword();
  });

  // Session expired OK button
  document.getElementById('session-expired-ok').addEventListener('click', () => {
    document.getElementById('session-expired-modal').classList.remove('show');
  });

  // Edit mode toggle
  document.getElementById('edit-mode-toggle').addEventListener('click', () => {
    if (!isAdmin) return;
    isEditingMode = !isEditingMode;
    
    // Nếu vừa tắt edit mode mà lớp hiện tại đang bị ẩn, chuyển sang lớp khác
    const currentObj = appData.find(c => c.id === currentClassId);
    if (!isEditingMode && currentObj && currentObj.isHidden) {
      const visibleClasses = appData.filter(c => !c.isHidden);
      if (visibleClasses.length > 0) {
        currentClassId = visibleClasses[0].id;
      }
    }
    
    updateAdminUI();
    renderClassTabs();
    renderCurrentClass();
  });

  // Class actions
  document.getElementById('add-class-btn').addEventListener('click', doAddClass);
  document.getElementById('edit-class-btn').addEventListener('click', doEditClassName);
  document.getElementById('edit-class-gif-btn').addEventListener('click', doEditClassGif);
  document.getElementById('toggle-hide-class-btn').addEventListener('click', doToggleHideClass);
  document.getElementById('delete-class-btn').addEventListener('click', doDeleteClass);

  // Student actions
  document.getElementById('add-student-btn').addEventListener('click', doAddStudent);
  document.getElementById('excel-upload').addEventListener('change', handleExcelUpload);
  document.getElementById('excel-template-btn').addEventListener('click', () => {
    // Generate a template using the XLSX library already loaded
    const headers = [["Mã học sinh", "Họ và tên học sinh", "Ngày sinh (DD/MM/YYYY)"]];
    const data = [
      ["HS001", "Nguyễn Văn A", "15/05/2012"],
      ["HS002", "Trần Thị B", "20/11/2012"],
      ["HS003", "Lê Văn C", ""]
    ];
    const ws = XLSX.utils.aoa_to_sheet(headers.concat(data));
    // Set column widths
    ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 22 }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Danh sach hoc sinh");
    
    // Trigger browser download
    XLSX.writeFile(wb, "Mau_nhap_hoc_sinh.xlsx");
  });

  const deleteAllBtn = document.getElementById('delete-all-students-btn');
  if (deleteAllBtn) {
    deleteAllBtn.addEventListener('click', async () => {
      if (!currentClassId) return;
      if (confirm('Bạn có chắc chắn muốn xóa TOÀN BỘ học sinh trong lớp này? Hành động này không thể hoàn tác!')) {
        try {
          await api('DELETE', `/api/classes/${currentClassId}/students`);
          alert('Đã xóa tất cả học sinh!');
          await loadAllData();
          renderCurrentClass();
        } catch (err) {
          if (err.message !== 'Unauthorized') showError(err.message);
        }
      }
    });
  }

  // Bulk Edit Student Codes
  const bulkEditCodeBtn = document.getElementById('bulk-edit-code-btn');
  if (bulkEditCodeBtn) {
    bulkEditCodeBtn.addEventListener('click', openBulkCodeModal);
  }

  const closeBulkCodeModalBtn = document.getElementById('close-bulk-code-modal');
  if (closeBulkCodeModalBtn) {
    closeBulkCodeModalBtn.addEventListener('click', closeBulkCodeModal);
  }

  const cancelBulkCodeBtn = document.getElementById('cancel-bulk-code-btn');
  if (cancelBulkCodeBtn) {
    cancelBulkCodeBtn.addEventListener('click', closeBulkCodeModal);
  }

  const saveBulkCodeBtn = document.getElementById('save-bulk-code-btn');
  if (saveBulkCodeBtn) {
    saveBulkCodeBtn.addEventListener('click', doSaveBulkCodes);
  }

  const autofillBtn = document.getElementById('bulk-code-autofill-btn');
  if (autofillBtn) {
    autofillBtn.addEventListener('click', autoFillBulkCodes);
  }

  const clearBtn = document.getElementById('bulk-code-clear-btn');
  if (clearBtn) {
    clearBtn.addEventListener('click', clearAllBulkCodes);
  }

  const bulkCodeModal = document.getElementById('bulk-code-modal');
  if (bulkCodeModal) {
    bulkCodeModal.addEventListener('click', (e) => {
      if (e.target === bulkCodeModal) closeBulkCodeModal();
    });
  }

  // Title
  document.getElementById('edit-title-btn').addEventListener('click', doEditTitle);

  
  // History panel collapse
  document.getElementById('history-header').addEventListener('click', () => {
    const panel = document.getElementById('history-panel');
    panel.classList.toggle('minimized');
    if (!panel.classList.contains('minimized') && _historyDirty && currentClassId) {
      renderHistoryPanel(currentClassId);
    }
  });

  // Theme Modal
  document.getElementById('theme-btn').addEventListener('click', () => {
    document.getElementById('theme-modal').classList.add('show');
  });
  document.getElementById('close-theme-modal').addEventListener('click', () => {
    document.getElementById('theme-modal').classList.remove('show');
  });
  // Theme options
  document.querySelectorAll('.theme-option').forEach(opt => {
    opt.addEventListener('click', async () => {
      await saveThemeToServer({ theme: opt.dataset.theme });
      applyTheme();
    });
  });
  document.getElementById('toggle-frames').addEventListener('change', async e => {
    await saveThemeToServer({ useFrames: e.target.checked });
    renderCurrentClass();
  });
  document.getElementById('custom-bg-upload').addEventListener('change', e => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 3 * 1024 * 1024) {
      alert('Ảnh quá lớn! Vui lòng chọn ảnh nhỏ hơn 3MB.');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = async evt => {
      await saveThemeToServer({ customBg: evt.target.result });
      applyTheme();
    };
    reader.readAsDataURL(file);
  });
  document.getElementById('clear-custom-bg').addEventListener('click', async () => {
    await saveThemeToServer({ customBg: null });
    document.getElementById('custom-bg-upload').value = '';
    applyTheme();
  });
}


// ─── Utility ──────────────────────────────────────────────────────────────
function showError(msg, title = 'Thông báo', icon = '⚠️') {
  const modal = document.getElementById('custom-alert-modal');
  if (!modal) {
    alert(msg);
    return;
  }
  modal.style.zIndex = '30000';
  document.getElementById('custom-alert-icon').textContent = icon;
  document.getElementById('custom-alert-title').textContent = title;
  document.getElementById('custom-alert-message').textContent = msg;
  modal.classList.add('show');
  
  const okBtn = document.getElementById('custom-alert-ok-btn');
  okBtn.focus();
  okBtn.onclick = () => {
    modal.classList.remove('show');
  };
}

function showSuccess(msg, title = 'Thành công') {
  showError(msg, title, '🎉');
}

function showCustomAlert(title, msg, icon = 'ℹ️') {
  showError(msg, title, icon);
}



// ══════════════════════════════════════════════════════════════════════════════
// 🦆 RACE DUCK — LAKE WATER ALL-IN-ONE (Duck Race like classic Online Duck Race)
// ══════════════════════════════════════════════════════════════════════════════

const DUCK_SKINS = [
  { body: '#FFD700', beak: '#FF8C00', eye: '#1a1a1a', hat: null,        wing: '#FFA500' },
  { body: '#FF6B6B', beak: '#c0392b', eye: '#fff',   hat: 'crown',     wing: '#e74c3c' },
  { body: '#74b9ff', beak: '#0984e3', eye: '#fff',   hat: null,        wing: '#0984e3' },
  { body: '#a29bfe', beak: '#6c5ce7', eye: '#fff',   hat: 'tophat',    wing: '#6c5ce7' },
  { body: '#55efc4', beak: '#00b894', eye: '#1a1a1a',hat: 'pirate',    wing: '#00b894' },
  { body: '#fd79a8', beak: '#e84393', eye: '#fff',   hat: 'bow',       wing: '#e84393' },
  { body: '#fdcb6e', beak: '#e17055', eye: '#1a1a1a',hat: 'cap',       wing: '#e17055' },
  { body: '#dfe6e9', beak: '#b2bec3', eye: '#636e72',hat: 'wizard',    wing: '#b2bec3' },
  { body: '#2d3436', beak: '#636e72', eye: '#FFD700',hat: 'glasses',   wing: '#636e72' },
  { body: '#e17055', beak: '#d35400', eye: '#fff',   hat: 'tophat',    wing: '#d35400' },
  { body: '#00cec9', beak: '#00b894', eye: '#fff',   hat: 'crown',     wing: '#00b894' },
  { body: '#fab1a0', beak: '#e17055', eye: '#1a1a1a',hat: 'headphones',wing: '#e17055' },
  { body: '#95a5a6', beak: '#7f8c8d', eye: '#1a1a1a',hat: 'viking',    wing: '#7f8c8d' },
  { body: '#f39c12', beak: '#d35400', eye: '#fff',   hat: 'ninja',     wing: '#e67e22' },
  { body: '#16a085', beak: '#16a085', eye: '#FFD700',hat: 'detective', wing: '#1abc9c' },
  { body: '#8e44ad', beak: '#9b59b6', eye: '#fff',   hat: 'chef',      wing: '#9b59b6' },
  { body: '#27ae60', beak: '#2ecc71', eye: '#1a1a1a',hat: 'cap',       wing: '#2ecc71' },
  { body: '#e74c3c', beak: '#c0392b', eye: '#FFD700',hat: 'crown',     wing: '#c0392b' },
  { body: '#34495e', beak: '#2c3e50', eye: '#fff',   hat: 'pirate',    wing: '#2c3e50' },
  { body: '#d35400', beak: '#e67e22', eye: '#fff',   hat: 'wizard',    wing: '#e67e22' },
];

function getDuckSVG(skin, size) {
  size = size || 52;
  var body = skin.body, beak = skin.beak, hat = skin.hat;
  var gid = (body + beak).replace(/#/g, '').substring(0, 10);

  var hatSvg = '';
  if (hat === 'crown') {
    hatSvg = '<g transform="translate(13,-3)"><rect x="0" y="8" width="18" height="3" rx="1.2" fill="#FFA500"/><polygon points="2,8 4.5,1 9,5.5 13.5,1 16,8" fill="#FFD700" stroke="#E67E22" stroke-width="0.5"/><circle cx="4.5" cy="1.8" r="1.1" fill="#E74C3C"/><circle cx="9" cy="5.5" r="0.8" fill="#fff"/><circle cx="13.5" cy="1.8" r="1.1" fill="#3498DB"/></g>';
  } else if (hat === 'tophat') {
    hatSvg = '<g transform="translate(13,-5)"><rect x="1" y="2" width="15" height="11" rx="1" fill="#2D3436"/><rect x="-1" y="12.5" width="19" height="2.8" rx="1.2" fill="#1E272C"/><rect x="1" y="9.5" width="15" height="2.2" fill="#E74C3C"/></g>';
  } else if (hat === 'wizard') {
    hatSvg = '<g transform="translate(11,-10)"><polygon points="11,0 2,17 20,17" fill="#6C5CE7"/><ellipse cx="11" cy="17" rx="10" ry="2.5" fill="#4834D4"/><polygon points="11,5 12.2,8.5 16,8.5 13,10.5 14,14 11,12 8,14 9,10.5 6,8.5 9.8,8.5" fill="#FFD700"/></g>';
  } else if (hat === 'cap') {
    hatSvg = '<g transform="translate(11,4)"><path d="M0,10 A11,8.5 0 0,1 22,10 Z" fill="#E74C3C"/><rect x="0" y="9.2" width="22" height="2" rx="0.5" fill="#C0392B"/><path d="M20,9 Q27,8 29,11 Q23,13.5 20,10.5 Z" fill="#C0392B"/></g>';
  } else if (hat === 'bow') {
    hatSvg = '<g transform="translate(19,1)"><path d="M0,5.5 Q5.5,0 11,5.5 Q5.5,3 0,5.5 Z" fill="#FF6B9D"/><path d="M11,5.5 Q16.5,0 22,5.5 Q16.5,3 11,5.5 Z" fill="#FF6B9D"/><circle cx="11" cy="4.5" r="2.5" fill="#E84393"/></g>';
  } else if (hat === 'glasses') {
    hatSvg = '<g transform="translate(17,9)"><ellipse cx="8.5" cy="3.5" rx="5.5" ry="4" fill="rgba(10,10,10,0.72)" stroke="#FFD700" stroke-width="1.1"/><line x1="3" y1="3.5" x2="-1" y2="4.2" stroke="#FFD700" stroke-width="1.1"/><line x1="14" y1="3.5" x2="19" y2="5" stroke="#FFD700" stroke-width="1.1"/></g>';
  } else if (hat === 'pirate') {
    hatSvg = '<g transform="translate(9,-3)"><path d="M1,12 Q13,0 25,12 L21,10 Q13,6 5,10 Z" fill="#2D3436"/><circle cx="13" cy="7" r="2" fill="#FFF"/><path d="M10.5,6 L15.5,8 M10.5,8 L15.5,6" stroke="#2D3436" stroke-width="0.8"/><path d="M4,11 Q0,5 4,1" stroke="#E74C3C" stroke-width="2.5" fill="none" stroke-linecap="round"/></g>';
  } else if (hat === 'headphones') {
    hatSvg = '<g transform="translate(11,4)"><path d="M0,10 A11,11 0 0,1 22,10" fill="none" stroke="#E74C3C" stroke-width="2.5" stroke-linecap="round"/><rect x="17" y="8" width="6.5" height="10" rx="2.5" fill="#2D3436" stroke="#E74C3C" stroke-width="1"/><rect x="-1.5" y="8" width="5" height="8" rx="2.5" fill="#2D3436" stroke="#E74C3C" stroke-width="1"/></g>';
  } else if (hat === 'viking') {
    hatSvg = '<g transform="translate(10,-1)"><path d="M0,11 Q11,3 22,11 Z" fill="#7F8C8D"/><rect x="0" y="10" width="22" height="2.8" rx="1.2" fill="#95A5A6"/><path d="M20,10 Q26,4 28,0" fill="none" stroke="#DDD" stroke-width="2.8" stroke-linecap="round"/><path d="M2,10 Q-3,4 -4,0" fill="none" stroke="#DDD" stroke-width="2.8" stroke-linecap="round"/></g>';
  } else if (hat === 'ninja') {
    hatSvg = '<g transform="translate(12,7)"><rect x="0" y="0" width="20" height="5" rx="2.2" fill="#2D3436"/><rect x="4" y="0" width="11" height="5" fill="#E74C3C"/><path d="M18,2.5 Q23,6 22,12" fill="none" stroke="#E74C3C" stroke-width="2.2" stroke-linecap="round"/></g>';
  } else if (hat === 'detective') {
    hatSvg = '<g transform="translate(9,-3)"><path d="M1,12 Q13,2 25,12 Z" fill="#6E5773"/><ellipse cx="13" cy="12" rx="13.5" ry="3.2" fill="#5C3D46"/></g>';
  } else if (hat === 'chef') {
    hatSvg = '<g transform="translate(11,-10)"><path d="M2,13 C0,7 4,1.5 9,3.5 C10,-1 16,0 18,3.5 C22,2 24,8 21,13 Z" fill="#FFF" stroke="#DDD" stroke-width="0.8"/><rect x="3" y="12" width="17" height="3" rx="1.2" fill="#FFF" stroke="#CCC" stroke-width="0.6"/></g>';
  }

  // Pure clean gradients without muddy shadows
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 52 46" width="${size}" height="${size}">
    <defs>
      <!-- Base Body: Solid color with bright top-left specular highlight -->
      <radialGradient id="bG${gid}" cx="35%" cy="25%" r="65%">
        <stop offset="0%"   stop-color="#ffffff" stop-opacity="0.85"/>
        <stop offset="40%"  stop-color="${body}"/>
        <stop offset="100%" stop-color="${body}"/>
      </radialGradient>
      
      <!-- Head: Solid color with bright top-left specular highlight -->
      <radialGradient id="hG${gid}" cx="30%" cy="20%" r="60%">
        <stop offset="0%"   stop-color="#ffffff" stop-opacity="0.9"/>
        <stop offset="35%"  stop-color="${body}"/>
        <stop offset="100%" stop-color="${body}"/>
      </radialGradient>

      <!-- Beak: Solid with highlight -->
      <radialGradient id="kG${gid}" cx="28%" cy="20%" r="62%">
        <stop offset="0%"   stop-color="#ffffff" stop-opacity="0.8"/>
        <stop offset="40%"  stop-color="${beak}"/>
        <stop offset="100%" stop-color="${beak}"/>
      </radialGradient>

      <!-- Very soft belly glow -->
      <radialGradient id="bl${gid}" cx="50%" cy="40%" r="55%">
        <stop offset="0%"   stop-color="#ffffff" stop-opacity="0.35"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Ground shadow (very soft, less muddy) -->
    <ellipse cx="20" cy="44" rx="13" ry="1.8" fill="rgba(0,0,0,0.08)"/>

    <!-- Tail -->
    <path d="M 5,29 C 1,23 3,17 7,21 C 8,24 7,27 6,30 Z" fill="url(#bG${gid})"/>

    <!-- Body -->
    <path d="M 6,30 C 4,22 12,17 22,17 C 34,17 38,23 37,31 C 36,38 22,41 10,38 C 6,36 6,33 6,30 Z" fill="url(#bG${gid})"/>

    <!-- Belly highlight -->
    <ellipse cx="22" cy="32" rx="11" ry="5.5" fill="url(#bl${gid})"/>

    <!-- Wing (brighter, NO BLACK SHADOWS) -->
    <ellipse cx="20" cy="27" rx="9" ry="4.2" fill="${body}"/>
    <ellipse cx="20" cy="27" rx="9" ry="4.2" fill="rgba(255,255,255,0.2)"/>
    <ellipse cx="18" cy="25.5" rx="4.5" ry="1.5" fill="#ffffff" opacity="0.4"/>

    <!-- Head -->
    <circle cx="22" cy="14" r="10" fill="url(#hG${gid})"/>

    <!-- Upper beak (SHORTENED: pulled back x coordinates by 5-6 units) -->
    <path d="M 31,14 C 34.5,12 39,13.5 40,15.5 C 40,16.5 37,17.5 31,16.5 Z" fill="url(#kG${gid})"/>
    
    <!-- Lower beak (SHORTENED) -->
    <path d="M 31.5,16.5 C 33.5,16 38,16.5 39,18 C 39,19.5 35,19 31.5,18 Z" fill="url(#kG${gid})"/>
    
    <!-- Beak divider line (SHORTENED) -->
    <path d="M 31.5,16 C 34,16 38,16.5 39.5,17.2" stroke="${body}" stroke-width="0.5" fill="none" stroke-linecap="round"/>

    <!-- Eyelid crease (softer color) -->
    <path d="M 22,9 Q 25.5,8 29,10" stroke="rgba(0,0,0,0.1)" stroke-width="1.2" fill="none" stroke-linecap="round"/>
    
    <!-- Eye (cleaner black) -->
    <circle cx="25.5" cy="12.5" r="3.1" fill="#1e272c"/>
    <circle cx="26.7" cy="11.2" r="1.05" fill="#ffffff"/>
    <circle cx="24.2" cy="14" r="0.48" fill="#ffffff"/>

    <!-- Blush (brighter pink/coral, less muddy) -->
    <ellipse cx="20.5" cy="17" rx="2.8" ry="1.9" fill="#ff7675" opacity="0.8"/>

    <!-- Accessories -->
    ${hatSvg}
  </svg>`;
}

let _duckRaceRunning = false;
let _duckRaceAnimFrame = null;
let _duckRaceDucks = [];
let _duckRaceCurrentClassId = null;
let _duckPendingWinners = [];
let _duckActiveStudents = [];

function renderDuckRaceSection(cls) {
  const container = document.getElementById('duck-race-container');
  if (!container) return;

  if (!isAdmin) { container.innerHTML = ''; return; }
  if (!cls || !cls.students || cls.students.length === 0) { container.innerHTML = ''; return; }

  if (_duckRaceCurrentClassId !== cls.id) {
    _duckRaceCurrentClassId = cls.id;
    _duckPendingWinners = [];
    _duckActiveStudents = [...cls.students];
    if (_duckRaceRunning) { cancelAnimationFrame(_duckRaceAnimFrame); _duckRaceRunning = false; }
  }

  if (_duckRaceRunning) return;

  container.innerHTML = '';

  const section = document.createElement('div');
  section.className = 'wheel-section';

  // 1. Header: 🐤 Race Duck 🐤
  const header = document.createElement('div');
  header.className = 'wheel-header';
  const title = document.createElement('h2');
  title.textContent = '🦆 Race Duck 🦆';
  header.appendChild(title);
  section.appendChild(header);

  const body = document.createElement('div');
  body.className = 'wheel-body';
  body.style.flexDirection = 'column';
  body.style.gap = '20px';

  // Lake Water Track (Fixed Height: 380px)
  const trackWrapper = document.createElement('div');
  trackWrapper.id = 'duck-lake-track';
  trackWrapper.style.cssText = 'width:100%; height:380px; background: linear-gradient(180deg, #2b7a78 0%, #3aaf9f 30%, #17252a 100%); border-radius:16px; overflow:hidden; border:3px solid #2b7a78; position:relative; box-shadow: inset 0 0 30px rgba(0,0,0,0.3);';

  // Grass banks top & bottom
  const topGrass = document.createElement('div');
  topGrass.style.cssText = 'position:absolute; top:0; left:0; right:0; height:18px; background:#40916c; border-bottom:3px solid #2d6a4f; z-index:3;';
  const bottomGrass = document.createElement('div');
  bottomGrass.style.cssText = 'position:absolute; bottom:0; left:0; right:0; height:18px; background:#40916c; border-top:3px solid #2d6a4f; z-index:3;';
  trackWrapper.appendChild(topGrass);
  trackWrapper.appendChild(bottomGrass);

  // Water ripples background lines
  const ripples = document.createElement('div');
  ripples.style.cssText = 'position:absolute; inset:0; opacity:0.15; background: repeating-linear-gradient(0deg, transparent, transparent 20px, #ffffff 20px, #ffffff 22px); pointer-events:none;';
  trackWrapper.appendChild(ripples);

  // Finish line visual (Checkerboard bar on right edge)
  const finishLine = document.createElement('div');
  finishLine.style.cssText = 'position:absolute; right:70px; top:18px; bottom:18px; width:14px; background:repeating-linear-gradient(180deg,#fff 0,#fff 14px,#000 14px,#000 28px); z-index:5; opacity:0.9; box-shadow:0 0 10px rgba(0,0,0,0.3); pointer-events:none;';
  trackWrapper.appendChild(finishLine);

  const finishLabel = document.createElement('div');
  finishLabel.style.cssText = 'position:absolute; right:25px; top:50%; transform:translateY(-50%); color:white; font-size:0.75rem; font-weight:900; writing-mode:vertical-lr; opacity:0.8; letter-spacing:2px; pointer-events:none;';
  finishLabel.textContent = 'FINISH';
  trackWrapper.appendChild(finishLabel);

  // Start Line visual on left
  const startLine = document.createElement('div');
  startLine.style.cssText = 'position:absolute; left:140px; top:18px; bottom:18px; width:3px; background:rgba(255,255,255,0.4); border-right:2px dashed rgba(255,255,255,0.6); z-index:5; pointer-events:none;';
  trackWrapper.appendChild(startLine);

  // Center Overlay Start Button
  const centerOverlay = document.createElement('div');
  centerOverlay.id = 'duck-center-overlay';
  centerOverlay.style.cssText = 'position:absolute; inset:0; z-index:20; display:flex; align-items:center; justify-content:center; pointer-events:none;';

  const startBtn = document.createElement('button');
  startBtn.id = 'duck-inline-start-btn';
  startBtn.innerHTML = '🚀 BẮT ĐẦU ĐUA';
  startBtn.style.cssText = 'pointer-events:auto; background:linear-gradient(135deg,#FFD700,#FF8C00);color:#1a1a1a;border:none;padding:14px 42px;border-radius:50px;font-size:1.15rem;font-weight:900;cursor:pointer;box-shadow:0 8px 25px rgba(0,0,0,0.4);transition:transform 0.15s, box-shadow 0.15s;letter-spacing:0.5px;';
  startBtn.onmouseover = () => { startBtn.style.transform = 'scale(1.06)'; startBtn.style.boxShadow = '0 10px 30px rgba(255,152,0,0.7)'; };
  startBtn.onmouseout = () => { startBtn.style.transform = 'scale(1)'; startBtn.style.boxShadow = '0 8px 25px rgba(0,0,0,0.4)'; };
  startBtn.onclick = () => _startInlineDuckRace(cls);

  centerOverlay.appendChild(startBtn);
  trackWrapper.appendChild(centerOverlay);

  // Duck Lake Arena container
  const lakeArena = document.createElement('div');
  lakeArena.id = 'duck-lake-arena';
  lakeArena.style.cssText = 'position:absolute; inset:18px 0; overflow:hidden;';
  trackWrapper.appendChild(lakeArena);

  // Buttons Row (Shuffle & Reset buttons matching Wheel style)
  const buttonsRow = document.createElement('div');
  buttonsRow.className = 'wheel-buttons';

  const shuffleBtn = document.createElement('button');
  shuffleBtn.className = 'wheel-btn wheel-btn-shuffle';
  shuffleBtn.innerHTML = '<i class="fa-solid fa-random"></i> Shuffle';
  shuffleBtn.onclick = () => {
    if (_duckRaceRunning) return;
    for (let i = _duckActiveStudents.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [_duckActiveStudents[i], _duckActiveStudents[j]] = [_duckActiveStudents[j], _duckActiveStudents[i]];
    }
    _buildLakeDucks(_duckActiveStudents, lakeArena);
  };

  const resetBtn = document.createElement('button');
  resetBtn.className = 'wheel-btn wheel-btn-reset';
  resetBtn.innerHTML = '<i class="fa-solid fa-arrow-rotate-left"></i> Reset';
  resetBtn.onclick = () => {
    if (_duckRaceRunning) { cancelAnimationFrame(_duckRaceAnimFrame); _duckRaceRunning = false; }
    _duckActiveStudents = [...cls.students];
    _duckPendingWinners = [];
    renderDuckRaceSection(cls);
  };

  buttonsRow.appendChild(shuffleBtn);
  buttonsRow.appendChild(resetBtn);

  // Task Sidebar
  const sidebar = document.createElement('div');
  sidebar.className = 'wheel-sidebar';
  sidebar.style.cssText = 'width:100%;';
  const sidebarTitle = document.createElement('h3');
  sidebarTitle.textContent = '🎯 Khu vực nhiệm vụ';
  const pendingList = document.createElement('div');
  pendingList.id = 'duck-pending-list';
  sidebar.appendChild(sidebarTitle);
  sidebar.appendChild(pendingList);

  body.appendChild(trackWrapper);
  body.appendChild(buttonsRow);
  body.appendChild(sidebar);
  section.appendChild(body);
  container.appendChild(section);

  _buildLakeDucks(_duckActiveStudents, lakeArena);
  _renderDuckPending(cls);
}

function _buildLakeDucks(students, arenaEl) {
  arenaEl.innerHTML = '';
  _duckRaceDucks = [];

  if (students.length === 0) {
    const empty = document.createElement('div');
    empty.style.cssText = 'text-align:center; padding:50px; color:#ffffff; font-weight:700; font-size:1.1rem;';
    empty.textContent = 'Tất cả học sinh đã tham gia! Hãy bấm "Reset" để đua lại từ đầu.';
    arenaEl.appendChild(empty);
    return;
  }

  const total = students.length;
  // Calculate vertical height spacing in the lake (total usable height ~320px)
  const availableHeight = 310;
  const stepY = total > 1 ? availableHeight / (total + 1) : availableHeight / 2;

  students.forEach((student, idx) => {
    const skin = DUCK_SKINS[idx % DUCK_SKINS.length];
    
    // Position vertically staggered
    const topY = 10 + (idx + 1) * stepY - 20;

    const duckContainer = document.createElement('div');
    duckContainer.style.cssText = `position:absolute; left:0px; top:${topY}px; width:140px; display:flex; align-items:center; justify-content:flex-end; transition:none; z-index:${Math.floor(topY)};`;

    // Nametag bubble (Speech bubble style)
    const nameBubble = document.createElement('div');
    nameBubble.style.cssText = 'background:#ffffff; color:#1a1a1a; font-weight:800; font-size:0.75rem; padding:3px 8px; border-radius:10px; box-shadow:0 2px 6px rgba(0,0,0,0.3); border:1.5px solid #333; white-space:nowrap; margin-right:4px; flex-shrink:0; pointer-events:none; position:relative;';
    nameBubble.textContent = student.name;

    // Duck Graphic
    const duckGraphic = document.createElement('div');
    duckGraphic.className = 'duck-runner';
    duckGraphic.style.cssText = 'width:42px; height:42px; flex-shrink:0;';
    duckGraphic.innerHTML = getDuckSVG(skin, 42);

    duckContainer.appendChild(nameBubble);
    duckContainer.appendChild(duckGraphic);
    arenaEl.appendChild(duckContainer);

    _duckRaceDucks.push({
      student,
      skin,
      el: duckContainer,
      graphicEl: duckGraphic,
      progress: 0,
      baseY: topY,
      speed: 0,
      waver: 0,
      finished: false
    });
  });
}

function _startInlineDuckRace(cls) {
  if (_duckRaceRunning || _duckRaceDucks.length === 0) return;

  const centerOverlay = document.getElementById('duck-center-overlay');
  if (centerOverlay) centerOverlay.style.display = 'none';

  // Reset positions
  _duckRaceDucks.forEach(d => {
    d.progress = 0; d.maxReachedProgress = 0; d.finished = false; d.speed = 0; d.waver = 0;
    d.el.style.left = '0px';
    d.graphicEl.classList.remove('waddling', 'winner-dance');
  });

  const winnerIdx = Math.floor(Math.random() * _duckRaceDucks.length);
  _runInlineRace(winnerIdx, cls);
}

function _runInlineRace(winnerIdx, cls) {
  _duckRaceRunning = true;

  const TARGET_DURATION_SEC = 8;
  const totalFrames = TARGET_DURATION_SEC * 60; // 480 frames
  let frameCount = 0;
  const FINISH_PERCENT = 100;

  // 🎲 Randomly pick 1 of 8 natural dynamic scenarios per race match:
  // 0: Wire-to-Wire Controlled Lead
  // 1: Mid-Race Surge
  // 2: Chaos & Multi-lead Swap
  // 3: Linear Smooth Pace
  // 4: Final Surge (t^1.18)
  // 5: Duo Photo-Finish Battle (2 con song kè đan xen tiến tới)
  // 6: Tight Pack Sprint (Đàn vịt bơi dính chùm ngang nhau)
  // 7: Precision Late Pass (Núp gió Top 2-3 rồi lướt qua về đích)
  const raceScenario = Math.floor(Math.random() * 8);

  // Pick a rival duck index for Scenario 5 (Duo Battle)
  let rivalIdx = (winnerIdx + 1) % Math.max(1, _duckRaceDucks.length);
  if (_duckRaceDucks.length > 2) {
    rivalIdx = (winnerIdx + 1 + Math.floor(Math.random() * (_duckRaceDucks.length - 1))) % _duckRaceDucks.length;
    if (rivalIdx === winnerIdx) rivalIdx = (winnerIdx + 1) % _duckRaceDucks.length;
  }

  _duckRaceDucks.forEach((d, i) => {
    d.waver = Math.random() * Math.PI * 2;
    d.graphicEl.classList.add('waddling');
    d.burstTime = 0.2 + Math.random() * 0.5;
    d.burstDuration = 0.25;
  });

  let raceWon = false;
  let cachedTrackW = 0;

  const animate = () => {
    if (!_duckRaceRunning) return;

    if (cachedTrackW <= 0) {
      const trackEl = document.getElementById('duck-lake-track');
      const trackWidth = trackEl ? trackEl.offsetWidth : 0;
      if (!trackWidth || trackWidth <= 200) { _duckRaceAnimFrame = requestAnimationFrame(animate); return; }
      cachedTrackW = Math.max(50, trackWidth - 210);
    }

    frameCount++;
    const t = frameCount / totalFrames; // 0.0 to 1.0

    _duckRaceDucks.forEach((d, i) => {
      if (d.finished) return;

      d.waver += 0.12;
      const bobbingY = 3 * Math.cos(d.waver * 1.5);
      const wobble = 0.85 + 0.3 * Math.sin(frameCount * 0.08 + i * 1.7) + 0.1 * (Math.random() - 0.5);

      let targetProgress = 0;

      if (i === winnerIdx) {
        if (raceScenario === 0) {
          const easeT = Math.sin(t * Math.PI * 0.5);
          targetProgress = 100 * Math.pow(easeT, 1.08) + wobble * 1.5;

        } else if (raceScenario === 1) {
          const smoothSurge = t + 0.12 * Math.sin(t * Math.PI * 2);
          targetProgress = 100 * Math.pow(smoothSurge, 1.05) + wobble * 2;

        } else if (raceScenario === 2) {
          const smoothWaver = t + 0.05 * Math.sin(t * Math.PI * 3);
          targetProgress = 100 * Math.pow(smoothWaver, 1.08) + wobble * 2.5;

        } else if (raceScenario === 3) {
          const linearT = t;
          const lateBoost = t > 0.8 ? (t - 0.8) * 0.25 : 0;
          targetProgress = 100 * (linearT + lateBoost) + wobble * 1.8;

        } else if (raceScenario === 4) {
          targetProgress = 100 * Math.pow(t, 1.18) + wobble * 1.5;

        } else if (raceScenario === 5) {
          // 5: Duo Photo-Finish Battle (Winner)
          // Đảm bảo hàm luôn tăng (Monotonic) bằng cách cộng Sine dao động nhỏ vào tiến trình tăng đều t
          const duoWave = Math.sin(t * Math.PI * 3) * 1.8;
          targetProgress = 100 * Math.pow(t, 1.02) + duoWave + wobble * 1.2;

        } else if (raceScenario === 6) {
          // 6: Tight Pack Sprint (Winner) - Cả đàn đi sát nhau, winner chỉ tiến trước 2% ở đoạn cuối
          targetProgress = 100 * Math.pow(t, 1.05) + wobble * 1.5;

        } else {
          // 7: Precision Late Pass (Winner) - Núp gió Top 2-3 đến 75% rồi lướt qua
          const latePassPace = Math.pow(t, 1.12);
          targetProgress = 100 * latePassPace + wobble * 1.5;
        }

      } else {
        // Vịt không thắng
        const rankOffset = (i * 13 + winnerIdx * 7) % 22;
        const maxFinal = 68 + rankOffset * 1.1; // 68-92%

        if (raceScenario === 5 && i === rivalIdx) {
          // 5: Duo Photo-Finish Rival (Đối thủ so kè trực tiếp)
          // Ngược pha nhẹ với winner nhưng ĐẢM BẢO luôn tiến lên trước, chỉ cán đích sau winner 1.5-2.5%
          const rivalWave = -Math.sin(t * Math.PI * 3) * 1.8;
          targetProgress = 98.2 * Math.pow(t, 1.02) + rivalWave + wobble * 1.2;

        } else if (raceScenario === 6) {
          // 6: Tight Pack Sprint (Nhóm vịt bơi dính chùm)
          // Nhóm sau bám sát winner (chỉ kém 2% - 8%)
          const tightPace = Math.pow(t, 1.05);
          const tightFinal = Math.max(90, maxFinal);
          targetProgress = tightFinal * tightPace + wobble * 1.8;

        } else if (raceScenario === 7) {
          // 7: Precision Late Pass (Vịt khác dẫn trước 75% đường)
          if (i === rivalIdx) {
            // Rival dẫn đầu 75% đầu đường đua, sau đó giữ nguyên nhịp 94% để winner lướt qua
            const leadPace = Math.sin(t * Math.PI * 0.5);
            targetProgress = 94 * Math.pow(leadPace, 0.95) + wobble * 1.8;
          } else {
            const smoothLag = Math.sin(t * Math.PI * 0.5);
            targetProgress = maxFinal * Math.pow(smoothLag, 1.05) + wobble * 2.5;
          }

        } else if (raceScenario === 3 || raceScenario === 4) {
          const linearLag = Math.sin(t * Math.PI * 0.5);
          targetProgress = (maxFinal * 0.98) * linearLag + wobble * 1.8;

        } else {
          // Kịch bản 0, 1, 2
          const smoothLag = Math.sin(t * Math.PI * 0.5);
          targetProgress = maxFinal * Math.pow(smoothLag, 1.05) + wobble * 2.5;
        }

        if (t > 0.85) {
          targetProgress = Math.min(targetProgress, 92.8);
        }
      }

      // 🛡️ BẢO VỆ TUYỆT ĐỐI: Đảm bảo vịt CHỈ CÓ ĐI TỚI (Monotonic Forward Motion), không bao giờ lùi pixel nào!
      if (typeof d.maxReachedProgress === 'undefined') d.maxReachedProgress = 0;
      d.progress = Math.max(d.maxReachedProgress, Math.min(FINISH_PERCENT, targetProgress));
      d.maxReachedProgress = d.progress;

      const px = (d.progress / 100) * cachedTrackW;
      const py = d.baseY + bobbingY;

      d.el.style.left = px + 'px';
      d.el.style.top = py + 'px';

      if (!raceWon && i === winnerIdx && (d.progress >= FINISH_PERCENT || frameCount >= totalFrames)) {
        raceWon = true;
        d.finished = true;
        d.progress = FINISH_PERCENT;
        d.el.style.left = (cachedTrackW) + 'px';
        d.graphicEl.classList.remove('waddling');
        d.graphicEl.classList.add('winner-dance');
        _onInlineDuckWin(d, cls);
      }
    });

    if (!raceWon) {
      _duckRaceAnimFrame = requestAnimationFrame(animate);
    } else {
      setTimeout(() => {
        _duckRaceDucks.forEach(d => {
          if (!d.finished) d.graphicEl.classList.remove('waddling');
        });
        _duckRaceRunning = false;
      }, 500);
    }
  };

  _duckRaceAnimFrame = requestAnimationFrame(animate);
}

function _onInlineDuckWin(duck, cls) {
  _duckRaceRunning = false;

  _duckActiveStudents = _duckActiveStudents.filter(s => s.id !== duck.student.id);
  _duckPendingWinners.push(duck.student);

  // Show "Finish / Claim Winner" button in center overlay first so user can inspect the final positions
  const centerOverlay = document.getElementById('duck-center-overlay');
  const startBtn = document.getElementById('duck-inline-start-btn');

  if (centerOverlay && startBtn) {
    centerOverlay.style.display = 'flex';
    startBtn.style.display = 'block';
    startBtn.innerHTML = '🏁 FINISH';
    startBtn.style.background = 'linear-gradient(135deg, #FF416C, #FF4B2B)';
    startBtn.style.boxShadow = '0 8px 25px rgba(255, 75, 43, 0.6)';

    startBtn.onclick = () => {
      // Restore start button style for next race
      startBtn.innerHTML = '🚀 BẮT ĐẦU ĐUA';
      startBtn.style.background = 'linear-gradient(135deg, #FFD700, #FF8C00)';
      startBtn.style.boxShadow = '0 8px 25px rgba(0,0,0,0.4)';
      startBtn.onclick = () => _startInlineDuckRace(cls);

      // Trigger the celebration popup!
      _showDuckWinnerModal(duck, cls);
    };
  } else {
    _showDuckWinnerModal(duck, cls);
  }
}

function _showDuckWinnerModal(duck, cls) {
  const modal = document.getElementById('wheel-winner-modal');
  const nameEl = document.getElementById('wheel-winner-name');

  if (modal && nameEl) {
    nameEl.textContent = duck.student.name;
    modal.classList.add('show');
    startConfetti();

    const closeBtn = document.getElementById('winner-close-btn');
    if (closeBtn) {
      closeBtn.onclick = () => {
        modal.classList.remove('show');
        stopConfetti();

        const lakeArena = document.getElementById('duck-lake-arena');
        if (lakeArena) _buildLakeDucks(_duckActiveStudents, lakeArena);
        _renderDuckPending(cls);
      };
    }
  } else {
    _renderDuckPending(cls);
    const lakeArena = document.getElementById('duck-lake-arena');
    if (lakeArena) _buildLakeDucks(_duckActiveStudents, lakeArena);
  }
}

function _renderDuckPending(cls) {
  const container = document.getElementById('duck-pending-list');
  if (!container) return;
  container.innerHTML = '';

  if (_duckPendingWinners.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-msg';
    empty.style.cssText = 'text-align:center;color:#94A3B8;font-size:0.95rem;margin-top:10px;';
    empty.textContent = 'Chưa có ai.';
    container.appendChild(empty);
    return;
  }

  _duckPendingWinners.forEach((winner, index) => {
    const card = document.createElement('div');
    card.className = 'pending-winner-card';

    const nameEl = document.createElement('div');
    nameEl.className = 'pending-name';
    nameEl.textContent = winner.name;
    card.appendChild(nameEl);

    const actions = document.createElement('div');
    actions.className = 'pending-actions';

    const btnCancel = document.createElement('button');
    btnCancel.className = 'pending-btn zero';
    btnCancel.textContent = 'Không làm gì';
    btnCancel.onclick = () => {
      _duckPendingWinners.splice(index, 1);
      _renderDuckPending(cls);
    };
    actions.appendChild(btnCancel);

    for (let i = 1; i <= 5; i++) {
      const btn = document.createElement('button');
      btn.className = 'pending-btn';
      btn.textContent = '+' + i;
      btn.onclick = async () => {
        try {
          await doUpdatePoints(cls.id, winner.id, i);
          _duckPendingWinners.splice(index, 1);
          _renderDuckPending(cls);
        } catch (err) {
          showError('Không thể cộng điểm: ' + err.message);
        }
      };
      actions.appendChild(btn);
    }

    card.appendChild(actions);
    container.appendChild(card);
  });
}



// ─── Init ─────────────────────────────────────────────────────────────────

// Tải settings từ server (title, theme, bg, frames) cho tất cả người dùng
async function loadSettings() {
  try {
    const res = await api('GET', '/api/settings');
    if (res.title)                   document.getElementById('app-main-title').textContent = res.title;
    if (res.theme)                   themeState.name      = res.theme;
    if (res.useFrames !== undefined) themeState.useFrames = res.useFrames;
    if (res.customBg  !== undefined) themeState.customBg  = res.customBg;
    if (res.lockRedeemHk1 !== undefined) globalSettings.lockRedeemHk1 = Boolean(res.lockRedeemHk1);
    if (res.lockRedeemHk2 !== undefined) globalSettings.lockRedeemHk2 = Boolean(res.lockRedeemHk2);
    applyTheme();
  } catch (_) {}
}

// ─── Lắng nghe sự kiện Real-time (SSE) & Đồng bộ đa thiết bị ──────────────
let isRealtimeSetup = false;
let sseSource = null;
let sseReconnectTimer = null;
let lastSyncTimestamp = Date.now();

// Hàm làm mới dữ liệu thông minh khi có thay đổi từ thiết bị khác
async function refreshAppDataSafely() {
  try {
    await loadAllData();
    // Nếu đang có thay đổi điểm cục bộ chưa gửi xong (debounce), không đè lại DOM tránh giật điểm
    if (Object.keys(pendingPointsChange).length > 0) return;
    renderClassTabs();
    renderCurrentClass();
  } catch (_) {}
}

function connectSSE() {
  if (sseSource) {
    try { sseSource.close(); } catch (_) {}
    sseSource = null;
  }

  sseSource = new EventSource(`/api/events?clientId=${encodeURIComponent(currentSessionClientId)}`);

  sseSource.onopen = () => {
    lastSyncTimestamp = Date.now();
  };

  sseSource.onmessage = async (e) => {
    try {
      const data = JSON.parse(e.data);
      if (data.type === 'DATA_CHANGED') {
        lastSyncTimestamp = Date.now();
        await refreshAppDataSafely();
      } else if (data.type === 'SETTINGS_CHANGED') {
        await loadSettings();
      } else if (data.type === 'ONLINE_COUNT') {
        // Cập nhật badge số người online (badge chỉ hiển thị khi admin bật chỉnh sửa)
        const countEl = document.getElementById('online-count-text');
        if (countEl) countEl.textContent = data.count;
      }
    } catch (_) {}
  };

  sseSource.onerror = () => {
    try { sseSource.close(); } catch (_) {}
    sseSource = null;
    // Tự động thử kết nối lại sau 4 giây nếu bị đứt mạng/proxy Render ngắt
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = setTimeout(connectSSE, 4000);
  };
}

function setupRealtime() {
  if (isRealtimeSetup) return;
  isRealtimeSetup = true;

  connectSSE();

  // 1. Tự động đồng bộ ngay khi người dùng chuyển sang cửa sổ/tab laptop
  // Rất hữu ích khi vừa chụp ảnh trên điện thoại xong quay lại nhìn laptop
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      // Nếu đã quá 5 giây chưa đồng bộ hoặc kết nối SSE bị ngắt, tải lại dữ liệu ngay
      if (Date.now() - lastSyncTimestamp > 5000 || !sseSource) {
        if (!sseSource) connectSSE();
        refreshAppDataSafely();
      }
    }
  });

  window.addEventListener('focus', () => {
    if (Date.now() - lastSyncTimestamp > 5000) {
      refreshAppDataSafely();
    }
  });

  // 2. Fallback Polling dự phòng nhẹ (mỗi 12 giây):
  // Đảm bảo ngay cả khi SSE bị mạng chặn tường lửa, máy tính vẫn tự bắt được ảnh mới từ điện thoại
  setInterval(async () => {
    // Chỉ kiểm tra khi tab đang mở và KHÔNG có thao tác cộng điểm nào đang chờ (tránh giật điểm)
    if (document.visibilityState === 'visible' && Object.keys(pendingPointsChange).length === 0) {
      try {
        const latest = await api('GET', '/api/classes');
        const curCls = latest && latest.find(c => c.id === currentClassId);
        const oldCls = appData && appData.find(c => c.id === currentClassId);
        
        // Kiểm tra xem số lượng ảnh sổ tay hoặc danh sách học sinh có khác không
        const eventsChanged = (curCls?.events?.length !== oldCls?.events?.length) ||
          JSON.stringify(curCls?.events?.map(e => e.id)) !== JSON.stringify(oldCls?.events?.map(e => e.id));
        const studentsChanged = curCls?.students?.length !== oldCls?.students?.length;

        if (eventsChanged || studentsChanged) {
          appData = latest;
          renderCurrentClass();
        }
      } catch (_) {}
    }
  }, 12000);
}

async function init() {
  // Kiểm tra token còn trong session không
  const token = getToken();
  if (token) {
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      if (payload.exp * 1000 > Date.now() && payload.role === 'admin') {
        isAdmin = true;
      } else {
        clearToken();
      }
    } catch (_) {
      clearToken();
    }
  }

  applyTheme();
  setupListeners();
  updateAdminUI();

  try {
    // Tải Settings và Classes song song → tiết kiệm 1 round-trip MongoDB
    await Promise.all([loadSettings(), loadAllData()]);
  } catch (err) {
    if (err.message !== 'Unauthorized') {
      // Server đang khởi động (Cold Start Render) -> Không hiển thị alert gây khó chịu
      const gridEl = document.getElementById('student-grid');
      if (gridEl) {
        gridEl.innerHTML = `
          <div style="text-align: center; width: 100%; grid-column: 1 / -1; padding: 40px; color: #F57C00;">
            <i class="fa-solid fa-spinner fa-spin fa-3x" style="margin-bottom: 16px;"></i>
            <h3 style="margin-bottom: 8px;">Đang kết nối đến máy chủ...</h3>
            <p style="color: #6B7280; font-size: 0.95rem;">Máy chủ miễn phí cần khoảng 30-50 giây để khởi động lại nếu không có ai truy cập trong 15 phút. Vui lòng đợi...</p>
          </div>
        `;
      }
      // Tự động thử lại sau 3 giây
      setTimeout(init, 3000);
      return;
    }
  }

  renderClassTabs();
  renderCurrentClass();
  setupRealtime();
  setupAnnouncementModal();
  startClock();
}

function startClock() {
  const clockText = document.getElementById('clock-text');
  if (!clockText) return;
  
  function update() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const dd = String(now.getDate()).padStart(2, '0');
    const mo = String(now.getMonth() + 1).padStart(2, '0');
    const yyyy = now.getFullYear();
    clockText.textContent = `${hh}:${mm} - ${dd}/${mo}/${yyyy}`;
  }
  
  update();
  setInterval(update, 1000); // Cập nhật mỗi giây để sang phút mới là hiển thị ngay
}

init();


// ═══════════════════════════════════════════════════════════════════════════
//  WHEEL OF NAMES (VÒNG QUAY MAY MẮN)
// ═══════════════════════════════════════════════════════════════════════════

let wheelActiveStudents = [];
let pendingWinners = [];
let wheelCurrentClassId = null;
let wheelRotationAngle = 0;
let wheelIsSpinning = false;

const wheelColors = [
  '#FF8A8A', '#FFB38A', '#FFF38A', '#B3FF8A',
  '#8AFFB3', '#8AFFF3', '#8AB3FF', '#B38AFF',
  '#FF8AFF', '#FF8AB3'
];

function renderWheel(cls) {
  const container = document.getElementById('wheel-container');
  if (!container) return;

  // Chỉ admin mới được dùng vòng quay
  if (!isAdmin) {
    container.innerHTML = '';
    return;
  }

  // Nếu lớp không có học sinh, ẩn vòng quay đi
  if (!cls || !cls.students || cls.students.length === 0) {
    container.innerHTML = '';
    return;
  }

  // Reset danh sách học sinh của vòng quay khi chuyển lớp
  if (wheelCurrentClassId !== cls.id) {
    wheelCurrentClassId = cls.id;
    wheelActiveStudents = [...cls.students];
    pendingWinners = [];
    wheelRotationAngle = 0;
    wheelIsSpinning = false;
  }

  // Nếu đang quay, không vẽ lại giao diện HTML để tránh giật lag hoặc gián đoạn
  if (wheelIsSpinning) return;

  container.innerHTML = '';

  const section = createEl('div', { className: 'wheel-section' });
  const header = createEl('div', { className: 'wheel-header' });
  const title = createEl('h2', { text: '🎡 Wheel of Names 🎡' }); // Bỏ tiếng Việt và dấu ngoặc đơn
  header.appendChild(title);
  section.appendChild(header);

  const body = createEl('div', { className: 'wheel-body' });

  // Vòng quay canvas (làm to ra 450px)
  const canvasContainer = createEl('div', { className: 'wheel-canvas-container' });
  const canvas = createEl('canvas', { id: 'wheel-canvas' });
  canvas.width = 900;
  canvas.height = 900;
  canvas.style.width = '450px';
  canvas.style.height = '450px';
  
  canvasContainer.appendChild(canvas);
  canvasContainer.appendChild(createEl('div', { className: 'wheel-pointer' }));
  body.appendChild(canvasContainer);

  // Bộ điều khiển nằm bên dưới vòng quay
  const buttonsRow = createEl('div', { className: 'wheel-buttons' });
  
  const shuffleBtn = createEl('button', { id: 'wheel-btn-shuffle', className: 'wheel-btn wheel-btn-shuffle' });
  shuffleBtn.innerHTML = '<i class="fa-solid fa-random"></i> Shuffle';
  shuffleBtn.addEventListener('click', () => {
    if (wheelIsSpinning) return;
    shuffleWheel();
  });
  
  const resetBtn = createEl('button', { id: 'wheel-btn-reset', className: 'wheel-btn wheel-btn-reset' });
  resetBtn.innerHTML = '<i class="fa-solid fa-arrow-rotate-left"></i> Reset';
  resetBtn.addEventListener('click', () => {
    if (wheelIsSpinning) return;
    resetWheel(cls);
  });
  
  buttonsRow.appendChild(shuffleBtn);
  buttonsRow.appendChild(resetBtn);

  // Vùng chính
  const mainCol = createEl('div', { className: 'wheel-main-col' });
  mainCol.appendChild(canvasContainer);
  mainCol.appendChild(buttonsRow);
  body.appendChild(mainCol);

  // Vùng sidebar (pending)
  const sidebar = createEl('div', { className: 'wheel-sidebar' });
  const sidebarTitle = createEl('h3', { text: '🎯 Khu vực nhiệm vụ' });
  const pendingList = createEl('div', { id: 'pending-winners-list' });
  sidebar.appendChild(sidebarTitle);
  sidebar.appendChild(pendingList);
  body.appendChild(sidebar);

  section.appendChild(body);
  container.appendChild(section);

  // Gán sự kiện click quay
  canvas.addEventListener('click', () => {
    if (wheelIsSpinning || wheelActiveStudents.length === 0) return;
    spinWheel(cls);
  });

  // Truyền trực tiếp element canvas vừa tạo vào để vẽ ngay lập tức, khắc phục lỗi canvas trắng
  drawWheel(canvas);
  
  // Vẽ danh sách chờ
  renderPendingWinners(cls);
}

function renderPendingWinners(cls) {
  const container = document.getElementById('pending-winners-list');
  if (!container) return;
  container.innerHTML = '';

  if (pendingWinners.length === 0) {
    const emptyMsg = createEl('div', { text: 'Chưa có ai.', className: 'empty-msg' });
    emptyMsg.style.textAlign = 'center';
    emptyMsg.style.color = '#94A3B8';
    emptyMsg.style.fontSize = '0.95rem';
    emptyMsg.style.marginTop = '10px';
    container.appendChild(emptyMsg);
    return;
  }

  pendingWinners.forEach((winner, index) => {
    const card = createEl('div', { className: 'pending-winner-card' });
    const nameEl = createEl('div', { className: 'pending-name', text: winner.name });
    card.appendChild(nameEl);

    const actions = createEl('div', { className: 'pending-actions' });
    
    // Nút Hủy (0)
    const btnCancel = createEl('button', { className: 'pending-btn zero', text: 'Không làm gì' });
    btnCancel.onclick = () => {
      pendingWinners.splice(index, 1);
      renderPendingWinners(cls);
    };
    actions.appendChild(btnCancel);

    // Các nút cộng 1 đến 5
    for (let i = 1; i <= 5; i++) {
      const btn = createEl('button', { className: 'pending-btn', text: '+' + i });
      btn.onclick = async () => {
        try {
          await doUpdatePoints(cls.id, winner.id, i);
          pendingWinners.splice(index, 1);
          renderPendingWinners(cls);
        } catch (err) {
          showError('Không thể cộng điểm: ' + err.message);
        }
      };
      actions.appendChild(btn);
    }

    card.appendChild(actions);
    container.appendChild(card);
  });
}

function drawWheel(canvasEl) {
  const canvas = canvasEl || document.getElementById('wheel-canvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const size = canvas.width;
  const center = size / 2;
  const radius = center - 30; // Chừa lề vẽ cho đẹp

  ctx.clearRect(0, 0, size, size);

  if (wheelActiveStudents.length === 0) {
    // Vẽ vòng quay trống
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, 2 * Math.PI);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = '#E2E8F0';
    ctx.stroke();

    ctx.fillStyle = '#94A3B8';
    ctx.font = 'bold 36px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('Vòng quay trống. Ấn Reset!', center, center);
    return;
  }

  const sliceAngle = (2 * Math.PI) / wheelActiveStudents.length;

  for (let i = 0; i < wheelActiveStudents.length; i++) {
    const startAngle = i * sliceAngle + wheelRotationAngle;
    const endAngle = startAngle + sliceAngle;

    // Vẽ lát cắt màu
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.arc(center, center, radius, startAngle, endAngle);
    ctx.fillStyle = wheelColors[i % wheelColors.length];
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#FFFFFF';
    ctx.stroke();

    // Vẽ tên học sinh
    ctx.save();
    ctx.translate(center, center);
    ctx.rotate(startAngle + sliceAngle / 2);
    
    ctx.fillStyle = '#1E293B';
    ctx.font = 'bold 30px Inter, sans-serif'; // Tăng font size do canvas to lên 900px
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    
    // Cắt tên nếu quá dài để không bị đè lên tâm
    let displayName = wheelActiveStudents[i].name;
    if (displayName.length > 15) displayName = displayName.substring(0, 13) + '...';
    
    ctx.fillText(displayName, radius - 45, 0);
    ctx.restore();
  }

  // Vẽ vòng tròn trung tâm (nút SPIN)
  ctx.beginPath();
  ctx.arc(center, center, 85, 0, 2 * Math.PI);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = '#FF9800';
  ctx.stroke();

  // Chữ SPIN ở tâm
  ctx.fillStyle = '#F57C00';
  ctx.font = '900 36px Inter, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SPIN', center, center);
}
function shuffleWheel() {
  // Fisher-Yates shuffle xáo trộn ngẫu nhiên
  for (let i = wheelActiveStudents.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [wheelActiveStudents[i], wheelActiveStudents[j]] = [wheelActiveStudents[j], wheelActiveStudents[i]];
  }
  drawWheel();
}

function resetWheel(cls) {
  wheelActiveStudents = [...cls.students];
  drawWheel();
}

function spinWheel(cls) {
  if (wheelIsSpinning || wheelActiveStudents.length === 0) return;
  wheelIsSpinning = true;

  const n = wheelActiveStudents.length;
  const sliceAngle = (2 * Math.PI) / n;

  // 1. Chọn ngẫu nhiên người thắng trước
  const winnerIndex = Math.floor(Math.random() * n);

  // 2. Tính góc dừng sao cho giữa ô người thắng CĂN ĐÚNG mũi tên bên phải (góc 0 / 2π)
  //    Tâm của slice winnerIndex phải nằm tại góc 0 (mũi tên bên phải).
  //    Tâm slice = winnerIndex * sliceAngle + sliceAngle/2 + wheelRotationAngle ≡ 0 (mod 2π)
  //    => wheelRotationAngle = -(winnerIndex * sliceAngle + sliceAngle/2) (mod 2π)
  const targetOffset = (-(winnerIndex * sliceAngle + sliceAngle / 2)) % (2 * Math.PI);
  const normalizedTarget = ((targetOffset % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

  // 3. Tổng số góc quay = nhiều vòng đầy (chiều kim đồng hồ = âm, nhưng canvas tăng dương = CKĐ)
  //    Ta dùng góc tăng dần (CKĐ). Quay thêm ít nhất 8 vòng từ vị trí hiện tại.
  const currentAngle = ((wheelRotationAngle % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  let delta = normalizedTarget - currentAngle;
  if (delta <= 0) delta += 2 * Math.PI; // Đảm bảo luôn quay về phía trước (CKĐ)
  const fullSpins = Math.floor(Math.random() * 4 + 6) * 2 * Math.PI; // 6–9 vòng ngẫu nhiên
  const totalSpin = fullSpins + delta;

  const startAngle = wheelRotationAngle;
  const targetAngle = startAngle + totalSpin;
  const duration = 4500;
  const startTime = performance.now();

  function animate(now) {
    const elapsed = now - startTime;
    const progress = Math.min(elapsed / duration, 1);

    // Ease-out quintic — chậm dần thật tự nhiên
    const eased = 1 - Math.pow(1 - progress, 5);
    wheelRotationAngle = startAngle + totalSpin * eased;

    drawWheel();

    if (progress < 1) {
      requestAnimationFrame(animate);
    } else {
      wheelIsSpinning = false;
      const winner = wheelActiveStudents[winnerIndex];
      showWinnerModal(winner, cls);
    }
  }

  requestAnimationFrame(animate);
}

function showWinnerModal(winner, cls) {
  const modal = document.getElementById('wheel-winner-modal');
  const nameEl = document.getElementById('wheel-winner-name');
  if (!modal || !nameEl) return;

  nameEl.textContent = winner.name;
  modal.classList.add('show');

  // Khởi động pháo hoa giấy chúc mừng
  startConfetti();

  const closeBtn = document.getElementById('winner-close-btn');
  if (closeBtn) {
    closeBtn.onclick = () => {
      modal.classList.remove('show');
      stopConfetti();

      // Xóa học sinh khỏi vòng quay trong lượt chơi này
      wheelActiveStudents = wheelActiveStudents.filter(s => s.id !== winner.id);
      
      // Đẩy học sinh vào danh sách chờ
      pendingWinners.push(winner);
      
      // Vẽ lại giao diện vòng quay & danh sách chờ
      drawWheel(); // chỉ cần vẽ lại canvas, không cần render lại toàn bộ section
      renderPendingWinners(cls);
    };
  }
}

function startConfetti() {
  const container = document.getElementById('confetti-container');
  if (!container) return;
  container.innerHTML = '';
  
  const colors = ['#FF4565', '#35B978', '#FF9800', '#2B6CB0', '#805AD5', '#ECC94B', '#06B6D4', '#F97316'];
  const shapes = ['circle', 'rect'];
  
  for (let i = 0; i < 80; i++) {
    const el = document.createElement('div');
    el.className = 'confetti';
    const isCircle = Math.random() > 0.5;
    el.style.left = Math.random() * 100 + '%';
    el.style.backgroundColor = colors[Math.floor(Math.random() * colors.length)];
    el.style.width = Math.random() * 8 + 5 + 'px';
    el.style.height = isCircle ? el.style.width : (Math.random() * 5 + 4 + 'px');
    el.style.borderRadius = isCircle ? '50%' : '2px';
    el.style.animationDelay = (Math.random() * 0.05) + 's'; // Gần như không delay
    el.style.animationDuration = Math.random() * 1.2 + 0.8 + 's'; // Nhanh hơn
    container.appendChild(el);
  }
}

function stopConfetti() {
  const container = document.getElementById('confetti-container');
  if (container) container.innerHTML = '';
}

// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════════════════
//  SEATING CHART (SƠ ĐỒ LỚP HỌC)
// ═══════════════════════════════════════════════════════════════════════════
function resetAllSeats(cls) {
  currentChartData.desks.forEach(d => {
    if (d.seats) {
      d.seats.forEach(s => s.studentId = null);
    }
  });
  renderSeatingChart(cls);
}

function randomAssignSeats(cls) {
  const emptySeats = [];
  currentChartData.desks.forEach(d => {
    if (d.type !== 'teacher' && d.seats) {
      d.seats.forEach(s => {
        if (!s.studentId) emptySeats.push(s);
      });
    }
  });

  const assignedIds = new Set();
  currentChartData.desks.forEach(d => (d.seats || []).forEach(s => { if (s.studentId) assignedIds.add(s.studentId); }));
  const unassignedStudents = cls.students.filter(s => !assignedIds.has(s.id));

  if (unassignedStudents.length > emptySeats.length) {
    const missing = unassignedStudents.length - emptySeats.length;
    showError(`Chưa đủ chỗ trống! Thiếu ${missing} chỗ ngồi để xếp toàn bộ học sinh.`);
    return;
  }

  // Shuffle empty seats or students
  const shuffledStudents = [...unassignedStudents].sort(() => Math.random() - 0.5);
  shuffledStudents.forEach((student, index) => {
    emptySeats[index].studentId = student.id;
  });

  renderSeatingChart(cls);
}


let isEditingSeatingChart = false;
let currentChartData = null;

function getInitials(name) {
  const parts = name.trim().split(' ');
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
}

function getColorForName(name) {
  const colors = ['#f59e0b', '#10b981', '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444', '#14b8a6'];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = name.charCodeAt(i) + ((hash << 5) - hash);
  return colors[Math.abs(hash) % colors.length];
}

function addDesk(seatCount) {
  const newDesk = {
    id: 'desk_' + Date.now(),
    type: 'student',
    x: 60,
    y: 160,
    seats: Array(seatCount).fill(null).map(() => ({ studentId: null }))
  };
  currentChartData.desks.push(newDesk);
  renderSeatingChart(getCurrentClass());
}

function renderSeatingChart(cls) {
  const container = document.getElementById('seating-chart-container');
  if (!container) return;

  if (!cls) {
    container.innerHTML = '';
    return;
  }

  if (!cls.seatingChart) {
    cls.seatingChart = {
      desks: [
        { id: 'desk_teacher', type: 'teacher', label: 'Thầy Việt Anh', x: 280, y: 100, seats: [] }
      ]
    };
  }

  if (!isEditingSeatingChart) {
    currentChartData = JSON.parse(JSON.stringify(cls.seatingChart));
  }

  container.innerHTML = '';

  // Header
  const header = document.createElement('div');
  header.className = 'seating-chart-header';
  const title = document.createElement('h3');
  title.textContent = '🗺️ Sơ đồ lớp học';
  header.appendChild(title);

  const controls = document.createElement('div');
  controls.className = 'seating-chart-controls';

  if (isAdmin) {
    if (!isEditingSeatingChart) {
      const editBtn = document.createElement('button');
      editBtn.className = 'seating-btn';
      editBtn.innerHTML = '<i class="fa-solid fa-pen"></i> Chỉnh sửa sơ đồ';
      editBtn.onclick = () => { isEditingSeatingChart = true; renderSeatingChart(cls); };
      controls.appendChild(editBtn);
    } else {
      const deskTypes = [
        { label: 'Bàn 1 chỗ', seats: 1 },
        { label: 'Bàn 2 chỗ', seats: 2 },
        { label: 'Bàn 4 chỗ', seats: 4 }
      ];
      deskTypes.forEach(t => {
        const btn = document.createElement('button');
        btn.className = 'seating-btn';
        btn.innerHTML = '<i class="fa-solid fa-plus"></i> ' + t.label;
        btn.onclick = () => addDesk(t.seats);
        controls.appendChild(btn);
      });

      // Nút Xóa hết chỗ (Reset)
      const resetBtn = document.createElement('button');
      resetBtn.className = 'seating-btn danger';
      resetBtn.innerHTML = '<i class="fa-solid fa-trash-can"></i> Xóa hết chỗ';
      resetBtn.onclick = () => {
        if (confirm('Bạn có chắc chắn muốn xóa toàn bộ học sinh khỏi sơ đồ?')) {
          resetAllSeats(cls);
        }
      };
      controls.appendChild(resetBtn);

      // Nút Xếp ngẫu nhiên (Random)
      const randomBtn = document.createElement('button');
      randomBtn.className = 'seating-btn warning';
      randomBtn.innerHTML = '<i class="fa-solid fa-shuffle"></i> Xếp ngẫu nhiên';
      randomBtn.onclick = () => randomAssignSeats(cls);
      controls.appendChild(randomBtn);
      
      // Nút Thêm hình ảnh
      const addImgBtn = document.createElement('button');
      addImgBtn.className = 'seating-btn';
      addImgBtn.innerHTML = '<i class="fa-regular fa-image"></i> Thêm ảnh';
      addImgBtn.onclick = async () => {
        const res = await showCustomPrompt('Thêm ảnh trang trí', [
          { key: 'url', label: 'Link ảnh (URL)', type: 'text' }
        ]);
        if (res && res.url) {
          const newImg = {
            id: 'img_' + Date.now(),
            type: 'image',
            url: res.url,
            x: 100,
            y: 100
          };
          currentChartData.desks.push(newImg);
          renderSeatingChart(cls);
        }
      };
      controls.appendChild(addImgBtn);

      const cancelBtn = document.createElement('button');
      cancelBtn.className = 'seating-btn';
      cancelBtn.innerHTML = 'Hủy';
      cancelBtn.onclick = () => { isEditingSeatingChart = false; renderSeatingChart(cls); };
      controls.appendChild(cancelBtn);

      const saveBtn = document.createElement('button');
      saveBtn.className = 'seating-btn primary';
      saveBtn.innerHTML = '<i class="fa-solid fa-save"></i> Lưu sơ đồ';
      saveBtn.onclick = async () => {
        try {
          const res = await api('PATCH', '/api/classes/' + cls.id, { seatingChart: currentChartData });
          cls.seatingChart = res.seatingChart;
          isEditingSeatingChart = false;
          renderSeatingChart(cls);
        } catch (err) { showError('Lỗi lưu sơ đồ: ' + err.message); }
      };
      controls.appendChild(saveBtn);
    }
  }

  header.appendChild(controls);
  container.appendChild(header);

  const layoutWrapper = document.createElement('div');
  layoutWrapper.className = 'seating-layout-wrapper' + (isEditingSeatingChart ? ' editing' : '');

  // Panel học sinh chưa xếp chỗ
  const panel = document.createElement('div');
  panel.className = 'unassigned-students-panel' + (isEditingSeatingChart ? ' active' : '');
  const panelTitle = document.createElement('h4');
  panelTitle.textContent = 'Học sinh chưa xếp chỗ';
  panel.appendChild(panelTitle);

  const assignedIds = new Set();
  currentChartData.desks.forEach(d => (d.seats || []).forEach(s => { if (s.studentId) assignedIds.add(s.studentId); }));
  const unassigned = cls.students.filter(s => !assignedIds.has(s.id));

  if (unassigned.length === 0) {
    const p = document.createElement('p');
    p.textContent = 'Tất cả đã có chỗ ✅';
    p.style.cssText = 'font-size:0.82rem;color:#166534;';
    panel.appendChild(p);
  } else {
    unassigned.forEach(s => {
      const item = document.createElement('div');
      item.className = 'unassigned-student-item';
      item.draggable = true;
      const av = document.createElement('div');
      av.className = 'avatar';
      av.textContent = getInitials(s.name);
      av.style.background = getColorForName(s.name);
      item.appendChild(av);
      item.appendChild(document.createTextNode(s.name));
      item.ondragstart = e => { e.dataTransfer.setData('text/plain', s.id); e.dataTransfer.setData('source', 'panel'); };
      panel.appendChild(item);
    });
  }

  panel.ondragover = e => e.preventDefault();
  panel.ondrop = e => {
    e.preventDefault();
    if (!isEditingSeatingChart) return;
    const sid = e.dataTransfer.getData('text/plain');
    if (sid) {
      currentChartData.desks.forEach(d => (d.seats || []).forEach(seat => { if (seat.studentId === sid) seat.studentId = null; }));
      renderSeatingChart(cls);
    }
  };
  layoutWrapper.appendChild(panel);

  // Canvas
  const canvas = document.createElement('div');
  canvas.className = 'classroom-canvas' + (isEditingSeatingChart ? ' editing-mode' : '');

  // Bảng đen
  const bb = document.createElement('div');
  bb.className = 'blackboard';
  bb.innerHTML = '<span class="bb-text">BẢNG VIẾT</span>';
  canvas.appendChild(bb);

  // Ve ban
  currentChartData.desks.forEach(desk => {
    const seatCount = desk.seats ? desk.seats.length : 0;

    const deskEl = document.createElement('div');
    let deskClass = 'desk';
    if (desk.type === 'teacher') deskClass += ' desk-teacher';
    else if (desk.type === 'image') deskClass = 'decor-image-wrapper';
    else deskClass += ' desk-' + seatCount;
    if (isEditingSeatingChart) deskClass += ' draggable';
    deskEl.className = deskClass;
    deskEl.style.left = desk.x + 'px';
    deskEl.style.top = desk.y + 'px';
    deskEl.dataset.deskId = desk.id;

    if (desk.type === 'teacher') {
      let tLabel = desk.label || 'Thầy Việt Anh';
      if (tLabel === 'Th. Việt Anh' || tLabel === 'Th. Viet Anh') {
        tLabel = 'Thầy Việt Anh';
      }
      deskEl.innerHTML = '<div class="teacher-desk-icon">💻 📚</div><div class="teacher-desk-name">' + tLabel + '</div>';

      // Nút sửa tên bàn giáo viên (chỉ hiện khi đang chỉnh sửa)
      if (isEditingSeatingChart) {
        const editLabelBtn = document.createElement('div');
        editLabelBtn.className = 'teacher-desk-edit-btn';
        editLabelBtn.innerHTML = '✏️';
        editLabelBtn.title = 'Sửa tên';
        editLabelBtn.onclick = async (e) => {
          e.stopPropagation();
          const result = await showCustomPrompt('Sửa tên bàn giáo viên', [
            { key: 'label', label: 'Tên hiển thị', value: desk.label || tLabel }
          ]);
          if (!result || !result.label || !result.label.trim()) return;
          desk.label = result.label.trim();
          renderSeatingChart(cls);
          doSaveSeatingChart(cls.id);
        };
        deskEl.appendChild(editLabelBtn);
      }
    } else if (desk.type === 'image') {
      const img = document.createElement('img');
      img.src = desk.url;
      img.style.width = '120px'; // Kích thước nhỏ nhỏ xinh xinh
      img.style.height = 'auto';
      img.style.borderRadius = '8px';
      img.style.boxShadow = '0 4px 10px rgba(0,0,0,0.15)';
      img.style.display = 'block';
      img.style.pointerEvents = 'none'; // Ngăn việc bị kéo nhầm ảnh thay vì kéo wrapper
      deskEl.appendChild(img);
    } else {
      const is4 = seatCount === 4;
      const sc = document.createElement('div');
      sc.className = 'desk-seats-container' + (is4 ? ' grid-2x2' : '');

      desk.seats.forEach((seat, index) => {
        const seatEl = document.createElement('div');
        seatEl.className = 'seat';

        if (seat.studentId) {
          const student = cls.students.find(s => s.id === seat.studentId);
          if (student) {
            seatEl.classList.add('occupied');
            seatEl.title = student.name;
            const av = document.createElement('div');
            av.className = 'seat-avatar';
            av.textContent = getInitials(student.name);
            av.style.background = getColorForName(student.name);
            seatEl.appendChild(av);
            const nameParts = student.name.trim().split(/\s+/);
            const displayName = nameParts.length > 1 ? nameParts.slice(-2).join(' ') : student.name;
            seatEl.appendChild(document.createTextNode(displayName));
            if (isEditingSeatingChart) {
              seatEl.draggable = true;
              seatEl.ondragstart = e => {
                e.dataTransfer.setData('text/plain', student.id);
                e.dataTransfer.setData('source', 'seat');
                e.dataTransfer.setData('sourceDeskId', desk.id);
                e.dataTransfer.setData('sourceSeatIndex', String(index));
              };

              // Thêm nút xóa học sinh đưa về danh sách
              const removeBtn = document.createElement('button');
              removeBtn.className = 'remove-student-seat-btn';
              removeBtn.innerHTML = '&times;';
              removeBtn.title = 'Xóa khỏi chỗ';
              removeBtn.onclick = (e) => {
                e.stopPropagation();
                seat.studentId = null;
                renderSeatingChart(cls);
              };
              seatEl.appendChild(removeBtn);
            }
          } else {
            seat.studentId = null;
            seatEl.innerHTML = '<div class="empty-seat-circle">+</div><div>Trống</div>';
          }
        } else {
          seatEl.innerHTML = '<div class="empty-seat-circle">+</div><div>Trống</div>';
        }

        if (isEditingSeatingChart) {
          seatEl.ondragover = e => { e.preventDefault(); seatEl.classList.add('drag-over'); };
          seatEl.ondragleave = () => seatEl.classList.remove('drag-over');
          seatEl.ondrop = e => {
            e.preventDefault(); e.stopPropagation();
            seatEl.classList.remove('drag-over');
            const sid = e.dataTransfer.getData('text/plain');
            if (!sid) return;
            const existingSid = seat.studentId;
            currentChartData.desks.forEach(d => (d.seats || []).forEach(s => { if (s.studentId === sid) s.studentId = null; }));
            if (existingSid && e.dataTransfer.getData('source') === 'seat') {
              const srcDesk = currentChartData.desks.find(d => d.id === e.dataTransfer.getData('sourceDeskId'));
              if (srcDesk) srcDesk.seats[parseInt(e.dataTransfer.getData('sourceSeatIndex'), 10)].studentId = existingSid;
            }
            seat.studentId = sid;
            renderSeatingChart(cls);
          };
        }
        sc.appendChild(seatEl);
      });
      deskEl.appendChild(sc);
    }

    if (isEditingSeatingChart) {
      // Keo ban
      let dragging = false, startX, startY, initX, initY;
      deskEl.onmousedown = e => {
        if (e.target.closest('.seat') || e.target.closest('.delete-desk-btn')) return;
        e.preventDefault();
        dragging = true;
        startX = e.clientX; startY = e.clientY;
        initX = desk.x; initY = desk.y;
        const onMove = me => {
          if (!dragging) return;
          desk.x = Math.max(0, initX + me.clientX - startX);
          desk.y = Math.max(0, initY + me.clientY - startY);
          deskEl.style.left = desk.x + 'px';
          deskEl.style.top = desk.y + 'px';
        };
        const onUp = () => {
          if (!dragging) return;
          dragging = false;
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
      };
      
      // Delete button
      if (desk.type !== 'teacher') {
        const delBtn = document.createElement('div');
        delBtn.className = 'delete-desk-btn';
        delBtn.innerHTML = '&times;';
        delBtn.onclick = (e) => {
          e.stopPropagation();
          currentChartData.desks = currentChartData.desks.filter(d => d.id !== desk.id);
          renderSeatingChart(cls);
        };
        deskEl.appendChild(delBtn);
      }
    }

    canvas.appendChild(deskEl);
  });

  layoutWrapper.appendChild(canvas);
  container.appendChild(layoutWrapper);
}

// ═══════════════════════════════════════════════════════════════════════════════
// 🛡️ Anti-Flicker Optimization for Touch TVs / External Displays
// Dynamically disables heavy backdrop-filter blur during scroll & touch events
// to prevent GPU-bound white screen flashing on external monitors.
// ═══════════════════════════════════════════════════════════════════════════════
(function initAntiFlicker() {
  let scrollTimer = null;
  let touchTimer = null;

  // --- Scroll: disable blur while scrolling ---
  window.addEventListener('scroll', function() {
    if (!document.body.classList.contains('is-scrolling')) {
      document.body.classList.add('is-scrolling');
    }
    if (scrollTimer) clearTimeout(scrollTimer);
    scrollTimer = setTimeout(function() {
      document.body.classList.remove('is-scrolling');
    }, 150); // Re-enable blur 150ms after scroll stops
  }, { passive: true });

  // --- Touch: disable blur while touching ---
  window.addEventListener('touchstart', function() {
    document.body.classList.add('is-touching');
    if (touchTimer) clearTimeout(touchTimer);
  }, { passive: true });

  window.addEventListener('touchmove', function() {
    if (!document.body.classList.contains('is-touching')) {
      document.body.classList.add('is-touching');
    }
    if (touchTimer) clearTimeout(touchTimer);
  }, { passive: true });

  window.addEventListener('touchend', function() {
    if (touchTimer) clearTimeout(touchTimer);
    touchTimer = setTimeout(function() {
      document.body.classList.remove('is-touching');
    }, 200); // Re-enable blur 200ms after touch ends
  }, { passive: true });
})();

/* ═══════════════════════════════════════════════════════
   MASCOT RÁI CÁ — Nhìn theo hướng chuột + Click reaction
   (Dùng 9 hướng vẽ sẵn, phần thân luôn nằm cố định chân trang)
   ═══════════════════════════════════════════════════════ */
(function initMascot() {
  const container = document.getElementById('mascot-container');
  const sprite    = document.getElementById('mascot-sprite');
  if (!container || !sprite) return;

  // ── Trạng thái ──────────────────────────────────────────────────────────
  let isReacting     = false;
  let reactTimeout   = null;
  let currentLookRow = 1;
  let currentLookCol = 1;
  let lastLookKey    = '';

  // Góc mượt (lerp): bắt đầu nhìn thẳng (90° = phía trên màn hình)
  let smoothAngle    = 90;
  let targetAngle    = 90;
  let mouseX         = window.innerWidth / 2;
  let mouseY         = 0;

  // ── Các frame click ngẫu nhiên ──────────────────────────────────────────
  const CLICK_FRAMES = [
    [0,0],[0,1],[0,2],
    [1,0],[1,1],[1,2],
    [2,0],[2,1],[2,2]
  ];

  // ── Bản đồ góc toán học → [row, col] sprite ─────────────────────────────
  // 0°=phải, 90°=lên, 180°=trái, 270°=xuống
  function angleToFrame(a) {
    a = ((a % 360) + 360) % 360;
    if (a >= 337.5 || a <  22.5) return [1, 2]; // Phải
    if (a >=  22.5 && a <  67.5) return [0, 2]; // Trên-phải
    if (a >=  67.5 && a < 112.5) return [0, 1]; // Trên
    if (a >= 112.5 && a < 157.5) return [0, 0]; // Trên-trái
    if (a >= 157.5 && a < 202.5) return [1, 0]; // Trái
    if (a >= 202.5 && a < 247.5) return [2, 0]; // Dưới-trái
    if (a >= 247.5 && a < 292.5) return [2, 1]; // Dưới
    if (a >= 292.5 && a < 337.5) return [2, 2]; // Dưới-phải
    return [1, 1]; // Thẳng
  }

  // ── Lerp góc mượt mà ───────────────────────────────────────────────────
  function lerpAngle(a, b, t) {
    let diff = b - a;
    while (diff >  180) diff -= 360;
    while (diff < -180) diff += 360;
    return a + diff * t;
  }

  // ── Cập nhật sprite frame dựa trên góc mượt ──────────────────────────────
  function applyLookFrame(row, col) {
    const key = `${row}-${col}`;
    if (key !== lastLookKey) {
      lastLookKey     = key;
      currentLookRow  = row;
      currentLookCol  = col;
      sprite.className = `mascot-sprite mascot-look look-${row}-${col}`;
    }
  }

  // ── Cache toạ độ tâm mascot để tránh gọi getBoundingClientRect() mỗi frame ──
  let mascotCenterX = 94;
  let mascotCenterY = window.innerHeight - 48;
  function updateMascotBounds() {
    const rect = container.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      mascotCenterX = rect.left + rect.width / 2;
      mascotCenterY = rect.top + rect.height / 2;
    }
  }
  updateMascotBounds();
  window.addEventListener('resize', updateMascotBounds, { passive: true });

  // ── Vòng lặp animation chính (rAF loop) ─────────────────────────────────
  function tick() {
    if (!isReacting) {
      const dx   = mouseX - mascotCenterX;
      const dy   = mouseY - mascotCenterY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      if (dist > 18) {
        // -dy vì Y màn hình tăng xuống
        targetAngle = (Math.atan2(-dy, dx) * 180 / Math.PI + 360) % 360;
      }

      // Lerp mượt góc (factor 0.12)
      smoothAngle = lerpAngle(smoothAngle, targetAngle, 0.12);

      const [row, col] = angleToFrame(smoothAngle);
      applyLookFrame(row, col);
    }

    requestAnimationFrame(tick);
  }

  // ── Tự động random 1 biểu cảm sau mỗi 1 phút không di chuyển chuột ───────
  const IDLE_TIME_MS = 1 * 60 * 1000; // 1 phút (60.000ms)
  let idleTimer = null;

  function resetIdleTimer() {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = setTimeout(function() {
      if (typeof window.triggerMascotReaction === 'function') {
        window.triggerMascotReaction('random');
      }
      resetIdleTimer();
    }, IDLE_TIME_MS);
  }

  resetIdleTimer();

  // ── Ghi nhận toạ độ chuột & reset Idle Timer ────────────────────────────
  window.addEventListener('mousemove', function(e) {
    mouseX = e.clientX;
    mouseY = e.clientY;
    resetIdleTimer();
  }, { passive: true });

  window.addEventListener('keydown', function() {
    resetIdleTimer();
  }, { passive: true });

  // ── Xử lý Biểu cảm Mascot (Cộng -> Quả cam trên đầu 🍊, Trừ -> Tức giận 😡) ──────
  let reactRafId = null;
  window.resetMascotTetReaction = function() {
    if (sprite.classList.contains('mascot-click-tet')) {
      if (reactTimeout) clearTimeout(reactTimeout);
      isReacting  = false;
      lastLookKey = '';
      container.classList.remove('mascot-reacting');
      applyLookFrame(currentLookRow, currentLookCol);
    }
  };

  window.triggerMascotReaction = function(type) {
    if (reactTimeout) clearTimeout(reactTimeout);
    if (reactRafId) {
      cancelAnimationFrame(reactRafId);
      reactRafId = null;
    }

    const isTetTheme = document.body.classList.contains('theme-tet');
    let clickClass = 'mascot-click-2';
    let row = 0, col = 2; // Default 'plus': Quả cam trên đầu 🍊 (sheet 2, row 0, col 2)

    if (type === 'minus') {
      clickClass = 'mascot-click-2';
      row = 1;
      col = 0; // 'minus': Tức giận 😡 (sheet 2, row 1, col 0)
    } else if (type === 'plus') {
      if (isTetTheme) {
        clickClass = 'mascot-click-tet';
        row = 0;
        col = 0; // 'plus' giao diện Tết: Quả quýt/cam Tết trên đầu 🍊✨
      } else {
        clickClass = 'mascot-click-2';
        row = 0;
        col = 2; // 'plus' thường: Quả cam trên đầu 🍊 (sheet 2, row 0, col 2)
      }
    } else {
      // 'random': Giao diện Tết có thêm 9 biểu cảm Tết (tổng 27); giao diện khác chỉ 18 biểu cảm thường
      const sheets = isTetTheme
        ? ['mascot-click', 'mascot-click-2', 'mascot-click-tet']
        : ['mascot-click', 'mascot-click-2'];
      clickClass = sheets[Math.floor(Math.random() * sheets.length)];
      const frame = CLICK_FRAMES[Math.floor(Math.random() * CLICK_FRAMES.length)];
      row = frame[0];
      col = frame[1];
    }

    sprite.className = `mascot-sprite ${clickClass} click-${row}-${col}`;
    isReacting = true;

    container.classList.remove('mascot-reacting');
    // Dùng requestAnimationFrame thay cho void offsetWidth để tránh ép reflow toàn trang
    reactRafId = requestAnimationFrame(() => {
      reactRafId = null;
      container.classList.add('mascot-reacting');
    });

    reactTimeout = setTimeout(function() {
      isReacting  = false;
      lastLookKey = '';              // Reset để applyLookFrame tái áp dụng frame hướng
      container.classList.remove('mascot-reacting');
    }, 5000);
  };

  container.addEventListener('click', function() {
    window.triggerMascotReaction('random');
  });

  // Khởi động vòng lặp
  requestAnimationFrame(tick);
})();
