// 예산: 예산 항목마다 추가·차감·집행 예정을 적고 남은 금액을 봐요
import { $, $$, esc, toast, modal, download } from '../ui.js';
import { state, subscribe, saveRecord, deleteRecord } from '../store.js';
import { today, fmtKo, fmtMD } from '../dates.js';
import { quickParse } from '../quickparse.js';

const ui = { sel: null, year: null, filter: 'all' };
const PRESETS = ['학급운영비', '학년 협의회비', '교과 학습준비물', '체험학습비', '동아리 운영비', '업무 추진비'];

/* ---------- 계산 ---------- */
export const won = n => (Math.round(Number(n) || 0)).toLocaleString('ko-KR') + '원';
export function schoolYearOf(date = today()) { const y = +date.slice(0, 4), m = +date.slice(5, 7); return m < 3 ? y - 1 : y; }

// "3만5천원" "35,000" "3.5만" "12만원" "1200" → 숫자
export function parseAmount(s) {
  s = String(s || '').replace(/[,\s원]/g, '');
  const m = s.match(/^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)천만)?(?:(\d+(?:\.\d+)?)만)?(?:(\d+(?:\.\d+)?)천)?(?:(\d+(?:\.\d+)?)백)?(\d+)?$/);
  if (!m || !s) return null;
  const [, eok, cheonman, man, cheon, baek, rest] = m;
  const n = (+eok || 0) * 1e8 + (+cheonman || 0) * 1e7 + (+man || 0) * 1e4 + (+cheon || 0) * 1e3 + (+baek || 0) * 100 + (+rest || 0);
  return n > 0 ? Math.round(n) : null;
}
const AMOUNT_RE = /([+\-−]?)\s*((?:\d[\d,]*(?:\.\d+)?\s*(?:억|천만|만|천|백)\s*)+(?:\d[\d,]*)?\s*원?|\d{1,3}(?:,\d{3})+\s*원?|\d{3,}\s*원|\d{4,})/;
const ADD_RE = /추가|배정|입금|환급|반환|증액|이월|받음/;

// 한 줄 입력: "12/3 간식 35,000원 @다이소" "+50만 추가 배정" "다음 주 금요일 체험학습 버스 120만 예정"
export function parseLog(text, { today: t = today() } = {}) {
  let s = String(text || '').trim();
  // 금액 후보가 여럿이면 단위(원·만·천)나 쉼표가 붙은 것, 없으면 마지막 것을 골라요 ("2026 학급비 30만")
  const all = [...s.matchAll(new RegExp(AMOUNT_RE.source, 'g'))].filter(x => !/^\d{4}$/.test(x[2].trim()) || /원/.test(x[2]));
  const am = all.find(x => /[원만천억백,]/.test(x[2])) || all[all.length - 1];
  if (!am) return { error: '금액을 찾지 못했어요' };
  const amount = parseAmount(am[2]);
  if (!amount) return { error: '금액을 찾지 못했어요' };
  s = (s.slice(0, am.index) + ' ' + s.slice(am.index + am[0].length)).trim();
  let vendor = null;
  const vm = s.match(/@\s*(\S+)/); if (vm) { vendor = vm[1]; s = s.replace(vm[0], ' '); }
  const planned = /예정|할 것|살 것|계획/.test(s);
  s = s.replace(/\(?\s*(?:집행\s*)?예정\s*\)?/g, ' ');
  const kind = am[1] === '+' || (am[1] !== '-' && am[1] !== '−' && ADD_RE.test(s)) ? 'add' : 'spend';
  const p = quickParse(s, { today: t, type: 'todo', periods: [] });
  const noDate = !p.date || p.notes.some(n => /날짜가 없어서/.test(n));
  const title = (p.title || s).replace(/\s+/g, ' ').trim() || (kind === 'add' ? '예산 추가' : '집행');
  return { amount, kind, vendor, title, date: noDate ? t : p.date, planned };
}

