const GROQ_API_KEY = "";

const SHARED_STORAGE_KEY = 'brain_med_app_data';
const BOUND_PATIENT_ID_KEY = 'patient_app_locked_id_v1';
const PET_PROFILES_KEY = 'brain_med_patient_pets_v1';
const DEFAULT_PET_NAME = 'もふもふ';

/* ===================================================
   スマホ全機種対応・上下ブレ防止＆自動画面フィット
=================================================== */
let initialViewportHeight = window.innerHeight || 700;

function setupResponsiveViewport() {
  let viewportMeta = document.querySelector('meta[name="viewport"]');
  if (!viewportMeta) {
    viewportMeta = document.createElement('meta');
    viewportMeta.name = 'viewport';
    document.head.appendChild(viewportMeta);
  }
  viewportMeta.content = 'width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover';

  if (!document.getElementById('auto-responsive-fit-style')) {
    const style = document.createElement('style');
    style.id = 'auto-responsive-fit-style';
    style.textContent = `
      *, *::before, *::after {
        box-sizing: border-box;
      }
      html, body {
        width: 100%;
        max-width: 100vw;
        height: 100%;
        margin: 0;
        padding: 0;
        overflow-x: hidden;
        overscroll-behavior-y: none;
        -webkit-text-size-adjust: 100%;
      }
      body {
        display: flex;
        flex-direction: column;
        align-items: center;
      }
      .app-container, #app, main, .screen {
        width: 100% !important;
        max-width: 520px !important;
        margin-left: auto !important;
        margin-right: auto !important;
        overflow-x: hidden;
        padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
      }
      .screen.active {
        display: flex;
        flex-direction: column;
      }
      img, canvas, video, svg, input, select, textarea, button {
        max-width: 100%;
      }
      @media (max-width: 390px) {
        html {
          font-size: 14.5px;
        }
        .nav-grid, .food-grid, .calc-op-grid, .calc-diff-grid {
          gap: 6px !important;
        }
        .gcal-cell, .day-cell {
          font-size: 0.78rem !important;
          padding: 2px !important;
        }
      }
    `;
    document.head.appendChild(style);
  }
}

setupResponsiveViewport();

const fallbackSharedData = {
  currentPatientId: '1001',
  patients: [
    {
      id: '1001',
      name: '眞野 宏太',
      updatedAt: '2026/11/27',
      memo: '血圧安定。食後の飲み忘れに注意。',
      schedule: [
        { label: '朝ごはん', time: '07:00' },
        { label: '昼ごはん', time: '12:00' },
        { label: '晩ごはん', time: '19:00' },
        { label: 'お風呂', time: '17:00' }
      ],
      meds: [
        {
          name: 'ロキソニン',
          dosage: '1錠',
          timing: ['朝（食後）', '昼（食後）', '夕（食後）'],
          prescribedDate: '2026/11/27'
        }
      ],
      intakeLogs: {}
    }
  ]
};

function getNthMonday(year, month1to12, nth) {
  const firstDayOfWeek = new Date(year, month1to12 - 1, 1).getDay();
  const offset = (1 - firstDayOfWeek + 7) % 7;
  return 1 + offset + (nth - 1) * 7;
}

function getVernalEquinoxDay(year) {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

function getAutumnalEquinoxDay(year) {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

function getBaseHolidayName(year, month, day) {
  if (month === 1 && day === 1) return '元日';
  if (month === 1 && day === getNthMonday(year, 1, 2)) return '成人の日';
  if (month === 2 && day === 11) return '建国記念の日';
  if (month === 2 && day === 23) return '天皇誕生日';
  if (month === 3 && day === getVernalEquinoxDay(year)) return '春分の日';
  if (month === 4 && day === 29) return '昭和の日';
  if (month === 5 && day === 3) return '憲法記念日';
  if (month === 5 && day === 4) return 'みどりの日';
  if (month === 5 && day === 5) return 'こどもの日';
  if (month === 7 && day === getNthMonday(year, 7, 3)) return '海の日';
  if (month === 8 && day === 11) return '山の日';
  if (month === 9 && day === getNthMonday(year, 9, 3)) return '敬老の日';
  if (month === 9 && day === getAutumnalEquinoxDay(year)) return '秋分の日';
  if (month === 10 && day === getNthMonday(year, 10, 2)) return 'スポーツの日';
  if (month === 11 && day === 3) return '文化の日';
  if (month === 11 && day === 23) return '勤労感謝の日';
  return null;
}

function getJapaneseHolidayName(year, month, day) {
  const base = getBaseHolidayName(year, month, day);
  if (base) return base;
  const dateObj = new Date(year, month - 1, day);
  const dow = dateObj.getDay();
  if (dow !== 0) {
    let prev = new Date(year, month - 1, day - 1);
    while (true) {
      const pBase = getBaseHolidayName(prev.getFullYear(), prev.getMonth() + 1, prev.getDate());
      if (!pBase) break;
      if (prev.getDay() === 0) return '振替休日';
      prev.setDate(prev.getDate() - 1);
    }
  }
  const yesterday = new Date(year, month - 1, day - 1);
  const tomorrow = new Date(year, month - 1, day + 1);
  if (
    getBaseHolidayName(yesterday.getFullYear(), yesterday.getMonth() + 1, yesterday.getDate()) &&
    getBaseHolidayName(tomorrow.getFullYear(), tomorrow.getMonth() + 1, tomorrow.getDate())
  ) {
    return '国民の休日';
  }
  return null;
}

function getTodayStr() {
  const today = new Date();
  return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
}

function loadSharedMedData() {
  try {
    const raw = localStorage.getItem(SHARED_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.patients) && parsed.patients.length > 0) {
        return parsed;
      }
    }
  } catch (e) {}
  return JSON.parse(JSON.stringify(fallbackSharedData));
}

function saveSharedMedData(shared) {
  try {
    localStorage.setItem(SHARED_STORAGE_KEY, JSON.stringify(shared));
  } catch (e) {}
}

function saveImportedPatient(patientObj) {
  const shared = loadSharedMedData();
  const idx = shared.patients.findIndex(p => String(p.id).trim() === String(patientObj.id).trim());
  if (idx !== -1) {
    const existingLogs = shared.patients[idx].intakeLogs || {};
    const incomingLogs = patientObj.intakeLogs || {};
    patientObj.intakeLogs = { ...existingLogs, ...incomingLogs };
    shared.patients[idx] = patientObj;
  } else {
    if (!patientObj.intakeLogs) patientObj.intakeLogs = {};
    shared.patients.push(patientObj);
  }
  shared.currentPatientId = String(patientObj.id).trim();
  saveSharedMedData(shared);
}

function extractSyncCode(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('MED:')) return trimmed;
  try {
    const urlObj = new URL(trimmed);
    const syncParam = urlObj.searchParams.get('sync');
    if (syncParam && syncParam.startsWith('MED:')) return syncParam;
  } catch (e) {}
  const match = trimmed.match(/MED:[A-Za-z0-9+/=]+/);
  return match ? match[0] : null;
}

function decodePatientSyncCode(rawText) {
  const syncCode = extractSyncCode(rawText);
  if (!syncCode) throw new Error('Invalid sync code');
  const raw = syncCode.slice(4);
  const binStr = atob(raw);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
  return JSON.parse(new TextDecoder().decode(bytes));
}

function encodePatientLogCode(patient, petLogs) {
  const mergedLogs = { ...(patient.intakeLogs || {}), ...(petLogs || {}) };
  const recentKeys = Object.keys(mergedLogs).sort().slice(-30);
  const compactLogs = {};
  recentKeys.forEach(k => { compactLogs[k] = mergedLogs[k]; });
  const payload = { id: patient.id, name: patient.name, intakeLogs: compactLogs };
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binStr = '';
  bytes.forEach(b => { binStr += String.fromCharCode(b); });
  return 'LOG:' + btoa(binStr);
}

function findPatientById(patientId) {
  const shared = loadSharedMedData();
  const targetStr = String(patientId).trim();
  return shared.patients.find(p => String(p.id).trim() === targetStr) || null;
}

function getLockedPatientId() {
  return localStorage.getItem(BOUND_PATIENT_ID_KEY);
}

function lockPatientId(patientId) {
  localStorage.setItem(BOUND_PATIENT_ID_KEY, String(patientId).trim());
}

function createDefaultPetData() {
  return {
    name: DEFAULT_PET_NAME,
    coins: 11,
    love: 0,
    exp: 0,
    level: 1,
    medTakenDate: "",
    intakeLogs: {},
    events: {}
  };
}

