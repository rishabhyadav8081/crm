import { z } from 'zod'
import { quotationStatuses, gstinPattern, gstRates, invoiceTotals, nextNumber, addDays, stateCodes, subjectFor, subjects } from '../../shared/client-billing.js'
import { dueBills } from '../../shared/clients.js'
import { billBalance, billPaid, paymentMethods } from '../../shared/workspace.js'
import { accountsAccess, administrator, must } from './access.js'
import { smtp } from './auth.js'
import { publicSettings, readSettings, saveSettings } from './billing-settings.js'
import { streamClientInvoice, streamQuotation } from './client-invoice-pdf.js'
import { BillingProfile, BillingProject, ClientInvoice, Quotation, User, records } from './db.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const paise = z.number().int().min(1).max(100_000_000_000)
const versioned = z.object({ version: z.iso.datetime() })
const day = z.iso.date()
const short = max => z.string().trim().max(max).default('')
// Long texts keep to a page, so the line count is limited as well.
const paragraph = (max, lines) => z.string().trim().max(max).refine(value => value.split('\n').length <= lines, 'Use up to ' + lines + ' lines.')
const notes = paragraph(2000, 45).default('')
const party = z.object({ name: z.string().trim().min(2).max(160), address: short(500),
  gstin: z.string().trim().toUpperCase().refine(value => !value || gstinPattern.test(value), 'Check the GSTIN. It has 15 letters and numbers.').default('') })
