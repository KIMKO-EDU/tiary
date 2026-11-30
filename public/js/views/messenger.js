// 메신저 글 정리: 붙여넣기 → (AI 또는 규칙) 후보 → 확인 창에서 고르기 → 고른 것만 달력에
import { $, $$, esc, toast, modal } from '../ui.js';
import { state, saveItems, deleteItems, aiAvailable, callOrganize } from '../store.js';
import { extractFromMessage, findDup, gradesMentioned } from '../msgparse.js';
import { TYPE_LABEL } from '../quickparse.js';
import { today, fmtKo } from '../dates.js';
import { periods, roomItems } from '../school.js';
import { isOwner, saveRoomEvent } from '../room.js';

let lastText = '';

export function openMessenger() {
  const ai = aiAvailable();
  const m = modal(`
    <h2 class="h" style="font-size:22px">메신저 글 정리</h2>
    <p class="note" style="margin:0">메신저 공지를 통째로 붙여 넣으세요. 날짜가 있는 할 일·일정·행사를 골라 <b>먼저 보여 드리고</b>, 고른 것만 달력에 넣어요.</p>
    <textarea id="mText" rows="12" placeholder="여기에 붙여 넣기 (Ctrl+V)" style="border:2px solid var(--ink);border-radius:12px;padding:10px;font-size:14px;line-height:1.6">${esc(lastText)}</textarea>
    <div class="row">
      <button type="button" class="btn sm" id="mPaste">클립보드에서 붙여넣기</button>
      ${ai ? `<label class="row note" style="font-weight:700"><input type="checkbox" id="mAi" checked style="width:18px;height:18px"> AI로 정리</label>` : ''}
      <span class="note" style="flex:1">${ai ? 'AI로 정리하면 글이 AI 서비스로 보내져요. <b>학생 이름 같은 개인정보는 지우고</b> 붙여 넣어 주세요. 끄면 이 컴퓨터에서 규칙으로만 정리해요.' : '이 컴퓨터 안에서 규칙으로 정리해요. 글은 어디로도 보내지지 않아요.'}</span>
    </div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="mNo">취소</button><button type="button" class="btn main" id="mGo">정리하기</button></div>`, { wide: false });
  m.querySelector('.card').style.maxWidth = '720px';
  $('#mNo', m).onclick = () => m.close();
  $('#mPaste', m).onclick = async () => {
    try { $('#mText', m).value = await navigator.clipboard.readText(); } catch (e) { toast('브라우저가 막았어요. 칸을 누르고 Ctrl+V 해 주세요'); $('#mText', m).focus(); }
  };
  $('#mGo', m).onclick = async () => {
    const text = $('#mText', m).value.replace(/\r/g, '');
    if (!text.trim()) { toast('글을 붙여 넣어 주세요'); return; }
    lastText = text;
    const useAi = ai && $('#mAi', m)?.checked;
    const btn = $('#mGo', m); btn.disabled = true; btn.textContent = useAi ? 'AI가 읽는 중…' : '정리하는 중…';
    let cands, source = 'rule';
    try {
      if (useAi) { cands = await viaAi(text); source = 'ai'; }
    } catch (e) {
      console.error(e);
      toast(/resource-exhausted/.test(e?.code || '') ? '오늘 AI 정리 횟수를 다 썼어요. 규칙으로 정리할게요' : 'AI 정리에 실패해서 규칙으로 정리할게요');
    }
    if (!cands) cands = extractFromMessage(text, ctx());
    m.close();
    review(text, cands, source);
  };
}

function ctx() {
  return { today: today(), periods: periods(), grade: state.profile?.grade || null, existing: existingAll() };
}
function existingAll() { return state.items.concat(roomItems()).filter(x => x.date); }

async function viaAi(text) {
  const p = state.profile || {};
  const masked = text.replace(/01[016789][-\s.]?\d{3,4}[-\s.]?\d{4}/g, '[전화번호]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[이메일]');
  const r = await callOrganize({ text: masked, today: today(), grade: p.grade || null, classNo: p.classNo || null, school: p.school || '' });
  const ex = existingAll();
  let from = 0;
  return (r.items || []).map((x, i) => {
    let start = -1, end = -1;
    if (x.quote) { start = text.indexOf(x.quote, from); if (start < 0) start = text.indexOf(x.quote); if (start >= 0) { end = start + x.quote.length; from = end; } }
    const grades = Array.isArray(x.grades) ? x.grades.map(Number).filter(Boolean) : gradesMentioned(x.quote || '');
    const g = Number(p.grade) || null;
    const notMine = !!g && grades.length > 0 && !grades.includes(g);
    const c = { id: 'a' + i, type: TYPE_LABEL[x.type] ? x.type : 'todo', title: String(x.title || '').slice(0, 80), date: valid(x.date), endDate: valid(x.endDate),
      time: validT(x.time), endTime: validT(x.endTime), period: null, deadline: !!x.deadline, start, end,
      confidence: ['high', 'mid', 'low'].includes(x.confidence) ? x.confidence : 'mid', grades, notMine, why: x.note ? [String(x.note)] : [], quote: x.quote || '' };
    if (start < 0) { c.confidence = 'low'; c.why.push('원문에서 위치를 못 찾았어요'); }
    if (notMine) c.why.push(`${grades.join('·')}학년 대상이에요`);
    c.dup = c.date ? findDup(c, ex) : null;
    if (c.dup) c.why.push('이미 달력에 있어요');
    c.on = !!c.date && !notMine && !c.dup;
    return c;
  });
}
const valid = s => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)) ? s : null;
const validT = s => (typeof s === 'string' && /^\d{2}:\d{2}$/.test(s)) ? s : null;