function loadAllPetProfiles() {
  try {
    const raw = localStorage.getItem(PET_PROFILES_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (e) { return {}; }
}

function saveAllPetProfiles(profiles) {
  localStorage.setItem(PET_PROFILES_KEY, JSON.stringify(profiles));
}

function getMyPatientBundle() {
  const lockedId = getLockedPatientId();
  const patient = findPatientById(lockedId);
  if (!patient) return null;

  const profiles = loadAllPetProfiles();
  const key = String(patient.id);
  if (!profiles[key]) {
    profiles[key] = createDefaultPetData();
    saveAllPetProfiles(profiles);
  }
  if (!profiles[key].intakeLogs) profiles[key].intakeLogs = {};
  if (!profiles[key].name || !String(profiles[key].name).trim()) {
    profiles[key].name = DEFAULT_PET_NAME;
    saveAllPetProfiles(profiles);
  }
  return { patient, pet: profiles[key] };
}

function updateMyPetData(updaterFn) {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const profiles = loadAllPetProfiles();
  const key = String(bundle.patient.id);
  if (!profiles[key]) profiles[key] = createDefaultPetData();
  if (!profiles[key].intakeLogs) profiles[key].intakeLogs = {};
  if (!profiles[key].name) profiles[key].name = DEFAULT_PET_NAME;
  updaterFn(profiles[key]);
  saveAllPetProfiles(profiles);
}

function getMyPetName() {
  const bundle = getMyPatientBundle();
  return (bundle && bundle.pet && bundle.pet.name) ? bundle.pet.name : DEFAULT_PET_NAME;
}

function promptRenamePet() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const currentName = getMyPetName();
  const input = prompt('ハムスターの新しい名前を入力してください（10文字まで）:', currentName);
  if (input === null) return;
  const trimmed = input.trim().slice(0, 10);
  if (!trimmed) {
    alert('名前を入力してください。');
    return;
  }
  updateMyPetData(p => {
    p.name = trimmed;
  });
  updatePetDisplay();
  updateHomeCalendarAndPet();
}

function adjustPetScreenLayout() {
  const petScreen = document.getElementById('screen-pet');
  const petViewport = document.getElementById('pet-character-body');
  if (!petScreen || !petViewport) return;

  const oldTopBar = document.getElementById('pet-name-top-bar');
  if (oldTopBar) oldTopBar.remove();

  // 「指で撫でると喜ぶよ」を「赤ちゃんハム」の横に配置
  if (!petScreen.dataset.hintMoved) {
    const allNodes = Array.from(petScreen.querySelectorAll('p, div, span, small'));
    const hintEl = allNodes.find(el =>
      el.children.length === 0 &&
      el.textContent &&
      (el.textContent.includes('撫でる') || el.textContent.includes('なでる')) &&
      el.id !== 'pet-action-state'
    );
    const stageEl = allNodes.find(el =>
      el.children.length === 0 &&
      el.textContent &&
      el.textContent.includes('赤ちゃんハム')
    );

    if (hintEl && stageEl && stageEl.parentElement) {
      const stageRow = stageEl.parentElement;
      stageRow.style.display = 'flex';
      stageRow.style.alignItems = 'center';
      stageRow.style.justifyContent = 'space-between';
      stageRow.style.flexWrap = 'wrap';
      stageRow.style.gap = '6px';

      hintEl.style.margin = '0';
      hintEl.style.fontSize = '0.82rem';
      hintEl.style.fontWeight = '700';
      hintEl.style.color = '#d9480f';
      hintEl.style.background = '#fff4e6';
      hintEl.style.padding = '3px 10px';
      hintEl.style.borderRadius = '999px';
      stageRow.appendChild(hintEl);
      petScreen.dataset.hintMoved = 'true';
    }
  }

  // 状態文字の場所にハムスターの名前＋「✏️ 名前をつける」を配置
  let nameSlot = document.getElementById('pet-action-state');
  if (!nameSlot && petViewport.parentElement) {
    nameSlot = document.createElement('div');
    nameSlot.id = 'pet-action-state';
    petViewport.parentElement.insertBefore(nameSlot, petViewport);
  }

  if (nameSlot) {
    nameSlot.style.cssText = [
      'display:flex',
      'align-items:center',
      'justify-content:center',
      'gap:10px',
      'min-height:38px',
      'padding:4px 12px',
      'margin:4px auto 6px auto',
      'background:#fff9db',
      'border:2px solid #fcc419',
      'border-radius:999px',
      'width:fit-content',
      'max-width:96%',
      'box-sizing:border-box'
    ].join(';');

    if (!document.getElementById('pet-custom-name-text')) {
      nameSlot.innerHTML = '';
      const nameLabel = document.createElement('span');
      nameLabel.id = 'pet-custom-name-text';
      nameLabel.style.cssText = 'font-size:1.1rem; font-weight:900; color:#5c3c00; letter-spacing:0.03em;';

      const renameBtn = document.createElement('button');
      renameBtn.type = 'button';
      renameBtn.id = 'pet-rename-action-btn';
      renameBtn.textContent = '✏️ 名前をつける';
      renameBtn.style.cssText = [
        'background:#ff922b',
        'color:#ffffff',
        'border:none',
        'border-radius:999px',
        'padding:4px 12px',
        'font-size:0.85rem',
        'font-weight:800',
        'cursor:pointer',
        'white-space:nowrap',
        'box-shadow:0 1px 3px rgba(217,72,15,0.25)'
      ].join(';');
      renameBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        promptRenamePet();
      });

      nameSlot.appendChild(nameLabel);
      nameSlot.appendChild(renameBtn);
    }

    const nameTextEl = document.getElementById('pet-custom-name-text');
    if (nameTextEl) nameTextEl.textContent = `🐹 ${getMyPetName()}`;
  }

  // 上下にガタつかない固定ピクセル高さを初期画面サイズから算出
  const fixedRoomHeight = Math.max(245, Math.min(350, Math.round(initialViewportHeight * 0.37)));
  petViewport.style.width = '100%';
  petViewport.style.height = `${fixedRoomHeight}px`;
  petViewport.style.minHeight = `${fixedRoomHeight}px`;
  petViewport.style.maxHeight = `${fixedRoomHeight}px`;
  petViewport.style.overflow = 'hidden';
  petViewport.style.touchAction = 'manipulation';
}

const TIME_SLOTS = ['朝', '昼', '夕'];

function timeToMinutes(hhmm) {
  if (!hhmm || !hhmm.includes(':')) return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function minutesToTime(totalMins) {
  const wrapped = ((totalMins % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function getSlotAlarmInfo(patient, slot) {
  const schedule = patient.schedule || [];
  const labelMap = { '朝': '朝ごはん', '昼': '昼ごはん', '夕': '晩ごはん' };
  const mealEntry = schedule.find(s => s.label === labelMap[slot]);
  const baseMealTime = mealEntry ? mealEntry.time : (slot === '朝' ? '07:00' : slot === '昼' ? '12:00' : '19:00');

  const slotMeds = [];
  let hasPreMeal = false, hasPostMeal = false, hasBetweenMeal = false;

  (patient.meds || []).forEach(med => {
    const timings = Array.isArray(med.timing) ? med.timing : [];
    const matched = timings.find(t => String(t).includes(slot));
    if (matched) {
      slotMeds.push({ name: med.name, dosage: med.dosage || '', detail: matched });
      if (matched.includes('食前') || matched.includes('起床')) hasPreMeal = true;
      else if (matched.includes('食後')) hasPostMeal = true;
      else if (matched.includes('食間')) hasBetweenMeal = true;
    }
  });

  const baseMins = timeToMinutes(baseMealTime);
  let alarmMins = baseMins;
  let timingNote = `${labelMap[slot]}（${baseMealTime}）`;

  if (hasPreMeal) { alarmMins = baseMins - 30; timingNote = `${labelMap[slot]}の30分前（食前）`; }
  else if (hasPostMeal) { alarmMins = baseMins + 30; timingNote = `${labelMap[slot]}の30分後（食後）`; }
  else if (hasBetweenMeal) { alarmMins = baseMins + 120; timingNote = `${labelMap[slot]}の2時間後（食間）`; }

  return { slot, hasMeds: slotMeds.length > 0, meds: slotMeds, baseMealTime, alarmTime: minutesToTime(alarmMins), alarmMins, timingNote };
}

function getSlotStatusForDate(bundle, dateStr, slot) {
  if (!bundle) return 'none';
  return bundle.pet.intakeLogs?.[dateStr]?.[slot] || bundle.patient.intakeLogs?.[dateStr]?.[slot] || 'none';
}

function recordSlotIntakeStatus(slot, status, dateStr = getTodayStr()) {
  const bundle = getMyPatientBundle();
  if (!bundle) return;

  updateMyPetData(p => {
    if (!p.intakeLogs) p.intakeLogs = {};
    if (!p.intakeLogs[dateStr]) p.intakeLogs[dateStr] = {};
    p.intakeLogs[dateStr][slot] = status;
    if (status === 'taken') p.medTakenDate = dateStr;
  });

  const shared = loadSharedMedData();
  const idx = shared.patients.findIndex(p => String(p.id) === String(bundle.patient.id));
  if (idx !== -1) {
    if (!shared.patients[idx].intakeLogs) shared.patients[idx].intakeLogs = {};
    if (!shared.patients[idx].intakeLogs[dateStr]) shared.patients[idx].intakeLogs[dateStr] = {};
    shared.patients[idx].intakeLogs[dateStr][slot] = status;
    saveSharedMedData(shared);
  }

  if (status === 'taken') delete snoozeReminders[`${dateStr}_${slot}`];
  renderMedStampCard();
  updatePetDisplay();
  updateHomeCalendarAndPet();
}

let activeAlarmContext = null;
let snoozeReminders = {};
let alarmIntervalId = null;
let alarmSoundIntervalId = null;

function playGentleChimeOnce() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const startTime = ctx.currentTime + i * 0.18;
      gain.gain.setValueAtTime(0.001, startTime);
      gain.gain.exponentialRampToValueAtTime(0.28, startTime + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startTime);
      osc.stop(startTime + 0.48);
    });
  } catch (e) {}
}

function startAlarmSoundLoop() {
  stopAlarmSoundLoop();
  playGentleChimeOnce();
  alarmSoundIntervalId = setInterval(playGentleChimeOnce, 3500);
}

function stopAlarmSoundLoop() {
  if (alarmSoundIntervalId) { clearInterval(alarmSoundIntervalId); alarmSoundIntervalId = null; }
}

