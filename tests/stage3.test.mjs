// 3단계 시험: 예산 금액·한 줄 해석, 잔액 계산, 체험학습 일수
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAmount, parseLog, budgetStats } from '../public/js/views/budget.js';
import { tripDaysByNo, docsPending } from '../public/js/views/journal.js';
import { state } from '../public/js/store.js';

test('금액 읽기', () => {
  assert.equal(parseAmount('35,000원'), 35000);
  assert.equal(parseAmount('3만5천원'), 35000);
  assert.equal(parseAmount('3.5만'), 35000);
  assert.equal(parseAmount('120만'), 1200000);
  assert.equal(parseAmount('없음'), null);
});
test('예산 한 줄 입력', () => {
  const t = '2026-12-01';
  assert.deepEqual(parseLog('12/3 간식 35,000원 @다이소', { today: t }), { amount: 35000, kind: 'spend', vendor: '다이소', title: '간식', date: '2026-12-03', planned: false });
  assert.equal(parseLog('+50만 추가 배정', { today: t }).kind, 'add');
  assert.equal(parseLog('2026 학급비 30만', { today: t }).amount, 300000);
  const p = parseLog('다음 주 금요일 버스 120만 예정', { today: t });
  assert.deepEqual([p.date, p.planned, p.amount], ['2026-12-11', true, 1200000]);
  assert.ok(parseLog('간식 샀음', { today: t }).error);
});
test('잔액: 예정은 따로 빼요', () => {
  const b = { id: 'b', total: 300000 };
  const logs = [
    { budgetId: 'b', kind: 'spend', amount: 35000, status: 'done' },
    { budgetId: 'b', kind: 'add', amount: 50000, status: 'done' },
    { budgetId: 'b', kind: 'spend', amount: 120000, status: 'planned' },
  ];
  const s = budgetStats(b, logs);
  assert.deepEqual([s.total, s.spent, s.planned, s.remain, s.after], [350000, 35000, 120000, 315000, 195000]);
});
test('체험학습: 수업일만 세고, 신청서→보고서 차례로 알려요', () => {
  state.timetable = null;   // 시간표가 없으면 주말만 빼요
  state.attendance = [{ id: 'a', no: 9, date: '2026-12-04', endDate: '2026-12-08', kind: '결석', reason: '출석인정', reasonText: '교외체험학습' }];
  assert.equal(tripDaysByNo(2026)[9], 3);   // 금, 월, 화
  assert.equal(docsPending('2026-12-01')[0].label, '체험학습 신청서');
  state.attendance[0].applyDone = true;
  assert.equal(docsPending('2026-12-01').length, 0);
  assert.equal(docsPending('2026-12-09')[0].label, '체험학습 결과보고서');
});
