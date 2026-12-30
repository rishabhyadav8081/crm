import { z } from 'zod'
import { assignsWork, isCameraWorker } from '../../shared/work.js'
import { isDriveLink } from '../../shared/drive-links.js'
import { administrator, must } from './access.js'
import { Task } from './db.js'
import { beginDriveUpload, continueDriveUpload, createDriveFolder, driveChunk, driveFile, driveUploadName } from './drive-uploads.js'
import { downloadFile, showThumbnail, viewFile } from './drive-files.js'
import { MediaFolder, Shoot } from './work-models.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const maxFiles = 300
const name = z.string().trim().min(1, 'Name the folder.').max(120)
const linkInput = z.object({ name: z.string().trim().min(1).max(200), url: z.string().trim().max(1000).refine(isDriveLink, 'Enter a Google Drive file or folder link.') }).strict()
const publicFolder = folder => ({ _id: folder._id, title: folder.title, createdBy: folder.createdBy, createdByName: folder.createdByName, shoot: folder.shoot, createdAt: folder.createdAt,
  files: folder.files.map((file, index) => ({ index, name: file.name, ...(file.fileId ? {} : { link: true }) })) })

export function mountMedia(app) {
  const canAdd = (user, folder) => folder.createdBy === user.id || assignsWork(user)
  async function open(req, { change = false } = {}) {
    const folder = await MediaFolder.findById(id.parse(req.params.id)).lean()
    must(folder, 404, 'This folder is no longer available.')
    if (canAdd(req.user, folder)) return folder
    // An editor or designer opens the camera files of the work they were given.
    must(!change && await Task.exists({ media: String(folder._id), assignees: req.user.id }), 404, 'This folder is no longer available.')
    return folder
  }
  app.get('/api/media', async (req, res) => {
    const query = z.object({ task: id.optional() }).parse(req.query)
    let filter = assignsWork(req.user) ? {} : { createdBy: req.user.id }
    if (query.task) {
      const task = await Task.findOne({ _id: query.task, ...(assignsWork(req.user) ? {} : { assignees: req.user.id }) }).select('media').lean()
      must(task, 404, 'Task not found.')
      filter = { _id: { $in: task.media || [] } }
    }
    const folders = await MediaFolder.find(filter).sort({ createdAt: -1 }).limit(300).lean()
    // Shows managers what is already being worked on.
    const tasks = assignsWork(req.user) && !query.task ? await Task.find({ media: { $in: folders.map(folder => String(folder._id)) } }).select('title media status assignees').lean() : []
    res.json(folders.map(folder => ({ ...publicFolder(folder), ...(assignsWork(req.user) ? { tasks: tasks.filter(task => task.media.includes(String(folder._id))).map(({ _id, title, status, assignees }) => ({ _id, title, status, assignees })) } : {}) })))
  })
  app.post('/api/media', async (req, res) => {
    must(isCameraWorker(req.user) || assignsWork(req.user), 403, 'Only camera people and managers can add camera folders.')
    const data = z.object({ title: name, shoot: id.or(z.literal('')).default('') }).strict().parse(req.body)
    must(!data.shoot || await Shoot.exists({ _id: data.shoot, ...(assignsWork(req.user) ? {} : { 'crew.user': req.user.id }) }), 422, 'Select one of your shoots.')
    res.status(201).json(publicFolder(await MediaFolder.create({ ...data, createdBy: req.user.id, createdByName: req.user.name, files: [] })))
  })
  app.patch('/api/media/:id', async (req, res) => {
    const folder = await open(req, { change: true })
    const { title } = z.object({ title: name }).strict().parse(req.body)
    res.json(publicFolder(await MediaFolder.findByIdAndUpdate(folder._id, { $set: { title } }, { new: true }).lean()))
  })
  // The files stay in Google Drive. Only the CRM's list is removed.
  app.delete('/api/media/:id', async (req, res) => {
    const folder = await open(req, { change: true })
    must(!await Task.exists({ media: String(folder._id) }), 409, 'A task uses this folder, so it cannot be deleted.')
    must(!folder.files.length || administrator(req.user), 403, 'Only an administrator can delete a folder that has files.')
    await MediaFolder.deleteOne({ _id: folder._id })
    res.json({ deleted: true })
  })
  async function attach(folderId, file, user) {
    const saved = await MediaFolder.updateOne({ _id: folderId, ['files.' + (maxFiles - 1)]: { $exists: false }, files: { $not: { $elemMatch: file.fileId ? { fileId: file.fileId } : { url: file.url } } } },
      { $push: { files: { ...file, uploadedBy: user.id, uploadedAt: new Date() } } })
    must(saved.matchedCount || await MediaFolder.exists({ _id: folderId, 'files.url': file.url }), 409, 'A folder can hold up to ' + maxFiles + ' files.')
  }
  const target = req => 'media:' + req.params.id
  app.post('/api/media/:id/drive-uploads', async (req, res) => {
    const folder = await open(req, { change: true })
    const file = driveFile.parse(req.body)
    must(folder.files.length < maxFiles, 409, 'A folder can hold up to ' + maxFiles + ' files.')
    // Each camera folder is also a folder in Drive, so raw files stay together there.
    let parent = folder.driveId
    if (!parent) {
      parent = await createDriveFolder(folder.title + ' - ' + folder.createdByName)
      const kept = await MediaFolder.findOneAndUpdate({ _id: folder._id, driveId: null }, { $set: { driveId: parent } }, { new: true }).lean()
      if (!kept) parent = (await MediaFolder.findById(folder._id).lean())?.driveId || parent
    }
    const started = await beginDriveUpload({ file, parent, target: target(req), owner: req.user.id, nameFor: key => driveUploadName({ title: folder.title, status: 'Raw' }, file.name, key) })
    if (!started.saved) return res.status(201).json(started)
    await attach(folder._id, started.saved, req.user)
    res.status(201).json({ attached: true })
  })
  app.put('/api/media/:id/drive-uploads/:key', driveChunk, async (req, res) => {
    res.json(await continueDriveUpload(req, { target: target(req), authorize: async (_file, session) => { if (!session.result) await open(req, { change: true }) },
      finish: async saved => { await attach(req.params.id, saved, req.user); return { attached: true } } }))
  })
  app.post('/api/media/:id/links', async (req, res) => {
    const folder = await open(req, { change: true })
    await attach(folder._id, linkInput.parse(req.body), req.user)
    res.status(201).json({ attached: true })
  })
  async function fileOf(req) {
    const file = (await open(req)).files[z.coerce.number().int().min(0).max(maxFiles - 1).parse(req.params.index)]
    must(file, 404, 'File not found.')
    return file
  }
  app.get('/api/media/:id/files/:index', async (req, res) => { await downloadFile(req, res, await fileOf(req)) })
  app.get('/api/media/:id/files/:index/view', async (req, res) => { await viewFile(req, res, await fileOf(req)) })
  app.get('/api/media/:id/files/:index/thumbnail', async (req, res) => { await showThumbnail(req, res, await fileOf(req)) })
}
