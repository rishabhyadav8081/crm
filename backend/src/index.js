import { once } from 'node:events'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import mongoose from 'mongoose'
import app from './app.js'
import { closeAlertStreams } from './alerts.js'
import { atlasUri } from './atlas.js'
import { connect } from './db.js'
import { ensureAdmin } from './admin.js'
import { startPosting, stopPosting } from './social-posts.js'
import { ensureJobRoles } from './people.js'
import { startWork, stopWork } from './work.js'

app.locals.databaseMode = 'atlas'
app.locals.apiOnly = process.env.NODE_ENV !== 'production'
const port = Number(process.env.PORT || 3000)
const host = process.env.HOST || '127.0.0.1'
const displayHost = ['127.0.0.1', '0.0.0.0', '::', '::1'].includes(host) ? 'localhost' : host
const localUrl = `http://${displayHost}:${port}`

function printUrls() {
  console.log('[Frontend] %s', app.locals.apiOnly ? 'http://localhost:5173 (npm run dev)' : localUrl)
  console.log('[Backend]  %s/api (health: %s/api/health)', localUrl, localUrl)
}

async function crmAlreadyRunning() {
  try {
    const response = await fetch(localUrl + '/api/health', { signal: AbortSignal.timeout(1500), redirect: 'error' })
    if (![200, 503].includes(response.status)) return false
    const health = await response.json()
    return ['ok', 'database-unavailable'].includes(health.status)
  } catch {
    return false
  }
}

let server
try {
  if (await crmAlreadyRunning()) {
    throw new Error('A CRM server is already running on port ' + port +
      '. Stop it in its original terminal, then run npm start to load the latest API.')
  }

  const database = await connect(atlasUri())
  await ensureAdmin()
  await ensureJobRoles()

  if (!app.locals.apiOnly) {
    // Hostinger builds the frontend before launching the application.
    const built = fileURLToPath(new URL('../../frontend/dist/', import.meta.url))
    if (existsSync(join(built, 'index.html'))) {
      app.locals.frontendDir = built
    } else {
      const frontendDir = mkdtempSync(join(tmpdir(), 'bih-crm-frontend-'))
      process.once('exit', () => rmSync(frontendDir, { recursive: true, force: true }))
      const build = spawnSync('npm', ['run', 'build', '--', '--outDir', frontendDir], { stdio: 'inherit' })
      if (build.error) throw build.error
      if (build.status !== 0) throw new Error('Frontend build failed.')
      app.locals.frontendDir = frontendDir
    }

  }
  server = app.listen(port, host)
  await once(server, 'listening')
  startPosting()
  startWork()
  printUrls()
  console.log('[MongoDB]  %s (Atlas)', database)
  console.log('CRM is running. Keep this terminal open. Ctrl+C stops the server.')
} catch (error) {
  await mongoose.disconnect()
  console.error('CRM startup failed:', error.code === 'EADDRINUSE'
    ? 'Port ' + port + ' is occupied. Stop the running server before starting this CRM build.'
    : error.message)
  process.exitCode = 1
}

if (server?.listening) {
  const stop = () => {
    closeAlertStreams()
    stopPosting()
    stopWork()
    server.close(() => { void mongoose.disconnect() })
  }
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
}
