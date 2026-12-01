const GROQ_API_KEY = ""; // ← 必要に応じてGroqのAPIキーを入力

const SHARED_STORAGE_KEY = 'brain_med_app_data';
const BOUND_PATIENT_ID_KEY = 'patient_app_locked_id_v1';
const PET_PROFILES_KEY = 'brain_med_patient_pets_v1';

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

/* ===================================================
   日本の祝日判定
=================================================== */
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
  } catch (e) {
    console.warn('共有データ読み込みエラー:', e);
  }
  return JSON.parse(JSON.stringify(fallbackSharedData));
}

function saveSharedMedData(shared) {
  try {
    localStorage.setItem(SHARED_STORAGE_KEY, JSON.stringify(shared));
  } catch (e) {
    console.warn('共有データ保存エラー:', e);
  }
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
    if (syncParam && syncParam.startsWith('MED:')) {
      return syncParam;
    }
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
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  const jsonStr = new TextDecoder().decode(bytes);
  return JSON.parse(jsonStr);
}

function encodePatientLogCode(patient, petLogs) {
  const mergedLogs = { ...(patient.intakeLogs || {}), ...(petLogs || {}) };
  const recentKeys = Object.keys(mergedLogs).sort().slice(-30);
  const compactLogs = {};
  recentKeys.forEach(k => { compactLogs[k] = mergedLogs[k]; });

  const payload = {
    id: patient.id,
    name: patient.name,
    intakeLogs: compactLogs
  };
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
  } catch (e) {
    return {};
  }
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
  if (!profiles[key].intakeLogs) {
    profiles[key].intakeLogs = {};
  }

  return {
    patient,
    pet: profiles[key]
  };
}

function updateMyPetData(updaterFn) {
  const bundle = getMyPatientBundle();
  if (!bundle) return;

  const profiles = loadAllPetProfiles();
  const key = String(bundle.patient.id);
  if (!profiles[key]) profiles[key] = createDefaultPetData();
  if (!profiles[key].intakeLogs) profiles[key].intakeLogs = {};
  updaterFn(profiles[key]);
  saveAllPetProfiles(profiles);
}

/* ===================================================
   食事時間と薬の食前/食後からアラーム時刻を計算
=================================================== */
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
  let hasPreMeal = false;
  let hasPostMeal = false;
  let hasBetweenMeal = false;

  (patient.meds || []).forEach(med => {
    const timings = Array.isArray(med.timing) ? med.timing : [];
    const matched = timings.find(t => String(t).includes(slot));
    if (matched) {
      slotMeds.push({
        name: med.name,
        dosage: med.dosage || '',
        detail: matched
      });
      if (matched.includes('食前') || matched.includes('起床')) hasPreMeal = true;
      else if (matched.includes('食後')) hasPostMeal = true;
      else if (matched.includes('食間')) hasBetweenMeal = true;
    }
  });

  const baseMins = timeToMinutes(baseMealTime);
  let alarmMins = baseMins;
  let timingNote = `${labelMap[slot]}（${baseMealTime}）`;

  if (hasPreMeal) {
    alarmMins = baseMins - 30;
    timingNote = `${labelMap[slot]}の30分前（食前）`;
  } else if (hasPostMeal) {
    alarmMins = baseMins + 30;
    timingNote = `${labelMap[slot]}の30分後（食後）`;
  } else if (hasBetweenMeal) {
    alarmMins = baseMins + 120;
    timingNote = `${labelMap[slot]}の2時間後（食間）`;
  }

  return {
    slot,
    hasMeds: slotMeds.length > 0,
    meds: slotMeds,
    baseMealTime,
    alarmTime: minutesToTime(alarmMins),
    alarmMins,
    timingNote
  };
}

function getSlotStatusForDate(bundle, dateStr, slot) {
  if (!bundle) return 'none';
  const petStatus = bundle.pet.intakeLogs?.[dateStr]?.[slot];
  const sharedStatus = bundle.patient.intakeLogs?.[dateStr]?.[slot];
  return petStatus || sharedStatus || 'none';
}

function recordSlotIntakeStatus(slot, status, dateStr = getTodayStr()) {
  const bundle = getMyPatientBundle();
  if (!bundle) return;

  updateMyPetData(p => {
    if (!p.intakeLogs) p.intakeLogs = {};
    if (!p.intakeLogs[dateStr]) p.intakeLogs[dateStr] = {};
    p.intakeLogs[dateStr][slot] = status;

    if (status === 'taken') {
      p.medTakenDate = dateStr;
    }
  });

  const shared = loadSharedMedData();
  const idx = shared.patients.findIndex(p => String(p.id) === String(bundle.patient.id));
  if (idx !== -1) {
    if (!shared.patients[idx].intakeLogs) shared.patients[idx].intakeLogs = {};
    if (!shared.patients[idx].intakeLogs[dateStr]) shared.patients[idx].intakeLogs[dateStr] = {};
    shared.patients[idx].intakeLogs[dateStr][slot] = status;
    saveSharedMedData(shared);
  }

  if (status === 'taken') {
    delete snoozeReminders[`${dateStr}_${slot}`];
  }

  renderMedStampCard();
  updatePetDisplay();
  updateHomeCalendarAndPet();
}

/* ===================================================
   アラーム音（Web Audio API）＆ 自動チェック・10分おきリマインド
=================================================== */
let activeAlarmContext = null;
let snoozeReminders = {};
let alarmIntervalId = null;
let alarmSoundIntervalId = null;

function playGentleChimeOnce() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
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
  } catch (e) {
    console.warn('音声再生エラー:', e);
  }
}

function startAlarmSoundLoop() {
  stopAlarmSoundLoop();
  playGentleChimeOnce();
  alarmSoundIntervalId = setInterval(playGentleChimeOnce, 3500);
}

