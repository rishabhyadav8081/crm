import bcrypt from 'bcryptjs'
import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { accessOf, duties, grantableAccess, managesPeople, roleLabel, sortAccess } from '../../shared/workspace.js'
import { administrator, must } from './access.js'
import { credentials, passwordInput, safeUser } from './auth.js'
import { JobRole, Session, User, records } from './db.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const roleInput = z.object({
  name: z.string().trim().min(2).max(60), access: z.enum(['staff', 'manager', 'hr', 'account_manager', 'client']),
  duty: z.enum(Object.keys(duties)).default('general')
}).strict()
const jobRoles = z.array(id).min(1, 'Select at least one role.').max(8).transform(values => [...new Set(values)])
const username = z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9._-]{2,29}$/, 'Use 3 to 30 letters, numbers, dots or dashes for the username.')
const optional = input => input.or(z.literal('')).default('')
const newPassword = passwordInput.refine(value => value.length >= 8, 'Use at least 8 characters.')
const needsLogin = [value => value.email || value.username, 'Enter an email or a username.']
const userFields = credentials.extend({
  email: optional(credentials.shape.email), username: optional(username),
  name: z.string().trim().min(2).max(80), jobRoles, client: id.or(z.literal('')).default(''), active: z.boolean().default(true),
  password: newPassword
}).strict()
const userInput = userFields.refine(...needsLogin)
// Someone who signs in with a username alone has it in both fields.
const loginData = ({ email, username: name }) => ({ email: email || name, ...(name ? { username: name } : {}) })
const teamInput = z.object({ people: z.array(userFields.pick({ name: true, email: true, username: true, jobRoles: true })
  .extend({ password: optional(newPassword), account: optional(id) }).refine(...needsLogin)).min(1).max(30)
  .refine(people => ['email', 'username'].every(key => { const used = people.map(person => person[key]).filter(Boolean); return new Set(used).size === used.length }),
    'Two people have the same username or email.') }).strict()
// Leaves out letters and numbers that are easy to mix up when someone types them.
const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const temporaryPassword = () => Array.from({ length: 12 }, () => letters[randomInt(letters.length)]).join('')
const userChange = z.object({
  name: z.string().trim().min(2).max(80), jobRoles: jobRoles.optional(), client: id.or(z.literal('')).default(''), active: z.boolean(),
  username: username.optional(), password: newPassword.optional()
}).strict()
const keyOf = name => name.toLowerCase().replace(/\s+/g, ' ')
// Only staff roles have a kind of work. Other access levels are not part of production.
const roleData = ({ name, access, duty }) => ({ name, key: keyOf(name), access, duty: access === 'staff' ? duty : 'general' })
// Combines everything the chosen roles allow. A specific kind of work replaces "other team work".
function assigned(roles) {
  const access = sortAccess(roles.map(role => role.access))
  const work = [...new Set(roles.filter(role => role.access === 'staff').map(role => role.duty))]
  return { jobRoles: roles.map(role => String(role._id)), specialty: roles.map(role => role.name).join(' + '), access, role: access[0],
    duties: work.length > 1 ? work.filter(duty => duty !== 'general') : work.length ? work : ['general'] }
}

const starters = [
  ['Video Editor', 'staff', 'content'], ['Graphic Designer', 'staff', 'content'], ['Cameraman', 'staff', 'camera'], ['Director / DOP', 'staff', 'shoot'],
  ['Script Writer', 'staff', 'script'], ['Social Media Manager', 'staff', 'social'], ['Marketing', 'staff', 'general'], ['Tech', 'staff', 'general'], ['Intern', 'staff', 'general'], ['Manager', 'manager', 'general'],
  ['HR', 'hr', 'general'], ['Accounts', 'account_manager', 'general'], ['Client', 'client', 'general']
]
export async function ensureJobRoles() {
  if (await JobRole.exists({})) return
  await JobRole.insertMany(starters.map(([name, access, duty]) => roleData({ name, access, duty })), { ordered: false })
    .catch(error => { if (error.code !== 11000) throw error })
}

