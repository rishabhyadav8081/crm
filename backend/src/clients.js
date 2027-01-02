import bcrypt from 'bcryptjs'
import { z } from 'zod'
import { billBalance } from '../../shared/workspace.js'
import { invoiceTotals } from '../../shared/client-billing.js'
import { autoPlatforms } from '../../shared/social.js'
import { nextBill, seesClients, usernameFor } from '../../shared/clients.js'
import { accountsAccess, administrator, management, must } from './access.js'
import { readSettings } from './billing-settings.js'
import { BillingProfile, ClientInvoice, JobRole, Session, User, records } from './db.js'
import { downloadFile, viewFile } from './drive-files.js'
import { beginDriveUpload, continueDriveUpload, driveChunk, driveFile, driveUploadName } from './drive-uploads.js'
import { temporaryPassword } from './people.js'
import { ClientSocial } from './social-models.js'
import { ClientContract, FixedWork } from './work-models.js'
import { todayIndia } from './work-settings.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const optional = max => z.string().trim().max(max).default('')
const details = z.object({ version: z.iso.datetime(), title: z.string().trim().min(1).max(160), contact: optional(160), email: z.email().max(254).or(z.literal('')).default(''), phone: optional(160), notes: optional(4000) }).strict()
const day = z.iso.date().or(z.literal('')).default('')
const maxVersions = 30
const publicLogin = user => ({ _id: user._id, name: user.name, login: user.username || user.email, active: user.active })
// The newest file is the contract in force. Older ones are kept.
export const publicContract = contract => contract ? { start: contract.start || '', end: contract.end || '', files: [...contract.files].reverse().map(({ _id, name, at, byName }) => ({ _id, name, at, byName })) } : { start: '', end: '', files: [] }

export async function contractFor(client) {
  const contract = await ClientContract.findOne({ client }).lean()
  const file = contract?.files.at(-1)
  return file ? { start: contract.start || '', end: contract.end || '', name: file.name, at: file.at, file } : null
}

