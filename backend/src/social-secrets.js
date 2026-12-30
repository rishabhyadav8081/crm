import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// Sign-ins to social accounts are saved encrypted. The key stays on the server and never reaches the database.
// Without SOCIAL_KEY, the key comes from a secret that already exists there. If that secret changes, accounts must be connected again.
const keyFor = purpose => {
  const secret = process.env.SOCIAL_KEY || process.env.DRIVE_CLIENT_SECRET || process.env.MONGODB_URI
  if (!secret) throw new Error('Set SOCIAL_KEY.')
  return createHash('sha256').update('bih-crm:' + purpose + ':' + secret).digest()
}
export function seal(value) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', keyFor('accounts'), iv)
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}
// Returns null when the key has changed or the value was altered.
export function unseal(text) {
  try {
    const bytes = Buffer.from(text, 'base64')
    const cipher = createDecipheriv('aes-256-gcm', keyFor('accounts'), bytes.subarray(0, 12))
    cipher.setAuthTag(bytes.subarray(12, 28))
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'))
  } catch { return null }
}
const signature = body => createHmac('sha256', keyFor('media')).update(body).digest('base64url')
export function signMedia(value, hours = 6) {
  const body = Buffer.from(JSON.stringify({ ...value, e: Date.now() + hours * 3600_000 })).toString('base64url')
  return body + '.' + signature(body)
}
export function openMedia(token) {
  const [body, sent = ''] = String(token).split('.')
  const expected = Buffer.from(signature(body)), given = Buffer.from(sent)
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null
  try { const value = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); return value.e > Date.now() ? value : null } catch { return null }
}
