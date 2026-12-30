import test from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { mountAuth } from '../src/auth.js'
import { mountPeople } from '../src/people.js'
import { JobRole, User, Session } from '../src/db.js'
import { accountsAccess, addsExpenses, adminDecidesSpecialty, management } from '../../shared/workspace.js'
import { isContentMaker, isSocialManager } from '../../shared/content-calendar.js'

const routes = new Map()
const app = Object.fromEntries(['get', 'post', 'patch', 'delete', 'use'].map(method => [
  method, (path, ...handlers) => routes.set(method + ' ' + path, handlers.at(-1))
]))
mountAuth(app)
mountPeople(app)
const admin = { id: 'a'.repeat(24), role: 'admin' }
const staff = { id: 'b'.repeat(24), role: 'staff' }
const newUser = { name: 'Test Editor', email: 'EDITOR@example.com', password: 'Example-test-123', specialty: 'Senior Video Editor', role: 'staff', active: true }

function response() {
  return { code: 200, status(code) { this.code = code; return this }, json(value) { this.data = value; return this },
    cookie() { this.sessionChanged = true; return this } }
}

const editorRole = { _id: 'c'.repeat(24), name: 'Reel Artist', access: 'staff', duty: 'content' }
const hr = { id: 'd'.repeat(24), role: 'hr' }
const person = { name: newUser.name, email: newUser.email, password: newUser.password, jobRoles: [editorRole._id] }
const roleQuery = (...list) => () => ({ lean: async () => list })

test('admin and HR can create users, and the role decides the access', async t => {
  const calls = []
  t.mock.method(User, 'create', async data => { calls.push(data); return { ...data, _id: staff.id } })
  const find = t.mock.method(JobRole, 'find', roleQuery(editorRole))
  const handler = routes.get('post /api/people/users')
  await assert.rejects(handler({ user: admin, body: { ...person, role: 'admin' } }, response()))
  await assert.rejects(handler({ user: admin, body: { ...person, password: 'short' } }, response()))
  const res = response()
  await handler({ user: hr, body: person }, res)
  assert.equal(res.code, 201); assert.equal(res.data.role, 'staff'); assert.equal(res.data.specialty, 'Reel Artist')
  assert.deepEqual(calls[0].duties, ['content']); assert.equal(res.data.email, 'editor@example.com')
  assert.equal(res.data.password, undefined); assert.equal(res.sessionChanged, undefined)
  assert.equal(await bcrypt.compare(newUser.password, calls[0].password), true)
  for (const access of ['hr', 'account_manager']) {
    find.mock.mockImplementation(roleQuery({ ...editorRole, access }))
    await assert.rejects(handler({ user: hr, body: person }, response()), { status: 403 })
  }
  assert.equal(calls.length, 1)
})

test('several roles combine, and a client role stands alone', async t => {
  let saved
  t.mock.method(User, 'create', async data => { saved = data; return { ...data, _id: staff.id } })
  const make = (letter, name, access, duty = 'general') => ({ _id: letter.repeat(24), name, access, duty })
  const editor = make('1', 'Video Editor', 'staff', 'content'), smm = make('2', 'SMM', 'staff', 'social'), tech = make('5', 'Tech', 'staff')
  const manager = make('3', 'Manager', 'manager'), accounts = make('4', 'Accounts', 'account_manager'), client = make('6', 'Client', 'client')
  const find = t.mock.method(JobRole, 'find', roleQuery())
  const create = async list => {
    find.mock.mockImplementation(roleQuery(...list))
    await routes.get('post /api/people/users')({ user: admin, body: { ...person, jobRoles: list.map(role => role._id) } }, response())
    return saved
  }
  const both = await create([accounts, manager])
  assert.equal(both.role, 'manager'); assert.equal(accountsAccess(both), true); assert.equal(management(both), true); assert.equal(addsExpenses(both), false)
  const all = await create([editor, smm, manager, tech])
  assert.equal(all.specialty, 'Video Editor + SMM + Manager + Tech'); assert.deepEqual(all.duties, ['content', 'social']); assert.equal(isSocialManager(all) && isContentMaker(all), true)
  assert.equal(accountsAccess(all), false); assert.equal(addsExpenses(all), true)
  const only = await create([accounts])
  assert.equal(accountsAccess(only), true); assert.equal(management(only), false)
  await assert.rejects(create([client, manager]), { status: 422 })
})

