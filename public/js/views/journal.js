// 학급일지: 출결(번호·사유만 저장) + 그날 메모 + 결석신고서·체험학습 서류 출력 연결
// 학생 이름은 어디에도 저장하지 않아요. 서류출력실에서 출력할 때만 적어요.
import { $, $$, esc, toast } from '../ui.js';
import { state, subscribe, saveRecord, deleteRecord, saveProfile } from '../store.js';
import { today, fmtKo, fmtMD, monthGrid, DOW, dow, addDays, parse as parseISO } from '../dates.js';
import { baseTT } from '../school.js';

export const KINDS = ['결석', '지각', '조퇴', '결과'];
export const REASONS = ['질병', '미인정', '기타', '출석인정'];
const REASON_HINT = { 질병: '아파서', 미인정: '무단·태만 등', 기타: '경조사·천재지변 등', 출석인정: '체험학습·대회 등' };
const QUICK = { 질병: ['감기', '발열', '복통', '두통', '장염', '병원 진료', '독감'], 미인정: ['무단', '늦잠', '가정 사정'], 기타: ['경조사', '가족 행사', '천재지변'], 출석인정: ['교외체험학습', '대회 참가', '법정 감염병'] };

const ui = { sel: null, ym: null, nos: new Set(), kind: '결석', reason: '질병' };

/* ---------- 계산 ---------- */
function isSchoolDay(d) {
  const tt = baseTT(d), w = dow(d);
  if (tt) return !tt.holiday;
  return w > 0 && w < 6;
}
export function schoolDays(from, to) {
  let n = 0;
  for (let d = from; d <= (to || from); d = addDays(d, 1)) if (isSchoolDay(d)) n++;
  return n;
}
function recOn(r, date) {
  if (date < r.date || date > (r.endDate || r.date)) return false;
  return r.date === date || isSchoolDay(date);
}
export function attendanceOn(date) { return state.attendance.filter(r => recOn(r, date)).sort((a, b) => a.no - b.no); }
export const label = r => `${r.reason}${r.kind}`;

