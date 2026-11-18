import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-app.js';
import {
  getAnalytics, isSupported as isAnalyticsSupported
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-analytics.js';
import {
  addDoc, collection, getDocs, initializeFirestore, limit, onSnapshot,
  orderBy, persistentLocalCache, persistentMultipleTabManager, query,
  serverTimestamp, where, writeBatch
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-firestore.js';
import {
  browserLocalPersistence, initializeAuth, onAuthStateChanged,
  createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut,
  updateProfile
} from 'https://www.gstatic.com/firebasejs/12.0.0/firebase-auth.js';

/* ---------- Navigasi ---------- */
const navBtns=[...document.querySelectorAll('#mainNav button')];
const TEACHER_PIN = 'GURU123';
let teacherAuthorized = false;
let pendingStudentSection = null;
function goto(sec){
  if(sec==='gim' && !(studentIdentity && studentIdentity.name)){
    pendingStudentSection=sec;
    openStudentLogin();
    return;
  }
  if(sec==='dashboard' && !teacherAuthorized){
    openTeacherPin();
    return;
  }
  if(sec!=='dashboard') teacherAuthorized=false;
  document.querySelectorAll('section').forEach(s=>s.classList.remove('active'));
  document.getElementById(sec).classList.add('active');
  navBtns.forEach(b=>b.classList.toggle('active', b.dataset.sec===sec));
  window.scrollTo({top:0,behavior:'smooth'});
  if(sec==='dashboard') renderDashboard();
}
navBtns.forEach(b=> b.dataset.sec && b.addEventListener('click',()=>goto(b.dataset.sec)));
document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>goto(b.dataset.goto)));

/* ---------- Firebase (Firestore) ---------- */
// GANTI seluruh objek di bawah ini dengan config project Firebase kamu sendiri
// (Firebase Console → Project settings → General → Your apps → SDK setup and configuration)
const firebaseConfig = {
  apiKey: "AIzaSyDOwm9lWi-uawFNyFY_WQWgK1GfexKDMFY",
  authDomain: "match-num.firebaseapp.com",
  projectId: "match-num",
  storageBucket: "match-num.firebasestorage.app",
  messagingSenderId: "223259986212",
  appId: "1:223259986212:web:a8ba8689c54692cd81cbb1",
  measurementId: "G-R39EHXG2S3"
};
let db = null;
let auth = null;
let app = null;
let analytics = null;
let fbReady = false;
try{
  app = initializeApp(firebaseConfig);
  db = initializeFirestore(app, {
    experimentalForceLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager()
    })
  });
  auth = initializeAuth(app, {
    persistence: browserLocalPersistence
  });
  fbReady = true;
}catch(e){ console.error('Firebase gagal diinisialisasi. Cek firebaseConfig.', e); }
if(app){
  isAnalyticsSupported().then(supported=>{
    if(supported) analytics=getAnalytics(app);
  }).catch(e=>console.warn('Firebase Analytics tidak dapat diaktifkan:',e));
}

function setSyncStatus(state){
  const el = document.getElementById('syncStatus');
  if(!el) return;
  if(state==='ok'){ el.style.color = '#8AC542'; el.title = 'Tersambung ke Firebase - data realtime aktif'; }
  else if(state==='error'){ el.style.color = '#E76F51'; el.title = 'Gagal tersambung ke Firebase - cek firebaseConfig & koneksi internet'; }
  else { el.style.color = '#cfd2ea'; el.title = 'Menyambungkan ke Firebase...'; }
}

