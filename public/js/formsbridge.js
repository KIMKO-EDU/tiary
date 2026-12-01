// 서류출력실(iframe) ↔ 다이어리: 학년 방 양식 나누기
// 같은 주소에서 열린 서류출력실 창의 메시지만 받아요.
import { state, subscribe } from './store.js';
import { sharedForms, canDeleteForm, shareForm, getSharedForm, unshareForm, myUid } from './room.js';

let lastSent = '';
function frame() { return document.querySelector('#formsHost iframe'); }
function post(msg) { const f = frame(); if (f?.contentWindow) f.contentWindow.postMessage({ src: 'tiary-app', ...msg }, location.origin); }

function roomMsg() {
  const info = state.room?.info;
  return {
    type: 'room', inRoom: !!info, roomName: info?.name || '',
    list: info ? sharedForms().map(f => ({ id: f.id, name: f.name, emoji: f.emoji, byName: f.byName, classNo: f.classNo, status: f.status, mine: f.uid === myUid(), canDelete: canDeleteForm(f) })) : [],
  };
}
function pushRoom(force) {
  const m = roomMsg(), k = JSON.stringify(m);
  if (!force && k === lastSent) return;
  lastSent = k; post(m);
}

export function startFormsBridge() {
  subscribe(() => pushRoom(false));
  window.addEventListener('message', async e => {
    const f = frame();
    if (!f || e.source !== f.contentWindow || e.origin !== location.origin || !e.data || e.data.src !== 'tiary-forms') return;
    const d = e.data;
    try {
      if (d.type === 'hello') pushRoom(true);
      else if (d.type === 'share') {
        await shareForm(d.template, { replaceId: d.replaceId || null });
        post({ type: 'done', ok: true, msg: `"${d.template?.name || '양식'}"을 학년 방에 나눴어요.` });
      } else if (d.type === 'get') {
        const t = await getSharedForm(d.id);
        if (!t) throw new Error('체험 모드에서는 새로고침하면 나눈 양식 내용이 사라져요');
        post({ type: 'template', id: d.id, template: t });
      } else if (d.type === 'unshare') {
        await unshareForm(d.id);
        post({ type: 'done', ok: true, msg: '학년 방에서 내렸어요.' });
      }
    } catch (err) {
      console.error(err);
      post({ type: 'done', ok: false, msg: err?.message || '하지 못했어요.' });
    }
  });
}
