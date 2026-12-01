// 학년 방: 학년부장(방장)이 시간표 변경·학년 일정을 올리고, 같은 학년 선생님들이 보고 NEIS 반영을 체크해요.
// Firestore 구조
//   invites/{초대코드}            { roomId, roomName, ownerUid, ownerName, active }
//   rooms/{roomId}                { name, school, grade, year, ownerUid, ownerName, inviteCode }
//   rooms/{roomId}/members/{uid}  { uid, name, email, classNo, role:'owner'|'member', invite }
//   rooms/{roomId}/changes/{id}   시간표 변경 (방장만 쓰기)
//   rooms/{roomId}/events/{id}    학년 일정·행사 (방장만 쓰기)
//   rooms/{roomId}/checks/{변경id__uid}  NEIS 반영 체크 (본인 것만 쓰기)
//   rooms/{roomId}/requests/{id}  변경 요청 (구성원이 쓰고 방장이 답함)
// 권한은 화면이 아니라 firestore.rules에서 막아요.
import { state, uid, saveProfile, getFb, fbInit, emitChange, local } from './store.js';
import { toast } from './ui.js';

const EMPTY = () => ({ info: null, role: null, members: [], changes: [], events: [], checks: [], requests: [], forms: [], ready: false, error: null });
let unsubs = [];
let previewMember = false;          // 체험 모드: 구성원 화면 미리보기

export function room() { return state.room; }
export function inRoom() { return !!state.room?.info; }
export function isOwner() { return !!state.room?.info && state.room.role === 'owner' && !previewMember; }
export function myUid() { return state.user?.uid; }
export function myClass() { return Number(state.profile?.classNo) || null; }
export function setPreviewMember(v) { previewMember = !!v; emitChange(); }
export function isPreviewMember() { return previewMember; }

function clean(o) { return JSON.parse(JSON.stringify(o)); }
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  const a = new Uint32Array(8); crypto.getRandomValues(a);
  return [...a].map(n => CODE_CHARS[n % CODE_CHARS.length]).join('');
}
export function inviteLink(code) { return `${location.origin}${location.pathname}#join=${code}`; }

/* ---------------- 시작·구독 ---------------- */
export async function startRoom() {
  stopRoom();
  state.room = EMPTY();
  const rid = state.profile?.roomId;
  if (!rid) { state.room.ready = true; emitChange(); return; }
  if (state.mode === 'local') {
    const L = local.room;
    if (L && L.info) Object.assign(state.room, clean(L), { role: 'owner' });
    state.room.ready = true; emitChange(); return;
  }
  const { api, db } = await fbInit();
  try {
    const r = await api.getDoc(api.doc(db, 'rooms', rid));
    if (!r.exists()) { await saveProfile({ roomId: null }); state.room.ready = true; state.room.error = '학년 방이 닫혔어요.'; emitChange(); return; }
    state.room.info = { id: rid, ...r.data() };
    state.room.role = r.data().ownerUid === myUid() ? 'owner' : 'member';
  } catch (e) {
    console.error(e);
    if (e?.code === 'permission-denied') await saveProfile({ roomId: null });   // 내보내졌거나 방이 닫힘
    state.room.ready = true;
    state.room.error = '학년 방에 들어갈 수 없어요. 방장이 내보냈거나 방이 닫혔을 수 있어요.';
    emitChange(); return;
  }
  const first = {};
  const listen = (name, sortKey) => {
    first[name] = true;
    unsubs.push(api.onSnapshot(api.collection(db, 'rooms', rid, name), snap => {
      const list = snap.docs.map(d => ({ id: d.id, ...d.data() }));
      if (sortKey) list.sort((a, b) => String(a[sortKey] || '').localeCompare(String(b[sortKey] || '')));
      if (!first[name]) notifyNew(name, snap);
      first[name] = false;
      state.room[name] = list;
      state.room.ready = true;
      emitChange();
    }, err => {
      console.error(name, err);
      state.room.error = '학년 방 내용을 불러오지 못했어요. 방에서 나가졌을 수 있어요.';
      emitChange();
    }));
  };
  listen('members', 'classNo'); listen('changes', 'date'); listen('events', 'date'); listen('checks'); listen('requests', 'createdAt'); listen('forms', 'name');
}
export function stopRoom() { unsubs.forEach(u => { try { u(); } catch (e) {} }); unsubs = []; }

