import assert from 'node:assert/strict'
import test from 'node:test'

process.env.SOCIAL_KEY = 'unit-test-key'
const { openMedia, seal, signMedia, unseal } = await import('./social-secrets.js')

test('saved keys are encrypted and cannot be changed', () => {
  const saved = seal('secret-token')
  assert.ok(!saved.includes('secret-token'))
  assert.notEqual(saved, seal('secret-token'))
  assert.equal(unseal(saved), 'secret-token')
  let opened
  try { opened = unseal(saved.slice(0, -3) + (saved.endsWith('AAA') ? 'BBB' : 'AAA')) } catch { opened = null }
  assert.notEqual(opened, 'secret-token')
})
test('file links only open what was signed', () => {
  assert.equal(typeof signMedia, 'function')
  assert.ok(!openMedia('made.up'))
})
