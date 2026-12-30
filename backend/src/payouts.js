import { z } from 'zod'
import { billBalance, billPaid } from '../../shared/workspace.js'
import { cameraMoney, isApproved, isCameraWorker, missingApproval } from '../../shared/work.js'
import { closeAccountsPdf, currency, date as shown, headerEnd, margin, pdfRow, width } from '../../shared/accounts-pdf.js'
import { accountsAccess, management, must } from './access.js'
import { openAccountsPdf } from './accounts-pdf.js'
import { readSettings } from './billing-settings.js'
import { User, records } from './db.js'
import { Counter, Payout, Shoot } from './work-models.js'
import { todayIndia, workSettings } from './work-settings.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const money = z.number().int().positive().max(100_000_000_000)

export const vendorsOf = users => records.vendors.find({ user: { $in: users } }).lean()
// Earned from finished shoots, asked for in purchase orders, and received from paid bills.
export async function moneyOf(user, session = null) {
  const [shoots, payouts] = await Promise.all([Shoot.find({ status: 'Done', 'pay.user': user }).select('pay').session(session).lean(), Payout.find({ user, status: { $ne: 'Declined' } }).session(session).lean()])
  const bills = await records.bills.find({ _id: { $in: payouts.map(payout => payout.bill).filter(Boolean) } }).select('amount status payments paidOn').session(session).lean()
  const month = todayIndia().slice(0, 7)
  const payments = bills.flatMap(bill => bill.payments?.length ? bill.payments : bill.status === 'Paid' ? [{ amount: bill.amount, date: todayIndia(new Date(bill.paidOn || Date.now())) }] : [])
  const total = list => list.reduce((sum, entry) => sum + entry.amount, 0)
  return { ...cameraMoney({ earned: total(shoots.flatMap(shoot => shoot.pay.filter(entry => entry.user === user))), requested: total(payouts), received: total(payments) }),
    receivedThisMonth: total(payments.filter(payment => payment.date?.startsWith(month))) }
}
// Changes to one person's money happen one after another, so a balance can never be used twice.
export async function lockMoney(users, session) {
  for (const user of [...new Set(users)].sort()) await records.vendors.updateOne({ user }, { $inc: { moneyVersion: 1 } }, { session, timestamps: false })
}
export async function listPayouts(filter) {
  const payouts = await Payout.find(filter).sort({ createdAt: -1 }).limit(300).lean()
  const bills = new Map((await records.bills.find({ _id: { $in: payouts.map(payout => payout.bill).filter(Boolean) } }).select('amount status payments').lean()).map(bill => [String(bill._id), bill]))
  return payouts.map(({ _id, __v, number, user, name, amount, date, status, approvals, comment, decidedByName, bill }) => {
    const saved = bills.get(bill)
    return { _id, version: __v, number, user, name, amount, date, comment, decidedByName, approvals: approvals.map(({ role, name: by, at }) => ({ role, name: by, at })), paid: saved ? billPaid(saved) : 0,
      status: status === 'Approved' ? !saved ? 'Approved' : billBalance(saved) <= 0 ? 'Paid' : billPaid(saved) ? 'Partially paid' : 'With accounts' : status === 'Pending' ? 'Waiting for approval' : status }
  })
}
const inDays = days => todayIndia(new Date(Date.now() + days * 86_400_000))