function openMedicationAlarmModal(slotInfo) {
  const modal = document.getElementById('alarm-modal');
  if (!modal) return;
  activeAlarmContext = { dateStr: getTodayStr(), slot: slotInfo.slot };
  const badgeEl = document.getElementById('alarm-slot-badge');
  const titleEl = document.getElementById('alarm-title');
  const infoEl = document.getElementById('alarm-medicine-info');
  if (badgeEl) badgeEl.textContent = `${slotInfo.slot}のお薬（${slotInfo.alarmTime}）`;
  if (titleEl) titleEl.textContent = `${slotInfo.slot}のお薬の時間です！`;
  if (infoEl) {
    if (slotInfo.meds && slotInfo.meds.length > 0) {
      infoEl.innerHTML = `<div style="font-size:0.88rem; color:#495057; margin-bottom:4px;">${slotInfo.timingNote}</div>` + slotInfo.meds.map(m => `・${m.name}（${m.dosage}）`).join('<br>');
    } else {
      infoEl.textContent = '処方薬の服薬時間です。お水と一緒に飲みましょう。';
    }
  }
  modal.classList.remove('hidden');
  startAlarmSoundLoop();
}

function checkScheduledAlarms() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const modal = document.getElementById('alarm-modal');
  if (modal && !modal.classList.contains('hidden')) return;

  const now = new Date();
  const todayStr = getTodayStr();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const nowMs = now.getTime();

  for (const slot of TIME_SLOTS) {
    const slotInfo = getSlotAlarmInfo(bundle.patient, slot);
    if (!slotInfo.hasMeds) continue;
    const status = getSlotStatusForDate(bundle, todayStr, slot);
    if (status === 'taken') continue;

    const key = `${todayStr}_${slot}`;
    const snoozeTargetMs = snoozeReminders[key];
    if (snoozeTargetMs) {
      if (nowMs >= snoozeTargetMs) { delete snoozeReminders[key]; openMedicationAlarmModal(slotInfo); return; }
      continue;
    }
    if (status === 'none' && nowMins >= slotInfo.alarmMins && nowMins <= slotInfo.alarmMins + 180) {
      openMedicationAlarmModal(slotInfo);
      return;
    }
  }
}

function startAlarmWatcher() {
  if (alarmIntervalId) clearInterval(alarmIntervalId);
  checkScheduledAlarms();
  alarmIntervalId = setInterval(checkScheduledAlarms, 5000);
}

/* ===================================================
   もふもふチンチラ風・3Dモデル ＆ 木のお部屋
=================================================== */
const hamster3DInstances = {};

function getCurrentSeasonInfo() {
  const month = new Date().getMonth() + 1;
  if (month >= 3 && month <= 5) return { key: 'spring', name: '春', lightColor: 0xfff3f6 };
  if (month >= 6 && month <= 8) return { key: 'summer', name: '夏', lightColor: 0xf1fff6 };
  if (month >= 9 && month <= 11) return { key: 'autumn', name: '秋', lightColor: 0xfff3e0 };
  return { key: 'winter', name: '冬', lightColor: 0xedf6ff };
}

function createChinchillaFurMaps() {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 512; colorCanvas.height = 512;
  const ctx = colorCanvas.getContext('2d');
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512; bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#7c828d');
  grad.addColorStop(0.45, '#9ea5b1');
  grad.addColorStop(0.75, '#d8dde5');
  grad.addColorStop(1, '#ffffff');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 12000; i++) {
    const x = Math.random() * 512, y = Math.random() * 512;
    const len = 4 + Math.random() * 7, sway = (Math.random() - 0.5) * 2.5;
    ctx.strokeStyle = y < 260 ? 'rgba(95, 102, 114, 0.24)' : 'rgba(255, 255, 255, 0.42)';
    ctx.lineWidth = 0.95;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + sway, y + len); ctx.stroke();

    bctx.strokeStyle = Math.random() > 0.5 ? 'rgba(240, 240, 240, 0.28)' : 'rgba(50, 50, 50, 0.22)';
    bctx.lineWidth = 0.9;
    bctx.beginPath(); bctx.moveTo(x, y); bctx.lineTo(x + sway, y + len); bctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

function createWoodTexture(baseHex, grainHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = 256;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 60; i++) {
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    const y = (i / 60) * 256;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + (Math.random() - 0.5) * 10, 170, y + (Math.random() - 0.5) * 10, 256, y);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildCuteChinchilla3D(furMaps) {
  const root = new THREE.Group();

  const silverFurMat = new THREE.MeshStandardMaterial({
    map: furMaps.map,
    bumpMap: furMaps.bumpMap,
    bumpScale: 0.018,
    roughness: 0.88
  });
  const whiteFluffMat = new THREE.MeshStandardMaterial({
    color: 0xfafcff,
    bumpMap: furMaps.bumpMap,
    bumpScale: 0.012,
    roughness: 0.9
  });
  const earBackMat = new THREE.MeshStandardMaterial({
    color: 0x8c929d,
    roughness: 0.85
  });
  const pinkMat = new THREE.MeshStandardMaterial({
    color: 0xffb3c6,
    roughness: 0.55
  });
  const blushMat = new THREE.MeshBasicMaterial({
    color: 0xff8fa3,
    transparent: true,
    opacity: 0.0
  });
  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x090a0f,
    roughness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
  });
  const eyeHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xf8f9fa });

  const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 26), silverFurMat);
  bodyMesh.scale.set(1.06, 0.96, 1.15);
  bodyMesh.position.set(0, 0.54, -0.10);
  root.add(bodyMesh);

  const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.52, 24, 20), whiteFluffMat);
  bellyMesh.scale.set(0.96, 0.85, 1.05);
  bellyMesh.position.set(0, 0.42, 0.04);
  root.add(bellyMesh);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.78, 0.46);
  root.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.52, 32, 26), silverFurMat);
  headMesh.scale.set(1.12, 0.98, 1.02);
  headGroup.add(headMesh);

  const cheekGeo = new THREE.SphereGeometry(0.25, 20, 18);
  const cheekL = new THREE.Mesh(cheekGeo, whiteFluffMat);
  cheekL.scale.set(1.22, 0.96, 1.04);
  cheekL.position.set(-0.26, -0.11, 0.30);

  const cheekR = new THREE.Mesh(cheekGeo, whiteFluffMat);
  cheekR.scale.set(1.22, 0.96, 1.04);
  cheekR.position.set(0.26, -0.11, 0.30);
  headGroup.add(cheekL, cheekR);

  const blushGeo = new THREE.SphereGeometry(0.11, 14, 14);
  const blushL = new THREE.Mesh(blushGeo, blushMat);
  blushL.scale.set(1.3, 0.7, 0.5);
  blushL.position.set(-0.34, -0.05, 0.43);
  const blushR = new THREE.Mesh(blushGeo, blushMat);
  blushR.scale.set(1.3, 0.7, 0.5);
  blushR.position.set(0.34, -0.05, 0.43);
  headGroup.add(blushL, blushR);

  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.19, 18, 16), whiteFluffMat);
  muzzle.scale.set(1.18, 0.88, 1.05);
  muzzle.position.set(0, -0.11, 0.43);
  headGroup.add(muzzle);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 14), pinkMat);
  nose.scale.set(1.25, 0.82, 0.85);
  nose.position.set(0, -0.05, 0.59);
  headGroup.add(nose);

  const eyeGeo = new THREE.SphereGeometry(0.112, 20, 20);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.23, 0.08, 0.43);
  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.23, 0.08, 0.43);
  headGroup.add(eyeL, eyeR);

  const hlBigGeo = new THREE.SphereGeometry(0.036, 10, 10);
  const hlSmallGeo = new THREE.SphereGeometry(0.018, 8, 8);

  const hlL1 = new THREE.Mesh(hlBigGeo, eyeHighlightMat);
  hlL1.position.set(-0.205, 0.115, 0.525);
  const hlL2 = new THREE.Mesh(hlSmallGeo, eyeHighlightMat);
  hlL2.position.set(-0.25, 0.055, 0.522);

  const hlR1 = new THREE.Mesh(hlBigGeo, eyeHighlightMat);
  hlR1.position.set(0.255, 0.115, 0.525);
  const hlR2 = new THREE.Mesh(hlSmallGeo, eyeHighlightMat);
  hlR2.position.set(0.21, 0.055, 0.522);
  headGroup.add(hlL1, hlL2, hlR1, hlR2);

  const earOuterGeo = new THREE.SphereGeometry(0.21, 20, 18);
  earOuterGeo.scale(0.88, 1.18, 0.34);
  const earInnerGeo = new THREE.SphereGeometry(0.15, 16, 14);
  earInnerGeo.scale(0.82, 1.12, 0.36);

  const earL = new THREE.Group();
  const earLOut = new THREE.Mesh(earOuterGeo, earBackMat);
  const earLIn = new THREE.Mesh(earInnerGeo, pinkMat);
  earLIn.position.z = 0.015;
  earL.add(earLOut, earLIn);
  earL.position.set(-0.34, 0.44, 0.02);
  earL.rotation.set(-0.12, -0.22, 0.38);

  const earR = new THREE.Group();
  const earROut = new THREE.Mesh(earOuterGeo, earBackMat);
  const earRIn = new THREE.Mesh(earInnerGeo, pinkMat);
  earRIn.position.z = 0.015;
  earR.add(earROut, earRIn);
  earR.position.set(0.34, 0.44, 0.02);
  earR.rotation.set(-0.12, 0.22, -0.38);
  headGroup.add(earL, earR);

  const whiskerGeo = new THREE.CylinderGeometry(0.005, 0.002, 0.48, 6);
  whiskerGeo.rotateZ(Math.PI / 2);
  [-1, 1].forEach(side => {
    [-0.08, -0.12, -0.16].forEach((wy, idx) => {
      const wMesh = new THREE.Mesh(whiskerGeo, whiskerMat);
      wMesh.position.set(side * 0.34, wy, 0.47 - idx * 0.02);
      wMesh.rotation.y = side * (-0.25 + idx * 0.12);
      wMesh.rotation.z = side * (0.08 - idx * 0.10);
      headGroup.add(wMesh);
    });
  });

  const tailGroup = new THREE.Group();
  tailGroup.position.set(0, 0.42, -0.72);
  const tailMain = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), silverFurMat);
  tailMain.scale.set(0.85, 1.15, 1.45);
  const tailTip = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), whiteFluffMat);
  tailTip.position.set(0, 0.12, -0.24);
  tailGroup.add(tailMain, tailTip);
  root.add(tailGroup);

  const pawGeo = new THREE.SphereGeometry(0.115, 16, 14);
  pawGeo.scale(0.95, 0.72, 1.25);
  const pawFL = new THREE.Mesh(pawGeo, pinkMat); pawFL.position.set(-0.26, 0.11, 0.34);
  const pawFR = new THREE.Mesh(pawGeo, pinkMat); pawFR.position.set(0.26, 0.11, 0.34);
  const pawBL = new THREE.Mesh(pawGeo, pinkMat); pawBL.position.set(-0.30, 0.11, -0.40);
  const pawBR = new THREE.Mesh(pawGeo, pinkMat); pawBR.position.set(0.30, 0.11, -0.40);
  root.add(pawFL, pawFR, pawBL, pawBR);

  const foodProp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 12), new THREE.MeshStandardMaterial({ color: 0xf4a261 }));
  foodProp.scale.set(0.85, 1.15, 0.7);
  foodProp.position.set(0, 0.38, 0.64);
  foodProp.visible = false;
  root.add(foodProp);

  return {
    root, bodyMesh, headGroup, cheekL, cheekR, blushMat,
    eyeL, eyeR, earL, earR, tailGroup,
    pawFL, pawFR, pawBL, pawBR, foodProp
  };
}

