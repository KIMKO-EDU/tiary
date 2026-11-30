// 학년 방 화면
import { $, $$, esc, toast, modal } from '../ui.js';
import { state, subscribe, saveProfile } from '../store.js';
import * as R from '../room.js';
import { editRoomEvent, openRoomItem } from './roomitem.js';
import { quickParse, TYPE_LABEL } from '../quickparse.js';
import { today, fmtKo, fmtMD, addDays } from '../dates.js';
import { periods, subjectName, baseTT, periodLabel } from '../school.js';
import { DEFAULT_SUBJECTS } from '../ttparse.js';

let tab = 'changes';
let showPast = false;

export function render(root) {
  const draw = () => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.value) return; // 적는 중에는 다시 그리지 않음
    const rm = state.room;
    if (!rm || !rm.ready) { root.innerHTML = '<p class="note">학년 방을 불러오는 중이에요…</p>'; return; }
    if (!rm.info) return drawOutside(root);
    drawInside(root);
  };
  draw();
  return subscribe(draw);
}

/* ---------------- 방 밖 ---------------- */
function drawOutside(root) {
  const p = state.profile || {};
  const local = state.mode === 'local';
  root.innerHTML = `
    <h1 class="h" style="font-size:28px;margin-bottom:6px">학년 방</h1>
    <p class="note" style="margin:0 0 14px">같은 학년 선생님들과 시간표 변경과 학년 일정을 나눠요. <b>시간표 변경은 방을 만든 학년부장만</b> 올릴 수 있어요. 출결·학급일지는 학년 방에 공유되지 않아요.</p>
    ${state.room?.error ? `<div class="card" style="border-color:#b91c1c;margin-bottom:14px">${esc(state.room.error)}</div>` : ''}
    <div class="row" style="align-items:flex-start;gap:18px">
      <section class="card pop" style="flex:1 1 340px">
        <h2>학년 방 만들기 <span class="note">· 학년부장</span></h2>
        <label class="field">방 이름<input id="nName" type="text" value="${esc(`${p.school || ''} ${p.grade ? p.grade + '학년' : ''}`.trim() || '우리 학년')}"></label>
        <div class="row">
          <label class="field" style="flex:1">학년<input id="nGrade" type="number" min="1" max="6" value="${esc(p.grade || '')}"></label>
          <label class="field" style="flex:1">내 반<input id="nClass" type="number" min="1" max="20" value="${esc(p.classNo || '')}"></label>
          <label class="field" style="flex:1">학년도<input id="nYear" type="number" value="${schoolYear()}"></label>
        </div>
        <button type="button" class="btn main" id="nGo">만들기</button>
        <p class="note" style="margin:0">만들면 초대 코드와 링크가 생겨요. 메신저로 링크를 보내면 선생님들이 구글 로그인 후 바로 들어와요.</p>
      </section>
      <section class="card" style="flex:1 1 340px">
        <h2>초대받아 들어가기</h2>
        <label class="field">초대 코드 (8글자)<input id="jCode" type="text" maxlength="12" autocomplete="off" style="text-transform:uppercase;letter-spacing:2px" ${local ? 'disabled' : ''}></label>
        <label class="field">내 반<input id="jClass" type="number" min="1" max="20" value="${esc(p.classNo || '')}" ${local ? 'disabled' : ''}></label>
        <button type="button" class="btn" id="jGo" ${local ? 'disabled' : ''}>들어가기</button>
        <p class="note" style="margin:0">${local ? '체험 모드에서는 다른 선생님 방에 들어갈 수 없어요. Firebase를 연결하면 쓸 수 있어요.' : '받은 초대 링크를 누르면 코드가 자동으로 들어가요.'}</p>
      </section>
    </div>`;
  $('#nGo').onclick = async () => {
    const name = $('#nName').value.trim(), grade = +$('#nGrade').value, cls = +$('#nClass').value;
    if (!name || !grade || !cls) { toast('방 이름, 학년, 내 반을 적어 주세요'); return; }
    try {
      await saveProfile({ grade, classNo: cls });
      await R.createRoom({ name, school: p.school, grade, year: +$('#nYear').value });
      tab = 'members'; toast('학년 방을 만들었어요. 초대 링크를 보내 주세요');
    } catch (e) { console.error(e); toast('방을 만들지 못했어요'); }
  };
  if (!local) $('#jGo').onclick = () => openJoin($('#jCode').value, $('#jClass').value);
}
function schoolYear(d = new Date()) { return d.getMonth() < 2 ? d.getFullYear() - 1 : d.getFullYear(); }