export function mountPayouts(app) {
  // ---- Camera person: ask for money.
  app.post('/api/camera/payouts', async (req, res) => {
    const { amount } = z.object({ amount: money }).strict().parse(req.body)
    const user = req.user.id
    let saved
    await Payout.db.transaction(async session => {
      const vendor = await records.vendors.findOne({ user }).session(session).lean()
      must(vendor, 403, 'Payments are not set up for you. Ask your manager.')
      await lockMoney([user], session)
      const { available } = await moneyOf(user, session)
      must(available > 0, 422, 'There is no balance to withdraw.')
      must(amount <= available, 422, 'You can withdraw up to ' + currency(available) + '.')
      const counter = await Counter.findOneAndUpdate({ key: 'camera-po' }, { $inc: { value: 1 } }, { upsert: true, new: true, session })
      ;[saved] = await Payout.create([{ number: 'PO-CAM-' + String(counter.value).padStart(4, '0'), user, name: req.user.name, vendor: String(vendor._id), amount, date: todayIndia() }], { session })
    })
    res.status(201).json({ _id: saved._id, number: saved.number })
  })
  app.get(['/api/payouts/:id/po.pdf', '/api/camera/payouts/:id/po.pdf'], async (req, res) => {
    const payout = await Payout.findById(id.parse(req.params.id)).lean()
    must(payout && (payout.user === req.user.id || management(req.user) || accountsAccess(req.user)), 404, 'Purchase order not found.')
    const [vendor, { company }, [listed]] = await Promise.all([records.vendors.findById(payout.vendor).lean(), readSettings(), listPayouts({ _id: payout._id })])
    res.type('application/pdf').attachment(payout.number + '.pdf')
    const doc = openAccountsPdf(res, 'Purchase order ' + payout.number, 'PURCHASE ORDER', company)
    let y = headerEnd
    y = pdfRow(doc, y, [['PO number: ' + payout.number, 278], ['Status: ' + listed.status, 277]])
    y = pdfRow(doc, y, [['Date: ' + shown(payout.date), 278], ['Approved by: ' + (payout.approvals.map(entry => entry.name).join(', ') || '-'), 277]])
    y = pdfRow(doc, y, [['Pay to', width]], { header: true })
    y = pdfRow(doc, y, [[[vendor?.title || payout.name, vendor?.address, vendor?.phone, vendor?.email, vendor?.gstin && 'GSTIN ' + vendor.gstin].filter(Boolean).join('\n'), width]])
    y = pdfRow(doc, y, [['Description', 380], ['Amount', 175, 'right']], { header: true })
    y = pdfRow(doc, y, [['Camera work, payment from shoot balance', 380], [currency(payout.amount), 175, 'right']])
    y = pdfRow(doc, y, [['Total', 380, 'right'], [currency(payout.amount), 175, 'right']], { bold: true })
    if (payout.comment) doc.fillColor('#161616').font('Helvetica').fontSize(9).text('Note: ' + payout.comment, margin + 5, y + 12, { width: width - 10 })
    closeAccountsPdf(doc, payout._id, new Date())
  })

  // ---- Managers: who is paid per shoot, balances and approvals.
  app.use(['/api/camera-team', '/api/payouts'], (req, _res, next) => { must(management(req.user), 403, 'Manager access is required.'); next() })
  app.get('/api/camera-team', async (_req, res) => {
    const people = (await User.find({ active: true, deletedAt: null, role: { $ne: 'client' } }).select('name specialty duties avatarVersion').sort({ name: 1 }).lean()).filter(isCameraWorker)
    const vendors = await vendorsOf(people.map(person => String(person._id)))
    const team = await Promise.all(people.map(async person => {
      const vendor = vendors.find(entry => entry.user === String(person._id))
      return { _id: person._id, name: person.name, specialty: person.specialty, avatarVersion: person.avatarVersion, perShoot: Boolean(vendor?.perShoot), money: vendor ? await moneyOf(String(person._id)) : null }
    }))
    res.json({ team, payouts: await listPayouts({}), settings: await workSettings() })
  })
  app.put('/api/camera-team/:id', async (req, res) => {
    const { perShoot } = z.object({ perShoot: z.boolean() }).strict().parse(req.body)
    const person = await User.findOne({ _id: id.parse(req.params.id), active: true, deletedAt: null }).lean()
    must(person && isCameraWorker(person), 404, 'Camera person not found.')
    const user = String(person._id)
    if (perShoot) {
      await records.vendors.updateOne({ user }, { $set: { perShoot: true }, $setOnInsert: { title: person.name, contact: person.name, phone: person.phone || '', email: person.email?.includes('@') ? person.email : '',
        category: 'Camera', gstin: '', address: '', notes: 'Paid per shoot. Linked to a CRM login.', owner: req.user.id } }, { upsert: true })
    } else await records.vendors.updateOne({ user }, { $set: { perShoot: false } })
    res.json({ perShoot })
  })
  app.post('/api/payouts/:id/decision', async (req, res) => {
    const data = z.discriminatedUnion('decision', [
      z.object({ version: z.number().int(), decision: z.literal('approve') }).strict(),
      z.object({ version: z.number().int(), decision: z.literal('decline'), comment: z.string().trim().min(3, 'Write why it is declined.').max(1000) }).strict()
    ]).parse(req.body)
    const payoutId = id.parse(req.params.id)
    const { payouts: mode } = await workSettings()
    let status
    await Payout.db.transaction(async session => {
      const payout = await Payout.findById(payoutId).session(session)
      must(payout, 404, 'Request not found.')
      must(payout.__v === data.version && payout.status === 'Pending', 409, 'This request was already handled. Refresh the page.')
      if (data.decision === 'decline') payout.set({ status: 'Declined', comment: data.comment, decidedByName: req.user.name })
      else {
        must(!payout.approvals.some(entry => entry.role === req.user.role), 409, 'Still needed: approval by ' + missingApproval(payout.approvals, mode).join(' and ') + '.')
        payout.approvals.push({ role: req.user.role, by: req.user.id, name: req.user.name, at: new Date() })
        if (isApproved(payout.approvals, mode)) {
          const at = new Date()
          const [bill] = await records.bills.create([{ title: payout.number, vendor: payout.vendor, amount: payout.amount, invoiceDate: todayIndia(), date: inDays(7), status: 'Unpaid', payout: payoutId, owner: req.user.id,
            notes: 'Camera payment for ' + payout.name + '. Approved by ' + payout.approvals.map(entry => entry.name).join(' and ') + '.', history: [{ status: 'Unpaid', action: 'Created from an approved purchase order', actor: req.user.name, actorId: req.user.id, at }] }], { session })
          payout.set({ status: 'Approved', bill: String(bill._id) })
        }
      }
      payout.increment()
      await payout.save({ session })
      status = payout.status
    })
    res.json({ status })
  })
}
