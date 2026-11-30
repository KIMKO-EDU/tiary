// 학년 방 일정 한 건: 방장은 고치기, 구성원은 보기 + 내 달력에 복사
import { modal, esc, toast, $ } from '../ui.js';
import { saveItem } from '../store.js';
import { isOwner, saveRoomEvent, deleteRoomEvent } from '../room.js';
import { TYPE_LABEL } from '../quickparse.js';
import { fmtKo } from '../dates.js';
import { periodLabel } from '../school.js';

export function openRoomItem(ev) {
  if (!ev) return;
  if (isOwner()) return editRoomEvent(ev);
  const m = modal(`
    <div class="row"><span class="pill t-room">학년 방</span><span class="pill t-${esc(ev.type)}">${esc(TYPE_LABEL[ev.type] || '')}</span></div>
    <h2 class="h" style="font-size:22px">${ev.important ? '★ ' : ''}${esc(ev.title)}</h2>
    <div>${esc(ev.date ? fmtKo(ev.date) : '날짜 없음')}${ev.endDate ? ' ~ ' + esc(fmtKo(ev.endDate)) : ''} ${esc(periodLabel(ev))}</div>
    ${ev.memo ? `<p class="note" style="white-space:pre-wrap">${esc(ev.memo)}</p>` : ''}
    <p class="note">학년부장 선생님이 올린 일정이라 여기서는 고칠 수 없어요. 고칠 점은 학년 방의 "변경 요청"으로 알려 주세요.</p>
    <div class="row" style="justify-content:flex-end">
      <button type="button" class="btn" id="riCopy">내 달력에 할 일로 복사</button>
      <button type="button" class="btn main" id="riOk">닫기</button>
    </div>`);
  $('#riOk', m).onclick = () => m.close();
  $('#riCopy', m).onclick = async () => {
    const { id, roomId, room, createdBy, createdAt, updatedAt, ...rest } = ev;
    await saveItem({ ...rest, type: 'todo', source: 'room' });
    m.close(); toast('내 달력에 복사했어요');
  };
}

export function editRoomEvent(ev = {}) {
  const it = { type: 'event', title: '', date: null, ...ev };
  const m = modal(`
    <h2 class="h" style="font-size:22px">${it.id ? '학년 일정 고치기' : '학년 일정 올리기'}</h2>
    <p class="note" style="margin:0">학년 방의 모든 선생님 달력에 보여요.</p>
    <div class="seg" role="group" aria-label="종류">${Object.entries(TYPE_LABEL).map(([k, l]) => `<button type="button" data-type="${k}" aria-pressed="${it.type === k}">${l}</button>`).join('')}</div>
    <label class="field">제목<input id="rTitle" type="text" value="${esc(it.title)}" autocomplete="off"></label>
    <div class="row">
      <label class="field" style="flex:1">날짜<input id="rDate" type="date" value="${esc(it.date || '')}"></label>
      <label class="field" style="flex:1">끝나는 날<input id="rEnd" type="date" value="${esc(it.endDate || '')}"></label>
    </div>
    <div class="row">
      <label class="field" style="flex:1">시작 시각<input id="rTime" type="time" value="${esc(it.time || '')}"></label>
      <label class="field" style="flex:1">끝 시각<input id="rEndTime" type="time" value="${esc(it.endTime || '')}"></label>
    </div>
    <label class="field">메모<textarea id="rMemo" rows="3">${esc(it.memo || '')}</textarea></label>
    <label class="row" style="min-height:36px"><input id="rImp" type="checkbox" ${it.important ? 'checked' : ''} style="width:20px;height:20px;accent-color:#6d28d9"> 중요</label>
    <div class="row" style="justify-content:space-between">
      ${it.id ? '<button type="button" class="btn warn" id="rDel">지우기</button>' : '<span></span>'}
      <div class="row"><button type="button" class="btn" id="rCancel">취소</button><button type="button" class="btn main" id="rSave">올리기</button></div>
    </div>`);
  let type = it.type;
  m.querySelectorAll('[data-type]').forEach(b => b.onclick = () => { type = b.dataset.type; m.querySelectorAll('[data-type]').forEach(x => x.setAttribute('aria-pressed', x === b)); });
  $('#rCancel', m).onclick = () => m.close();
  if ($('#rDel', m)) $('#rDel', m).onclick = async () => {
    const backup = { ...it }; m.close();
    await deleteRoomEvent(it.id);
    toast('학년 일정을 지웠어요', { label: '되돌리기', run: () => saveRoomEvent(backup) });
  };
  $('#rSave', m).onclick = async () => {
    const title = $('#rTitle', m).value.trim(), date = $('#rDate', m).value || null, end = $('#rEnd', m).value || null;
    if (!title || !date) { toast('제목과 날짜를 적어 주세요'); return; }
    try {
      await saveRoomEvent({ ...it, type, title, date, endDate: end && end > date ? end : null,
        time: $('#rTime', m).value || null, endTime: $('#rEndTime', m).value || null,
        memo: $('#rMemo', m).value.trim() || null, important: $('#rImp', m).checked, period: it.period || null });
      m.close(); toast('학년 방에 올렸어요');
    } catch (e) { console.error(e); toast('올리지 못했어요: ' + (e.message || '')); }
  };
}
