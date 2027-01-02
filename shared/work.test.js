import test from 'node:test'
import assert from 'node:assert/strict'
import { extraPosts, progressLabel, filesNeeded, monthDue, unitsDone, inOrder, isApproved, isCameraWorker, missingApproval, onlyCamera, personReport, rankBetween, rankOf, runningTime, spreadDates, contentApproved } from './work.js'

const task = (id, changes = {}) => ({ _id: id, title: id, deadline: '2027-01-10', time: '18:00', assignees: ['e'], status: 'Assigned', ...changes })
test('important work comes first, then the nearest deadline', () => {
  const list = [task('late', { deadline: '2027-01-20' }), task('soon'), task('star', { deadline: '2027-01-30', priority: true }), task('noon', { time: '12:00' })]
  assert.deepEqual(list.sort(inOrder).map(entry => entry._id), ['star', 'noon', 'soon', 'late'])
})
test('a dragged task keeps the place it was given', () => {
  const first = task('a'), second = task('b', { deadline: '2027-01-12' }), moved = task('c', { deadline: '2027-01-30', rank: rankBetween(first, second) })
  assert.deepEqual([second, moved, first].sort(inOrder).map(entry => entry._id), ['a', 'c', 'b'])
  assert.ok(rankBetween(undefined, first) < rankOf(first)); assert.ok(rankBetween(second) > rankOf(second)); assert.equal(rankBetween(), null)
})
test('fixed work is spread over working days that are left', () => {
  const all = spreadDates('2027-01', 12)
  assert.equal(all.length, 12); assert.equal(all.at(-1), '2027-01-30'); assert.ok(all.every(day => new Date(day + 'T00:00:00Z').getUTCDay() !== 0)); assert.equal(new Set(all).size, 12)
  assert.ok(spreadDates('2027-01', 5, '2027-01-25').every(day => day >= '2027-01-25'))
  // The last day of this month is a Sunday, so it is used when nothing else is left.
  assert.deepEqual(spreadDates('2027-01', 2, '2027-01-31'), ['2027-01-31', '2027-01-31'])
})
test('a post needs both approvals unless the admin allows one', () => {
  const manager = { role: 'manager' }, admin = { role: 'admin' }
  assert.equal(isApproved([manager], 'both'), false); assert.equal(isApproved([manager, manager], 'both'), false); assert.equal(isApproved([manager, admin], 'both'), true); assert.equal(isApproved([manager], 'either'), true); assert.equal(isApproved([], 'either'), false)
  assert.deepEqual(missingApproval([admin], 'both'), ['manager'])
  assert.equal(contentApproved({}), true); assert.equal(contentApproved({ review: { state: 'waiting' } }), false)
})
test('only people with nothing but camera work are limited to it', () => {
  const person = (duties, specialty, changes = {}) => ({ role: 'staff', access: ['staff'], duties, specialty, ...changes })
  assert.equal(onlyCamera(person(['camera'], 'Cameraman')), true); assert.equal(onlyCamera(person(['shoot'], 'Cameraman')), true); assert.equal(onlyCamera(person(['shoot'], 'Director / DOP')), false)
  assert.equal(onlyCamera(person(['shoot'], 'Cameraman + Director / DOP')), false); assert.equal(onlyCamera(person(['camera', 'content'], 'Cameraman + Editor')), false); assert.equal(isCameraWorker(person(['camera', 'content'], 'Cameraman + Editor')), true)
  assert.equal(onlyCamera(person(['camera'], 'Cameraman', { role: 'manager', access: ['manager', 'staff'] })), false); assert.equal(onlyCamera(person(['camera'], 'Cameraman', { access: ['staff', 'account_manager'] })), false)
})
test('the report counts done, on-time, late and returned work', () => {
  const now = Date.parse('2027-01-15T12:00:00+05:30')
  const report = personReport([task('a', { status: 'Complete', submittedAt: '2027-01-10T10:00:00+05:30', timers: [{ user: 'e', ms: 3_600_000 }] }), task('b', { status: 'In review', submittedAt: '2027-01-11T10:00:00+05:30', sentBack: 2 }), task('c'), task('d', { deadline: '2027-01-20' }), task('other', { assignees: ['x'] }), task('feb', { deadline: '2027-02-01' })], 'e', '2027-01', now)
  assert.deepEqual([report.given, report.done, report.open, report.late, report.onTime, report.timed, report.sentBack, report.ms], [4, 2, 2, 1, 1, 2, 2, 3_600_000])
})
test('a timer that was left running overnight is capped', () => assert.equal(runningTime({ startedAt: '2027-01-01T10:00:00Z' }, Date.parse('2027-01-03T10:00:00Z')), 36_000_000))
test('a combined task counts as the creatives in it', () => {
  const now = Date.parse('2027-01-15T12:00:00+05:30')
  const all = task('m', { quantity: 12, setOf: 1, sent: 7, kind: 'graphic', status: 'In progress', deadline: '2027-01-10' })
  let report = personReport([all], 'e', '2027-01', now)
  assert.deepEqual([report.given, report.done, report.open, report.late, report.kinds.graphic], [12, 7, 5, 5, 7])
  report = personReport([{ ...all, status: 'In review', submittedAt: '2027-01-09T10:00:00+05:30' }], 'e', '2027-01', now)
  assert.deepEqual([report.done, report.late, report.onTime, report.timed], [12, 0, 12, 12])
  assert.equal(unitsDone({ quantity: 4, setOf: 3, sent: 8, status: 'In progress' }), 2); assert.equal(filesNeeded({ quantity: 4, setOf: 3 }), 12)
})
test('a monthly deadline that has passed moves to the end of the month', () => { assert.equal(monthDue('2027-01', 10, '2027-01-02'), '2027-01-10'); assert.equal(monthDue('2027-01', 10, '2027-01-11'), '2027-01-31'); assert.equal(monthDue('2027-02', 31, '2027-02-01'), '2027-02-28') })
test('progress shows only what was sent, what is left and what is extra', () => {
  assert.equal(progressLabel({ quantity: 12, sent: 4, status: 'In progress' }), '4 of 12 done, 8 left'); assert.equal(progressLabel({ quantity: 12, sent: 27, status: 'In progress' }), '12 of 12 done, 15 extra')
  assert.equal(progressLabel({ quantity: 4, setOf: 3, sent: 7, status: 'In progress' }), '2 of 4 done, 2 left')
})
test('posts beyond what a task needs are extra, and a set is never cut', () => {
  assert.deepEqual(extraPosts([3, 3, 1, 1], 4), [false, false, true, true]); assert.deepEqual(extraPosts([1, 1, 1], 2), [false, false, true]); assert.deepEqual(extraPosts([1], 0), [true])
})