/* ---------- Identitas siswa ---------- */
let studentIdentity = null;
const studentLoginOverlay = document.getElementById('studentLoginOverlay');
const studentLoginForm = document.getElementById('studentLoginForm');
let studentAuthMode = 'login';
function updateStudentNav(){
  const loggedIn = Boolean(studentIdentity && studentIdentity.name);
  document.getElementById('activeStudentName').textContent = loggedIn
    ? `Siswa: ${studentIdentity.name}`
    : 'Siswa: belum login';
  document.getElementById('studentLoginButton').hidden = loggedIn;
  document.getElementById('studentRegisterButton').hidden = loggedIn;
  document.getElementById('studentLogoutButton').hidden = !loggedIn;
}
function setStudentAuthMode(mode){
  studentAuthMode=mode;
  const registering=mode==='register';
  document.getElementById('studentLoginTitle').textContent=registering?'Daftar Akun Siswa':'Login Siswa';
  document.getElementById('studentLoginDescription').textContent=registering
    ?'Buat akun baru untuk mulai belajar. Gunakan email yang aktif.'
    :'Masuk dengan akun Email/Password Firebase.';
  document.getElementById('studentNameField').hidden=!registering;
  document.getElementById('studentDisplayName').required=registering;
  document.getElementById('studentConfirmPasswordField').hidden=!registering;
  document.getElementById('studentConfirmPassword').required=registering;
  document.getElementById('studentCredential').autocomplete=registering?'new-password':'current-password';
  document.getElementById('studentSubmitButton').textContent=registering?'Buat Akun':'Masuk';
  document.getElementById('toggleStudentAuthMode').textContent=registering
    ?'Sudah punya akun? Login'
    :'Belum punya akun? Daftar';
  document.getElementById('studentLoginError').textContent='';
}
function openStudentLogin(){
  setStudentAuthMode('login');
  studentLoginOverlay.classList.add('show');
  document.getElementById('studentEmail').focus();
}
function openStudentRegistration(){
  setStudentAuthMode('register');
  studentLoginOverlay.classList.add('show');
  document.getElementById('studentDisplayName').focus();
}
function closeStudentLogin(){
  studentLoginOverlay.classList.remove('show');
  studentLoginForm.reset();
  setStudentAuthMode('login');
}
document.getElementById('studentLoginButton').addEventListener('click',openStudentLogin);
document.getElementById('studentRegisterButton').addEventListener('click',openStudentRegistration);
document.getElementById('cancelStudentLogin').addEventListener('click',closeStudentLogin);
document.getElementById('toggleStudentAuthMode').addEventListener('click',()=>{
  setStudentAuthMode(studentAuthMode==='login'?'register':'login');
});
document.getElementById('studentLogoutButton').addEventListener('click',async()=>{
  if(!auth) return;
  try{
    await signOut(auth);
  }catch(e){
    console.error('Gagal keluar dari Firebase Authentication:', e);
    alert('Gagal keluar. Silakan coba lagi.');
  }
});
studentLoginForm.addEventListener('submit',async event=>{
  event.preventDefault();
  const email=document.getElementById('studentEmail').value.trim();
  const credential=document.getElementById('studentCredential').value;
  const name=document.getElementById('studentDisplayName').value.trim();
  const errorEl=document.getElementById('studentLoginError');
  if(!email || !credential){
    errorEl.textContent='Email dan kata sandi wajib diisi.';
    return;
  }
  if(!auth){
    errorEl.textContent='Firebase Authentication belum siap. Silakan muat ulang halaman.';
    return;
  }
  if(studentAuthMode==='register'){
    const confirmation=document.getElementById('studentConfirmPassword').value;
    if(!name){
      errorEl.textContent='Nama lengkap wajib diisi.';
      return;
    }
    if(credential.length<6){
      errorEl.textContent='Kata sandi harus terdiri dari minimal 6 karakter.';
      return;
    }
    if(credential!==confirmation){
      errorEl.textContent='Konfirmasi kata sandi tidak cocok.';
      return;
    }
  }
  errorEl.textContent='';
  try{
    if(studentAuthMode==='register'){
      const {user}=await createUserWithEmailAndPassword(auth,email,credential);
      try{
        await updateProfile(user,{displayName:name});
        studentIdentity={name,uid:user.uid};
        updateStudentNav();
      }catch(profileError){
        console.error('Akun dibuat, tetapi nama profil gagal disimpan:',profileError);
        closeStudentLogin();
        alert('Akun berhasil dibuat dan login, tetapi nama profil tidak tersimpan.');
        return;
      }
    }else{
      await signInWithEmailAndPassword(auth,email,credential);
    }
    closeStudentLogin();
  }catch(e){
    console.error(studentAuthMode==='register'?'Pendaftaran Firebase gagal:':'Login Firebase Authentication gagal:',e);
    const messages={
      'auth/email-already-in-use':'Email ini sudah terdaftar. Silakan login.',
      'auth/invalid-email':'Format email tidak valid.',
      'auth/weak-password':'Kata sandi terlalu lemah. Gunakan minimal 6 karakter.',
      'auth/operation-not-allowed':'Pendaftaran email/kata sandi belum diaktifkan di Firebase Console.',
      'auth/invalid-credential':'Email atau kata sandi salah.',
      'auth/too-many-requests':'Terlalu banyak percobaan. Coba lagi nanti.'
    };
    errorEl.textContent=messages[e.code] || (studentAuthMode==='register'
      ?'Pendaftaran gagal. Periksa data dan koneksi internet.'
      :'Login gagal. Periksa email, kata sandi, dan koneksi internet.');
  }
});
if(auth){
  onAuthStateChanged(auth,user=>{
    if(user){
      console.log('Login berhasil:',user.uid);
      studentIdentity={name:user.displayName || user.email || user.uid,uid:user.uid};
      updateStudentNav();
      if(pendingStudentSection){
        const destination=pendingStudentSection;
        pendingStudentSection=null;
        goto(destination);
      }
    }else{
      console.log('Pengguna belum login');
      studentIdentity=null;
      updateStudentNav();
    }
  },error=>{
    console.error('Gagal membaca status Firebase Authentication:',error);
    document.getElementById('studentLoginError').textContent='Status login tidak dapat diperiksa. Silakan muat ulang halaman.';
  });
}else{
  updateStudentNav();
}
function getStudentName(){
  return studentIdentity?.name || 'Anonim';
}