function buildWoodenRoomScene(scene, isFullRoom) {
  const floorTex = createWoodTexture('#deb887', 'rgba(139, 90, 43, 0.25)');
  floorTex.repeat.set(3, 3);
  const wallTex = createWoodTexture('#f5deb3', 'rgba(160, 110, 60, 0.16)');
  wallTex.repeat.set(3, 2);

  const floor = new THREE.Mesh(new THREE.BoxGeometry(8.2, 0.2, 6.8), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8 }));
  floor.position.set(0, -0.1, 0);
  scene.add(floor);

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(8.2, 4.4, 0.2), new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 }));
  backWall.position.set(0, 2.1, isFullRoom ? -2.75 : -2.2);
  scene.add(backWall);

  if (!isFullRoom) {
    return { wheelGroup: null, housePos: new THREE.Vector3(), wheelPos: new THREE.Vector3(), bowlPos: new THREE.Vector3(), waterPos: new THREE.Vector3() };
  }

  // 木のお家（左奥に配置し、中央の広場を見やすく確保）
  const housePos = new THREE.Vector3(-2.35, 0, -1.65);
  const houseGroup = new THREE.Group();
  houseGroup.position.copy(housePos);
  const houseBox = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.0, 1.2), new THREE.MeshStandardMaterial({ color: 0xc68b53 }));
  houseBox.position.y = 0.5;
  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.05, 0.6, 4), new THREE.MeshStandardMaterial({ color: 0x9c6231 }));
  roof.position.y = 1.3; roof.rotation.y = Math.PI / 4;
  houseGroup.add(houseBox, roof);
  scene.add(houseGroup);

  // 回し車（右奥〜中段に配置）
  const wheelPos = new THREE.Vector3(1.95, 0, -0.95);
  const wheelContainer = new THREE.Group();
  wheelContainer.position.copy(wheelPos);
  const standMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b });
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 1.2), standMat); standBase.position.set(0.35, 0.06, 0);
  const standPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 0.18), standMat); standPost.position.set(0.55, 0.75, 0);
  wheelContainer.add(standBase, standPost);

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 1.28, 0);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.16, 0.76, 28, 1, true), new THREE.MeshStandardMaterial({ color: 0xd99b52, side: THREE.DoubleSide }));
  rim.rotation.z = Math.PI / 2;
  wheelGroup.add(rim);
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.04), standMat);
    rung.position.set(0, Math.cos(ang) * 1.12, Math.sin(ang) * 1.12);
    wheelGroup.add(rung);
  }
  wheelContainer.add(wheelGroup);
  scene.add(wheelContainer);

  // エサ皿（左端に置いてハムスターの体が隠れないようにする）
  const bowlPos = new THREE.Vector3(-2.35, 0, 0.75);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.26, 0.15, 18), new THREE.MeshStandardMaterial({ color: 0xffe066 }));
  bowl.position.set(bowlPos.x, 0.075, bowlPos.z);
  scene.add(bowl);

  // 水飲みボトル（左壁側）
  const waterPos = new THREE.Vector3(-3.1, 0, -0.3);
  const bottle = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.62, 14), new THREE.MeshStandardMaterial({ color: 0xd0ebff }));
  bottle.position.set(-3.25, 0.92, -0.3);
  scene.add(bottle);

  return { wheelGroup, housePos, wheelPos, bowlPos, waterPos };
}

function initOrUpdate3DHamsterViewport(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return;

  if (typeof THREE === 'undefined') {
    container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:4.2rem;">🐹</div>';
    return;
  }

  try {
    const isFullRoom = Boolean(options.isFullRoom);
    const level = options.level || 1;
    const mood = options.mood || 'normal';
    let inst = hamster3DInstances[containerId];

    if (!inst) {
      container.innerHTML = '';
      const width = container.clientWidth || (isFullRoom ? 360 : 120);
      const height = container.clientHeight || (isFullRoom ? 300 : 120);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(getCurrentSeasonInfo().lightColor);

      // 部屋全体とハムスターの全身がしっかり見えるカメラ位置・角度
      const camera = new THREE.PerspectiveCamera(isFullRoom ? 44 : 31, width / height, 0.1, 50);
      if (isFullRoom) {
        camera.position.set(0.0, 3.65, 5.85);
        camera.lookAt(0.0, 0.55, -0.35);
      } else {
        camera.position.set(0, 1.18, 2.48);
        camera.lookAt(0, 0.68, 0.12);
      }

      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(width, height);
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.domElement.className = 'hamster-3d-canvas';
      renderer.domElement.style.touchAction = 'manipulation';
      renderer.domElement.style.userSelect = 'none';
      container.appendChild(renderer.domElement);

      scene.add(new THREE.HemisphereLight(0xffffff, 0xd8c3a5, 1.08));
      const dirLight = new THREE.DirectionalLight(0xfff8eb, 0.85);
      dirLight.position.set(3.2, 5.8, 4.5);
      scene.add(dirLight);

      const roomData = buildWoodenRoomScene(scene, isFullRoom);
      const hamster = buildCuteChinchilla3D(createChinchillaFurMaps());
      scene.add(hamster.root);
      hamster.root.position.set(isFullRoom ? -0.4 : 0, 0, isFullRoom ? 0.55 : 0.15);

      inst = {
        container, scene, camera, renderer, hamster, roomData, isFullRoom, mood, level,
        aiState: 'walk', aiTimer: 3.2, targetPos: new THREE.Vector3(1.15, 0, 0.85),
        pettedTimer: 0, eatTimer: 0, lastLoveUpAt: 0, lastTime: performance.now()
      };

      if (isFullRoom) {
        const handlePetTouch = (e) => {
          if (e && e.cancelable) e.preventDefault();
          inst.aiState = 'petted';
          inst.pettedTimer = 3.2;

          const nowMs = Date.now();
          if (nowMs - inst.lastLoveUpAt >= 15000) {
            inst.lastLoveUpAt = nowMs;
            updateMyPetData(p => { p.love = Math.min(100, (p.love || 0) + 1); });
            const loveEl = document.getElementById('pet-love');
            const bundle = getMyPatientBundle();
            if (loveEl && bundle) loveEl.textContent = bundle.pet.love || 0;
          }
        };
        renderer.domElement.addEventListener('pointerdown', handlePetTouch, { passive: false });
      }

      hamster3DInstances[containerId] = inst;

      const animate = (now) => {
        requestAnimationFrame(animate);
        if (container.offsetParent === null) { inst.lastTime = now; return; }
        const w = container.clientWidth, h = container.clientHeight;
        if (w > 0 && h > 0 && renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())) {
          camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.setSize(w, h);
        }
        const dt = Math.min((now - inst.lastTime) / 1000, 0.05);
        inst.lastTime = now;
        updateHamster3DAnimation(inst, now / 1000, dt);
        renderer.render(scene, camera);
      };
      requestAnimationFrame(animate);
    }

    inst.mood = mood;
    inst.level = level;
    if (isFullRoom && mood === 'eating') { inst.aiState = 'eat'; inst.eatTimer = 4.2; }
  } catch (err) {
    container.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:100%;font-size:4.2rem;">🐹</div>';
  }
}