export async function openJoin(code, cls) {
  if (state.room?.info) { toast('이미 학년 방에 들어가 있어요. 다른 방에 들어가려면 먼저 나가 주세요.'); location.hash = '#room'; return; }
  const inv = await R.lookupInvite(code);
  if (!inv) { toast('초대 코드를 찾지 못했어요. 코드가 바뀌었는지 학년부장 선생님께 확인해 주세요.'); return; }
  const m = modal(`
    <h2 class="h" style="font-size:22px">학년 방에 들어갈까요?</h2>
    <p><b>${esc(inv.roomName)}</b> · 학년부장 ${esc(inv.ownerName || '')}</p>
    <label class="field">내 반<input id="jc" type="number" min="1" max="20" value="${esc(cls || state.profile?.classNo || '')}"></label>
    <p class="note" style="margin:0">들어가면 이 방의 시간표 변경과 학년 일정이 내 달력에 함께 보여요. 내 할 일·출결·학급일지는 공유되지 않아요.</p>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="jNo">취소</button><button type="button" class="btn main" id="jYes">들어가기</button></div>`);
  $('#jNo', m).onclick = () => m.close();
  $('#jYes', m).onclick = async () => {
    const c = +$('#jc', m).value;
    if (!c) { toast('반을 적어 주세요'); return; }
    try { await R.joinRoom(inv, c); m.close(); tab = 'changes'; location.hash = '#room'; toast(`${inv.roomName}에 들어왔어요`); }
    catch (e) { console.error(e); toast('들어가지 못했어요. 초대 코드가 바뀌었을 수 있어요.'); }
  };
}

/* ---------------- 방 안 ---------------- */
function drawInside(root) {
  const rm = state.room, info = rm.info, owner = R.isOwner(), t = today();
  const openReq = rm.requests.filter(r => r.status === 'open').length;
  const unchecked = R.uncheckedMine(t).length;
  const TABS = [['changes', `시간표 변경${unchecked ? ` <span class="badge">${unchecked}</span>` : ''}`], ['events', '학년 일정'],
    ['requests', `변경 요청${owner && openReq ? ` <span class="badge">${openReq}</span>` : ''}`], ['members', `선생님들 ${rm.members.length}`]];
  root.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <div class="row">
        <h1 class="h" style="font-size:28px">${esc(info.name)}</h1>
        <span class="pill ${owner ? 't-change' : 't-room'}">${owner ? '학년부장(방장)' : '구성원'}</span>
        ${R.myClass() ? `<span class="note">내 반: ${R.myClass()}반</span>` : '<span class="pill t-holiday">설정에서 내 반을 적어 주세요</span>'}
      </div>
      <div class="row">
        ${state.mode === 'local' ? `<label class="row note" style="font-weight:700"><input type="checkbox" id="pv" ${R.isPreviewMember() ? 'checked' : ''} style="width:18px;height:18px"> 구성원 화면 미리보기</label>` : ''}
        ${'Notification' in window && Notification.permission !== 'granted' ? '<button type="button" class="btn sm" id="ntf">새 소식 알림 켜기</button>' : ''}
      </div>
    </div>
    ${rm.error ? `<div class="card" style="border-color:#b91c1c;margin-bottom:10px">${esc(rm.error)}</div>` : ''}
    <div class="seg tabs" role="tablist" style="margin-bottom:14px">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tab="${k}" aria-pressed="${tab === k}">${l}</button>`).join('')}</div>
    <div id="tabBody"></div>`;
  $$('[data-tab]', root).forEach(b => b.onclick = () => { tab = b.dataset.tab; drawInside(root); });
  if ($('#pv', root)) $('#pv', root).onchange = e => R.setPreviewMember(e.target.checked);
  if ($('#ntf', root)) $('#ntf', root).onclick = async () => { await R.askNotify(); drawInside(root); };
  const body = $('#tabBody', root);
  ({ changes: tabChanges, events: tabEvents, requests: tabRequests, members: tabMembers }[tab] || tabChanges)(body);
}