const company = party.extend({ email: short(160), website: short(160) })
const billing = {
  billTo: party, shipTo: z.boolean().default(false), placeOfSupply: z.enum(stateCodes).or(z.literal('')).default(''), poNumber: short(60),
  items: z.array(z.object({ description: paragraph(1000, 25).min(1), hsn: z.string().trim().regex(/^\d{0,8}$/, 'HSN/SAC uses up to 8 digits.').default(''),
    quantity: z.number().positive().max(100_000).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Use up to two decimals for quantity.'), rate: paise })).min(1).max(30),
  discount: z.number().int().min(0).max(100_000_000_000).default(0), taxRate: z.literal(gstRates)
}
const projectChoice = id.or(z.literal('')).default('')
const invoiceFields = z.object({ ...billing, client: id, project: projectChoice, number: z.string().trim().min(1).max(60), invoiceDate: day, date: day, subject: short(200), notes })
const invoiceInput = invoiceFields.refine(value => value.date >= value.invoiceDate, 'The due date must be on or after the invoice date.')
const profileInput = z.object({ ...billing, clients: z.array(id).min(1).max(20).transform(value => [...new Set(value)]),
  termsDays: z.number().int().min(0).max(365), subject: z.enum(Object.keys(subjects)), monthly: z.boolean(),
  auto: z.boolean().default(false), billDay: z.number().int().min(1).max(31).default(1) })
const projectInput = z.object({ title: z.string().trim().min(2).max(160), client: id.or(z.literal('')).default(''), date: day.or(z.literal('')).default(''), notes: short(1000) })
const quotationInput = z.object({ ...billing, client: id.or(z.literal('')).default(''), project: projectChoice, number: z.string().trim().min(1).max(60), date: day, validUntil: day,
  phone: short(30), subject: short(200), notes }).refine(value => value.validUntil >= value.date, 'The last valid day must be on or after the quotation date.')
const paymentInput = z.object({ amount: paise, date: day, method: z.enum(paymentMethods), reference: z.string().trim().max(160).default('') })
const settingsInput = z.object({ company, notes, quotationNotes: paragraph(2000, 45).optional() })
const importInput = z.object({ ...settingsInput.shape, profiles: z.array(profileInput.omit({ clients: true }).extend({
  clients: z.array(z.union([z.object({ id }), z.object({ title: z.string().trim().min(2).max(160) })])).min(1).max(20),
  invoices: z.array(invoiceFields.omit({ client: true, project: true, billTo: true, shipTo: true, placeOfSupply: true, notes: true })).max(100)
})).min(1).max(100) })

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const reminderGap = 10 * 60_000
// Event invoices and quoted work are extra, so they never count as the monthly invoice.
const monthlyOnly = { project: { $in: [null, ''] }, fromQuotation: { $ne: true } }

// Clients billed through the same company share its bills.
export async function billedTogether(client) {
  return (await BillingProfile.findOne({ clients: client }).select('clients').lean())?.clients || [client]
}
export async function sendInvoice(res, invoice) {
  const [client, settings] = await Promise.all([records.clients.findById(invoice.client).lean(), readSettings()])
  streamClientInvoice(res, invoice, client, settings.company)
}
// The server always works out the total itself.
function withTotal(data, seller) {
  must(data.items.reduce((sum, item) => sum + Math.round(item.quantity * item.rate), 0) > data.discount, 422, 'The discount must be less than the subtotal.')
  const amount = invoiceTotals(data, seller.gstin).total
  must(amount <= 100_000_000_000, 422, 'The invoice total is too large.')
  return { ...data, seller, title: data.items[0].description.split('\n')[0], amount }
}
function duplicate(message) {
  return error => {
    if (error.code !== 11000) throw error
    must(false, 409, message)
  }
}
const duplicateNumber = duplicate('Another invoice already uses this number.')
const duplicateQuotation = duplicate('Another quotation already uses this number.')
const duplicateClient = duplicate('One of these clients already has billing details. Edit those instead.')
async function clientsExist(clients) {
  must(await records.clients.countDocuments({ _id: { $in: clients } }) === new Set(clients).size, 422, 'Select a valid client.')
}
// Everything in a project belongs to one client, or to clients billed together. A project without a client takes the first one it gets.
async function placeInProject(project, client, session = null) {
  if (!project) return
  const found = await BillingProject.findById(project).session(session).lean()
  must(found, 422, 'Select a valid project.')
  if (!client) return must(!found.client, 422, 'This project belongs to a client. Select that client.')
  if (!found.client) await BillingProject.updateOne({ _id: project, client: '' }, { client }, { session })
  else must((await billedTogether(found.client)).includes(client), 422, 'This project belongs to another client.')
}
async function createClient(title, user, session, phone = '') {
  must(!await records.clients.exists({ title }).collation({ locale: 'en', strength: 2 }).session(session), 409, 'A client named ' + title + ' already exists. Select it in the list.')
  const [client] = await records.clients.create([{ title, contact: '', email: '', phone, notes: '', owner: user.id }], { session })
  return client.id
}
// Email is an extra. The reminder is always saved in the client's portal first.
async function emailReminder(invoice, message) {
  if (!smtp) return false
  const people = await User.find({ client: { $in: await billedTogether(invoice.client) }, role: 'client', active: true, deletedAt: null, email: /@/ }).select('email').lean()
  if (!people.length) return false
  try {
    await smtp.sendMail({ from: process.env.MAIL_FROM, to: people.map(person => person.email), subject: 'Payment reminder: bill ' + invoice.number.replace(/[\r\n]+/g, ' '),
      text: message + '\n\nYou can see and download this bill in your Brands in House portal.' })
    return true
  } catch (error) { console.error('Reminder email failed', error.code || error.name); return false }
}

// `auto` marks the month as handled together with its bill.
async function createMonthly({ profiles, invoiceDate, owner, auto = false }) {
  const { company: seller, notes } = await readSettings()
  const month = invoiceDate.slice(0, 7)
  let created
  await ClientInvoice.db.transaction(async session => {
    const chosen = await BillingProfile.find({ _id: { $in: profiles }, monthly: true, ...(auto ? { auto: true } : {}) }).session(session).lean()
    must(chosen.length === profiles.length, 409, 'Some billing details changed. Refresh and try again.')
    const billed = await ClientInvoice.findOne({ client: { $in: chosen.flatMap(profile => profile.clients) }, ...monthlyOnly, invoiceDate: { $gte: month + '-01', $lte: month + '-31' } }).session(session).lean()
    if (billed) throw Object.assign(new Error('Invoice ' + billed.number + ' was already created for this month. Refresh the page.'), { status: 409, billed: true })
    // Changing every chosen profile makes two people creating the same month conflict, so only one of them succeeds.
    await BillingProfile.updateMany({ _id: { $in: profiles } }, { $set: { updatedAt: new Date(), ...(auto ? { lastAuto: month, autoProblem: '' } : {}) } }, { session })
    const numbers = await ClientInvoice.distinct('number').session(session)
    created = []
    for (const profile of profiles.map(value => chosen.find(item => String(item._id) === value))) {
      const number = nextNumber(numbers)
      numbers.push(number)
      const { billTo, shipTo, placeOfSupply, poNumber, items, discount, taxRate } = profile
      created.push({ ...withTotal({ billTo, shipTo, placeOfSupply, poNumber, items, discount, taxRate }, seller), client: profile.clients[0], number, invoiceDate,
        date: addDays(invoiceDate, profile.termsDays), subject: subjectFor(profile.subject, invoiceDate), notes, owner })
    }
    await ClientInvoice.insertMany(created, { session })
  }).catch(duplicateNumber)
  return created.map(invoice => invoice.number)
}
// Creates the bills whose date has come. Running it again, or on two servers, never makes a second bill.
export async function runAutoBilling(now = today()) {
  for (const profile of await BillingProfile.find({ auto: true, monthly: true }).lean()) {
    for (const { month, date } of dueBills(profile, now)) {
      try { await createMonthly({ profiles: [String(profile._id)], invoiceDate: date, owner: profile.autoBy, auto: true }) }
      catch (error) {
        // Someone already made this month's bill by hand, so there is nothing left to do.
        if (error.billed) await BillingProfile.updateOne({ _id: profile._id }, { $set: { lastAuto: month, autoProblem: '' } }, { timestamps: false })
        else {
          console.error('Automatic bill failed', error.code || error.name)
          await BillingProfile.updateOne({ _id: profile._id }, { $set: { autoProblem: error.status ? error.message : 'The bill could not be created. The CRM keeps trying.' } }, { timestamps: false })
        }
      }
    }
  }
}
// A new bill date counts from today, so turning this on never creates a bill for a day that has passed.
const automatic = (data, user, current) => data.auto && (!current?.auto || current.billDay !== data.billDay) ? { autoFrom: today(), autoBy: user.id } : {}

// Only admins and people with Accounts access reach these pages.
export function mountClientBilling(app) {
  const path = '/api/client-invoices', details = '/api/client-billing', quotations = '/api/quotations', projects = '/api/billing-projects'
  app.use([path, details, quotations, projects], (req, _res, next) => { must(accountsAccess(req.user), 403, 'Accounts access is required.'); next() })

  async function change(req, build) {
    const { version } = versioned.parse(req.body)
    const current = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(current, 404, 'Invoice not found.')
    const saved = await ClientInvoice.findOneAndUpdate({ _id: current._id, updatedAt: version }, await build(current), { new: true }).catch(duplicateNumber)
    must(saved, 409, 'This invoice changed. Refresh and try again.')
    return saved
  }
  app.get(path, async (_req, res) => {
    const [invoices, clients, logins, profiles, settings, quotations, projects] = await Promise.all([ClientInvoice.find().sort({ invoiceDate: -1, number: -1 }).lean(),
      records.clients.find().select('title phone').sort({ title: 1 }).lean(), User.distinct('client', { role: 'client', active: true, deletedAt: null }),
      BillingProfile.find().lean(), readSettings(), Quotation.find().sort({ date: -1, number: -1 }).lean(), BillingProject.find().sort({ createdAt: -1 }).lean()])
    res.json({ invoices, quotations, projects, profiles, settings: publicSettings(settings), nextNumber: nextNumber(invoices.map(invoice => invoice.number)),
      clients: clients.map(client => {
        const group = profiles.find(profile => profile.clients.includes(String(client._id)))?.clients || [String(client._id)]
        return { ...client, hasLogin: group.some(value => logins.includes(value)) }
      }) })
  })
  app.post(path, async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientsExist([data.client])
    const { company: seller } = await readSettings()
    const invoice = withTotal(data, seller)
    let saved
    await ClientInvoice.db.transaction(async session => {
      await placeInProject(data.project, data.client, session)
      ;[saved] = await ClientInvoice.create([{ ...invoice, owner: req.user.id }], { session })
    }).catch(duplicateNumber)
    res.status(201).json(saved)
  })
  app.patch(path + '/:id', async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientsExist([data.client])
    const { company: seller } = await readSettings()
    await placeInProject(data.project, data.client)
    res.json(await change(req, current => {
      const next = withTotal(data, current.seller?.name ? current.seller : seller)
      must(next.amount >= billPaid(current), 422, 'The total cannot be less than the payments already recorded.')
      must(next.client === current.client || (!current.payments.length && !current.reminders.length), 409, 'This invoice has payments or reminders, so its client cannot change.')
      must(current.payments.every(payment => payment.date >= next.invoiceDate), 422, 'The invoice date must be on or before recorded payments.')
      return { $set: next }
    }))
  })
  app.post(path + '/:id/payments', async (req, res) => {
    const payment = paymentInput.parse(req.body.payment)
    res.json(await change(req, current => {
      must(payment.amount <= billBalance(current), 422, 'Payment exceeds the outstanding balance.')
      must(payment.date <= today() && payment.date >= current.invoiceDate, 422, 'Enter a payment date between the invoice date and today.')
      return { $push: { payments: { ...payment, actor: req.user.name, actorId: req.user.id } } }
    }))
  })
  app.delete(path + '/:id/payments/:paymentId', async (req, res) => {
    const paymentId = id.parse(req.params.paymentId)
    res.json(await change(req, current => {
      must(current.payments.some(payment => String(payment._id) === paymentId), 404, 'Payment not found.')
      return { $pull: { payments: { _id: paymentId } } }
    }))
  })
  app.post(path + '/:id/reminders', async (req, res) => {
    const { message } = z.object({ message: z.string().trim().min(5).max(1000) }).parse(req.body)
    const at = new Date()
    const saved = await change(req, current => {
      must(billBalance(current) > 0, 409, 'This invoice is already paid.')
      must(!current.reminders.some(reminder => at - reminder.at < reminderGap), 409, 'A reminder was sent in the last 10 minutes.')
      return { $push: { reminders: { message, at, actor: req.user.name, actorId: req.user.id, emailed: false } } }
    })
    if (!await emailReminder(saved, message)) return res.json(saved)
    res.json(await ClientInvoice.findOneAndUpdate({ _id: saved._id, 'reminders._id': saved.reminders.at(-1)._id }, { $set: { 'reminders.$.emailed': true } }, { new: true }))
  })
  app.get(path + '/:id/pdf', async (req, res) => {
    const invoice = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(invoice, 404, 'Invoice not found.')
    await sendInvoice(res, invoice)
  })
  app.delete(path + '/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can delete invoices.')
    const { version } = versioned.parse(req.body)
    const invoice = id.parse(req.params.id)
    await ClientInvoice.db.transaction(async session => {
      const result = await ClientInvoice.deleteOne({ _id: invoice, updatedAt: version }, { session })
      must(result.deletedCount, 409, 'This invoice changed or was already deleted. Refresh and try again.')
      // Its quotation can be turned into an invoice again.
      await Quotation.updateOne({ invoice }, { $unset: { invoice: 1 } }, { session })
    })
    res.json({ deleted: true })
  })

  // ---- Quotations: prices offered to a client, or to someone who is not a client yet.
  async function changeQuotation(req, build) {
    const { version } = versioned.parse(req.body)
    const current = await Quotation.findById(id.parse(req.params.id)).lean()
    must(current, 404, 'Quotation not found.')
    must(!current.invoice, 409, 'This quotation is already an invoice, so it cannot change.')
    const saved = await Quotation.findOneAndUpdate({ _id: current._id, updatedAt: version, invoice: null }, { $set: await build(current) }, { new: true }).catch(duplicateQuotation)
    must(saved, 409, 'This quotation changed. Refresh and try again.')
    return saved
  }
  app.post(quotations, async (req, res) => {
    const data = quotationInput.parse(req.body)
    if (data.client) await clientsExist([data.client])
    const { company: seller } = await readSettings()
    await placeInProject(data.project, data.client)
    res.status(201).json(await Quotation.create({ ...withTotal(data, seller), status: 'Draft', owner: req.user.id }).catch(duplicateQuotation))
  })
  app.patch(quotations + '/:id', async (req, res) => {
    const data = quotationInput.parse(req.body)
    if (data.client) await clientsExist([data.client])
    // Until it is accepted, a quotation is an offer from us as we are today.
    const { company: seller } = await readSettings()
    await placeInProject(data.project, data.client)
    res.json(await changeQuotation(req, () => withTotal(data, seller)))
  })
  app.put(quotations + '/:id/status', async (req, res) => {
    const { status } = z.object({ status: z.enum(quotationStatuses) }).parse(req.body)
    res.json(await changeQuotation(req, () => ({ status })))
  })
  app.delete(quotations + '/:id', async (req, res) => {
    const { version } = versioned.parse(req.body)
    const filter = { _id: id.parse(req.params.id), updatedAt: version, invoice: null, ...(administrator(req.user) ? {} : { status: 'Draft' }) }
    const result = await Quotation.deleteOne(filter)
    must(result.deletedCount, 409, 'Only drafts can be deleted here. An administrator can delete other quotations that are not invoiced.')
    res.json({ deleted: true })
  })
  app.get(quotations + '/:id/pdf', async (req, res) => {
    const quotation = await Quotation.findById(id.parse(req.params.id)).lean()
    must(quotation, 404, 'Quotation not found.')
    streamQuotation(res, quotation)
  })
  // Creates the invoice, and the client when they are new. The quotation can be used only once.
  app.post(quotations + '/:id/invoice', async (req, res) => {
    const { version, newClient } = versioned.extend({ newClient: z.string().trim().min(2).max(160).optional() }).parse(req.body)
    const data = invoiceInput.parse({ ...req.body, ...(newClient ? { client: '0'.repeat(24) } : {}) })
    if (!newClient) await clientsExist([data.client])
    const { company: seller } = await readSettings()
    const invoice = withTotal(data, seller)
    let saved
    await ClientInvoice.db.transaction(async session => {
      const quotation = await Quotation.findOne({ _id: id.parse(req.params.id), updatedAt: version, invoice: null }).session(session)
      must(quotation, 409, 'This quotation changed or is already an invoice. Refresh and try again.')
      const client = newClient ? await createClient(newClient, req.user, session, quotation.phone) : data.client
      await placeInProject(data.project, client, session)
      ;[saved] = await ClientInvoice.create([{ ...invoice, client, fromQuotation: true, owner: req.user.id }], { session })
      quotation.set({ invoice: saved.id, status: 'Accepted', client })
      await quotation.save({ session })
    }).catch(duplicateNumber)
    res.status(201).json(saved)
  })

  // ---- Projects: several invoices and quotations for one event or job.
  app.post(projects, async (req, res) => {
    const data = projectInput.parse(req.body)
    if (data.client) await clientsExist([data.client])
    res.status(201).json(await BillingProject.create({ ...data, owner: req.user.id }))
  })
  app.patch(projects + '/:id', async (req, res) => {
    const projectId = id.parse(req.params.id), data = projectInput.parse(req.body), { version } = versioned.parse(req.body)
    if (data.client) await clientsExist([data.client])
    const current = await BillingProject.findById(projectId).lean()
    must(current, 404, 'Project not found.')
    if (data.client !== current.client) {
      const used = { project: projectId, client: { $nin: ['', null, data.client] } }
      must(!await ClientInvoice.exists(used) && !await Quotation.exists(used), 409, 'This project has invoices or quotations, so its client cannot change.')
    }
    const saved = await BillingProject.findOneAndUpdate({ _id: projectId, updatedAt: version }, { $set: data }, { new: true })
    must(saved, 409, 'This project changed. Refresh and try again.')
    res.json(saved)
  })
  // Moves saved invoices and quotations in or out. An empty project takes them out.
  app.put(projects + '/items', async (req, res) => {
    const ids = z.array(id).max(200).default([])
    const data = z.object({ project: projectChoice, invoices: ids, quotations: ids }).parse(req.body)
    await ClientInvoice.db.transaction(async session => {
      for (const [Model, list] of [[ClientInvoice, data.invoices], [Quotation, data.quotations]]) {
        for (const item of await Model.find({ _id: { $in: list } }).session(session)) {
          await placeInProject(data.project, item.client, session)
          item.project = data.project
          await item.save({ session })
        }
      }
    })
    res.json({ saved: true })
  })
  // Only the group is deleted. Its invoices and quotations are kept.
  app.delete(projects + '/:id', async (req, res) => {
    const { version } = versioned.parse(req.body), project = id.parse(req.params.id)
    await BillingProject.db.transaction(async session => {
      const result = await BillingProject.deleteOne({ _id: project, updatedAt: version }, { session })
      must(result.deletedCount, 409, 'This project changed or was already deleted. Refresh and try again.')
      await ClientInvoice.updateMany({ project }, { $set: { project: '' } }, { session })
      await Quotation.updateMany({ project }, { $set: { project: '' } }, { session })
    })
    res.json({ deleted: true })
  })

  // ---- Billing details: who each client is billed through, and what they pay every month.
  app.get(details + '/settings', async (_req, res) => {
    res.json(publicSettings(await readSettings()))
  })
  app.put(details + '/settings', async (req, res) => {
    await saveSettings(settingsInput.parse(req.body))
    res.json(publicSettings(await readSettings()))
  })
  app.post(details + '/profiles', async (req, res) => {
    const data = profileInput.parse(req.body)
    await clientsExist(data.clients)
    withTotal(data, (await readSettings()).company)
    const saved = await BillingProfile.create({ ...data, auto: data.auto && data.monthly, ...automatic(data, req.user) }).catch(duplicateClient)
    await runAutoBilling()
    res.status(201).json(await BillingProfile.findById(saved._id))
  })
  app.patch(details + '/profiles/:id', async (req, res) => {
    const data = profileInput.parse(req.body), { version } = versioned.parse(req.body)
    await clientsExist(data.clients)
    withTotal(data, (await readSettings()).company)
    const current = await BillingProfile.findById(id.parse(req.params.id)).lean()
    const saved = await BillingProfile.findOneAndUpdate({ _id: id.parse(req.params.id), updatedAt: version }, { $set: { ...data, auto: data.auto && data.monthly, ...automatic(data, req.user, current), autoProblem: '' } }, { new: true }).catch(duplicateClient)
    must(saved, 409, 'These billing details changed. Refresh and try again.')
    await runAutoBilling()
    res.json(await BillingProfile.findById(saved._id))
  })
  app.delete(details + '/profiles/:id', async (req, res) => {
    const { version } = versioned.parse(req.body)
    const result = await BillingProfile.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'These billing details changed. Refresh and try again.')
    res.json({ deleted: true })
  })
  // Creates the chosen invoices together, or none of them.
  app.post(details + '/monthly', async (req, res) => {
    const { invoiceDate, profiles } = z.object({ invoiceDate: day, profiles: z.array(id).min(1).max(100).transform(value => [...new Set(value)]) }).parse(req.body)
    res.status(201).json({ numbers: await createMonthly({ profiles, invoiceDate, owner: req.user.id }) })
  })
  // Adds what is missing. Billing details and bills that already exist are left as they are, so importing twice is safe.
  app.post(details + '/import', async (req, res) => {
    const { profiles, ...settings } = importInput.parse(req.body)
    const result = { clients: 0, profiles: 0, invoices: 0, skipped: 0 }
    await ClientInvoice.db.transaction(async session => {
      Object.assign(result, { clients: 0, profiles: 0, invoices: 0, skipped: 0 })
      await saveSettings(settings, session)
      for (const { invoices, clients: chosen, ...profile } of profiles) {
        const clients = []
        for (const choice of chosen) {
          if (choice.id) must(await records.clients.exists({ _id: choice.id }).session(session), 422, 'Select a valid client.')
          else {
            choice.id = await createClient(choice.title, req.user, session)
            result.clients++
          }
          clients.push(choice.id)
        }
        withTotal(profile, settings.company)
        if (await BillingProfile.exists({ clients: { $in: clients } }).session(session)) result.skipped++
        else { await BillingProfile.create([{ ...profile, clients: [...new Set(clients)] }], { session }); result.profiles++ }
        const { billTo, shipTo, placeOfSupply } = profile
        for (const invoice of invoices) {
          if (await ClientInvoice.exists({ number: invoice.number }).session(session)) { result.skipped++; continue }
          must(invoice.date >= invoice.invoiceDate, 422, 'The due date must be on or after the invoice date.')
          await ClientInvoice.create([{ ...withTotal({ ...invoice, billTo, shipTo, placeOfSupply }, settings.company), client: clients[0], notes: settings.notes, owner: req.user.id }], { session })
          result.invoices++
        }
      }
    }).catch(duplicateClient)
    res.status(201).json(result)
  })
}