function updateHamster3DAnimation(inst, t, dt) {
  const h = inst.hamster;

  h.earL.rotation.z = 0.38 + Math.sin(t * 3.2) * 0.06;
  h.earR.rotation.z = -0.38 - Math.sin(t * 3.2) * 0.06;
  h.tailGroup.rotation.y = Math.sin(t * 4.0) * 0.18;

  if (!inst.isFullRoom) {
    h.headGroup.rotation.y = Math.sin(t * 1.9) * 0.22;
    h.headGroup.rotation.z = Math.sin(t * 2.4) * 0.06;
    h.root.position.y = Math.abs(Math.sin(t * 3.0)) * 0.045;
    h.blushMat.opacity = inst.mood === 'wink' ? 0.55 : 0.15;
    return;
  }

  if (inst.pettedTimer > 0) {
    inst.pettedTimer -= dt;
    h.eyeL.scale.y = 0.20; h.eyeR.scale.y = 0.20;
    h.blushMat.opacity = 0.75;
    h.headGroup.rotation.z = Math.sin(t * 7) * 0.15;
    if (inst.pettedTimer <= 0) {
      h.blushMat.opacity = 0.15;
      h.headGroup.rotation.z = 0;
      inst.aiState = 'walk';
      inst.aiTimer = 3.0;
    }
    return;
  }

  if (inst.eatTimer > 0) {
    inst.eatTimer -= dt;
    h.foodProp.visible = true;
    h.blushMat.opacity = 0.55;
    h.cheekL.scale.set(1.36, 1.06, 1.12);
    h.cheekR.scale.set(1.36, 1.06, 1.12);
    h.headGroup.rotation.x = Math.sin(t * 15) * 0.08;
    if (inst.eatTimer <= 0) {
      h.foodProp.visible = false;
      h.cheekL.scale.set(1.22, 0.96, 1.04);
      h.cheekR.scale.set(1.22, 0.96, 1.04);
      inst.aiState = 'walk';
    }
    return;
  }

  h.foodProp.visible = false;
  h.eyeL.scale.y = 1.0; h.eyeR.scale.y = 1.0;
  h.blushMat.opacity = 0.15;

  // お部屋の中を活発に歩き回るAI行動
  inst.aiTimer -= dt;
  if (inst.aiTimer <= 0) {
    const states = ['walk', 'walk', 'walk', 'wheel'];
    inst.aiState = states[Math.floor(Math.random() * states.length)];
    inst.aiTimer = inst.aiState === 'wheel' ? 5.5 : 3.2;

    // 今の場所からしっかり離れた次の目的地を選ぶ
    let nextX = (Math.random() - 0.5) * 3.6;
    let nextZ = -0.55 + Math.random() * 2.05;
    if (Math.hypot(nextX - h.root.position.x, nextZ - h.root.position.z) < 1.2) {
      nextX = h.root.position.x > 0 ? -1.45 : 1.45;
    }
    inst.targetPos.set(nextX, 0, nextZ);
  }

  if (inst.aiState === 'wheel' && inst.roomData.wheelGroup) {
    const wp = inst.roomData.wheelPos;
    const dx = (wp.x - 0.15) - h.root.position.x, dz = wp.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.28) {
      h.root.position.x += (dx / dist) * dt * 1.55;
      h.root.position.z += (dz / dist) * dt * 1.55;
      h.root.rotation.y = Math.atan2(dx, dz);
      h.root.position.y = Math.abs(Math.sin(t * 16)) * 0.065;
      h.root.rotation.z = Math.sin(t * 16) * 0.05;
    } else {
      h.root.rotation.y = 0;
      h.root.rotation.z = 0;
      inst.roomData.wheelGroup.rotation.x += dt * 5.2;
      h.root.position.y = 0.22 + Math.abs(Math.sin(t * 20)) * 0.06;
    }
  } else {
    const dx = inst.targetPos.x - h.root.position.x, dz = inst.targetPos.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.14) {
      // トコトコ元気よく歩く動き（体の上下バウンド＋左右の揺れ）
      h.root.position.x += (dx / dist) * dt * 1.48;
      h.root.position.z += (dz / dist) * dt * 1.48;
      h.root.rotation.y = Math.atan2(dx, dz);
      h.root.position.y = Math.abs(Math.sin(t * 15)) * 0.065;
      h.root.rotation.z = Math.sin(t * 15) * 0.05;
      h.headGroup.rotation.y = Math.sin(t * 8) * 0.12;
    } else {
      h.root.position.y = 0;
      h.root.rotation.z = 0;
      h.headGroup.rotation.y = Math.sin(t * 3.0) * 0.42;
      h.headGroup.rotation.z = Math.sin(t * 2.2) * 0.08;
      // 目的地に着いたらすぐ次の場所へ移動開始
      if (inst.aiTimer > 0.8) inst.aiTimer = 0.8;
    }
  }
}

let petTempMood = null, petMoodTimer = null, activeQrScanner = null, activeQrWrapId = null;
let calcState = { selectedOp: '+', selectedDiff: 'easy', currentQuestion: { a: 0, b: 0, ans: 0 }, questionIndex: 0, correctCount: 0, earnedCoins: 0, isChecking: false };
let calendarState = { currentDate: new Date(), selectedDateStr: getTodayStr() };
let homeCalState = { currentDate: new Date(), selectedDateStr: getTodayStr() };

document.addEventListener('DOMContentLoaded', () => {
  initialViewportHeight = window.innerHeight || 700;
  setupResponsiveViewport();
  initNavigation();
  initIdLoginGate();
  initHomeGoogleCalendar();
  initPetSystem();
  initCalcSystem();
  initAlarmSystem();
  initCalendarSystem();
  initSyncUpdateModal();
  initShareLogModal();

  const params = new URLSearchParams(window.location.search);
  const urlSync = params.get('sync');
  if (urlSync) {
    try {
      const imported = decodePatientSyncCode(urlSync);
      if (imported && imported.id && imported.name) {
        saveImportedPatient(imported);
        lockPatientId(imported.id);
      }
    } catch (e) {}
  }

  const lockedId = getLockedPatientId();
  const existingPatient = lockedId ? findPatientById(lockedId) : null;

  if (existingPatient) {
    refreshAllMyViews();
    showScreen('screen-opening');
    startAlarmWatcher();
  } else {
    showScreen('screen-id-login');
  }
});

// 画面の向き（縦・横）が変わった時だけ高さを再計算（スクロール時の上下ブレ防止）
window.addEventListener('orientationchange', () => {
  setTimeout(() => {
    initialViewportHeight = window.innerHeight || 700;
    adjustPetScreenLayout();
  }, 200);
});

window.addEventListener('storage', (e) => {
  if (e.key === SHARED_STORAGE_KEY && getLockedPatientId()) refreshAllMyViews();
});

window.addEventListener('focus', () => {
  if (getLockedPatientId()) { renderPatientData(); checkScheduledAlarms(); }
});

function stopPatientQrScanner() {
  if (activeQrScanner) {
    const scannerRef = activeQrScanner;
    activeQrScanner = null;
    try { if (scannerRef.isScanning) scannerRef.stop().then(() => scannerRef.clear()).catch(() => {}); else scannerRef.clear(); } catch (e) {}
  }
  if (activeQrWrapId) {
    const wrap = document.getElementById(activeQrWrapId);
    if (wrap) wrap.classList.add('hidden');
    activeQrWrapId = null;
  }
}

function startPatientQrScanner(readerElemId, wrapElemId, onDecodedSuccess) {
  if (typeof Html5Qrcode === 'undefined') { alert('QRコードカメラ機能を読み込み中です。'); return; }
  stopPatientQrScanner();
  const wrap = document.getElementById(wrapElemId);
  if (wrap) wrap.classList.remove('hidden');
  activeQrWrapId = wrapElemId;
  const scanner = new Html5Qrcode(readerElemId);
  activeQrScanner = scanner;
  scanner.start({ facingMode: 'environment' }, { fps: 10 }, (decodedText) => {
    stopPatientQrScanner();
    onDecodedSuccess(decodedText);
  }, () => {}).catch(err => {
    stopPatientQrScanner();
    alert('カメラを起動できませんでした: ' + err);
  });
}

function applySyncedQrData(rawText) {
  const imported = decodePatientSyncCode(rawText);
  if (!imported || !imported.id || !imported.name) throw new Error('患者データが含まれていません');
  saveImportedPatient(imported);
  lockPatientId(imported.id);
  refreshAllMyViews();
  startAlarmWatcher();
  return imported;
}

function initIdLoginGate() {
  const form = document.getElementById('patient-id-login-form');
  const input = document.getElementById('login-patient-id-input');
  const errorEl = document.getElementById('id-login-error');
  const qrBtn = document.getElementById('login-qr-scan-btn');
  const qrStopBtn = document.getElementById('login-qr-stop-btn');

  if (qrBtn) {
    qrBtn.addEventListener('click', () => {
      if (errorEl) errorEl.classList.add('hidden');
      startPatientQrScanner('login-qr-reader', 'login-qr-reader-wrap', (decodedText) => {
        try {
          const imported = applySyncedQrData(decodedText);
          alert(`${imported.name} 様のデータを読み込みました！`);
          showScreen('screen-opening');
        } catch (err) {
          if (errorEl) { errorEl.textContent = '薬剤師画面の患者連携QRコードを読み取ってください。'; errorEl.classList.remove('hidden'); }
        }
      });
    });
  }
  if (qrStopBtn) qrStopBtn.addEventListener('click', stopPatientQrScanner);

  if (!form || !input) return;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    stopPatientQrScanner();
    const entered = input.value.trim();
    if (!entered) return;

    let matchedPatient = null;

    if (extractSyncCode(entered)) {
      try {
        matchedPatient = applySyncedQrData(entered);
      } catch (err) {
        if (errorEl) { errorEl.textContent = '連携コードが正しくありません。上の「カメラでQRコードを読み取る」をお試しください。'; errorEl.classList.remove('hidden'); }
        return;
      }
    } else {
      matchedPatient = findPatientById(entered);
    }

    if (!matchedPatient && /^\d{3,6}$/.test(entered)) {
      matchedPatient = {
        id: entered,
        name: `患者 ${entered}`,
        updatedAt: new Date().toLocaleDateString('ja-JP'),
        memo: '',
        schedule: [
          { label: '朝ごはん', time: '07:00' },
          { label: '昼ごはん', time: '12:00' },
          { label: '晩ごはん', time: '19:00' },
          { label: 'お風呂', time: '17:00' }
        ],
        meds: [],
        intakeLogs: {}
      };
      saveImportedPatient(matchedPatient);
    }

    if (!matchedPatient) {
      if (errorEl) { errorEl.textContent = '患者ID（例: 1001）または「MED:」から始まる連携コードを入力してください。'; errorEl.classList.remove('hidden'); }
      return;
    }

    if (errorEl) errorEl.classList.add('hidden');
    lockPatientId(matchedPatient.id);
    try { refreshAllMyViews(); } catch (viewErr) {}
    startAlarmWatcher();
    showScreen('screen-opening');
  });
}

