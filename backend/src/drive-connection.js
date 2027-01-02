import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { administrator, must } from './access.js'
import { checkDrive, checkFolder, driveSettings, forgetDriveToken, refusal } from './drive-uploads.js'
import { DriveConnection, SocialApp, SocialSignIn } from './social-models.js'
import { seal, unseal } from './social-secrets.js'

const scope = 'https://www.googleapis.com/auth/drive'
const redirect = () => (process.env.APP_ORIGIN || '').replace(/\/$/, '') + '/api/drive/callback'
const keysInput = z.object({ clientId: z.string().trim().max(300).default(''), secret: z.string().trim().max(500).default('') }).strict()

// The Google app to sign in with: one chosen for Drive, the one saved for YouTube, or the one in the server settings.
async function googleApp() {
  for (const provider of ['drive', 'google']) {
    const saved = await SocialApp.findOne({ provider }).lean(), secret = saved && unseal(saved.secret)
    if (secret) return { clientId: saved.clientId, secret: secret.value, source: provider }
  }
  const { DRIVE_CLIENT_ID: clientId, DRIVE_CLIENT_SECRET: secret } = process.env
  return clientId && secret ? { clientId, secret, source: 'server' } : null
}
const post = values => fetch('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(20_000), body: new URLSearchParams(values) })

export function mountDriveConnection(app) {
  const path = '/api/drive'
  app.use(path, (req, _res, next) => { must(administrator(req.user), 403, 'Administrator access is required.'); next() })
  app.get(path + '/status', async (_req, res) => {
    const [problem, config, google, saved] = await Promise.all([checkDrive(), driveSettings(), googleApp(), DriveConnection.findOne({ key: 'drive' }).select('-secret').lean()])
    res.json({ problem, inCrm: config.inCrm, email: config.inCrm ? saved.email : '', connectedAt: config.inCrm ? saved.connectedAt : null, endsAt: config.inCrm ? saved.endsAt : null,
      clientId: google?.clientId || '', source: google?.source || '', redirect: redirect(), folderUrl: config.folderId ? 'https://drive.google.com/drive/folders/' + config.folderId : '' })
  })
  app.put(path + '/keys', async (req, res) => {
    const { clientId, secret } = keysInput.parse(req.body)
    must(clientId && secret, 422, 'Enter both the client ID and the client secret.')
    await SocialApp.updateOne({ provider: 'drive' }, { $set: { clientId, secret: seal({ value: secret }) } }, { upsert: true })
    res.json({ saved: true })
  })
  app.get(path + '/connect', async (req, res) => {
    const google = await googleApp()
    must(google, 409, 'Add the Google app keys first.')
    const state = randomBytes(24).toString('base64url')
    await SocialSignIn.create({ state, user: req.user.id, provider: 'drive', expires: new Date(Date.now() + 15 * 60_000) })
    res.redirect('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: google.clientId, redirect_uri: redirect(), state, response_type: 'code', access_type: 'offline', prompt: 'consent select_account', scope }))
  })
  // Everything is tested before it replaces the connection that is in use.
  app.get(path + '/callback', async (req, res) => {
    const back = (result, message) => res.redirect('/#social?' + new URLSearchParams({ result, message, drive: '1' }))
    const started = await SocialSignIn.findOneAndDelete({ state: String(req.query.state || ''), user: req.user.id, provider: 'drive', expires: { $gt: new Date() } }).lean()
    if (!started) return back('failed', 'This sign-in expired. Connect Google Drive again.')
    if (!req.query.code) return back('failed', 'Google Drive was not connected, because access was not allowed.')
    try {
      const google = await googleApp()
      const response = await post({ client_id: google.clientId, client_secret: google.secret, redirect_uri: redirect(), code: String(req.query.code), grant_type: 'authorization_code' })
      if (!response.ok) { console.error('Drive connection:', (await refusal(response)).detail); return back('failed', 'Google did not accept the app keys. Check the client ID and secret.') }
      const token = await response.json()
      if (!token.refresh_token) return back('failed', 'Google did not give lasting access. Connect again.')
      if (!String(token.scope || '').split(' ').includes(scope)) return back('failed', 'Drive access was not ticked. Connect again and allow access to Google Drive.')
      const { problem, email } = await checkFolder(token.access_token)
      if (problem) return back('failed', (email ? 'Signed in as ' + email + '. ' : '') + problem)
      // Google adds this number only when the access ends by itself, as it does for an app in Testing.
      const endsAt = token.refresh_token_expires_in ? new Date(Date.now() + token.refresh_token_expires_in * 1000) : null
      await DriveConnection.updateOne({ key: 'drive' }, { $set: { secret: seal({ refresh: token.refresh_token, clientId: google.clientId, clientSecret: google.secret }), email, endsAt, connectedAt: new Date(), connectedBy: req.user.id } }, { upsert: true })
      forgetDriveToken()
      back('connected', 'Google Drive is connected' + (email ? ' as ' + email : '') + '.' + (endsAt ? ' Google will end this access in ' + Math.max(1, Math.round((endsAt - Date.now()) / 86_400_000)) + ' days, because the Google app is still in Testing. Publish the app, then connect once more.' : ''))
    } catch (error) {
      console.error('Drive connection:', error.code || error.name, error.message)
      back('failed', error.written ? error.message : 'Google Drive could not be connected. Try again.')
    }
  })
}
