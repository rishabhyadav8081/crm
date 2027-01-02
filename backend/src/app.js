import express from 'express'
import helmet from 'helmet'
import mongoose from 'mongoose'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { must } from './access.js'
import { mountAuth } from './auth.js'
import { mountClientBilling } from './client-billing.js'
import { mountPolicies } from './policies.js'
import { mountSocial } from './social.js'
import { mountInvites } from './social-invites.js'
import { mountSocialLook } from './social-look.js'
import { mountSocialFiles } from './social-files.js'
import { mountClientPortal } from './client-portal.js'
import { mountPeople } from './people.js'
import { mountAlerts } from './alerts.js'
import { mountWorkspace } from './workspace.js'
import { mountDriveUploads } from './drive-uploads.js'
import { mountDriveConnection } from './drive-connection.js'
import { mountTasks } from './tasks.js'
import { mountWork } from './work.js'
import { mountTransfers } from './transfers.js'
import { mountPayouts } from './payouts.js'
import { mountShoots } from './shoots.js'
import { mountMedia } from './media.js'
import { mountClients } from './clients.js'
import { mountCampaigns } from './campaigns.js'
import { mountContentCalendar } from './content-calendar.js'

const app = express()
const production = process.env.NODE_ENV === 'production'
const port = process.env.PORT || '3000'
const loopbackHosts = ['localhost', '127.0.0.1']
const localOrigins = loopbackHosts.flatMap(host => [
  `http://${host}:${port}`, `http://${host}:5173`
])


if (production && !process.env.APP_ORIGIN?.startsWith('https://')) {
  throw new Error('Set APP_ORIGIN to the public HTTPS origin in production.')
}
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1)
app.disable('x-powered-by')
// blob: lets people preview files on their own device before uploading them.
app.use(helmet({ contentSecurityPolicy: { directives: { imgSrc: ["'self'", 'data:', 'blob:'], mediaSrc: ["'self'", 'blob:'] } } }))
app.patch('/api/me', express.json({ limit: '300kb' }))
app.patch('/api/records/projects/:id', express.json({ limit: '800kb' }))
app.post(['/api/records/projects', '/api/workflow-templates'], express.json({ limit: '800kb' }))
app.put('/api/workflow-templates/:id', express.json({ limit: '800kb' }))
app.post('/api/client-billing/import', express.json({ limit: '800kb' }))
app.post('/api/social/covers', express.json({ limit: '4mb' }))
app.put(/^\/api\/content-calendar\/[a-f\d]{24}\/publish$/, express.json({ limit: '800kb' }))
app.use('/api', express.json({ limit: '32kb' }))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origins = production
      ? [process.env.APP_ORIGIN]
      : [process.env.APP_ORIGIN, ...localOrigins].filter(Boolean)
    must(origins.includes(req.get('origin')), 403, 'Request origin is not permitted.')
    const driveChunk = req.method === 'PUT' && /^\/(?:projects|content-calendar|media|client-files)\/[a-f\d]{24}\/drive-uploads\/[a-f\d-]{36}$/.test(req.path)
    must(req.is(driveChunk ? 'application/octet-stream' : 'application/json'), 415, 'Send an application/json request.')
  }
  next()
})
app.get('/api/health', (_req, res) => {
  const connected = mongoose.connection.readyState === 1
  res.status(connected ? 200 : 503).json({ status: connected ? 'ok' : 'database-unavailable', databaseMode: app.locals.databaseMode, campaignAllocations: true, stageContributors: true, namedSubstages: true })
})
mountInvites(app)
mountAuth(app)
mountPeople(app)
mountAlerts(app)
mountWorkspace(app)
mountDriveUploads(app)
mountDriveConnection(app)
mountTasks(app)
mountWork(app)
mountTransfers(app)
mountPayouts(app)
mountShoots(app)
mountMedia(app)
mountClients(app)
mountCampaigns(app)
mountContentCalendar(app)
mountClientPortal(app)
mountClientBilling(app)
mountSocialLook(app)
mountSocial(app)
mountSocialFiles(app)
mountPolicies(app)

app.use('/api', (_req, res) => res.status(404).json({ error: 'Endpoint not found.' }))
const dist = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
let staticRoot
let serveStatic
app.use((req, res, next) => {
  if (app.locals.apiOnly) return next()
  const root = app.locals.frontendDir || dist
  if (root !== staticRoot) {
    staticRoot = root
    serveStatic = express.static(root, {
      index: false,
      setHeaders(response, path) {
        if (path.endsWith('/index.html')) response.setHeader('Cache-Control', 'no-cache')
      }
    })
  }
  return serveStatic(req, res, next)
})
app.use('/assets', (_req, res) => res.sendStatus(404))
app.get('/{*path}', (_req, res) => {
  res.set('Cache-Control', 'no-cache')
  if (app.locals.apiOnly) return res.status(404).json({ error: 'Open the CRM frontend at http://localhost:5173.' })
  res.sendFile('index.html', { root: app.locals.frontendDir || dist })
})
app.use((error, _req, res, _next) => {
  if (error instanceof z.ZodError) {
    const issue = error.issues[0]
    return res.status(422).json({ error: [issue.path.join('.'), issue.message].filter(Boolean).join(' — ') })
  }
  if (error.code === 11000) return res.status(409).json({ error: 'A record with those details already exists.' })
  const status = error.status || 500
  if (error.name === 'MongoServerSelectionError' || error.name === 'MongooseServerSelectionError' || error.name === 'MongoNetworkError') {
    return res.status(503).json({ error: 'The CRM database is temporarily unavailable. Try again shortly.' })
  }
  if (status >= 500) console.error(error.written ? error.message : error, error.detail || '')
  res.status(status).json({ error: status >= 500 && !error.written ? 'Something went wrong on the server.' : error.message, ...(error.setup ? { setup: true } : {}) })
})

export default app
