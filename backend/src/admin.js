import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { User } from './db.js'

export async function ensureAdmin() {
  const email = z.email().parse(process.env.ADMIN_EMAIL?.trim().toLowerCase())
  const current = await User.findOne({ email }).select('role active')
  if (current?.role === 'admin' && current.active) return
  if (current) throw new Error('ADMIN_EMAIL already belongs to an account that cannot be bootstrapped.')

  const name = z.string().trim().min(2).max(80).parse(process.env.ADMIN_NAME || 'Workspace Admin')
  const password = process.env.ADMIN_PASSWORD || ''
  if (!password.trim() || Buffer.byteLength(password) > 72) {
    throw new Error('Set ADMIN_PASSWORD in backend/.env to a nonblank value of at most 72 bytes.')
  }
  try {
    await User.create({ email, name, password: await bcrypt.hash(password, 12), role: 'admin', active: true })
    console.log('Administrator created.')
  } catch (error) {
    if (error.code !== 11000 || !await User.exists({ email, role: 'admin', active: true })) throw error
  }
}