const teacherPinOverlay=document.getElementById('teacherPinOverlay');
const teacherPinForm=document.getElementById('teacherPinForm');
function openTeacherPin(){
  document.getElementById('teacherPinError').textContent='';
  document.getElementById('teacherPinInput').value='';
  teacherPinOverlay.classList.add('show');
  document.getElementById('teacherPinInput').focus();
}
function closeTeacherPin(){
  teacherPinOverlay.classList.remove('show');
  teacherPinForm.reset();
}
document.getElementById('cancelTeacherPin').addEventListener('click',closeTeacherPin);
teacherPinForm.addEventListener('submit',event=>{
  event.preventDefault();
  if(document.getElementById('teacherPinInput').value!==TEACHER_PIN){
    document.getElementById('teacherPinError').textContent='Kode Salah';
    return;
  }
  teacherAuthorized=true;
  closeTeacherPin();
  goto('dashboard');
});

/* ---------- Kirim data ke Firestore ---------- */
const FIRESTORE_COLLECTIONS = Object.freeze({
  gameStats: 'gameStats',
  quizResults: 'quizResults',
  miskonLog: 'miskonLog'
});
let gameStats = [];
let miskonLog = [];
let quizResults = [];

async function pushToFirestore(collectionName, data){
  if(!fbReady){ console.warn('Firebase belum siap, data tidak terkirim ke server.'); return; }
  try{
    await addDoc(collection(db, collectionName), {
      ...data,
      studentName: getStudentName(),
      createdAt: serverTimestamp()
    });
  }catch(e){
    console.error('Gagal mengirim data ke Firestore:', e);
    setSyncStatus('error');
  }
}

/* ---------- Dengarkan perubahan data secara realtime (dashboard guru) ---------- */
function timestampValue(value){
  if(value && typeof value.toMillis==='function') return value.toMillis();
  if(value instanceof Date) return value.getTime();
  const numeric = Number(value);
  return Number.isFinite(numeric)? numeric:0;
}
function listenCollection(collectionName, targetArrName){
  const collectionRef = collection(db, collectionName);
  const source = collectionName===FIRESTORE_COLLECTIONS.gameStats
    ? query(collectionRef, orderBy('createdAt','desc'), limit(100))
    : query(collectionRef, orderBy('createdAt','desc'), limit(300));
  onSnapshot(
    source,
      snap=>{
        const records = snap.docs.map(d=>({...d.data(),id:d.id}));
        if(targetArrName==='gameStats'){
          gameStats = records.sort((a,b)=>
            timestampValue(b.createdAt ?? b.ts)-timestampValue(a.createdAt ?? a.ts)
          );
        } else if(targetArrName==='quizResults'){
          quizResults = records;
        } else if(targetArrName==='miskonLog'){
          miskonLog = records;
        }
        setSyncStatus('ok');
        const dashSec = document.getElementById('dashboard');
        if(dashSec && dashSec.classList.contains('active')) renderDashboard();
      },
      err=>{ console.error('Snapshot error ('+collectionName+'):', err); setSyncStatus('error'); }
    );
}
if(fbReady){
  setSyncStatus('connecting');
  listenCollection(FIRESTORE_COLLECTIONS.gameStats,'gameStats');
  listenCollection(FIRESTORE_COLLECTIONS.quizResults,'quizResults');
  listenCollection(FIRESTORE_COLLECTIONS.miskonLog,'miskonLog');
} else {
  setSyncStatus('error');
}

