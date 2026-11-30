// 연간시간표(이지에듀 "교육과정 연간시간운영계획") PDF 판독기
// 글자 위치를 기준으로 요일·교시를 찾아요. 순수 함수라 브라우저와 Node 양쪽에서 시험할 수 있어요.
//
// 입력: pages = [{ width, height, items: [{ str, x, y, w, h }] }]
//   x = 글자 왼쪽, y = 위에서부터 잰 글자 기준선 위치(pt)
// 출력: { meta, days: { 'YYYY-MM-DD': { periods: ['국',...], holiday: '추석연휴'|null, week } },
//         events: [{ date, endDate, title }], plan: {...}, warnings: [...] }

export const DEFAULT_SUBJECTS = {
  '국': '국어', '사': '사회', '도': '도덕', '수': '수학', '과': '과학', '체': '체육',
  '음': '음악', '미': '미술', '영': '영어', '실': '실과', '자': '창체(자율)', '동': '창체(동아리)',
  '진': '창체(진로)', '봉': '창체(봉사)', '바': '바른 생활', '슬': '슬기로운 생활', '즐': '즐거운 생활', '안': '안전한 생활',
};

const HOLIDAY_RE = /(휴|절|날|방학|재량|기념|현충|광복|선거|탄신|설|추석|성탄|신정|연휴)/;
const RANGE_RE = /(\d{1,2})\.\s*(\d{1,2})\s*-\s*(?:(\d{1,2})\.\s*)?(\d{1,2})/;
const EVENT_RE = /^(\d{1,2})\.(\d{1,2})(?:\s*-\s*(?:(\d{1,2})\.)?(\d{1,2}))?\s*(?:\(([월화수목금토일])\))?\s*(.*)$/;
const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

const pad = n => String(n).padStart(2, '0');
export const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function lineGroups(items, tol = 2.2) {
  const sorted = [...items].sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const it of sorted) {
    const L = lines.find(l => Math.abs(l.y - it.y) <= tol);
    if (L) { L.items.push(it); } else lines.push({ y: it.y, items: [it] });
  }
  lines.forEach(l => l.items.sort((a, b) => a.x - b.x));
  return lines.sort((a, b) => a.y - b.y);
}
function lineText(items) {
  let s = '', prev = null;
  for (const it of items) {
    if (prev && it.x - (prev.x + prev.w) > 1.5) s += ' ';
    s += it.str; prev = it;
  }
  return s.trim();
}
function toChars(items) {
  const out = [];
  for (const it of items) {
    const s = it.str.replace(/\s+/g, '');
    if (!s) continue;
    if (s.length === 1) { out.push({ ...it, str: s }); continue; }
    const cw = it.w / it.str.length;
    [...it.str].forEach((ch, i) => { if (ch.trim()) out.push({ ...it, str: ch, x: it.x + i * cw, w: cw }); });
  }
  // 그림자(겹쳐 찍은 같은 글자) 지우기
  const keep = [];
  for (const c of out) if (!keep.some(k => k.str === c.str && Math.abs(k.x - c.x) < 1.5 && Math.abs(k.y - c.y) < 1.5)) keep.push(c);
  return keep;
}

function findHeader(page) {
  // 교시 번호 줄: 1~6 한 글자가 30개 이상 같은 높이에 있는 줄
  const digits = page.items.filter(it => /^[1-9]$/.test(it.str.trim()));
  for (const L of lineGroups(digits, 1.5)) {
    const xs = L.items.map(i => i.x + i.w / 2);
    if (L.items.length < 20) continue;
    const seq = L.items.map(i => +i.str.trim());
    const per = Math.max(...seq);
    if (seq.length % per !== 0) continue;
    if (!seq.every((v, i) => v === (i % per) + 1)) continue;
    // 요일 이름 줄
    const names = page.items.filter(it => /^[월화수목금토]$/.test(it.str.trim()) && it.y < L.y && L.y - it.y < 40);
    const ndays = seq.length / per;
    const dayOf = [];
    for (let d = 0; d < ndays; d++) {
      const cx = (xs[d * per] + xs[d * per + per - 1]) / 2;
      const nm = names.sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
      dayOf.push(nm ? DAY_NAMES.indexOf(nm.str.trim()) : d + 1);
    }
    const gap = (xs[xs.length - 1] - xs[0]) / (xs.length - 1);
    return { y: L.y, cols: xs, per, ndays, dayOf, gap };
  }
  return null;
}

