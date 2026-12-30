import { z } from 'zod'
import { gstinPattern, gstRates, invoiceTotals, nextInvoiceNumber, addDays, stateCodes, subjectFor, subjects } from '../../shared/client-billing.js'
import { billBalance, billPaid, paymentMethods } from '../../shared/workspace.js'
import { accountsAccess, administrator, must } from './access.js'
import { smtp } from './auth.js'
import { streamClientInvoice } from './client-invoice-pdf.js'
import { BillingProfile, BillingSettings, ClientInvoice, User, records } from './db.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const paise = z.number().int().min(1).max(100_000_000_000)
const versioned = z.object({ version: z.iso.datetime() })
const day = z.iso.date()
const short = max => z.string().trim().max(max).default('')
const party = z.object({ name: z.string().trim().min(2).max(160), address: short(500),
  gstin: z.string().trim().toUpperCase().refine(value => !value || gstinPattern.test(value), 'Check the GSTIN. It has 15 letters and numbers.').default('') })
const company = party.extend({ email: short(160), website: short(160) })
const billing = {
  billTo: party, shipTo: z.boolean().default(false), placeOfSupply: z.enum(stateCodes).or(z.literal('')).default(''), poNumber: short(60),
  items: z.array(z.object({ description: z.string().trim().min(1).max(300), hsn: z.string().trim().regex(/^\d{0,8}$/, 'HSN/SAC uses up to 8 digits.').default(''),
    quantity: z.number().positive().max(100_000).refine(value => Math.abs(value * 100 - Math.round(value * 100)) < 1e-6, 'Use up to two decimals for quantity.'), rate: paise })).min(1).max(30),
  discount: z.number().int().min(0).max(100_000_000_000).default(0), taxRate: z.literal(gstRates)
}
const invoiceFields = z.object({ ...billing, client: id, number: z.string().trim().min(1).max(60), invoiceDate: day, date: day, subject: short(200), notes: short(2000) })
const invoiceInput = invoiceFields.refine(value => value.date >= value.invoiceDate, 'The due date must be on or after the invoice date.')
const profileInput = z.object({ ...billing, clients: z.array(id).min(1).max(20).transform(value => [...new Set(value)]),
  termsDays: z.number().int().min(0).max(365), subject: z.enum(Object.keys(subjects)), monthly: z.boolean() })
const paymentInput = z.object({ amount: paise, date: day, method: z.enum(paymentMethods), reference: z.string().trim().max(160).default('') })
const settingsInput = z.object({ company, notes: short(2000) })
const importInput = z.object({ ...settingsInput.shape, profiles: z.array(profileInput.omit({ clients: true }).extend({
  clients: z.array(z.union([z.object({ id }), z.object({ title: z.string().trim().min(2).max(160) })])).min(1).max(20),
  invoices: z.array(invoiceFields.omit({ client: true, billTo: true, shipTo: true, placeOfSupply: true, notes: true })).max(100)
})).min(1).max(100) })

const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const reminderGap = 10 * 60_000
const defaults = {
  company: { name: 'Brands in House', address: 'R-68 Nehru Enclave, Unnamed Road, Temple,\nGomti Nagar\nLucknow Uttar Pradesh 226010\nIndia',
    gstin: '09ABFFB4779F1Z6', email: 'brandsinhouse3@gmail.com', website: 'https://www.brandsinhouse.com/' }, notes: ''
}
const readSettings = async () => await BillingSettings.findOne({ key: 'main' }).lean() || defaults
const saveSettings = (data, session) => BillingSettings.findOneAndUpdate({ key: 'main' }, { $set: data }, { new: true, upsert: true, session })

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
  return { ...data, seller, title: data.items[0].description, amount }
}
function duplicate(message) {
  return error => {
    if (error.code !== 11000) throw error
    must(false, 409, message)
  }
}
const duplicateNumber = duplicate('Another bill already uses this number.')
const duplicateClient = duplicate('One of these clients already has billing details. Edit those instead.')
async function clientsExist(clients) {
  must(await records.clients.countDocuments({ _id: { $in: clients } }) === new Set(clients).size, 422, 'Select a valid client.')
}
// Email is an extra. The reminder is always saved in the client's portal first.
async function emailReminder(invoice, message) {
  if (!smtp) return false
  const people = await User.find({ client: { $in: await billedTogether(invoice.client) }, role: 'client', active: true, deletedAt: null }).select('email').lean()
  if (!people.length) return false
  try {
    await smtp.sendMail({ from: process.env.MAIL_FROM, to: people.map(person => person.email), subject: 'Payment reminder: bill ' + invoice.number.replace(/[\r\n]+/g, ' '),
      text: message + '\n\nYou can see and download this bill in your Brands in House portal.' })
    return true
  } catch (error) { console.error('Reminder email failed', error.code || error.name); return false }
}