function initSyncUpdateModal() {
  const openBtn = document.getElementById('open-sync-update-btn');
  const closeBtn = document.getElementById('close-sync-update-btn');
  const modal = document.getElementById('sync-update-modal');
  const form = document.getElementById('sync-update-form');
  const input = document.getElementById('sync-update-input');
  const errorEl = document.getElementById('sync-update-error');
  const startQrBtn = document.getElementById('start-sync-qr-btn');
  const stopQrBtn = document.getElementById('stop-sync-qr-btn');

  if (!openBtn || !modal || !form) return;

  openBtn.addEventListener('click', () => {
    renderPatientData();
    if (input) input.value = '';
    if (errorEl) errorEl.classList.add('hidden');
    modal.classList.remove('hidden');
  });

  const closeModalAndCamera = () => { stopPatientQrScanner(); modal.classList.add('hidden'); };
  if (closeBtn) closeBtn.addEventListener('click', closeModalAndCamera);
  if (stopQrBtn) stopQrBtn.addEventListener('click', stopPatientQrScanner);

  if (startQrBtn) {
    startQrBtn.addEventListener('click', () => {
      if (errorEl) errorEl.classList.add('hidden');
      startPatientQrScanner('sync-qr-reader', 'sync-qr-reader-wrap', (decodedText) => {
        try {
          const imported = applySyncedQrData(decodedText);
          modal.classList.add('hidden');
          alert(`✅ ${imported.name} 様の最新のお薬・食事時間に更新しました！`);
        } catch (err) {
          if (errorEl) { errorEl.textContent = 'QRコードの読み取りに失敗しました。'; errorEl.classList.remove('hidden'); }
        }
      });
    });
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const code = input.value.trim();
    if (!extractSyncCode(code)) {
      if (errorEl) { errorEl.textContent = '「MED:」から始まる連携コードを入力してください。'; errorEl.classList.remove('hidden'); }
      return;
    }
    try {
      const imported = applySyncedQrData(code);
      closeModalAndCamera();
      alert(`✅ ${imported.name} 様の最新のお薬・食事時間に更新しました！`);
    } catch (err) {
      if (errorEl) { errorEl.textContent = 'コードの読み込みに失敗しました。'; errorEl.classList.remove('hidden'); }
    }
  });
}

function initShareLogModal() {
  const openBtn = document.getElementById('open-share-log-btn');
  const closeBtn = document.getElementById('close-share-log-btn');
  const modal = document.getElementById('share-log-modal');
  const copyBtn = document.getElementById('copy-share-log-btn');
  const codeInput = document.getElementById('share-log-code-input');
  const qrImg = document.getElementById('share-log-qr-img');

  if (!openBtn || !modal) return;
  openBtn.addEventListener('click', () => {
    const bundle = getMyPatientBundle();
    if (!bundle) return;
    const logCode = encodePatientLogCode(bundle.patient, bundle.pet.intakeLogs);
    if (codeInput) codeInput.value = logCode;
    if (qrImg) qrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(logCode)}`;
    modal.classList.remove('hidden');
  });
  if (closeBtn) closeBtn.addEventListener('click', () => modal.classList.add('hidden'));
  if (copyBtn && codeInput) {
    copyBtn.addEventListener('click', () => { codeInput.select(); document.execCommand('copy'); alert('服薬記録コードをコピーしました！'); });
  }
}

function refreshAllMyViews() {
  renderPatientData();
  updatePetDisplay();
  updateHomeCalendarAndPet();
  renderCalendar();
}

function initNavigation() {
  document.querySelectorAll('[data-target]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const targetId = e.currentTarget.getAttribute('data-target');
      if (targetId === 'screen-id-login') return;
      stopPatientQrScanner();
      showScreen(targetId);
      window.scrollTo(0, 0);
      if (targetId === 'screen-home') updateHomeCalendarAndPet();
      else if (targetId === 'screen-med') renderPatientData();
      else if (targetId === 'screen-calendar') {
        calendarState.selectedDateStr = homeCalState.selectedDateStr || getTodayStr();
        calendarState.currentDate = new Date(homeCalState.currentDate);
        updateSelectedDateHeader(calendarState.selectedDateStr);
        renderCalendar();
        renderEvents();
      } else if (targetId === 'screen-pet') updatePetDisplay();
    });
  });
}

function showScreen(screenId) {
  document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
  const targetElem = document.getElementById(screenId);
  if (targetElem) targetElem.classList.add('active');
}

function initHomeGoogleCalendar() {
  const prevBtn = document.getElementById('home-gcal-prev');
  const nextBtn = document.getElementById('home-gcal-next');
  if (prevBtn) prevBtn.addEventListener('click', () => { homeCalState.currentDate.setMonth(homeCalState.currentDate.getMonth() - 1); renderHomeGoogleCalendar(); });
  if (nextBtn) nextBtn.addEventListener('click', () => { homeCalState.currentDate.setMonth(homeCalState.currentDate.getMonth() + 1); renderHomeGoogleCalendar(); });
}

function getDefaultColorForCategory(category) {
  if (!category) return '#1a73e8';
  if (category.includes('🏥')) return '#d93025';
  if (category.includes('💊')) return '#0b8043';
  if (category.includes('🦷')) return '#039be5';
  if (category.includes('🛒')) return '#f4511e';
  if (category.includes('🎂')) return '#8e24aa';
  return '#1a73e8';
}

function renderHomeGoogleCalendar() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const { pet } = bundle;
  const titleEl = document.getElementById('home-gcal-title');
  const gridEl = document.getElementById('home-gcal-grid');
  if (!titleEl || !gridEl) return;

  const year = homeCalState.currentDate.getFullYear();
  const month = homeCalState.currentDate.getMonth();
  titleEl.textContent = `${year}年 ${month + 1}月`;
  gridEl.innerHTML = '';

  const firstDay = new Date(year, month, 1).getDay();
  const lastDate = new Date(year, month + 1, 0).getDate();
  const totalCells = Math.ceil((firstDay + lastDate) / 7) * 7;
  const todayStr = getTodayStr();
  const eventsMap = pet.events || {};

  for (let i = 0; i < totalCells; i++) {
    const cell = document.createElement('div');
    const dayOfWeek = i % 7;
    cell.className = 'gcal-cell';
    if (dayOfWeek === 0) cell.classList.add('sun');
    if (dayOfWeek === 6) cell.classList.add('sat');

    const dateNum = i - firstDay + 1;
    if (dateNum < 1 || dateNum > lastDate) { cell.classList.add('other-month'); gridEl.appendChild(cell); continue; }

    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(dateNum).padStart(2, '0')}`;
    const holidayName = getJapaneseHolidayName(year, month + 1, dateNum);
    if (holidayName) cell.classList.add('holiday');
    if (dateStr === todayStr) cell.classList.add('today');
    if (dateStr === homeCalState.selectedDateStr) cell.classList.add('selected');

    const numSpan = document.createElement('div');
    numSpan.className = 'gcal-day-num';
    numSpan.textContent = dateNum;
    cell.appendChild(numSpan);

    if (holidayName) {
      const holEl = document.createElement('div');
      holEl.className = 'gcal-holiday-text';
      holEl.textContent = holidayName;
      cell.appendChild(holEl);
    }

    const dayEvents = eventsMap[dateStr] || [];
    dayEvents.slice(0, holidayName ? 1 : 2).forEach(ev => {
      const chip = document.createElement('div');
      chip.className = 'gcal-event-chip';
      chip.style.backgroundColor = ev.color || getDefaultColorForCategory(ev.category);
      chip.textContent = `${ev.category ? ev.category + ' ' : ''}${ev.title}`;
      cell.appendChild(chip);
    });

    cell.addEventListener('click', () => {
      homeCalState.selectedDateStr = dateStr;
      renderHomeGoogleCalendar();
      updateHomePetSpeechForDate(dateStr);
    });
    gridEl.appendChild(cell);
  }
}

function updateHomePetSpeechForDate(dateStr) {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const { patient } = bundle;
  const speechEl = document.getElementById('home-pet-speech');
  if (!speechEl) return;

  const petName = getMyPetName();
  const todayStr = getTodayStr();
  const events = (bundle.pet.events && bundle.pet.events[dateStr]) || [];
  const eventNames = events.map(ev => `${ev.category || ''}${ev.time ? ev.time + ' ' : ''}${ev.title}`).join('・');
  const [yStr, mStr, dStr] = dateStr.split('-');
  const holidayName = getJapaneseHolidayName(Number(yStr), Number(mStr), Number(dStr));
  const holidayPrefix = holidayName ? `【${holidayName}】` : '';

  const untakenSlots = TIME_SLOTS.filter(slot => {
    const info = getSlotAlarmInfo(patient, slot);
    return info.hasMeds && getSlotStatusForDate(bundle, todayStr, slot) !== 'taken';
  });

  let message = '', homeMood = 'normal';
  if (dateStr === todayStr) {
    if (untakenSlots.length > 0) {
      const nextInfo = getSlotAlarmInfo(patient, untakenSlots[0]);
      message = `${holidayPrefix}次は${untakenSlots[0]}のお薬（${nextInfo.alarmTime}頃）だよチュ！スタンプカードも見てね！`;
      homeMood = 'worried';
    } else if (events.length > 0) {
      message = `${holidayPrefix}今日の予定は「${eventNames}」だよチュ！${petName}も応援してるよ！`;
      homeMood = 'wink';
    } else {
      message = `${holidayPrefix}今日のお薬スタンプは全部バッチリだね！${petName}とゆっくり過ごそうチュ！`;
      homeMood = 'wink';
    }
  } else {
    const dateLabel = `${Number(mStr)}月${Number(dStr)}日`;
    message = events.length > 0 ? `${dateLabel}${holidayPrefix}の予定は「${eventNames}」が入っているよチュ！` : `${dateLabel}の予定はまだないよチュ！`;
  }

  speechEl.textContent = message;
  initOrUpdate3DHamsterViewport('home-pet-body', { isFullRoom: false, level: bundle.pet.level, mood: homeMood });
}

