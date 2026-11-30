import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js';
import {
  getAnalytics, isSupported as isAnalyticsSupported
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-analytics.js';
import {
  collection, doc, getDoc, getDocs, initializeFirestore, limit, onSnapshot,
  orderBy, persistentLocalCache, persistentMultipleTabManager, query,
  serverTimestamp, setDoc, where, writeBatch
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';
import {
  browserLocalPersistence, initializeAuth, onAuthStateChanged,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js';

/* ---------- Navigasi ---------- */
const navBtns = [...document.querySelectorAll('#mainNav button')];
// Status guru ditentukan oleh dokumen teachers/{uid} di Firestore.
// Pendaftaran guru membuat dokumen tersebut melalui Firebase setelah autentikasi berhasil.
let isTeacherFlag = false;
let teacherStatusPromise = null;
const currentIsTeacher = () => isTeacherFlag;
async function refreshTeacherStatus(user) {
  isTeacherFlag = false;
  if (!user || !db) return;
  const uid = user.uid;
  let result = false;
  try {
    const snap = await getDoc(doc(db, 'teachers', uid));
    result = snap.exists();
  } catch (e) { console.warn('Gagal memeriksa status guru:', e?.code || e); }
  if (auth?.currentUser?.uid === uid) isTeacherFlag = result; // abaikan jika akun sudah berganti
}
let teacherAuthorized = false;
let pendingStudentSection = null;

function goto(sec) {
  if (sec === 'gim' && !(studentIdentity && studentIdentity.name)) {
    pendingStudentSection = sec;
    openStudentLogin();
    return;
  }
  if (sec === 'dashboard') {
    if (!auth?.currentUser) {
      pendingStudentSection = sec; // setelah login, otomatis lanjut ke dashboard
      openStudentLogin('Login dengan akun guru untuk membuka Dashboard Guru.');
      return;
    }
    if (teacherStatusPromise) { // status guru masih diperiksa -> tunggu, lalu coba lagi
      teacherStatusPromise.then(() => goto('dashboard'));
      return;
    }
    if (!currentIsTeacher()) {
      alert('Akun ini belum terdaftar sebagai guru.\n\nUID akun Anda:\n' + auth.currentUser.uid +
            '\n\nKirim UID ini ke admin agar ditambahkan di koleksi "teachers", atau keluar lalu login dengan akun guru.');
      return;
    }
    teacherAuthorized = true;
  }
  if (sec !== 'dashboard') {
    teacherAuthorized = false;
    cleanupDashboardListeners(); // Putus listener jika guru meninggalkan dashboard
  }
  document.querySelectorAll('section').forEach(s => s.classList.remove('active'));
  document.getElementById(sec).classList.add('active');
  navBtns.forEach(b => b.classList.toggle('active', b.dataset.sec === sec));
  window.scrollTo({ top: 0, behavior: 'smooth' });
  
  if (sec === 'dashboard') {
    registerSmartDashboardListeners(); // Aktifkan listener hanya saat dashboard dibuka
    renderDashboard();
  }
}
navBtns.forEach(b => b.dataset.sec && b.addEventListener('click', () => goto(b.dataset.sec)));
document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => goto(b.dataset.goto)));

/* ---------- Firebase (Firestore) ---------- */
const firebaseConfig = {
  apiKey: "AIzaSyDOwm9lWi-uawFNyFY_WQWgK1GfexKDMFY",
  authDomain: "match-num.firebaseapp.com",
  projectId: "match-num",
  storageBucket: "match-num.firebasestorage.app",
  messagingSenderId: "223259986212",
  appId: "1:223259986212:web:a8ba8689c54692cd81cbb1",
  measurementId: "G-R39EHXG2S3"
};
let db = null, auth = null, app = null, analytics = null, fbReady = false;

try {
  app = initializeApp(firebaseConfig);
  db = initializeFirestore(app, {
    experimentalForceLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
  auth = initializeAuth(app, { persistence: browserLocalPersistence });
  fbReady = true;
} catch (e) { console.error('Firebase gagal diinisialisasi.', e); }

if (app) {
  isAnalyticsSupported().then(supported => {
    if (supported) analytics = getAnalytics(app);
  }).catch(() => {});
}

function setSyncStatus(state, customMsg = '') {
  const el = document.getElementById('syncStatus');
  if (!el) return;
  if (state === 'ok') { el.style.color = '#8AC542'; el.title = customMsg || 'Tersambung ke Firebase - data realtime aktif'; }
  else if (state === 'warn') { el.style.color = '#F2A93B'; el.title = customMsg || 'Antrean lokal aktif - menunggu sinkronisasi'; }
  else if (state === 'error') { el.style.color = '#E76F51'; el.title = customMsg || 'Gagal tersambung ke Firebase'; }
  else { el.style.color = '#cfd2ea'; el.title = 'Menyambungkan ke Firebase...'; }
}

/* ---------- Identitas siswa ---------- */
let studentIdentity = null;
const studentLoginOverlay = document.getElementById('studentLoginOverlay');
const studentLoginForm = document.getElementById('studentLoginForm');
let studentAuthMode = 'login';
let teacherLoginAttempt = false;
let teacherStudentMode = false;

function updateStudentNav() {
  const loggedIn = Boolean(studentIdentity && studentIdentity.name);
  document.getElementById('activeStudentName').textContent = loggedIn
    ? `${currentIsTeacher() && !teacherStudentMode ? 'Guru' : 'Siswa'}: ${studentIdentity.name}`
    : 'Belum login';
  document.getElementById('studentLoginButton').hidden = loggedIn;
  document.getElementById('studentRegisterButton').hidden = loggedIn;
  document.getElementById('teacherLoginButton').hidden = loggedIn;
  document.getElementById('teacherRegisterButton').hidden = loggedIn;
  const teacherStudentModeButton = document.getElementById('teacherStudentModeButton');
  teacherStudentModeButton.hidden = !loggedIn || !currentIsTeacher();
  teacherStudentModeButton.textContent = teacherStudentMode ? 'Kembali ke Mode Guru' : 'Gunakan sebagai Siswa';
  document.getElementById('studentLogoutButton').hidden = !loggedIn;
}

function setStudentAuthMode(mode) {
  studentAuthMode = mode;
  const registering = mode === 'register' || mode === 'register-teacher';
  const teacherMode = mode === 'login-teacher' || mode === 'register-teacher';
  document.getElementById('studentLoginTitle').textContent =
    mode === 'register-teacher' ? 'Daftar Akun Guru'
      : mode === 'login-teacher' ? 'Login Guru'
        : registering ? 'Daftar Akun Siswa'
          : 'Login Siswa';
  document.getElementById('studentLoginDescription').textContent =
    mode === 'register-teacher'
      ? 'Buat akun guru baru. Akun akan didaftarkan ke Dashboard Diagnostik.'
      : mode === 'login-teacher'
        ? 'Masuk sebagai guru untuk mengelola Dashboard Diagnostik.'
        : registering
          ? 'Buat akun baru untuk mulai belajar. Gunakan email yang aktif.'
          : 'Masuk dengan akun Email/Password Firebase.';
  document.getElementById('studentNameField').hidden = !registering;
  document.getElementById('studentDisplayName').required = registering;
  document.getElementById('studentConfirmPasswordField').hidden = !registering;
  document.getElementById('studentConfirmPassword').required = registering;
  document.getElementById('studentCredential').autocomplete = registering ? 'new-password' : 'current-password';
  document.getElementById('studentSubmitButton').textContent = registering ? 'Buat Akun' : 'Masuk';
  document.getElementById('toggleStudentAuthMode').textContent = registering
    ? (teacherMode ? 'Sudah punya akun guru? Login' : 'Sudah punya akun? Login')
    : (teacherMode ? 'Belum punya akun guru? Daftar' : 'Belum punya akun? Daftar');
  document.getElementById('toggleStudentAuthMode').hidden = false;
  document.getElementById('studentLoginError').textContent = '';
}

function openStudentLogin(message) {
  setStudentAuthMode('login');
  if (typeof message === 'string') document.getElementById('studentLoginDescription').textContent = message;
  studentLoginOverlay.classList.add('show');
  document.getElementById('studentEmail').focus();
}
function openStudentRegistration() { setStudentAuthMode('register'); studentLoginOverlay.classList.add('show'); document.getElementById('studentDisplayName').focus(); }
function openTeacherLogin() { teacherLoginAttempt = true; setStudentAuthMode('login-teacher'); studentLoginOverlay.classList.add('show'); document.getElementById('studentEmail').focus(); }
function openTeacherRegistration() { teacherLoginAttempt = false; setStudentAuthMode('register-teacher'); studentLoginOverlay.classList.add('show'); document.getElementById('studentDisplayName').focus(); }
function closeStudentLogin() { teacherLoginAttempt = false; studentLoginOverlay.classList.remove('show'); studentLoginForm.reset(); setStudentAuthMode('login'); }

document.getElementById('studentLoginButton').addEventListener('click', openStudentLogin);
document.getElementById('studentRegisterButton').addEventListener('click', openStudentRegistration);
document.getElementById('teacherLoginButton').addEventListener('click', openTeacherLogin);
document.getElementById('teacherRegisterButton').addEventListener('click', openTeacherRegistration);
document.getElementById('cancelStudentLogin').addEventListener('click', closeStudentLogin);
document.getElementById('toggleStudentAuthMode').addEventListener('click', () => {
  if (studentAuthMode === 'login') setStudentAuthMode('register');
  else if (studentAuthMode === 'register') setStudentAuthMode('login');
  else if (studentAuthMode === 'login-teacher') setStudentAuthMode('register-teacher');
  else setStudentAuthMode('login-teacher');
});
document.getElementById('teacherStudentModeButton').addEventListener('click', () => {
  teacherStudentMode = !teacherStudentMode;
  updateStudentNav();
  goto(teacherStudentMode ? 'gim' : 'dashboard');
});
document.getElementById('studentLogoutButton').addEventListener('click', async () => {
  if (!auth) return;
  try { await signOut(auth); } catch (e) { alert('Gagal keluar. Silakan coba lagi.'); }
});

studentLoginForm.addEventListener('submit', async event => {
  event.preventDefault();
  const email = document.getElementById('studentEmail').value.trim();
  const credential = document.getElementById('studentCredential').value;
  const name = document.getElementById('studentDisplayName').value.trim();
  const errorEl = document.getElementById('studentLoginError');
  if (!email || !credential) { errorEl.textContent = 'Email dan kata sandi wajib diisi.'; return; }
  if (!auth) { errorEl.textContent = 'Firebase Authentication belum siap.'; return; }
  const isRegistration = studentAuthMode === 'register' || studentAuthMode === 'register-teacher';
  if (isRegistration) {
    const confirmation = document.getElementById('studentConfirmPassword').value;
    if (!name) { errorEl.textContent = 'Nama lengkap wajib diisi.'; return; }
    if (credential.length < 6) { errorEl.textContent = 'Kata sandi minimal 6 karakter.'; return; }
    if (credential !== confirmation) { errorEl.textContent = 'Konfirmasi kata sandi tidak cocok.'; return; }
  }
  errorEl.textContent = '';
  try {
    if (studentAuthMode === 'register-teacher') {
      const { user } = await createUserWithEmailAndPassword(auth, email, credential);
      await updateProfile(user, { displayName: name });
      try {
        await setDoc(doc(db, 'teachers', user.uid), {
          uid: user.uid,
          name,
          email,
          role: 'teacher',
          createdAt: serverTimestamp()
        });
      } catch (e) {
        await signOut(auth);
        throw new Error('TEACHER_DOC_FAILED:' + (e.code || e.message || 'unknown'));
      }
      isTeacherFlag = true;
      studentIdentity = { name, uid: user.uid };
      updateStudentNav();
    } else if (studentAuthMode === 'register') {
      const { user } = await createUserWithEmailAndPassword(auth, email, credential);
      await updateProfile(user, { displayName: name });
      studentIdentity = { name, uid: user.uid };
      updateStudentNav();
    } else {
      const { user } = await signInWithEmailAndPassword(auth, email, credential);
      if (studentAuthMode === 'login-teacher') {
        await refreshTeacherStatus(user);
        if (!currentIsTeacher()) {
          await signOut(auth);
          errorEl.textContent = 'Akun ini belum terdaftar sebagai guru.';
          return;
        }
      }
    }
    closeStudentLogin();
  } catch (e) {
    const messages = {
      'auth/email-already-in-use': 'Email ini sudah terdaftar. Silakan login.',
      'auth/invalid-email': 'Format email tidak valid.',
      'auth/weak-password': 'Kata sandi terlalu lemah.',
      'auth/invalid-credential': 'Email atau kata sandi salah.',
      'auth/too-many-requests': 'Batas percobaan/pendaftaran per IP tercapai. Coba lagi nanti.'
    };
    if (String(e.message || '').startsWith('TEACHER_DOC_FAILED')) {
      errorEl.textContent = 'Akun dibuat, tetapi data guru gagal disimpan. Periksa aturan akses Firebase.';
    } else {
      errorEl.textContent = messages[e.code] || 'Autentikasi gagal. Periksa koneksi internet.';
    }
  }
});

if (auth) {
  onAuthStateChanged(auth, async user => {
    if (user) {
      studentIdentity = { name: user.displayName || user.email || user.uid, uid: user.uid };
      updateStudentNav();
      teacherStatusPromise = refreshTeacherStatus(user).finally(() => { teacherStatusPromise = null; });
      await teacherStatusPromise;
      updateStudentNav(); // perbarui label Guru/Siswa
      if (pendingStudentSection) {
        const dest = pendingStudentSection;
        pendingStudentSection = null;
        goto(dest);
      }
    } else {
      studentIdentity = null;
      isTeacherFlag = false;
      teacherStudentMode = false;
      updateStudentNav();
      teacherAuthorized = false;
      // Jika sedang di Dashboard saat keluar, kembali ke beranda
      if (document.getElementById('dashboard')?.classList.contains('active')) goto('beranda');
    }
  });
} else {
  updateStudentNav();
}
function getStudentName() { return studentIdentity?.name || 'Anonim'; }

/* ---------- MODUL RESILIENSI LONJAKAN: BATCH WRITE, BACKOFF, JITTER & OUTBOX ---------- */
const FIRESTORE_COLLECTIONS = Object.freeze({
  gameStats: 'gameStats',
  quizResults: 'quizResults',
  miskonLog: 'miskonLog'
});
let gameStats = [], miskonLog = [], quizResults = [];

// --- Konfigurasi ---
const OUTBOX_KEY = 'mn_outbox';
const OUTBOX_MAX = 500;            // batas antrean lokal; data TERTUA dibuang bila melebihi
const BATCH_SIZE = 100;            // jumlah dokumen per writeBatch (maks Firestore: 500)
const BATCH_WINDOW_MS = [1000, 4000]; // jendela kumpul + jitter sebelum kirim
const BATCH_GAP_MS = [200, 600];   // jeda acak antar-batch saat antrean besar
const RECONNECT_JITTER_MS = 5000;  // jitter maksimum saat internet kembali
const COMMIT_TIMEOUT_MS = 15000;   // batas tunggu satu commit
const CIRCUIT_BASE_MS = 15000;     // circuit breaker: 15 dtk -> 30 -> 60 -> 120 -> 240 -> maks 300
const CIRCUIT_MAX_MS = 300000;
const RETRYABLE_CODES = new Set(['resource-exhausted', 'unavailable', 'deadline-exceeded', 'aborted', 'internal', 'cancelled']);

let circuitOpenUntil = 0;
let breakerFailures = 0;
let flushing = false;
let flushTimer = null;

const rand = (min, max) => min + Math.random() * (max - min);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`);
const isCircuitOpen = () => Date.now() < circuitOpenUntil;
const isRetryable = e => RETRYABLE_CODES.has(e?.code);

function withTimeout(promise, ms) {
  let t;
  const timeout = new Promise((_, reject) => {
    t = setTimeout(() => reject(Object.assign(new Error('Commit timeout'), { code: 'deadline-exceeded' })), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(t));
}

// --- Outbox (localStorage) ---
function readOutbox() {
  try {
    const list = JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]');
    return Array.isArray(list) ? list : [];
  } catch (e) { return []; }
}

function writeOutbox(list) {
  try {
    localStorage.setItem(OUTBOX_KEY, JSON.stringify(list));
  } catch (e) {
    // Penyimpanan penuh: buang separuh data tertua lalu coba lagi sekali
    try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(list.slice(Math.ceil(list.length / 2)))); }
    catch (e2) { console.error('Outbox gagal disimpan:', e2); }
  }
}

function enqueueOutbox(collectionName, payload) {
  const outbox = readOutbox();
  // id dibuat di sisi klien -> pengiriman ulang bersifat idempoten (tidak menggandakan data)
  outbox.push({ id: newId(), collectionName, payload, queuedAt: Date.now() });
  let dropped = 0;
  while (outbox.length > OUTBOX_MAX) { outbox.shift(); dropped++; }
  if (dropped) console.warn(`Outbox penuh (${OUTBOX_MAX}): ${dropped} data tertua dibuang.`);
  writeOutbox(outbox);
  return outbox.length;
}

// --- Circuit breaker dengan exponential backoff + jitter ---
function openCircuit() {
  breakerFailures += 1;
  const wait = Math.min(CIRCUIT_MAX_MS, CIRCUIT_BASE_MS * 2 ** (breakerFailures - 1));
  const total = wait + Math.random() * wait * 0.2;
  circuitOpenUntil = Date.now() + total;
  setSyncStatus('warn', `Server sibuk - mencoba lagi dalam ${Math.round(total / 1000)} detik (${readOutbox().length} data di antrean lokal)`);
  scheduleFlush(total + 250);
}

function closeCircuit() {
  breakerFailures = 0;
  circuitOpenUntil = 0;
}

// --- Penjadwal pengiriman (satu timer saja, semua data ikut satu batch) ---
function scheduleFlush(delayMs) {
  if (flushTimer) return;
  flushTimer = setTimeout(() => { flushTimer = null; flushLocalOutbox(); }, delayMs);
}

// --- Kirim satu potongan antrean memakai writeBatch ---
async function commitChunk(chunk) {
  const sent = new Set();
  const payloadOf = it => ({ ...it.payload, createdAt: serverTimestamp() });
  try {
    const batch = writeBatch(db);
    chunk.forEach(it => batch.set(doc(db, it.collectionName, it.id), payloadOf(it)));
    await withTimeout(batch.commit(), COMMIT_TIMEOUT_MS);
    chunk.forEach(it => sent.add(it.id));
    return { sent, failed: false };
  } catch (e) {
    if (isRetryable(e)) return { sent, failed: true };
    // Error permanen (mis. ditolak rules / dokumen sudah ada): kirim satu per satu
    // agar satu data bermasalah tidak menahan seluruh antrean.
    console.warn('Batch ditolak, mencoba satu per satu:', e?.code || e);
    for (const it of chunk) {
      try {
        await withTimeout(setDoc(doc(db, it.collectionName, it.id), payloadOf(it)), COMMIT_TIMEOUT_MS);
        sent.add(it.id);
      } catch (e2) {
        if (isRetryable(e2)) return { sent, failed: true };
        console.error('Data dibuang karena ditolak Firestore:', e2?.code || e2, it);
        sent.add(it.id); // keluarkan dari antrean agar tidak menyumbat
      }
    }
    return { sent, failed: false };
  }
}

async function flushLocalOutbox() {
  if (flushing || !fbReady || !navigator.onLine) return;
  if (isCircuitOpen()) { scheduleFlush(circuitOpenUntil - Date.now() + rand(250, 1250)); return; }
  if (!readOutbox().length) return;

  flushing = true;
  try {
    let first = true;
    while (true) {
      const outbox = readOutbox();
      if (!outbox.length) break;

      if (!first) await sleep(rand(...BATCH_GAP_MS)); // haluskan pengiriman antrean besar
      first = false;

      // Data lama (format sebelum batch) belum punya id -> beri id sekarang
      let migrated = false;
      outbox.forEach(it => { if (!it.id) { it.id = newId(); migrated = true; } });
      if (migrated) writeOutbox(outbox);

      const { sent, failed } = await commitChunk(outbox.slice(0, BATCH_SIZE));
      // Hapus hanya yang terkirim (data baru yang masuk saat menunggu tetap aman)
      if (sent.size) writeOutbox(readOutbox().filter(it => !sent.has(it.id)));
      if (failed) { openCircuit(); return; }
      closeCircuit();
    }
    setSyncStatus('ok');
  } finally {
    flushing = false;
  }
}

// Internet kembali: kirim dengan jitter agar seluruh klien tidak menyerbu bersamaan
window.addEventListener('online', () => scheduleFlush(rand(0, RECONNECT_JITTER_MS)));
window.addEventListener('offline', () => setSyncStatus('warn', 'Offline - data disimpan di antrean lokal'));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && readOutbox().length) scheduleFlush(rand(0, 3000));
});
// Kirim sisa antrean dari sesi sebelumnya
if (readOutbox().length) scheduleFlush(rand(2000, 7000));

// Dipanggil dari gim/kuis: data masuk antrean (aman di localStorage), lalu dikirim sebagai batch
function pushToFirestore(collectionName, data) {
  const payload = { ...data, studentName: getStudentName() };
  const pending = enqueueOutbox(collectionName, payload);
  if (!fbReady || !navigator.onLine || isCircuitOpen()) {
    setSyncStatus('warn', `${pending} data tersimpan di antrean lokal`);
  }
  scheduleFlush(rand(...BATCH_WINDOW_MS));
}

/* ---------- SMART AUTO-UNSUBSCRIBE (LISTENER KHUSUS DASHBOARD GURU) ---------- */
let activeDashboardUnsubscribes = [];

function timestampValue(value) {
  if (value && typeof value.toMillis === 'function') return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : 0;
}

function registerSmartDashboardListeners() {
  if (!fbReady || !currentIsTeacher() || activeDashboardUnsubscribes.length > 0) return;
  setSyncStatus('connecting');

  const configs = [
    { col: FIRESTORE_COLLECTIONS.gameStats, lim: 100, target: 'gameStats' },
    { col: FIRESTORE_COLLECTIONS.quizResults, lim: 300, target: 'quizResults' },
    { col: FIRESTORE_COLLECTIONS.miskonLog, lim: 300, target: 'miskonLog' }
  ];

  configs.forEach(({ col, lim, target }) => {
    const q = query(collection(db, col), orderBy('createdAt', 'desc'), limit(lim));
    const unsub = onSnapshot(q, snap => {
      const records = snap.docs.map(d => ({ ...d.data(), id: d.id }));
      if (target === 'gameStats') {
        gameStats = records.sort((a, b) => timestampValue(b.createdAt ?? b.ts) - timestampValue(a.createdAt ?? a.ts));
      } else if (target === 'quizResults') {
        quizResults = records;
      } else if (target === 'miskonLog') {
        miskonLog = records;
      }
      setSyncStatus('ok');
      if (document.getElementById('dashboard')?.classList.contains('active')) renderDashboard();
    }, err => {
      console.error(`Snapshot error (${col}):`, err);
      setSyncStatus('error', err.code === 'permission-denied'
        ? 'Akses ditolak - akun ini belum terdaftar di koleksi teachers'
        : '');
    });
    activeDashboardUnsubscribes.push(unsub);
  });
}

function cleanupDashboardListeners() {
  activeDashboardUnsubscribes.forEach(unsub => { if (typeof unsub === 'function') unsub(); });
  activeDashboardUnsubscribes = [];
}

// Otomatis hentikan listener saat guru pindah tab/minimize browser untuk menghemat kuota baca
document.addEventListener('visibilitychange', () => {
  const isDashActive = document.getElementById('dashboard')?.classList.contains('active');
  if (document.hidden) {
    cleanupDashboardListeners();
  } else if (isDashActive && teacherAuthorized) {
    registerSmartDashboardListeners();
  }
});

/* ---------- Modul Materi: cek miskonsepsi ---------- */
function toNum(s) {
  s = s.trim().replace(',', '.');
  if (s.endsWith('%')) return parseFloat(s) / 100;
  if (s.includes('/')) { const [a, b] = s.split('/').map(Number); return a / b; }
  return parseFloat(s);
}
function checkMiskon() {
  const a = document.getElementById('mk1').value, b = document.getElementById('mk2').value;
  const na = toNum(a), nb = toNum(b);
  const box = document.getElementById('miskonResult');
  if (isNaN(na) || isNaN(nb)) { box.style.color = 'var(--coral)'; box.textContent = 'Format belum dikenali — coba tulis seperti 0.5, 1/2, atau 50%.'; return; }
  let msg = Math.abs(na - nb) < 1e-9
    ? `Setara! ${a} = ${b} = ${na}.`
    : `${na > nb ? a : b} lebih besar dari ${na > nb ? b : a} (${na} vs ${nb}). Ingat: angka yang terlihat "lebih besar" secara tampilan tidak selalu bernilai lebih besar — itulah jebakan Whole Number Bias.`;
  box.style.color = 'var(--teal)';
  box.textContent = msg;
}

/* ---------- Arena Gim MATCH-NUM ---------- */
const GROUPS = [
  { id: 'A', frac: '1/2', dec: '0.5', pct: '50%', val: 0.5 },
  { id: 'B', frac: '1/4', dec: '0.25', pct: '25%', val: 0.25 },
  { id: 'C', frac: '3/4', dec: '0.75', pct: '75%', val: 0.75 },
  { id: 'D', frac: '1/5', dec: '0.2', pct: '20%', val: 0.2 },
  { id: 'E', frac: '2/5', dec: '0.4', pct: '40%', val: 0.4 },
  { id: 'F', frac: '4/5', dec: '0.8', pct: '80%', val: 0.8 },
  { id: 'G', frac: '1/10', dec: '0.1', pct: '10%', val: 0.1 },
];
function makeDistinctPalette(n) {
  const colors = [], sats = [72, 60, 84], lits = [54, 44, 62];
  for (let i = 0; i < n; i++) {
    colors.push(`hsl(${Math.round((360 / n) * i)} ${sats[i % 3]}% ${lits[Math.floor(i / 3) % 3]}%)`);
  }
  return colors;
}
const TILE_COLORS = makeDistinctPalette(21);
const FORM_ORDER = ['frac', 'dec', 'pct'];
function colorFor(groupId, form) {
  return TILE_COLORS[GROUPS.findIndex(g => g.id === groupId) * 3 + FORM_ORDER.indexOf(form)];
}
const LEVELS = { Dasar: { n: 4, size: 6 }, Menengah: { n: 6, size: 7 }, Mahir: { n: 7, size: 8 } };
let curLevel = 'Dasar', size = 6, board = [], selected = null, score = 0, swaps = 0, goodSwaps = 0, wrongStreak = 0;

function randTile(nGroups) {
  const g = GROUPS[Math.floor(Math.random() * nGroups)];
  const f = FORM_ORDER[Math.floor(Math.random() * 3)];
  return { group: g.id, form: f, label: g[f], color: colorFor(g.id, f) };
}
function setLevel(lvl) {
  curLevel = lvl; size = LEVELS[lvl].size;
  document.querySelectorAll('#levelBtns button').forEach(b => b.classList.toggle('active', b.dataset.lvl === lvl));
  document.getElementById('adaptVal').textContent = lvl;
  initBoard();
}
document.querySelectorAll('#levelBtns button').forEach(b => b.addEventListener('click', () => setLevel(b.dataset.lvl)));

function initBoard() {
  const n = LEVELS[curLevel].n;
  board = Array.from({ length: size * size }, () => randTile(n));
  score = 0; swaps = 0; goodSwaps = 0; wrongStreak = 0;
  ensurePlayableBoard();
  updateStats(); renderBoard();
}
function hasPossibleMove() {
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    const i = idx(r, c);
    if (c < size - 1) {
      const j = idx(r, c + 1);
      [board[i], board[j]] = [board[j], board[i]];
      const m = findMatches();
      [board[i], board[j]] = [board[j], board[i]];
      if (m.size > 0) return true;
    }
    if (r < size - 1) {
      const j = idx(r + 1, c);
      [board[i], board[j]] = [board[j], board[i]];
      const m = findMatches();
      [board[i], board[j]] = [board[j], board[i]];
      if (m.size > 0) return true;
    }
  }
  return false;
}
function ensurePlayableBoard() {
  const n = LEVELS[curLevel].n;
  let guard = 0;
  while (!hasPossibleMove() && guard < 200) {
    board = board.map(() => randTile(n));
    let m = findMatches(), g2 = 0;
    while (m.size > 0 && g2 < 10) { m.forEach(mi => board[mi] = randTile(n)); m = findMatches(); g2++; }
    guard++;
  }
}
function renderBoard() {
  const el = document.getElementById('board');
  el.style.gridTemplateColumns = `repeat(${size},1fr)`;
  el.innerHTML = '';
  board.forEach((t, i) => {
    const d = document.createElement('div');
    d.className = 'tile' + (selected === i ? ' selected' : '');
    d.style.background = t.color;
    d.textContent = t.label;
    d.addEventListener('click', () => onTileClick(i));
    el.appendChild(d);
  });
}
function idx(r, c) { return r * size + c; }
function onTileClick(i) {
  if (selected === null || selected === i) { selected = selected === i ? null : i; renderBoard(); return; }
  const r1 = Math.floor(selected / size), c1 = selected % size, r2 = Math.floor(i / size), c2 = i % size;
  if ((Math.abs(r1 - r2) + Math.abs(c1 - c2)) !== 1) { selected = i; renderBoard(); return; }
  [board[selected], board[i]] = [board[i], board[selected]];
  const matches = findMatches();
  swaps++;
  if (matches.size > 0) {
    goodSwaps++; wrongStreak = 0; score += matches.size * 10;
    matches.forEach(mi => board[mi] = randTile(LEVELS[curLevel].n));
    resolveCascades();
    if (!hasPossibleMove()) { ensurePlayableBoard(); showRefreshNotice(); }
  } else {
    [board[selected], board[i]] = [board[i], board[selected]];
    wrongStreak++;
    if (wrongStreak >= 3) { showScaffold(); wrongStreak = 0; logMiskon(); }
  }
  selected = null;
  updateStats(); renderBoard(); maybeAdapt();
}
function findMatches() {
  const m = new Set();
  for (let r = 0; r < size; r++) for (let c = 0; c < size - 2; c++) {
    const a = idx(r, c), b = idx(r, c + 1), cc = idx(r, c + 2);
    if (board[a].group === board[b].group && board[b].group === board[cc].group) { m.add(a); m.add(b); m.add(cc); }
  }
  for (let c = 0; c < size; c++) for (let r = 0; r < size - 2; r++) {
    const a = idx(r, c), b = idx(r + 1, c), cc = idx(r + 2, c);
    if (board[a].group === board[b].group && board[b].group === board[cc].group) { m.add(a); m.add(b); m.add(cc); }
  }
  return m;
}
function resolveCascades() {
  let m = findMatches(), guard = 0;
  while (m.size > 0 && guard < 10) {
    score += m.size * 5;
    m.forEach(mi => board[mi] = randTile(LEVELS[curLevel].n));
    m = findMatches(); guard++;
  }
}
function updateStats() {
  document.getElementById('scoreVal').textContent = score;
  document.getElementById('accVal').textContent = swaps ? Math.round(goodSwaps / swaps * 100) + '%' : '—';
}
function maybeAdapt() {
  // Optimasi: simpan pada pertukaran ke-1 dan setiap kelipatan 16 (menghemat 50% kuota tulis saat lonjakan)
  const shouldSave = swaps === 1 || (swaps > 0 && swaps % 16 === 0);
  if (!shouldSave) return;
  if (swaps % 16 === 0) {
    const acc = goodSwaps / swaps;
    const order = ['Dasar', 'Menengah', 'Mahir'];
    let idxL = order.indexOf(curLevel);
    if (acc > 0.7 && idxL < 2) idxL++;
    else if (acc < 0.35 && idxL > 0) idxL--;
    const newLvl = order[idxL];
    if (newLvl !== curLevel) { recordSession(); setLevel(newLvl); return; }
  }
  recordSession();
}
function recordSession() {
  pushToFirestore(FIRESTORE_COLLECTIONS.gameStats, { level: curLevel, score, accuracy: swaps ? Math.round(goodSwaps / swaps * 100) : 0, ts: Date.now() });
}
function logMiskon() {
  pushToFirestore(FIRESTORE_COLLECTIONS.miskonLog, { ts: Date.now(), type: 'Whole Number Bias' });
}
function showScaffold() {
  const eg = GROUPS[Math.floor(Math.random() * GROUPS.length)];
  document.getElementById('scaffoldText').innerHTML = `Beberapa percobaanmu belum menemukan pasangan yang <b>setara nilainya</b>. Ingat: bentuk boleh beda, tapi nilainya harus sama persis. Contoh kelompok yang setara:`;
  document.getElementById('scaffoldVisual').innerHTML = `<div>${eg.frac}</div><div>${eg.dec}</div><div>${eg.pct}</div>`;
  document.getElementById('scaffoldOverlay').classList.add('show');
}
function closeScaffold() { document.getElementById('scaffoldOverlay').classList.remove('show'); }
let refreshTimer = null;
function showRefreshNotice() {
  let el = document.getElementById('refreshNotice');
  if (!el) {
    el = document.createElement('div');
    el.id = 'refreshNotice';
    el.style.cssText = 'text-align:center;color:var(--amber);font-size:.82rem;margin-top:10px;font-weight:600;min-height:1.2em';
    document.querySelector('.game-wrap').appendChild(el);
  }
  el.textContent = 'Tidak ada pasangan setara lagi yang mungkin — ubin diperbarui otomatis.';
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => { el.textContent = ''; }, 2500);
}
setLevel('Dasar');

/* ---------- Tes Diagnostik (Two-Tier) ---------- */
const QUESTIONS = [
  { q: 'Manakah yang lebih besar?', opts: ['0,25', '0,5'], correct: 1, misconception: 'Whole Number Bias pada desimal' },
  { q: '1/4 setara dengan persentase berapa?', opts: ['14%', '25%', '40%'], correct: 1, misconception: 'Kesalahan konversi pecahan-persen' },
  { q: 'Manakah yang senilai dengan 0,75?', opts: ['3/4', '7/5', '75/1000'], correct: 0, misconception: 'Kesalahan interpretasi desimal' },
  { q: 'Manakah yang lebih besar?', opts: ['1/5', '1/10'], correct: 0, misconception: 'Whole Number Bias pada pecahan (penyebut besar dikira nilai besar)' },
  { q: '40% setara dengan pecahan berikut, kecuali...', opts: ['2/5', '4/10', '4/100'], correct: 2, misconception: 'Kesalahan konversi persen-pecahan' },
];
let quizMode = null, quizAnswers = [], quizStart = 0, qIndex = 0;
function startQuiz(mode) { quizMode = mode; quizAnswers = []; qIndex = 0; document.getElementById('quizArea').innerHTML = ''; renderQuestion(); }
function renderQuestion() {
  quizStart = Date.now();
  const area = document.getElementById('quizArea');
  if (qIndex >= QUESTIONS.length) { finishQuiz(); return; }
  const qd = QUESTIONS[qIndex];
  const div = document.createElement('div');
  div.className = 'qcard';
  div.innerHTML = `<div class="qn">Soal ${qIndex + 1} dari ${QUESTIONS.length} — ${quizMode === 'pretest' ? 'Pretest' : 'Posttest'}</div>
    <div style="font-weight:600;margin-bottom:6px">${qd.q}</div><div class="optlist"></div>
    <div style="margin-top:14px;font-size:.85rem;color:#6b6f8a">Seberapa yakin kamu?</div>
    <div class="conf"><button data-c="Rendah">Kurang yakin</button><button data-c="Sedang">Cukup yakin</button><button data-c="Tinggi">Sangat yakin</button></div>
    <div style="margin-top:14px;text-align:right"><button class="btn btn-primary" id="nextQ" disabled>Lanjut</button></div>`;
  area.innerHTML = ''; area.appendChild(div);
  const optlist = div.querySelector('.optlist');
  let chosenOpt = null, chosenConf = null;
  qd.opts.forEach((o, i) => {
    const b = document.createElement('button');
    b.className = 'opt'; b.textContent = o;
    b.addEventListener('click', () => { optlist.querySelectorAll('.opt').forEach(x => x.classList.remove('chosen')); b.classList.add('chosen'); chosenOpt = i; tryEnable(); });
    optlist.appendChild(b);
  });
  div.querySelectorAll('.conf button').forEach(cb => {
    cb.addEventListener('click', () => { div.querySelectorAll('.conf button').forEach(x => x.classList.remove('chosen')); cb.classList.add('chosen'); chosenConf = cb.dataset.c; tryEnable(); });
  });
  function tryEnable() { document.getElementById('nextQ').disabled = !(chosenOpt !== null && chosenConf); }
  document.getElementById('nextQ').addEventListener('click', () => {
    const timeSec = (Date.now() - quizStart) / 1000;
    const correct = chosenOpt === qd.correct;
    quizAnswers.push({ q: qIndex, correct, confidence: chosenConf, timeSec, misconception: !correct ? qd.misconception : null });
    if (!correct) logMiskon();
    qIndex++; renderQuestion();
  });
}
function finishQuiz() {
  const area = document.getElementById('quizArea');
  const correctCount = quizAnswers.filter(a => a.correct).length;
  const avgTime = (quizAnswers.reduce((s, a) => s + a.timeSec, 0) / quizAnswers.length).toFixed(1);
  const pct = Math.round(correctCount / QUESTIONS.length * 100);
  area.innerHTML = `<div class="result-banner ${pct >= 60 ? 'result-ok' : 'result-warn'}">Hasil ${quizMode === 'pretest' ? 'Pretest' : 'Posttest'}: ${correctCount}/${QUESTIONS.length} benar (${pct}%) — rata-rata waktu jawab ${avgTime} detik.</div>`;
  pushToFirestore(FIRESTORE_COLLECTIONS.quizResults, { mode: quizMode, score: pct, answers: quizAnswers, ts: Date.now() });
}

/* ---------- Dashboard Guru ---------- */
let charts = {};
function populateStudentSel(names) {
  const sel = document.getElementById('studentSel');
  const prev = sel.value;
  sel.innerHTML = '<option value="__all__">Semua siswa</option>' + names.sort().map(n => `<option value="${n}">${n}</option>`).join('');
  if (names.includes(prev)) sel.value = prev;
}
function renderDashboard() {
  document.getElementById('dashSyncNote').textContent = fbReady ? '(tersambung)' : '(offline - cek firebaseConfig)';
  const allNames = new Set([...gameStats.map(g => g.studentName), ...quizResults.map(q => q.studentName), ...miskonLog.map(m => m.studentName)].filter(Boolean));
  populateStudentSel([...allNames]);
  const filterName = document.getElementById('studentSel').value;
  const byStudent = arr => filterName === '__all__' ? arr : arr.filter(x => x.studentName === filterName);

  const gameStatsL = byStudent(gameStats), quizResultsF = byStudent(quizResults), miskonL = byStudent(miskonLog);
  renderGameStatsTable(gameStatsL);
  const hasData = gameStatsL.length || quizResultsF.length || miskonL.length;
  document.getElementById('dashEmpty').style.display = hasData ? 'none' : 'block';
  document.getElementById('dashContent').style.display = hasData ? 'block' : 'none';
  if (!hasData) return;

  document.getElementById('kpiSessions').textContent = gameStatsL.length;
  document.getElementById('kpiGameScore').textContent = gameStatsL.length ? Math.round(gameStatsL.reduce((sum, g) => sum + (Number(g.score) || 0), 0) / gameStatsL.length) : 0;
  document.getElementById('kpiCompletion').textContent = (gameStatsL.length ? Math.round(gameStatsL.reduce((s, g) => s + g.accuracy, 0) / gameStatsL.length) : 0) + '%';
  const allTimes = quizResultsF.flatMap(r => r.answers.map(a => a.timeSec));
  document.getElementById('kpiSpeed').textContent = (allTimes.length ? (allTimes.reduce((a, b) => a + b, 0) / allTimes.length).toFixed(1) : '0') + 's';
  document.getElementById('kpiMiskon').textContent = miskonL.length;

  const perQ = QUESTIONS.map((q, i) => {
    const ts = quizResultsF.flatMap(r => r.answers.filter(a => a.q === i).map(a => a.timeSec));
    return ts.length ? (ts.reduce((a, b) => a + b, 0) / ts.length) : 0;
  });
  drawChart('chartSpeed', 'bar', { labels: QUESTIONS.map((q, i) => 'Soal ' + (i + 1)), datasets: [{ label: 'Waktu rata-rata (detik)', data: perQ, backgroundColor: '#2A9D8F' }] });

  const typeCounts = {};
  quizResultsF.forEach(r => r.answers.forEach(a => { if (a.misconception) typeCounts[a.misconception] = (typeCounts[a.misconception] || 0) + 1; }));
  const wnbGame = miskonL.filter(m => m.type === 'Whole Number Bias').length - quizResultsF.flatMap(r => r.answers).filter(a => a.misconception && a.misconception.includes('Whole Number Bias')).length;
  if (wnbGame > 0) typeCounts['Whole Number Bias (Arena Gim)'] = wnbGame;
  drawChart('chartMiskon', 'doughnut', {
    labels: Object.keys(typeCounts).length ? Object.keys(typeCounts) : ['Belum ada data'],
    datasets: [{ data: Object.keys(typeCounts).length ? Object.values(typeCounts) : [1], backgroundColor: ['#E76F51', '#F2A93B', '#7B6EF6', '#3FA7D6', '#8AC542'] }]
  });

  const pre = quizResultsF.filter(r => r.mode === 'pretest'), post = quizResultsF.filter(r => r.mode === 'posttest');
  drawChart('chartPrePost', 'bar', {
    labels: ['Pretest', 'Posttest'],
    datasets: [{ label: 'Skor rata-rata (%)', data: [pre.length ? Math.round(pre.reduce((s, r) => s + r.score, 0) / pre.length) : 0, post.length ? Math.round(post.reduce((s, r) => s + r.score, 0) / post.length) : 0], backgroundColor: ['#F2A93B', '#2A9D8F'] }]
  }, true);
}
function renderGameStatsTable(records) {
  const tbody = document.getElementById('gameStatsRows');
  tbody.replaceChildren();
  if (!records.length) {
    const cell = tbody.insertRow().insertCell();
    cell.colSpan = 4; cell.className = 'empty'; cell.textContent = 'Belum ada sesi gim untuk pilihan ini.';
    return;
  }
  records.forEach(record => {
    const row = tbody.insertRow();
    [record.studentName || 'Anonim', record.level ?? '—', record.score ?? '—', record.accuracy == null ? '—' : `${record.accuracy}%`].forEach(v => row.insertCell().textContent = String(v));
  });
}
function drawChart(id, type, data, horizontal) {
  const ctx = document.getElementById(id).getContext('2d');
  if (charts[id]) charts[id].destroy();
  charts[id] = new Chart(ctx, { type, data, options: { indexAxis: horizontal ? 'y' : 'x', plugins: { legend: { display: type === 'doughnut' } }, scales: type === 'doughnut' ? {} : { y: { beginAtZero: true } } } });
}
async function deleteAllDocs(collectionName) {
  const snap = await getDocs(collection(db, collectionName));
  for (let start = 0; start < snap.docs.length; start += 400) {
    const batch = writeBatch(db);
    snap.docs.slice(start, start + 400).forEach(doc => batch.delete(doc.ref));
    await batch.commit();
  }
}
async function resetData() {
  if (!fbReady) { alert('Firebase belum tersambung.'); return; }
  if (!currentIsTeacher()) { alert('Hanya akun guru yang dapat menghapus data.'); return; }
  const filterName = document.getElementById('studentSel').value;
  if (!confirm(filterName === '__all__' ? 'Hapus SEMUA data seluruh siswa dari server Firebase?' : `Hapus semua data milik "${filterName}"?`)) return;
  try {
    if (filterName === '__all__') {
      await Promise.all(Object.values(FIRESTORE_COLLECTIONS).map(deleteAllDocs));
    } else {
      for (const col of Object.values(FIRESTORE_COLLECTIONS)) {
        const snap = await getDocs(query(collection(db, col), where('studentName', '==', filterName)));
        for (let start = 0; start < snap.docs.length; start += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(start, start + 400).forEach(doc => batch.delete(doc.ref));
          await batch.commit();
        }
      }
    }
  } catch (e) { alert('Gagal menghapus data: ' + e.message); }
}

Object.assign(window, { checkMiskon, closeScaffold, startQuiz, renderDashboard, resetData });