// 새로 올라온 변경·일정·요청을 알려 줘요 (앱을 띄워 둔 동안)
function notifyNew(name, snap) {
  const added = snap.docChanges().filter(c => c.type === 'added' && c.doc.data().createdBy !== myUid()).map(c => c.doc.data());
  if (!added.length) return;
  const label = { changes: '시간표 변경', events: '학년 일정', requests: '변경 요청', forms: '공유 양식' }[name];
  if (!label) return;
  if (name === 'requests' && !isOwner()) return;
  const first = added[0];
  const msg = `${label}: ${first.title || first.text || first.name || ''}${added.length > 1 ? ` 외 ${added.length - 1}건` : ''}`;
  toast(msg);
  try {
    if ('Notification' in window && Notification.permission === 'granted') new Notification('우리반 다이어리 · 학년 방', { body: msg, tag: 'room-' + name });
  } catch (e) {}
}
export async function askNotify() {
  if (!('Notification' in window)) { toast('이 브라우저는 알림을 지원하지 않아요'); return false; }
  const p = await Notification.requestPermission();
  toast(p === 'granted' ? '새 소식이 오면 알림을 띄울게요' : '알림이 꺼져 있어요. 주소창 왼쪽 자물쇠에서 켤 수 있어요.');
  return p === 'granted';
}

/* ---------------- 쓰기 공통 ---------------- */
function localSave() { local.room = clean({ ...state.room, ready: undefined, error: undefined }); local.save(); emitChange(); }
async function put(name, obj) {
  const now = Date.now();
  const o = clean({ ...obj, id: obj.id || uid(name[0]), updatedAt: now, createdAt: obj.createdAt || now, createdBy: obj.createdBy || myUid() });
  const arr = state.room[name], i = arr.findIndex(x => x.id === o.id);
  if (i >= 0) arr[i] = o; else arr.push(o);
  if (state.mode === 'local') { localSave(); return o; }
  emitChange();
  const { api, db } = getFb();
  const { id, ...data } = o;
  await api.setDoc(api.doc(db, 'rooms', state.room.info.id, name, id), data);
  return o;
}
async function del(name, id) {
  state.room[name] = state.room[name].filter(x => x.id !== id);
  if (state.mode === 'local') { localSave(); return; }
  emitChange();
  const { api, db } = getFb();
  await api.deleteDoc(api.doc(db, 'rooms', state.room.info.id, name, id));
}
function needOwner() { if (!isOwner()) throw new Error('학년부장(방장)만 할 수 있어요'); }

/* ---------------- 방 만들기·들어가기·나가기 ---------------- */
export async function createRoom({ name, school, grade, year }) {
  const me = { uid: myUid(), name: state.profile?.name || state.user?.name || '', email: state.user?.email || '' };
  const code = newCode();
  const info = clean({ name, school: school || '', grade: Number(grade) || null, year: Number(year) || null, ownerUid: me.uid, ownerName: me.name, inviteCode: code, createdAt: Date.now() });
  const member = { ...me, classNo: myClass(), role: 'owner', joinedAt: Date.now() };
  if (state.mode === 'local') {
    const rid = uid('r');
    state.room = { ...EMPTY(), info: { id: rid, ...info }, role: 'owner', members: [{ id: me.uid, ...member }], ready: true };
    localSave();
    await saveProfile({ roomId: rid });
    return rid;
  }
  const { api, db } = await fbInit();
  const ref = api.doc(api.collection(db, 'rooms'));
  await api.setDoc(ref, info);
  await api.setDoc(api.doc(db, 'rooms', ref.id, 'members', me.uid), member);
  await api.setDoc(api.doc(db, 'invites', code), { roomId: ref.id, roomName: name, ownerUid: me.uid, ownerName: me.name, active: true, createdAt: Date.now() });
  await saveProfile({ roomId: ref.id });
  await startRoom();
  return ref.id;
}

export async function lookupInvite(code) {
  code = String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8) return null;
  if (state.mode === 'local') return null;
  const { api, db } = await fbInit();
  try {
    const s = await api.getDoc(api.doc(db, 'invites', code));
    if (!s.exists() || !s.data().active) return null;
    return { code, ...s.data() };
  } catch (e) { console.error(e); return null; }
}

