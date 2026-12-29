import { rateLimit } from 'express-rate-limit'
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { specialties, specialtyLabel } from '../../shared/workspace.js'
import { Session, User } from './db.js'
import { administrator, management, must } from './access.js'
import { isSocialManager } from '../../shared/content-calendar.js'

const production = process.env.NODE_ENV === 'production'
const sessionAge = 7 * 24 * 60 * 60 * 1000
const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' }
const smtp = process.env.SMTP_URL && process.env.MAIL_FROM
  ? nodemailer.createTransport(process.env.SMTP_URL) : null
const tokenHash = value => createHash('sha256').update(value).digest('hex')
const passwordInput = z.string()
  .refine(value => value.trim().length > 0, 'Enter a password.')
  .refine(value => Buffer.byteLength(value) <= 72, 'Password must be at most 72 bytes.')
const credentials = z.object({
  email: z.email().max(254).transform(email => email.toLowerCase()),
  password: passwordInput
})
const publicPerson = ({ _id, name, specialty, avatarVersion }) => ({ _id, name, specialty: specialtyLabel(specialty), avatarVersion })
const editableRole = z.enum(['manager', 'staff', 'account_manager'])
const customSpecialty = z.string().trim().min(1).max(80).transform(specialtyLabel)
const safeUser = user => ({
  ...publicPerson(user), email: user.email, role: user.role, active: user.active,
  phone: user.phone, bio: user.bio
})
const id = z.string().regex(/^[a-f\d]{24}$/)

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' }
})

async function startSession(res, user, status = 200) {
  const token = randomBytes(32).toString('hex')
  await Session.create({ token: tokenHash(token), user: user.id, expires: new Date(Date.now() + sessionAge) })
  res.status(status).cookie('bih_session', token, { ...cookie, maxAge: sessionAge }).json(safeUser(user))
}