function duplicate(error, message) {
  if (error.code !== 11000) throw error
  must(false, 409, message)
}
async function chosenRoles(user, ids) {
  const found = await JobRole.find({ _id: { $in: ids } }).lean()
  const roles = ids.map(roleId => found.find(role => String(role._id) === roleId))
  must(roles.every(Boolean), 422, 'Select roles that still exist.')
  const blocked = roles.find(role => !grantableAccess(user).includes(role.access))
  must(!blocked, 403, blocked && 'Only an administrator can give someone ' + roleLabel(blocked.access) + ' access.')
  must(roles.length === 1 || !roles.some(role => role.access === 'client'), 422, 'A client account cannot have any other role.')
  return roles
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
        must(current.access === data.access || !await User.exists({ jobRoles: roleId, deletedAt: null }).session(session), 409,
          'People already have this role, so its access is fixed. Create a new role and move them to it.')
        saved = await JobRole.findByIdAndUpdate(roleId, data, { new: true, session })
        // Refresh everyone who has this role, together with their other roles.
        for (const person of await User.find({ jobRoles: roleId }).select('jobRoles').session(session).lean()) {
          const theirs = await JobRole.find({ _id: { $in: person.jobRoles } }).session(session).lean()
          const { specialty, duties } = assigned(person.jobRoles.map(value => theirs.find(role => String(role._id) === value)).filter(Boolean))
          await User.updateOne({ _id: person._id }, { $set: { specialty, duties } }, { session })
        }
      })
    } catch (error) { duplicate(error, 'A role with this name already exists.') }
    res.json(saved)
  })
  app.delete('/api/people/roles/:id', async (req, res) => {
    const roleId = id.parse(req.params.id)
    const current = await JobRole.findById(roleId).lean()
    must(current, 404, 'This role no longer exists.')
    must(grantableAccess(req.user).includes(current.access), 403, 'Only an administrator can delete this role.')
    must(!await User.exists({ jobRoles: roleId, deletedAt: null }), 409, 'Move the people who have this role to another role first.')
    await JobRole.deleteOne({ _id: roleId })
    res.json({ deleted: true })
  })

  app.post('/api/people/users', async (req, res) => {
    const { jobRoles, client, password, email, username: login, ...data } = userInput.parse(req.body)
    const roles = assigned(await chosenRoles(req.user, jobRoles))
    const user = { ...data, ...loginData({ email, username: login }), ...roles, client: await clientFor(roles.role, client), password: await bcrypt.hash(password, 12) }
    // Creating an account must never replace the session of the person creating it.
    try { res.status(201).json(safeUser(await User.create(user))) }
    catch (error) { duplicate(error, 'An account with this email or username already exists.') }
  })
  // Saves everyone or no one. Passwords are returned once and only their hashes are kept.
  // `account` is someone who already signs in: they get the roles, and also the username and password when given.
  app.post('/api/people/team', async (req, res) => {
    const { people } = teamInput.parse(req.body)
    const saved = [], changes = []
    for (const { name, account, jobRoles, password: chosen, ...login } of people) {
      const roles = assigned(await chosenRoles(req.user, jobRoles))
      must(roles.role !== 'client', 422, 'Add client accounts one at a time.')
      must(!account || administrator(req.user), 403, 'Only an administrator can change accounts that already exist.')
      const password = chosen || (account ? '' : temporaryPassword())
      saved.push({ name, email: login.email, username: login.username, password })
      changes.push({ account, data: { ...roles, client: '', active: true, ...(password ? { password: await bcrypt.hash(password, 12) } : {}),
        ...(account ? login.username ? { username: login.username } : {} : { name, ...loginData(login) }) } })
    }
    try {
      await User.db.transaction(async session => {
        for (const { account, data } of changes) {
          if (!account) { await User.create([data], { session }); continue }
          const changed = await User.updateOne({ _id: account, role: { $nin: ['admin', 'client'] }, deletedAt: null }, { $set: data }, { session })
          must(changed.matchedCount, 409, 'An account in this list changed. Refresh and try again.')
          if (data.password) await Session.deleteMany({ user: account }, { session })
        }
      })
    } catch (error) { duplicate(error, 'Another account already uses one of these usernames or emails.') }
    res.status(201).set('Cache-Control', 'no-store').json(saved)
  })
  app.patch('/api/people/users/:id', async (req, res) => {
    const userId = id.parse(req.params.id)
    const { jobRoles, client, password, ...data } = userChange.parse(req.body)
    const current = await User.findOne({ _id: userId, deletedAt: null })
    must(current && current.role !== 'admin', 404, 'Editable user not found.')
    must(!password || administrator(req.user), 403, 'Only an administrator can set a new password.')
    must(userId !== req.user.id, 403, 'You cannot change your own role or access.')
    must(administrator(req.user) || accessOf(current).every(access => grantableAccess(req.user).includes(access)), 403, 'Only an administrator can change this person.')
    const roles = jobRoles && assigned(await chosenRoles(req.user, jobRoles))
    // Keeps both fields the same for someone who has no email.
    if (data.username && !current.email.includes('@')) data.email = data.username
    const changes = { ...data, ...(password ? { password: await bcrypt.hash(password, 12) } : {}), ...roles, client: await clientFor(roles ? roles.role : current.role, client) }
    let saved
    try {
      // The current access is part of the filter, so two editors cannot override each other's change of access.
      saved = await User.findOneAndUpdate({ _id: userId, deletedAt: null, role: current.role }, { $set: changes }, { new: true, runValidators: true })
    } catch (error) { duplicate(error, 'Another account already uses this username.') }
    must(saved, 409, 'This person was changed by someone else. Refresh and try again.')
    if (!saved.active || password) await Session.deleteMany({ user: userId })
    res.json(safeUser(saved))
  })
}
