import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { z } from 'zod'
import { isDriveLink } from '../../shared/drive-links.js'
import { createCalendarDatabase } from './content-calendar-database.js'
import { CalendarItem, MonthlyTarget } from './content-calendar-model.js'
import { mountContentCalendarRoutes } from './content-calendar-routes.js'
import { User, records } from './db.js'
import { beginDriveUpload, continueDriveUpload, driveChunk, driveFile, driveUploadName, openDriveFile } from './drive-uploads.js'

const version = z.number().int().nonnegative()
const claimInput = z.object({ version, claimed: z.boolean() }).strict()
const position = z.coerce.number().int().min(0).max(49)
const versioned = z.object({ version }).strict()
const linkInput = z.object({ name: z.string().trim().min(1).max(200),
  url: z.string().trim().max(1000).refine(isDriveLink, 'Enter a Google Drive file or folder link.') }).strict()

export function mountContentCalendar(app) {
  const { store, targets, readMonth } = createCalendarDatabase({
    Item: CalendarItem, Target: MonthlyTarget, User, Project: records.projects, Client: records.clients
  })
  // Names are included because an assigned social manager may not have the project in their workspace.
  async function monthWithNames(user, month) {
    const items = await readMonth(user, month)
    const titles = async (model, ids) => Object.fromEntries((await model.find({ _id: { $in: [...new Set(ids)] } })
      .select('title').lean()).map(({ _id, title }) => [String(_id), title]))
    const [clients, projects, clientOptions] = await Promise.all([
      titles(records.clients, items.flatMap(item => item.destinations.map(value => value.clientId))),
      titles(records.projects, items.flatMap(item => item.projectId || [])),
      ['admin', 'manager', 'staff'].includes(user.role) ? records.clients.find().select('title').sort({ title: 1 }).lean() : []
    ])
    return { items, clients, projects, clientOptions }
  }
  mountContentCalendarRoutes(app, { store, targets, readMonth: monthWithNames })

  const path = '/api/content-calendar/:id'
  const attach = (req, saved) => store.attach(req.user, req.params.id,
    { ...saved, uploadedBy: req.user.id, uploadedAt: new Date() })

  app.post(path + '/drive-uploads', async (req, res) => {
    const file = driveFile.parse(req.body)
    const item = await store.checkUpload(req.user, req.params.id)
    const started = await beginDriveUpload({ file, target: 'calendar:' + req.params.id, owner: req.user.id,
      nameFor: key => driveUploadName({ title: item.title, status: item.date }, file.name, key) })
    if (!started.saved) return res.status(201).json(started)
    await attach(req, started.saved)
    res.status(201).json({ attached: true })
  })
  app.put(path + '/drive-uploads/:key', driveChunk, async (req, res) => {
    res.json(await continueDriveUpload(req, { target: 'calendar:' + req.params.id,
      authorize: async (_file, session) => { if (!session.result) await store.checkUpload(req.user, req.params.id) },
      finish: async saved => { await attach(req, saved); return { attached: true } } }))
  })
  app.put(path + '/claim', async (req, res) => {
    const { version, claimed } = claimInput.parse(req.body)
    res.json(await store.claim(req.user, req.params.id, version, claimed))
  })
  // Pasted links open with the viewer's own Drive access. They are never fetched with the team's credentials.
  app.post(path + '/links', async (req, res) => {
    res.status(201).json(await attach(req, linkInput.parse(req.body)))
  })
  app.get(path + '/files/:index', async (req, res) => {
    const file = await store.file(req.user, req.params.id, position.parse(req.params.index))
    if (!file.fileId) return res.redirect(file.url)
    const abort = new AbortController()
    res.once('close', () => abort.abort())
    const range = /^bytes=\d*-\d*$/.test(req.get('range') || '') ? req.get('range') : undefined
    const source = await openDriveFile(file.fileId, range, abort.signal)
    res.status(source.status === 206 ? 206 : 200).attachment(file.name).type('application/octet-stream')
    for (const header of ['content-length', 'content-range', 'accept-ranges']) {
      if (source.headers.get(header)) res.set(header, source.headers.get(header))
    }
    try { await pipeline(Readable.fromWeb(source.body), res) }
    catch (error) { if (!abort.signal.aborted) console.error('Calendar download interrupted', error.code || error.name) }
  })
  app.delete(path + '/files/:index', async (req, res) => {
    const { version } = versioned.parse(req.body)
    res.json(await store.detach(req.user, req.params.id, version, position.parse(req.params.index)))
  })
  app.delete(path, async (req, res) => {
    const { version } = versioned.parse(req.body)
    await store.remove(req.user, req.params.id, version)
    res.json({ deleted: true })
  })
}