/* ---------- Modul Materi: cek miskonsepsi ---------- */
function toNum(s){
  s=s.trim().replace(',','.');
  if(s.endsWith('%')) return parseFloat(s)/100;
  if(s.includes('/')){ const [a,b]=s.split('/').map(Number); return a/b; }
  return parseFloat(s);
}
function checkMiskon(){
  const a=document.getElementById('mk1').value, b=document.getElementById('mk2').value;
  const na=toNum(a), nb=toNum(b);
  const box=document.getElementById('miskonResult');
  if(isNaN(na)||isNaN(nb)){ box.style.color='var(--coral)'; box.textContent='Format belum dikenali — coba tulis seperti 0.5, 1/2, atau 50%.'; return; }
  let msg;
  if(Math.abs(na-nb)<1e-9) msg=`Setara! ${a} = ${b} = ${na}.`;
  else msg=`${na>nb? a : b} lebih besar dari ${na>nb? b : a} (${na} vs ${nb}). Ingat: angka yang terlihat "lebih besar" secara tampilan tidak selalu bernilai lebih besar — itulah jebakan Whole Number Bias.`;
  box.style.color='var(--teal)';
  box.textContent=msg;
}

/* ---------- Arena Gim MATCH-NUM ---------- */
const GROUPS=[
 {id:'A',frac:'1/2',dec:'0.5',pct:'50%',val:0.5},
 {id:'B',frac:'1/4',dec:'0.25',pct:'25%',val:0.25},
 {id:'C',frac:'3/4',dec:'0.75',pct:'75%',val:0.75},
 {id:'D',frac:'1/5',dec:'0.2',pct:'20%',val:0.2},
 {id:'E',frac:'2/5',dec:'0.4',pct:'40%',val:0.4},
 {id:'F',frac:'4/5',dec:'0.8',pct:'80%',val:0.8},
 {id:'G',frac:'1/10',dec:'0.1',pct:'10%',val:0.1},
];
/* 21 warna yang benar-benar berbeda (hue disebar merata di roda warna, saturasi & lightness
   diselang-seling) supaya setiap ubin tampak jelas berbeda satu sama lain. */
function makeDistinctPalette(n){
  const colors=[];
  const sats=[72,60,84];
  const lits=[54,44,62];
  for(let i=0;i<n;i++){
    const hue=Math.round((360/n)*i);
    const s=sats[i%3], l=lits[Math.floor(i/3)%3];
    colors.push(`hsl(${hue} ${s}% ${l}%)`);
  }
  return colors;
}
const TILE_COLORS=makeDistinctPalette(21);
const FORM_ORDER=['frac','dec','pct'];
function colorFor(groupId, form){
  const gi=GROUPS.findIndex(g=>g.id===groupId);
  const fi=FORM_ORDER.indexOf(form);
  return TILE_COLORS[gi*3+fi];
}
const LEVELS={Dasar:{n:4,size:6},Menengah:{n:6,size:7},Mahir:{n:7,size:8}};
let curLevel='Dasar', size=6, board=[], selected=null, score=0, swaps=0, goodSwaps=0, wrongStreak=0;

function randTile(nGroups){
  const g=GROUPS[Math.floor(Math.random()*nGroups)];
  const forms=['frac','dec','pct'];
  const f=forms[Math.floor(Math.random()*3)];
  return {group:g.id, form:f, label:g[f], color:colorFor(g.id,f)};
}
function setLevel(lvl){
  curLevel=lvl; size=LEVELS[lvl].size;
  document.querySelectorAll('#levelBtns button').forEach(b=>b.classList.toggle('active', b.dataset.lvl===lvl));
  document.getElementById('adaptVal').textContent=lvl;
  initBoard();
}
document.querySelectorAll('#levelBtns button').forEach(b=>b.addEventListener('click',()=>setLevel(b.dataset.lvl)));

