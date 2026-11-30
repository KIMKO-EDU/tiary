// 한 줄 입력 해석기
// "다음 주 수요일 3시 학년 협의회 #회의 !중요" → { date, time, title, type, tags, important ... }
// AI 없이 규칙으로 처리해요(빠르고, 입력이 밖으로 나가지 않아요).
import { iso, parse as parseISO, addDays, dow, DOW } from './dates.js';

const WD = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };

function mkDate(y, m, d) {
  const dt = new Date(y, m - 1, d);
  return dt.getMonth() === m - 1 ? dt : null;
}
// 연도 없는 날짜: 올해로 보고, 60일 넘게 지났으면 내년으로
function guessYear(m, d, todayS) {
  const t = parseISO(todayS);
  let dt = mkDate(t.getFullYear(), m, d);
  if (dt && (t - dt) / 86400000 > 60) dt = mkDate(t.getFullYear() + 1, m, d);
  return dt ? iso(dt) : null;
}
function nextWeekday(todayS, wd, weekOffset) {
  // weekOffset: null = 오늘 포함 다가오는 그 요일, 0 = 이번 주, 1 = 다음 주, 2 = 다다음 주
  if (weekOffset == null) { const diff = (wd - dow(todayS) + 7) % 7; return addDays(todayS, diff); }
  const mon = addDays(todayS, -((dow(todayS) + 6) % 7));
  return addDays(mon, weekOffset * 7 + ((wd + 6) % 7));
}
const pad = n => String(n).padStart(2, '0');
function hm(h, m) { return `${pad(h)}:${pad(m || 0)}`; }
function to24(h, ampm) {
  if (ampm === '오전') return h === 12 ? 0 : h;
  if (ampm === '오후') return h < 12 ? h + 12 : h;
  return h >= 1 && h <= 6 ? h + 12 : h;        // 학교 시간대: "3시" = 오후 3시
}

/**
 * @param {string} text
 * @param {{today:string, type?:'todo'|'schedule'|'event'|null, periods?:{start:string,end:string}[]}} opt
 */
