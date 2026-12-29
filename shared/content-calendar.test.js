import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { previewType, postingSummary, destinationKey, hasDuplicateDestinations, updatePostingStatus } from './content-calendar.js'

const one = { clientId: 'c1', platform: 'Instagram', status: 'pending' }
const two = { clientId: 'c1', platform: 'YouTube', status: 'pending' }
const three = { clientId: 'c2', platform: 'Instagram', status: 'pending' }
const before = [one, two, three]
const stamp = '2026-12-26T10:00:00.000Z'
const after = updatePostingStatus(before, one, 'posted', 'smm', stamp, true)

test('empty has no destinations', () => assert.deepEqual(postingSummary([]), { total: 0, posted: 0, remaining: 0, status: 'unplanned' }))
test('one posted is partial and others stay pending', () => assert.deepEqual(postingSummary(after), { total: 3, posted: 1, remaining: 2, status: 'partial' }))
test('update does not mutate the original', () => assert.equal(before[0].status, 'pending'))
test('posting adds audit data', () => assert.deepEqual(after[0].history, [{ status: 'posted', actorId: 'smm', at: stamp }]))
test('same platform on another client is separate', () => assert.notEqual(destinationKey(one), destinationKey(three)))
test('duplicate client/platform is case insensitive', () => assert.equal(hasDuplicateDestinations([one, { ...one, platform: ' instagram ' }]), true))
test('posting requires ready content', () => assert.throws(() => updatePostingStatus(before, one, 'posted', 'smm', stamp, false), /not ready/))
test('ambiguous destination is rejected', () => assert.throws(() => updatePostingStatus([one, one], one, 'posted', 'smm', stamp, true), /unique/))
test('invalid state is rejected', () => assert.throws(() => updatePostingStatus(before, one, 'done', 'smm', stamp, true), /Invalid/))
test('correction appends history', () => assert.equal(updatePostingStatus(after, one, 'pending', 'smm', stamp, true)[0].history.length, 2))
test('repeat mark does not append history', () => assert.equal(updatePostingStatus(after, one, 'posted', 'smm', stamp, true)[0].history.length, 1))
import { monthlyClientProgress } from './content-calendar.js'
const reuse = { date: '2027-01-10', kind: 'video', ready: true, destinations: [{ ...one, status: 'posted' }, two, { ...three, status: 'posted' }] }
const graphic = { date: '2027-01-15', kind: 'graphic', ready: false, destinations: [one] }
test('monthly progress counts once per client and requires all its platforms posted', () => { const result = monthlyClientProgress([reuse, graphic, { ...reuse, date: '2027-02-01' }], 'c1', '2027-01', { video: 2, graphic: 1 }); assert.deepEqual(result.video, { target: 2, scheduled: 1, ready: 1, posted: 0, remainingToTarget: 2 }); assert.deepEqual(result.graphic, { target: 1, scheduled: 1, ready: 0, posted: 0, remainingToTarget: 1 }) })
test('reused content progress is independent for each client', () => { const result = monthlyClientProgress([reuse], 'c2', '2027-01', { video: 2, graphic: 0 }); assert.deepEqual(result.video, { target: 2, scheduled: 1, ready: 1, posted: 1, remainingToTarget: 1 }) })
test('monthly progress rejects malformed targets and months', () => { assert.throws(() => monthlyClientProgress([], 'c1', '2027-13', { video: 1, graphic: 1 })); assert.throws(() => monthlyClientProgress([], 'c1', '2027-01', { video: -1, graphic: 1 })) })

test('previews are limited to formats a browser can show', () => {
    assert.deepEqual(['a.JPG', 'reel.final.mp4', 'x.mov', 'b.pdf', 'song.mp3'].map(previewType), ['image', 'video', 'video', 'pdf', 'audio'])
    for (const name of ['page.html', 'logo.svg', 'design.psd', 'noextension', '']) assert.equal(previewType(name), 'other')
})