/* ----- 시간표 변경 ----- */
function classesOf(ch) { return ch.classNos?.length ? ch.classNos.map(n => n + '반').join(', ') : '학년 전체'; }
function slotText(sl) { return `${sl.p}교시 → ${esc(subjectName(sl.to) || '비움')}`; }
function memberClasses() { return [...new Set(state.room.members.map(m => Number(m.classNo)).filter(Boolean))].sort((a, b) => a - b); }

function tabChanges(el) {
  const rm = state.room, owner = R.isOwner(), t = today();
  const list = rm.changes.slice().sort((a, b) => a.date.localeCompare(b.date));
  const upcoming = list.filter(c => c.date >= addDays(t, -7)), past = list.filter(c => c.date < addDays(t, -7));
  const shown = showPast ? list : upcoming;
  el.innerHTML = `
    <div class="row" style="justify-content:space-between;margin-bottom:10px">
      <p class="note" style="margin:0">${owner ? '변경을 올리면 대상 반 선생님 달력과 시간표에 바로 반영되고, 선생님마다 "NEIS 반영 완료"를 체크해요.' : 'NEIS 시간표는 앱이 고칠 수 없어요. NEIS에서 고친 뒤 체크해 주세요. 체크는 학년부장 선생님께 보여요.'}</p>
      ${owner ? '<button type="button" class="btn main" id="chNew">＋ 시간표 변경 올리기</button>' : ''}
    </div>
    <div class="chg-list">${shown.map(c => changeCard(c, owner)).join('') || '<div class="card"><div class="empty">올라온 시간표 변경이 없어요</div></div>'}</div>
    ${past.length ? `<button type="button" class="btn sm" id="chPast" style="margin-top:10px">${showPast ? '지난 변경 숨기기' : `지난 변경 ${past.length}건 보기`}</button>` : ''}`;
  if ($('#chNew', el)) $('#chNew', el).onclick = () => openChangeForm();
  if ($('#chPast', el)) $('#chPast', el).onclick = () => { showPast = !showPast; tabChanges(el); };
  $$('[data-ck]', el).forEach(c => c.onchange = async () => {
    try { await R.setCheck(c.dataset.ck, c.checked); toast(c.checked ? 'NEIS 반영 완료로 표시했어요' : '체크를 풀었어요'); }
    catch (e) { console.error(e); toast('저장하지 못했어요'); c.checked = !c.checked; }
  });
  $$('[data-chedit]', el).forEach(b => b.onclick = () => openChangeForm(rm.changes.find(x => x.id === b.dataset.chedit)));
  $$('[data-chcancel]', el).forEach(b => b.onclick = async () => {
    if (!confirm('이 변경을 취소할까요? 선생님들께 "취소됨"으로 보이고, NEIS를 원래대로 돌리도록 안내돼요.')) return;
    await R.cancelChange(b.dataset.chcancel); toast('변경을 취소했어요');
  });
  $$('[data-chdel]', el).forEach(b => b.onclick = async () => {
    const c = rm.changes.find(x => x.id === b.dataset.chdel);
    if (!confirm('기록에서 완전히 지울까요? 보통은 "취소"를 쓰세요.')) return;
    await R.deleteChange(c.id); toast('지웠어요', { label: '되돌리기', run: () => R.saveChange(c) });
  });
}

