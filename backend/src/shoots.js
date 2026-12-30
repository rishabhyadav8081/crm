import { z } from 'zod'
import { assignsWork, isCameraWorker } from '../../shared/work.js'
import { management, must } from './access.js'
import { User, records } from './db.js'
import { listPayouts, lockMoney, moneyOf, vendorsOf } from './payouts.js'
import { clock } from './tasks.js'
import { Shoot } from './work-models.js'
import { todayIndia } from './work-settings.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const version = z.number().int().nonnegative()
const shootInput = z.object({
  title: z.string().trim().min(1).max(160), clients: z.array(id).min(1, 'Select at least one client.').max(20).transform(values => [...new Set(values)]),
  date: z.iso.date(), time: clock, endTime: clock.or(z.literal('')).default(''), location: z.string().trim().max(300).default(''), notes: z.string().trim().max(2000).default(''),
  crew: z.array(z.object({ user: id, people: z.number().int().min(1).max(50).default(1) }).strict()).max(20).default([])
}).strict().refine(data => !data.endTime || data.endTime > data.time, 'The end time must be after the start time.')
const note = (user, action, text = '') => ({ action, note: text, by: user.id, name: user.name, at: new Date() })
// Camera people see when and where to be, and nothing else.
const forCamera = ({ _id, title, date, time, endTime, location, status, pay }, user) => ({ _id, title, date, time, endTime, location, status, amount: pay?.find(entry => entry.user === user)?.amount })

async function checkedCrew(crew, before = []) {
  const ids = crew.map(entry => entry.user)
  must(new Set(ids).size === ids.length, 422, 'Select each camera person once.')
  const added = ids.filter(user => !before.some(entry => entry.user === user))
  const people = await User.find({ _id: { $in: added }, active: true, deletedAt: null }).select('duties specialty').lean()
  must(people.length === added.length && people.every(isCameraWorker), 422, 'Select active camera people.')
  const paid = new Set((await vendorsOf(ids)).filter(vendor => vendor.perShoot).map(vendor => vendor.user))
  // Only a camera vendor can bring more people.
  return crew.map(({ user, people: count }) => ({ user, people: paid.has(user) ? count : 1 }))
}
const conflict = error => { if (error.name === 'VersionError') must(false, 409, 'This shoot changed. Refresh and try again.'); throw error }
const summary = shoot => ({ ...shoot, version: shoot.__v, __v: undefined, updatedAt: undefined })

