import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { CalendarItem, MonthlyTarget, calendarItemSchema, monthlyTargetSchema } from './content-calendar-model.js'

const client = '111111111111111111111111'
const other = '222222222222222222222222'
const project = '333333333333333333333333'
const actor = '444444444444444444444444'
const drive = 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz01234/view'
const make = overrides => new CalendarItem({ title: 'Post', date: '2028-02-29', kind: 'video', projectId: project, createdBy: actor, destinations: [{ clientId: client, platform: 'Instagram' }], ...overrides })
const error = item => item.validateSync()

test('planned item validates without a file', () => assert.equal(error(make()), undefined))
test('invalid calendar day is rejected', () => assert.ok(error(make({ date: '2027-02-29' })).errors.date))
test('no destinations is rejected', () => assert.ok(error(make({ destinations: [] })).errors.destinations))
test('duplicate client/platform is rejected case-insensitively', () => assert.ok(error(make({ destinations: [{ clientId: client, platform: 'Instagram' }, { clientId: client, platform: 'instagram' }] })).errors.destinations))
test('same platform for distinct clients is allowed', () => assert.equal(error(make({ destinations: [{ clientId: client, platform: 'Instagram' }, { clientId: other, platform: 'Instagram' }] })), undefined))
test('ready requires an attachment', () => assert.ok(error(make({ ready: true })).errors.ready))
test('untrusted attachment link is rejected', () => assert.ok(error(make({ ready: true, attachments: [{ name: 'file', url: 'https://example.com/file' }] }))))
test('posted before ready is rejected', () => assert.ok(error(make({ destinations: [{ clientId: client, platform: 'Instagram', status: 'posted' }] })).errors.destinations))
test('ready item can contain a Drive file and posted destination', () => assert.equal(error(make({ ready: true, attachments: [{ name: 'file', url: drive }], destinations: [{ clientId: client, platform: 'Instagram', status: 'posted', history: [{ status: 'posted', actorId: actor, at: new Date() }] }] })), undefined))
test('target accepts non-negative integers and a valid month', () => assert.equal(error(new MonthlyTarget({ clientId: client, month: '2027-01', video: 10, graphic: 12 })), undefined))
test('target rejects invalid month and fractional or negative counts', () => { const invalid = error(new MonthlyTarget({ clientId: client, month: '2027-13', video: 1.5, graphic: -1 })); assert.ok(invalid.errors.month && invalid.errors.video && invalid.errors.graphic) })
test('models declare optimistic concurrency and target uniqueness', () => { assert.equal(calendarItemSchema.options.optimisticConcurrency, true); assert.equal(monthlyTargetSchema.options.optimisticConcurrency, true); assert.ok(monthlyTargetSchema.indexes().some(([keys, options]) => keys.clientId === 1 && keys.month === 1 && options.unique)) })
test('content without a date needs a client, and a date needs a platform', () => { assert.equal(error(make({ date: null, destinations: [], clientId: client })), undefined); assert.ok(error(make({ date: null, destinations: [] })).errors.destinations); assert.ok(error(make({ destinations: [], clientId: client })).errors.destinations) })