function changeCard(c, owner) {
  const cancelled = c.status === 'cancelled';
  const mine = R.changeTargets(c);
  const base = baseTT(c.date);
  const myEffect = mine ? (c.slots || []).map(sl => `${sl.p}교시 <s>${esc(subjectName(base?.periods?.[sl.p - 1]) || '없음')}</s> → <b>${esc(subjectName(sl.to) || '비움')}</b>`).join(' · ') : '';
  const checked = R.isChecked(c.id);
  const targets = c.classNos?.length ? c.classNos : memberClasses();
  const status = targets.map(n => {
    const ms = state.room.members.filter(m => Number(m.classNo) === n);
    const ok = ms.length && ms.some(m => R.isChecked(c.id, m.uid || m.id));
    return `<span class="ck ${ok ? 'ok' : ms.length ? '' : 'na'}" title="${ms.length ? esc(ms.map(m => m.name).join(', ')) : '아직 방에 없는 반'}">${n}반 ${ok ? '✓' : ms.length ? '–' : '?'}</span>`;
  }).join('');
  return `<article class="card chg ${cancelled ? 'cancelled' : ''} ${mine && !cancelled && !checked ? 'todo' : ''}">
    <div class="row" style="justify-content:space-between">
      <div class="row"><b style="font-size:17px">${esc(fmtKo(c.date))}</b><span>${esc(c.title || '')}</span>${cancelled ? '<span class="pill t-holiday">취소됨</span>' : ''}</div>
      <span class="note">${esc(classesOf(c))}</span>
    </div>
    <div class="note" style="color:var(--ink)">${(c.slots || []).map(slotText).join(' · ') || '교시 변경 없음'}</div>
    ${c.memo ? `<div class="note">사유: ${esc(c.memo)}</div>` : ''}
    ${mine ? `<div class="mine">내 반(${R.myClass() || '?'}반): ${myEffect || '바뀌는 교시 없음'}</div>` : '<div class="note">내 반은 대상이 아니에요</div>'}
    ${mine ? `<label class="row neis"><input type="checkbox" data-ck="${esc(c.id)}" ${checked ? 'checked' : ''}> ${cancelled ? 'NEIS를 원래대로 되돌렸어요' : 'NEIS 반영 완료'}</label>` : ''}
    ${owner ? `<div class="row" style="justify-content:space-between;border-top:2px dashed var(--line);padding-top:8px">
      <div class="row" aria-label="반별 NEIS 반영">${status}</div>
      <div class="row">${cancelled ? '' : `<button type="button" class="btn sm" data-chedit="${esc(c.id)}">고치기</button><button type="button" class="btn sm" data-chcancel="${esc(c.id)}">변경 취소</button>`}
        <button type="button" class="btn sm warn" data-chdel="${esc(c.id)}">지우기</button></div>
    </div>` : ''}
  </article>`;
}

function subjectOptions() {
  const names = new Set(Object.values(DEFAULT_SUBJECTS));
  Object.values(state.profile?.subjects || {}).forEach(v => names.add(v));
  ['행사', '자율', '창체', '학년 활동'].forEach(v => names.add(v));
  return [...names];
}

