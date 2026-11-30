// 시간표: 주간 보기 + 연간시간표 PDF 올리기
import { $, $$, esc, toast, modal } from '../ui.js';
import { state, subscribe, saveTimetable, saveProfile, saveItems } from '../store.js';
import { parseTimetable, extractPages, DEFAULT_SUBJECTS } from '../ttparse.js';
import { today, mondayOf, addDays, fmtKo, fmtMD, DOW, dow, parse as parseISO } from '../dates.js';
import { dayTT, periods, subjectName, isJeondam } from '../school.js';

let week = null;

export function render(root) {
  if (!week) week = mondayOf(today());
  const draw = () => {
    const P = periods(), t = today();
    const dates = [0, 1, 2, 3, 4].map(i => addDays(week, i));
    const days = dates.map(dayTT);
    const maxP = Math.max(P.length, ...days.map(d => d?.periods?.length || 0));
    const imp = state.timetable?.imports || [];
    root.innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:14px">
        <div class="row">
          <h1 class="h" style="font-size:28px">시간표</h1>
          <button type="button" class="sq" id="wPrev" aria-label="이전 주">‹</button>
          <strong style="font-size:17px">${esc(fmtMD(dates[0]))} – ${esc(fmtMD(dates[4]))}</strong>
          <button type="button" class="sq" id="wNext" aria-label="다음 주">›</button>
          <button type="button" class="btn sm" id="wNow">이번 주</button>
        </div>
        <div class="row">
          <button type="button" class="btn main" id="upBtn">연간시간표 PDF 올리기</button>
          <a class="btn" href="#settings">교시 시간 · 과목 설정</a>
        </div>
      </div>
      ${state.timetable ? '' : `<div class="card pop" style="margin-bottom:14px"><h2>연간시간표를 올려 주세요</h2>
        <p class="note" style="margin:0">이지에듀에서 만든 "교육과정 연간시간운영계획(시간표)"를 <b>PDF로 저장</b>해서 올리면, 날짜마다 시간표와 비고의 학교 행사가 자동으로 들어가요. 올리기 전에 읽은 결과를 먼저 보여 드려요.</p></div>`}
      <div class="tbl-wrap"><table class="week">
        <thead><tr><th style="width:84px">교시</th>${dates.map(d => `<th class="${d === t ? 'today' : ''}">${DOW[dow(d)]}<br><span style="font-weight:400;font-size:12px">${esc(fmtMD(d))}</span></th>`).join('')}</tr></thead>
        <tbody>
        ${Array.from({ length: maxP }, (_, i) => `<tr><th>${i + 1}<span style="display:block;font-weight:400;font-size:11px">${esc(P[i]?.start || '')}</span></th>
          ${days.map((d, j) => {
            if (d?.holiday) return i === 0 ? `<td class="hol" rowspan="${maxP}">${esc(d.holiday)}</td>` : '';
            const c = d?.periods?.[i], ch = d?.changed?.includes(i);
            return `<td class="${c && isJeondam(c) ? 'jd' : ''} ${ch ? 'chg' : ''}" ${ch ? `title="원래 ${esc(subjectName(d.was[i]) || '없음')} → 학년 방 시간표 변경"` : ''}>${c ? esc(subjectName(c)) : ''}${ch ? `<span class="tm"><s>${esc(subjectName(d.was[i]) || '없음')}</s> 변경</span>` : ''}</td>`;
          }).join('')}</tr>`).join('')}
        </tbody></table></div>
      <p class="note">${imp.length ? `올린 시간표: ${imp.map(x => `${esc(x.school || '')} ${x.grade || ''}학년 ${x.classNo || ''}반 (${esc(x.from)} ~ ${esc(x.to)})`).join(', ')}` : ''}
        보라색 칸은 전담 과목, 주황색 칸은 학년 방에서 학년부장이 올린 시간표 변경이에요. <a href="#room">학년 방</a>에서 NEIS 반영을 체크해 주세요.</p>
      <input type="file" id="ttFile" accept="application/pdf,.pdf" hidden>`;
    $('#wPrev').onclick = () => { week = addDays(week, -7); draw(); };
    $('#wNext').onclick = () => { week = addDays(week, 7); draw(); };
    $('#wNow').onclick = () => { week = mondayOf(today()); draw(); };
    $('#upBtn').onclick = () => $('#ttFile').click();
    $('#ttFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) importPdf(f); };
  };
  draw();
  return subscribe(draw);
}

/* ---------------- PDF 올리기 ---------------- */
let pdfLib = null;
async function loadPdfJs() {
  if (pdfLib) return pdfLib;
  pdfLib = await import('../../vendor/pdf.min.mjs');
  pdfLib.GlobalWorkerOptions.workerSrc = new URL('../../vendor/pdf.worker.min.mjs', import.meta.url).href;
  return pdfLib;
}

export async function importPdf(file) {
  toast('시간표를 읽는 중이에요…');
  let r;
  try {
    const lib = await loadPdfJs();
    const pages = await extractPages(lib, new Uint8Array(await file.arrayBuffer()));
    r = parseTimetable(pages);
  } catch (e) {
    console.error(e);
    toast('PDF를 읽지 못했어요. 이지에듀에서 PDF로 저장한 파일인지 확인해 주세요.');
    return;
  }
  if (!Object.keys(r.days).length) { toast(r.warnings[0] || '시간표 표를 찾지 못했어요.'); return; }
  confirmImport(r);
}

function confirmImport(r) {
  const subj = { ...(state.profile?.subjects || {}) };
  const jd = new Set(state.profile?.jeondam || []);
  const days = JSON.parse(JSON.stringify(r.days));
  const keys = Object.keys(days).sort();
  const school = keys.filter(k => !days[k].holiday), hol = keys.filter(k => days[k].holiday);
  const isHolEvent = e => /휴|절|날$|방학|연휴|추석|성탄/.test(e.title);
  const existing = new Set(state.items.map(i => i.date + '|' + i.title));
  const evs = r.events.map(e => ({ ...e, on: !isHolEvent(e) && !existing.has(e.date + '|' + e.title), dup: existing.has(e.date + '|' + e.title) }));
  const weeks = {};
  keys.forEach(k => { (weeks[days[k].week] = weeks[days[k].week] || []).push(k); });

  const m = modal(`
    <div class="row" style="justify-content:space-between">
      <div><h2 class="h" style="font-size:24px">이렇게 읽었어요</h2>
        <div class="note">${esc(r.meta.school)} ${r.meta.grade || '?'}학년 ${r.meta.classNo || '?'}반 · ${esc(fmtKo(r.meta.from))} ~ ${esc(fmtKo(r.meta.to))} · 수업일 <b>${school.length}일</b> · 휴업일 ${hol.length}일 · 비고 행사 ${r.events.length}건</div></div>
      <button type="button" class="btn sm" data-x aria-label="닫기">닫기</button>
    </div>
    ${r.warnings.length ? `<div class="card" style="border-color:#d97706;background:#fffbeb;padding:10px">${r.warnings.map(w => `<div class="note">⚠ ${esc(w)}</div>`).join('')}</div>` : ''}
    <div class="row" style="align-items:flex-start;gap:18px">
      <section style="flex:1 1 300px;display:flex;flex-direction:column;gap:8px">
        <h3 style="margin:0;font-size:15px">과목 이름 · 전담 표시</h3>
        <p class="note" style="margin:0">PDF의 한 글자 약자를 어떤 과목으로 볼지 정해요. 전담에 체크하면 시간표에 보라색으로 표시돼요.</p>
        <div style="display:grid;grid-template-columns:36px 1fr auto;gap:6px;align-items:center">
          ${r.codes.map(c => `<b style="font-size:18px;text-align:center">${esc(c)}</b>
            <input type="text" data-sub="${esc(c)}" value="${esc(subj[c] || DEFAULT_SUBJECTS[c] || c)}" aria-label="${esc(c)} 과목 이름" style="min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 8px">
            <label class="row" style="font-size:13px"><input type="checkbox" data-jd="${esc(c)}" ${jd.has(c) ? 'checked' : ''} style="width:18px;height:18px;accent-color:#6d28d9">전담</label>`).join('')}
        </div>
        <h3 style="margin:10px 0 0;font-size:15px">비고의 학교 행사 → 달력에 넣기</h3>
        <div style="max-height:260px;overflow:auto;border:2px solid var(--line);border-radius:10px;padding:6px">
          ${evs.map((e, i) => `<label class="row" style="min-height:34px;font-size:14px;flex-wrap:nowrap"><input type="checkbox" data-ev="${i}" ${e.on ? 'checked' : ''} style="width:18px;height:18px;accent-color:#6d28d9">
            <span style="width:64px;flex:0 0 64px">${esc(fmtMD(e.date))}${e.endDate ? '~' + esc(fmtMD(e.endDate)) : ''}</span><span>${esc(e.title)}</span>
            ${e.dup ? '<span class="pill t-todo">이미 있음</span>' : isHolEvent(e) ? '<span class="pill t-holiday">휴일</span>' : ''}</label>`).join('') || '<div class="empty">비고에 행사가 없어요</div>'}
        </div>
      </section>
      <section style="flex:2 1 460px;min-width:0;display:flex;flex-direction:column;gap:8px">
        <h3 style="margin:0;font-size:15px">주별 시간표 미리보기 <span class="note">· 틀린 날은 눌러서 고쳐요</span></h3>
        <div style="max-height:540px;overflow:auto;border:2px solid var(--line);border-radius:10px">
          <table class="week" style="font-size:13px">
            <thead><tr><th style="width:44px">주</th>${['월', '화', '수', '목', '금'].map(d => `<th>${d}</th>`).join('')}</tr></thead>
            <tbody id="wkBody"></tbody>
          </table>
        </div>
      </section>
    </div>
    <div class="row" style="justify-content:flex-end;border-top:2px solid var(--line);padding-top:10px">
      <span class="note" style="flex:1">같은 날짜에 이미 시간표가 있으면 새로 올린 것으로 바뀌어요.</span>
      <button type="button" class="btn" data-x>취소</button>
      <button type="button" class="btn main" id="ttSave">이대로 저장</button>
    </div>`, { wide: true });

  const drawWeeks = () => {
    $('#wkBody', m).innerHTML = Object.entries(weeks).map(([w, ks]) => {
      const mon = mondayOf(ks[0]);
      return `<tr><th>${esc(w)}</th>${[0, 1, 2, 3, 4].map(i => {
        const k = addDays(mon, i), d = days[k];
        const label = !d ? '' : d.holiday ? `<span style="color:#b91c1c">${esc(d.holiday)}</span>` : esc(d.periods.join(''));
        return `<td style="height:auto;padding:6px 2px;cursor:${d ? 'pointer' : 'default'};font-weight:${d && !d.holiday ? 700 : 400}" ${d ? `data-day="${k}"` : ''}>
          <span class="tm">${esc(fmtMD(k))}</span>${label}</td>`;
      }).join('')}</tr>`;
    }).join('');
    $$('[data-day]', m).forEach(td => td.onclick = () => {
      const k = td.dataset.day, d = days[k];
      const v = prompt(`${fmtKo(k)} 시간표를 한 글자 약자로 적어 주세요.\n예: 국자미미음 · 휴업일이면 "휴:" 뒤에 이름 (예: 휴:재량휴업일)`, d.holiday ? '휴:' + d.holiday : d.periods.join(''));
      if (v == null) return;
      const s = v.trim();
      if (s.startsWith('휴:')) days[k] = { ...d, periods: [], holiday: s.slice(2).trim() || '휴업일' };
      else days[k] = { ...d, periods: [...s.replace(/\s/g, '')], holiday: null };
      drawWeeks();
    });
  };
  drawWeeks();
  $$('[data-x]', m).forEach(b => b.onclick = () => m.close());
  $('#ttSave', m).onclick = async () => {
    const subjects = { ...subj }, jeondam = [];
    $$('[data-sub]', m).forEach(i => { const c = i.dataset.sub, v = i.value.trim(); if (v && v !== (DEFAULT_SUBJECTS[c] || c)) subjects[c] = v; else delete subjects[c]; });
    $$('[data-jd]', m).forEach(i => { if (i.checked) jeondam.push(i.dataset.jd); });
    const prev = state.timetable || { days: {}, imports: [] };
    const tt = {
      days: { ...prev.days, ...days },
      plan: r.plan || prev.plan || null,
      imports: [...(prev.imports || []).filter(x => !(x.from === r.meta.from && x.to === r.meta.to)), { ...r.meta, file: 'pdf', at: Date.now() }],
    };
    const prof = { subjects, jeondam };
    const p = state.profile || {};
    if (!p.school && r.meta.school) prof.school = r.meta.school;
    if (!p.grade && r.meta.grade) prof.grade = r.meta.grade;
    if (!p.classNo && r.meta.classNo) prof.classNo = r.meta.classNo;
    const chosen = evs.filter((e, i) => $(`[data-ev="${i}"]`, m).checked);
    m.close();
    await saveProfile(prof);
    await saveTimetable(tt);
    if (chosen.length) await saveItems(chosen.map(e => ({ type: 'event', title: e.title, date: e.date, endDate: e.endDate, source: 'timetable' })));
    toast(`시간표 ${school.length}일과 행사 ${chosen.length}건을 저장했어요`);
  };
}
