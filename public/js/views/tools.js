// 교실 도구: 타이머 · 번호 뽑기 · 모둠 나누기 · 자리 바꾸기
// 학생은 번호로만 다뤄요. TV에 띄울 수 있게 "전체 화면" 버튼이 있어요.
import { $, $$, esc, toast } from '../ui.js';
import { state, saveRecord } from '../store.js';
import { today } from '../dates.js';
import { attendanceOn } from './journal.js';

const ui = { tab: 'timer' };
const N = () => Number(state.profile?.students) || 25;
export function absentToday(t = today()) { return [...new Set(attendanceOn(t).filter(r => r.kind === '결석').map(r => r.no))]; }
function pool(excludeAbsent) { const ab = excludeAbsent ? absentToday() : []; return Array.from({ length: N() }, (_, i) => i + 1).filter(n => !ab.includes(n)); }
export function shuffle(a, rnd = Math.random) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const rand = () => { const u = new Uint32Array(1); crypto.getRandomValues(u); return u[0] / 2 ** 32; };

/* ---------- 타이머 (탭을 옮겨도 계속 돌아요) ---------- */
const T = { mode: 'timer', total: 300, left: 300, running: false, endAt: 0, startAt: 0, acc: 0, tick: null, rang: false };
function beep() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach(t => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ac.destination); g.gain.setValueAtTime(0.25, ac.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + t + 0.3); o.start(ac.currentTime + t); o.stop(ac.currentTime + t + 0.3); });
  } catch (e) {}
}
function tTick() {
  if (T.mode === 'timer') {
    T.left = Math.max(0, Math.round((T.endAt - Date.now()) / 1000));
    if (T.left === 0 && T.running) { T.running = false; clearInterval(T.tick); T.rang = true; beep(); toast('⏰ 시간이 다 됐어요'); }
  } else T.acc = Date.now() - T.startAt;
  paintTimer();
}
const fmtS = s => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
const fmtSW = ms => `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(Math.floor(ms / 100) % 10)}`;
function paintTimer() {
  const d = document.getElementById('tDigits'); if (!d) return;
  d.textContent = T.mode === 'timer' ? fmtS(T.left) : fmtSW(T.acc);
  d.classList.toggle('ring', T.rang);
  const bar = document.getElementById('tBar'); if (bar) bar.style.width = T.mode === 'timer' && T.total ? (T.left / T.total * 100) + '%' : '0%';
  const go = document.getElementById('tGo'); if (go) go.textContent = T.running ? '멈추기' : (T.mode === 'timer' && T.left === 0 ? '다시' : '시작');
}
function tStart() {
  if (T.running) { T.running = false; clearInterval(T.tick); if (T.mode === 'stop') T.acc = Date.now() - T.startAt; paintTimer(); return; }
  T.rang = false;
  if (T.mode === 'timer') { if (T.left === 0) T.left = T.total; T.endAt = Date.now() + T.left * 1000; }
  else T.startAt = Date.now() - T.acc;
  T.running = true; clearInterval(T.tick); T.tick = setInterval(tTick, T.mode === 'timer' ? 250 : 100); tTick();
}
function tSet(sec) { T.running = false; clearInterval(T.tick); T.rang = false; T.total = T.left = Math.max(0, Math.min(sec, 99 * 60 + 59)); paintTimer(); }

function drawTimer(el) {
  el.innerHTML = `
    <div class="seg" role="group" aria-label="종류" style="margin-bottom:8px"><button type="button" data-tm="timer" aria-pressed="${T.mode === 'timer'}">타이머</button><button type="button" data-tm="stop" aria-pressed="${T.mode === 'stop'}">스톱워치</button></div>
    <div class="big-digits" id="tDigits" aria-live="off"></div>
    ${T.mode === 'timer' ? `<div class="tbar"><span id="tBar"></span></div>
    <div class="row" style="justify-content:center">${[1, 3, 5, 10, 15, 20].map(m => `<button type="button" class="btn" data-min="${m}">${m}분</button>`).join('')}
      <button type="button" class="btn" data-add="-60">−1분</button><button type="button" class="btn" data-add="60">＋1분</button>
      <label class="row note" style="font-weight:700">직접 <input id="tMin" type="number" min="0" max="99" style="width:60px;min-height:40px;border:2px solid var(--ink);border-radius:8px;padding:0 6px">분 <input id="tSec" type="number" min="0" max="59" style="width:60px;min-height:40px;border:2px solid var(--ink);border-radius:8px;padding:0 6px">초</label></div>` : ''}
    <div class="row" style="justify-content:center;margin-top:8px"><button type="button" class="btn main xl" id="tGo">시작</button><button type="button" class="btn xl" id="tReset">처음으로</button></div>`;
  $$('[data-tm]', el).forEach(b => b.onclick = () => { if (T.running) tStart(); T.mode = b.dataset.tm; T.acc = 0; T.rang = false; drawTimer(el); });
  $$('[data-min]', el).forEach(b => b.onclick = () => tSet(+b.dataset.min * 60));
  $$('[data-add]', el).forEach(b => b.onclick = () => { const run = T.running; if (run) { T.endAt += +b.dataset.add * 1000; T.total = Math.max(T.total, Math.round((T.endAt - Date.now()) / 1000)); tTick(); } else tSet(T.left + +b.dataset.add); });
  const custom = () => tSet((+$('#tMin', el).value || 0) * 60 + (+$('#tSec', el).value || 0));
  if ($('#tMin', el)) { $('#tMin', el).onchange = custom; $('#tSec', el).onchange = custom; }
  $('#tGo', el).onclick = tStart;
  $('#tReset', el).onclick = () => { if (T.mode === 'timer') tSet(T.total); else { T.running = false; clearInterval(T.tick); T.acc = 0; paintTimer(); } };
  paintTimer();
}