/* ---------------- 확인 창 ---------------- */
const CONF = { high: ['확실', '#15803d'], mid: ['보통', '#b45309'], low: ['확인 필요', '#b91c1c'] };

function review(text, cands, source) {
  const owner = isOwner();
  const m = modal(`
    <div class="row" style="justify-content:space-between">
      <div><h2 class="h" style="font-size:24px">이렇게 찾았어요</h2>
        <div class="note" id="rvSum"></div></div>
      <button type="button" class="btn sm" data-x>닫기</button>
    </div>
    <div class="rv">
      <section class="rv-src" aria-label="원문"><h3>원문 <span class="note">· 칠한 곳을 누르면 해당 카드로 가요</span></h3><div class="src" id="rvSrc"></div></section>
      <section class="rv-cards" aria-label="후보"><h3>달력에 넣을 것 <span class="note">· ${source === 'ai' ? 'AI가 정리' : '규칙으로 정리'} · 고쳐서 넣을 수 있어요</span></h3>
        <div id="rvList" class="rv-list"></div>
        <button type="button" class="btn sm" id="rvAdd" style="align-self:flex-start">＋ 직접 하나 더</button></section>
    </div>
    <div class="row" style="justify-content:flex-end;border-top:2px solid var(--line);padding-top:10px">
      ${owner ? '<label class="row note" style="flex:1;font-weight:700"><input type="checkbox" id="rvRoom" style="width:18px;height:18px"> 고른 것을 학년 방에도 올리기 (학년 선생님들 달력에 보여요)</label>' : '<span style="flex:1"></span>'}
      <button type="button" class="btn" id="rvBack">다시 붙여넣기</button>
      <button type="button" class="btn main" id="rvSave">넣기</button>
    </div>`, { wide: true });
  const list = cands.map(c => ({ ...c }));

  const drawSrc = () => {
    const marks = list.filter(c => c.start >= 0).sort((a, b) => a.start - b.start);
    let html = '', at = 0;
    marks.forEach(c => {
      if (c.start < at) return;
      html += esc(text.slice(at, c.start)) + `<mark data-mk="${c.id}" class="${c.on ? 'on' : ''}">${esc(text.slice(c.start, c.end))}</mark>`;
      at = c.end;
    });
    $('#rvSrc', m).innerHTML = html + esc(text.slice(at));
    $$('[data-mk]', m).forEach(x => x.onclick = () => { const card = $(`[data-card="${x.dataset.mk}"]`, m); if (card) { card.scrollIntoView({ block: 'center', behavior: 'smooth' }); card.classList.add('hl'); setTimeout(() => card.classList.remove('hl'), 1200); } });
  };
  const sum = () => {
    const n = list.filter(c => c.on).length;
    $('#rvSum', m).innerHTML = `${list.length}건 찾았어요 · <b>${n}건</b> 골랐어요`;
    $('#rvSave', m).textContent = n ? `고른 ${n}건 달력에 넣기` : '고른 것이 없어요';
    $('#rvSave', m).disabled = !n;
  };
  const drawList = () => {
    $('#rvList', m).innerHTML = list.map(c => `
      <article class="rv-card ${c.on ? 'on' : ''} ${c.notMine ? 'notmine' : ''}" data-card="${c.id}">
        <div class="row" style="flex-wrap:nowrap">
          <input type="checkbox" data-on="${c.id}" ${c.on ? 'checked' : ''} aria-label="넣기" style="width:22px;height:22px;accent-color:#6d28d9;flex:0 0 22px">
          <input type="text" data-f="title" data-id="${c.id}" value="${esc(c.title)}" aria-label="제목" class="rv-title">
        </div>
        <div class="row">
          <div class="seg sm">${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" data-ty="${k}" data-id="${c.id}" aria-pressed="${c.type === k}">${l}</button>`).join('')}</div>
          <input type="date" data-f="date" data-id="${c.id}" value="${esc(c.date || '')}" aria-label="날짜">
          <span class="note">~</span><input type="date" data-f="endDate" data-id="${c.id}" value="${esc(c.endDate || '')}" aria-label="끝나는 날">
          <input type="time" data-f="time" data-id="${c.id}" value="${esc(c.time || '')}" aria-label="시각">
        </div>
        <div class="row" style="gap:6px">
          <span class="pill" style="background:#fff;border:2px solid ${CONF[c.confidence][1]};color:${CONF[c.confidence][1]}">${CONF[c.confidence][0]}</span>
          ${c.dup ? `<span class="pill t-todo">이미 있음: ${esc(c.dup.title)}</span>` : ''}
          ${c.notMine ? `<span class="pill t-holiday">우리 학년 아님?</span>` : ''}
          ${c.date ? `<span class="note">${esc(fmtKo(c.date))}</span>` : '<span class="note" style="color:#b91c1c">날짜가 없으면 "언젠가 할 일"로 들어가요</span>'}
          ${c.why.filter(w => !/이미 달력|학년 대상/.test(w)).map(w => `<span class="note">· ${esc(w)}</span>`).join('')}
        </div>
      </article>`).join('') || '<div class="empty">날짜가 있는 내용을 찾지 못했어요. "직접 하나 더"로 적을 수 있어요.</div>';
    $$('[data-on]', m).forEach(x => x.onchange = () => { const c = byId(x.dataset.on); c.on = x.checked; x.closest('.rv-card').classList.toggle('on', c.on); sum(); drawSrc(); });
    $$('[data-f]', m).forEach(x => x.oninput = () => { const c = byId(x.dataset.id); c[x.dataset.f] = x.value || null; if (x.dataset.f !== 'title') { c.dup = c.date ? findDup(c, existingAll()) : null; } });
    $$('[data-f="date"]', m).forEach(x => x.onchange = () => drawList());
    $$('[data-ty]', m).forEach(b => b.onclick = () => { const c = byId(b.dataset.id); c.type = b.dataset.ty; $$(`[data-ty][data-id="${c.id}"]`, m).forEach(y => y.setAttribute('aria-pressed', y === b)); });
    $$('[data-card]', m).forEach(card => {
      card.onmouseenter = () => { const mk = $(`[data-mk="${card.dataset.card}"]`, m); if (mk) mk.classList.add('cur'); };
      card.onmouseleave = () => { const mk = $(`[data-mk="${card.dataset.card}"]`, m); if (mk) mk.classList.remove('cur'); };
      card.onfocusin = () => { const mk = $(`[data-mk="${card.dataset.card}"]`, m); if (mk) { mk.classList.add('cur'); mk.scrollIntoView({ block: 'nearest' }); } };
      card.onfocusout = card.onmouseleave;
    });
    sum();
  };
  const byId = id => list.find(c => c.id === id);
  drawSrc(); drawList();
  $$('[data-x]', m).forEach(b => b.onclick = () => m.close());
  $('#rvBack', m).onclick = () => { m.close(); openMessenger(); };
  $('#rvAdd', m).onclick = () => { list.push({ id: 'u' + list.length + Date.now(), type: 'todo', title: '', date: today(), endDate: null, time: null, start: -1, end: -1, confidence: 'high', grades: [], notMine: false, dup: null, why: [], on: true, quote: '' }); drawList(); const ins = $$('.rv-title', m); ins[ins.length - 1]?.focus(); };
  $('#rvSave', m).onclick = async () => {
    const chosen = list.filter(c => c.on && (c.title || '').trim());
    if (!chosen.length) { toast('넣을 것을 골라 주세요'); return; }
    const toRoom = owner && $('#rvRoom', m)?.checked;
    const items = chosen.map(c => ({ type: c.type, title: c.title.trim(), date: c.date || null, endDate: c.endDate && c.date && c.endDate > c.date ? c.endDate : null,
      time: c.time || null, endTime: c.endTime || null, period: c.period || null, deadline: !!c.deadline, source: 'messenger', memo: c.quote ? c.quote.slice(0, 300) : null }));
    m.close();
    if (toRoom) {
      const dated = items.filter(i => i.date);
      for (const it of dated) await saveRoomEvent(it);
      toast(`학년 방에 ${dated.length}건 올렸어요${dated.length < items.length ? ' (날짜 없는 것은 빼고)' : ''}`);
      const rest = items.filter(i => !i.date);
      if (rest.length) await saveItems(rest);
      return;
    }
    const saved = await saveItems(items);
    toast(`${saved.length}건 달력에 넣었어요`, { label: '되돌리기', run: () => deleteItems(saved.map(s => s.id)) });
  };
}