export function mountAuth(app) {
  app.post('/api/register', authLimit, async (req, res) => {
    const data = credentials.extend({
      name: z.string().trim().min(2).max(80), // This job title opens all ready client content, so only an administrator can grant it.
      specialty: z.enum([...specialties, 'Other']).transform(value => specialtyLabel(isSocialManager(value) ? '' : value))
    }).parse(req.body)
    const user = await User.create({ ...data, role: 'staff', active: true, password: await bcrypt.hash(data.password, 12) })
    if (smtp) {
      try {
        await smtp.sendMail({
          from: process.env.MAIL_FROM, to: user.email, subject: 'Brands in House CRM registration',
          text: 'Your Brands in House CRM account is ready. You can sign in with your email and password.'
        })
      } catch (error) {
        console.error('Registration email failed', error.code || error.name)
      }
    }
    await startSession(res, user, 201)
  })
  app.post('/api/login', authLimit, async (req, res) => {
    const { email, password } = credentials.parse(req.body)
    const user = await User.findOne({ email }).select('+password')
    const valid = await bcrypt.compare(password, user?.password ||
      '$2a$12$C6UzMDM.H6dfI/f/IKcEe.2Zwtv0fcjsYx1cujYZG/etYG0o4nP3K')
    must(user && valid, 401, 'Email or password is incorrect.')
    must(user.active && !user.deletedAt, 403, 'This account no longer has workspace access.')
    await startSession(res, user)
  })
  app.use('/api', async (req, _res, next) => {
    const token = req.get('cookie')?.match(/(?:^|;\s*)bih_session=([a-f\d]{64})(?:;|$)/)?.[1]
    must(token, 401, 'Sign in to continue.')
    req.session = await Session.findOne({ token: tokenHash(token), expires: { $gt: new Date() } })
    req.user = req.session && await User.findById(req.session.user)
    must(req.user?.active && !req.user.deletedAt, 401, 'Sign in with an active account to continue.')
    next()
  })
  app.get('/api/me', (req, res) => res.json(safeUser(req.user)))
  app.patch('/api/me', async (req, res) => {
    const { avatar, ...changes } = z.object({
      name: z.string().trim().min(2).max(80),
      phone: z.string().trim().max(30),
      bio: z.string().trim().max(500),
      avatar: z.string().max(275000).regex(/^(?:[A-Za-z0-9+/]+={0,2})?$/).optional()
    }).parse(req.body)
    if (avatar !== undefined) {
      const bytes = Buffer.from(avatar, 'base64')
      must(!avatar || (bytes.length <= 200 * 1024 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255),
        422, 'Use a JPEG photo under 200 KB.')
      changes.avatar = avatar ? bytes : null
      changes.avatarVersion = avatar ? randomBytes(8).toString('hex') : null
    }
    const user = await User.findOneAndUpdate({ _id: req.user.id, active: true }, changes, { new: true })
    must(user, 404, 'Active account not found.')
    res.json(safeUser(user))
  })
  app.patch('/api/me/password', authLimit, async (req, res) => {
    const { currentPassword, newPassword, confirmPassword } = z.object({
      currentPassword: passwordInput,
      newPassword: passwordInput.refine(value => value.length >= 8, 'Use at least 8 characters.'),
      confirmPassword: passwordInput
    }).parse(req.body)
    must(newPassword === confirmPassword, 422, 'New passwords do not match.')
    must(newPassword !== currentPassword, 422, 'Choose a different password.')
    const user = await User.findOne({ _id: req.user.id, active: true, deletedAt: null }).select('+password')
    must(user?.password && await bcrypt.compare(currentPassword, user.password), 400, 'Current password is incorrect.')
    const hash = await bcrypt.hash(newPassword, 12)
    // Only change this account if its password has not changed since verification.
    const result = await User.updateOne(
      { _id: user.id, password: user.password, active: true, deletedAt: null },
      { $set: { password: hash } }
    )
    must(result.modifiedCount === 1, 409, 'Password or account changed. Sign in again and retry.')
    await Session.deleteMany({ user: user.id, _id: { $ne: req.session.id } })
    res.json({ ok: true })
  })
  app.get('/api/team/:id/avatar', async (req, res) => {
    const person = await User.findOne({ _id: id.parse(req.params.id), deletedAt: null, active: true }).select('+avatar')
    must(person?.avatar, 404, 'Photo not found.')
    res.type('jpeg').send(person.avatar)
  })
  app.post('/api/logout', async (req, res) => {
    await req.session.deleteOne()
    res.clearCookie('bih_session', cookie).json({ ok: true })
  })
  app.get('/api/team', async (req, res) => {
    const filter = { deletedAt: null, ...(administrator(req.user) ? {} : { active: true }) }
    const users = await User.find(filter).sort({ name: 1 })
    res.json(users.map(user => management(req.user) ? safeUser(user) : publicPerson(user)))
  })
  app.post('/api/team', authLimit, async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const data = credentials.extend({
      name: z.string().trim().min(2).max(80),
      password: passwordInput.refine(value => value.length >= 8, 'Use at least 8 characters.'),
      role: editableRole,
      specialty: customSpecialty,
      active: z.boolean().default(true)
    }).parse(req.body)
    let user
    try {
      user = await User.create({ ...data, password: await bcrypt.hash(data.password, 12) })
    } catch (error) {
      if (error.code === 11000) {
        must(false, 409, error.keyPattern?.role
          ? 'Only one Account Manager is allowed. Change the current Account Manager’s role first.'
          : 'An account with this email already exists.')
      }
      throw error
    }
    // Creating an employee must never replace the administrator's session.
    res.status(201).json(safeUser(user))
  })
  app.patch('/api/team/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const userId = id.parse(req.params.id)
    const changes = z.object({ role: editableRole, active: z.boolean(), specialty: customSpecialty.optional() }).parse(req.body)
    const filter = { _id: userId, deletedAt: null, role: changes.role === 'account_manager'
      ? { $in: ['staff', 'account_manager'] } : { $ne: 'admin' } }
    let user
    try {
      user = await User.findOneAndUpdate(filter, changes, { new: true, runValidators: true })
    } catch (error) {
      if (changes.role === 'account_manager' && error.code === 11000) {
        must(false, 409, 'Only one Account Manager is allowed. Change the current Account Manager’s role first.')
      }
      throw error
    }
    must(user, 404, changes.role === 'account_manager'
      ? 'Choose a staff member to assign as Account Manager.' : 'Editable team member not found.')
    if (!changes.active) await Session.deleteMany({ user: userId })
    res.json(safeUser(user))
  })
  app.get('/api/team/deleted', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const users = await User.find({
      role: { $in: ['manager', 'staff', 'account_manager'] },
      active: false, deletedAt: { $type: 'date' }
    }).select('name email role deletedAt').sort({ deletedAt: -1 })
    res.json(users)
  })
  app.delete('/api/team/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const userId = id.parse(req.params.id)
    // Physically delete the selected non-admin account and its sessions together.
    // Project, task, alert and other business records are deliberately retained.
    await User.db.transaction(async session => {
      const user = await User.findOneAndDelete(
        { _id: userId, role: { $in: ['manager', 'staff', 'account_manager'] } },
        { session }
      )
      must(user, 404, 'Editable team member not found.')
      await Session.deleteMany({ user: userId }, { session })
    })
    res.json({ ok: true })
  })

}