export async function joinRoom(inv, classNo) {
  const { api, db } = await fbInit();
  if (classNo) await saveProfile({ classNo: Number(classNo) });
  await api.setDoc(api.doc(db, 'rooms', inv.roomId, 'members', myUid()), {
    uid: myUid(), name: state.profile?.name || state.user?.name || '', email: state.user?.email || '',
    classNo: myClass(), role: 'member', invite: inv.code, joinedAt: Date.now(),
  });
  await saveProfile({ roomId: inv.roomId });
  await startRoom();
}

export async function leaveRoom() {
  const info = state.room?.info; if (!info) return;
  if (state.mode === 'local') {
    local.room = null; local.save();
    stopRoom(); state.room = { ...EMPTY(), ready: true };
    await saveProfile({ roomId: null }); return;
  }
  const { api, db } = getFb();
  stopRoom();
  if (state.room.role === 'owner') {
    // 방장이 나가면 방을 닫아요. 초대 코드도 막아요.
    try { await api.setDoc(api.doc(db, 'invites', info.inviteCode), { active: false }, { merge: true }); } catch (e) { console.error(e); }
    await api.deleteDoc(api.doc(db, 'rooms', info.id));
  } else {
    try { await api.deleteDoc(api.doc(db, 'rooms', info.id, 'members', myUid())); } catch (e) { console.error(e); }
  }
  state.room = { ...EMPTY(), ready: true };
  await saveProfile({ roomId: null });
}

export async function renewInvite() {
  needOwner();
  const info = state.room.info, code = newCode();
  if (state.mode === 'local') { info.inviteCode = code; localSave(); return code; }
  const { api, db } = getFb();
  await api.setDoc(api.doc(db, 'invites', code), { roomId: info.id, roomName: info.name, ownerUid: myUid(), ownerName: info.ownerName, active: true, createdAt: Date.now() });
  try { await api.setDoc(api.doc(db, 'invites', info.inviteCode), { active: false }, { merge: true }); } catch (e) { console.error(e); }
  await api.updateDoc(api.doc(db, 'rooms', info.id), { inviteCode: code });
  info.inviteCode = code; emitChange();
  return code;
}

export async function updateMyMember(patch) {
  const me = state.room.members.find(m => m.id === myUid() || m.uid === myUid());
  if (!me) return;
  return put('members', { ...me, ...patch, id: myUid() });
}
export async function removeMember(memberUid) { needOwner(); if (memberUid === myUid()) return; return del('members', memberUid); }

/* ---------------- 시간표 변경 (방장만) ---------------- */
// change: { date, classNos:[반] (빈 배열 = 학년 전체), slots:[{p:교시, to:'과목 약자나 이름'}], title, memo, status:'active'|'cancelled' }
export async function saveChange(ch) { needOwner(); return put('changes', { status: 'active', classNos: [], slots: [], ...ch }); }
export async function cancelChange(id) {
  needOwner();
  const c = state.room.changes.find(x => x.id === id); if (!c) return;
  return put('changes', { ...c, status: 'cancelled', cancelledAt: Date.now() });
}
export async function deleteChange(id) { needOwner(); return del('changes', id); }

export function changeTargets(ch, cls = myClass()) {
  if (!ch.classNos || !ch.classNos.length) return true;
  return !!cls && ch.classNos.includes(cls);
}
// 그날 내 반에 적용되는 변경(취소 안 된 것)
export function myChangesOn(date) {
  if (!state.room?.info) return [];
  return state.room.changes.filter(c => c.date === date && c.status !== 'cancelled' && changeTargets(c));
}