function updateHomeCalendarAndPet() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const openingBadge = document.getElementById('opening-user-badge');
  if (openingBadge) openingBadge.textContent = `${bundle.patient.name} 様 専用`;
  renderHomeGoogleCalendar();
  updateHomePetSpeechForDate(homeCalState.selectedDateStr || getTodayStr());
}

function initPetSystem() {
  const tabGohan = document.getElementById('tab-btn-gohan');
  const tabTalk = document.getElementById('tab-btn-talk');
  const contentGohan = document.getElementById('tab-content-gohan');
  const contentTalk = document.getElementById('tab-content-talk');

  if (tabGohan && tabTalk) {
    tabGohan.addEventListener('click', () => { tabGohan.classList.add('active'); tabTalk.classList.remove('active'); contentGohan.classList.add('active'); contentTalk.classList.remove('active'); });
    tabTalk.addEventListener('click', () => { tabTalk.classList.add('active'); tabGohan.classList.remove('active'); contentTalk.classList.add('active'); contentGohan.classList.remove('active'); });
  }

  document.querySelectorAll('.food-card').forEach(card => {
    card.addEventListener('click', () => {
      const bundle = getMyPatientBundle();
      if (!bundle) return;
      const cost = parseInt(card.getAttribute('data-cost'), 10);
      const expGain = parseInt(card.getAttribute('data-exp'), 10);
      const rawLove = parseInt(card.getAttribute('data-love') || '4', 10);
      const slowLoveGain = Math.max(1, Math.min(2, Math.floor(rawLove / 3)));
      const foodName = card.getAttribute('data-food');

      if (bundle.pet.coins >= cost) {
        updateMyPetData(p => {
          p.coins -= cost;
          p.love = Math.min(100, (p.love || 0) + slowLoveGain);
          p.exp = (p.exp || 0) + expGain;
          p.level = Math.floor(p.exp / 30) + 1;
        });
        triggerTempPetMood('eating', 4200);
        updatePetDisplay();
        alert(`${getMyPetName()}に${foodName}をあげました！喜んで食べています！`);
      } else {
        alert('コインが足りません！計算をしてコインを集めましょう。');
      }
    });
  });

  const input = document.getElementById('talk-input');
  const sendBtn = document.getElementById('talk-send-btn');
  if (sendBtn && input) {
    const sendMessage = () => {
      const text = input.value.trim();
      if (!text) return;
      appendChatBubble(text, 'user');
      input.value = '';
      appendChatBubble(`「${text}」って教えてくれてありがとうチュ！${getMyPetName()}、とっても嬉しいのだ！`, 'pet');
      triggerTempPetMood('wink', 2500);
    };
    sendBtn.addEventListener('click', sendMessage);
    input.addEventListener('keypress', (e) => { if (e.key === 'Enter') sendMessage(); });
  }
}

function triggerTempPetMood(mood, durationMs) {
  petTempMood = mood;
  updatePetDisplay();
  if (petMoodTimer) clearTimeout(petMoodTimer);
  petMoodTimer = setTimeout(() => { petTempMood = null; updatePetDisplay(); }, durationMs);
}

function updatePetDisplay() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const { pet } = bundle;
  const level = pet.level || 1;

  adjustPetScreenLayout();

  if (document.getElementById('coin-count')) document.getElementById('coin-count').textContent = pet.coins || 0;
  if (document.getElementById('pet-love')) document.getElementById('pet-love').textContent = pet.love || 0;
  if (document.getElementById('pet-level')) document.getElementById('pet-level').textContent = level;

  const currentLevelExp = (pet.exp || 0) % 30;
  const barFill = document.getElementById('exp-bar-fill');
  const expTextEl = document.getElementById('exp-status-text');
  if (barFill) barFill.style.width = `${(currentLevelExp / 30) * 100}%`;
  if (expTextEl) expTextEl.innerHTML = `あと <strong>${30 - currentLevelExp}</strong> でレベルアップ！`;

  const currentMood = petTempMood || (pet.medTakenDate === getTodayStr() ? 'wink' : 'normal');
  initOrUpdate3DHamsterViewport('pet-character-body', { isFullRoom: true, level, mood: currentMood });
  initOrUpdate3DHamsterViewport('opening-pet-slot', { isFullRoom: false, level, mood: 'wink' });
}

function appendChatBubble(text, sender) {
  const history = document.getElementById('chat-history');
  if (!history) return;
  const bubble = document.createElement('div');
  bubble.className = `chat-bubble ${sender === 'user' ? 'user-bubble' : 'pet-bubble'}`;
  bubble.textContent = text;
  history.appendChild(bubble);
  history.scrollTop = history.scrollHeight;
  return bubble;
}

/* ===================================================
   脳トレ計算システム
=================================================== */
function initCalcSystem() {
  const menu = document.getElementById('calc-menu');
  const game = document.getElementById('calc-game');
  const result = document.getElementById('calc-result');
  const userAns = document.getElementById('user-answer');
  const feedbackEl = document.getElementById('calc-feedback');

  document.querySelectorAll('.calc-op-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.calc-op-btn').forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      calcState.selectedOp = e.currentTarget.getAttribute('data-op');
    });
  });

  document.querySelectorAll('.calc-diff-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      document.querySelectorAll('.calc-diff-btn').forEach(b => b.classList.remove('active'));
      e.currentTarget.classList.add('active');
      calcState.selectedDiff = e.currentTarget.getAttribute('data-diff');
    });
  });

  document.getElementById('start-calc-btn').addEventListener('click', () => {
    calcState.questionIndex = 0; calcState.correctCount = 0; calcState.earnedCoins = 0; calcState.isChecking = false;
    if (feedbackEl) feedbackEl.classList.add('hidden');
    menu.classList.add('hidden'); result.classList.add('hidden'); game.classList.remove('hidden');
    generateQuestion();
  });

  document.getElementById('calc-quit-btn').addEventListener('click', () => {
    calcState.isChecking = false; game.classList.add('hidden'); menu.classList.remove('hidden');
    if (userAns) userAns.textContent = '';
  });

  document.getElementById('calc-retry-btn').addEventListener('click', () => { result.classList.add('hidden'); menu.classList.remove('hidden'); });

  document.querySelectorAll('.num-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (calcState.isChecking) return;
      const val = btn.textContent;
      if (val === '消す') userAns.textContent = '';
      else if (val === '確定') checkAnswer();
      else if (userAns.textContent.length < 5) userAns.textContent += val;
    });
  });
}

function randInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function generateQuestion() {
  let a = 1, b = 1, ans = 2;
  const op = calcState.selectedOp;
  const diff = calcState.selectedDiff;

  if (op === '+') {
    if (diff === 'easy') { a = randInt(1, 9); b = randInt(1, 9); }
    else if (diff === 'mid') { a = randInt(15, 58); b = randInt(16, 49); }
    else { a = randInt(115, 380); b = randInt(48, 265); }
    ans = a + b;
  } else if (op === '-') {
    if (diff === 'easy') { a = randInt(4, 15); b = randInt(1, Math.min(9, a - 1)); }
    else if (diff === 'mid') { a = randInt(42, 95); b = randInt(14, 39); }
    else { a = randInt(210, 540); b = randInt(65, 198); }
    ans = a - b;
  } else if (op === '*') {
    if (diff === 'easy') { a = randInt(2, 9); b = randInt(2, 9); }
    else if (diff === 'mid') { a = randInt(12, 24); b = randInt(3, 8); }
    else { a = randInt(12, 28); b = randInt(11, 19); }
    ans = a * b;
  } else if (op === '/') {
    if (diff === 'easy') { ans = randInt(2, 9); b = randInt(2, 9); a = ans * b; }
    else if (diff === 'mid') { ans = randInt(11, 19); b = randInt(3, 8); a = ans * b; }
    else { ans = randInt(12, 24); b = randInt(11, 16); a = ans * b; }
  }

  calcState.currentQuestion = { a, b, ans };
  const opSym = { '+': '＋', '-': '－', '*': '×', '/': '÷' }[op];
  const diffLabelMap = { easy: 'かんたん', mid: 'ふつう', hard: 'むずかしい' };
  document.getElementById('calc-progress-text').textContent = `【${diffLabelMap[diff] || 'かんたん'}】 第 ${calcState.questionIndex + 1} / 10 問`;
  document.getElementById('question-text').textContent = `${a} ${opSym} ${b} = ?`;
  document.getElementById('user-answer').textContent = '';
}

