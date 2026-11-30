// 설정: 내 정보 · 교시 시간 · 과목 · 백업
import { $, $$, esc, toast, download } from '../ui.js';
import { state, subscribe, saveProfile, exportAll, importAll, signOutNow, DEFAULT_PERIODS } from '../store.js';
import { DEFAULT_SUBJECTS } from '../ttparse.js';
import { today } from '../dates.js';
import { inRoom, updateMyMember } from '../room.js';

export function render(root) {
  const draw = () => {
    const p = state.profile || {};
    const P = (p.periods && p.periods.length ? p.periods : DEFAULT_PERIODS);
    const codes = new Set(Object.keys(p.subjects || {}));
    Object.values(state.timetable?.days || {}).forEach(d => (d.periods || []).forEach(c => c && codes.add(c)));
    const jd = new Set(p.jeondam || []);
    root.innerHTML = `
      <h1 class="h" style="font-size:28px;margin-bottom:14px">설정</h1>
      <div class="row" style="align-items:flex-start;gap:18px">
        <section class="card" style="flex:1 1 320px">
          <h2>내 정보</h2>
          <label class="field">이름<input id="sName" type="text" value="${esc(p.name || state.user?.name || '')}"></label>
          <label class="field">학교<input id="sSchool" type="text" value="${esc(p.school || '')}"></label>
          <div class="row">
            <label class="field" style="flex:1">학년<input id="sGrade" type="number" min="1" max="6" value="${esc(p.grade || '')}"></label>
            <label class="field" style="flex:1">반<input id="sClass" type="number" min="1" max="20" value="${esc(p.classNo || '')}"></label>
          </div>
          <button type="button" class="btn main" id="sSave">저장</button>
          <p class="note" style="margin:0">${state.mode === 'local'
            ? '지금은 <b>체험 모드</b>예요. 모든 내용이 이 브라우저에만 저장돼요. Firebase를 연결하면 구글 로그인으로 어느 기기에서나 쓸 수 있어요.'
            : `구글 계정 <b>${esc(state.user?.email || '')}</b>으로 로그인했어요. 내용은 내 계정에만 저장돼요.`}</p>
        </section>

        <section class="card" style="flex:1 1 320px">
          <h2>교시 시간</h2>
          <p class="note" style="margin:0">"지금 몇 교시"와 "3교시" 입력에 쓰여요.</p>
          <div id="perList" style="display:flex;flex-direction:column;gap:6px">
            ${P.map((x, i) => `<div class="row" style="flex-wrap:nowrap"><b style="width:52px">${i + 1}교시</b>
              <input type="time" data-ps="${i}" value="${esc(x.start)}" aria-label="${i + 1}교시 시작" style="min-height:40px;border:2px solid var(--ink);border-radius:8px;padding:0 6px">
              <span>~</span>
              <input type="time" data-pe="${i}" value="${esc(x.end)}" aria-label="${i + 1}교시 끝" style="min-height:40px;border:2px solid var(--ink);border-radius:8px;padding:0 6px"></div>`).join('')}
          </div>
          <div class="row">
            <button type="button" class="btn sm" id="pAdd">＋ 교시 추가</button>
            <button type="button" class="btn sm" id="pDel" ${P.length <= 1 ? 'disabled' : ''}>마지막 교시 빼기</button>
            <button type="button" class="btn sm main" id="pSave">교시 시간 저장</button>
          </div>
        </section>

        <section class="card" style="flex:1 1 320px">
          <h2>과목 이름 · 전담</h2>
          ${codes.size ? `<div style="display:grid;grid-template-columns:36px 1fr auto;gap:6px;align-items:center">
            ${[...codes].sort().map(c => `<b style="font-size:18px;text-align:center">${esc(c)}</b>
              <input type="text" data-sub="${esc(c)}" value="${esc((p.subjects || {})[c] || DEFAULT_SUBJECTS[c] || c)}" aria-label="${esc(c)} 과목 이름" style="min-height:38px;border:2px solid var(--ink);border-radius:8px;padding:0 8px">
              <label class="row" style="font-size:13px"><input type="checkbox" data-jd="${esc(c)}" ${jd.has(c) ? 'checked' : ''} style="width:18px;height:18px;accent-color:#6d28d9">전담</label>`).join('')}
          </div>
          <button type="button" class="btn main" id="subSave">과목 저장</button>` : '<p class="note">시간표를 올리면 과목 목록이 생겨요.</p>'}
        </section>

        <section class="card" style="flex:1 1 320px">
          <h2>백업</h2>
          <p class="note" style="margin:0">내 할 일·일정·시간표를 파일로 내려받거나, 받은 파일로 되살려요. 체험 모드에서 쓰던 내용을 로그인 뒤로 옮길 때도 써요.</p>
          <div class="row">
            <button type="button" class="btn" id="bExp">백업 파일 받기</button>
            <button type="button" class="btn" id="bImp">백업 파일 불러오기</button>
            <input type="file" id="bFile" accept="application/json,.json" hidden>
          </div>
          ${state.mode === 'firebase' ? '<button type="button" class="btn warn" id="out">로그아웃</button>' : ''}
        </section>
      </div>`;

    $('#sSave').onclick = async () => {
      await saveProfile({ name: $('#sName').value.trim(), school: $('#sSchool').value.trim(), grade: +$('#sGrade').value || null, classNo: +$('#sClass').value || null });
      if (inRoom()) { try { await updateMyMember({ classNo: +$('#sClass').value || null, name: $('#sName').value.trim() }); } catch (e) { console.error(e); } }
      toast('저장했어요');
    };
    const readP = () => $$('[data-ps]').map((el, i) => ({ start: el.value, end: $(`[data-pe="${i}"]`).value }));
    $('#pAdd').onclick = () => {
      const cur = readP(), last = cur[cur.length - 1];
      const [h, mi] = (last?.end || '14:30').split(':').map(Number), s = h * 60 + mi + 10;
      const f = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
      saveProfile({ periods: [...cur, { start: f(s), end: f(s + 40) }] });
    };
    $('#pDel').onclick = () => saveProfile({ periods: readP().slice(0, -1) });
    $('#pSave').onclick = async () => {
      const ps = readP();
      if (ps.some(x => !x.start || !x.end || x.end <= x.start)) { toast('시작보다 끝이 늦어야 해요'); return; }
      await saveProfile({ periods: ps }); toast('교시 시간을 저장했어요');
    };
    if ($('#subSave')) $('#subSave').onclick = async () => {
      const subjects = {}, jeondam = [];
      $$('[data-sub]').forEach(i => { const c = i.dataset.sub, v = i.value.trim(); if (v && v !== (DEFAULT_SUBJECTS[c] || c)) subjects[c] = v; });
      $$('[data-jd]').forEach(i => { if (i.checked) jeondam.push(i.dataset.jd); });
      await saveProfile({ subjects, jeondam }); toast('과목을 저장했어요');
    };
    $('#bExp').onclick = () => download(`다이어리-백업-${today()}.json`, JSON.stringify(exportAll(), null, 1));
    $('#bImp').onclick = () => $('#bFile').click();
    $('#bFile').onchange = async e => {
      const f = e.target.files[0]; e.target.value = ''; if (!f) return;
      try { await importAll(JSON.parse(await f.text())); toast('백업을 불러왔어요'); }
      catch (err) { toast('백업 파일이 아니거나 손상됐어요'); }
    };
    if ($('#out')) $('#out').onclick = () => signOutNow();
  };
  draw();
  return subscribe(() => {
    const a = document.activeElement;   // 입력 중인 칸이 있으면 다시 그리지 않음
    if (!a || !root.contains(a) || !/^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName)) draw();
  });
}
