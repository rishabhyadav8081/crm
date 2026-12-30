import assert from 'node:assert/strict'
import test from 'node:test'
import { postProblem, postTime, profileLink, textLength } from './social.js'

const picture = { name: 'a.jpg', type: 'image/jpeg', size: 1000 }, video = { name: 'a.mp4', type: 'video/mp4', size: 1000 }

test('profile links accept usernames and refuse other sites', () => {
  assert.match(profileLink('Instagram', '@omega.homes'), /^https:\/\/www\.instagram\.com\/omega\.homes/)
  assert.equal(profileLink('Instagram', ''), '')
  assert.equal(profileLink('Instagram', 'https://example.com/omega'), null)
  assert.equal(profileLink('X', 'javascript:alert(1)'), null)
})
test('posting times are Indian times', () => assert.equal(postTime('2026-12-31', '18:30').toISOString(), '2026-12-31T13:00:00.000Z'))
test('X counts every link as 23 characters', () => assert.equal(textLength('X', 'https://example.com/a/very/long/address/that/goes/on'), 23))
test('each platform explains what it cannot post', () => {
  const post = (platform, files, text = 'Hello', type = 'post') => postProblem(platform, { files, title: 'Title', text, type })
  assert.ok(!post('Instagram', [picture, video]))
  assert.match(post('YouTube', [picture]), /video/i)
  assert.match(post('X', [picture], 'x'.repeat(281)), /280/)
  assert.ok(post('Facebook', [picture, video]))
  assert.ok(post('Instagram', Array(11).fill(picture)))
})