function parseMeta(pages) {
  const meta = { year: null, semester: null, school: '', grade: null, classNo: null };
  for (const p of pages) {
    for (const L of lineGroups(p.items.filter(i => i.y < 200))) {
      const t = lineText(L.items);
      let m;
      if (!meta.year && (m = t.match(/(\d{4})\s*학년도/))) meta.year = +m[1];
      if (!meta.semester && (m = t.match(/(\d)\s*학기/))) meta.semester = +m[1];
      if (!meta.school && (m = t.match(/(\S+학교)/))) meta.school = m[1];
      if (!meta.grade && (m = t.match(/(\d)\s*학년\s*(\d{1,2})\s*반/))) { meta.grade = +m[1]; meta.classNo = +m[2]; }
    }
  }
  return meta;
}

function dateFrom(year, month, day) {
  const y = month < 3 ? year + 1 : year;   // 학년도: 1~2월은 다음 해
  return new Date(y, month - 1, day);
}

function parseEvents(lines, year) {
  // 줄 이어 붙이기: 날짜로 시작하지 않는 줄은 앞 줄에 붙임
  const merged = [];
  for (const t of lines) {
    if (/^\d{1,2}\.\d{1,2}/.test(t) || !merged.length) merged.push(t);
    else merged[merged.length - 1] += (t.length <= 2 ? '' : ' ') + t;
  }
  const out = [];
  for (const t of merged) {
    const m = t.match(EVENT_RE);
    if (!m || !m[6]) continue;
    const start = dateFrom(year, +m[1], +m[2]);
    let end = null;
    if (m[4]) end = dateFrom(year, m[3] ? +m[3] : +m[1], +m[4]);
    out.push({ date: iso(start), endDate: end && end > start ? iso(end) : null, title: m[6].trim() });
  }
  return out;
}

function parsePlan(page) {
  // 시수표: "본교기준", "1학기", "2학기" 줄의 숫자를 과목 머리글에 맞춤
  const labels = page.items.filter(it => /^(본교기준|교과부기준|1학기|2학기)$/.test(it.str.trim()));
  if (!labels.length) return null;
  const headRow = page.items.find(it => it.str.trim() === '국어');
  if (!headRow) return null;
  const heads = page.items.filter(it => Math.abs(it.y - headRow.y) < 14 && /^[가-힣]{1,4}$/.test(it.str.trim()) && it.x >= headRow.x - 2)
    .sort((a, b) => a.x - b.x);
  const cols = [];
  for (const h of heads) {
    const c = cols.find(c => Math.abs(c.x - (h.x + h.w / 2)) < 10);
    if (c) { c.parts.push(h); } else cols.push({ x: h.x + h.w / 2, parts: [h] });
  }
  cols.forEach(c => { c.name = c.parts.sort((a, b) => a.y - b.y).map(p => p.str.trim()).join(''); });
  const plan = {};
  for (const lab of labels) {
    const nums = page.items.filter(it => Math.abs(it.y - lab.y) < 3 && it.x > lab.x + lab.w && /^[+-]?\d+$/.test(it.str.trim()));
    const row = {};
    for (const n of nums) {
      const cx = n.x + n.w / 2;
      const c = cols.sort((a, b) => Math.abs(a.x - cx) - Math.abs(b.x - cx))[0];
      if (c && Math.abs(c.x - cx) < 18) row[c.name] = +n.str.trim();
    }
    if (Object.keys(row).length) plan[lab.str.trim()] = row;
  }
  return Object.keys(plan).length ? plan : null;
}