export function openChangeForm(ch = {}, { onSaved } = {}) {
  const P = periods();
  const it = { date: today(), classNos: [], slots: [{ p: 1, to: '' }], title: '', memo: '', ...ch };
  const cls = [...new Set([...memberClasses(), ...(it.classNos || [])])].sort((a, b) => a - b);
  const all = !it.classNos?.length;
  const m = modal(`
    <h2 class="h" style="font-size:22px">${it.id ? '시간표 변경 고치기' : '시간표 변경 올리기'}</h2>
    <label class="field">날짜<input id="cDate" type="date" value="${esc(it.date)}"></label>
    <fieldset class="field" style="border:0;padding:0;margin:0"><legend style="font-weight:700;margin-bottom:4px">대상 반</legend>
      <div class="row">
        <label class="row"><input type="checkbox" id="cAll" ${all ? 'checked' : ''} style="width:18px;height:18px"> 학년 전체</label>
        ${cls.map(n => `<label class="row"><input type="checkbox" data-cls="${n}" ${!all && it.classNos.includes(n) ? 'checked' : ''} ${all ? 'disabled' : ''} style="width:18px;height:18px"> ${n}반</label>`).join('')}
      </div>
      <input id="cMore" type="text" placeholder="방에 아직 없는 반: 예) 5, 6" style="min-height:38px;border:2px solid var(--line);border-radius:8px;padding:0 8px;margin-top:6px" ${all ? 'disabled' : ''}>
    </fieldset>
    <div class="field"><span>바뀌는 교시</span>
      <div id="cSlots" style="display:flex;flex-direction:column;gap:6px"></div>
      <button type="button" class="btn sm" id="cAdd" style="align-self:flex-start">＋ 교시 더하기</button>
      <span class="hint">과목을 비우면 그 교시가 비어요. 예) 전담 출장 → 3교시 "체육", 4교시 "국어"</span>
    </div>
    <datalist id="subjList">${subjectOptions().map(s => `<option value="${esc(s)}">`).join('')}</datalist>
    <label class="field">제목<input id="cTitle" type="text" value="${esc(it.title)}" placeholder="예) 영어 전담 출장으로 3·4교시 변경"></label>
    <label class="field">사유·메모<textarea id="cMemo" rows="2">${esc(it.memo || '')}</textarea></label>
    <div class="note" id="cPrev"></div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="cNo">취소</button><button type="button" class="btn main" id="cYes">${it.id ? '고쳐서 알리기' : '올리고 알리기'}</button></div>`);
  let slots = (it.slots || []).map(s => ({ ...s }));
  const drawSlots = () => {
    $('#cSlots', m).innerHTML = slots.map((s, i) => `<div class="row" style="flex-wrap:nowrap">
      <select data-sp="${i}" aria-label="교시" style="min-height:40px;border:2px solid var(--ink);border-radius:8px">${Array.from({ length: Math.max(P.length, 7) }, (_, k) => `<option value="${k + 1}" ${s.p === k + 1 ? 'selected' : ''}>${k + 1}교시</option>`).join('')}</select>
      <span>→</span>
      <input data-st="${i}" list="subjList" value="${esc(subjectName(s.to))}" placeholder="과목" aria-label="${s.p}교시 바뀐 과목" style="flex:1;min-height:40px;border:2px solid var(--ink);border-radius:8px;padding:0 8px">
      <button type="button" class="btn sm" data-sx="${i}" aria-label="이 줄 지우기">✕</button></div>`).join('');
    $$('[data-sp]', m).forEach(x => x.onchange = () => { slots[+x.dataset.sp].p = +x.value; prev(); });
    $$('[data-st]', m).forEach(x => x.oninput = () => { slots[+x.dataset.st].to = x.value.trim(); prev(); });
    $$('[data-sx]', m).forEach(x => x.onclick = () => { slots.splice(+x.dataset.sx, 1); drawSlots(); prev(); });
  };
  const targetList = () => {
    if ($('#cAll', m).checked) return [];
    const s = new Set($$('[data-cls]', m).filter(x => x.checked).map(x => +x.dataset.cls));
    $('#cMore', m).value.split(/[,\s]+/).map(Number).filter(n => n > 0 && n < 30).forEach(n => s.add(n));
    return [...s].sort((a, b) => a - b);
  };
  const autoTitle = () => {
    const ps = slots.filter(s => s.p).map(s => s.p).sort((a, b) => a - b);
    return ps.length ? `${ps.join('·')}교시 시간표 변경` : '시간표 변경';
  };
  const prev = () => {
    const date = $('#cDate', m).value, base = baseTT(date), tl = targetList();
    const mine = !tl.length || tl.includes(R.myClass());
    $('#cPrev', m).innerHTML = !date ? '' : base?.holiday ? `⚠ ${esc(fmtKo(date))}은 내 연간시간표에서 휴업일(${esc(base.holiday)})이에요.`
      : mine ? `내 반 미리보기: ${slots.map(s => `${s.p}교시 ${esc(subjectName(base?.periods?.[s.p - 1]) || '없음')} → <b>${esc(subjectName(s.to) || '비움')}</b>`).join(' · ')}` : '내 반은 대상이 아니에요.';
    if (!$('#cTitle', m).dataset.touched) $('#cTitle', m).placeholder = autoTitle();
  };
  drawSlots(); prev();
  $('#cTitle', m).oninput = e => { e.target.dataset.touched = '1'; };
  $('#cDate', m).onchange = prev;
  $('#cAll', m).onchange = e => { $$('[data-cls]', m).forEach(x => x.disabled = e.target.checked); $('#cMore', m).disabled = e.target.checked; prev(); };
  $$('[data-cls]', m).forEach(x => x.onchange = prev);
  $('#cMore', m).oninput = prev;
  $('#cAdd', m).onclick = () => { const last = slots[slots.length - 1]; slots.push({ p: Math.min((last?.p || 0) + 1, 7), to: '' }); drawSlots(); prev(); };
  $('#cNo', m).onclick = () => m.close();
  $('#cYes', m).onclick = async () => {
    const date = $('#cDate', m).value;
    if (!date) { toast('날짜를 골라 주세요'); return; }
    if (!$('#cAll', m).checked && !targetList().length) { toast('대상 반을 골라 주세요'); return; }
    const clean = slots.filter(s => s.p).map(s => ({ p: s.p, to: toCode(s.to) }));
    const seen = new Set(); if (clean.some(s => seen.has(s.p) || !seen.add(s.p))) { toast('같은 교시가 두 번 있어요'); return; }
    const data = { ...it, date, classNos: targetList(), slots: clean, title: $('#cTitle', m).value.trim() || autoTitle(), memo: $('#cMemo', m).value.trim() || null, status: 'active' };
    // 고친 변경은 다시 체크받아야 하므로 새 버전으로 올려요
    if (it.id && JSON.stringify([it.date, it.slots, it.classNos]) !== JSON.stringify([data.date, data.slots, data.classNos])) {
      await R.cancelChange(it.id); delete data.id; delete data.createdAt; data.replaces = it.id;
    }
    try { const saved = await R.saveChange(data); m.close(); toast('시간표 변경을 올렸어요. 선생님들께 알림이 가요'); onSaved && onSaved(saved); }
    catch (e) { console.error(e); toast('올리지 못했어요: ' + (e.message || '')); }
  };
}
// "체육" → 내 과목 약자(체)로 저장하면 선생님마다 과목 이름 설정이 달라도 같은 과목으로 보여요
function toCode(v) {
  if (!v) return '';
  const map = { ...DEFAULT_SUBJECTS, ...(state.profile?.subjects || {}) };
  const hit = Object.entries(map).find(([c, n]) => n === v);
  return hit ? hit[0] : v;
}

