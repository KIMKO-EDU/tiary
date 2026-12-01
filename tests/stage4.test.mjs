// 4단계 시험: 자리 섞기, 모둠 나누기, 교과일지 시수
import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, makeGroups } from '../public/js/views/tools.js';
import { hoursOf, prevLesson } from '../public/js/views/lessons.js';
import { state } from '../public/js/store.js';

test('자리 섞기: 고정석은 그대로, 모든 번호가 한 번씩, 빈자리는 뒤쪽', () => {
  const nums = Array.from({ length: 25 }, (_, i) => i + 1);
  const cur = Array(30).fill(null); cur[3] = 7;
  const { seats, overflow } = arrange(5, 6, nums, cur, [3]);
  assert.equal(seats[3], 7);
  assert.deepEqual(seats.filter(Boolean).sort((a, b) => a - b), nums);
  assert.deepEqual(seats.slice(25), [null, null, null, null, null]);
  assert.deepEqual(overflow, []);
  assert.deepEqual(arrange(2, 2, [1, 2, 3, 4, 5]).overflow.length, 1);
});
test('모둠 나누기: 고르게', () => {
  const g = makeGroups(Array.from({ length: 25 }, (_, i) => i + 1), 'groups', 6);
  assert.equal(g.length, 6); assert.deepEqual(g.map(x => x.length).sort(), [4, 4, 4, 4, 4, 5]);
  assert.equal(makeGroups([1, 2, 3, 4, 5, 6, 7], 'size', 3).length, 3);
});
test('교과일지: 시수와 지난 시간', () => {
  state.profile = {}; state.room = null;
  state.timetable = { days: { '2026-12-01': { periods: ['수', '국', '수'] }, '2026-12-02': { periods: ['수'] }, '2026-12-03': { periods: [], holiday: '재량휴업' } } };
  assert.deepEqual(hoursOf('수', '2026-12-01'), { done: 2, total: 3 });
  state.lessons = [{ id: 'a', subject: '수', date: '2026-12-01', period: 1, next: '43쪽' }, { id: 'b', subject: '수', date: '2026-12-01', period: 3, next: '44쪽' }];
  assert.equal(prevLesson('수', '2026-12-02').next, '44쪽');
  assert.equal(prevLesson('수', '2026-12-01', 3).next, '43쪽');
});
