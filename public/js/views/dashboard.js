// 오늘(달력형 대시보드)
import { $, $$, esc, toast } from '../ui.js';
import { state, subscribe, saveItem, deleteItem } from '../store.js';
import { quickParse, describe, TYPE_LABEL } from '../quickparse.js';
import { today, fmtKo, fmtMD, monthGrid, DOW, dow, parse as parseISO } from '../dates.js';
import { nowStatus, dayTT, periods, subjectName, isJeondam, itemsOn, isDone, overdue, somedayItems, periodLabel } from '../school.js';
import { openEditor } from '../editor.js';
import { openRoomItem } from './roomitem.js';
import { openMessenger } from './messenger.js';
import { uncheckedMine, isOwner, inRoom, myChangesOn } from '../room.js';
import { docsPending } from './journal.js';
import { budgetAlerts } from './budget.js';

const ui = {
  sel: today(),
  ym: null,                                   // [year, month0]
  types: { todo: true, schedule: true, event: true, room: true },
  qType: null,                                // null = 자동
};

export function render(root) {
  const t = parseISO(ui.sel);
  if (!ui.ym) ui.ym = [t.getFullYear(), t.getMonth()];
  root.innerHTML = `
    <section class="quick" aria-label="빠르게 적기">
      <div class="quick-row">
        <div class="seg" role="group" aria-label="종류">
          <button type="button" data-q="" aria-pressed="${!ui.qType}">자동</button>
          ${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" data-q="${k}" aria-pressed="${ui.qType === k}">${l}</button>`).join('')}
        </div>
        <input id="qIn" type="text" autocomplete="off" aria-label="한 줄로 적기"
          placeholder="예: 다음 주 수요일 3시 학년 협의회 !중요 · 12/4까지 평가 결과 제출 · 내일 2교시 응급처치">
        <button type="button" class="btn main" id="qGo">달력에 넣기</button>
        <button type="button" class="btn sun" id="msgGo" title="메신저 글을 붙여 넣으면 할 일·일정을 골라 드려요">메신저 글 정리</button>
      </div>
      <div class="preview" id="qPrev" aria-live="polite"><span>날짜·시간·교시·#태그·!중요를 알아들어요. Enter로 저장해요.</span></div>
    </section>
    <div class="dash">
      <div class="col-l" id="colL"></div>
      <section class="col-c card" id="colC" aria-label="달력"></section>
      <div class="col-r" id="colR"></div>
    </div>`;

  $$('[data-q]', root).forEach(b => b.onclick = () => {
    ui.qType = b.dataset.q || null;
    $$('[data-q]', root).forEach(x => x.setAttribute('aria-pressed', x === b));
    preview(); $('#qIn').focus();
  });
  const inp = $('#qIn', root);
  inp.oninput = preview;
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
  $('#qGo', root).onclick = submit;
  $('#msgGo', root).onclick = () => openMessenger();

  const draw = () => { drawLeft(); drawCal(); drawRight(); };
  draw();
  const unsub = subscribe(draw);
  const tick = setInterval(drawLeft, 30000);
  return () => { unsub(); clearInterval(tick); };
}

/* ---------------- 한 줄 입력 ---------------- */
function parsed() {
  const v = $('#qIn').value.trim();
  if (!v) return null;
  return quickParse(v, { today: today(), type: ui.qType, periods: periods() });
}
function preview() {
  const p = parsed(), el = $('#qPrev');
  if (!p) { el.innerHTML = '<span>날짜·시간·교시·#태그·!중요를 알아들어요. Enter로 저장해요.</span>'; return; }
  el.innerHTML = `<span class="pill t-${p.type}">${esc(TYPE_LABEL[p.type])}</span>
    <b>${esc(p.title || '(내용 없음)')}</b>
    ${describe(p, d => fmtKo(d)).filter(x => x !== TYPE_LABEL[p.type]).map(x => `<span>· ${esc(x)}</span>`).join('')}
    ${p.notes.map(n => `<span class="warn">⚠ ${esc(n)}</span>`).join('')}`;
}
async function submit() {
  const p = parsed();
  if (!p) return;
  if (!p.title) { toast('내용을 적어 주세요'); return; }
  const item = {
    type: p.type, title: p.title, date: p.date, endDate: p.endDate, time: p.time, endTime: p.endTime,
    period: p.period, important: p.important, tags: p.tags, repeat: p.repeat, deadline: p.deadline, source: 'quick',
  };
  const saved = await saveItem(item);
  $('#qIn').value = ''; preview();
  if (saved.date) {
    ui.sel = saved.date;
    const d = parseISO(saved.date); ui.ym = [d.getFullYear(), d.getMonth()];
    drawCal(); drawRight();
    const cell = document.querySelector(`.day[data-date="${saved.date}"]`);
    if (cell) { cell.classList.remove('flash'); void cell.offsetWidth; cell.classList.add('flash'); }
  }
  toast(saved.date ? `${fmtKo(saved.date)}에 넣었어요` : '"언젠가 할 일"에 넣었어요', { label: '되돌리기', run: () => deleteItem(saved.id) });
}

/* ---------------- 왼쪽: 지금 · 오늘 시간표 · 확인할 것 ---------------- */
function drawLeft() {
  const el = $('#colL'); if (!el) return;
  const now = new Date(), t = today(now), s = nowStatus(now);
  const d = dayTT(t), P = periods();
  const nowCard = `
    <div class="card now" aria-live="polite">
      <div style="font-size:13px;font-weight:700">${esc(fmtKo(t))} · 지금</div>
      <div class="big">${esc(s.title)}</div>
      <div style="font-size:14px">${esc(s.sub)}${s.left != null ? ` · <b>${s.left}분</b> ${s.kind === 'class' ? '남음' : '뒤'}` : ''}</div>
      ${s.kind === 'class' ? `<div class="bar"><i style="width:${Math.round(s.progress * 100)}%"></i></div>` : ''}
      ${s.kind === 'class' && isJeondam(s.code) ? '<span class="pill t-jeondam" style="align-self:flex-start">전담 시간</span>' : ''}
    </div>`;
  let tt = '';
  if (d && d.periods.length) {
    const cur = s.kind === 'class' ? s.period : -1, done = s.kind === 'after' ? 99 : (s.period ?? -1);
    tt = d.periods.map((c, i) => `
      <div class="tt-row ${i === cur ? 'cur' : ''} ${i < done && i !== cur ? 'done' : ''} ${d.changed?.includes(i) ? 'chg' : ''}">
        <b>${i + 1}</b><span style="flex:1">${d.changed?.includes(i) ? `<s class="note">${esc(subjectName(d.was[i]) || '없음')}</s> → ` : ''}${esc(subjectName(c) || '(비움)')}</span>
        ${d.changed?.includes(i) ? '<span class="pill t-change">변경</span>' : ''}
        ${isJeondam(c) ? '<span class="pill t-jeondam">전담</span>' : ''}
        <span style="font-size:12px">${esc(P[i]?.start || '')}</span>
      </div>`).join('');
  } else {
    tt = `<div class="empty">${d?.holiday ? esc(d.holiday) : '오늘은 수업이 없어요'}</div>`;
  }
  const al = alerts(t);
  el.innerHTML = nowCard + `
    <div class="card"><div class="row" style="justify-content:space-between"><h2>오늘 시간표</h2><span class="row" style="gap:10px"><a href="#lessons" class="note">교과일지</a><a href="#timetable" class="note">주간 보기</a></span></div>
      <div class="tt-list">${tt}</div></div>
    <div class="card alerts"><h2>확인할 것 ${al.length || ''}</h2>
      <div class="note" style="margin-top:-6px">앱이 찾아낸 것 · 처리하면 사라져요</div>
      ${al.length ? al.map((a, i) => a.href ? `<a href="${a.href}"><span class="dot" style="background:${a.color}"></span>${esc(a.text)}</a>`
        : `<button type="button" data-al="${i}"><span class="dot" style="background:${a.color}"></span>${esc(a.text)}</button>`).join('')
        : '<div class="empty">모두 챙겼어요 👍</div>'}
    </div>`;
  $$('[data-al]', el).forEach(b => b.onclick = () => al[+b.dataset.al].run());
}
function alerts(t) {
  const out = [];
  const od = overdue(t);
  od.slice(0, 3).forEach(it => out.push({ color: '#b91c1c', text: `기한 지남 · ${fmtMD(it.endDate || it.date)} ${it.title}`, run: () => openEditor(it) }));
  if (od.length > 3) out.push({ color: '#b91c1c', text: `기한 지난 할 일 ${od.length - 3}건 더`, run: () => select(od[3].date) });
  uncheckedMine(t).slice(0, 4).forEach(c => out.push({ color: '#c2410c', text: `시간표 변경 · ${fmtMD(c.date)} ${c.title || ''} — NEIS 반영 체크`, href: '#room' }));
  if (isOwner()) {
    const open = (state.room.requests || []).filter(r => r.status === 'open');
    if (open.length) out.push({ color: '#c2410c', text: `학년 선생님 변경 요청 ${open.length}건`, href: '#room' });
  }
  docsPending().slice(0, 3).forEach(a => out.push({ color: '#0f766e', text: `서류 · ${fmtMD(a.date)} ${a.no}번 ${a.label} 받기`, href: '#journal?d=' + a.date }));
  budgetAlerts(t).slice(0, 3).forEach(a => out.push({ color: '#a16207', ...a }));
  if (!state.timetable) out.push({ color: '#6d28d9', text: '연간시간표 PDF를 올려 주세요', href: '#timetable' });
  if (!state.profile?.grade) out.push({ color: '#d97706', text: '설정에서 학년·반을 적어 주세요', href: '#settings' });
  return out;
}

/* ---------------- 가운데: 달력 ---------------- */
function select(date) {
  ui.sel = date;
  const d = parseISO(date); ui.ym = [d.getFullYear(), d.getMonth()];
  drawCal(); drawRight();
}
function drawCal() {
  const el = $('#colC'); if (!el) return;
  const [y, m] = ui.ym, t = today();
  const cells = monthGrid(y, m);
  const MAX = 3;
  el.innerHTML = `
    <div class="cal">
      <div class="cal-head">
        <button type="button" class="sq" data-mv="-1" aria-label="이전 달">‹</button>
        <h2 class="h">${y}년 ${m + 1}월</h2>
        <button type="button" class="sq" data-mv="1" aria-label="다음 달">›</button>
        <button type="button" class="btn sm" data-mv="0">오늘</button>
        <div class="legend" style="margin-left:auto">
          ${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" class="pill t-${k}" data-ft="${k}" aria-pressed="${ui.types[k]}">${l}</button>`).join('')}
          ${inRoom() ? `<button type="button" class="pill t-room" data-ft="room" aria-pressed="${ui.types.room}">학년 방</button>` : ''}
        </div>
      </div>
      <div class="grid7">
        ${DOW.map((n, i) => `<div class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${n}</div>`).join('')}
        ${cells.map(c => {
          const its = itemsOn(c.date).filter(it => it.room ? ui.types.room && ui.types[it.type] : ui.types[it.type]);
          const chg = myChangesOn(c.date).length;
          const tt = dayTT(c.date), w = dow(c.date);
          const cls = ['day', !c.inMonth && 'out', (w === 0 || w === 6) && c.inMonth && 'weekend', c.date === t && 'today', c.date === ui.sel && 'sel'].filter(Boolean).join(' ');
          const n = Number(c.date.slice(8));
          return `<button type="button" class="${cls}" data-date="${c.date}" aria-label="${esc(fmtKo(c.date))} ${its.length ? its.length + '건' : ''}">
            <span class="dn" style="${w === 0 ? 'color:#b91c1c' : w === 6 ? 'color:#1d4ed8' : ''}">${n === 1 || !c.inMonth && n === 1 ? (Number(c.date.slice(5, 7)) + '/') : ''}${n}</span>
            ${tt?.holiday ? `<span class="hol">${esc(tt.holiday)}</span>` : ''}
            ${chg ? `<span class="chip t-change">시간표 변경${chg > 1 ? ' ' + chg : ''}</span>` : ''}
            ${its.slice(0, MAX).map(it => `<span class="chip t-${it.type} ${it.room ? 'room' : ''} ${isDone(it, c.date) ? 'done' : ''} ${it.important ? 'imp' : ''}">${it.type === 'todo' && !it.room ? '□ ' : ''}${esc(it.title)}</span>`).join('')}
            ${its.length > MAX ? `<span class="more">+${its.length - MAX}건 더</span>` : ''}
          </button>`;
        }).join('')}
      </div>
    </div>`;
  $$('[data-mv]', el).forEach(b => b.onclick = () => {
    const v = +b.dataset.mv;
    if (v === 0) return select(today());
    const d = new Date(ui.ym[0], ui.ym[1] + v, 1); ui.ym = [d.getFullYear(), d.getMonth()]; drawCal();
  });
  $$('[data-ft]', el).forEach(b => b.onclick = () => { ui.types[b.dataset.ft] = !ui.types[b.dataset.ft]; drawCal(); });
  $$('.day', el).forEach(b => {
    b.onclick = () => select(b.dataset.date);
    b.ondblclick = () => openEditor({ type: 'todo', date: b.dataset.date });
  });
}

/* ---------------- 오른쪽: 선택한 날짜 ---------------- */
function itemRow(it, date) {
  const done = isDone(it, date);
  const tm = periodLabel(it) || (it.type === 'todo' && it.deadline ? '마감' : '');
  if (it.room) return `<div class="it room">
    <span class="pill t-room">학년</span>
    ${tm ? `<span class="tm">${esc(tm)}</span>` : ''}
    <span class="ti">${it.important ? '★ ' : ''}${esc(it.title)}${it.endDate ? ` <span class="note">(~${esc(fmtMD(it.endDate))})</span>` : ''}</span>
    <button type="button" class="edit" data-room="${esc(it.roomId)}" aria-label="${esc(it.title)} 자세히">›</button>
  </div>`;
  return `<div class="it ${done ? 'done' : ''}">
    ${it.type === 'todo' ? `<input type="checkbox" data-done="${esc(it.id)}" ${done ? 'checked' : ''} aria-label="${esc(it.title)} 완료">` : `<span class="pill t-${it.type}">${TYPE_LABEL[it.type]}</span>`}
    ${tm ? `<span class="tm">${esc(tm)}</span>` : ''}
    <span class="ti">${it.important ? '★ ' : ''}${esc(it.title)}${it.endDate ? ` <span class="note">(~${esc(fmtMD(it.endDate))})</span>` : ''}</span>
    <button type="button" class="edit" data-edit="${esc(it.id)}" aria-label="${esc(it.title)} 고치기">✎</button>
  </div>`;
}
function drawRight() {
  const el = $('#colR'); if (!el) return;
  const date = ui.sel, t = today();
  const its = itemsOn(date);
  const todos = its.filter(i => i.type === 'todo'), evs = its.filter(i => i.type !== 'todo');
  const tt = dayTT(date);
  const ttLine = (tt?.holiday ? `<span class="pill t-holiday">${esc(tt.holiday)}</span>`
    : tt?.periods?.length ? `<div class="note">시간표: ${tt.periods.map((c, i) => `${i + 1}.${tt.changed?.includes(i) ? `<b style="color:#c2410c">${esc(subjectName(c) || '비움')}</b>` : esc(subjectName(c))}`).join(' ')}</div>` : '')
    + (tt?.changes || []).map(c => `<a class="chgline" href="#room"><span class="pill t-change">시간표 변경</span> ${esc(c.title || '')}</a>`).join('');
  const some = somedayItems();
  el.innerHTML = `
    <div class="card pop">
      <div class="row" style="align-items:baseline"><h2 style="font-size:24px">${esc(fmtKo(date))}</h2>${date === t ? '<span class="pill" style="background:#fcd34d">오늘</span>' : `<button type="button" class="btn sm" id="toToday">오늘로</button>`}</div>
      ${ttLine}
      <div class="note" style="margin-top:-4px">달력에서 날짜를 누르면 여기에 그날 내용이 나와요 · 두 번 누르면 바로 적기</div>
      <h3 style="margin:4px 0 0;font-size:14px;color:var(--todo-fg)">할 일 ${todos.length}</h3>
      <div class="sel-list">${todos.map(it => itemRow(it, date)).join('') || '<div class="empty">없어요</div>'}</div>
      <h3 style="margin:4px 0 0;font-size:14px;color:var(--evt-fg)">일정 · 행사 ${evs.length}</h3>
      <div class="sel-list">${evs.map(it => itemRow(it, date)).join('') || '<div class="empty">없어요</div>'}</div>
      <div class="row"><button type="button" class="btn sm" id="addHere">＋ 이 날에 적기</button></div>
    </div>
    <div class="card">
      <h2 style="font-size:18px">언젠가 할 일 ${some.length || ''}</h2>
      <div class="sel-list">${some.map(it => itemRow(it, null)).join('') || '<div class="empty">날짜 없이 적으면 여기에 모여요</div>'}</div>
    </div>`;
  if ($('#toToday', el)) $('#toToday', el).onclick = () => select(t);
  $('#addHere', el).onclick = () => openEditor({ type: 'todo', date });
  $$('[data-edit]', el).forEach(b => b.onclick = () => openEditor(state.items.find(x => x.id === b.dataset.edit)));
  $$('[data-room]', el).forEach(b => b.onclick = () => openRoomItem(state.room.events.find(x => x.id === b.dataset.room)));
  $$('[data-done]', el).forEach(c => c.onchange = () => {
    const it = state.items.find(x => x.id === c.dataset.done); if (!it) return;
    if (it.repeat) saveItem({ ...it, doneDates: { ...(it.doneDates || {}), [date]: c.checked } });
    else saveItem({ ...it, done: c.checked });
  });
}
