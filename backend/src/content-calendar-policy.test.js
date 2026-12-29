import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { projectMember, canCreateCalendarItem, canReadCalendarItem, canEditCalendarItem, canMarkCalendarDestination } from './content-calendar-policy.js'

const editor = { id: 'editor', role: 'staff', specialty: 'Editor', active: true }
const designer = { id: 'designer', role: 'staff', specialty: 'Designer', active: true }
const social = { id: 'social', role: 'staff', specialty: 'Social Media Manager', active: true }
const admin = { id: 'admin', role: 'admin', active: true }
const project = { _id: 'project', editor: 'editor', workflow: [{ contributors: [{ assignee: 'designer' }] }] }
const item = { projectId: 'project', createdBy: 'editor', ready: true, socialManagerIds: ['social'] }

test('primary and workflow contributors are project members', () => { assert.ok(projectMember(editor, project)); assert.ok(projectMember(designer, project)) })
test('assigned production staff can create; unrelated staff cannot', () => { assert.ok(canCreateCalendarItem(editor, project)); assert.ok(canCreateCalendarItem(designer, project)); assert.equal(canCreateCalendarItem({ ...editor, id: 'other' }, project), false) })
test('creator may edit only while still assigned', () => { assert.ok(canEditCalendarItem(editor, item, project)); assert.equal(canEditCalendarItem(designer, item, project), false); assert.equal(canEditCalendarItem(editor, item, { _id: 'project' }), false) })
test('assigned social manager sees and marks only ready content', () => { assert.ok(canReadCalendarItem(social, item, project)); assert.ok(canMarkCalendarDestination(social, item, project)); assert.equal(canReadCalendarItem(social, { ...item, ready: false }, project), false); assert.equal(canMarkCalendarDestination(social, { ...item, ready: false }, project), false) })
test('unassigned or wrong-specialty staff cannot mark', () => { assert.equal(canMarkCalendarDestination({ ...social, id: 'other' }, item, project), false); assert.equal(canMarkCalendarDestination({ ...social, specialty: 'Editor' }, item, project), false) })
test('management may edit and mark ready, but not unready', () => { assert.ok(canEditCalendarItem(admin, item, project)); assert.ok(canMarkCalendarDestination(admin, item, project)); assert.equal(canMarkCalendarDestination(admin, { ...item, ready: false }, project), false) })
test('inactive users and mismatched or missing projects cannot access', () => { assert.equal(canReadCalendarItem({ ...admin, active: false }, item, project), false); assert.equal(canReadCalendarItem(editor, item, { ...project, _id: 'other' }), false); assert.equal(canCreateCalendarItem(admin, null), false); assert.equal(canMarkCalendarDestination(social, item, null), false) })
test('a client sees only their own ready content that has a date', () => { const mine = 'c'.repeat(24), other = 'd'.repeat(24), user = { id: 'x', role: 'client', active: true, client: mine }; const post = (changes = {}) => ({ createdBy: 'editor', ready: true, date: '2027-01-01', socialManagerIds: [], destinations: [{ clientId: mine }], ...changes }); assert.equal(canReadCalendarItem(user, post(), null), true); for (const changes of [{ ready: false }, { date: null }, { destinations: [{ clientId: other }] }, { destinations: [{ clientId: mine }, { clientId: other }] }]) assert.equal(canReadCalendarItem(user, post(changes), null), false); assert.equal(canReadCalendarItem({ ...user, client: '' }, post(), null), false); assert.equal(canEditCalendarItem(user, post(), null), false); assert.equal(canMarkCalendarDestination(user, post(), null), false) })