function stopAlarmSoundLoop() {
  if (alarmSoundIntervalId) {
    clearInterval(alarmSoundIntervalId);
    alarmSoundIntervalId = null;
  }
}

function openMedicationAlarmModal(slotInfo) {
  const modal = document.getElementById('alarm-modal');
  const badgeEl = document.getElementById('alarm-slot-badge');
  const titleEl = document.getElementById('alarm-title');
  const infoEl = document.getElementById('alarm-medicine-info');
  if (!modal) return;

  const todayStr = getTodayStr();
  activeAlarmContext = {
    dateStr: todayStr,
    slot: slotInfo.slot
  };

  if (badgeEl) {
    badgeEl.textContent = `${slotInfo.slot}のお薬（${slotInfo.alarmTime}）`;
  }
  if (titleEl) {
    titleEl.textContent = `${slotInfo.slot}のお薬の時間です！`;
  }
  if (infoEl) {
    if (slotInfo.meds && slotInfo.meds.length > 0) {
      const medLines = slotInfo.meds
        .map(m => `・${m.name}（${m.dosage}）`)
        .join('<br>');
      infoEl.innerHTML = `<div style="font-size:0.88rem; color:#495057; margin-bottom:4px;">${slotInfo.timingNote}</div>${medLines}`;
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
      if (nowMs >= snoozeTargetMs) {
        delete snoozeReminders[key];
        openMedicationAlarmModal(slotInfo);
        return;
      }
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
   3Dリアルハムスター ＆ 木のお部屋エンジン（「わたしの小さなハムスター」）
=================================================== */
const hamster3DInstances = {};

function getCurrentSeasonInfo() {
  const month = new Date().getMonth() + 1;
  if (month >= 3 && month <= 5) {
    return { key: 'spring', name: '春', lightColor: 0xfff3f6, accentColor: 0xffb7c5 };
  }
  if (month >= 6 && month <= 8) {
    return { key: 'summer', name: '夏', lightColor: 0xf1fff6, accentColor: 0x51cf66 };
  }
  if (month >= 9 && month <= 11) {
    return { key: 'autumn', name: '秋', lightColor: 0xfff3e0, accentColor: 0xe8590c };
  }
  return { key: 'winter', name: '冬', lightColor: 0xedf6ff, accentColor: 0xa5d8ff };
}

function createFurMaps() {
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = 512;
  colorCanvas.height = 512;
  const ctx = colorCanvas.getContext('2d');

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = 512;
  bumpCanvas.height = 512;
  const bctx = bumpCanvas.getContext('2d');

  // ゴールデン＆クリーム系の柔らかいベースグラデーション
  const grad = ctx.createLinearGradient(0, 0, 0, 512);
  grad.addColorStop(0, '#dc8b3e');
  grad.addColorStop(0.52, '#edae66');
  grad.addColorStop(0.85, '#fbe5c8');
  grad.addColorStop(1, '#fffaf0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, 512, 512);

  // ふわふわの繊細な毛並みストローク（カラー＋立体バンプマップ同時描画）
  for (let i = 0; i < 11000; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    const len = 5 + Math.random() * 9;
    const sway = (Math.random() - 0.5) * 3;

    ctx.strokeStyle = y < 270
      ? (Math.random() > 0.48 ? 'rgba(195, 112, 36, 0.28)' : 'rgba(255, 224, 178, 0.32)')
      : 'rgba(255, 252, 245, 0.36)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + sway, y + len);
    ctx.stroke();

    bctx.strokeStyle = Math.random() > 0.5 ? 'rgba(235, 235, 235, 0.32)' : 'rgba(40, 40, 40, 0.25)';
    bctx.lineWidth = 1.0;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + sway, y + len);
    bctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

function createWoodTexture(baseHex, grainHex) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 65; i++) {
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    const y = (i / 65) * 256;
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + (Math.random() - 0.5) * 10, 170, y + (Math.random() - 0.5) * 10, 256, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(70, 40, 15, 0.22)';
  ctx.lineWidth = 2;
  for (let row = 0; row < 4; row++) {
    const y = row * 64;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function buildRealistic3DHamster(furMaps) {
  const root = new THREE.Group();

  const furMat = new THREE.MeshStandardMaterial({
    map: furMaps.map,
    bumpMap: furMaps.bumpMap,
    bumpScale: 0.022,
    roughness: 0.86,
    metalness: 0.01
  });

  const creamMat = new THREE.MeshStandardMaterial({
    color: 0xfff9ee,
    bumpMap: furMaps.bumpMap,
    bumpScale: 0.014,
    roughness: 0.88,
    metalness: 0.0
  });

  const pinkMat = new THREE.MeshStandardMaterial({
    color: 0xffa6b8,
    roughness: 0.62
  });

  const eyeMat = new THREE.MeshPhysicalMaterial({
    color: 0x0e0e10,
    roughness: 0.06,
    metalness: 0.04,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04
  });

  const eyeHighlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // 丸くてぽってりした胴体
  const bodyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.63, 32, 28), furMat);
  bodyMesh.scale.set(1.02, 0.93, 1.24);
  bodyMesh.position.set(0, 0.56, -0.08);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  root.add(bodyMesh);

  // 首まわりのふわふわ襟毛
  const neckFluff = new THREE.Mesh(new THREE.SphereGeometry(0.49, 24, 20), creamMat);
  neckFluff.scale.set(1.06, 0.86, 0.95);
  neckFluff.position.set(0, 0.55, 0.34);
  root.add(neckFluff);

  // ふわふわの白いお腹
  const bellyMesh = new THREE.Mesh(new THREE.SphereGeometry(0.53, 24, 20), creamMat);
  bellyMesh.scale.set(0.94, 0.82, 1.12);
  bellyMesh.position.set(0, 0.43, 0.02);
  root.add(bellyMesh);

  // 頭グループ（首振り・見回し・なでられ反応用）
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.72, 0.56);
  root.add(headGroup);

  const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.47, 30, 26), furMat);
  headMesh.scale.set(1.09, 0.96, 1.02);
  headMesh.castShadow = true;
  headGroup.add(headMesh);

  // 額の白い差し毛ライン
  const blaze = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 14), creamMat);
  blaze.scale.set(0.52, 0.95, 0.85);
  blaze.position.set(0, 0.14, 0.34);
  headGroup.add(blaze);

  // ぷっくりほっぺ（左右）
  const cheekGeo = new THREE.SphereGeometry(0.25, 20, 18);
  const cheekL = new THREE.Mesh(cheekGeo, creamMat);
  cheekL.scale.set(1.18, 0.94, 0.98);
  cheekL.position.set(-0.31, -0.1, 0.22);
  headGroup.add(cheekL);

  const cheekR = new THREE.Mesh(cheekGeo, creamMat);
  cheekR.scale.set(1.18, 0.94, 0.98);
  cheekR.position.set(0.31, -0.1, 0.22);
  headGroup.add(cheekR);

  // 白い口元（マズル）
  const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.21, 18, 16), creamMat);
  muzzle.scale.set(1.16, 0.86, 1.02);
  muzzle.position.set(0, -0.12, 0.37);
  headGroup.add(muzzle);

  // ピンクの小さな鼻
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.056, 14, 14), pinkMat);
  nose.scale.set(1.22, 0.85, 0.9);
  nose.position.set(0, -0.05, 0.53);
  headGroup.add(nose);

  // 大きなうるうる黒い瞳＋大小2つの白いハイライト
  const eyeGeo = new THREE.SphereGeometry(0.092, 18, 18);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.22, 0.08, 0.38);
  headGroup.add(eyeL);

  const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
  eyeR.position.set(0.22, 0.08, 0.38);
  headGroup.add(eyeR);

  const hlGeoBig = new THREE.SphereGeometry(0.028, 10, 10);
  const hlGeoSmall = new THREE.SphereGeometry(0.015, 8, 8);

  const hlL1 = new THREE.Mesh(hlGeoBig, eyeHighlightMat);
  hlL1.position.set(-0.20, 0.11, 0.455);
  const hlL2 = new THREE.Mesh(hlGeoSmall, eyeHighlightMat);
  hlL2.position.set(-0.245, 0.06, 0.45);
  headGroup.add(hlL1, hlL2);

  const hlR1 = new THREE.Mesh(hlGeoBig, eyeHighlightMat);
  hlR1.position.set(0.24, 0.11, 0.455);
  const hlR2 = new THREE.Mesh(hlGeoSmall, eyeHighlightMat);
  hlR2.position.set(0.195, 0.06, 0.45);
  headGroup.add(hlR1, hlR2);

  // 丸くて可愛い耳（外側＋内側ピンク）
  const earOuterGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.052, 20);
  const earInnerGeo = new THREE.CylinderGeometry(0.098, 0.098, 0.058, 18);

  const earL = new THREE.Group();
  const earLOut = new THREE.Mesh(earOuterGeo, furMat);
  earLOut.rotation.x = Math.PI / 2;
  const earLIn = new THREE.Mesh(earInnerGeo, pinkMat);
  earLIn.rotation.x = Math.PI / 2;
  earLIn.position.z = 0.008;
  earL.add(earLOut, earLIn);
  earL.position.set(-0.31, 0.38, -0.02);
  earL.rotation.set(-0.2, -0.25, 0.35);
  headGroup.add(earL);

  const earR = new THREE.Group();
  const earROut = new THREE.Mesh(earOuterGeo, furMat);
  earROut.rotation.x = Math.PI / 2;
  const earRIn = new THREE.Mesh(earInnerGeo, pinkMat);
  earRIn.rotation.x = Math.PI / 2;
  earRIn.position.z = 0.008;
  earR.add(earROut, earRIn);
  earR.position.set(0.31, 0.38, -0.02);
  earR.rotation.set(-0.2, 0.25, -0.35);
  headGroup.add(earR);

  // ヒゲ（左右3本ずつ）
  const whiskerMat = new THREE.MeshBasicMaterial({ color: 0xfffdf8 });
  const whiskerGeo = new THREE.CylinderGeometry(0.005, 0.003, 0.35, 6);
  [-1, 1].forEach(side => {
    [-0.04, 0.0, 0.04].forEach((yOff, idx) => {
      const w = new THREE.Mesh(whiskerGeo, whiskerMat);
      w.position.set(side * 0.34, -0.09 + yOff, 0.37);
      w.rotation.z = side * (Math.PI / 2 - 0.15 + idx * 0.12);
      w.rotation.y = side * -0.25;
      headGroup.add(w);
    });
  });

  // 進化アクセサリーグループ
  const accessoryGroup = new THREE.Group();
  accessoryGroup.position.set(0, 0.46, 0.05);
  headGroup.add(accessoryGroup);

  // ちょこんとした白い尻尾
  const tail = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 14), creamMat);
  tail.position.set(0, 0.42, -0.83);
  root.add(tail);

  // 4本の小さなピンクの手足
  const pawGeo = new THREE.SphereGeometry(0.12, 16, 14);
  pawGeo.scale(0.95, 0.65, 1.35);

  const pawFL = new THREE.Mesh(pawGeo, pinkMat);
  pawFL.position.set(-0.28, 0.12, 0.36);
  root.add(pawFL);

  const pawFR = new THREE.Mesh(pawGeo, pinkMat);
  pawFR.position.set(0.28, 0.12, 0.36);
  root.add(pawFR);

  const pawBL = new THREE.Mesh(pawGeo, pinkMat);
  pawBL.position.set(-0.32, 0.12, -0.42);
  root.add(pawBL);

  const pawBR = new THREE.Mesh(pawGeo, pinkMat);
  pawBR.position.set(0.32, 0.12, -0.42);
  root.add(pawBR);

  // 食べ物メッシュ（ごはん時に手元に現れるひまわりの種）
  const foodProp = new THREE.Mesh(
    new THREE.SphereGeometry(0.13, 12, 12),
    new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.45 })
  );
  foodProp.scale.set(0.7, 1.3, 0.6);
  foodProp.position.set(0, 0.36, 0.66);
  foodProp.visible = false;
  root.add(foodProp);

  // なでられハートの浮遊アイコン
  const heartProp = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0xff6b81 })
  );
  heartProp.scale.set(1.2, 1.0, 0.5);
  heartProp.position.set(0, 1.48, 0.45);
  heartProp.visible = false;
  root.add(heartProp);

  return {
    root,
    bodyMesh,
    headGroup,
    cheekL,
    cheekR,
    eyeL,
    eyeR,
    earL,
    earR,
    pawFL,
    pawFR,
    pawBL,
    pawBR,
    foodProp,
    heartProp,
    accessoryGroup
  };
}

