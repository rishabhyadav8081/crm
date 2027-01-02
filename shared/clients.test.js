import test from 'node:test'
import assert from 'node:assert/strict'
import { billDate, dayLabel, dueBills, nextBill, usernameFor } from './clients.js'

const profile = { auto: true, monthly: true, billDay: 5, autoFrom: '2027-01-02' }
test('the last day works in every month', () => assert.deepEqual([billDate('2027-02', 31), billDate('2028-02', 31), billDate('2027-04', 31), billDate('2027-04', 5)], ['2027-02-28', '2028-02-29', '2027-04-30', '2027-04-05']))
test('a bill is due from its date, once, and never for a date before it was turned on', () => {
  assert.deepEqual(dueBills(profile, '2027-01-04'), [])
  assert.deepEqual(dueBills(profile, '2027-01-05').map(bill => bill.date), ['2027-01-05'])
  assert.deepEqual(dueBills({ ...profile, lastAuto: '2027-01' }, '2027-01-20'), [])
  assert.deepEqual(dueBills({ ...profile, autoFrom: '2027-01-10' }, '2027-01-20'), [])
  assert.deepEqual(dueBills({ ...profile, monthly: false }, '2027-01-20'), [])
})
test('a month the server missed is billed late with its own date', () => assert.deepEqual(dueBills({ ...profile, billDay: 31 }, '2027-02-01').map(bill => bill.date), ['2027-01-31']))
test('the next bill is shown', () => {
  assert.equal(nextBill(profile, '2027-01-02'), '2027-01-05'); assert.equal(nextBill({ ...profile, lastAuto: '2027-01' }, '2027-01-05'), '2027-02-05')
  assert.equal(nextBill({ ...profile, autoFrom: '2027-01-10' }, '2027-01-10'), '2027-02-05'); assert.equal(nextBill({ ...profile, auto: false }, '2027-01-02'), '')
})
test('usernames are short, readable and unique', () => {
  assert.equal(usernameFor('BBD Times Square', new Set()), 'bbd.times.square'); assert.equal(usernameFor('BBD Times Square', new Set(['bbd.times.square'])), 'bbd.times.square2')
  assert.equal(usernameFor('ओमैक्स', new Set()), 'client'); assert.match(usernameFor('A & B (India) Pvt. Ltd. Long Company Name', new Set()), /^[a-z0-9][a-z0-9._-]{2,29}$/); assert.equal(usernameFor('X1', new Set()), 'x10')
  assert.deepEqual([1, 2, 3, 11, 22, 31].map(dayLabel), ['1st', '2nd', '3rd', '11th', '22nd', 'Last day of the month'])
})
