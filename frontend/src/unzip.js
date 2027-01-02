// Opens a ZIP in the browser, so nothing has to be unpacked or uploaded first.
const types = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', pdf: 'application/pdf', mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' }
const view = async (file, start, end) => new DataView(await file.slice(Math.max(0, start), end).arrayBuffer())
const names = new Intl.Collator('en', { numeric: true, sensitivity: 'base' })
const broken = () => new Error('This ZIP is damaged or not finished. Make it again, or choose the files directly.')
export const isZip = file => /\.zip$/i.test(file.name)
// Files that computers add by themselves, such as .DS_Store.
export const isHidden = path => path.split('/').some(part => part.startsWith('.') || part === '__MACOSX') || /(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path)
export const byPath = (a, b) => names.compare(a.path, b.path)

// The list of files inside, in natural order: 2 comes before 10.
export async function readZip(file) {
  const tailStart = Math.max(0, file.size - 65_557), tail = await view(file, tailStart, file.size)
  let end = tail.byteLength - 22
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0) throw broken()
  const count = tail.getUint16(end + 10, true), size = tail.getUint32(end + 12, true), start = tail.getUint32(end + 16, true)
  if (count === 0xffff || size === 0xffffffff || start === 0xffffffff || file.size > 4_000_000_000) throw new Error('This ZIP is larger than 4 GB. Split it into smaller ZIPs.')
  if (start + size > file.size) throw broken()
  const list = await view(file, start, start + size), entries = []
  for (let at = 0, index = 0; index < count; index++) {
    if (at + 46 > list.byteLength || list.getUint32(at, true) !== 0x02014b50) throw broken()
    const nameLength = list.getUint16(at + 28, true)
    const path = new TextDecoder().decode(new Uint8Array(list.buffer, at + 46, nameLength)).replaceAll('\\', '/')
    const entry = { path, flags: list.getUint16(at + 8, true), method: list.getUint16(at + 10, true), packed: list.getUint32(at + 20, true), size: list.getUint32(at + 24, true), offset: list.getUint32(at + 42, true) }
    if (!path.endsWith('/') && !isHidden(path) && entry.size) entries.push(entry)
    at += 46 + nameLength + list.getUint16(at + 30, true) + list.getUint16(at + 32, true)
  }
  return entries.sort(byPath)
}
// One file from the ZIP, ready to preview and upload.
export async function unpack(file, entry) {
  const name = entry.path.split('/').pop()
  if (entry.flags & 1) throw new Error('This ZIP has a password. Make one without a password.')
  if (![0, 8].includes(entry.method)) throw new Error(name + ' is packed in a way this page cannot open. Make the ZIP again with your computer’s normal Compress option.')
  const head = await view(file, entry.offset, entry.offset + 30)
  if (head.byteLength < 30 || head.getUint32(0, true) !== 0x04034b50) throw broken()
  const start = entry.offset + 30 + head.getUint16(26, true) + head.getUint16(28, true)
  const packed = file.slice(start, start + entry.packed)
  let blob = packed
  if (entry.method === 8) {
    try { blob = await new Response(packed.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob() } catch { throw broken() }
  }
  if (blob.size !== entry.size) throw broken()
  return new File([blob], name.slice(-255), { type: types[name.toLowerCase().split('.').pop()] || 'application/octet-stream' })
}
