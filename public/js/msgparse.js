// 메신저 글 → 할 일·일정·행사 후보 (AI 없이 규칙으로)
// 줄마다 날짜를 찾고, 앞 줄의 날짜 제목("■ 12월 3일(목)")은 아래 줄로 이어 받아요.
// 결과는 바로 저장하지 않고 확인 창에서 고르게 해요.
import { quickParse } from './quickparse.js';

const TODO_RE = /제출|회신|입력|작성|보고|신청|등록|수합|취합|올려|탑재|결재|확인\s*(?:부탁|바랍|해)|마감|까지|배부|안내장|챙겨|준비물|송부|기안|업로드|응답|설문/;
const MEET_RE = /회의|협의|연수|설명회|상담|간담회|워크숍|위원회|모임|컨설팅|장학|수업\s*공개|공개\s*수업|면담/;
const EVENT_RE = /행사|체육대회|운동회|체험학습|현장\s*학습|수학여행|축제|발표회|학예회|졸업|입학|방학|개학|시업식|종업식|봉사|캠프|공연|대회|예방\s*접종|검진|건강\s*검사|평가|시험|진단|훈련|대피|교육\s*주간|공개의\s*날|참관/;
const SKIP_RE = /^(안녕하|수고|감사|고맙|좋은\s*(하루|저녁|아침)|행복한|즐거운|그럼|이상입니다|[-=_~*.·]+$)/;
const ALL_GRADES_RE = /전\s*학년|전학년|전교|전\s*교직원|모든\s*학년|전체\s*학년|담임\s*선생님/;

