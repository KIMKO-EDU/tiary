// 교과일지: 그날 시간표의 교시마다 무엇을 했는지, 다음 시간에 무엇을 할지 적어요.
import { $, $$, esc, toast } from '../ui.js';
import { state, subscribe, saveRecord, deleteRecord } from '../store.js';
import { today, fmtKo, fmtMD, addDays } from '../dates.js';
import { dayTT, subjectName, isJeondam } from '../school.js';

const ui = { date: null, mode: 'day', subj: null };
const FIELDS = [['unit', '단원·차시', '예) 3. 분수의 덧셈 (2/8차시)'], ['content', '한 내용', '예) 받아올림 있는 분수 덧셈 익힘책 42쪽'], ['next', '다음 시간', '예) 익힘책 43쪽부터'], ['homework', '과제·준비물', '예) 각도기']];

const recId = (date, p) => `L${date}_${p}`;
export function lessonOf(date, p) { return state.lessons.find(l => l.id === recId(date, p)); }
// 이 날짜 전, 같은 과목의 가장 최근 기록
export function prevLesson(subj, date, p = 99) {
  return state.lessons.filter(l => l.subject === subj && (l.date < date || (l.date === date && l.period < p)))
    .sort((a, b) => b.date.localeCompare(a.date) || b.period - a.period)[0] || null;
}
// 시수: 연간시간표(이번에 올린 기간)에서 과목 시간을 세요
export function hoursOf(subj, upTo = today()) {
  let done = 0, total = 0;
  for (const [d, v] of Object.entries(state.timetable?.days || {})) {
    if (v.holiday) continue;
    const tt = dayTT(d);
    const n = (tt?.periods || []).filter(c => c === subj).length;
    total += n; if (d <= upTo) done += n;
  }
  return { done, total };
}
function planOf(subj) {
  const plan = state.timetable?.plan; if (!plan) return null;
  const row = plan['본교기준'] || Object.values(plan)[0]; if (!row) return null;
  const name = subjectName(subj).replace(/\(.*\)$/, '');
  return row[name] ?? null;
}
function allSubjects() {
  const s = new Set();
  Object.values(state.timetable?.days || {}).forEach(d => (d.periods || []).forEach(c => c && s.add(c)));
  state.lessons.forEach(l => l.subject && s.add(l.subject));
  return [...s].sort((a, b) => subjectName(a).localeCompare(subjectName(b), 'ko'));
}
function schoolDayStep(date, dir) {
  for (let i = 1; i < 30; i++) { const d = addDays(date, dir * i); const tt = dayTT(d); if (tt?.periods?.length && !tt.holiday) return d; }
  return addDays(date, dir);
}