function initBoard(){
  const n=LEVELS[curLevel].n;
  board=[];
  for(let i=0;i<size*size;i++) board.push(randTile(n));
  score=0; swaps=0; goodSwaps=0; wrongStreak=0;
  ensurePlayableBoard();
  updateStats(); renderBoard();
}
function hasPossibleMove(){
  const n=LEVELS[curLevel].n;
  for(let r=0;r<size;r++) for(let c=0;c<size;c++){
    const i=idx(r,c);
    // try swap right
    if(c<size-1){
      const j=idx(r,c+1);
      [board[i],board[j]]=[board[j],board[i]];
      const m=findMatches();
      [board[i],board[j]]=[board[j],board[i]];
      if(m.size>0) return true;
    }
    // try swap down
    if(r<size-1){
      const j=idx(r+1,c);
      [board[i],board[j]]=[board[j],board[i]];
      const m=findMatches();
      [board[i],board[j]]=[board[j],board[i]];
      if(m.size>0) return true;
    }
  }
  return false;
}
function ensurePlayableBoard(){
  const n=LEVELS[curLevel].n;
  let guard=0;
  while(!hasPossibleMove() && guard<200){
    board=board.map(()=>randTile(n));
    // clear any accidental instant matches from the reshuffle
    let m=findMatches(), g2=0;
    while(m.size>0 && g2<10){
      m.forEach(mi=> board[mi]=randTile(n));
      m=findMatches(); g2++;
    }
    guard++;
  }
}
function renderBoard(){
  const el=document.getElementById('board');
  el.style.gridTemplateColumns=`repeat(${size},1fr)`;
  el.innerHTML='';
  board.forEach((t,i)=>{
    const d=document.createElement('div');
    d.className='tile'+(selected===i?' selected':'');
    d.style.background=t.color;
    d.textContent=t.label;
    d.dataset.i=i;
    d.addEventListener('click',()=>onTileClick(i));
    el.appendChild(d);
  });
}
function idx(r,c){ return r*size+c; }
function onTileClick(i){
  if(selected===null){ selected=i; renderBoard(); return; }
  if(selected===i){ selected=null; renderBoard(); return; }
  const r1=Math.floor(selected/size), c1=selected%size, r2=Math.floor(i/size), c2=i%size;
  const adjacent = (Math.abs(r1-r2)+Math.abs(c1-c2))===1;
  if(!adjacent){ selected=i; renderBoard(); return; }
  // try swap
  [board[selected],board[i]]=[board[i],board[selected]];
  const matches=findMatches();
  swaps++;
  if(matches.size>0){
    goodSwaps++; wrongStreak=0;
    score += matches.size*10;
    matches.forEach(mi=> board[mi]=randTile(LEVELS[curLevel].n));
    resolveCascades();
    if(!hasPossibleMove()){
      ensurePlayableBoard();
      showRefreshNotice();
    }
  } else {
    // revert swap - not a valid match
    [board[selected],board[i]]=[board[i],board[selected]];
    wrongStreak++;
    if(wrongStreak>=3){
      showScaffold();
      wrongStreak=0;
      logMiskon();
    }
  }
  selected=null;
  updateStats(); renderBoard(); maybeAdapt();
}
function findMatches(){
  const m=new Set();
  for(let r=0;r<size;r++) for(let c=0;c<size-2;c++){
    const a=idx(r,c),b=idx(r,c+1),cc=idx(r,c+2);
    if(board[a].group===board[b].group && board[b].group===board[cc].group){ m.add(a);m.add(b);m.add(cc); }
  }
  for(let c=0;c<size;c++) for(let r=0;r<size-2;r++){
    const a=idx(r,c),b=idx(r+1,c),cc=idx(r+2,c);
    if(board[a].group===board[b].group && board[b].group===board[cc].group){ m.add(a);m.add(b);m.add(cc); }
  }
  return m;
}
function resolveCascades(){
  let m=findMatches(), guard=0;
  while(m.size>0 && guard<10){
    score += m.size*5;
    m.forEach(mi=> board[mi]=randTile(LEVELS[curLevel].n));
    m=findMatches(); guard++;
  }
}
function updateStats(){
  document.getElementById('scoreVal').textContent=score;
  document.getElementById('accVal').textContent = swaps? Math.round(goodSwaps/swaps*100)+'%' : '—';
}
function maybeAdapt(){
  const shouldSave = swaps===1 || (swaps>0 && swaps%8===0);
  if(!shouldSave) return;
  if(swaps%8===0){
    const acc=goodSwaps/swaps;
    const order=['Dasar','Menengah','Mahir'];
    let idxL=order.indexOf(curLevel);
    if(acc>0.7 && idxL<2) idxL++;
    else if(acc<0.35 && idxL>0) idxL--;
    const newLvl=order[idxL];
    if(newLvl!==curLevel){
      recordSession();
      setLevel(newLvl);
      return;
    }
  }
  recordSession();
}
function recordSession(){
  pushToFirestore(FIRESTORE_COLLECTIONS.gameStats, {level:curLevel, score, accuracy: swaps? Math.round(goodSwaps/swaps*100):0, ts:Date.now()});
}
function logMiskon(){
  pushToFirestore(FIRESTORE_COLLECTIONS.miskonLog, {ts:Date.now(), type:'Whole Number Bias'});
}
function showScaffold(){
  const eg = GROUPS[Math.floor(Math.random()*GROUPS.length)];
  document.getElementById('scaffoldText').innerHTML =
    `Beberapa percobaanmu belum menemukan pasangan yang <b>setara nilainya</b>. Ingat: bentuk boleh beda, tapi nilainya harus sama persis. Contoh kelompok yang setara:`;
  document.getElementById('scaffoldVisual').innerHTML =
    `<div>${eg.frac}</div><div>${eg.dec}</div><div>${eg.pct}</div>`;
  document.getElementById('scaffoldOverlay').classList.add('show');
}
function closeScaffold(){ document.getElementById('scaffoldOverlay').classList.remove('show'); }
let refreshTimer=null;
function showRefreshNotice(){
  let el=document.getElementById('refreshNotice');
  if(!el){
    el=document.createElement('div');
    el.id='refreshNotice';
    el.style.cssText='text-align:center;color:var(--amber);font-size:.82rem;margin-top:10px;font-weight:600;min-height:1.2em';
    document.querySelector('.game-wrap').appendChild(el);
  }
  el.textContent='Tidak ada pasangan setara lagi yang mungkin — ubin diperbarui otomatis.';
  clearTimeout(refreshTimer);
  refreshTimer=setTimeout(()=>{ el.textContent=''; }, 2500);
}
setLevel('Dasar');