function updateHamster3DAccessories(hamsterObj, level) {
  if (!hamsterObj || !hamsterObj.accessoryGroup) return;
  const grp = hamsterObj.accessoryGroup;
  while (grp.children.length > 0) grp.remove(grp.children[0]);

  const capped = Math.min(level || 1, 100);
  const tier = Math.floor(capped / 5);

  if (tier >= 15) {
    const crown = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.14, 0.16, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd43b, metalness: 0.4, roughness: 0.3 })
    );
    crown.position.y = 0.06;
    grp.add(crown);
  } else if (tier >= 3) {
    const ribMat = new THREE.MeshStandardMaterial({ color: 0xff6b81, roughness: 0.5 });
    const leftWing = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.18, 10), ribMat);
    leftWing.rotation.z = -Math.PI / 2;
    leftWing.position.set(-0.1, 0.04, 0);
    const rightWing = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.18, 10), ribMat);
    rightWing.rotation.z = Math.PI / 2;
    rightWing.position.set(0.1, 0.04, 0);
    grp.add(leftWing, rightWing);
  } else if (tier >= 1) {
    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.015, 0.015, 0.14, 6),
      new THREE.MeshStandardMaterial({ color: 0x2b8a3e })
    );
    stem.position.y = 0.05;
    const leaf = new THREE.Mesh(
      new THREE.SphereGeometry(0.08, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x51cf66 })
    );
    leaf.scale.set(1.5, 0.3, 0.8);
    leaf.position.set(0.08, 0.12, 0);
    grp.add(stem, leaf);
  }
}

