// 한 줄 입력 해석기 시험:  node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { quickParse } from '../public/js/quickparse.js';

const P = [['09:00','09:40'],['09:50','10:30'],['10:40','11:20'],['11:30','12:10'],['13:00','13:40'],['13:50','14:30']].map(([start, end]) => ({ start, end }));
const q = (t, type = null) => quickParse(t, { today: '2026-11-27', periods: P, type });   // 2026-11-27 = 금요일

test('다음 주 요일 + 오후 시간 + 태그 + 중요', () => {
  const r = q('다음 주 수요일 3시 학년 협의회 #회의 !중요');
  assert.equal(r.date, '2026-12-02'); assert.equal(r.time, '15:00');
  assert.equal(r.type, 'schedule'); assert.equal(r.title, '학년 협의회');
  assert.ok(r.important); assert.deepEqual(r.tags, ['회의']);
});
test('까지 → 마감 할 일', () => {
  const r = q('12/4까지 평가 결과 제출');
  assert.equal(r.date, '2026-12-04'); assert.equal(r.type, 'todo'); assert.ok(r.deadline); assert.equal(r.title, '평가 결과 제출');
});
test('교시 → 교시 시간', () => {
  const r = q('내일 2교시 응급처치 교육');
  assert.equal(r.date, '2026-11-28'); assert.equal(r.time, '09:50'); assert.equal(r.endTime, '10:30');
});
test('요일 표시 (수)는 제목에서 빠짐', () => {
  const r = q('12월 2일(수) 15시 30분 평가 협의회');
  assert.equal(r.date, '2026-12-02'); assert.equal(r.time, '15:30'); assert.equal(r.title, '평가 협의회');
});
test('여러 날', () => {
  const r = q('12/21~12/23 학년말 안전교육 주간');
  assert.equal(r.date, '2026-12-21'); assert.equal(r.endDate, '2026-12-23');
});
test('직접 고른 종류가 우선', () => {
  assert.equal(q('3~4교시 체육대회 예행연습 12/1', 'event').type, 'event');
});
test('날짜 없음 → 언젠가 할 일', () => {
  const r = q('학급문고 정리'); assert.equal(r.date, null); assert.equal(r.type, 'todo');
});
test('연도 넘어가기', () => { assert.equal(q('1/5 방학식 준비').date, '2027-01-05'); });
test('어제', () => { assert.equal(q('어제 공문 회신').date, '2026-11-26'); });
test('매주 반복', () => { const r = q('매주 목요일 리코더'); assert.equal(r.repeat, 'weekly'); assert.equal(r.date, '2026-12-03'); });
