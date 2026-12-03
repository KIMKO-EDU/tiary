// 데이터 저장소
// - Firebase 설정이 있으면: 구글 로그인 + Firestore(users/{uid}/...)에 저장
// - 없으면: 체험 모드(이 브라우저 localStorage에 저장)
// 화면 코드는 이 파일의 함수만 쓰고, 어디에 저장되는지는 몰라도 돼요.
import * as CFG from './config.js';
// config.js에 없는 값이 있어도 앱이 멈추지 않게 기본값을 둬요
const { firebaseConfig, FIREBASE_READY } = CFG;
const AI_ENABLED = CFG.AI_ENABLED === true;
const FUNCTIONS_REGION = CFG.FUNCTIONS_REGION || 'asia-northeast3';

export const DEFAULT_PERIODS = [
  { start: '09:00', end: '09:40' }, { start: '09:50', end: '10:30' }, { start: '10:40', end: '11:20' },
  { start: '11:30', end: '12:10' }, { start: '13:00', end: '13:40' }, { start: '13:50', end: '14:30' },
];

export const state = {
  mode: FIREBASE_READY ? 'firebase' : 'local',
  user: null,             // { uid, name, email, photo }
  profile: null,          // { name, school, grade, classNo, periods, subjects, jeondam }
  items: [],              // 할 일·일정·행사
  timetable: null,        // { days, events, plan, imports }
  attendance: [],         // 출결: { date, endDate, no(번호), kind, reason, reasonText, docs } — 학생 이름은 저장하지 않아요
  journal: [],            // 학급일지 메모: { id:'n'+날짜, date, note }
  budgets: [],            // 예산: { name, year, total, memo, archived }
  notes: [],              // 노트: { title, body, pinned }
  lessons: [],            // 교과일지: { date, period, subject, unit, content, next, homework }
  tools: [],              // 교실 도구 저장값: { id:'seats', ... }
  budgetLogs: [],         // 예산 기록: { budgetId, date, kind:'spend'|'add', amount, title, vendor, status:'done'|'planned', receipt }
  room: null,             // 학년 방 (room.js가 채워요)
};

const listeners = new Set();
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
function emit() { listeners.forEach(fn => { try { fn(state); } catch (e) { console.error(e); } }); }

export const uid = (p = 'i') => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

function defaultProfile(user) {
  return { name: user?.name || '', school: '', grade: null, classNo: null, periods: DEFAULT_PERIODS, subjects: {}, jeondam: [] };
}

/* ---------------- 체험 모드(localStorage) ---------------- */
const LS = 'diary_local_v1';
export const local = {
  room: null,            // 체험 모드의 학년 방
  load() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } },
  save() {
    try { localStorage.setItem(LS, JSON.stringify({ profile: state.profile, items: state.items, timetable: state.timetable, attendance: state.attendance, journal: state.journal, budgets: state.budgets, budgetLogs: state.budgetLogs, notes: state.notes, lessons: state.lessons, tools: state.tools, localRoom: local.room })); }
    catch (e) { console.error(e); }
  },
};

/* ---------------- Firebase ---------------- */
let fb = null;   // { auth, db, api }
export function getFb() { return fb; }
export function emitChange() { emit(); }
export async function fbInit() {
  if (fb) return fb;
  const api = await import('../vendor/firebase.js');
  const app = api.initializeApp(firebaseConfig);
  const auth = api.getAuth(app);
  let db;
  try { db = api.initializeFirestore(app, { localCache: api.persistentLocalCache({ tabManager: api.persistentMultipleTabManager() }) }); }
  catch (e) { db = api.initializeFirestore(app, {}); }
  fb = { api, auth, db };
  return fb;
}
const userDoc = (...p) => fb.api.doc(fb.db, 'users', state.user.uid, ...p);

