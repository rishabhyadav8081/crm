import { rateLimit } from 'express-rate-limit'
import { createHash, randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import nodemailer from 'nodemailer'
import { z } from 'zod'
import { specialties, specialtyLabel } from '../../shared/workspace.js'
import { onlyCamera } from '../../shared/work.js'
import { Session, User, records } from './db.js'
import { administrator, management, must } from './access.js'
import { isSocialManager } from '../../shared/content-calendar.js'

const production = process.env.NODE_ENV === 'production'
const sessionAge = 7 * 24 * 60 * 60 * 1000
const cookie = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' }
export const smtp = process.env.SMTP_URL && process.env.MAIL_FROM
  ? nodemailer.createTransport(process.env.SMTP_URL) : null
const tokenHash = value => createHash('sha256').update(value).digest('hex')
export const passwordInput = z.string()
  .refine(value => value.trim().length > 0, 'Enter a password.')
  .refine(value => Buffer.byteLength(value) <= 72, 'Password must be at most 72 bytes.')
export const credentials = z.object({
  email: z.email().max(254).transform(email => email.toLowerCase()),
  password: passwordInput
})
const publicPerson = ({ _id, name, specialty, duties, avatarVersion }) => ({ _id, name, specialty: specialtyLabel(specialty), duties, avatarVersion })
export const safeUser = user => ({
  ...publicPerson(user), email: user.email?.includes('@') ? user.email : '', username: user.username, role: user.role, active: user.active,
  phone: user.phone, bio: user.bio, jobRoles: user.jobRoles, access: user.access, client: user.client
})
const id = z.string().regex(/^[a-f\d]{24}$/)

const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many attempts. Try again in 15 minutes.' }
})

// Everything is closed to client accounts unless it is listed here, including anything added later.
function clientMayOpen({ method, path, user }) {
  if (/^\/client-portal(\/|$)/.test(path)) return true
  if (method === 'GET') {
    return path === '/me' || path === '/content-calendar' || path === '/team/' + user.id + '/avatar' ||
      /^\/content-calendar\/[a-f\d]{24}\/files\/\d+(\/(view|thumbnail))?$/.test(path)
  }
  return (method === 'PATCH' && ['/me', '/me/password'].includes(path)) || (method === 'POST' && path === '/logout')
}

// Camera people see their shoots, drop box and payments. A project step that is already theirs stays open, so running projects do not get stuck.
function cameraMayOpen({ method, path }) {
  if (/^\/(camera|media)(\/|$)/.test(path)) return true
  if (method === 'GET') return ['/me', '/team', '/workspace', '/project-handoffs', '/handoff-drive', '/health'].includes(path) || /^\/team\/[a-f\d]{24}\/avatar$/.test(path) || /^\/projects\/[a-f\d]{24}\/voice\//.test(path)
  return (method === 'PATCH' && (['/me', '/me/password'].includes(path) || /^\/records\/projects\/[a-f\d]{24}$/.test(path))) || (method === 'POST' && path === '/logout') || /^\/projects\/[a-f\d]{24}\/drive-uploads(\/|$)/.test(path)
}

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
    const { email: login, password } = z.object({ email: z.string().trim().toLowerCase().min(1).max(254), password: passwordInput }).parse(req.body)
    const user = await User.findOne(login.includes('@') ? { email: login } : { username: login }).select('+password')
    const valid = await bcrypt.compare(password, user?.password ||
      '$2a$12$C6UzMDM.H6dfI/f/IKcEe.2Zwtv0fcjsYx1cujYZG/etYG0o4nP3K')
    must(user && valid, 401, 'Username, email or password is incorrect.')
    must(user.active && !user.deletedAt, 403, 'This account no longer has workspace access.')
    await startSession(res, user)
  })
  app.use('/api', async (req, _res, next) => {
    const token = req.get('cookie')?.match(/(?:^|;\s*)bih_session=([a-f\d]{64})(?:;|$)/)?.[1]
    must(token, 401, 'Sign in to continue.')
    req.session = await Session.findOne({ token: tokenHash(token), expires: { $gt: new Date() } })
    req.user = req.session && await User.findById(req.session.user)
    must(req.user?.active && !req.user.deletedAt, 401, 'Sign in with an active account to continue.')
    must(req.user.role !== 'client' || clientMayOpen(req), 403, 'This is not available to client accounts.')
    must(!onlyCamera(req.user) || cameraMayOpen(req), 403, 'This is not available to camera accounts.')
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
    // Client accounts are not teammates, so they never appear in assignment lists.
    const filter = { deletedAt: null, role: { $ne: 'client' }, ...(administrator(req.user) ? {} : { active: true }) }
    if (onlyCamera(req.user)) {
      const projects = await records.projects.find({ 'workflow.assignee': req.user.id }).select('workflow').lean()
      filter._id = { $in: [req.user.id, ...projects.flatMap(project => project.workflow.map(step => step.assignee)).filter(value => id.safeParse(value).success)] }
    }
    const users = await User.find(filter).sort({ name: 1 })
    res.json(users.map(user => management(req.user) ? safeUser(user) : publicPerson(user)))
  })
  app.get('/api/team/deleted', async (req, res) => {
    must(administrator(req.user), 403, 'Administrator access is required.')
    const users = await User.find({
      role: { $ne: 'admin' },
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
        { _id: userId, role: { $ne: 'admin' } },
        { session }
      )
      must(user, 404, 'Editable team member not found.')
      await Session.deleteMany({ user: userId }, { session })
    })
    res.json({ ok: true })
  })

}
