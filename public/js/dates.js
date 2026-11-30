// 날짜 도우미 (모두 현지 시간 기준, 'YYYY-MM-DD' 문자열 사용)
export const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const pad = n => String(n).padStart(2, '0');

export function iso(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parse(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(s, n) { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); }
export function today(now = new Date()) { return iso(now); }
export function dow(s) { return parse(s).getDay(); }
export function diffDays(a, b) { return Math.round((parse(b) - parse(a)) / 86400000); }
export function mondayOf(s) { const w = dow(s); return addDays(s, -((w + 6) % 7)); }

export function fmtMD(s) { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; }
export function fmtKo(s, withDow = true) {
  const d = parse(s);
  return `${d.getMonth() + 1}월 ${d.getDate()}일` + (withDow ? `(${DOW[d.getDay()]})` : '');
}
export function toMin(hm) { if (!hm) return null; const [h, m] = hm.split(':').map(Number); return h * 60 + m; }
export function fromMin(n) { return `${pad(Math.floor(n / 60))}:${pad(n % 60)}`; }
export function fmtTime(hm) {
  if (!hm) return '';
  const [h, m] = hm.split(':').map(Number);
  return `${h}:${pad(m)}`;
}

// 한 달 달력 칸(일요일 시작, 6주)
export function monthGrid(year, month /* 0-11 */) {
  const first = new Date(year, month, 1);
  const start = new Date(first); start.setDate(1 - first.getDay());
  const cells = [];
  for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); cells.push({ date: iso(d), inMonth: d.getMonth() === month }); }
  // 마지막 줄이 통째로 다음 달이면 뺌
  if (!cells.slice(35).some(c => c.inMonth)) cells.length = 35;
  return cells;
}
