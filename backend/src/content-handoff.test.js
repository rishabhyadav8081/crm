import test from 'node:test'
import assert from 'node:assert/strict'
import { handoffContent, releasesContent } from './content-handoff.js'
import { isContentMaker } from '../../shared/content-calendar.js'

const editor = { id: '4'.repeat(24), role: 'staff', specialty: 'Senior Video Editor' }
const files = [{ name: 'Offer - Edit - 1a2b3c4d - final_cut.mp4', url: 'https://drive.google.com/file/d/a/view' }, { name: 'cover.jpg', url: 'https://drive.google.com/file/d/b/view' }]
const project = (labels, step) => ({ _id: '3'.repeat(24), title: 'Diwali campaign', client: '1'.repeat(24), step, workflow: labels.map(label => ({ label })) })
const plan = ['Get description', 'Shoot', 'Edit', 'Manager review', 'Post']

test('only editors and designers count as content makers', () => {
  for (const title of ['Editor', 'Graphic Designer', 'Motion Artist']) assert.ok(isContentMaker(title))
  for (const title of ['Camera', 'Script Writer', 'Social Media Manager', 'Developer', 'Let admin decide']) assert.equal(isContentMaker(title), false)
})
test('files wait for a later review and are ready without one', () => {
  const [waiting] = handoffContent({ project: project(plan, 2), user: editor, body: {}, attachments: files.slice(0, 1) })
  assert.equal(waiting.title, 'Diwali campaign'); assert.equal(waiting.kind, 'video'); assert.equal(waiting.ready, false); assert.equal(waiting.awaitingApproval, true)
  const [ready] = handoffContent({ project: project(['Edit', 'Post'], 0), user: editor, body: {}, attachments: files.slice(0, 1) })
  assert.equal(ready.ready, true); assert.equal(ready.awaitingApproval, false)
})
test('several files become single posts or one set', () => {
  const base = { project: project(['Edit', 'Post'], 0), user: editor, attachments: files, part: 'Reel 1' }
  assert.deepEqual(handoffContent({ ...base, body: {} }).map(item => item.title), ['Diwali campaign - Reel 1 - final cut', 'Diwali campaign - Reel 1 - cover'])
  const set = handoffContent({ ...base, body: { contentBox: { send: true, isSet: true } } })
  assert.equal(set.length, 1); assert.equal(set[0].isSet, true); assert.equal(set[0].attachments.length, 2)
})
test('shoot files, other roles and opted-out files stay in the project', () => {
  const base = { project: project(plan, 2), user: editor, body: {}, attachments: files }
  assert.deepEqual(handoffContent({ ...base, project: project(plan, 1) }), [])
  assert.deepEqual(handoffContent({ ...base, user: { ...editor, specialty: 'Camera' } }), [])
  assert.deepEqual(handoffContent({ ...base, user: { ...editor, role: 'manager', specialty: 'Manager' } }), [])
  assert.equal(handoffContent({ ...base, user: { ...editor, role: 'manager', specialty: 'Video Editor + Manager', duties: ['content'] } }).length, 2)
  assert.deepEqual(handoffContent({ ...base, body: { contentBox: { send: false, isSet: false } } }), [])
  assert.deepEqual(handoffContent({ ...base, attachments: [] }), [])
})
test('content is released by the last review only', () => {
  assert.equal(releasesContent(project(plan, 3)), true)
  assert.equal(releasesContent(project(plan, 2)), false)
  assert.equal(releasesContent(project(['Edit', 'Internal review', 'Client approval', 'Post'], 1)), false)
  const legacy = { status: 'Manager review', workflow: [] }
  assert.equal(releasesContent(legacy), true); assert.equal(releasesContent({ ...legacy, status: 'Editing' }), false)
})