function checkAnswer() {
  if (calcState.isChecking) return;
  const userValStr = document.getElementById('user-answer').textContent;
  if (userValStr === '') return;
  calcState.isChecking = true;
  const isCorrect = (parseInt(userValStr, 10) === calcState.currentQuestion.ans);
  // かんたん: 1コイン / ふつう: 2コイン / むずかしい: 3コイン
  const reward = calcState.selectedDiff === 'mid' ? 2 : (calcState.selectedDiff === 'hard' ? 3 : 1);
  const feedbackEl = document.getElementById('calc-feedback');
  if (feedbackEl) {
    feedbackEl.classList.remove('hidden', 'correct', 'wrong');
    if (isCorrect) { calcState.correctCount += 1; calcState.earnedCoins += reward; feedbackEl.textContent = `⭕ 正解！（+${reward}コイン）`; feedbackEl.classList.add('correct'); }
    else { feedbackEl.textContent = `❌ ざんねん！ 正解は「${calcState.currentQuestion.ans}」でした`; feedbackEl.classList.add('wrong'); }
  }
  setTimeout(() => {
    if (feedbackEl) feedbackEl.classList.add('hidden');
    calcState.questionIndex += 1; calcState.isChecking = false;
    if (calcState.questionIndex >= 10) finishCalcTest(); else generateQuestion();
  }, 1100);
}

function finishCalcTest() {
  if (calcState.earnedCoins > 0) { updateMyPetData(p => { p.coins = (p.coins || 0) + calcState.earnedCoins; }); updatePetDisplay(); }
  document.getElementById('calc-game').classList.add('hidden');
  document.getElementById('calc-result').classList.remove('hidden');
  document.getElementById('result-correct-count').textContent = calcState.correctCount;
  document.getElementById('result-earned-coins').textContent = calcState.earnedCoins;
}

function renderMedStampCard() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const gridEl = document.getElementById('med-stamp-grid');
  if (!gridEl) return;
  const now = new Date(), todayStr = getTodayStr();
  if (document.getElementById('stamp-today-label')) document.getElementById('stamp-today-label').textContent = `${now.getMonth() + 1}月${now.getDate()}日`;
  gridEl.innerHTML = '';

  TIME_SLOTS.forEach(slot => {
    const info = getSlotAlarmInfo(bundle.patient, slot);
    const status = getSlotStatusForDate(bundle, todayStr, slot);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stamp-slot-btn ' + (!info.hasMeds ? 'no-med' : `has-med ${status === 'taken' ? 'taken' : status === 'missed' ? 'missed' : ''}`);
    btn.innerHTML = `<div class="stamp-slot-label">${slot}</div><div class="stamp-slot-time">${info.hasMeds ? info.alarmTime : '--:--'}</div><div class="stamp-circle">${status === 'taken' ? '<span>済</span>' : status === 'missed' ? '<span>❌</span>' : '<span>未</span>'}</div><div class="stamp-status-text">${status === 'taken' ? '⭕ のんだ！' : info.hasMeds ? '押して記録' : 'お薬なし'}</div>`;
    btn.addEventListener('click', () => {
      if (!info.hasMeds) { alert(`${slot}のお薬は処方されていません。`); return; }
      if (status === 'taken') { if (confirm(`${slot}のお薬スタンプを「未服用」に戻しますか？`)) recordSlotIntakeStatus(slot, 'none', todayStr); }
      else { recordSlotIntakeStatus(slot, 'taken', todayStr); alert(`💮 ${slot}のお薬スタンプを押しました！`); }
    });
    gridEl.appendChild(btn);
  });
}

function renderPatientData() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const { patient } = bundle;
  if (document.getElementById('patient-display-name')) document.getElementById('patient-display-name').textContent = `${patient.name} 様`;
  if (document.getElementById('patient-display-id')) document.getElementById('patient-display-id').textContent = `患者ID: ${patient.id}`;
  renderMedStampCard();

  const schedList = document.getElementById('schedule-list');
  if (schedList) {
    schedList.innerHTML = '';
    const slotAlarmMap = { '朝ごはん': getSlotAlarmInfo(patient, '朝'), '昼ごはん': getSlotAlarmInfo(patient, '昼'), '晩ごはん': getSlotAlarmInfo(patient, '夕') };
    (patient.schedule || []).forEach(item => {
      const li = document.createElement('li');
      const alarmInfo = slotAlarmMap[item.label];
      li.innerHTML = (alarmInfo && alarmInfo.hasMeds) ? `<div><div>${item.label}</div><div style="font-size:0.75rem; color:#d9480f; font-weight:900;">🔔 薬 ${alarmInfo.alarmTime}</div></div><strong>${item.time}</strong>` : `<span>${item.label}</span> <strong>${item.time}</strong>`;
      schedList.appendChild(li);
    });
  }

  const medList = document.getElementById('medicine-list');
  if (medList) {
    medList.innerHTML = '';
    if (!patient.meds || patient.meds.length === 0) { medList.innerHTML = '<p style="font-size:0.95rem; color:#555;">処方中のお薬はまだありません</p>'; return; }
    patient.meds.forEach(med => {
      const div = document.createElement('div');
      div.className = 'med-item';
      div.innerHTML = `<div class="med-name"><span>${med.name}（${med.dosage}）</span></div><div class="med-instruction">服用タイミング: ${Array.isArray(med.timing) ? med.timing.join('・') : med.timing}</div>`;
      medList.appendChild(div);
    });
  }
}

function initAlarmSystem() {
  const modal = document.getElementById('alarm-modal');
  document.getElementById('alarm-btn-yes').addEventListener('click', () => {
    stopAlarmSoundLoop(); modal.classList.add('hidden');
    if (activeAlarmContext) { recordSlotIntakeStatus(activeAlarmContext.slot, 'taken', activeAlarmContext.dateStr); activeAlarmContext = null; }
  });
  document.getElementById('alarm-btn-no').addEventListener('click', () => {
    stopAlarmSoundLoop(); modal.classList.add('hidden');
    if (activeAlarmContext) { recordSlotIntakeStatus(activeAlarmContext.slot, 'missed', activeAlarmContext.dateStr); snoozeReminders[`${activeAlarmContext.dateStr}_${activeAlarmContext.slot}`] = Date.now() + 600000; activeAlarmContext = null; }
  });
}

function initCalendarSystem() {
  document.getElementById('prev-month-btn').addEventListener('click', () => { calendarState.currentDate.setMonth(calendarState.currentDate.getMonth() - 1); renderCalendar(); });
  document.getElementById('next-month-btn').addEventListener('click', () => { calendarState.currentDate.setMonth(calendarState.currentDate.getMonth() + 1); renderCalendar(); });

  const eventModal = document.getElementById('event-modal');
  document.getElementById('open-add-event-btn').addEventListener('click', () => eventModal.classList.remove('hidden'));
  document.getElementById('close-event-modal-btn').addEventListener('click', () => eventModal.classList.add('hidden'));
  document.getElementById('event-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const category = document.getElementById('event-category').value;
    const title = document.getElementById('event-title').value.trim();
    const time = document.getElementById('event-time').value;
    const color = document.getElementById('event-color').value || getDefaultColorForCategory(category);
    const dateStr = calendarState.selectedDateStr;
    if (!title || !dateStr) return;
    updateMyPetData(p => { if (!p.events) p.events = {}; if (!p.events[dateStr]) p.events[dateStr] = []; p.events[dateStr].push({ category, title, time, color }); });
    e.target.reset(); eventModal.classList.add('hidden'); renderCalendar(); renderEvents(); updateHomeCalendarAndPet();
  });
}

function updateSelectedDateHeader(dateStr) {
  const [yStr, mStr, dStr] = dateStr.split('-');
  if (document.getElementById('selected-date-label')) document.getElementById('selected-date-label').textContent = `${Number(yStr)}年${Number(mStr)}月${Number(dStr)}日の予定`;
}

function renderCalendar() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const year = calendarState.currentDate.getFullYear(), month = calendarState.currentDate.getMonth();
  document.getElementById('calendar-month-title').textContent = `${year}年 ${month + 1}月`;
  const grid = document.getElementById('calendar-days-grid');
  grid.innerHTML = '';
  const firstDay = new Date(year, month, 1).getDay(), lastDate = new Date(year, month + 1, 0).getDate();
  for (let i = 0; i < firstDay; i++) { const c = document.createElement('div'); c.className = 'day-cell other-month'; grid.appendChild(c); }
  for (let d = 1; d <= lastDate; d++) {
    const cell = document.createElement('div'); cell.className = 'day-cell'; cell.textContent = d;
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (dateStr === getTodayStr()) cell.classList.add('today');
    if (dateStr === calendarState.selectedDateStr) cell.classList.add('selected');
    cell.addEventListener('click', () => { calendarState.selectedDateStr = dateStr; updateSelectedDateHeader(dateStr); renderCalendar(); renderEvents(); });
    grid.appendChild(cell);
  }
}

function renderEvents() {
  const bundle = getMyPatientBundle();
  if (!bundle) return;
  const list = document.getElementById('selected-day-events');
  list.innerHTML = '';
  const dayEvents = (bundle.pet.events && bundle.pet.events[calendarState.selectedDateStr]) || [];
  if (dayEvents.length === 0) { list.innerHTML = '<p class="empty-msg">予定はありません</p>'; return; }
  dayEvents.forEach((ev, idx) => {
    const item = document.createElement('div'); item.className = 'event-item';
    item.innerHTML = `<div><span>${ev.category || ''} ${ev.time ? '[' + ev.time + '] ' : ''}${ev.title}</span></div><button class="delete-event-btn">削除</button>`;
    item.querySelector('.delete-event-btn').addEventListener('click', () => { updateMyPetData(p => p.events[calendarState.selectedDateStr].splice(idx, 1)); renderCalendar(); renderEvents(); updateHomeCalendarAndPet(); });
    list.appendChild(item);
  });
}