/* ---------------- 로그인 ---------------- */
export async function watchAuth(cb) {
  if (state.mode === 'local') {
    const d = local.load();
    state.user = { uid: 'local', name: d.profile?.name || '체험 사용자', email: '', photo: '' };
    state.profile = { ...defaultProfile(state.user), ...(d.profile || {}) };
    state.items = d.items || [];
    state.timetable = d.timetable || null;
    state.attendance = d.attendance || [];
    state.journal = d.journal || [];
    state.budgets = d.budgets || [];
    state.budgetLogs = d.budgetLogs || [];
    state.notes = d.notes || [];
    state.lessons = d.lessons || [];
    state.tools = d.tools || [];
    local.room = d.localRoom || null;
    cb(state.user); emit();
    return;
  }
  const { api, auth } = await fbInit();
  // 휴대폰 리디렉트 로그인에서 돌아왔을 때 오류가 있으면 로그인 화면에 보여 줘요
  api.getRedirectResult(auth).catch(e => { console.error(e); state.loginError = e?.code || 'redirect'; if (!state.user) cb(null); });
  api.onAuthStateChanged(auth, async u => {
    if (!u) { state.user = null; cb(null); return; }
    try { sessionStorage.removeItem('loginRedirect'); } catch (e) {}
    state.user = { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' };
    await loadAll();
    cb(state.user); emit();
  });
}
// 카카오톡·네이버·메신저 앱 안의 브라우저는 구글이 로그인을 막아요(403 disallowed_useragent)
export function inAppBrowser(ua = navigator.userAgent) {
  if (/KAKAOTALK/i.test(ua)) return '카카오톡';
  if (/NAVER\(inapp|NAVER/i.test(ua)) return '네이버 앱';
  if (/Line\//i.test(ua)) return '라인';
  if (/Instagram|FBAN|FBAV/i.test(ua)) return 'SNS 앱';
  if (/DaumApps|whale.*inapp|BAND\//i.test(ua)) return '앱';
  if (/Android/i.test(ua) && /; wv\)/.test(ua)) return '앱';
  return null;
}
// 로그인 화면이 뜰 때 미리 불러 둬요. 누르는 순간 바로 팝업을 열어야 휴대폰이 팝업을 막지 않아요.
export function preloadAuth() { if (FIREBASE_READY) fbInit().catch(() => {}); }
export async function signIn() {
  const { api, auth } = fb || await fbInit();
  const provider = new api.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  // 리디렉트 로그인은 앱 주소와 authDomain이 같을 때(Firebase Hosting의 firebaseapp.com 주소) 휴대폰에서 가장 잘 돼요.
  // 휴대폰에서는 팝업이 새 탭으로 열렸다가 결과를 못 돌려주는 일이 많아서, 그 주소라면 처음부터 리디렉트로 해요.
  const sameDomain = location.hostname === firebaseConfig.authDomain;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const redirect = async () => { try { sessionStorage.setItem('loginRedirect', '1'); } catch (e) {} await api.signInWithRedirect(auth, provider); };
  if (sameDomain && mobile) return redirect();
  try { await api.signInWithPopup(auth, provider); }
  catch (e) {
    if (e && /popup-blocked|popup-closed-by-user|cancelled-popup-request|operation-not-supported/.test(e.code || '') && sameDomain) return redirect();
    throw e;
  }
}
export async function signOutNow() {
  if (state.mode === 'local') return;
  const { api, auth } = await fbInit();
  await api.signOut(auth);
}

async function loadAll() {
  const { api } = fb;
  const col = n => api.getDocs(api.collection(fb.db, 'users', state.user.uid, n));
  const [p, t, its, att, jr, bg, bl, nt, ls, tl] = await Promise.all([
    api.getDoc(userDoc()), api.getDoc(userDoc('meta', 'timetable')), col('items'), col('attendance'), col('journal'), col('budgets'), col('budgetLogs'), col('notes'), col('lessons'), col('tools'),
  ]);
  state.attendance = att.docs.map(d => ({ id: d.id, ...d.data() }));
  state.journal = jr.docs.map(d => ({ id: d.id, ...d.data() }));
  state.budgets = bg.docs.map(d => ({ id: d.id, ...d.data() }));
  state.budgetLogs = bl.docs.map(d => ({ id: d.id, ...d.data() }));
  state.notes = nt.docs.map(d => ({ id: d.id, ...d.data() }));
  state.lessons = ls.docs.map(d => ({ id: d.id, ...d.data() }));
  state.tools = tl.docs.map(d => ({ id: d.id, ...d.data() }));
  state.profile = { ...defaultProfile(state.user), ...(p.exists() ? p.data().profile : {}) };
  state.timetable = t.exists() ? t.data() : null;
  state.items = its.docs.map(d => ({ id: d.id, ...d.data() }));
}

/* ---------------- 쓰기 ---------------- */
function clean(o) { return JSON.parse(JSON.stringify(o)); }  // undefined 제거

export async function saveProfile(patch) {
  state.profile = { ...state.profile, ...patch };
  emit();
  if (state.mode === 'local') return local.save();
  await fb.api.setDoc(userDoc(), { profile: clean(state.profile) }, { merge: true });
}

export async function saveItem(item) {
  const now = Date.now();
  const it = clean({ ...item, id: item.id || uid(), updatedAt: now, createdAt: item.createdAt || now });
  const i = state.items.findIndex(x => x.id === it.id);
  if (i >= 0) state.items[i] = it; else state.items.push(it);
  emit();
  if (state.mode === 'local') { local.save(); return it; }
  const { id, ...data } = it;
  await fb.api.setDoc(userDoc('items', id), data);
  return it;
}

export async function saveItems(list) {
  const now = Date.now();
  const saved = list.map(item => clean({ ...item, id: item.id || uid(), updatedAt: now, createdAt: item.createdAt || now }));
  saved.forEach(it => { const i = state.items.findIndex(x => x.id === it.id); if (i >= 0) state.items[i] = it; else state.items.push(it); });
  emit();
  if (state.mode === 'local') { local.save(); return saved; }
  for (let k = 0; k < saved.length; k += 400) {          // Firestore 한 번에 500건 제한
    const b = fb.api.writeBatch(fb.db);
    saved.slice(k, k + 400).forEach(({ id, ...data }) => b.set(userDoc('items', id), data));
    await b.commit();
  }
  return saved;
}

export async function deleteItem(id) {
  state.items = state.items.filter(x => x.id !== id);
  emit();
  if (state.mode === 'local') return local.save();
  await fb.api.deleteDoc(userDoc('items', id));
}

export async function saveTimetable(tt) {
  state.timetable = clean(tt);
  emit();
  if (state.mode === 'local') return local.save();
  await fb.api.setDoc(userDoc('meta', 'timetable'), state.timetable);
}

/* ---------------- 출결·학급일지 (컬렉션 공통) ---------------- */
const COLS = { attendance: 'attendance', journal: 'journal', budgets: 'budgets', budgetLogs: 'budgetLogs', notes: 'notes', lessons: 'lessons', tools: 'tools' };
export async function saveRecord(coll, rec) {
  if (!COLS[coll]) throw new Error('coll');
  const now = Date.now();
  const r = clean({ ...rec, id: rec.id || uid(coll[0]), updatedAt: now, createdAt: rec.createdAt || now });
  const arr = state[coll], i = arr.findIndex(x => x.id === r.id);
  if (i >= 0) arr[i] = r; else arr.push(r);
  emit();
  if (state.mode === 'local') { local.save(); return r; }
  const { id, ...data } = r;
  await fb.api.setDoc(userDoc(coll, id), data);
  return r;
}
export async function deleteRecord(coll, id) {
  if (!COLS[coll]) throw new Error('coll');
  state[coll] = state[coll].filter(x => x.id !== id);
  emit();
  if (state.mode === 'local') return local.save();
  await fb.api.deleteDoc(userDoc(coll, id));
}
export async function deleteItems(ids) {
  const set = new Set(ids);
  state.items = state.items.filter(x => !set.has(x.id));
  emit();
  if (state.mode === 'local') return local.save();
  for (let k = 0; k < ids.length; k += 400) {
    const b = fb.api.writeBatch(fb.db);
    ids.slice(k, k + 400).forEach(id => b.delete(userDoc('items', id)));
    await b.commit();
  }
}

/* ---------------- 메신저 글 AI 정리 (Firebase Functions) ---------------- */
export const aiAvailable = () => state.mode === 'firebase' && AI_ENABLED;
export async function callOrganize(payload) {
  const { api } = await fbInit();
  const fn = api.httpsCallable(api.getFunctions(undefined, FUNCTIONS_REGION), 'organizeMessage', { timeout: 60000 });
  const r = await fn(payload);
  return r.data;
}

/* ---------------- 백업 ---------------- */
export function exportAll() {
  return { kind: 'teacher-diary-backup', version: 1, exportedAt: new Date().toISOString(), profile: state.profile, items: state.items, timetable: state.timetable, attendance: state.attendance, journal: state.journal, budgets: state.budgets, budgetLogs: state.budgetLogs, notes: state.notes, lessons: state.lessons, tools: state.tools };
}
export async function importAll(data) {
  if (!data || data.kind !== 'teacher-diary-backup') throw new Error('backup');
  if (data.profile) await saveProfile(data.profile);
  if (Array.isArray(data.items)) await saveItems(data.items.filter(x => x && x.title));
  if (data.timetable) await saveTimetable(data.timetable);
  for (const r of (Array.isArray(data.attendance) ? data.attendance : [])) if (r && r.date && r.no) await saveRecord('attendance', r);
  for (const r of (Array.isArray(data.journal) ? data.journal : [])) if (r && r.date) await saveRecord('journal', r);
  for (const r of (Array.isArray(data.budgets) ? data.budgets : [])) if (r && r.name) await saveRecord('budgets', r);
  for (const r of (Array.isArray(data.budgetLogs) ? data.budgetLogs : [])) if (r && r.budgetId) await saveRecord('budgetLogs', r);
  for (const k of ['notes', 'lessons', 'tools']) for (const r of (Array.isArray(data[k]) ? data[k] : [])) if (r && r.id) await saveRecord(k, r);
}