export function budgetStats(b, logs = state.budgetLogs) {
  const L = logs.filter(l => l.budgetId === b.id);
  const sum = (f) => L.filter(f).reduce((a, l) => a + (Number(l.amount) || 0), 0);
  const added = sum(l => l.kind === 'add' && l.status !== 'planned');
  const spent = sum(l => l.kind === 'spend' && l.status !== 'planned');
  const planned = sum(l => l.kind === 'spend' && l.status === 'planned');
  const total = (Number(b.total) || 0) + added;
  const remain = total - spent;
  return { total, added, spent, planned, remain, after: remain - planned, rate: total ? spent / total : 0, count: L.length };
}

// 오늘 화면 "확인할 것"
export function budgetAlerts(t = today()) {
  const out = [];
  state.budgets.filter(b => !b.archived).forEach(b => {
    const st = budgetStats(b);
    if (st.after < 0) out.push({ text: `예산 · ${b.name} ${won(-st.after)} 넘어요(예정 포함)`, href: '#budget?b=' + b.id });
    else if (st.total && st.after / st.total < 0.1 && st.after > 0) out.push({ text: `예산 · ${b.name} 남은 금액 ${won(st.after)}`, href: '#budget?b=' + b.id });
  });
  state.budgetLogs.forEach(l => {
    const b = state.budgets.find(x => x.id === l.budgetId); if (!b || b.archived) return;
    if (l.status === 'planned' && l.date < t) out.push({ text: `예산 · ${fmtMD(l.date)} ${l.title} 집행했나요?`, href: '#budget?b=' + b.id });
    else if (l.kind === 'spend' && l.status !== 'planned' && !l.receipt && l.date <= t) out.push({ text: `예산 · ${fmtMD(l.date)} ${l.title} 증빙 받기`, href: '#budget?b=' + b.id });
  });
  return out;
}