function buildWoodenRoomScene(scene, isFullRoom) {
  const season = getCurrentSeasonInfo();
  const floorTex = createWoodTexture('#deb887', 'rgba(139, 90, 43, 0.25)');
  floorTex.repeat.set(3, 3);
  const wallTex = createWoodTexture('#f5deb3', 'rgba(160, 110, 60, 0.16)');
  wallTex.repeat.set(3, 2);

  // 木の床
  const floor = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 0.2, 6.2),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.8 })
  );
  floor.position.set(0, -0.1, 0);
  floor.receiveShadow = true;
  scene.add(floor);

  if (!isFullRoom) {
    const backWall = new THREE.Mesh(
      new THREE.BoxGeometry(7.2, 4.5, 0.2),
      new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 })
    );
    backWall.position.set(0, 2.1, -2.2);
    backWall.receiveShadow = true;
    scene.add(backWall);
    return {
      wheelGroup: null,
      housePos: new THREE.Vector3(0, 0, 0),
      wheelPos: new THREE.Vector3(0, 0, 0),
      bowlPos: new THREE.Vector3(0, 0, 0),
      waterPos: new THREE.Vector3(0, 0, 0)
    };
  }

  // 奥の木壁と左の木壁
  const backWall = new THREE.Mesh(
    new THREE.BoxGeometry(7.2, 4.2, 0.2),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 })
  );
  backWall.position.set(0, 2.0, -2.6);
  backWall.receiveShadow = true;
  scene.add(backWall);

  const leftWall = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 4.2, 6.2),
    new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.85 })
  );
  leftWall.position.set(-3.5, 2.0, 0);
  leftWall.receiveShadow = true;
  scene.add(leftWall);

  // 季節の窓（春夏秋冬の景色が連動）
  const windowFrame = new THREE.Mesh(
    new THREE.BoxGeometry(1.75, 1.35, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.7 })
  );
  windowFrame.position.set(-0.4, 2.25, -2.48);
  scene.add(windowFrame);

  const windowGlass = new THREE.Mesh(
    new THREE.PlaneGeometry(1.48, 1.08),
    new THREE.MeshBasicMaterial({ color: season.lightColor })
  );
  windowGlass.position.set(-0.4, 2.25, -2.41);
  scene.add(windowGlass);

  // 季節の飾りオブジェクト（春：桜／夏：観葉植物／秋：紅葉・どんぐり／冬：雪だるま）
  const seasonDecor = new THREE.Group();
  seasonDecor.position.set(2.4, 0, -1.8);
  if (season.key === 'spring') {
    for (let i = 0; i < 7; i++) {
      const petal = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 10, 8),
        new THREE.MeshStandardMaterial({ color: 0xffb7c5 })
      );
      petal.scale.set(1.2, 0.4, 1.0);
      petal.position.set(Math.cos(i) * 0.28, 0.85 + Math.sin(i * 2) * 0.15, Math.sin(i) * 0.25);
      seasonDecor.add(petal);
    }
  } else if (season.key === 'autumn') {
    for (let i = 0; i < 5; i++) {
      const leaf = new THREE.Mesh(
        new THREE.SphereGeometry(0.12, 10, 8),
        new THREE.MeshStandardMaterial({ color: i % 2 === 0 ? 0xe8590c : 0xf59f00 })
      );
      leaf.scale.set(1.3, 0.3, 1.0);
      leaf.position.set((i - 2) * 0.18, 0.04, (i % 2) * 0.22);
      seasonDecor.add(leaf);
    }
  } else if (season.key === 'winter') {
    const snowBottom = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    snowBottom.position.y = 0.22;
    const snowTop = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 12), new THREE.MeshStandardMaterial({ color: 0xffffff }));
    snowTop.position.y = 0.52;
    seasonDecor.add(snowBottom, snowTop);
  }
  scene.add(seasonDecor);

  // 緑の観葉植物（鉢植え）
  const pot = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.24, 0.42, 16),
    new THREE.MeshStandardMaterial({ color: 0xc96a3b, roughness: 0.75 })
  );
  pot.position.set(2.45, 0.21, -1.85);
  pot.castShadow = true;
  scene.add(pot);

  const leafMat = new THREE.MeshStandardMaterial({ color: 0x37b24d, roughness: 0.65 });
  for (let i = 0; i < 6; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), leafMat);
    leaf.scale.set(0.7, 1.5, 0.35);
    const angle = (i / 6) * Math.PI * 2;
    leaf.position.set(2.45 + Math.cos(angle) * 0.16, 0.56, -1.85 + Math.sin(angle) * 0.16);
    leaf.rotation.z = Math.cos(angle) * 0.45;
    leaf.rotation.x = Math.sin(angle) * 0.45;
    scene.add(leaf);
  }

  // 木製ハウス（巣箱）左奥に配置
  const housePos = new THREE.Vector3(-2.1, 0, -1.35);
  const houseGroup = new THREE.Group();
  houseGroup.position.copy(housePos);
  const woodHouseMat = new THREE.MeshStandardMaterial({ color: 0xc68b53, roughness: 0.78 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9c6231, roughness: 0.75 });

  const houseBox = new THREE.Mesh(new THREE.BoxGeometry(1.35, 1.05, 1.25), woodHouseMat);
  houseBox.position.y = 0.525;
  houseBox.castShadow = true;
  houseBox.receiveShadow = true;
  houseGroup.add(houseBox);

  const roof = new THREE.Mesh(new THREE.ConeGeometry(1.08, 0.62, 4), roofMat);
  roof.position.y = 1.35;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  houseGroup.add(roof);

  const doorway = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.34, 0.08, 18),
    new THREE.MeshBasicMaterial({ color: 0x3b2313 })
  );
  doorway.rotation.x = Math.PI / 2;
  doorway.position.set(0, 0.36, 0.62);
  houseGroup.add(doorway);
  scene.add(houseGroup);

  // 大きな木製回し車（右奥に配置・ハムスターの走りと完全連動）
  const wheelPos = new THREE.Vector3(1.55, 0, -0.55);
  const wheelContainer = new THREE.Group();
  wheelContainer.position.copy(wheelPos);

  const standMat = new THREE.MeshStandardMaterial({ color: 0x8b5a2b, roughness: 0.75 });
  const standBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 1.2), standMat);
  standBase.position.set(0.35, 0.06, 0);
  wheelContainer.add(standBase);

  const standPost = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.45, 0.18), standMat);
  standPost.position.set(0.55, 0.75, 0);
  wheelContainer.add(standPost);

  const wheelGroup = new THREE.Group();
  wheelGroup.position.set(0, 1.28, 0);

  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe3a869, roughness: 0.65 });
  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(1.16, 1.16, 0.76, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xd99b52, roughness: 0.7, side: THREE.DoubleSide })
  );
  rim.rotation.z = Math.PI / 2;
  wheelGroup.add(rim);

  const backPlate = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.16, 0.06, 32), rimMat);
  backPlate.rotation.z = Math.PI / 2;
  backPlate.position.x = 0.36;
  wheelGroup.add(backPlate);

  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    const rung = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.04, 0.04), standMat);
    rung.position.set(0, Math.cos(ang) * 1.12, Math.sin(ang) * 1.12);
    wheelGroup.add(rung);
  }

  wheelContainer.add(wheelGroup);
  scene.add(wheelContainer);

  // エサ入れ（手前左）と水飲み器（左壁際）
  const bowlPos = new THREE.Vector3(-1.35, 0, 1.15);
  const bowl = new THREE.Mesh(
    new THREE.CylinderGeometry(0.34, 0.28, 0.16, 20),
    new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.4 })
  );
  bowl.position.set(bowlPos.x, 0.08, bowlPos.z);
  scene.add(bowl);

  const seedsPile = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 14, 10),
    new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.8 })
  );
  seedsPile.scale.set(1, 0.35, 1);
  seedsPile.position.set(bowlPos.x, 0.14, bowlPos.z);
  scene.add(seedsPile);

  const waterPos = new THREE.Vector3(-3.0, 0, 0.4);
  const bottle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.16, 0.65, 16),
    new THREE.MeshPhysicalMaterial({ color: 0xd0ebff, transparent: true, opacity: 0.78, roughness: 0.1 })
  );
  bottle.position.set(-3.15, 0.95, 0.4);
  scene.add(bottle);

  const nozzle = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8),
    new THREE.MeshStandardMaterial({ color: 0xadb5bd, metalness: 0.6, roughness: 0.2 })
  );
  nozzle.position.set(-3.02, 0.56, 0.4);
  nozzle.rotation.z = -0.45;
  scene.add(nozzle);

  return {
    wheelGroup,
    housePos,
    wheelPos,
    bowlPos,
    waterPos
  };
}

