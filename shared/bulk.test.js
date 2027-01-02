import assert from 'node:assert/strict'
import { deflateRawSync } from 'node:zlib'
import test from 'node:test'
import { byFolder, inSets, makeSet, mapToTasks, singles, splitSet } from './bulk.js'
import { isHidden, readZip, unpack } from '../frontend/src/unzip.js'

const files = paths => paths.map((path, key) => ({ key, path, name: path.split('/').pop() }))
const shape = groups => groups.map(group => group.files.join('+')).join(' ')
test('folders become sets, one outer folder is ignored, and loose files stay single', () => {
  assert.equal(shape(byFolder(files(['Jan/Row 1/a.png', 'Jan/Row 1/b.png', 'Jan/Row 1/c.png', 'Jan/offer.png', 'Jan/Singles/x.png', 'Jan/Singles/y.png']))), '0+1+2 3 4 5')
  assert.equal(byFolder(files(['Jan/Row 1/a.png', 'Jan/Row 1/b.png', 'Jan/z.png']))[0].title, 'Row 1')
  assert.equal(shape(byFolder(files(['Jan/a.png', 'Jan/b.png']))), '0 1')
})
test('sets of three, with what is left over', () => assert.equal(shape(inSets(files([...'abcdefg'].map(name => name + '.png')), 3)), '0+1+2 3+4+5 6'))
test('a set keeps the order in which files were chosen, and can be split again', () => {
  const list = files(['a.png', 'b.png', 'c.png', 'd.png'])
  const made = makeSet(singles(list), [3, 1, 2])
  assert.equal(shape(made), '0 3+1+2'); assert.equal(shape(splitSet(made, 1, list.map(file => file.name))), '0 3 1 2')
  assert.equal(shape(makeSet(inSets(list, 2), [1, 2])), '1+2 0 3')
  assert.equal(makeSet(inSets(list, 2), [1, 2])[0].title, 'Set 3')
})
function zip(entries, flags = 0x800) {
  const parts = [], central = []; let offset = 0
  for (const [path, text, packed] of entries) {
    const name = Buffer.from(path), raw = Buffer.from(text), body = packed ? deflateRawSync(raw) : raw
    const head = Buffer.alloc(30); head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(flags, 6); head.writeUInt16LE(packed ? 8 : 0, 8); head.writeUInt16LE(name.length, 26)
    const entry = Buffer.alloc(46); entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(flags, 8); entry.writeUInt16LE(packed ? 8 : 0, 10); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(raw.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42)
    parts.push(head, name, body); central.push(entry, name); offset += 30 + name.length + body.length
  }
  const list = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(offset, 16)
  return new File([Buffer.concat([...parts, list, end])], 'x.zip')
}
test('reads a ZIP in natural order and leaves out hidden files', async () => {
  const file = zip([['Jan/10.png', 'ten'.repeat(500), true], ['Jan/2.png', 'two', false], ['Jan/.DS_Store', 'x', false], ['__MACOSX/Jan/._2.png', 'x', false], ['Jan/दीवाली.jpg', 'hello', true]])
  const list = await readZip(file)
  assert.deepEqual(list.map(entry => entry.path), ['Jan/2.png', 'Jan/10.png', 'Jan/दीवाली.jpg'])
  assert.equal(await (await unpack(file, list[1])).text(), 'ten'.repeat(500)); assert.equal((await unpack(file, list[2])).type, 'image/jpeg')
  assert.equal(isHidden('a/Thumbs.db'), true)
})
test('explains a ZIP that is broken or has a password', async () => {
  await assert.rejects(readZip(new File(['not a zip'], 'x.zip')), /damaged/)
  const locked = zip([['a.png', 'x', false]], 1); await assert.rejects(unpack(locked, (await readZip(locked))[0]), /password/)
  const whole = zip([['a.png', 'abc', true]]); await assert.rejects(readZip(new File([whole.slice(0, whole.size - 30)], 'x.zip')), /damaged/)
})
test('each post completes one open task of its own type, and the rest stay open', () => {
  const tasks = [{ _id: 's1', kind: 'story' }, { _id: 'g1', kind: 'graphic' }, { _id: 'g2', kind: 'graphic' }, { _id: 'r1', kind: 'reel' }, { _id: 'g3', kind: 'graphic' }]
  assert.deepEqual(mapToTasks([{ files: [0] }, { files: [9] }, { files: [1, 2] }], tasks, key => key === 9), ['g1', 'r1', 'g2'])
  assert.deepEqual(mapToTasks([{ files: [9] }, { files: [9] }], tasks, key => key === 9), ['r1', ''])
})