/* ---------- 번호 뽑기 ---------- */
const P = { picked: [], last: [], noRepeat: true, exAbsent: true, count: 1, spinning: false };
function drawPick(el) {
  const ab = absentToday();
  const avail = pool(P.exAbsent).filter(n => !(P.noRepeat && P.picked.includes(n)));
  el.innerHTML = `
    <div class="row" style="justify-content:center">
      <label class="row note" style="font-weight:700"><input type="checkbox" id="pAb" ${P.exAbsent ? 'checked' : ''}> 오늘 결석 빼기${ab.length ? ` (${ab.join(', ')}번)` : ''}</label>
      <label class="row note" style="font-weight:700"><input type="checkbox" id="pNr" ${P.noRepeat ? 'checked' : ''}> 뽑힌 번호 빼기</label>
      <label class="row note" style="font-weight:700">한 번에 <select id="pCnt" style="min-height:36px;border:2px solid var(--ink);border-radius:8px">${[1, 2, 3, 4, 5, 6].map(n => `<option ${n === P.count ? 'selected' : ''}>${n}</option>`).join('')}</select>명</label>
    </div>
    <div class="big-digits pick" id="pOut">${P.last.length ? P.last.map(n => `<span>${n}</span>`).join('') : '<span class="note" style="font-size:28px">?</span>'}</div>
    <div class="row" style="justify-content:center"><button type="button" class="btn main xl" id="pGo" ${avail.length ? '' : 'disabled'}>뽑기</button><button type="button" class="btn xl" id="pReset">처음부터</button></div>
    <p class="note" style="text-align:center">남은 번호 ${avail.length}명 · 학생 수 ${N()}명 (학급일지에서 바꿀 수 있어요)</p>
    ${P.picked.length ? `<div class="row" style="justify-content:center">${P.picked.map(n => `<span class="ck ok">${n}</span>`).join('')}</div>` : ''}`;
  $('#pAb', el).onchange = e => { P.exAbsent = e.target.checked; drawPick(el); };
  $('#pNr', el).onchange = e => { P.noRepeat = e.target.checked; drawPick(el); };
  $('#pCnt', el).onchange = e => { P.count = +e.target.value; };
  $('#pReset', el).onclick = () => { P.picked = []; P.last = []; drawPick(el); };
  $('#pGo', el).onclick = () => {
    if (P.spinning) return;
    const av = pool(P.exAbsent).filter(n => !(P.noRepeat && P.picked.includes(n)));
    if (!av.length) return;
    const k = Math.min(P.count, av.length);
    const res = shuffle(av, rand).slice(0, k).sort((a, b) => a - b);
    P.spinning = true;
    const out = $('#pOut', el); let i = 0;
    const iv = setInterval(() => {
      out.innerHTML = Array.from({ length: k }, () => `<span class="spin">${av[Math.floor(Math.random() * av.length)]}</span>`).join('');
      if (++i > 14) { clearInterval(iv); P.spinning = false; P.last = res; P.picked.push(...res); drawPick(el); }
    }, 70);
  };
}