function initOrUpdate3DHamsterViewport(containerId, options = {}) {
  const container = document.getElementById(containerId);
  if (!container || typeof THREE === 'undefined') return;

  const isFullRoom = Boolean(options.isFullRoom);
  const level = options.level || 1;
  const mood = options.mood || 'normal';

  let inst = hamster3DInstances[containerId];

  if (!inst) {
    container.innerHTML = '';
    const width = container.clientWidth || (isFullRoom ? 380 : 120);
    const height = container.clientHeight || (isFullRoom ? 235 : 120);

    const scene = new THREE.Scene();
    const season = getCurrentSeasonInfo();
    scene.background = new THREE.Color(season.lightColor);

    const camera = new THREE.PerspectiveCamera(isFullRoom ? 40 : 33, width / height, 0.1, 50);
    if (isFullRoom) {
      camera.position.set(0.1, 2.75, 4.65);
      camera.lookAt(0, 0.65, -0.35);
    } else {
      camera.position.set(0, 1.15, 2.52);
      camera.lookAt(0, 0.62, 0.1);
    }

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.domElement.className = 'hamster-3d-canvas';
    container.appendChild(renderer.domElement);

    const hemiLight = new THREE.HemisphereLight(0xfffaf0, 0xd4a373, 0.96);
    scene.add(hemiLight);

    const dirLight = new THREE.DirectionalLight(0xfff3d6, 0.88);
    dirLight.position.set(3.5, 6.0, 4.5);
    dirLight.castShadow = true;
    scene.add(dirLight);

    const roomData = buildWoodenRoomScene(scene, isFullRoom);
    const furMaps = createFurMaps();
    const hamster = buildRealistic3DHamster(furMaps);
    scene.add(hamster.root);

    if (!isFullRoom) {
      hamster.root.position.set(0, 0, 0.15);
      hamster.root.rotation.y = 0.22;
    } else {
      hamster.root.position.set(-0.2, 0, 0.4);
    }

    inst = {
      container,
      scene,
      camera,
      renderer,
      hamster,
      roomData,
      isFullRoom,
      mood,
      level,
      aiState: 'walk',
      aiTimer: 4.5,
      targetPos: new THREE.Vector3(0.3, 0, 0.6),
      pettedTimer: 0,
      eatTimer: 0,
      lastTime: performance.now()
    };

    if (isFullRoom) {
      const handlePetTouch = () => {
        inst.aiState = 'petted';
        inst.pettedTimer = 2.8;
        const stateBadge = document.getElementById('pet-action-state');
        if (stateBadge) stateBadge.textContent = '💕 なでられてウットリ中';

        updateMyPetData(p => {
          p.love = Math.min(100, (p.love || 0) + 1);
        });
        const loveEl = document.getElementById('pet-love');
        const bundle = getMyPatientBundle();
        if (loveEl && bundle) loveEl.textContent = bundle.pet.love || 0;
      };

      renderer.domElement.addEventListener('pointerdown', handlePetTouch);
      renderer.domElement.addEventListener('pointermove', (e) => {
        if (e.buttons > 0) handlePetTouch();
      });
    }

    hamster3DInstances[containerId] = inst;

    const animate = (now) => {
      requestAnimationFrame(animate);

      if (container.offsetParent === null) {
        inst.lastTime = now;
        return;
      }

      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w > 0 && h > 0 && (renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio()))) {
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }

      const dt = Math.min((now - inst.lastTime) / 1000, 0.05);
      inst.lastTime = now;
      const t = now / 1000;

      updateHamster3DAnimation(inst, t, dt);
      renderer.render(scene, camera);
    };

    requestAnimationFrame(animate);
  }

  inst.mood = mood;
  inst.level = level;
  updateHamster3DAccessories(inst.hamster, level);

  if (!isFullRoom) {
    const sc = 0.92 + Math.min(level, 100) * 0.002;
    inst.hamster.root.scale.set(sc, sc, sc);
  } else {
    const sc = 0.85 + Math.min(level, 100) * 0.0025;
    inst.hamster.root.scale.set(sc, sc, sc);
    if (mood === 'eating') {
      inst.aiState = 'eat';
      inst.eatTimer = 4.2;
    }
  }
}

