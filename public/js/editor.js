// 할 일·일정·행사 고치기 창
import { modal, esc, toast, $ } from './ui.js';
import { saveItem, deleteItem } from './store.js';
import { TYPE_LABEL, REPEAT_LABEL } from './quickparse.js';
import { periods } from './school.js';

export function openEditor(item, { onSaved } = {}) {
  const it = { type: 'todo', title: '', date: null, ...item };
  const P = periods();
  const pOpts = ['<option value="">교시 안 씀</option>', ...P.map((p, i) => `<option value="${i + 1}" ${it.period && it.period[0] === i + 1 ? 'selected' : ''}>${i + 1}교시 (${p.start})</option>`)].join('');
  const pOpts2 = ['<option value="">한 교시만</option>', ...P.map((p, i) => `<option value="${i + 1}" ${it.period && it.period[1] === i + 1 && it.period[1] !== it.period[0] ? 'selected' : ''}>${i + 1}교시까지</option>`)].join('');
  const m = modal(`
    <h2 class="h" style="font-size:22px">${it.id ? '고치기' : '새로 적기'}</h2>
    <div class="seg" role="group" aria-label="종류">${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" data-type="${k}" aria-pressed="${it.type === k}">${l}</button>`).join('')}</div>
    <label class="field">제목<input id="eTitle" type="text" value="${esc(it.title)}" autocomplete="off"></label>
    <div class="row" style="align-items:flex-end">
      <label class="field" style="flex:1">날짜<input id="eDate" type="date" value="${esc(it.date || '')}"><span class="hint">비우면 "언젠가 할 일"</span></label>
      <label class="field" style="flex:1">끝나는 날<input id="eEnd" type="date" value="${esc(it.endDate || '')}"><span class="hint">여러 날일 때만</span></label>
    </div>
    <div class="row">
      <label class="field" style="flex:1">교시<select id="eP1">${pOpts}</select></label>
      <label class="field" style="flex:1">&nbsp;<select id="eP2">${pOpts2}</select></label>
    </div>
    <div class="row">
      <label class="field" style="flex:1">시작 시각<input id="eTime" type="time" value="${esc(it.time || '')}"></label>
      <label class="field" style="flex:1">끝 시각<input id="eEndTime" type="time" value="${esc(it.endTime || '')}"></label>
    </div>
    <div class="row">
      <label class="field" style="flex:1">반복<select id="eRepeat"><option value="">반복 안 함</option>${Object.entries(REPEAT_LABEL).map(([k, l]) => `<option value="${k}" ${it.repeat === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field" style="flex:1">반복 끝<input id="eUntil" type="date" value="${esc(it.until || '')}"></label>
    </div>
    <label class="field">메모<textarea id="eMemo" rows="2">${esc(it.memo || '')}</textarea></label>
    <label class="row" style="min-height:36px"><input id="eImp" type="checkbox" ${it.important ? 'checked' : ''} style="width:20px;height:20px;accent-color:#6d28d9"> 중요</label>
    <div class="row" style="justify-content:space-between">
      ${it.id ? '<button type="button" class="btn warn" id="eDel">지우기</button>' : '<span></span>'}
      <div class="row"><button type="button" class="btn" id="eCancel">취소</button><button type="button" class="btn main" id="eSave">저장</button></div>
    </div>`);
  let type = it.type;
  m.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { type = b.dataset.type; m.querySelectorAll('[data-type]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#eP1', m).onchange = e => { const p = P[+e.target.value - 1]; if (p) { $('#eTime', m).value = p.start; $('#eEndTime', m).value = p.end; } };
  $('#eP2', m).onchange = e => { const p = P[+e.target.value - 1]; if (p) $('#eEndTime', m).value = p.end; };
  $('#eCancel', m).onclick = () => m.close();
  if ($('#eDel', m)) $('#eDel', m).onclick = async () => {
    const backup = { ...it };
    await deleteItem(it.id); m.close();
    toast('지웠어요', { label: '되돌리기', run: () => saveItem(backup) });
  };
  $('#eSave', m).onclick = async () => {
    const title = $('#eTitle', m).value.trim();
    if (!title) { toast('제목을 적어 주세요'); return; }
    const p1 = +$('#eP1', m).value, p2 = +$('#eP2', m).value;
    const date = $('#eDate', m).value || null, end = $('#eEnd', m).value || null;
    const next = {
      ...it, type, title, date, endDate: date && end && end > date ? end : null,
      period: p1 ? [p1, p2 && p2 > p1 ? p2 : p1] : null,
      time: $('#eTime', m).value || null, endTime: $('#eEndTime', m).value || null,
      repeat: $('#eRepeat', m).value || null, until: $('#eUntil', m).value || null,
      memo: $('#eMemo', m).value.trim() || null, important: $('#eImp', m).checked,
    };
    const saved = await saveItem(next);
    m.close(); onSaved && onSaved(saved);
  };
}