/* ---------- Tes Diagnostik (Two-Tier) ---------- */
const QUESTIONS=[
 {q:'Manakah yang lebih besar?', opts:['0,25','0,5'], correct:1, misconception:'Whole Number Bias pada desimal'},
 {q:'1/4 setara dengan persentase berapa?', opts:['14%','25%','40%'], correct:1, misconception:'Kesalahan konversi pecahan-persen'},
 {q:'Manakah yang senilai dengan 0,75?', opts:['3/4','7/5','75/1000'], correct:0, misconception:'Kesalahan interpretasi desimal'},
 {q:'Manakah yang lebih besar?', opts:['1/5','1/10'], correct:0, misconception:'Whole Number Bias pada pecahan (penyebut besar dikira nilai besar)'},
 {q:'40% setara dengan pecahan berikut, kecuali...', opts:['2/5','4/10','4/100'], correct:2, misconception:'Kesalahan konversi persen-pecahan'},
];
let quizMode=null, quizAnswers=[], quizStart=0, qIndex=0;
function startQuiz(mode){
  quizMode=mode; quizAnswers=[]; qIndex=0;
  document.getElementById('quizArea').innerHTML='';
  renderQuestion();
}
function renderQuestion(){
  quizStart=Date.now();
  const area=document.getElementById('quizArea');
  if(qIndex>=QUESTIONS.length){ finishQuiz(); return; }
  const qd=QUESTIONS[qIndex];
  const div=document.createElement('div');
  div.className='qcard';
  div.innerHTML=`<div class="qn">Soal ${qIndex+1} dari ${QUESTIONS.length} — ${quizMode==='pretest'?'Pretest':'Posttest'}</div>
    <div style="font-weight:600;margin-bottom:6px">${qd.q}</div>
    <div class="optlist"></div>
    <div style="margin-top:14px;font-size:.85rem;color:#6b6f8a">Seberapa yakin kamu?</div>
    <div class="conf">
      <button data-c="Rendah">Kurang yakin</button>
      <button data-c="Sedang">Cukup yakin</button>
      <button data-c="Tinggi">Sangat yakin</button>
    </div>
    <div style="margin-top:14px;text-align:right"><button class="btn btn-primary" id="nextQ" disabled>Lanjut</button></div>`;
  area.innerHTML=''; area.appendChild(div);
  const optlist=div.querySelector('.optlist');
  let chosenOpt=null, chosenConf=null;
  qd.opts.forEach((o,i)=>{
    const b=document.createElement('button');
    b.className='opt'; b.textContent=o;
    b.addEventListener('click',()=>{
      optlist.querySelectorAll('.opt').forEach(x=>x.classList.remove('chosen'));
      b.classList.add('chosen'); chosenOpt=i; tryEnable();
    });
    optlist.appendChild(b);
  });
  div.querySelectorAll('.conf button').forEach(cb=>{
    cb.addEventListener('click',()=>{
      div.querySelectorAll('.conf button').forEach(x=>x.classList.remove('chosen'));
      cb.classList.add('chosen'); chosenConf=cb.dataset.c; tryEnable();
    });
  });
  function tryEnable(){ document.getElementById('nextQ').disabled = !(chosenOpt!==null && chosenConf); }
  document.getElementById('nextQ').addEventListener('click',()=>{
    const timeSec=(Date.now()-quizStart)/1000;
    const correct = chosenOpt===qd.correct;
    quizAnswers.push({q:qIndex, correct, confidence:chosenConf, timeSec, misconception: !correct? qd.misconception : null});
    if(!correct) logMiskon();
    qIndex++; renderQuestion();
  });
}
function finishQuiz(){
  const area=document.getElementById('quizArea');
  const correctCount=quizAnswers.filter(a=>a.correct).length;
  const avgTime=(quizAnswers.reduce((s,a)=>s+a.timeSec,0)/quizAnswers.length).toFixed(1);
  const pct=Math.round(correctCount/QUESTIONS.length*100);
  const banner=pct>=60?'result-ok':'result-warn';
  area.innerHTML=`<div class="result-banner ${banner}">Hasil ${quizMode==='pretest'?'Pretest':'Posttest'}: ${correctCount}/${QUESTIONS.length} benar (${pct}%) — rata-rata waktu jawab ${avgTime} detik.</div>`;
  pushToFirestore(FIRESTORE_COLLECTIONS.quizResults, {mode:quizMode, score:pct, answers:quizAnswers, ts:Date.now()});
}