export function parseTimetable(pages) {
  const meta = parseMeta(pages);
  const warnings = [];
  if (!meta.year) { meta.year = new Date().getFullYear(); warnings.push('학년도를 찾지 못해 올해로 가정했어요.'); }
  const days = {}, events = [];
  let plan = null, pagesUsed = 0;

  for (const page of pages) {
    const pl = parsePlan(page); if (pl) plan = pl;
    const H = findHeader(page);
    if (!H) continue;
    pagesUsed++;
    const firstCol = H.cols[0] - H.gap / 2, lastCol = H.cols[H.cols.length - 1] + H.gap / 2;
    // 주(행) 찾기: 표 왼쪽 영역에서 "8.19- 8.21" 같은 기간
    const left = page.items.filter(it => it.y > H.y + 2 && it.x + it.w <= firstCol + 1);
    const rows = [];
    for (const L of lineGroups(left)) {
      const t = lineText(L.items);
      const m = t.match(RANGE_RE);
      if (!m) continue;
      const wk = t.match(/^(\d{1,2})\s/);
      const after = t.slice(t.indexOf(m[0]) + m[0].length).trim().match(/^(\d{1,2})/);
      rows.push({ y: L.y, week: wk ? +wk[1] : rows.length + 1, sm: +m[1], sd: +m[2], days: after ? +after[1] : null });
    }
    if (!rows.length) { warnings.push('표에서 주별 기간을 찾지 못했어요.'); continue; }
    const avgGap = rows.length > 1 ? (rows[rows.length - 1].y - rows[0].y) / (rows.length - 1) : 20;
    const cellChars = toChars(page.items.filter(it => it.x >= firstCol - 2 && it.x <= lastCol + 2 && it.y > H.y + 2));
    const noteX = lastCol + 2;
    const noteItems = page.items.filter(it => it.x >= noteX && it.y > H.y + 2);

    rows.forEach((r, i) => {
      const top = i === 0 ? H.y + 3 : (rows[i - 1].y + r.y) / 2;
      const bot = i === rows.length - 1 ? r.y + avgGap / 2 : (r.y + rows[i + 1].y) / 2;
      const start = dateFrom(meta.year, r.sm, r.sd);
      const dow = start.getDay();
      const monday = new Date(start); monday.setDate(start.getDate() - ((dow + 6) % 7));
      const inRow = cellChars.filter(c => c.y > top && c.y <= bot);
      let schoolDays = 0;
      for (let d = 0; d < H.ndays; d++) {
        const date = new Date(monday); date.setDate(monday.getDate() + (H.dayOf[d] - 1));
        const periods = [];
        const all = [];
        for (let p = 0; p < H.per; p++) {
          const cx = H.cols[d * H.per + p];
          const cs = inRow.filter(c => Math.abs(c.x + c.w / 2 - cx) < H.gap * 0.55).sort((a, b) => a.y - b.y);
          periods.push(cs.map(c => c.str).join(''));
          all.push(...cs);
        }
        const text = all.sort((a, b) => a.x - b.x).map(c => c.str).join('');
        if (!text) continue;
        const key = iso(date);
        if (text.length >= 2 && HOLIDAY_RE.test(text) && periods.some(p => p.length !== 1 || !DEFAULT_SUBJECTS[p]) ) {
          days[key] = { periods: [], holiday: text, week: r.week };
        } else {
          while (periods.length && !periods[periods.length - 1]) periods.pop();
          days[key] = { periods, holiday: null, week: r.week };
          schoolDays++;
        }
      }
      if (r.days != null && r.days !== schoolDays) warnings.push(`${r.week}주(${r.sm}.${r.sd}~): 수업일수 ${r.days}일인데 ${schoolDays}일을 읽었어요.`);
      const nlines = lineGroups(noteItems.filter(it => it.y > top && it.y <= bot)).map(L => lineText(L.items)).filter(Boolean);
      events.push(...parseEvents(nlines, meta.year));
    });
  }
  // 2차 점검: 표 전체에서 거의 안 나오는 글자(예: 추·석)가 섞인 날은 휴업일로 봄
  const freq = {};
  Object.values(days).forEach(d => d.periods.forEach(p => { for (const ch of p) freq[ch] = (freq[ch] || 0) + 1; }));
  for (const d of Object.values(days)) {
    if (d.holiday) continue;
    const txt = d.periods.join('');
    if ([...txt].some(ch => !DEFAULT_SUBJECTS[ch] && freq[ch] <= 3)) { d.holiday = txt; d.periods = []; }
  }
  // 중복 행사 정리
  const seen = new Set();
  const uniq = events.filter(e => { const k = e.date + '|' + e.title; if (seen.has(k)) return false; seen.add(k); return true; });
  const dates = Object.keys(days).sort();
  const codes = new Set();
  Object.values(days).forEach(d => d.periods.forEach(p => p && codes.add(p)));
  if (!pagesUsed) warnings.push('시간표 표를 찾지 못했어요. 이지에듀에서 PDF로 저장한 파일인지 확인해 주세요.');
  return {
    meta: { ...meta, from: dates[0] || null, to: dates[dates.length - 1] || null },
    days, events: uniq, plan, codes: [...codes].sort(), warnings,
  };
}

// 브라우저/Node 공용: pdf.js 문서에서 페이지 글자 정보 꺼내기
export async function extractPages(pdfjsLib, data) {
  const doc = await pdfjsLib.getDocument({ data, isEvalSupported: false }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const pg = await doc.getPage(i);
    const vp = pg.getViewport({ scale: 1 });
    const tc = await pg.getTextContent();
    pages.push({
      width: vp.width, height: vp.height,
      items: tc.items.filter(it => it.str && it.str.trim()).map(it => ({
        str: it.str, x: it.transform[4], y: vp.height - it.transform[5], w: it.width, h: it.height,
      })),
    });
  }
  return pages;
}