/* ---------- 화면 ---------- */
export function render(root) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  if (q.get('b')) ui.sel = q.get('b');
  if (!ui.year) ui.year = schoolYearOf();
  const draw = () => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox' && a.value) return;
    const years = [...new Set([schoolYearOf(), ...state.budgets.map(b => Number(b.year)).filter(Boolean)])].sort((x, y) => y - x);
    const list = state.budgets.filter(b => Number(b.year) === ui.year).sort((x, y) => (x.archived - y.archived) || (x.order || x.createdAt || 0) - (y.order || y.createdAt || 0));
    if (!list.some(b => b.id === ui.sel)) ui.sel = list.find(b => !b.archived)?.id || null;
    root.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:12px">
        <div class="row"><h1 class="h" style="font-size:28px">예산</h1>
          <select id="bYear" aria-label="학년도" style="min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 8px;font-weight:700">${years.map(y => `<option value="${y}" ${y === ui.year ? 'selected' : ''}>${y}학년도</option>`).join('')}</select></div>
        <button type="button" class="btn main" id="bNew">＋ 예산 만들기</button>
      </div>
      ${list.length ? `<div class="bgrid">${list.map(cardHTML).join('')}</div>` : emptyHTML()}
      <div id="bDetail" style="margin-top:16px"></div>`;
    $('#bYear').onchange = e => { ui.year = +e.target.value; ui.sel = null; draw(); };
    $('#bNew').onclick = () => editBudget({ year: ui.year });
    $$('[data-bsel]', root).forEach(b => b.onclick = () => { ui.sel = b.dataset.bsel; draw(); });
    $$('[data-preset]', root).forEach(b => b.onclick = () => editBudget({ year: ui.year, name: b.dataset.preset }));
    const b = state.budgets.find(x => x.id === ui.sel);
    if (b) drawDetail($('#bDetail'), b);
  };
  ui.redraw = draw;
  draw();
  return subscribe(draw);
}

function bar(st) {
  const w = v => Math.max(0, Math.min(100, st.total ? v / st.total * 100 : 0)).toFixed(1);
  return `<div class="bbar" role="img" aria-label="집행 ${Math.round(st.rate * 100)}%"><span class="sp" style="width:${w(st.spent)}%"></span><span class="pl" style="width:${w(Math.min(st.planned, Math.max(0, st.remain)))}%"></span></div>`;
}
function cardHTML(b) {
  const st = budgetStats(b);
  return `<button type="button" class="bcard ${b.id === ui.sel ? 'sel' : ''} ${b.archived ? 'arch' : ''} ${st.after < 0 ? 'over' : ''}" data-bsel="${esc(b.id)}">
    <span class="bname">${esc(b.name)}${b.archived ? ' <span class="pill">보관</span>' : ''}</span>
    <span class="bremain">${won(st.remain)}</span>
    <span class="note">남은 금액${st.planned ? ` · 예정 빼면 ${won(st.after)}` : ''}</span>
    ${bar(st)}
    <span class="note">총 ${won(st.total)} · 집행 ${Math.round(st.rate * 100)}%</span>
  </button>`;
}
function emptyHTML() {
  return `<div class="card" style="text-align:center;padding:28px">
    <p style="margin:0 0 10px">아직 예산이 없어요. 자주 쓰는 이름으로 바로 만들 수 있어요.</p>
    <div class="row" style="justify-content:center">${PRESETS.map(p => `<button type="button" class="btn sm" data-preset="${esc(p)}">${esc(p)}</button>`).join('')}</div></div>`;
}

function drawDetail(el, b) {
  const st = budgetStats(b), t = today();
  const logs = state.budgetLogs.filter(l => l.budgetId === b.id).sort((x, y) => x.date.localeCompare(y.date) || (x.createdAt || 0) - (y.createdAt || 0));
  // 잔액은 집행 완료만으로 계산
  let run = Number(b.total) || 0;
  const rows = logs.map(l => {
    if (l.status !== 'planned') run += l.kind === 'add' ? +l.amount : -l.amount;
    return { ...l, run: l.status !== 'planned' ? run : null };
  });
  const shown = rows.filter(l => ui.filter === 'all' || (ui.filter === 'planned' ? l.status === 'planned' : ui.filter === 'noreceipt' ? (l.kind === 'spend' && l.status !== 'planned' && !l.receipt) : true));
  el.innerHTML = `<section class="card pop">
    <div class="row" style="justify-content:space-between">
      <div class="row"><h2 style="font-size:24px">${esc(b.name)}</h2>${b.memo ? `<span class="note">${esc(b.memo)}</span>` : ''}</div>
      <div class="row"><button type="button" class="btn sm" id="bEdit">예산 고치기</button><button type="button" class="btn sm" id="bCsv">엑셀로 받기(CSV)</button></div>
    </div>
    <div class="bstats">
      <div><span class="note">처음 예산</span><b>${won(b.total)}</b></div>
      <div><span class="note">추가</span><b>${won(st.added)}</b></div>
      <div><span class="note">집행</span><b>${won(st.spent)}</b></div>
      <div><span class="note">집행 예정</span><b>${won(st.planned)}</b></div>
      <div class="big"><span class="note">남은 금액</span><b>${won(st.remain)}</b>${st.planned ? `<span class="note">예정 빼면 ${won(st.after)}</span>` : ''}</div>
    </div>
    ${bar(st)}
    <div class="quick" style="margin-top:6px"><div class="quick-row">
      <div class="seg" role="group" aria-label="종류"><button type="button" data-lk="spend" aria-pressed="true">차감</button><button type="button" data-lk="add" aria-pressed="false">추가</button></div>
      <input id="lIn" type="text" autocomplete="off" placeholder="예: 12/3 간식 35,000원 @다이소 · +50만 추가 배정 · 12/18 체험학습 버스 120만 예정">
      <button type="button" class="btn main" id="lGo">적기</button><button type="button" class="btn" id="lMore">자세히</button>
    </div><div class="preview" id="lPrev"><span>날짜·금액·@구매처·"예정"을 알아들어요. 금액은 35000, 3만5천, 3.5만 모두 돼요.</span></div></div>
    <div class="row" style="justify-content:space-between;margin-top:6px">
      <div class="seg sm" role="group" aria-label="보기">${[['all', '전체'], ['planned', '집행 예정'], ['noreceipt', '증빙 안 받음']].map(([k, l]) => `<button type="button" data-lf="${k}" aria-pressed="${ui.filter === k}">${l}</button>`).join('')}</div>
      <span class="note">${logs.length}건</span>
    </div>
    <div class="tbl-wrap" style="border-width:2px"><table class="ledger">
      <thead><tr><th>날짜</th><th>내용</th><th class="num">추가</th><th class="num">차감</th><th class="num">잔액</th><th>상태</th><th>증빙</th><th></th></tr></thead>
      <tbody>${shown.map(l => `<tr class="${l.status === 'planned' ? 'planned' : ''}">
        <td>${esc(fmtMD(l.date))}</td>
        <td><b>${esc(l.title)}</b>${l.vendor ? ` <span class="note">@${esc(l.vendor)}</span>` : ''}${l.memo ? `<br><span class="note">${esc(l.memo)}</span>` : ''}</td>
        <td class="num add">${l.kind === 'add' ? won(l.amount) : ''}</td>
        <td class="num">${l.kind === 'spend' ? won(l.amount) : ''}</td>
        <td class="num">${l.run == null ? '<span class="note">—</span>' : won(l.run)}</td>
        <td>${l.status === 'planned' ? `<button type="button" class="btn sm" data-ldone="${esc(l.id)}" title="집행했으면 누르세요">예정 → 집행</button>` : '<span class="pill t-event">집행</span>'}</td>
        <td>${l.kind === 'spend' && l.status !== 'planned' ? `<input type="checkbox" data-lrc="${esc(l.id)}" ${l.receipt ? 'checked' : ''} aria-label="증빙 받음" style="width:20px;height:20px;accent-color:#6d28d9">` : ''}</td>
        <td class="nowrap"><button type="button" class="edit" data-led="${esc(l.id)}" aria-label="고치기">✎</button><button type="button" class="edit" data-ldel="${esc(l.id)}" aria-label="지우기">✕</button></td>
      </tr>`).join('') || '<tr><td colspan="8"><div class="empty">기록이 없어요</div></td></tr>'}</tbody>
    </table></div>
  </section>`;
  let kind = 'spend';
  const inp = $('#lIn', el);
  const prev = () => {
    const v = inp.value.trim(); if (!v) { $('#lPrev', el).innerHTML = '<span>날짜·금액·@구매처·"예정"을 알아들어요. 금액은 35000, 3만5천, 3.5만 모두 돼요.</span>'; return null; }
    const p = parseLog(v, { today: t }); if (p.error) { $('#lPrev', el).innerHTML = `<span style="color:#b91c1c">${esc(p.error)}</span>`; return null; }
    if (kind === 'add' && !/^[-−]/.test(v)) p.kind = 'add';
    $('#lPrev', el).innerHTML = `<span class="pill ${p.kind === 'add' ? 't-event' : 't-todo'}">${p.kind === 'add' ? '추가' : '차감'}</span><b>${esc(p.title)}</b><span>· ${won(p.amount)} · ${esc(fmtKo(p.date))}${p.vendor ? ' · @' + esc(p.vendor) : ''}${p.planned ? ' · <b>집행 예정</b>' : ''}</span>`;
    return p;
  };
  $$('[data-lk]', el).forEach(x => x.onclick = () => { kind = x.dataset.lk; $$('[data-lk]', el).forEach(y => y.setAttribute('aria-pressed', y === x)); prev(); });
  inp.oninput = prev;
  const go = async () => {
    const p = prev(); if (!p) { if (inp.value.trim()) toast('금액을 적어 주세요'); return; }
    const r = await saveRecord('budgetLogs', { budgetId: b.id, date: p.date, kind: p.kind, amount: p.amount, title: p.title, vendor: p.vendor, status: p.planned ? 'planned' : 'done', receipt: false });
    inp.value = ''; inp.blur(); ui.redraw && ui.redraw();
    setTimeout(() => $('#lIn')?.focus(), 0);
    toast(`${p.kind === 'add' ? '추가' : '차감'} ${won(p.amount)} 적었어요`, { label: '되돌리기', run: () => deleteRecord('budgetLogs', r.id) });
  };
  inp.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); go(); } };
  $('#lGo', el).onclick = go;
  $('#lMore', el).onclick = () => editLog({ budgetId: b.id, kind, date: t, status: 'done' });
  $('#bEdit', el).onclick = () => editBudget(b);
  $('#bCsv', el).onclick = () => exportCsv(b, rows);
  $$('[data-lf]', el).forEach(x => x.onclick = () => { ui.filter = x.dataset.lf; drawDetail(el, b); });
  $$('[data-ldone]', el).forEach(x => x.onclick = () => { const l = logs.find(y => y.id === x.dataset.ldone); saveRecord('budgetLogs', { ...l, status: 'done', date: l.date > t ? t : l.date }); toast('집행으로 바꿨어요'); });
  $$('[data-lrc]', el).forEach(x => x.onchange = () => { const l = logs.find(y => y.id === x.dataset.lrc); saveRecord('budgetLogs', { ...l, receipt: x.checked }); });
  $$('[data-led]', el).forEach(x => x.onclick = () => editLog(logs.find(y => y.id === x.dataset.led)));
  $$('[data-ldel]', el).forEach(x => x.onclick = async () => { const l = logs.find(y => y.id === x.dataset.ldel); await deleteRecord('budgetLogs', l.id); toast('지웠어요', { label: '되돌리기', run: () => saveRecord('budgetLogs', l) }); });
}

function editBudget(b = {}) {
  const m = modal(`
    <h2 class="h" style="font-size:22px">${b.id ? '예산 고치기' : '예산 만들기'}</h2>
    <label class="field">이름<input id="eName" type="text" value="${esc(b.name || '')}" placeholder="예: 학급운영비"></label>
    <div class="row">
      <label class="field" style="flex:1">처음 예산 금액<input id="eTotal" type="text" inputmode="numeric" value="${b.total ? esc(Number(b.total).toLocaleString('ko-KR')) : ''}" placeholder="예: 300,000 또는 30만"></label>
      <label class="field" style="flex:0 0 120px">학년도<input id="eYear" type="number" value="${esc(b.year || schoolYearOf())}"></label>
    </div>
    <span class="note" id="eTotalMsg"></span>
    <label class="field">메모<input id="eMemo" type="text" value="${esc(b.memo || '')}" placeholder="예: 학급당 30만 원, 12월 20일까지 집행"></label>
    ${b.id ? `<label class="row"><input type="checkbox" id="eArch" ${b.archived ? 'checked' : ''} style="width:20px;height:20px"> 보관 (다 쓴 예산을 아래로 내리고 알림을 꺼요)</label>` : ''}
    <div class="row" style="justify-content:space-between">
      ${b.id ? '<button type="button" class="btn warn" id="eDel">지우기</button>' : '<span></span>'}
      <div class="row"><button type="button" class="btn" id="eNo">취소</button><button type="button" class="btn main" id="eOk">저장</button></div>
    </div>`);
  const tot = () => parseAmount($('#eTotal', m).value);
  $('#eTotal', m).oninput = () => { const n = tot(); $('#eTotalMsg', m).textContent = n ? `= ${won(n)}` : ''; };
  $('#eTotal', m).oninput();
  $('#eNo', m).onclick = () => m.close();
  if ($('#eDel', m)) $('#eDel', m).onclick = async () => {
    const logs = state.budgetLogs.filter(l => l.budgetId === b.id);
    if (!confirm(`"${b.name}"과 기록 ${logs.length}건을 지울까요?`)) return;
    m.close();
    for (const l of logs) await deleteRecord('budgetLogs', l.id);
    await deleteRecord('budgets', b.id);
    toast('예산을 지웠어요', { label: '되돌리기', run: async () => { await saveRecord('budgets', b); for (const l of logs) await saveRecord('budgetLogs', l); } });
  };
  $('#eOk', m).onclick = async () => {
    const name = $('#eName', m).value.trim();
    const total = $('#eTotal', m).value.trim() ? tot() : 0;
    if (!name) { toast('이름을 적어 주세요'); return; }
    if (total == null) { toast('금액을 숫자로 적어 주세요'); return; }
    const r = await saveRecord('budgets', { ...b, name, total, year: +$('#eYear', m).value || schoolYearOf(), memo: $('#eMemo', m).value.trim() || null, archived: !!$('#eArch', m)?.checked });
    ui.sel = r.id; ui.year = r.year; m.close(); toast('저장했어요');
  };
}

function editLog(l) {
  const m = modal(`
    <h2 class="h" style="font-size:22px">${l.id ? '기록 고치기' : '기록 적기'}</h2>
    <div class="seg" role="group" aria-label="종류"><button type="button" data-k="spend" aria-pressed="${l.kind !== 'add'}">차감(집행)</button><button type="button" data-k="add" aria-pressed="${l.kind === 'add'}">추가(배정)</button></div>
    <label class="field">내용<input id="gTitle" type="text" value="${esc(l.title || '')}"></label>
    <div class="row">
      <label class="field" style="flex:1">금액<input id="gAmt" type="text" inputmode="numeric" value="${l.amount ? esc(Number(l.amount).toLocaleString('ko-KR')) : ''}"></label>
      <label class="field" style="flex:1">날짜<input id="gDate" type="date" value="${esc(l.date || today())}"></label>
    </div>
    <label class="field">구매처<input id="gVendor" type="text" value="${esc(l.vendor || '')}"></label>
    <label class="field">메모<input id="gMemo" type="text" value="${esc(l.memo || '')}" placeholder="예: 품의 번호, 영수증 위치"></label>
    <div class="row">
      <label class="row"><input type="checkbox" id="gPlan" ${l.status === 'planned' ? 'checked' : ''} style="width:20px;height:20px"> 아직 집행 전(예정)</label>
      <label class="row"><input type="checkbox" id="gRc" ${l.receipt ? 'checked' : ''} style="width:20px;height:20px"> 증빙 받음</label>
    </div>
    <div class="row" style="justify-content:flex-end"><button type="button" class="btn" id="gNo">취소</button><button type="button" class="btn main" id="gOk">저장</button></div>`);
  let kind = l.kind || 'spend';
  $$('[data-k]', m).forEach(x => x.onclick = () => { kind = x.dataset.k; $$('[data-k]', m).forEach(y => y.setAttribute('aria-pressed', y === x)); });
  $('#gNo', m).onclick = () => m.close();
  $('#gOk', m).onclick = async () => {
    const amount = parseAmount($('#gAmt', m).value), title = $('#gTitle', m).value.trim();
    if (!title || !amount) { toast('내용과 금액을 적어 주세요'); return; }
    await saveRecord('budgetLogs', { ...l, kind, title, amount, date: $('#gDate', m).value || today(), vendor: $('#gVendor', m).value.trim() || null,
      memo: $('#gMemo', m).value.trim() || null, status: $('#gPlan', m).checked ? 'planned' : 'done', receipt: $('#gRc', m).checked });
    m.close(); toast('저장했어요');
  };
}

function exportCsv(b, rows) {
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['날짜', '내용', '구매처', '추가', '차감', '잔액', '상태', '증빙', '메모'].map(q).join(',')];
  lines.push([b.year + '학년도', '처음 예산', '', b.total || 0, '', b.total || 0, '', '', ''].map(q).join(','));
  rows.forEach(l => lines.push([l.date, l.title, l.vendor || '', l.kind === 'add' ? l.amount : '', l.kind === 'spend' ? l.amount : '', l.run ?? '', l.status === 'planned' ? '예정' : '집행', l.kind === 'spend' && l.status !== 'planned' ? (l.receipt ? 'O' : 'X') : '', l.memo || ''].map(q).join(',')));
  const st = budgetStats(b);
  lines.push(['', '합계', '', st.added, st.spent, st.remain, '', '', ''].map(q).join(','));
  download(`예산-${b.name}-${today()}.csv`, '﻿' + lines.join('\r\n'), 'text/csv');
}