export function mountClients(app) {
  const path = '/api/client-profiles'
  app.use([path, '/api/client-logins', '/api/client-files'], (req, _res, next) => { must(seesClients(req.user), 403, 'You cannot open client pages.'); next() })

  app.get(path, async (req, res) => {
    const money = accountsAccess(req.user), today = todayIndia()
    const [clients, logins, plans, social, profiles, invoices, contracts, settings] = await Promise.all([
      records.clients.find().select('title contact phone').sort({ title: 1 }).collation({ locale: 'en' }).lean(), User.find({ role: 'client', deletedAt: null }).select('name username email active client').lean(),
      FixedWork.find({ active: true }).select('client quantity').lean(), ClientSocial.find().select('client profiles').lean(),
      ...(money ? [BillingProfile.find().lean(), ClientInvoice.find().select('client amount payments date').lean(), ClientContract.find({ 'files.0': { $exists: true } }).select('client end').lean(), readSettings()] : [])])
    res.json(clients.map(client => {
      const own = String(client._id), profile = profiles?.find(entry => entry.clients.includes(own)), group = profile?.clients || [own]
      const due = invoices?.filter(invoice => group.includes(invoice.client) && billBalance(invoice) > 0) || []
      const chosen = social.find(entry => entry.client === own)?.profiles || {}
      return { ...client, logins: logins.filter(entry => entry.client === own).map(publicLogin), monthly: plans.filter(plan => plan.client === own).reduce((sum, plan) => sum + plan.quantity, 0),
        social: autoPlatforms.filter(platform => chosen[platform]?.account).length,
        ...(money ? { money: { billing: Boolean(profile), amount: profile?.monthly ? invoiceTotals(profile, settings.company.gstin).total : 0, next: nextBill(profile, today), shared: group.length > 1,
          due: due.reduce((sum, invoice) => sum + billBalance(invoice), 0), overdue: due.some(invoice => invoice.date < today) }, contract: contracts.some(entry => entry.client === own) } : {}) }
    }))
  })
  app.get(path + '/:id', async (req, res) => {
    const client = id.parse(req.params.id)
    const [record, logins, plans, contract] = await Promise.all([records.clients.findById(client).select('title contact email phone notes updatedAt').lean(), User.find({ client, role: 'client', deletedAt: null }).lean(),
      FixedWork.find({ client }).sort({ kind: 1 }).lean(), accountsAccess(req.user) ? ClientContract.findOne({ client }).lean() : null])
    must(record, 404, 'This client no longer exists.')
    res.json({ client: record, logins: logins.map(publicLogin), plans, ...(accountsAccess(req.user) ? { contract: publicContract(contract) } : {}) })
  })
  app.patch(path + '/:id', async (req, res) => {
    const { version, ...data } = details.parse(req.body)
    const saved = await records.clients.findOneAndUpdate({ _id: id.parse(req.params.id), updatedAt: version }, { $set: data }, { new: true })
    must(saved, 409, 'This client was changed by someone else. Refresh and try again.')
    res.json({ saved: true })
  })

  // ---- Logins. Passwords are returned once, and only their hashes are kept.
  const requireAdmin = user => must(administrator(user), 403, 'Only an administrator can create client logins.')
  async function clientRole() {
    const role = await JobRole.findOne({ access: 'client' }).sort({ createdAt: 1 }).lean()
    return role || JobRole.create({ name: 'Client', key: 'client', access: 'client', duty: 'general' })
  }
  app.post('/api/client-logins', async (req, res) => {
    requireAdmin(req.user)
    const { clients } = z.object({ clients: z.array(id).min(1).max(100).transform(values => [...new Set(values)]) }).strict().parse(req.body)
    const [found, people, role] = await Promise.all([records.clients.find({ _id: { $in: clients } }).sort({ title: 1 }).lean(), User.find().select('username email').lean(), clientRole()])
    must(found.length === clients.length, 422, 'One of these clients no longer exists. Refresh the page.')
    const taken = new Set(people.flatMap(person => [person.username, person.email]).filter(Boolean))
    const saved = [], accounts = []
    for (const client of found) {
      const username = usernameFor(client.title, taken), password = temporaryPassword()
      taken.add(username)
      // Their email gets payment reminders, unless another account already uses it.
      const email = (client.email || '').toLowerCase(), free = email && !taken.has(email)
      if (free) taken.add(email)
      saved.push({ client: client._id, name: client.title, username, password, phone: client.phone || '' })
      accounts.push({ name: client.title.slice(0, 80), email: free ? email : username, username, password: await bcrypt.hash(password, 12), role: 'client', access: ['client'], jobRoles: [String(role._id)], specialty: role.name, duties: ['general'], client: String(client._id), active: true })
    }
    try {
      await User.db.transaction(async session => {
        // Touching the clients makes two admins creating the same logins conflict, so a client never gets two by accident.
        await records.clients.updateMany({ _id: { $in: clients } }, { $set: { loginAt: new Date() } }, { session, timestamps: false })
        must(!await User.exists({ client: { $in: clients }, role: 'client', deletedAt: null }).session(session), 409, 'One of these clients already has a login. Refresh the page.')
        await User.insertMany(accounts, { session })
      })
    } catch (error) { if (error.code !== 11000) throw error; must(false, 409, 'A username was just taken by someone else. Try again.') }
    res.status(201).set('Cache-Control', 'no-store').json(saved)
  })
  app.post('/api/client-logins/:id/password', async (req, res) => {
    requireAdmin(req.user)
    const password = temporaryPassword()
    const user = await User.findOneAndUpdate({ _id: id.parse(req.params.id), role: 'client', deletedAt: null }, { $set: { password: await bcrypt.hash(password, 12), active: true } }, { new: true }).lean()
    must(user, 404, 'This login no longer exists.')
    await Session.deleteMany({ user: user._id })
    const client = await records.clients.findById(user.client).select('phone').lean()
    res.set('Cache-Control', 'no-store').json({ client: user.client, name: user.name, username: user.username || user.email, password, phone: client?.phone || '' })
  })

  // ---- The signed contract. Accounts can read it and only an admin can change it.
  const files = '/api/client-files/:client'
  app.use('/api/client-files', (req, _res, next) => {
    must(accountsAccess(req.user), 403, 'Only admins and Accounts can open contracts.')
    must(req.method === 'GET' || administrator(req.user), 403, 'Only an administrator can change a contract.')
    next()
  })
  const target = req => 'contract:' + req.params.client
  async function attach(req, file) {
    const entry = { ...file, name: req.contractName || file.name, at: new Date(), by: req.user.id, byName: req.user.name }
    const client = req.params.client
    if (await ClientContract.exists({ client, 'files.fileId': file.fileId })) return
    await ClientContract.updateOne({ client }, { $push: { files: { $each: [entry], $slice: -maxVersions } } }, { upsert: true })
  }
  app.put(files, async (req, res) => {
    const client = id.parse(req.params.client), data = z.object({ start: day, end: day }).strict().refine(value => !value.start || !value.end || value.end >= value.start, 'The end date must be after the start date.').parse(req.body)
    must(await records.clients.exists({ _id: client }), 404, 'This client no longer exists.')
    await ClientContract.updateOne({ client }, { $set: data }, { upsert: true })
    res.json(data)
  })
  app.post(files + '/drive-uploads', async (req, res) => {
    const client = await records.clients.findById(id.parse(req.params.client)).select('title').lean()
    must(client, 404, 'This client no longer exists.')
    const file = driveFile.parse(req.body)
    must(/\.(pdf|docx?|jpe?g|png)$/i.test(file.name), 422, 'Use a PDF, Word file or picture.')
    must(file.size > 0, 422, 'This file is empty.')
    res.status(201).json(await beginDriveUpload({ file, target: target(req), owner: req.user.id, nameFor: key => driveUploadName({ title: client.title, status: 'Contract' }, file.name, key) }))
  })
  app.put(files + '/drive-uploads/:key', driveChunk, async (req, res) => {
    let original = ''
    res.json(await continueDriveUpload(req, { target: target(req), authorize: async file => { original = file.name; must(await records.clients.exists({ _id: id.parse(req.params.client) }), 404, 'This client no longer exists.') },
      finish: async saved => { req.contractName = original; await attach(req, saved); return { attached: true } } }))
  })
  async function fileOf(req) {
    const contract = await ClientContract.findOne({ client: id.parse(req.params.client) }).lean()
    const file = contract?.files.find(entry => String(entry._id) === req.params.file)
    must(file, 404, 'File not found.')
    return file
  }
  app.get(files + '/:file', async (req, res) => { await downloadFile(req, res, await fileOf(req)) })
  app.get(files + '/:file/view', async (req, res) => { await viewFile(req, res, await fileOf(req)) })
  // The file stays in Google Drive. Only the CRM's list changes.
  app.delete(files + '/:file', async (req, res) => {
    const file = await fileOf(req)
    await ClientContract.updateOne({ client: req.params.client }, { $pull: { files: { _id: file._id } } })
    res.json({ deleted: true })
  })
}
// The client's own copy. The caller has already checked that this is a client account.
export function mountClientContract(app) {
  const own = async req => { const contract = await contractFor(req.user.client); must(contract, 404, 'No contract has been added yet.'); return contract.file }
  app.get('/api/client-portal/contract', async (req, res) => { await downloadFile(req, res, await own(req)) })
  app.get('/api/client-portal/contract/view', async (req, res) => { await viewFile(req, res, await own(req)) })
}