// Only admins and people with Accounts access reach these pages.
export function mountClientBilling(app) {
  const path = '/api/client-invoices', details = '/api/client-billing'
  app.use([path, details], (req, _res, next) => { must(accountsAccess(req.user), 403, 'Accounts access is required.'); next() })

  async function change(req, build) {
    const { version } = versioned.parse(req.body)
    const current = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(current, 404, 'Bill not found.')
    const saved = await ClientInvoice.findOneAndUpdate({ _id: current._id, updatedAt: version }, await build(current), { new: true }).catch(duplicateNumber)
    must(saved, 409, 'This bill changed. Refresh and try again.')
    return saved
  }
  app.get(path, async (_req, res) => {
    const [invoices, clients, logins, profiles, settings] = await Promise.all([ClientInvoice.find().sort({ invoiceDate: -1, number: -1 }).lean(),
      records.clients.find().select('title phone').sort({ title: 1 }).lean(), User.distinct('client', { role: 'client', active: true, deletedAt: null }),
      BillingProfile.find().lean(), readSettings()])
    res.json({ invoices, profiles, settings: { company: settings.company, notes: settings.notes }, nextNumber: nextInvoiceNumber(invoices.map(invoice => invoice.number)),
      clients: clients.map(client => {
        const group = profiles.find(profile => profile.clients.includes(String(client._id)))?.clients || [String(client._id)]
        return { ...client, hasLogin: group.some(value => logins.includes(value)) }
      }) })
  })
  app.post(path, async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientsExist([data.client])
    const { company: seller } = await readSettings()
    res.status(201).json(await ClientInvoice.create({ ...withTotal(data, seller), owner: req.user.id }).catch(duplicateNumber))
  })
  app.patch(path + '/:id', async (req, res) => {
    const data = invoiceInput.parse(req.body)
    await clientsExist([data.client])
    const { company: seller } = await readSettings()
    res.json(await change(req, current => {
      const next = withTotal(data, current.seller?.name ? current.seller : seller)
      must(next.amount >= billPaid(current), 422, 'The total cannot be less than the payments already recorded.')
      must(next.client === current.client || (!current.payments.length && !current.reminders.length), 409, 'This bill has payments or reminders, so its client cannot change.')
      must(current.payments.every(payment => payment.date >= next.invoiceDate), 422, 'The bill date must be on or before recorded payments.')
      return { $set: next }
    }))
  })
  app.post(path + '/:id/payments', async (req, res) => {
    const payment = paymentInput.parse(req.body.payment)
    res.json(await change(req, current => {
      must(payment.amount <= billBalance(current), 422, 'Payment exceeds the outstanding balance.')
      must(payment.date <= today() && payment.date >= current.invoiceDate, 422, 'Enter a payment date between the bill date and today.')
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
      must(billBalance(current) > 0, 409, 'This bill is already paid.')
      must(!current.reminders.some(reminder => at - reminder.at < reminderGap), 409, 'A reminder was sent in the last 10 minutes.')
      return { $push: { reminders: { message, at, actor: req.user.name, actorId: req.user.id, emailed: false } } }
    })
    if (!await emailReminder(saved, message)) return res.json(saved)
    res.json(await ClientInvoice.findOneAndUpdate({ _id: saved._id, 'reminders._id': saved.reminders.at(-1)._id }, { $set: { 'reminders.$.emailed': true } }, { new: true }))
  })
  app.get(path + '/:id/pdf', async (req, res) => {
    const invoice = await ClientInvoice.findById(id.parse(req.params.id)).lean()
    must(invoice, 404, 'Bill not found.')
    await sendInvoice(res, invoice)
  })
  app.delete(path + '/:id', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can delete bills.')
    const { version } = versioned.parse(req.body)
    const result = await ClientInvoice.deleteOne({ _id: id.parse(req.params.id), updatedAt: version })
    must(result.deletedCount, 409, 'This bill changed or was already deleted. Refresh and try again.')
    res.json({ deleted: true })
  })

  // ---- Billing details: who each client is billed through, and what they pay every month.
  app.put(details + '/settings', async (req, res) => {
    const saved = await saveSettings(settingsInput.parse(req.body))
    res.json({ company: saved.company, notes: saved.notes })
  })
  app.post(details + '/profiles', async (req, res) => {
    const data = profileInput.parse(req.body)
    await clientsExist(data.clients)
    withTotal(data, (await readSettings()).company)
    res.status(201).json(await BillingProfile.create(data).catch(duplicateClient))
  })
  app.patch(details + '/profiles/:id', async (req, res) => {
    const data = profileInput.parse(req.body), { version } = versioned.parse(req.body)
    await clientsExist(data.clients)
    withTotal(data, (await readSettings()).company)
    const saved = await BillingProfile.findOneAndUpdate({ _id: id.parse(req.params.id), updatedAt: version }, { $set: data }, { new: true }).catch(duplicateClient)
    must(saved, 409, 'These billing details changed. Refresh and try again.')
    res.json(saved)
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
    const { company: seller, notes } = await readSettings()
    let created
    await ClientInvoice.db.transaction(async session => {
      const chosen = await BillingProfile.find({ _id: { $in: profiles }, monthly: true }).session(session).lean()
      must(chosen.length === profiles.length, 409, 'Some billing details changed. Refresh and try again.')
      const month = invoiceDate.slice(0, 7)
      const billed = await ClientInvoice.findOne({ client: { $in: chosen.flatMap(profile => profile.clients) }, invoiceDate: { $gte: month + '-01', $lte: month + '-31' } }).session(session).lean()
      must(!billed, 409, 'Bill ' + billed?.number + ' was already created for this month. Refresh the page.')
      // Changing every chosen profile makes two people creating the same month conflict, so only one of them succeeds.
      await BillingProfile.updateMany({ _id: { $in: profiles } }, { $set: { updatedAt: new Date() } }, { session })
      const numbers = await ClientInvoice.distinct('number').session(session)
      created = []
      for (const profile of profiles.map(value => chosen.find(item => String(item._id) === value))) {
        const number = nextInvoiceNumber(numbers)
        numbers.push(number)
        const { billTo, shipTo, placeOfSupply, poNumber, items, discount, taxRate } = profile
        created.push({ ...withTotal({ billTo, shipTo, placeOfSupply, poNumber, items, discount, taxRate }, seller), client: profile.clients[0], number, invoiceDate,
          date: addDays(invoiceDate, profile.termsDays), subject: subjectFor(profile.subject, invoiceDate), notes, owner: req.user.id })
      }
      await ClientInvoice.insertMany(created, { session })
    }).catch(duplicateNumber)
    res.status(201).json({ numbers: created.map(invoice => invoice.number) })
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
            must(!await records.clients.exists({ title: choice.title }).collation({ locale: 'en', strength: 2 }).session(session), 409, 'A client named ' + choice.title + ' already exists. Select it in the list.')
            const [client] = await records.clients.create([{ title: choice.title, contact: '', email: '', phone: '', notes: '', owner: req.user.id }], { session })
            choice.id = client.id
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
