import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { duties, grantableAccess, managesPeople, roleLabel } from '../../shared/workspace.js'
import { administrator, must } from './access.js'
import { credentials, passwordInput, safeUser } from './auth.js'
import { JobRole, Session, User, records } from './db.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const roleInput = z.object({
  name: z.string().trim().min(2).max(60), access: z.enum(['staff', 'manager', 'hr', 'account_manager', 'client']),
  duty: z.enum(Object.keys(duties)).default('general')
}).strict()
const userInput = credentials.extend({
  name: z.string().trim().min(2).max(80), jobRole: id, client: id.or(z.literal('')).default(''), active: z.boolean().default(true),
  password: passwordInput.refine(value => value.length >= 8, 'Use at least 8 characters.')
}).strict()
const userChange = z.object({
  name: z.string().trim().min(2).max(80), jobRole: id.optional(), client: id.or(z.literal('')).default(''), active: z.boolean()
}).strict()
const keyOf = name => name.toLowerCase().replace(/\s+/g, ' ')
// Only staff roles have a kind of work. Other access levels are not part of production.
const roleData = ({ name, access, duty }) => ({ name, key: keyOf(name), access, duty: access === 'staff' ? duty : 'general' })
const assigned = role => ({ jobRole: String(role._id), specialty: role.name, role: role.access, duty: role.duty })

const starters = [
  ['Video Editor', 'staff', 'content'], ['Graphic Designer', 'staff', 'content'], ['Cameraman', 'staff', 'shoot'], ['Director / DOP', 'staff', 'shoot'],
  ['Script Writer', 'staff', 'script'], ['Social Media Manager', 'staff', 'social'], ['Marketing', 'staff', 'general'], ['Manager', 'manager', 'general'],
  ['HR', 'hr', 'general'], ['Account Manager', 'account_manager', 'general'], ['Client', 'client', 'general']
]
export async function ensureJobRoles() {
  if (await JobRole.exists({})) return
  await JobRole.insertMany(starters.map(([name, access, duty]) => roleData({ name, access, duty })), { ordered: false })
    .catch(error => { if (error.code !== 11000) throw error })
}

function duplicate(error, message) {
  if (error.code !== 11000) throw error
  must(false, 409, error.keyPattern?.role ? 'Only one person can have Account Manager access. Change the current Account Manager’s role first.' : message)
}
async function chosenRole(user, roleId) {
  const role = await JobRole.findById(roleId).lean()
  must(role, 422, 'Select a role that still exists.')
  must(grantableAccess(user).includes(role.access), 403, 'Only an administrator can give someone ' + roleLabel(role.access) + ' access.')
  return role
}
async function clientFor(access, client) {
  if (access !== 'client') return ''
  must(client && await records.clients.exists({ _id: client }), 422, 'Select the client this account belongs to.')
  return client
}

export function mountPeople(app) {
  function requirePeopleAccess(req, _res, next) {
    must(managesPeople(req.user), 403, 'Only an administrator or HR can manage users and roles.')
    next()
  }
  app.use('/api/people', requirePeopleAccess)
  app.get('/api/people', async (_req, res) => {
    const [users, jobRoles, clients] = await Promise.all([
      User.find({ deletedAt: null }).sort({ name: 1 }), JobRole.find().sort({ name: 1 }).lean(), records.clients.find().select('title').sort({ title: 1 }).lean()
    ])
    res.json({ users: users.map(user => ({ ...safeUser(user), createdAt: user.createdAt })), roles: jobRoles, clients })
  })

  app.post('/api/people/roles', async (req, res) => {
    const data = roleData(roleInput.parse(req.body))
    must(grantableAccess(req.user).includes(data.access), 403, 'Only an administrator can create a role with ' + roleLabel(data.access) + ' access.')
    try { res.status(201).json(await JobRole.create(data)) }
    catch (error) { duplicate(error, 'A role with this name already exists.') }
  })
  app.patch('/api/people/roles/:id', async (req, res) => {
    const roleId = id.parse(req.params.id)
    const data = roleData(roleInput.parse(req.body))
    let saved
    try {
      await JobRole.db.transaction(async session => {
        const current = await JobRole.findById(roleId).session(session)
        must(current, 404, 'This role no longer exists.')
        must([current.access, data.access].every(access => grantableAccess(req.user).includes(access)), 403, 'Only an administrator can change this role.')
        // Changing access would silently change what several people can see, so do it person by person.
        must(current.access === data.access || !await User.exists({ jobRole: roleId, deletedAt: null }).session(session), 409,
          'People already have this role, so its access is fixed. Create a new role and move them to it.')
        saved = await JobRole.findByIdAndUpdate(roleId, data, { new: true, session })
        await User.updateMany({ jobRole: roleId }, { $set: { specialty: saved.name, duty: saved.duty } }, { session })
      })
    } catch (error) { duplicate(error, 'A role with this name already exists.') }
    res.json(saved)
  })
  app.delete('/api/people/roles/:id', async (req, res) => {
    const roleId = id.parse(req.params.id)
    const current = await JobRole.findById(roleId).lean()
    must(current, 404, 'This role no longer exists.')
    must(grantableAccess(req.user).includes(current.access), 403, 'Only an administrator can delete this role.')
    must(!await User.exists({ jobRole: roleId, deletedAt: null }), 409, 'Move the people who have this role to another role first.')
    await JobRole.deleteOne({ _id: roleId })
    res.json({ deleted: true })
  })

  app.post('/api/people/users', async (req, res) => {
    const { jobRole, client, password, ...data } = userInput.parse(req.body)
    const role = await chosenRole(req.user, jobRole)
    const user = { ...data, ...assigned(role), client: await clientFor(role.access, client), password: await bcrypt.hash(password, 12) }
    // Creating an account must never replace the session of the person creating it.
    try { res.status(201).json(safeUser(await User.create(user))) }
    catch (error) { duplicate(error, 'An account with this email already exists.') }
  })
  app.patch('/api/people/users/:id', async (req, res) => {
    const userId = id.parse(req.params.id)
    const { jobRole, client, ...data } = userChange.parse(req.body)
    const current = await User.findOne({ _id: userId, deletedAt: null })
    must(current && current.role !== 'admin', 404, 'Editable user not found.')
    must(userId !== req.user.id, 403, 'You cannot change your own role or access.')
    must(administrator(req.user) || grantableAccess(req.user).includes(current.role), 403, 'Only an administrator can change this person.')
    const role = jobRole && await chosenRole(req.user, jobRole)
    const access = role ? role.access : current.role
    const changes = { ...data, ...(role ? assigned(role) : {}), client: await clientFor(access, client) }
    let saved
    try {
      // The current access is part of the filter, so two editors cannot override each other's change of access.
      saved = await User.findOneAndUpdate({ _id: userId, deletedAt: null, role: current.role }, { $set: changes }, { new: true, runValidators: true })
    } catch (error) { duplicate(error, 'This change conflicts with another account.') }
    must(saved, 409, 'This person was changed by someone else. Refresh and try again.')
    if (!saved.active) await Session.deleteMany({ user: userId })
    res.json(safeUser(saved))
  })
}