/* ---------- 모둠 나누기 ---------- */
const G = { by: 'groups', n: 6, exAbsent: true, result: null };
export function makeGroups(list, by, n) {
  const k = by === 'groups' ? Math.max(1, Math.min(n, list.length)) : Math.max(1, Math.ceil(list.length / Math.max(1, n)));
  const out = Array.from({ length: k }, () => []);
  list.forEach((x, i) => out[i % k].push(x));
  return out.map(g => g.sort((a, b) => a - b));
}
function drawGroups(el) {
  el.innerHTML = `
    <div class="row" style="justify-content:center">
      <div class="seg"><button type="button" data-by="groups" aria-pressed="${G.by === 'groups'}">모둠 수로</button><button type="button" data-by="size" aria-pressed="${G.by === 'size'}">모둠 인원으로</button></div>
      <input id="gN" type="number" min="1" max="20" value="${G.n}" aria-label="숫자" style="width:70px;min-height:42px;border:2px solid var(--ink);border-radius:8px;padding:0 6px;font-weight:700;font-size:18px">
      <span class="note">${G.by === 'groups' ? '모둠' : '명씩'}</span>
      <label class="row note" style="font-weight:700"><input type="checkbox" id="gAb" ${G.exAbsent ? 'checked' : ''}> 오늘 결석 빼기</label>
      <button type="button" class="btn main" id="gGo">나누기</button>
      ${G.result ? '<button type="button" class="btn" id="gCopy">글로 복사</button>' : ''}
    </div>
    <div class="groups">${(G.result || []).map((g, i) => `<div class="grp"><b>${i + 1}모둠</b><div>${g.map(n => `<span>${n}</span>`).join('')}</div></div>`).join('') || '<div class="empty">"나누기"를 누르세요</div>'}</div>`;
  $$('[data-by]', el).forEach(b => b.onclick = () => { G.by = b.dataset.by; drawGroups(el); });
  $('#gN', el).onchange = e => { G.n = Math.max(1, +e.target.value || 1); };
  $('#gAb', el).onchange = e => { G.exAbsent = e.target.checked; };
  $('#gGo', el).onclick = () => { G.n = Math.max(1, +$('#gN', el).value || 1); G.result = makeGroups(shuffle(pool(G.exAbsent), rand), G.by, G.n); drawGroups(el); };
  if ($('#gCopy', el)) $('#gCopy', el).onclick = async () => {
    const txt = G.result.map((g, i) => `${i + 1}모둠: ${g.join(', ')}`).join('\n');
    try { await navigator.clipboard.writeText(txt); toast('복사했어요'); } catch (e) { toast('복사하지 못했어요'); }
  };
}