// 이 기록에 맞는 서류: { tpl, name }
export function docFor(r) {
  const tx = r.reasonText || '';
  if (r.reason === '출석인정' && /체험/.test(tx)) return { tpl: 'trip-apply', name: '체험학습 신청서', report: { tpl: 'trip-report', name: '체험학습 결과보고서' } };
  if (r.kind === '결석') return { tpl: 'absence', name: '결석신고서' };
  return null;
}
// 결석신고서의 "증빙 종류" 고르기 (사유 구분 + 일수 + 사유 글)
export function evidenceFor(r) {
  const days = schoolDays(r.date, r.endDate), tx = r.reasonText || '';
  if (/생리/.test(tx)) return '극심한 생리통 (월 1회)';
  if (r.reason === '질병' || (r.reason === '출석인정' && /감염/.test(tx))) {
    if (/감염|코로나|인플루엔자|독감|수두|홍역|결핵|유행성|볼거리|수족구/.test(tx)) return '법정 감염병 (진단서·의견서)';
    return days >= 3 ? '질병 3일 이상 (진단서·의견서 첨부)' : '질병 1~2일 (신고서만 제출)';
  }
  if (r.reason === '미인정') return days >= 3 ? '미인정 3일 이상 (가정방문)' : '미인정 1~2일 (신고서만 제출)';
  if (r.reason === '기타' || r.reason === '출석인정') return /대회|천재|재난|태풍|폭설/.test(tx) ? '천재지변·대회 참가 등 (관련 증빙서류)' : '경조사 (관련 증빙서류)';
  return '';
}
// 서류출력실 주소 (값은 주소의 # 뒤에 담아 서버로 가지 않아요. 이름은 담지 않아요)
export function formsUrl(r, which = 'main') {
  const d = docFor(r); if (!d) return null;
  const tpl = which === 'report' && d.report ? d.report.tpl : d.tpl;
  const p = state.profile || {};
  const v = { 학년: p.grade ? String(p.grade) : undefined, 반: p.classNo ? String(p.classNo) : undefined, 번호: String(r.no) };
  if (tpl === 'absence') Object.assign(v, { '결석 시작일': r.date, '결석 종료일': r.endDate || r.date, '결석 사유': r.reasonText || r.reason, '증빙 종류': evidenceFor(r) });
  else Object.assign(v, { '체험학습 시작일': r.date, '체험학습 종료일': r.endDate || r.date, '담임 이름': p.name || undefined });
  const json = JSON.stringify(v);
  const b64 = btoa(String.fromCharCode(...new TextEncoder().encode(json))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `#forms?t=${tpl}&pf=${b64}`;
}
// 받아야 할 서류 (지난 45일)
export const isTrip = r => r.reason === '출석인정' && /체험/.test(r.reasonText || '');
export function docsPending(t = today()) {
  const out = [];
  state.attendance.forEach(r => {
    if (isTrip(r)) {
      const end = r.endDate || r.date;
      if (!r.applyDone && r.date <= addDays(t, 30) && end >= addDays(t, -60)) out.push({ ...r, label: '체험학습 신청서' });
      else if (r.applyDone && !r.reportDone && end <= t && end >= addDays(t, -60)) out.push({ ...r, label: '체험학습 결과보고서' });
      return;
    }
    if (r.docNeeded && !r.docDone && r.date >= addDays(t, -45) && r.date <= t) out.push({ ...r, label: docFor(r)?.name || '증빙' });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
// 학년도(3월~다음 해 2월) 동안 번호별 교외체험학습 수업일수
export function tripDaysByNo(year) {
  const from = `${year}-03-01`, to = `${year + 1}-02-29`;
  const out = {};
  state.attendance.filter(isTrip).forEach(r => {
    for (let d = r.date; d <= (r.endDate || r.date); d = addDays(d, 1)) if (d >= from && d <= to && recOn(r, d)) out[r.no] = (out[r.no] || 0) + 1;
  });
  return out;
}
const yearOf = d => (+d.slice(5, 7) < 3 ? +d.slice(0, 4) - 1 : +d.slice(0, 4));

/* ---------- 화면 ---------- */
export function render(root) {
  const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  if (q.get('d')) ui.sel = q.get('d');
  if (!ui.sel) ui.sel = today();
  const s = parseISO(ui.sel); if (!ui.ym || q.get('d')) ui.ym = [s.getFullYear(), s.getMonth()];
  const draw = () => {
    const a = document.activeElement;
    if (a && root.contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox') return;
    root.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:10px">
        <div class="row"><h1 class="h" style="font-size:28px">학급일지</h1><span class="pill t-event">🔒 번호·사유만 저장</span></div>
        <label class="row note" style="font-weight:700">우리 반 학생 수 <input id="jN" type="number" min="1" max="40" value="${esc(nStudents())}" style="width:64px;min-height:36px;border:2px solid var(--ink);border-radius:8px;padding:0 6px"></label>
      </div>
      <div class="dash">
        <div class="col-l" id="jL" style="max-width:340px;flex-basis:300px"></div>
        <section class="col-c card" id="jC" aria-label="출결 달력"></section>
        <div class="col-r" id="jR"></div>
      </div>
      <section class="card" id="jS" style="margin-top:18px"></section>`;
    $('#jN').onchange = e => { const n = +e.target.value; if (n > 0 && n <= 40) saveProfile({ students: n }); };
    drawForm(); drawCal(); drawDay(); drawSummary();
  };
  draw();
  return subscribe(draw);
}
const nStudents = () => Number(state.profile?.students) || 25;

function drawForm() {
  const el = $('#jL'); if (!el) return;
  const N = nStudents();
  el.innerHTML = `<div class="card pop">
    <h2>출결 적기</h2>
    <div class="row"><label class="field" style="flex:1">날짜<input id="aDate" type="date" value="${esc(ui.sel)}"></label>
      <label class="field" style="flex:1">끝나는 날<input id="aEnd" type="date"><span class="hint">여러 날일 때</span></label></div>
    <div class="field"><span>번호 <span class="hint">여러 명 고를 수 있어요</span></span>
      <div class="nos">${Array.from({ length: N }, (_, i) => `<button type="button" data-no="${i + 1}" aria-pressed="${ui.nos.has(i + 1)}">${i + 1}</button>`).join('')}</div></div>
    <div class="field"><span>종류</span><div class="seg">${KINDS.map(k => `<button type="button" data-kind="${k}" aria-pressed="${ui.kind === k}">${k}</button>`).join('')}</div></div>
    <div class="field"><span>사유 구분</span><div class="seg" style="flex-wrap:wrap">${REASONS.map(k => `<button type="button" data-reason="${k}" aria-pressed="${ui.reason === k}" title="${REASON_HINT[k]}">${k}</button>`).join('')}</div></div>
    <label class="field">사유<input id="aText" type="text" autocomplete="off" placeholder="예: 감기, 병원 진료, 교외체험학습"></label>
    <div class="row" id="aQuick">${(QUICK[ui.reason] || []).map(x => `<button type="button" class="pill" data-qt="${esc(x)}" style="border:1px solid var(--line);cursor:pointer;background:#fff">${esc(x)}</button>`).join('')}</div>
    <label class="row"><input type="checkbox" id="aDoc" ${ui.kind === '결석' ? 'checked' : ''} style="width:20px;height:20px;accent-color:#6d28d9"> 서류 받아야 해요</label>
    <button type="button" class="btn main" id="aSave">저장</button>
    <p class="note" style="margin:0">학생 이름은 적지 마세요. 서류를 출력할 때만 서류출력실에서 적고, 저장되지 않아요.</p>
  </div>`;
  $$('[data-no]', el).forEach(b => b.onclick = () => { const n = +b.dataset.no; ui.nos.has(n) ? ui.nos.delete(n) : ui.nos.add(n); b.setAttribute('aria-pressed', ui.nos.has(n)); });
  $$('[data-kind]', el).forEach(b => b.onclick = () => { ui.kind = b.dataset.kind; $$('[data-kind]', el).forEach(x => x.setAttribute('aria-pressed', x === b)); $('#aDoc', el).checked = ui.kind === '결석'; });
  $$('[data-reason]', el).forEach(b => b.onclick = () => {
    ui.reason = b.dataset.reason; $$('[data-reason]', el).forEach(x => x.setAttribute('aria-pressed', x === b));
    $('#aQuick', el).innerHTML = (QUICK[ui.reason] || []).map(x => `<button type="button" class="pill" data-qt="${esc(x)}" style="border:1px solid var(--line);cursor:pointer;background:#fff">${esc(x)}</button>`).join('');
    bindQuick();
  });
  const bindQuick = () => $$('[data-qt]', el).forEach(b => b.onclick = () => { $('#aText', el).value = b.dataset.qt; if (/체험/.test(b.dataset.qt)) $('#aDoc', el).checked = true; });
  bindQuick();
  $('#aSave', el).onclick = async () => {
    const date = $('#aDate', el).value, end = $('#aEnd', el).value;
    if (!date) { toast('날짜를 골라 주세요'); return; }
    if (!ui.nos.size) { toast('번호를 골라 주세요'); return; }
    const reasonText = $('#aText', el).value.trim();
    if (/[가-힣]{2,4}\s*(학생|이가|이는|군|양)(?=\s|$|[,.])/.test(reasonText)) { if (!confirm('사유에 학생 이름이 들어간 것 같아요. 그대로 저장할까요?')) return; }
    const trip = ui.reason === '출석인정' && /체험/.test(reasonText);
    const limit = Number(state.profile?.tripLimit) || 0;
    if (trip && limit) {
      const used = tripDaysByNo(yearOf(date)), add = schoolDays(date, end && end > date ? end : date);
      const over = [...ui.nos].filter(n => (used[n] || 0) + add > limit);
      if (over.length && !confirm(`${over.map(n => `${n}번(${(used[n] || 0) + add}일)`).join(', ')}은 연간 허용 ${limit}일을 넘어요. 그래도 저장할까요?`)) return;
    }
    const recs = [];
    for (const no of [...ui.nos].sort((a, b) => a - b)) {
      recs.push(await saveRecord('attendance', { date, endDate: end && end > date ? end : null, no, kind: ui.kind, reason: ui.reason, reasonText: reasonText || null, docNeeded: $('#aDoc', el).checked, docDone: false }));
    }
    ui.nos.clear(); ui.sel = date; ui.kind = '결석'; ui.reason = '질병';
    if (document.activeElement) document.activeElement.blur();
    drawForm(); drawCal(); drawDay(); drawSummary();
    toast(`${recs.map(r => r.no).join(', ')}번 ${label(recs[0])} 저장했어요`, { label: '되돌리기', run: () => recs.forEach(r => deleteRecord('attendance', r.id)) });
  };
}

function drawCal() {
  const el = $('#jC'); if (!el) return;
  const [y, m] = ui.ym, t = today();
  el.innerHTML = `<div class="cal">
    <div class="cal-head">
      <button type="button" class="sq" data-mv="-1" aria-label="이전 달">‹</button><h2 class="h">${y}년 ${m + 1}월 출결</h2>
      <button type="button" class="sq" data-mv="1" aria-label="다음 달">›</button><button type="button" class="btn sm" data-mv="0">오늘</button>
    </div>
    <div class="grid7">${DOW.map((n, i) => `<div class="wd ${i === 0 ? 'sun' : i === 6 ? 'sat' : ''}">${n}</div>`).join('')}
    ${monthGrid(y, m).map(c => {
      const rs = attendanceOn(c.date), w = dow(c.date), tt = baseTT(c.date);
      const cls = ['day', !c.inMonth && 'out', (w === 0 || w === 6) && c.inMonth && 'weekend', c.date === t && 'today', c.date === ui.sel && 'sel'].filter(Boolean).join(' ');
      return `<button type="button" class="${cls}" data-date="${c.date}" aria-label="${esc(fmtKo(c.date))} 출결 ${rs.length}건">
        <span class="dn" style="${w === 0 ? 'color:#b91c1c' : w === 6 ? 'color:#1d4ed8' : ''}">${Number(c.date.slice(8))}</span>
        ${tt?.holiday ? `<span class="hol">${esc(tt.holiday)}</span>` : ''}
        ${rs.slice(0, 3).map(r => `<span class="chip a-${r.reason}">${r.no}번 ${esc(label(r))}</span>`).join('')}
        ${rs.length > 3 ? `<span class="more">+${rs.length - 3}명</span>` : ''}
      </button>`;
    }).join('')}</div></div>`;
  $$('[data-mv]', el).forEach(b => b.onclick = () => {
    const v = +b.dataset.mv;
    if (v === 0) { ui.sel = today(); const d = parseISO(ui.sel); ui.ym = [d.getFullYear(), d.getMonth()]; }
    else { const d = new Date(ui.ym[0], ui.ym[1] + v, 1); ui.ym = [d.getFullYear(), d.getMonth()]; }
    drawCal(); drawDay(); drawSummary();
  });
  $$('.day', el).forEach(b => b.onclick = () => { ui.sel = b.dataset.date; const i = $('#aDate'); if (i) i.value = ui.sel; drawCal(); drawDay(); });
}

function drawDay() {
  const el = $('#jR'); if (!el) return;
  const date = ui.sel, rs = attendanceOn(date);
  const note = state.journal.find(j => j.date === date);
  el.innerHTML = `<div class="card pop">
    <h2 style="font-size:22px">${esc(fmtKo(date))}</h2>
    <div class="sel-list">${rs.map(r => {
      const d = docFor(r);
      const days = schoolDays(r.date, r.endDate);
      return `<div class="att">
        <div class="row" style="justify-content:space-between"><b style="font-size:16px">${r.no}번 <span class="chip a-${r.reason}" style="display:inline">${esc(label(r))}</span></b>
          <button type="button" class="btn sm warn" data-adel="${esc(r.id)}" aria-label="${r.no}번 기록 지우기">지우기</button></div>
        <div class="note">${esc(r.reasonText || '사유 없음')}${r.endDate ? ` · ${esc(fmtMD(r.date))}~${esc(fmtMD(r.endDate))} (${days}일)` : ''}</div>
        ${isTrip(r) ? `<div class="trip">
            <label class="row note" style="font-weight:700"><input type="checkbox" data-trip="applyDone" data-id="${esc(r.id)}" ${r.applyDone ? 'checked' : ''} style="width:18px;height:18px"> ① 신청서 받음</label>
            <label class="row note" style="font-weight:700"><input type="checkbox" data-trip="approved" data-id="${esc(r.id)}" ${r.approved ? 'checked' : ''} style="width:18px;height:18px"> ② 승인(결재) 끝</label>
            <label class="row note" style="font-weight:700"><input type="checkbox" data-trip="reportDone" data-id="${esc(r.id)}" ${r.reportDone ? 'checked' : ''} style="width:18px;height:18px"> ③ 결과보고서 받음</label>
          </div>` : r.docNeeded ? `<label class="row note" style="font-weight:700"><input type="checkbox" data-adoc="${esc(r.id)}" ${r.docDone ? 'checked' : ''} style="width:18px;height:18px"> ${esc(d?.name || '증빙')} 받음</label>` : ''}
        ${d ? `<div class="row"><a class="btn sm main" href="${esc(formsUrl(r))}">${esc(d.name)} 출력</a>${d.report ? `<a class="btn sm" href="${esc(formsUrl(r, 'report'))}">결과보고서</a>` : ''}</div>` : ''}
      </div>`;
    }).join('') || '<div class="empty">출결 기록이 없어요</div>'}</div>
    <p class="note" style="margin:0">출력 버튼을 누르면 서류출력실이 열리고 학년·반·번호·날짜·사유가 채워져요. <b>학생 이름과 보호자 이름만</b> 적어서 출력하세요.</p>
  </div>
  <div class="card"><h2 style="font-size:18px">그날 메모</h2>
    <textarea id="jNote" rows="5" placeholder="수업·생활 기록 등 (학생은 번호로 적어 주세요)" style="border:2px solid var(--line);border-radius:10px;padding:8px">${esc(note?.note || '')}</textarea>
    <span class="note" id="jNoteMsg">칸 밖을 누르면 저장돼요</span></div>`;
  $$('[data-adel]', el).forEach(b => b.onclick = async () => {
    const r = state.attendance.find(x => x.id === b.dataset.adel);
    await deleteRecord('attendance', r.id); toast(`${r.no}번 기록을 지웠어요`, { label: '되돌리기', run: () => saveRecord('attendance', r) });
  });
  $$('[data-trip]', el).forEach(c => c.onchange = () => { const r = state.attendance.find(x => x.id === c.dataset.id); saveRecord('attendance', { ...r, [c.dataset.trip]: c.checked }); });
  $$('[data-adoc]', el).forEach(c => c.onchange = () => { const r = state.attendance.find(x => x.id === c.dataset.adoc); saveRecord('attendance', { ...r, docDone: c.checked }); });
  $('#jNote', el).onblur = async e => {
    const v = e.target.value.trim();
    if ((note?.note || '') === v) return;
    if (!v && note) await deleteRecord('journal', note.id);
    else if (v) await saveRecord('journal', { ...(note || {}), id: 'n' + date, date, note: v });
    toast('메모를 저장했어요');
  };
}

function drawSummary() {
  const el = $('#jS'); if (!el) return;
  const [y, m] = ui.ym;
  const from = `${y}-${String(m + 1).padStart(2, '0')}-01`, to = addDays(isoOf(new Date(y, m + 1, 1)), -1);
  const byNo = {};
  state.attendance.forEach(r => {
    for (let d = r.date; d <= (r.endDate || r.date); d = addDays(d, 1)) {
      if (d < from || d > to || !recOn(r, d)) continue;
      const o = byNo[r.no] = byNo[r.no] || {};
      const k = r.kind + '|' + r.reason; o[k] = (o[k] || 0) + 1;
    }
  });
  const nos = Object.keys(byNo).map(Number).sort((a, b) => a - b);
  const cols = KINDS.flatMap(k => REASONS.map(r => [k, r])).filter(([k, r]) => nos.some(n => byNo[n][k + '|' + r]));
  el.innerHTML = `<h2>${m + 1}월 출결 요약 <span class="note">· 날짜 수 기준(여러 날 기록은 수업일만 세요)</span></h2>
    ${nos.length ? `<div class="tbl-wrap" style="border-width:2px"><table class="week" style="font-size:14px"><thead><tr><th style="width:70px">번호</th>${cols.map(([k, r]) => `<th>${r}${k}</th>`).join('')}</tr></thead>
      <tbody>${nos.map(n => `<tr><th>${n}번</th>${cols.map(([k, r]) => `<td style="height:auto">${byNo[n][k + '|' + r] || ''}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`
      : '<div class="empty">이번 달 출결 기록이 없어요</div>'}
    ${tripHTML()}`;
  const lim = $('#tripLim', el);
  if (lim) lim.onchange = () => saveProfile({ tripLimit: Math.max(0, +lim.value || 0) || null });
}
function tripHTML() {
  const yr = yearOf(isoOf(new Date(ui.ym[0], ui.ym[1], 1)));
  const used = tripDaysByNo(yr), limit = Number(state.profile?.tripLimit) || 0;
  const nos = Object.keys(used).map(Number).sort((a, b) => a - b);
  return `<h2 style="margin-top:16px">${yr}학년도 교외체험학습 사용 일수</h2>
    <label class="row note" style="font-weight:700">연간 허용 일수 <input id="tripLim" type="number" min="0" max="60" value="${limit || ''}" placeholder="예: 20" style="width:70px;min-height:34px;border:2px solid var(--ink);border-radius:8px;padding:0 6px"> 일 <span>(학교 학업성적관리규정을 확인해 주세요)</span></label>
    ${nos.length ? `<div class="row" style="margin-top:8px">${nos.map(n => `<span class="ck ${limit && used[n] > limit ? 'over' : limit && used[n] >= limit - 2 ? 'warn' : ''}">${n}번 ${used[n]}${limit ? '/' + limit : ''}일</span>`).join('')}</div>` : '<div class="empty">올해 교외체험학습 기록이 없어요</div>'}`;
}
function isoOf(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