/* ---------------- NEIS 반영 체크 (본인 것만) ---------------- */
const checkId = (changeId, u = myUid()) => `${changeId}__${u}`;
export function isChecked(changeId, u = myUid()) { return state.room?.checks?.some(k => k.id === checkId(changeId, u)); }
export async function setCheck(changeId, done) {
  const id = checkId(changeId);
  if (done) return put('checks', { id, changeId, uid: myUid(), classNo: myClass(), name: state.profile?.name || '', at: Date.now() });
  return del('checks', id);
}
// 아직 NEIS 체크 안 한 내 반 변경 (오늘 이후 + 지난 2주)
export function uncheckedMine(today) {
  if (!state.room?.info) return [];
  return state.room.changes.filter(c => c.status !== 'cancelled' && changeTargets(c) && !isChecked(c.id) && c.date >= addDaysS(today, -14))
    .sort((a, b) => a.date.localeCompare(b.date));
}
function addDaysS(s, n) { const d = new Date(s + 'T00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

/* ---------------- 학년 일정 (방장만) ---------------- */
export async function saveRoomEvent(ev) { needOwner(); return put('events', ev); }
export async function deleteRoomEvent(id) { needOwner(); return del('events', id); }

/* ---------------- 변경 요청 ---------------- */
export async function sendRequest({ text, date }) {
  return put('requests', { text, date: date || null, uid: myUid(), name: state.profile?.name || state.user?.name || '', classNo: myClass(), status: 'open' });
}
export async function answerRequest(id, status, reply) {
  needOwner();
  const r = state.room.requests.find(x => x.id === id); if (!r) return;
  return put('requests', { ...r, status, reply: reply || null, answeredAt: Date.now() });
}
export async function deleteRequest(id) { return del('requests', id); }

/* ---------------- 서류 양식 나누기 ---------------- */
// rooms/{r}/forms/{id}            { name, emoji, uid, byName, parts, size, status:'uploading'|'ready' }
// rooms/{r}/forms/{id}/parts/{n}  { d: 양식 JSON 조각 }  (양식에 배경 그림이 들어 있어 1MB를 넘을 수 있어서 나눠 저장해요)
const PART = 500000;
const MAX_FORM = 8 * 1024 * 1024;
export function sharedForms() { return (state.room?.forms || []).filter(f => f.status !== 'uploading' || f.uid === myUid()); }
export function canDeleteForm(f) { return f.uid === myUid() || state.room?.role === 'owner'; }

export async function shareForm(tpl, { replaceId } = {}) {
  if (!state.room?.info) throw new Error('학년 방에 들어가 있지 않아요');
  const json = JSON.stringify(tpl);
  if (json.length > MAX_FORM) throw new Error('양식이 너무 커요(8MB까지). 그림 쪽수를 줄여 주세요');
  const chunks = []; for (let i = 0; i < json.length; i += PART) chunks.push(json.slice(i, i + PART));
  const meta = { name: String(tpl.name || '양식').slice(0, 60), emoji: tpl.emoji || '📄', uid: myUid(), byName: state.profile?.name || state.user?.name || '',
    classNo: myClass(), parts: chunks.length, size: json.length, pages: (tpl.pages || []).length };
  const id = replaceId || uid('f');
  if (state.mode === 'local') {
    local.formBodies = local.formBodies || {}; local.formBodies[id] = json;
    await put('forms', { ...meta, id, status: 'ready' });
    return id;
  }
  const { api, db } = getFb();
  const base = ['rooms', state.room.info.id, 'forms', id];
  await api.setDoc(api.doc(db, ...base), { ...meta, status: 'uploading', createdBy: myUid(), createdAt: Date.now(), updatedAt: Date.now() });
  for (let i = 0; i < chunks.length; i++) await api.setDoc(api.doc(db, ...base, 'parts', String(i)), { d: chunks[i] });
  await api.updateDoc(api.doc(db, ...base), { status: 'ready', updatedAt: Date.now() });
  return id;
}

export async function getSharedForm(id) {
  const f = (state.room?.forms || []).find(x => x.id === id);
  if (!f) throw new Error('양식을 찾지 못했어요');
  if (state.mode === 'local') return JSON.parse(local.formBodies?.[id] || 'null');
  const { api, db } = getFb();
  const parts = [];
  for (let i = 0; i < f.parts; i++) {
    const s = await api.getDoc(api.doc(db, 'rooms', state.room.info.id, 'forms', id, 'parts', String(i)));
    if (!s.exists()) throw new Error('양식 일부가 없어요. 올린 선생님께 다시 공유해 달라고 해 주세요');
    parts.push(s.data().d);
  }
  return JSON.parse(parts.join(''));
}

export async function unshareForm(id) {
  const f = (state.room?.forms || []).find(x => x.id === id); if (!f) return;
  if (!canDeleteForm(f)) throw new Error('올린 선생님이나 학년부장만 지울 수 있어요');
  if (state.mode === 'local') { if (local.formBodies) delete local.formBodies[id]; return del('forms', id); }
  const { api, db } = getFb();
  for (let i = 0; i < (f.parts || 0); i++) { try { await api.deleteDoc(api.doc(db, 'rooms', state.room.info.id, 'forms', id, 'parts', String(i))); } catch (e) { console.error(e); } }
  return del('forms', id);
}
