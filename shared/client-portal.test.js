import assert from 'node:assert/strict'
import test from 'node:test'
import { requestStage } from './client-portal.js'
import { billStatus } from './workspace.js'

test('A client request shows the progress of its task', () => {
  assert.equal(requestStage({ status: 'Pending' }), 'Waiting for approval')
  assert.equal(requestStage({ status: 'Declined' }), 'Declined')
  assert.equal(requestStage({ status: 'Approved' }, { status: 'Assigned' }), 'Approved')
  assert.equal(requestStage({ status: 'Approved' }, { status: 'Blocked' }), 'On hold')
  assert.equal(requestStage({ status: 'Approved' }, { status: 'Complete' }), 'Complete')
  assert.equal(requestStage({ status: 'Approved' }), 'Closed')
})
test('A bill paid in full is never overdue', () => {
  const bill = { amount: 500, date: '2026-01-01', payments: [{ amount: 200 }] }
  assert.equal(billStatus(bill, '2026-02-01'), 'Overdue')
  assert.equal(billStatus(bill, '2025-12-01'), 'Partially paid')
  assert.equal(billStatus({ ...bill, payments: [{ amount: 200 }, { amount: 300 }] }, '2026-02-01'), 'Paid')
})