/* ---------- Dashboard Guru ---------- */
let charts={};
function populateStudentSel(names){
  const sel=document.getElementById('studentSel');
  const prev=sel.value;
  sel.innerHTML='<option value="__all__">Semua siswa</option>' +
    names.sort().map(n=>`<option value="${n}">${n}</option>`).join('');
  if(names.includes(prev)) sel.value=prev;
}
function renderDashboard(){
  document.getElementById('dashSyncNote').textContent = fbReady? '(tersambung)' : '(offline - cek firebaseConfig)';
  const allNames = new Set([
    ...gameStats.map(g=>g.studentName),
    ...quizResults.map(q=>q.studentName),
    ...miskonLog.map(m=>m.studentName)
  ].filter(Boolean));
  populateStudentSel([...allNames]);
  const filterName = document.getElementById('studentSel').value;
  const byStudent = arr => filterName==='__all__' ? arr : arr.filter(x=>x.studentName===filterName);

  const gameStatsL = byStudent(gameStats);
  const quizResultsF = byStudent(quizResults);
  const miskonL = byStudent(miskonLog);
  renderGameStatsTable(gameStatsL);
  const hasData = gameStatsL.length || quizResultsF.length || miskonL.length;
  document.getElementById('dashEmpty').style.display = hasData? 'none':'block';
  document.getElementById('dashContent').style.display = hasData? 'block':'none';
  if(!hasData) return;

  document.getElementById('kpiSessions').textContent = gameStatsL.length;
  const avgGameScore = gameStatsL.length? Math.round(gameStatsL.reduce((sum,g)=>sum+(Number(g.score)||0),0)/gameStatsL.length):0;
  document.getElementById('kpiGameScore').textContent = avgGameScore;
  const avgAcc = gameStatsL.length? Math.round(gameStatsL.reduce((s,g)=>s+g.accuracy,0)/gameStatsL.length):0;
  document.getElementById('kpiCompletion').textContent = avgAcc+'%';
  const allTimes = quizResultsF.flatMap(r=>r.answers.map(a=>a.timeSec));
  const avgSpeed = allTimes.length? (allTimes.reduce((a,b)=>a+b,0)/allTimes.length).toFixed(1):'0';
  document.getElementById('kpiSpeed').textContent = avgSpeed+'s';
  document.getElementById('kpiMiskon').textContent = miskonL.length;

  // speed per question
  const perQ = QUESTIONS.map((q,i)=>{
    const ts = quizResultsF.flatMap(r=>r.answers.filter(a=>a.q===i).map(a=>a.timeSec));
    return ts.length? (ts.reduce((a,b)=>a+b,0)/ts.length) : 0;
  });
  drawChart('chartSpeed','bar',{
    labels: QUESTIONS.map((q,i)=>'Soal '+(i+1)),
    datasets:[{label:'Waktu rata-rata (detik)', data:perQ, backgroundColor:'#2A9D8F'}]
  });

  // misconception mapping (by type across quiz + game WNB)
  const typeCounts={};
  quizResultsF.forEach(r=> r.answers.forEach(a=>{ if(a.misconception) typeCounts[a.misconception]=(typeCounts[a.misconception]||0)+1; }));
  const wnbGame = miskonL.filter(m=>m.type==='Whole Number Bias').length - quizResultsF.flatMap(r=>r.answers).filter(a=>a.misconception && a.misconception.includes('Whole Number Bias')).length;
  if(wnbGame>0) typeCounts['Whole Number Bias (Arena Gim)']=wnbGame;
  const labels=Object.keys(typeCounts).length? Object.keys(typeCounts):['Belum ada data'];
  const data=Object.keys(typeCounts).length? Object.values(typeCounts):[1];
  drawChart('chartMiskon','doughnut',{
    labels, datasets:[{data, backgroundColor:['#E76F51','#F2A93B','#7B6EF6','#3FA7D6','#8AC542']}]
  });

  // pre vs post
  const pre = quizResultsF.filter(r=>r.mode==='pretest');
  const post = quizResultsF.filter(r=>r.mode==='posttest');
  const avgPre = pre.length? Math.round(pre.reduce((s,r)=>s+r.score,0)/pre.length):0;
  const avgPost = post.length? Math.round(post.reduce((s,r)=>s+r.score,0)/post.length):0;
  drawChart('chartPrePost','bar',{
    labels:['Pretest','Posttest'],
    datasets:[{label:'Skor rata-rata (%)', data:[avgPre,avgPost], backgroundColor:['#F2A93B','#2A9D8F']}]
  }, true);
}
function renderGameStatsTable(records){
  const tbody=document.getElementById('gameStatsRows');
  tbody.replaceChildren();
  if(!records.length){
    const row=tbody.insertRow();
    const cell=row.insertCell();
    cell.colSpan=4;
    cell.className='empty';
    cell.textContent='Belum ada sesi gim untuk pilihan ini.';
    return;
  }
  records.forEach(record=>{
    const row=tbody.insertRow();
    [record.studentName || 'Anonim', record.level ?? '—', record.score ?? '—',
      record.accuracy==null? '—':`${record.accuracy}%`].forEach(value=>{
      row.insertCell().textContent=String(value);
    });
  });
}
function drawChart(id,type,data,horizontal){
  const ctx=document.getElementById(id).getContext('2d');
  if(charts[id]) charts[id].destroy();
  charts[id]=new Chart(ctx,{type, data, options:{
    indexAxis: horizontal? 'y':'x',
    plugins:{legend:{display:type==='doughnut'}},
    scales: type==='doughnut'? {} : {y:{beginAtZero:true}}
  }});
}
async function deleteAllDocs(collectionName){
  const snap = await getDocs(collection(db, collectionName));
  for(let start=0; start<snap.docs.length; start+=400){
    const batch = writeBatch(db);
    snap.docs.slice(start, start+400).forEach(doc=>batch.delete(doc.ref));
    await batch.commit();
  }
}
async function resetData(){
  if(!fbReady){ alert('Firebase belum tersambung, tidak bisa menghapus data server.'); return; }
  const filterName = document.getElementById('studentSel').value;
  const msg = filterName==='__all__'
    ? 'Hapus SEMUA data seluruh siswa dari server Firebase? Tindakan ini tidak bisa dibatalkan.'
    : `Hapus semua data milik "${filterName}" dari server Firebase? Tindakan ini tidak bisa dibatalkan.`;
  if(!confirm(msg)) return;
  try{
    if(filterName==='__all__'){
      await Promise.all(Object.values(FIRESTORE_COLLECTIONS).map(deleteAllDocs));
    } else {
      for(const col of Object.values(FIRESTORE_COLLECTIONS)){
        const snap = await getDocs(query(collection(db, col), where('studentName','==',filterName)));
        for(let start=0; start<snap.docs.length; start+=400){
          const batch = writeBatch(db);
          snap.docs.slice(start, start+400).forEach(doc=>batch.delete(doc.ref));
          await batch.commit();
        }
      }
    }
    // gameStats/quizResults/miskonLog akan otomatis diperbarui lewat listener realtime
  }catch(e){ console.error(e); alert('Gagal menghapus data: '+e.message); }
}

Object.assign(window, { checkMiskon, closeScaffold, startQuiz, renderDashboard, resetData });