function updateHamster3DAnimation(inst, t, dt) {
  const h = inst.hamster;
  const stateBadge = document.getElementById('pet-action-state');

  const breathe = 1 + Math.sin(t * 3.5) * 0.025;
  h.bodyMesh.scale.set(1.02 * breathe, 0.93 * breathe, 1.24);

  if (!inst.isFullRoom) {
    h.foodProp.visible = false;
    h.heartProp.visible = false;
    h.headGroup.rotation.y = Math.sin(t * 1.8) * 0.24;
    h.headGroup.rotation.z = Math.sin(t * 2.2) * 0.08;
    h.earL.rotation.z = 0.35 + Math.sin(t * 4) * 0.06;
    h.earR.rotation.z = -0.35 - Math.sin(t * 4) * 0.06;
    h.eyeL.scale.y = inst.mood === 'wink' ? 0.25 : 1.0;
    h.eyeR.scale.y = 1.0;
    h.root.position.y = Math.abs(Math.sin(t * 2.8)) * 0.04;
    return;
  }

  // 1. なでられ中
  if (inst.pettedTimer > 0) {
    inst.pettedTimer -= dt;
    h.foodProp.visible = false;
    h.heartProp.visible = true;
    h.heartProp.position.y = 1.48 + Math.sin(t * 6) * 0.08;
    h.eyeL.scale.y = 0.22;
    h.eyeR.scale.y = 0.22;
    h.headGroup.rotation.z = Math.sin(t * 7) * 0.16;
    h.headGroup.rotation.x = -0.18;
    h.bodyMesh.scale.set(1.08, 0.84, 1.28);
    if (inst.pettedTimer <= 0) {
      h.heartProp.visible = false;
      inst.aiState = 'walk';
      inst.aiTimer = 3.5;
    }
    return;
  }

  h.heartProp.visible = false;

  // 2. ごはんモグモグ中
  if (inst.eatTimer > 0) {
    inst.eatTimer -= dt;
    if (stateBadge) stateBadge.textContent = '🌻 ほっぺを膨らませてモグモグ中';
    const target = inst.roomData.bowlPos;
    const dx = target.x - h.root.position.x;
    const dz = target.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.45) {
      h.root.position.x += (dx / dist) * dt * 1.4;
      h.root.position.z += (dz / dist) * dt * 1.4;
      h.root.rotation.y = Math.atan2(dx, dz);
      animatePawsWalk(h, t * 14);
    } else {
      h.foodProp.visible = true;
      h.eyeL.scale.y = 0.35;
      h.eyeR.scale.y = 0.35;
      const chew = 1.18 + Math.sin(t * 18) * 0.14;
      h.cheekL.scale.set(chew, 1.02, 1.05);
      h.cheekR.scale.set(chew, 1.02, 1.05);
      h.headGroup.rotation.x = 0.22 + Math.sin(t * 16) * 0.08;
      h.pawFL.position.y = 0.34 + Math.sin(t * 16) * 0.03;
      h.pawFR.position.y = 0.34 - Math.sin(t * 16) * 0.03;
    }

    if (inst.eatTimer <= 0) {
      h.foodProp.visible = false;
      h.cheekL.scale.set(1.18, 0.94, 0.98);
      h.cheekR.scale.set(1.18, 0.94, 0.98);
      h.pawFL.position.y = 0.12;
      h.pawFR.position.y = 0.12;
      inst.aiState = 'walk';
      inst.aiTimer = 4.0;
    }
    return;
  }

  h.foodProp.visible = false;
  h.eyeL.scale.y = 1.0;
  h.eyeR.scale.y = 1.0;

  // 自律行動タイマーの切り替え（歩く → 回し車で走る → 水を飲む → 毛づくろい → 巣箱で眠る）
  inst.aiTimer -= dt;
  if (inst.aiTimer <= 0) {
    const states = ['walk', 'wheel', 'drink', 'groom', 'sleep'];
    const next = states[Math.floor(Math.random() * states.length)];
    inst.aiState = next;
    if (next === 'wheel') {
      inst.aiTimer = 7.5;
    } else if (next === 'sleep') {
      inst.aiTimer = 6.0;
    } else if (next === 'drink') {
      inst.aiTimer = 4.8;
    } else if (next === 'groom') {
      inst.aiTimer = 4.0;
    } else {
      inst.aiTimer = 5.5;
      inst.targetPos.set((Math.random() - 0.5) * 2.6, 0, 0.2 + Math.random() * 1.4);
    }
  }

  if (inst.aiState === 'wheel' && inst.roomData.wheelGroup) {
    const wp = inst.roomData.wheelPos;
    const runSpot = new THREE.Vector3(wp.x - 0.05, 0.22, wp.z);
    const dx = runSpot.x - h.root.position.x;
    const dz = runSpot.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.25) {
      if (stateBadge) stateBadge.textContent = '🏃 回し車へ向かっています';
      h.root.position.x += (dx / dist) * dt * 1.35;
      h.root.position.z += (dz / dist) * dt * 1.35;
      h.root.rotation.y = Math.atan2(dx, dz);
      animatePawsWalk(h, t * 14);
    } else {
      if (stateBadge) stateBadge.textContent = '🎡 回し車で元気にダッシュ中！';
      h.root.position.lerp(runSpot, 0.15);
      h.root.rotation.y = 0;
      const runSpeed = 18;
      inst.roomData.wheelGroup.rotation.x += dt * 4.2;
      animatePawsWalk(h, t * runSpeed);
      h.root.position.y = 0.22 + Math.abs(Math.sin(t * runSpeed)) * 0.05;
      h.headGroup.rotation.x = -0.08;
      h.headGroup.rotation.y = Math.sin(t * 3) * 0.06;
    }
  } else if (inst.aiState === 'drink') {
    const wp = inst.roomData.waterPos;
    const drinkSpot = new THREE.Vector3(wp.x + 0.45, 0, wp.z);
    const dx = drinkSpot.x - h.root.position.x;
    const dz = drinkSpot.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.25) {
      if (stateBadge) stateBadge.textContent = '💧 水飲み器へ向かっています';
      h.root.position.x += (dx / dist) * dt * 1.1;
      h.root.position.z += (dz / dist) * dt * 1.1;
      h.root.rotation.y = Math.atan2(dx, dz);
      animatePawsWalk(h, t * 12);
    } else {
      if (stateBadge) stateBadge.textContent = '💧 お水をペロペロ飲んでいます';
      h.root.rotation.y = -Math.PI / 2;
      h.headGroup.rotation.x = -0.25 + Math.sin(t * 14) * 0.07;
    }
  } else if (inst.aiState === 'sleep') {
    const hp = inst.roomData.housePos;
    const sleepSpot = new THREE.Vector3(hp.x + 0.25, 0, hp.z + 1.05);
    const dx = sleepSpot.x - h.root.position.x;
    const dz = sleepSpot.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.25) {
      if (stateBadge) stateBadge.textContent = '💤 巣箱の近くへ移動中…';
      h.root.position.x += (dx / dist) * dt * 0.9;
      h.root.position.z += (dz / dist) * dt * 0.9;
      h.root.rotation.y = Math.atan2(dx, dz);
      animatePawsWalk(h, t * 10);
    } else {
      if (stateBadge) stateBadge.textContent = '💤 スヤスヤお昼寝中…';
      h.root.position.y = 0;
      h.eyeL.scale.y = 0.14;
      h.eyeR.scale.y = 0.14;
      h.headGroup.rotation.x = 0.28 + Math.sin(t * 2) * 0.04;
      h.headGroup.rotation.z = 0.14;
    }
  } else if (inst.aiState === 'groom') {
    if (stateBadge) stateBadge.textContent = '✨ ふわふわ毛づくろい中';
    h.root.position.y = 0;
    h.headGroup.rotation.x = 0.18 + Math.sin(t * 14) * 0.12;
    h.headGroup.rotation.y = Math.sin(t * 2.5) * 0.35;
    h.pawFL.position.y = 0.38 + Math.sin(t * 16) * 0.06;
    h.pawFR.position.y = 0.38 - Math.sin(t * 16) * 0.06;
  } else {
    if (stateBadge) stateBadge.textContent = '🐾 木のお部屋をお散歩中';
    h.pawFL.position.y = 0.12;
    h.pawFR.position.y = 0.12;
    const dx = inst.targetPos.x - h.root.position.x;
    const dz = inst.targetPos.z - h.root.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.15) {
      h.root.position.x += (dx / dist) * dt * 0.95;
      h.root.position.z += (dz / dist) * dt * 0.95;
      h.root.rotation.y = Math.atan2(dx, dz);
      animatePawsWalk(h, t * 12);
      h.root.position.y = Math.abs(Math.sin(t * 12)) * 0.03;
      h.headGroup.rotation.x = 0;
      h.headGroup.rotation.y = Math.sin(t * 3) * 0.15;
    } else {
      h.root.position.y = 0;
      h.headGroup.rotation.y = Math.sin(t * 2.2) * 0.42;
    }
  }
}

