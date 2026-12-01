// 노트: 회의 메모, 업무 정리, 아이디어. 적으면 바로 저장돼요.
import { $, $$, esc, toast } from '../ui.js';
import { state, subscribe, saveRecord, deleteRecord } from '../store.js';

const ui = { sel: null, q: '' };
let timer = null, pending = null;

const firstLine = n => (n.title || (n.body || '').split('\n').find(l => l.trim()) || '빈 노트').trim().slice(0, 60);
const when = ts => {
  if (!ts) return '';
  const d = new Date(ts), now = new Date();
  return d.toDateString() === now.toDateString() ? d.toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit' }) : `${d.getMonth() + 1}/${d.getDate()}`;
};
function sorted() {
  const q = ui.q.trim().toLowerCase();
  return state.notes.filter(n => !q || `${n.title || ''}\n${n.body || ''}`.toLowerCase().includes(q))
    .sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
}
function flush() {
  if (!pending) return;
  const p = pending; pending = null; clearTimeout(timer);
  return saveRecord('notes', p);
}

export function render(root) {
  const draw = () => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) { drawList(root); return; }
    const list = sorted();
    if (!state.notes.some(n => n.id === ui.sel)) ui.sel = list[0]?.id || null;
    root.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h1 class="h" style="font-size:28px">노트</h1>
        <button type="button" class="btn main" id="nNew">＋ 새 노트</button>
      </div>
      <div class="notes">
        <aside class="card nlist-wrap">
          <input id="nQ" type="search" placeholder="찾기" value="${esc(ui.q)}" aria-label="노트 찾기" class="nq">
          <div id="nList" class="nlist"></div>
        </aside>
        <section class="card pop nedit" id="nEdit"></section>
      </div>`;
    $('#nNew', root).onclick = async () => { await flush(); const n = await saveRecord('notes', { title: '', body: '', pinned: false }); ui.sel = n.id; draw(); setTimeout(() => $('#nTitle')?.focus(), 0); };
    $('#nQ', root).oninput = e => { ui.q = e.target.value; drawList(root); };
    drawList(root); drawEditor(root);
  };
  draw();
  const un = subscribe(draw);
  const bye = () => flush();
  addEventListener('pagehide', bye);
  return () => { flush(); un(); removeEventListener('pagehide', bye); };
}

function drawList(root) {
  const el = $('#nList', root); if (!el) return;
  const list = sorted();
  el.innerHTML = list.map(n => `<button type="button" class="nitem ${n.id === ui.sel ? 'sel' : ''}" data-n="${esc(n.id)}">
    <b>${n.pinned ? '📌 ' : ''}${esc(firstLine(n))}</b>
    <span class="note">${esc(when(n.updatedAt))} · ${esc((n.body || '').replace(/\s+/g, ' ').slice(0, 40))}</span></button>`).join('')
    || `<div class="empty">${ui.q ? '찾는 노트가 없어요' : '노트가 없어요'}</div>`;
  $$('[data-n]', el).forEach(b => b.onclick = async () => { await flush(); ui.sel = b.dataset.n; drawList(root); drawEditor(root); });
}

function drawEditor(root) {
  const el = $('#nEdit', root); if (!el) return;
  const n = state.notes.find(x => x.id === ui.sel);
  if (!n) { el.innerHTML = '<div class="empty">왼쪽에서 노트를 고르거나 새 노트를 만드세요</div>'; return; }
  el.innerHTML = `
    <div class="row" style="justify-content:space-between">
      <input id="nTitle" type="text" value="${esc(n.title || '')}" placeholder="제목" aria-label="제목" class="ntitle">
      <div class="row">
        <button type="button" class="btn sm" id="nPin" aria-pressed="${!!n.pinned}">${n.pinned ? '📌 고정됨' : '📌 위에 고정'}</button>
        <button type="button" class="btn sm" id="nCheck" title="줄 앞에 □를 붙여 할 일 목록으로">☐ 체크 목록</button>
        <button type="button" class="btn sm warn" id="nDel">지우기</button>
      </div>
    </div>
    <textarea id="nBody" class="nbody" placeholder="적으면 바로 저장돼요. 줄 앞의 □를 누르면 ☑로 바뀌어요." aria-label="내용">${esc(n.body || '')}</textarea>
    <span class="note" id="nMsg">${n.updatedAt ? '저장됨 · ' + esc(new Date(n.updatedAt).toLocaleString('ko-KR')) : ''}</span>`;
  const title = $('#nTitle', el), body = $('#nBody', el), msg = $('#nMsg', el);
  const queue = () => {
    pending = { ...n, ...(pending || {}), title: title.value, body: body.value };
    msg.textContent = '적는 중…';
    clearTimeout(timer);
    timer = setTimeout(async () => { await flush(); msg.textContent = '저장됨 · ' + new Date().toLocaleTimeString('ko-KR'); drawList(root); }, 700);
  };
  title.oninput = queue; body.oninput = queue;
  // □ ↔ ☑ 누르기
  body.onclick = () => {
    const pos = body.selectionStart, v = body.value;
    const ls = v.lastIndexOf('\n', pos - 1) + 1;
    if (pos - ls > 1) return;
    const ch = v[ls];
    if (ch !== '□' && ch !== '☑') return;
    body.value = v.slice(0, ls) + (ch === '□' ? '☑' : '□') + v.slice(ls + 1);
    body.setSelectionRange(pos, pos); queue();
  };
  body.onkeydown = e => {   // 체크 줄에서 엔터 → 다음 줄도 □
    if (e.key !== 'Enter' || e.isComposing) return;
    const pos = body.selectionStart, v = body.value, ls = v.lastIndexOf('\n', pos - 1) + 1, line = v.slice(ls, pos);
    if (!/^[□☑] /.test(line)) return;
    e.preventDefault();
    if (line.trim().length <= 1) { body.value = v.slice(0, ls) + v.slice(pos); body.setSelectionRange(ls, ls); }
    else { body.value = v.slice(0, pos) + '\n□ ' + v.slice(pos); body.setSelectionRange(pos + 3, pos + 3); }
    queue();
  };
  $('#nCheck', el).onclick = () => {
    const s = body.selectionStart, e2 = body.selectionEnd, v = body.value;
    const ls = v.lastIndexOf('\n', s - 1) + 1, le = v.indexOf('\n', e2) < 0 ? v.length : v.indexOf('\n', e2);
    const block = v.slice(ls, le).split('\n').map(l => /^[□☑] /.test(l) ? l.slice(2) : '□ ' + l).join('\n');
    body.value = v.slice(0, ls) + block + v.slice(le); body.focus(); queue();
  };
  $('#nPin', el).onclick = async () => { await flush(); await saveRecord('notes', { ...state.notes.find(x => x.id === n.id), pinned: !n.pinned }); };
  $('#nDel', el).onclick = async () => {
    await flush();
    const cur = state.notes.find(x => x.id === n.id);
    await deleteRecord('notes', n.id); ui.sel = null;
    toast('노트를 지웠어요', { label: '되돌리기', run: () => { ui.sel = cur.id; saveRecord('notes', cur); } });
  };
}