test('only admin and HR can open user management', () => {
  const gate = routes.get('use /api/people')
  for (const role of ['staff', 'manager', 'account_manager', 'client']) assert.throws(() => gate({ user: { role } }, {}, () => {}), { status: 403 })
  let passed = 0
  for (const role of ['admin', 'hr']) gate({ user: { role } }, {}, () => { passed++ })
  assert.equal(passed, 2)
})

test('duplicate accounts return conflict', async t => {
  t.mock.method(JobRole, 'find', roleQuery(editorRole))
  t.mock.method(User, 'create', async () => { throw Object.assign(new Error('duplicate'), { code: 11000, keyPattern: { email: 1 } }) })
  await assert.rejects(routes.get('post /api/people/users')({ user: admin, body: person }, response()), { status: 409 })
})

test('HR cannot change an administrator, HR or themselves, and suspending ends sessions', async t => {
  let current = { role: 'staff' }
  t.mock.method(User, 'findOne', async () => current)
  t.mock.method(User, 'findOneAndUpdate', async (_filter, { $set }) => ({ _id: staff.id, role: current.role, ...$set }))
  let revoked
  t.mock.method(Session, 'deleteMany', async filter => { revoked = filter })
  const handler = routes.get('patch /api/people/users/:id')
  const body = { name: 'Test Editor', active: false }
  for (const role of ['admin', 'hr', 'account_manager']) {
    current = { role }
    await assert.rejects(handler({ user: hr, params: { id: staff.id }, body }, response()))
  }
  current = { role: 'manager', access: ['manager', 'account_manager'] }
  await assert.rejects(handler({ user: hr, params: { id: staff.id }, body }, response()), { status: 403 })
  current = { role: 'staff' }
  await assert.rejects(handler({ user: hr, params: { id: hr.id }, body }, response()), { status: 403 })
  await handler({ user: hr, params: { id: staff.id }, body }, response())
  assert.deepEqual(revoked, { user: staff.id })
})

test('client accounts can only open their own calendar and profile', async t => {
  t.mock.method(Session, 'findOne', async () => ({ user: staff.id }))
  t.mock.method(User, 'findById', async () => ({ id: staff.id, role: 'client', active: true }))
  const gate = routes.get('use /api')
  const open = async (method, path) => { let ok = false; await gate({ method, path, get: () => 'bih_session=' + 'a'.repeat(64) }, {}, () => { ok = true }); return ok }
  for (const [method, path] of [['GET', '/me'], ['GET', '/content-calendar'], ['GET', '/content-calendar/' + 'e'.repeat(24) + '/files/0/view'], ['PATCH', '/me/password'], ['POST', '/logout']]) assert.equal(await open(method, path), true)
  for (const [method, path] of [['GET', '/workspace'], ['GET', '/team'], ['GET', '/tasks'], ['GET', '/alerts'], ['GET', '/people'], ['GET', '/budget/2026-12'], ['GET', '/content-calendar/source/task/' + 'e'.repeat(24)], ['POST', '/content-calendar/box'], ['POST', '/alerts'], ['GET', '/anything-new']]) {
    await assert.rejects(open(method, path), { status: 403 })
  }
})

test('public registration supports admin-decides, maps legacy Other, and cannot grant admin role', async t => {
  let captured
  t.mock.method(User, 'create', async data => { captured = data; return { ...data, _id: staff.id, id: staff.id } })
  t.mock.method(Session, 'create', async () => ({}))
  const handler = routes.get('post /api/register')
  const body = { ...newUser, role: 'admin', specialty: 'Other' }
  await handler({ body }, response())
  assert.equal(captured.specialty, adminDecidesSpecialty)
  assert.equal(captured.role, 'staff')
  await handler({ body: { ...body, specialty: adminDecidesSpecialty } }, response())
  assert.equal(captured.specialty, adminDecidesSpecialty)
  await assert.rejects(handler({ body: { ...body, specialty: 'Custom title' } }, response()))
  // This title opens client content, so sign-up cannot grant it.
  await handler({ body: { ...body, specialty: 'Social Media Manager' } }, response())
  assert.equal(captured.specialty, adminDecidesSpecialty)
})

test('self profile edit cannot overwrite admin-assigned specialty or role', async t => {
  let captured
  t.mock.method(User, 'findOneAndUpdate', async (_filter, changes) => {
    captured = changes
    return { ...changes, specialty: 'Script Writer', role: 'staff' }
  })
  const res = response()
  await routes.get('patch /api/me')({ user: staff, body: { name: 'Test User', phone: '', bio: '', specialty: 'Admin', role: 'admin' } }, res)
  assert.equal(captured.specialty, undefined)
  assert.equal(captured.role, undefined)
  assert.equal(res.data.specialty, 'Script Writer')
})