/* ---------- 자리 바꾸기 ---------- */
const S = { sel: null, view: 'teacher' };
function seatsRec() { return state.tools.find(t => t.id === 'seats') || { id: 'seats', rows: 5, cols: 6, seats: [], locked: [] }; }
// 잠긴 자리는 그대로, 나머지 번호를 섞어요. 빈 자리는 뒤쪽부터 남겨요.
export function arrange(rows, cols, numbers, cur = [], locked = [], rnd = Math.random) {
  const size = rows * cols;
  const seats = Array(size).fill(null);
  const keep = new Set();
  locked.forEach(i => { if (i < size && cur[i] != null && numbers.includes(cur[i])) { seats[i] = cur[i]; keep.add(cur[i]); } });
  const rest = shuffle(numbers.filter(n => !keep.has(n)), rnd);
  for (let i = 0; i < size && rest.length; i++) if (seats[i] == null && !locked.includes(i)) seats[i] = rest.shift();
  return { seats, overflow: rest };
}
function drawSeats(el) {
  const r = seatsRec();
  const rows = r.rows, cols = r.cols, seats = r.seats || [], locked = r.locked || [];
  const order = [...Array(rows * cols).keys()];
  // 자리 0번은 칠판 바로 앞 줄(학생 눈으로 왼쪽 앞). 교사 쪽에서 보면 180도 돌려서 보여요. 빈자리는 뒤쪽에 남아요.
  const shown = S.view === 'student' ? order : order.slice().reverse();
  el.innerHTML = `
    <div class="row noprint" style="justify-content:center">
      <label class="row note" style="font-weight:700">줄 <input id="sR" type="number" min="1" max="10" value="${rows}" style="width:60px;min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 6px"></label>
      <label class="row note" style="font-weight:700">칸 <input id="sC" type="number" min="1" max="10" value="${cols}" style="width:60px;min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 6px"></label>
      <span class="note">자리 ${rows * cols} · 학생 ${N()}명</span>
      <button type="button" class="btn main" id="sGo">섞기</button>
      <div class="seg sm"><button type="button" data-sv="teacher" aria-pressed="${S.view === 'teacher'}">교사 쪽에서</button><button type="button" data-sv="student" aria-pressed="${S.view === 'student'}">학생 쪽에서</button></div>
      <button type="button" class="btn" id="sPrint">인쇄</button>
    </div>
    <p class="note noprint" style="text-align:center;margin:4px 0">두 자리를 차례로 누르면 서로 바꿔요. 자리를 길게 누르거나 오른쪽 클릭하면 🔒 고정돼서 섞어도 그대로예요.${r.savedAt ? ` · 마지막 저장 ${new Date(r.savedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : ''}</p>
    <div class="seatwrap">
      ${S.view === 'student' ? '<div class="board">칠판</div>' : ''}
      <div class="seats" style="grid-template-columns:repeat(${cols},1fr)">${shown.map(i => `<button type="button" class="seat ${seats[i] == null ? 'empty' : ''} ${locked.includes(i) ? 'lock' : ''} ${S.sel === i ? 'sel' : ''}" data-seat="${i}">${seats[i] ?? ''}${locked.includes(i) ? '<small>🔒</small>' : ''}</button>`).join('')}</div>
      ${S.view === 'teacher' ? '<div class="board">칠판 · 교탁</div>' : ''}
    </div>`;
  const save = (patch, msg) => saveRecord('tools', { ...seatsRec(), ...patch, savedAt: Date.now() }).then(() => msg && toast(msg));
  const size = () => { const R = Math.max(1, Math.min(10, +$('#sR', el).value || 1)), C = Math.max(1, Math.min(10, +$('#sC', el).value || 1)); return [R, C]; };
  $('#sR', el).onchange = $('#sC', el).onchange = () => { const [R, C] = size(); save({ rows: R, cols: C, locked: (seatsRec().locked || []).filter(i => i < R * C) }).then(() => drawSeats(el)); };
  $('#sGo', el).onclick = async () => {
    const [R, C] = size(), cur = seatsRec();
    const { seats: ns, overflow } = arrange(R, C, Array.from({ length: N() }, (_, i) => i + 1), cur.seats || [], cur.locked || [], rand);
    await save({ rows: R, cols: C, seats: ns, prev: cur.seats || [] }, overflow.length ? `자리가 모자라요: ${overflow.join(', ')}번` : '자리를 섞었어요');
    drawSeats(el);
  };
  $$('[data-sv]', el).forEach(b => b.onclick = () => { S.view = b.dataset.sv; drawSeats(el); });
  $('#sPrint', el).onclick = () => { document.body.classList.add('print-seats'); window.print(); setTimeout(() => document.body.classList.remove('print-seats'), 500); };
  const toggleLock = async i => {
    const cur = seatsRec(), lk = new Set(cur.locked || []);
    lk.has(i) ? lk.delete(i) : lk.add(i);
    await save({ locked: [...lk] }); drawSeats(el);
  };
  $$('[data-seat]', el).forEach(b => {
    const i = +b.dataset.seat; let press = null;
    b.oncontextmenu = e => { e.preventDefault(); if (press && press !== 'long') clearTimeout(press); press = null; toggleLock(i); };
    b.onpointerdown = e => { if (e.button !== 0) return; press = setTimeout(() => { press = 'long'; toggleLock(i); }, 600); };
    b.onpointerup = b.onpointerleave = () => { if (press && press !== 'long') clearTimeout(press); };
    b.onclick = async () => {
      if (press === 'long') { press = null; return; }
      if (S.sel == null) { S.sel = i; drawSeats(el); return; }
      if (S.sel === i) { S.sel = null; drawSeats(el); return; }
      const cur = seatsRec(), s2 = (cur.seats || []).slice(); while (s2.length < cur.rows * cur.cols) s2.push(null);
      [s2[S.sel], s2[i]] = [s2[i], s2[S.sel]]; S.sel = null;
      await save({ seats: s2 }); drawSeats(el);
    };
  });
}

/* ---------- 화면 ---------- */
const TABS = [['timer', '⏱ 타이머'], ['pick', '🎲 번호 뽑기'], ['groups', '👥 모둠 나누기'], ['seats', '🪑 자리 바꾸기']];
export function render(root) {
  root.innerHTML = `
    <div class="row noprint" style="justify-content:space-between;margin-bottom:12px">
      <div class="row"><h1 class="h" style="font-size:28px">교실 도구</h1>
        <div class="seg" role="tablist">${TABS.map(([k, l]) => `<button type="button" role="tab" data-tt="${k}" aria-pressed="${ui.tab === k}">${l}</button>`).join('')}</div></div>
      <button type="button" class="btn" id="fs">⛶ 전체 화면</button>
    </div>
    <section class="card pop toolpane" id="tool"></section>`;
  const pane = $('#tool', root);
  const show = () => ({ timer: drawTimer, pick: drawPick, groups: drawGroups, seats: drawSeats }[ui.tab])(pane);
  $$('[data-tt]', root).forEach(b => b.onclick = () => { ui.tab = b.dataset.tt; $$('[data-tt]', root).forEach(x => x.setAttribute('aria-pressed', x === b)); show(); });
  $('#fs', root).onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else pane.requestFullscreen?.().catch(() => toast('전체 화면을 열 수 없어요')); };
  show();
  return () => {};
}