/* ----- 학년 일정 ----- */
function tabEvents(el) {
  const owner = R.isOwner(), t = today();
  const evs = state.room.events.slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const up = evs.filter(e => (e.endDate || e.date) >= t), past = evs.filter(e => (e.endDate || e.date) < t);
  el.innerHTML = `
    ${owner ? `<div class="quick" style="margin-bottom:12px"><div class="quick-row">
      <input id="reIn" type="text" autocomplete="off" placeholder="예: 12/10 3시 학년 협의회 · 12/18 학년 체육대회 #행사 · 12/4까지 성적 입력">
      <button type="button" class="btn main" id="reGo">학년 방에 올리기</button><button type="button" class="btn" id="reMore">자세히 적기</button></div>
      <div class="preview" id="rePrev"><span>올리면 학년 선생님들 달력에 함께 보여요.</span></div></div>`
      : '<p class="note">학년부장 선생님이 올린 일정이에요. 내 달력에도 "학년" 표시로 보여요.</p>'}
    <div class="card"><h2>다가오는 학년 일정 ${up.length}</h2>
      <div class="sel-list">${up.map(evRow).join('') || '<div class="empty">없어요</div>'}</div></div>
    ${past.length ? `<details style="margin-top:10px"><summary class="note">지난 일정 ${past.length}건</summary><div class="sel-list" style="margin-top:6px">${past.map(evRow).join('')}</div></details>` : ''}`;
  $$('[data-ev]', el).forEach(b => b.onclick = () => openRoomItem(state.room.events.find(x => x.id === b.dataset.ev)));
  if (!owner) return;
  const inp = $('#reIn', el);
  const parse = () => inp.value.trim() ? quickParse(inp.value, { today: t, type: null, periods: periods() }) : null;
  inp.oninput = () => {
    const p = parse();
    $('#rePrev', el).innerHTML = p ? `<span class="pill t-${p.type}">${TYPE_LABEL[p.type]}</span><b>${esc(p.title)}</b><span>· ${p.date ? esc(fmtKo(p.date)) : '날짜 없음'}${p.endDate ? ' ~ ' + esc(fmtKo(p.endDate)) : ''} ${esc(p.time || '')}</span>` : '<span>올리면 학년 선생님들 달력에 함께 보여요.</span>';
  };
  const go = async () => {
    const p = parse(); if (!p) return;
    if (!p.date || !p.title) { toast('날짜와 내용을 함께 적어 주세요'); return; }
    if (p.repeat) { toast('학년 일정은 반복 없이 올려 주세요'); return; }
    const ev = await R.saveRoomEvent({ type: p.type, title: p.title, date: p.date, endDate: p.endDate, time: p.time, endTime: p.endTime, period: p.period, important: p.important, deadline: p.deadline });
    inp.value = '';
    toast(`${fmtKo(ev.date)} 학년 일정을 올렸어요`, { label: '되돌리기', run: () => R.deleteRoomEvent(ev.id) });
  };
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } };
  $('#reGo', el).onclick = go;
  $('#reMore', el).onclick = () => editRoomEvent({});
}
function evRow(e) {
  return `<div class="it"><span class="pill t-${esc(e.type)}">${esc(TYPE_LABEL[e.type] || '')}</span>
    <span class="tm">${esc(fmtMD(e.date))}${e.endDate ? '~' + esc(fmtMD(e.endDate)) : ''}</span>
    <span class="ti">${e.important ? '★ ' : ''}${esc(e.title)} <span class="note">${esc(periodLabel(e))}</span></span>
    <button type="button" class="edit" data-ev="${esc(e.id)}" aria-label="${esc(e.title)} 자세히">›</button></div>`;
}

