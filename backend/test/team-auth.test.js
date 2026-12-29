import test from 'node:test'
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'
import { mountAuth } from '../src/auth.js'
import { User, Session } from '../src/db.js'
import { adminDecidesSpecialty } from '../../shared/workspace.js'

const routes = new Map()
const app = Object.fromEntries(['get', 'post', 'patch', 'delete', 'use'].map(method => [
  method, (path, ...handlers) => routes.set(method + ' ' + path, handlers.at(-1))
]))
mountAuth(app)
const admin = { id: 'a'.repeat(24), role: 'admin' }
const staff = { id: 'b'.repeat(24), role: 'staff' }
const newUser = { name: 'Test Editor', email: 'EDITOR@example.com', password: 'Example-test-123', specialty: 'Senior Video Editor', role: 'staff', active: true }

function response() {
  return { code: 200, status(code) { this.code = code; return this }, json(value) { this.data = value; return this },
    cookie() { this.sessionChanged = true; return this } }
}

test('only admin can create users, and custom specialty does not grant elevated permissions', async t => {
  const calls = []
  t.mock.method(User, 'create', async data => { calls.push(data); return { ...data, _id: staff.id } })
  const handler = routes.get('post /api/team')
  await assert.rejects(handler({ user: staff, body: newUser }, response()), { status: 403 })
  await assert.rejects(handler({ user: { role: 'manager' }, body: newUser }, response()), { status: 403 })
  await assert.rejects(handler({ user: admin, body: { ...newUser, role: 'admin' } }, response()))
  await assert.rejects(handler({ user: admin, body: { ...newUser, password: 'short' } }, response()))
  assert.equal(calls.length, 0)
  const res = response()
  await handler({ user: admin, body: newUser }, res)
  assert.equal(res.code, 201)
  assert.equal(res.data.role, 'staff')
  assert.equal(res.data.specialty, 'Senior Video Editor')
  assert.equal(res.data.email, 'editor@example.com')
  assert.equal(res.data.password, undefined)
  assert.equal(res.sessionChanged, undefined)
  assert.equal(await bcrypt.compare(newUser.password, calls[0].password), true)
})

test('duplicate accounts return conflict', async t => {
  t.mock.method(User, 'create', async () => { throw Object.assign(new Error('duplicate'), { code: 11000, keyPattern: { email: 1 } }) })
  await assert.rejects(routes.get('post /api/team')({ user: admin, body: newUser }, response()), { status: 409 })
})

test('admin can set arbitrary job title and suspend account; staff cannot modify team', async t => {
  let captured
  t.mock.method(User, 'findOneAndUpdate', async (filter, changes) => {
    captured = { filter, changes }
    return { _id: staff.id, ...changes }
  })
  let revoked
  t.mock.method(Session, 'deleteMany', async filter => { revoked = filter })
  const handler = routes.get('patch /api/team/:id')
  const body = { specialty: 'Social Media Lead', role: 'staff', active: false }
  await assert.rejects(handler({ user: staff, params: { id: staff.id }, body }, response()), { status: 403 })
  const res = response()
  await handler({ user: admin, params: { id: staff.id }, body }, res)
  assert.equal(captured.changes.specialty, body.specialty)
  assert.deepEqual(captured.filter.role, { $ne: 'admin' })
  assert.deepEqual(revoked, { user: staff.id })
  assert.equal(res.data.active, false)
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