// "12. 3.(목)" "12.3.(목)" → "12/3(목)",  "2026. 12. 3." → "2026-12-3"
export function normalize(s) {
  return s
    .replace(/[！-～]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/(\d{4})\s*\.\s*(\d{1,2})\s*\.\s*(\d{1,2})\s*\.?/g, '$1-$2-$3')
    .replace(/(?<![\d.])(\d{1,2})\s*\.\s*(\d{1,2})\s*\.(?=\s*[(~\-\s]|$)/g, '$1/$2')
    .replace(/(?<![\d.])(\d{1,2})\.(\d{1,2})(?=\s*\([월화수목금토일])/g, '$1/$2')
    .replace(/(\d{1,2})\s*:\s*(\d{2})\s*~\s*(\d{1,2})\s*:\s*(\d{2})/g, '$1:$2~$3:$4');
}

export function cleanTitle(s) {
  let t = s
    .replace(/^[\s\-–—•·*○●◎■□▶▷►▲△※☞✔✓❗❕★☆<>\[\]【】]+/, '')
    .replace(/^(?:\d{1,2}|[①-⑳]|[가-하])\s*[.)]\s+/, '')
    .replace(/(?:^|\s)(?:선생님들?께서는|선생님들?은|선생님께서는|각\s*반에서는|담임\s*선생님께서는)\s*/g, '')
    .replace(/\s*(?:을|를)?\s*(?:해\s*)?(?:주시기|주시길)\s*바랍니다\.?|\s*(?:부탁|요청)\s*드립니다\.?|\s*바랍니다\.?|\s*(?:예정)?입니다\.?|\s*있습니다\.?|\s*합니다\.?|\s*해\s*주세요\.?|\s*주세요\.?|\s*할\s*예정\.?/g, '')
    .replace(/\s*\(\s*\)\s*/g, ' ')
    .replace(/[\s,.:;~\-]+$/, '').replace(/^[\s,.:;]+/, '')
    .replace(/\s+/g, ' ').trim();
  if (t.length > 42) { const cut = t.slice(0, 42); t = (cut.lastIndexOf(' ') > 20 ? cut.slice(0, cut.lastIndexOf(' ')) : cut) + '…'; }
  return t;
}

export function gradesMentioned(s) {
  const g = new Set();
  for (const m of s.matchAll(/([1-6])\s*(?:~|-|,|·)\s*([1-6])\s*학년/g)) for (let i = +m[1]; i <= +m[2]; i++) g.add(i);
  for (const m of s.matchAll(/([1-6])\s*학년/g)) g.add(+m[1]);
  if (/저학년/.test(s)) [1, 2].forEach(x => g.add(x));
  if (/중학년/.test(s)) [3, 4].forEach(x => g.add(x));
  if (/고학년/.test(s)) [5, 6].forEach(x => g.add(x));
  return [...g];
}

const bigrams = s => { const t = s.replace(/\s+/g, ''); const out = new Set(); for (let i = 0; i < t.length - 1; i++) out.add(t.slice(i, i + 2)); return out; };
export function similar(a, b) {
  const x = a.replace(/\s+/g, ''), y = b.replace(/\s+/g, '');
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const A = bigrams(a), B = bigrams(b); let n = 0; A.forEach(g => B.has(g) && n++);
  return n / Math.max(1, Math.min(A.size, B.size)) >= 0.6;
}
export function findDup(c, existing) {
  return existing.find(e => e.date === c.date && similar(e.title || '', c.title || '')) || null;
}

/**
 * @returns {{id:string,type:string,title:string,date:string|null,endDate:string|null,time:string|null,endTime:string|null,period:number[]|null,deadline:boolean,
 *   start:number,end:number,confidence:'high'|'mid'|'low',grades:number[],notMine:boolean,dup:object|null,on:boolean,why:string[]}[]}
 */
export function extractFromMessage(text, { today, periods, grade = null, existing = [] }) {
  const out = [];
  let ctxDate = null, ctxGrades = [];
  let pos = 0;
  const lines = String(text || '').split('\n').map(l => { const o = { start: pos, end: pos + l.length, raw: l }; pos += l.length + 1; return o; });
  lines.forEach(L => {
    const raw = L.raw.trim();
    if (!raw) return;
    const lead = L.raw.length - L.raw.trimStart().length;
    const start = L.start + lead, end = L.start + lead + raw.length;
    if (SKIP_RE.test(raw) || raw.length < 3) return;
    const norm = normalize(raw);
    const lineGrades = gradesMentioned(norm);
    const p = quickParse(norm, { today, type: null, periods });
    const noDate = !p.date || p.notes.some(n => /날짜가 없어서|요일이 없어서/.test(n));
    const relative = /다음\s*주|이번\s*주|내일|모레|오늘|금일|[월화수목금]\s*요일/.test(norm) && !/\d{1,2}\s*[\/월]\s*\d{1,2}/.test(norm);
    const title = cleanTitle(p.title.replace(/#\S+/g, ''));
    // 날짜만 있는 머리줄 → 아래 줄들의 날짜
    if (!noDate && title.replace(/[^가-힣a-zA-Z0-9]/g, '').length <= 3) { ctxDate = { date: p.date, endDate: p.endDate }; ctxGrades = lineGrades; return; }
    if (/^\s*[<【\[■◆▣]/.test(raw) && noDate && !p.time && !TODO_RE.test(norm)) { ctxGrades = lineGrades.length ? lineGrades : ctxGrades; return; } // 소제목
    let date = noDate ? null : p.date, endDate = noDate ? null : p.endDate, inherited = false;
    if (noDate && ctxDate && (p.time || p.period || TODO_RE.test(norm) || MEET_RE.test(norm) || EVENT_RE.test(norm))) { date = ctxDate.date; endDate = ctxDate.endDate; inherited = true; }
    const isTodo = p.deadline || TODO_RE.test(norm), isMeet = MEET_RE.test(norm), isEvent = EVENT_RE.test(norm);
    if (!date && !isTodo) return;                       // 날짜도 할 일 낌새도 없으면 넘어가요
    if (!title || title.length < 2) return;
    const type = p.deadline || (isTodo && !isMeet && !isEvent) ? 'todo' : isMeet ? 'schedule' : isEvent ? 'event' : (p.time ? 'schedule' : 'event');
    const why = [];
    let confidence = 'mid';
    if (!date) { confidence = 'low'; why.push('날짜를 못 찾았어요'); }
    else if (inherited) { confidence = 'mid'; why.push('위 줄의 날짜를 따랐어요'); }
    else if (relative) { confidence = 'low'; why.push('요일·"다음 주" 같은 말로 날짜를 짐작했어요'); }
    else if (p.time || p.period || isTodo || isMeet || isEvent) confidence = 'high';
    const grades = lineGrades.length ? lineGrades : ctxGrades;
    const notMine = !!grade && grades.length > 0 && !grades.includes(Number(grade)) && !ALL_GRADES_RE.test(norm);
    if (notMine) why.push(`${grades.join('·')}학년 대상이에요`);
    const c = { id: 'c' + out.length, type, title, date, endDate, time: p.time, endTime: p.endTime, period: p.period, deadline: p.deadline,
      start, end, confidence, grades, notMine, why, quote: raw };
    c.dup = date ? findDup(c, existing) : null;
    if (c.dup) why.push('이미 달력에 있어요');
    c.on = !!date && !notMine && !c.dup;
    out.push(c);
  });
  return out;
}
