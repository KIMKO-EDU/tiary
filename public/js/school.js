// 시간표·할 일 계산 도우미 (화면과 저장소 사이)
import { state, DEFAULT_PERIODS } from './store.js';
import { DEFAULT_SUBJECTS } from './ttparse.js';
import { dow, toMin, fromMin, iso } from './dates.js';
import { myChangesOn } from './room.js';

export function periods() { return (state.profile && state.profile.periods && state.profile.periods.length) ? state.profile.periods : DEFAULT_PERIODS; }
export function subjectName(code) {
  if (!code) return '';
  return (state.profile?.subjects || {})[code] || DEFAULT_SUBJECTS[code] || code;
}
export function isJeondam(code) { return (state.profile?.jeondam || []).includes(code); }

// 연간시간표 원본: { periods:[code], holiday } | null
export function baseTT(date) { return state.timetable?.days?.[date] || null; }

// 그날 시간표 = 원본 + 학년 방의 시간표 변경(내 반 것)
// { periods, holiday, changed:[바뀐 교시 index], was:{index: 원래 과목}, changes:[변경] }
export function dayTT(date) {
  const d = baseTT(date);
  const chs = myChangesOn(date);
  if (!chs.length) return d;
  const out = { ...(d || {}), periods: [...(d?.periods || [])], holiday: d?.holiday || null, changed: [], was: {}, changes: chs };
  chs.forEach(c => (c.slots || []).forEach(sl => {
    const i = Number(sl.p) - 1; if (!(i >= 0 && i < 12)) return;
    if (!(i in out.was)) out.was[i] = out.periods[i] || '';
    while (out.periods.length <= i) out.periods.push('');
    out.periods[i] = sl.to || '';
    if (!out.changed.includes(i)) out.changed.push(i);
  }));
  while (out.periods.length && !out.periods[out.periods.length - 1]) out.periods.pop();
  if (out.periods.length && out.holiday && chs.some(c => c.slots?.length)) out.holiday = null;
  return out;
}

// 지금 상태 계산
export function nowStatus(now = new Date()) {
  const date = iso(now);
  const d = dayTT(date);
  const w = dow(date);
  if (d?.holiday) return { kind: 'off', title: d.holiday, sub: '오늘은 휴업일이에요' };
  if (!d || !d.periods.length) {
    if (w === 0 || w === 6) return { kind: 'off', title: '주말', sub: '푹 쉬세요' };
    if (!state.timetable) return { kind: 'none', title: '시간표 없음', sub: '시간표 탭에서 연간시간표 PDF를 올려 주세요' };
    return { kind: 'off', title: '수업 없는 날', sub: '연간시간표에 이 날 수업이 없어요' };
  }
  const P = periods();
  const m = now.getHours() * 60 + now.getMinutes();
  const n = d.periods.length;
  for (let i = 0; i < n; i++) {
    const p = P[i]; if (!p) break;
    const s = toMin(p.start), e = toMin(p.end);
    if (m < s) {
      const prevEnd = i ? toMin(P[i - 1].end) : null;
      const label = i === 0 ? '수업 전' : (s - prevEnd >= 30 ? '점심시간' : '쉬는 시간');
      return { kind: 'break', title: label, sub: `다음: ${i + 1}교시 ${subjectName(d.periods[i])} · ${p.start}`, left: s - m, period: i, next: i };
    }
    if (m < e) {
      return { kind: 'class', title: `${i + 1}교시 ${subjectName(d.periods[i])}`, sub: `${p.start} – ${p.end}`, left: e - m, progress: (m - s) / (e - s), period: i, code: d.periods[i] };
    }
  }
  const last = P[Math.min(n, P.length) - 1];
  return { kind: 'after', title: '오늘 수업 끝', sub: `${n}교시까지 · ${last ? last.end : ''} 종료 · 수고하셨어요` };
}

/* ---------- 할 일·일정 ---------- */
export function occursOn(it, date) {
  if (!it.date) return false;
  if (date < it.date) return false;
  if (it.until && date > it.until) return false;
  if (it.endDate) return date <= it.endDate;
  switch (it.repeat) {
    case 'daily': return true;
    case 'weekdays': { const w = dow(date); return w > 0 && w < 6; }
    case 'weekly': return dow(date) === dow(it.date);
    case 'monthly': return Number(date.slice(8)) === Number(it.date.slice(8));
    default: return date === it.date;
  }
}
export function isDone(it, date) { return it.repeat ? !!(it.doneDates || {})[date] : !!it.done; }

// 학년 방 일정을 내 달력에 함께 보여 줘요 (읽기 전용, room:true)
export function roomItems() {
  const evs = state.room?.info ? state.room.events : [];
  return evs.map(e => ({ ...e, id: 'room:' + e.id, roomId: e.id, room: true }));
}
export function itemsOn(date, { withRoom = true } = {}) {
  const all = withRoom ? state.items.concat(roomItems()) : state.items;
  return all.filter(it => occursOn(it, date)).sort((a, b) => {
    const ta = a.time || (a.type === 'todo' ? '99' : '00'), tb = b.time || (b.type === 'todo' ? '99' : '00');
    return ta.localeCompare(tb) || (b.important ? 1 : 0) - (a.important ? 1 : 0);
  });
}
export function somedayItems() { return state.items.filter(it => !it.date && it.type === 'todo'); }

export function overdue(today) {
  return state.items.filter(it => it.type === 'todo' && it.date && !it.repeat && !it.done && (it.endDate || it.date) < today)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function periodLabel(it) {
  if (it.period) return it.period[0] === it.period[1] ? `${it.period[0]}교시` : `${it.period[0]}~${it.period[1]}교시`;
  if (it.time) return it.time.replace(/^0/, '');
  return '';
}

export { fromMin };
