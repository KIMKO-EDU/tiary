// 2단계 시험: 메신저 글 규칙 정리, 시간표 변경 반영, 결석 증빙 고르기
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFromMessage, normalize, cleanTitle, gradesMentioned } from '../public/js/msgparse.js';
import { state } from '../public/js/store.js';
import { dayTT } from '../public/js/school.js';
import { evidenceFor, schoolDays } from '../public/js/views/journal.js';

const MSG = `[교무부] 12월 주요 학사 일정 안내
안녕하세요, 교무부입니다.

■ 12. 3.(목)
- 14:30 교직원 연수(시청각실)

○ 12/4(금)까지 2학기 교과 평가 결과 NEIS 입력 부탁드립니다.
○ 12.7.(월)~12.11.(금) 3학년 현장체험학습
○ 12월 10일 전교 대피훈련 2교시
감사합니다.`;

test('메신저 글: 머리줄 날짜 이어 받기, 마감, 범위, 다른 학년, 중복', () => {
  const r = extractFromMessage(MSG, { today: '2026-11-30', grade: 4, existing: [{ date: '2026-12-10', title: '대피훈련' }] });
  assert.equal(r.length, 4);
  const [a, b, c, d] = r;
  assert.deepEqual([a.date, a.time, a.type, a.title], ['2026-12-03', '14:30', 'schedule', '교직원 연수(시청각실)']);
  assert.deepEqual([b.date, b.type, b.deadline, b.on], ['2026-12-04', 'todo', true, true]);
  assert.deepEqual([c.date, c.endDate, c.notMine, c.on], ['2026-12-07', '2026-12-11', true, false]);
  assert.ok(d.dup); assert.equal(d.on, false);
  assert.equal(MSG.slice(b.start, b.end), '○ 12/4(금)까지 2학기 교과 평가 결과 NEIS 입력 부탁드립니다.');
});
test('날짜 표기 정리와 제목 다듬기', () => {
  assert.equal(normalize('2026. 12. 3. 회의'), '2026-12-3 회의');
  assert.equal(normalize('12.7.(월)~12.11.(금)'), '12/7(월)~12/11(금)');
  assert.equal(cleanTitle('○ 성적 입력 부탁드립니다.'), '성적 입력');
  assert.deepEqual(gradesMentioned('3~4학년 대상').sort(), [3, 4]);
});

test('시간표 변경: 내 반 것만 원본 위에 덮어써요', () => {
  state.profile = { classNo: 5 };
  state.timetable = { days: { '2026-12-02': { periods: ['수', '체', '사', '사', '영'], holiday: null } } };
  state.room = { info: { id: 'r' }, changes: [
    { id: 'a', date: '2026-12-02', classNos: [], slots: [{ p: 3, to: '체' }], status: 'active' },
    { id: 'b', date: '2026-12-02', classNos: [2], slots: [{ p: 1, to: '국' }], status: 'active' },
    { id: 'c', date: '2026-12-02', classNos: [5], slots: [{ p: 4, to: '' }], status: 'cancelled' },
  ], events: [], checks: [], members: [], requests: [] };
  const d = dayTT('2026-12-02');
  assert.deepEqual(d.periods, ['수', '체', '체', '사', '영']);
  assert.deepEqual(d.changed, [2]); assert.equal(d.was[2], '사');
  state.room.changes[2].status = 'active';
  assert.deepEqual(dayTT('2026-12-02').periods, ['수', '체', '체', '', '영']);
});

test('결석신고서 증빙 종류: 사유와 수업일수로 골라요', () => {
  state.timetable = { days: { '2026-11-30': { periods: ['국'] }, '2026-12-01': { periods: ['국'] }, '2026-12-02': { periods: ['국'] }, '2026-10-09': { periods: [], holiday: '한글날' } } };
  assert.equal(schoolDays('2026-11-30', '2026-12-02'), 3);
  assert.equal(evidenceFor({ kind: '결석', reason: '질병', date: '2026-11-30', endDate: '2026-12-02', reasonText: '감기' }), '질병 3일 이상 (진단서·의견서 첨부)');
  assert.equal(evidenceFor({ kind: '결석', reason: '질병', date: '2026-11-30', reasonText: '복통' }), '질병 1~2일 (신고서만 제출)');
  assert.equal(evidenceFor({ kind: '결석', reason: '질병', date: '2026-11-30', reasonText: '독감' }), '법정 감염병 (진단서·의견서)');
  assert.equal(evidenceFor({ kind: '결석', reason: '미인정', date: '2026-11-30', reasonText: '무단' }), '미인정 1~2일 (신고서만 제출)');
  assert.equal(evidenceFor({ kind: '결석', reason: '기타', date: '2026-11-30', reasonText: '조부 상' }), '경조사 (관련 증빙서류)');
});
