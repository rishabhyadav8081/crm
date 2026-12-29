import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarClientScope, calendarMemberProjects } from './content-calendar-scope.js'

const user = { id: 'u1', role: 'staff', active: true, specialty: 'Editor' }
const deps = (projects, clients) => ({ Project: { find: () => ({ select: () => ({ lean: async () => projects }) }) }, Client: { find: () => ({ select: () => ({ lean: async () => clients }) }) } })

test('active management sees existing client IDs', async () => { assert.deepEqual([...await calendarClientScope({ ...user, role: 'manager' }, deps([], [{ _id: 'c1' }, { _id: 'c2' }]))], ['c1', 'c2']) })
test('inactive or deleted user is rejected', async () => { await assert.rejects(() => calendarClientScope({ ...user, active: false }, deps([], []))); await assert.rejects(() => calendarClientScope({ ...user, deletedAt: new Date() }, deps([], []))) })
test('non-staff non-management has no scope', async () => { assert.deepEqual([...await calendarClientScope({ ...user, role: 'account_manager' }, deps([], [{ _id: 'c1' }]))], []) })
test('staff can choose any existing client, with or without a project', async () => { assert.deepEqual([...await calendarClientScope(user, deps([], [{ _id: 'c1' }, { _id: 'c2' }]))], ['c1', 'c2']) })
test('member projects are matched by assignment and rechecked', async () => { let query, projection; const mine = { _id: 'p1', workflow: [{ contributors: [{ assignee: 'u1' }] }] }; const Project = { find: q => { query = q; return { select: s => { projection = s; return { lean: async () => [mine, { _id: 'p2', editor: 'other' }] } } } } }; assert.deepEqual(await calendarMemberProjects(user, Project), [mine]); assert.deepEqual(query.$or, [{ producer: 'u1' }, { editor: 'u1' }, { reviewer: 'u1' }, { 'workflow.assignee': 'u1' }, { 'workflow.contributors.assignee': 'u1' }]); assert.equal(projection, 'client workflow producer editor reviewer') })