export function render(root) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (q.get('d')) { ui.date = q.get('d'); ui.mode = 'day'; }
  if (!ui.date) ui.date = today();
  const draw = () => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName)) return;
    root.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <h1 class="h" style="font-size:28px">교과일지</h1>
        <div class="seg" role="group" aria-label="보기"><button type="button" data-mode="day" aria-pressed="${ui.mode === 'day'}">하루</button><button type="button" data-mode="subj" aria-pressed="${ui.mode === 'subj'}">과목별 진도</button></div>
      </div>
      <div id="lBody"></div>`;
    $$('[data-mode]', root).forEach(b => b.onclick = () => { ui.mode = b.dataset.mode; draw(); });
    (ui.mode === 'day' ? drawDay : drawSubj)($('#lBody', root), draw);
  };
  draw();
  return subscribe(draw);
}

function drawDay(el, redraw) {
  const date = ui.date, tt = dayTT(date);
  const ps = tt?.holiday ? [] : (tt?.periods || []);
  el.innerHTML = `
    <div class="row" style="margin-bottom:12px">
      <button type="button" class="sq" id="dPrev" aria-label="이전 수업일">‹</button>
      <h2 class="h" style="font-size:22px">${esc(fmtKo(date))}</h2>
      <button type="button" class="sq" id="dNext" aria-label="다음 수업일">›</button>
      <button type="button" class="btn sm" id="dToday">오늘</button>
      <input type="date" id="dPick" value="${esc(date)}" aria-label="날짜 고르기" style="min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 6px">
    </div>
    ${tt?.holiday ? `<div class="card"><div class="empty">${esc(tt.holiday)} · 수업이 없어요</div></div>`
      : !ps.length ? `<div class="card"><div class="empty">${state.timetable ? '이날은 시간표가 없어요' : '시간표 탭에서 연간시간표를 올리면 교시가 채워져요'}</div></div>`
      : `<div class="lgrid">${ps.map((c, i) => lessonCard(date, i + 1, c, tt)).join('')}</div>`}`;
  $('#dPrev', el).onclick = () => { ui.date = schoolDayStep(date, -1); redraw(); };
  $('#dNext', el).onclick = () => { ui.date = schoolDayStep(date, 1); redraw(); };
  $('#dToday', el).onclick = () => { ui.date = today(); redraw(); };
  $('#dPick', el).onchange = e => { if (e.target.value) { ui.date = e.target.value; e.target.blur(); redraw(); } };
  $$('[data-lf]', el).forEach(inp => inp.onchange = async () => {
    const p = +inp.dataset.p, subj = inp.dataset.s;
    const cur = lessonOf(date, p) || { id: recId(date, p), date, period: p, subject: subj };
    const next = { ...cur, subject: subj, [inp.dataset.lf]: inp.value.trim() || null };
    const empty = FIELDS.every(([k]) => !next[k]);
    if (empty) { if (lessonOf(date, p)) await deleteRecord('lessons', cur.id); }
    else await saveRecord('lessons', next);
    const card = inp.closest('.lcard'); card.classList.toggle('done', !empty);
    const s = card.querySelector('.lsaved'); if (s) s.textContent = empty ? '' : '저장됨';
  });
  $$('[data-carry]', el).forEach(b => b.onclick = () => {
    const inp = el.querySelector(`[data-lf="unit"][data-p="${b.dataset.carry}"]`);
    if (inp && !inp.value) { inp.value = b.dataset.v; inp.dispatchEvent(new Event('change')); toast('지난 시간 "다음 시간"을 가져왔어요'); }
  });
}

function lessonCard(date, p, c, tt) {
  const l = lessonOf(date, p) || {}, prev = c ? prevLesson(c, date, p) : null;
  const h = c ? hoursOf(c, date) : null;
  const changed = tt.changed?.includes(p - 1);
  return `<article class="card lcard ${l.id ? 'done' : ''} ${c && isJeondam(c) ? 'jd' : ''}">
    <div class="row" style="justify-content:space-between">
      <div class="row"><b class="lp">${p}교시</b><b style="font-size:18px">${esc(subjectName(c) || '(비움)')}</b>
        ${c && isJeondam(c) ? '<span class="pill t-jeondam">전담</span>' : ''}${changed ? '<span class="pill t-change">변경</span>' : ''}</div>
      <span class="note">${h ? `${h.done}/${h.total}시간째` : ''} <span class="lsaved">${l.id ? '저장됨' : ''}</span></span>
    </div>
    ${prev ? `<div class="lprev">지난 시간(${esc(fmtMD(prev.date))}): ${esc(prev.unit || prev.content || '')}${prev.next ? ` → <b>다음: ${esc(prev.next)}</b>` : ''}
      ${prev.next && !l.unit ? `<button type="button" class="btn sm" data-carry="${p}" data-v="${esc(prev.next)}">가져오기</button>` : ''}</div>` : ''}
    ${FIELDS.map(([k, lab, ph]) => `<label class="field lf">${lab}${k === 'content'
      ? `<textarea rows="2" data-lf="${k}" data-p="${p}" data-s="${esc(c)}" placeholder="${esc(ph)}">${esc(l[k] || '')}</textarea>`
      : `<input type="text" data-lf="${k}" data-p="${p}" data-s="${esc(c)}" value="${esc(l[k] || '')}" placeholder="${esc(ph)}" autocomplete="off">`}</label>`).join('')}
  </article>`;
}

function drawSubj(el, redraw) {
  const subs = allSubjects();
  if (!subs.length) { el.innerHTML = '<div class="card"><div class="empty">시간표를 올리거나 교과일지를 적으면 과목이 생겨요</div></div>'; return; }
  if (!subs.includes(ui.subj)) ui.subj = subs[0];
  const s = ui.subj, h = hoursOf(s), plan = planOf(s);
  const logs = state.lessons.filter(l => l.subject === s).sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period);
  el.innerHTML = `
    <div class="row" style="margin-bottom:12px">${subs.map(c => {
      const n = state.lessons.filter(l => l.subject === c).length;
      return `<button type="button" class="btn sm ${c === s ? 'main' : ''}" data-subj="${esc(c)}">${esc(subjectName(c))}${n ? ` <span class="note" style="color:inherit">${n}</span>` : ''}</button>`;
    }).join('')}</div>
    <section class="card pop">
      <div class="row" style="justify-content:space-between"><h2 style="font-size:24px">${esc(subjectName(s))}</h2>
        <span class="note">기록 ${logs.length}시간</span></div>
      <div class="bstats">
        <div><span class="note">지금까지 한 시간</span><b>${h.done}시간</b></div>
        <div><span class="note">올린 시간표 전체</span><b>${h.total}시간</b></div>
        ${plan != null ? `<div><span class="note">연간 계획(본교 기준)</span><b>${plan}시간</b></div>` : ''}
        <div><span class="note">교과일지 적은 시간</span><b>${logs.length}시간</b></div>
      </div>
      <div class="bbar" role="img" aria-label="진행 ${h.total ? Math.round(h.done / h.total * 100) : 0}%"><span class="sp" style="width:${h.total ? (h.done / h.total * 100).toFixed(1) : 0}%"></span></div>
      <p class="note" style="margin:0">시간은 올린 연간시간표와 학년 방 시간표 변경을 합쳐서 세요.${plan != null ? ' 연간 계획은 PDF 시수표의 1년 시수예요.' : ''}</p>
      <div class="tbl-wrap" style="border-width:2px;margin-top:8px"><table class="ledger">
        <thead><tr><th>날짜</th><th>교시</th><th>단원·차시</th><th>한 내용</th><th>다음 시간</th><th>과제·준비물</th></tr></thead>
        <tbody>${logs.map(l => `<tr data-go="${esc(l.date)}" style="cursor:pointer"><td>${esc(fmtMD(l.date))}</td><td>${l.period}</td><td><b>${esc(l.unit || '')}</b></td><td>${esc(l.content || '')}</td><td>${esc(l.next || '')}</td><td>${esc(l.homework || '')}</td></tr>`).join('')
          || '<tr><td colspan="6"><div class="empty">아직 적은 기록이 없어요. "하루" 보기에서 교시마다 적어 보세요</div></td></tr>'}</tbody>
      </table></div>
    </section>`;
  $$('[data-subj]', el).forEach(b => b.onclick = () => { ui.subj = b.dataset.subj; redraw(); });
  $$('[data-go]', el).forEach(r => r.onclick = () => { ui.date = r.dataset.go; ui.mode = 'day'; redraw(); });
}
