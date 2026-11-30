// 데이터 저장소
// - Firebase 설정이 있으면: 구글 로그인 + Firestore(users/{uid}/...)에 저장
// - 없으면: 체험 모드(이 브라우저 localStorage에 저장)
// 화면 코드는 이 파일의 함수만 쓰고, 어디에 저장되는지는 몰라도 돼요.
import { firebaseConfig, FIREBASE_READY } from './config.js';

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
const local = {
  load() { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } },
  save() {
    try { localStorage.setItem(LS, JSON.stringify({ profile: state.profile, items: state.items, timetable: state.timetable })); }
    catch (e) { console.error(e); }
  },
};

/* ---------------- Firebase ---------------- */
let fb = null;   // { auth, db, api }
async function fbInit() {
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
    cb(state.user); emit();
    return;
  }
  const { api, auth } = await fbInit();
  api.onAuthStateChanged(auth, async u => {
    if (!u) { state.user = null; cb(null); return; }
    state.user = { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '' };
    await loadAll();
    cb(state.user); emit();
  });
}
export async function signIn() {
  const { api, auth } = await fbInit();
  const provider = new api.GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  try { await api.signInWithPopup(auth, provider); }
  catch (e) {
    if (e && /popup/.test(e.code || '')) await api.signInWithRedirect(auth, provider);
    else throw e;
  }
}
export async function signOutNow() {
  if (state.mode === 'local') return;
  const { api, auth } = await fbInit();
  await api.signOut(auth);
}

async function loadAll() {
  const { api } = fb;
  const [p, t, its] = await Promise.all([
    api.getDoc(userDoc()), api.getDoc(userDoc('meta', 'timetable')), api.getDocs(api.collection(fb.db, 'users', state.user.uid, 'items')),
  ]);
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

/* ---------------- 백업 ---------------- */
export function exportAll() {
  return { kind: 'teacher-diary-backup', version: 1, exportedAt: new Date().toISOString(), profile: state.profile, items: state.items, timetable: state.timetable };
}
export async function importAll(data) {
  if (!data || data.kind !== 'teacher-diary-backup') throw new Error('backup');
  if (data.profile) await saveProfile(data.profile);
  if (Array.isArray(data.items)) await saveItems(data.items.filter(x => x && x.title));
  if (data.timetable) await saveTimetable(data.timetable);
}