export function mountShoots(app) {
  // ---- A camera person's own page.
  app.get('/api/camera/me', async (req, res) => {
    const user = req.user.id
    const [shoots, [vendor]] = await Promise.all([Shoot.find({ 'crew.user': user, status: { $ne: 'Cancelled' } }).sort({ date: 1, time: 1 }).limit(1000).lean(), vendorsOf([user])])
    res.json({ today: todayIndia(), shoots: shoots.map(shoot => forCamera(shoot, user)), money: vendor ? await moneyOf(user) : null,
      payouts: vendor ? (await listPayouts({ user })).map(({ _id, number, amount, date, status, comment, paid }) => ({ _id, number, amount, date, status, comment, paid })) : [] })
  })

  app.use('/api/shoots', (req, _res, next) => { must(assignsWork(req.user), 403, 'Only a manager, admin or social media manager can arrange shoots.'); next() })
  app.get('/api/shoots', async (req, res) => {
    const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).parse(req.query.month)
    const [shoots, open, people, clients] = await Promise.all([
      Shoot.find({ date: { $gte: month + '-01', $lte: month + '-31' } }).sort({ date: 1, time: 1 }).lean(),
      // Past shoots that nobody has closed yet, from any month.
      Shoot.find({ status: 'Planned', date: { $lt: todayIndia() } }).sort({ date: 1, time: 1 }).limit(50).lean(),
      User.find({ active: true, deletedAt: null, role: { $ne: 'client' } }).select('name duties specialty').sort({ name: 1 }).lean(),
      records.clients.find().select('title').sort({ title: 1 }).lean()
    ])
    const camera = people.filter(isCameraWorker)
    const paid = new Set((await vendorsOf(camera.map(person => String(person._id)))).filter(vendor => vendor.perShoot).map(vendor => vendor.user))
    const names = await User.find({ _id: { $in: [...shoots, ...open].flatMap(shoot => shoot.crew.map(entry => entry.user)) } }).select('name').lean()
    res.json({ today: todayIndia(), shoots: shoots.map(summary), open: open.map(summary), clients, names: Object.fromEntries(names.map(person => [person._id, person.name])),
      camera: camera.map(person => ({ _id: person._id, name: person.name, perShoot: paid.has(String(person._id)) })) })
  })
  const validClients = async clients => must(await records.clients.countDocuments({ _id: { $in: clients } }) === clients.length, 422, 'Select clients that still exist.')
  app.post('/api/shoots', async (req, res) => {
    const data = shootInput.parse(req.body)
    await validClients(data.clients)
    const saved = await Shoot.create({ ...data, crew: await checkedCrew(data.crew), owner: req.user.id, history: [note(req.user, 'Planned')] })
    res.status(201).json(summary(saved.toObject()))
  })
  async function load(req, session = null) {
    const { version: expected } = z.object({ version }).parse(req.body)
    const shoot = await Shoot.findById(id.parse(req.params.id)).session(session)
    must(shoot, 404, 'This shoot no longer exists.')
    must(shoot.__v === expected, 409, 'This shoot changed. Refresh and try again.')
    return shoot
  }
  app.patch('/api/shoots/:id', async (req, res) => {
    const { version: _version, ...body } = req.body || {}
    const shoot = await load(req)
    must(shoot.status !== 'Done', 409, 'This shoot is done, so its details are fixed.')
    const data = shootInput.parse(body)
    await validClients(data.clients)
    const moved = data.date !== shoot.date || data.time !== shoot.time ? shoot.date + ' ' + shoot.time + ' → ' + data.date + ' ' + data.time : ''
    shoot.set({ ...data, crew: await checkedCrew(data.crew, shoot.crew), status: 'Planned' })
    shoot.history.push(moved ? note(req.user, 'Rescheduled', moved) : note(req.user, 'Edited'))
    await shoot.save().catch(conflict)
    res.json(summary(shoot.toObject()))
  })
  app.put('/api/shoots/:id/reschedule', async (req, res) => {
    const { date, time, reason } = z.object({ version, date: z.iso.date(), time: clock.optional(), reason: z.string().trim().max(300).default('') }).strict().parse(req.body)
    const shoot = await load(req)
    must(shoot.status !== 'Done', 409, 'This shoot is already done.')
    const old = shoot.date + ' ' + shoot.time, start = time || shoot.time
    shoot.set({ date, time: start, status: 'Planned', ...(shoot.endTime && shoot.endTime <= start ? { endTime: '' } : {}) })
    shoot.history.push(note(req.user, 'Rescheduled', old + ' → ' + date + ' ' + start + (reason ? '. ' + reason : '')))
    await shoot.save().catch(conflict)
    res.json(summary(shoot.toObject()))
  })
  app.put('/api/shoots/:id/cancel', async (req, res) => {
    const { reason } = z.object({ version, reason: z.string().trim().max(300).default('') }).strict().parse(req.body)
    const shoot = await load(req)
    must(shoot.status === 'Planned', 409, 'Only a planned shoot can be cancelled.')
    shoot.status = 'Cancelled'
    shoot.history.push(note(req.user, 'Cancelled', reason))
    await shoot.save().catch(conflict)
    res.json(summary(shoot.toObject()))
  })
  // Marking a shoot done, or correcting what was paid for it. People who are paid per shoot need an amount.
  app.put('/api/shoots/:id/done', async (req, res) => {
    const { pay } = z.object({ version, pay: z.array(z.object({ user: id, people: z.number().int().min(1).max(50).default(1), amount: z.number().int().min(0).max(100_000_000_000) }).strict()).max(20).default([]) }).strict().parse(req.body)
    let saved
    await Shoot.db.transaction(async session => {
      const shoot = await load(req, session)
      must(shoot.status !== 'Cancelled', 409, 'Reschedule this shoot first. It was cancelled.')
      const correcting = shoot.status === 'Done'
      must(!correcting || management(req.user), 403, 'Only a manager or admin can correct a payment.')
      must(shoot.date <= todayIndia(), 422, 'This shoot is in the future. Reschedule it if it happened earlier.')
      const vendors = await vendorsOf(shoot.crew.map(entry => entry.user))
      const paid = new Set([...vendors.filter(vendor => vendor.perShoot).map(vendor => vendor.user), ...(shoot.pay || []).map(entry => entry.user)])
      must(pay.length === paid.size && pay.every(entry => paid.has(entry.user)) && new Set(pay.map(entry => entry.user)).size === pay.length, 422, 'Enter the payment for each camera person who is paid per shoot.')
      const users = pay.map(entry => entry.user)
      await lockMoney(users, session)
      shoot.set({ status: 'Done', pay, doneAt: shoot.doneAt || new Date() })
      shoot.history.push(note(req.user, correcting ? 'Payment corrected' : 'Marked done'))
      shoot.increment()
      await shoot.save({ session })
      if (correcting) for (const user of users) must((await moneyOf(user, session)).available >= 0, 409, 'This is less than what was already withdrawn.')
      saved = shoot.toObject()
    }).catch(conflict)
    res.json(summary(saved))
  })
  app.delete('/api/shoots/:id', async (req, res) => {
    must(management(req.user), 403, 'Manager access is required.')
    const shoot = await load(req)
    must(shoot.status !== 'Done', 409, 'A finished shoot cannot be deleted, because payments may depend on it.')
    await shoot.deleteOne()
    res.json({ deleted: true })
  })
}