/* ----- 변경 요청 ----- */
const REQ_LABEL = { open: '기다리는 중', done: '반영함', declined: '어려워요' };
function tabRequests(el) {
  const owner = R.isOwner(), me = R.myUid();
  const reqs = state.room.requests.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const list = owner ? reqs : reqs.filter(r => r.uid === me);
  el.innerHTML = `
    ${owner ? '<p class="note">학년 선생님들이 보낸 시간표·일정 변경 요청이에요. "변경 올리기"를 누르면 내용을 채운 변경 창이 열려요.</p>' : `
    <div class="card pop" style="margin-bottom:12px"><h2>학년부장 선생님께 변경 요청</h2>
      <div class="row"><label class="field" style="flex:0 0 170px">날짜 (선택)<input id="qDate" type="date"></label>
      <label class="field" style="flex:1 1 300px">내용<input id="qText" type="text" placeholder="예: 12/3 우리 반 3교시 체육을 5교시로 바꿀 수 있을까요?"></label></div>
      <button type="button" class="btn main" id="qSend" style="align-self:flex-start">보내기</button></div>`}
    <div class="sel-list">${list.map(r => `<div class="card req ${r.status}">
      <div class="row" style="justify-content:space-between"><div class="row"><span class="pill ${r.status === 'open' ? 't-change' : r.status === 'done' ? 't-event' : 't-holiday'}">${REQ_LABEL[r.status] || r.status}</span>
        <b>${esc(r.classNo ? r.classNo + '반 ' : '')}${esc(r.name || '')}</b>${r.date ? `<span class="note">${esc(fmtKo(r.date))}</span>` : ''}</div>
        <span class="note">${esc(new Date(r.createdAt || 0).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span></div>
      <div style="white-space:pre-wrap">${esc(r.text)}</div>
      ${r.reply ? `<div class="note">답: ${esc(r.reply)}</div>` : ''}
      <div class="row">${owner && r.status === 'open' ? `<button type="button" class="btn sm main" data-qmk="${esc(r.id)}">변경 올리기</button><button type="button" class="btn sm" data-qno="${esc(r.id)}">어렵다고 답하기</button><button type="button" class="btn sm" data-qok="${esc(r.id)}">반영했다고 표시</button>` : ''}
        ${r.uid === me && r.status === 'open' ? `<button type="button" class="btn sm warn" data-qdel="${esc(r.id)}">요청 거두기</button>` : ''}</div>
    </div>`).join('') || '<div class="card"><div class="empty">요청이 없어요</div></div>'}</div>`;
  if ($('#qSend', el)) $('#qSend', el).onclick = async () => {
    const text = $('#qText', el).value.trim();
    if (!text) { toast('내용을 적어 주세요'); return; }
    try { await R.sendRequest({ text, date: $('#qDate', el).value || null }); toast('학년부장 선생님께 보냈어요'); $('#qText', el).value = ''; tabRequests(el); }
    catch (e) { console.error(e); toast('보내지 못했어요'); }
  };
  $$('[data-qdel]', el).forEach(b => b.onclick = () => R.deleteRequest(b.dataset.qdel));
  $$('[data-qok]', el).forEach(b => b.onclick = () => R.answerRequest(b.dataset.qok, 'done', null));
  $$('[data-qno]', el).forEach(b => b.onclick = () => { const v = prompt('답을 적어 주세요 (요청한 선생님께 보여요)', '이번에는 바꾸기 어려워요'); if (v != null) R.answerRequest(b.dataset.qno, 'declined', v.trim()); });
  $$('[data-qmk]', el).forEach(b => b.onclick = () => {
    const r = state.room.requests.find(x => x.id === b.dataset.qmk);
    openChangeForm({ date: r.date || today(), classNos: r.classNo ? [r.classNo] : [], memo: `${r.classNo || ''}반 요청: ${r.text}` },
      { onSaved: () => R.answerRequest(r.id, 'done', '시간표 변경으로 올렸어요') });
  });
}

/* ----- 선생님들 ----- */
function tabMembers(el) {
  const rm = state.room, info = rm.info, owner = R.isOwner(), me = R.myUid();
  const link = R.inviteLink(info.inviteCode);
  const t = today();
  el.innerHTML = `
    ${owner ? `<div class="card pop" style="margin-bottom:12px"><h2>선생님 초대하기</h2>
      <div class="row"><span class="code">${esc(info.inviteCode)}</span><input id="lnk" type="text" readonly value="${esc(link)}" style="flex:1 1 280px;min-height:40px;border:2px solid var(--line);border-radius:8px;padding:0 8px">
        <button type="button" class="btn sm main" id="cp">링크 복사</button><button type="button" class="btn sm" id="rn">새 코드로 바꾸기</button></div>
      <p class="note" style="margin:0">메신저로 링크를 보내 주세요. 받은 선생님은 구글 로그인 후 반만 적으면 들어와요. 코드를 바꾸면 예전 링크로는 더 들어올 수 없어요(이미 들어온 선생님은 그대로).</p></div>` : ''}
    <div class="card"><h2>선생님들</h2>
      <div class="sel-list">${rm.members.slice().sort((a, b) => (a.classNo || 99) - (b.classNo || 99)).map(mb => {
        const u = mb.uid || mb.id;
        const left = rm.changes.filter(c => c.status !== 'cancelled' && c.date >= addDays(t, -14) && R.changeTargets(c, Number(mb.classNo)) && !R.isChecked(c.id, u)).length;
        return `<div class="it"><b style="width:46px">${mb.classNo ? esc(mb.classNo) + '반' : '?'}</b>
          <span class="ti">${esc(mb.name || '')} ${mb.role === 'owner' ? '<span class="pill t-change">학년부장</span>' : ''} ${u === me ? '<span class="pill">나</span>' : ''}<br><span class="note">${esc(mb.email || '')}</span></span>
          ${owner ? `<span class="note">${left ? `NEIS 미체크 ${left}` : '모두 체크'}</span>` : ''}
          ${owner && u !== me ? `<button type="button" class="btn sm warn" data-kick="${esc(u)}">내보내기</button>` : ''}</div>`;
      }).join('')}</div>
      <div class="row"><label class="field" style="flex:0 0 120px">내 반<input id="myCls" type="number" min="1" max="20" value="${esc(R.myClass() || '')}"></label>
        <button type="button" class="btn sm" id="myClsSave" style="align-self:flex-end">반 바꾸기</button></div>
    </div>
    <div class="row" style="margin-top:14px"><button type="button" class="btn warn" id="leave">${owner ? '학년 방 닫기' : '학년 방에서 나가기'}</button>
      <span class="note">${owner ? '방을 닫으면 선생님들이 더는 들어올 수 없고, 올린 변경·일정도 보이지 않아요.' : '나가도 내 다이어리 내용은 그대로예요.'}</span></div>`;
  if ($('#cp', el)) $('#cp', el).onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast('초대 링크를 복사했어요'); } catch (e) { $('#lnk', el).select(); toast('링크를 선택했어요. Ctrl+C로 복사해 주세요'); }
  };
  if ($('#rn', el)) $('#rn', el).onclick = async () => { if (confirm('초대 코드를 새로 만들까요? 예전 링크는 막혀요.')) { await R.renewInvite(); tabMembers(el); toast('새 초대 코드를 만들었어요'); } };
  $$('[data-kick]', el).forEach(b => b.onclick = async () => { if (confirm('이 선생님을 학년 방에서 내보낼까요?')) { await R.removeMember(b.dataset.kick); toast('내보냈어요'); } });
  $('#myClsSave', el).onclick = async () => {
    const c = +$('#myCls', el).value; if (!c) return;
    await saveProfile({ classNo: c }); await R.updateMyMember({ classNo: c }); toast(`${c}반으로 바꿨어요`);
  };
  $('#leave', el).onclick = async () => {
    if (!confirm(owner ? '학년 방을 닫을까요? 되돌릴 수 없어요.' : '학년 방에서 나갈까요?')) return;
    try { await R.leaveRoom(); toast(owner ? '학년 방을 닫았어요' : '학년 방에서 나왔어요'); } catch (e) { console.error(e); toast('처리하지 못했어요'); }
  };
}