export function quickParse(text, opt) {
  const todayS = opt.today;
  let t = ' ' + String(text || '').replace(/\s+/g, ' ') + ' ';
  const out = { title: '', type: null, date: null, endDate: null, time: null, endTime: null, period: null,
    important: false, tags: [], repeat: null, repeatDay: null, deadline: false, notes: [] };
  const cut = re => { const m = t.match(re); if (m) t = t.replace(m[0], ' '); return m; };
  let m;

  t = t.replace(/\(\s*[월화수목금토일]\s*\)/g, ' ');   // (수) 같은 요일 표시는 날짜에 이미 들어 있음
  // 태그·중요
  t = t.replace(/#(\S+)/g, (_, g) => { out.tags.push(g); return ' '; });
  if (cut(/!\s*중요|!/)) out.important = true;
  if (cut(/\(?\s*중요\s*\)?(?=\s)/)) out.important = true;
  const tagType = { 할일: 'todo', 할_일: 'todo', 일정: 'schedule', 행사: 'event' };
  out.tags = out.tags.filter(g => { if (tagType[g]) { out.type = out.type || tagType[g]; return false; } return true; });

  // 반복
  if ((m = cut(/매\s*주\s*([월화수목금토일])\s*요일?(마다)?/))) { out.repeat = 'weekly'; out.date = nextWeekday(todayS, WD[m[1]], null); }
  else if (cut(/평일\s*마다|매\s*평일/)) out.repeat = 'weekdays';
  else if (cut(/매\s*일|날마다/)) out.repeat = 'daily';
  else if ((m = cut(/매\s*(?:달|월)\s*(\d{1,2})\s*일/))) {
    out.repeat = 'monthly';
    const tt = parseISO(todayS); let d = mkDate(tt.getFullYear(), tt.getMonth() + 1, +m[1]);
    if (d && iso(d) < todayS) d = mkDate(tt.getFullYear(), tt.getMonth() + 2, +m[1]);
    out.date = d ? iso(d) : null;
  }
  else if (cut(/매\s*주/)) out.repeat = 'weekly';

  // 마감
  if (cut(/까지|마감(?:일)?/)) out.deadline = true;

  // 날짜 (범위 먼저)
  const range = t.match(/(\d{1,2})\s*[\/.월]\s*(\d{1,2})\s*일?\s*(?:\([월화수목금토일]\))?\s*(?:~|-|부터)\s*(?:(\d{1,2})\s*[\/.월]\s*)?(\d{1,2})\s*일?\s*(?:\([월화수목금토일]\))?/);
  if (!out.date && range) {
    t = t.replace(range[0], ' ');
    out.date = guessYear(+range[1], +range[2], todayS);
    const em = range[3] ? +range[3] : +range[1];
    const end = guessYear(em, +range[4], todayS);
    if (out.date && end && end > out.date) out.endDate = end;
  }
  if (!out.date && (m = cut(/(\d{4})\s*[.\-\/년]\s*(\d{1,2})\s*[.\-\/월]\s*(\d{1,2})\s*일?/))) { const d = mkDate(+m[1], +m[2], +m[3]); out.date = d && iso(d); }
  if (!out.date && (m = cut(/(\d{1,2})\s*월\s*(\d{1,2})\s*일/))) out.date = guessYear(+m[1], +m[2], todayS);
  if (!out.date && (m = cut(/(?<![\d:])(\d{1,2})\s*\/\s*(\d{1,2})(?![\d:])/))) out.date = guessYear(+m[1], +m[2], todayS);
  if (!out.date && (m = cut(/(?<![\d:])(\d{1,2})\.(\d{1,2})(?=\s|\(|$)(?!\s*시)/))) out.date = guessYear(+m[1], +m[2], todayS);
  if (!out.date && (m = cut(/(오늘|금일)/))) out.date = todayS;
  if (!out.date && (m = cut(/(어제)/))) out.date = addDays(todayS, -1);
  if (!out.date && (m = cut(/(내일)/))) out.date = addDays(todayS, 1);
  if (!out.date && (m = cut(/(모레)/))) out.date = addDays(todayS, 2);
  if (!out.date && (m = cut(/(글피)/))) out.date = addDays(todayS, 3);
  if (!out.date && (m = cut(/(이번|다음|다다음)\s*주\s*([월화수목금토일])\s*요일?/))) {
    out.date = nextWeekday(todayS, WD[m[2]], { 이번: 0, 다음: 1, 다다음: 2 }[m[1]]);
  }
  if (!out.date && (m = cut(/(?<![가-힣])([월화수목금토일])\s*요일/))) out.date = nextWeekday(todayS, WD[m[1]], null);
  if (!out.date && (m = cut(/(?<![\d가-힣])(\d{1,2})\s*일(?!\s*(?:간|째|동안|분))/))) {
    const tt = parseISO(todayS); let d = mkDate(tt.getFullYear(), tt.getMonth() + 1, +m[1]);
    if (d && iso(d) < todayS) d = mkDate(tt.getFullYear(), tt.getMonth() + 2, +m[1]);
    out.date = d ? iso(d) : null;
  }
  if (!out.date && (m = cut(/(다음|다다음)\s*주(?!\s*[월화수목금토일])/))) {
    out.date = nextWeekday(todayS, 1, m[1] === '다음' ? 1 : 2);
    out.notes.push('요일이 없어서 그 주 월요일로 넣었어요');
  }

  // 교시
  if ((m = cut(/(\d)\s*(?:~|-)\s*(\d)\s*교시/))) out.period = [+m[1], +m[2]];
  else if ((m = cut(/(\d)\s*교시/))) out.period = [+m[1], +m[1]];
  if (out.period && opt.periods) {
    const a = opt.periods[out.period[0] - 1], b = opt.periods[out.period[1] - 1];
    if (a) out.time = a.start;
    if (b) out.endTime = b.end;
  }

  // 시각
  if (!out.time) {
    const T = /(오전|오후|아침|저녁)?\s*(\d{1,2})\s*(?:시\s*(?:(반)|(\d{1,2})\s*분)?|:(\d{2}))/;
    if ((m = t.match(T))) {
      t = t.replace(m[0], ' ');
      const ampm = m[1] === '아침' ? '오전' : m[1] === '저녁' ? '오후' : m[1];
      const h = to24(+m[2], ampm), mi = m[3] ? 30 : +(m[4] || m[5] || 0);
      if (h < 24 && mi < 60) out.time = hm(h, mi);
      const e = t.match(/^\s*(?:~|-|부터)\s*(오전|오후)?\s*(\d{1,2})\s*(?:시\s*(?:(반)|(\d{1,2})\s*분)?|:(\d{2}))\s*(?:까지)?/);
      if (e) {
        t = t.replace(e[0], ' ');
        const eh = to24(+e[2], e[1] || (h >= 12 ? '오후' : undefined)), emi = e[3] ? 30 : +(e[4] || e[5] || 0);
        if (eh < 24) out.endTime = hm(eh, emi);
      }
    }
  }

  // 종류: 직접 고른 것 > 태그 > 자동(시간 있으면 일정, 없으면 할 일)
  if (opt.type) out.type = opt.type;
  if (!out.type) out.type = ((out.time || out.endDate) && !out.deadline) ? 'schedule' : 'todo';
  if (!out.date && out.time) { out.date = todayS; out.notes.push('날짜가 없어서 오늘로 넣었어요'); }

  // 제목 다듬기
  out.title = t.replace(/\s+/g, ' ').replace(/^[\s,·:\-]+|[\s,·:\-]+$/g, '')
    .replace(/^(에|에는|부터|은|는)\s+/, '').replace(/\s+(에|에서|부터)$/, '').trim();
  if (!out.title) out.notes.push('내용을 적어 주세요');
  if (!out.date && out.repeat !== 'daily' && out.repeat !== 'weekdays') out.notes.push('날짜가 없어서 "언젠가 할 일"로 들어가요');
  if ((out.repeat === 'daily' || out.repeat === 'weekdays') && !out.date) out.date = todayS;
  return out;
}

export const TYPE_LABEL = { todo: '할 일', schedule: '일정', event: '행사' };
export const REPEAT_LABEL = { daily: '매일', weekdays: '평일마다', weekly: '매주', monthly: '매달' };

export function describe(p, fmtDate) {
  const parts = [];
  if (p.date) parts.push(fmtDate(p.date) + (p.endDate ? ' ~ ' + fmtDate(p.endDate) : ''));
  else parts.push('날짜 없음');
  if (p.period) parts.push(p.period[0] === p.period[1] ? `${p.period[0]}교시` : `${p.period[0]}~${p.period[1]}교시`);
  else if (p.time) parts.push(p.time + (p.endTime ? '~' + p.endTime : ''));
  parts.push(TYPE_LABEL[p.type] + (p.deadline ? ' · 마감' : ''));
  if (p.repeat) parts.push(REPEAT_LABEL[p.repeat]);
  if (p.important) parts.push('중요');
  p.tags.forEach(g => parts.push('#' + g));
  return parts;
}

export { DOW };