function animatePawsWalk(h, phase) {
  h.pawFL.position.z = 0.36 + Math.sin(phase) * 0.12;
  h.pawFR.position.z = 0.36 - Math.sin(phase) * 0.12;
  h.pawBL.position.z = -0.42 - Math.sin(phase) * 0.12;
  h.pawBR.position.z = -0.42 + Math.sin(phase) * 0.12;
}

let petTempMood = null;
let petMoodTimer = null;
let activeQrScanner = null;
let activeQrWrapId = null;

let calcState = {
  selectedOp: '+',
  selectedDiff: 'easy',
  currentQuestion: { a: 0, b: 0, ans: 0 },
  questionIndex: 0,
  correctCount: 0,
  earnedCoins: 0,
  isChecking: false
};

let calendarState = {
  currentDate: new Date(),
  selectedDateStr: getTodayStr()
};

let homeCalState = {
  currentDate: new Date(),
  selectedDateStr: getTodayStr()
};

document.addEventListener('DOMContentLoaded', () => {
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
    } catch (e) {
      console.warn('URL連携コード読み込みエラー:', e);
    }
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

window.addEventListener('storage', (e) => {
  if (e.key === SHARED_STORAGE_KEY && getLockedPatientId()) {
    refreshAllMyViews();
  }
});

window.addEventListener('focus', () => {
  if (getLockedPatientId()) {
    renderPatientData();
    checkScheduledAlarms();
  }
});

/* ===================================================
   カメラQRコード読み取り共通制御
=================================================== */
function stopPatientQrScanner() {
  if (activeQrScanner) {
    const scannerRef = activeQrScanner;
    activeQrScanner = null;
    try {
      if (scannerRef.isScanning) {
        scannerRef.stop().then(() => scannerRef.clear()).catch(() => {});
      } else {
        scannerRef.clear();
      }
    } catch (e) {}
  }
  if (activeQrWrapId) {
    const wrap = document.getElementById(activeQrWrapId);
    if (wrap) wrap.classList.add('hidden');
    activeQrWrapId = null;
  }
}

function startPatientQrScanner(readerElemId, wrapElemId, onDecodedSuccess) {
  if (typeof Html5Qrcode === 'undefined') {
    alert('QRコードカメラ機能を読み込み中です。少し待ってからもう一度押してください。');
    return;
  }

  stopPatientQrScanner();

  const wrap = document.getElementById(wrapElemId);
  if (wrap) wrap.classList.remove('hidden');
  activeQrWrapId = wrapElemId;

  const scanner = new Html5Qrcode(readerElemId);
  activeQrScanner = scanner;

  scanner.start(
    { facingMode: 'environment' },
    { fps: 10 },
    (decodedText) => {
      stopPatientQrScanner();
      onDecodedSuccess(decodedText);
    },
    () => {}
  ).catch(err => {
    stopPatientQrScanner();
    alert('カメラを起動できませんでした。ブラウザのカメラ許可を確認してください。\n(' + err + ')');
  });
}

function applySyncedQrData(rawText) {
  const imported = decodePatientSyncCode(rawText);
  if (!imported || !imported.id || !imported.name) {
    throw new Error('患者データが含まれていません');
  }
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
          if (errorEl) {
            errorEl.textContent = '薬剤師画面の患者連携QRコードを読み取ってください。';
            errorEl.classList.remove('hidden');
          }
        }
      });
    });
  }

  if (qrStopBtn) {
    qrStopBtn.addEventListener('click', stopPatientQrScanner);
  }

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
        errorEl.textContent = '連携コードが正しくありません。上の「カメラでQRコードを読み取る」をお試しください。';
        errorEl.classList.remove('hidden');
        return;
      }
    } else {
      matchedPatient = findPatientById(entered);
    }

    if (!matchedPatient) {
      errorEl.textContent = `別のスマホで登録した患者さんは、上の「📷 カメラでQRコードを読み取る」で薬剤師画面のQRを映してください。`;
      errorEl.classList.remove('hidden');
      return;
    }

    errorEl.classList.add('hidden');
    lockPatientId(matchedPatient.id);
    refreshAllMyViews();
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

  const closeModalAndCamera = ()
