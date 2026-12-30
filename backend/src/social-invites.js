import { createHash, randomBytes } from 'node:crypto'
import { providers } from '../../shared/social.js'
import { records } from './db.js'
import { publicPage } from './policies.js'
import { appFor } from './social-posts.js'
import { ClientSocial, SocialAccount, SocialInvite, SocialSignIn } from './social-models.js'
import { signIns, SocialError } from './social-platforms.js'
import { seal, unseal } from './social-secrets.js'

// Links that let a client connect their own accounts without a CRM login. The Facebook link also connects the Page's Instagram account.
export const invitePlatforms = { YouTube: 'google', Facebook: 'meta' }
const words = {
  YouTube: { heading: 'Connect your YouTube channel', what: 'the YouTube channel', app: 'Brands in House CRM', company: 'Google', owner: 'Sign in with the Google account that <strong>owns</strong> the channel. Accounts that only manage it cannot connect it.',
    allow: ['See your channel’s name and basic details.', 'Upload and manage videos on your channel.'], last: 'Allow both YouTube permissions.', never: 'Your email messages, files or payments.',
    none: 'This Google account does not own a YouTube channel. Sign in with the account that owns it.', terms: '<a href="https://www.youtube.com/t/terms" rel="noopener noreferrer">YouTube Terms of Service</a>' },
  Facebook: { heading: 'Connect Facebook and Instagram', what: 'the Facebook Page and Instagram account', app: 'BIH Cliping', company: 'Facebook', owner: 'Sign in with the Facebook profile that has <strong>full control</strong> of the Page. The Instagram account must be a professional account linked to that Page.',
    allow: ['See the Pages and Instagram accounts that you select.', 'Publish posts, photos, videos and reels on them.'], last: 'Select the Page <strong>and</strong> its Instagram account, and leave every permission on.', never: 'Your private messages, friends or payments.',
    none: 'No Facebook Page was shared. Select your Page when Facebook asks, and use a profile that has full control of it.', terms: '<a href="https://www.facebook.com/terms.php" rel="noopener noreferrer">Facebook Terms of Service</a>' }
}
const lasts = 7 * 86_400_000
const origin = () => (process.env.APP_ORIGIN || '').replace(/\/$/, '')
const redirectFor = name => origin() + '/api/social/callback/' + name
const hash = value => createHash('sha256').update(String(value)).digest('hex')
const text = value => String(value ?? '').replace(/[&<>"']/g, letter => '&#' + letter.charCodeAt(0) + ';')
const cookieName = 'bih_connect'
const cookie = { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/' }

export async function createInvite({ client, platform, user }) {
  const token = randomBytes(24).toString('base64url'), expires = new Date(Date.now() + lasts)
  // Only the newest link works, so a link sent to the wrong person can be replaced.
  await SocialInvite.deleteMany({ client, platform, used: null })
  await SocialInvite.create({ hash: hash(token), client, platform, createdBy: user, expires })
  return { url: origin() + '/connect/' + token, expires }
}

const show = (res, status, title, body) => res.status(status).set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' }).type('html').send(publicPage({ title, body }))
const ended = res => show(res, 410, 'This link no longer works', '<p>It may have expired or been replaced. Ask Brands in House for a new link.</p>')
const find = async token => {
  const invite = await SocialInvite.findOne({ hash: hash(token), expires: { $gt: new Date() } }).lean()
  const client = invite && await records.clients.findById(invite.client).select('title').lean()
  return client ? { ...invite, title: client.title } : null
}
const finished = (res, invite) => show(res, 200, 'You are connected', '<p><strong>' + text(invite.channel) + '</strong> is connected for ' + text(invite.title) + '. You can close this page.</p><p>To remove access later, see <a href="/data-deletion">how to delete your data</a>.</p>')

const failed = (res, message) => show(res, 422, 'Nothing was connected', '<p>' + text(message) + '</p><p>Open the link from Brands in House again to try once more.</p>')
const browserOf = req => req.get('cookie')?.match(new RegExp('(?:^|;\\s*)' + cookieName + '=([\\w-]+)'))?.[1] || ''
const label = account => account.platform === 'Instagram' ? '@' + account.handle : account.name

// Saves the accounts for the client. A link works only once, even if two pages finish at the same moment.
async function connect(res, invite, title, accounts) {
  for (const { platform, externalId } of accounts) {
    const known = await SocialAccount.findOne({ platform, externalId }).select('_id').lean()
    if (known && await ClientSocial.exists({ client: { $ne: invite.client }, ['profiles.' + platform + '.account']: String(known._id) })) return failed(res, 'This ' + platform + ' account is already connected for another business. Tell Brands in House.')
  }
  const channel = accounts.map(label).join(' and ')
  const claimed = await SocialInvite.updateOne({ _id: invite._id, used: null }, { $set: { used: new Date(), channel }, $unset: { choices: 1, chooser: 1, chooseBy: 1 } })
  if (!claimed.modifiedCount) return ended(res)
  const changes = {}
  for (const { secret, platform, externalId, page: _page, ...details } of accounts) {
    const account = await SocialAccount.findOneAndUpdate({ platform, externalId }, { $set: { ...details, secret: seal(secret), problem: '', connectedBy: 'client-link' } }, { upsert: true, new: true })
    changes['profiles.' + platform] = { link: details.url, account: account.id }
  }
  await ClientSocial.updateOne({ client: invite.client }, { $set: changes }, { upsert: true })
  finished(res, { title, channel })
}

// Mounted before the sign-in check, because clients open these pages without an account.
export function mountInvites(app) {
  app.get('/connect/:token', async (req, res) => {
    const invite = await find(req.params.token)
    if (!invite) return ended(res)
    if (invite.used) return finished(res, invite)
    const say = words[invite.platform]
    show(res, 200, say.heading, `
<p>Brands in House asks to connect ${say.what} of <strong>${text(invite.title)}</strong>, so that our team can publish the content planned for you.</p>
<h2>What you allow</h2>
<ul>${say.allow.map(item => '<li>' + item + '</li>').join('')}</ul>
<h2>What we never get</h2>
<ul><li>Your ${say.company} password. You enter it only on ${say.company}’s own page.</li><li>${say.never}</li></ul>
<h2>Before you start</h2>
<ul><li>${say.owner}</li><li>${say.company} shows the name <strong>${say.app}</strong>${invite.platform === 'YouTube' ? ', and may say that it has not verified the app yet' : ''}. If you are not sure, ask us before you continue.</li><li>${say.last}</li></ul>
<p><a class="button" href="/connect/${encodeURIComponent(req.params.token)}/start" rel="nofollow">Continue to ${say.company}</a></p>
<p>By continuing you agree to our <a href="/terms">terms</a> and the ${say.terms}. Our <a href="/privacy">privacy policy</a> explains how we use this access. You can remove it at any time.</p>`)
  })
  app.get('/connect/:token/start', async (req, res) => {
    const invite = await find(req.params.token)
    if (!invite) return ended(res)
    if (invite.used) return finished(res, invite)
    const name = invitePlatforms[invite.platform], settings = await appFor(name)
    if (!settings || settings.shared) return show(res, 503, 'Not ready yet', '<p>' + text(providers[name].label) + ' is not set up yet. Tell Brands in House and try again later.</p>')
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url'), browser = randomBytes(24).toString('base64url')
    await SocialSignIn.create({ state, user: 'invite:' + hash(browser), provider: name, client: invite.client, invite: String(invite._id), verifier, expires: new Date(Date.now() + 15 * 60_000) })
    res.set('Cache-Control', 'no-store').cookie(cookieName, browser, { ...cookie, maxAge: 15 * 60_000 })
    res.redirect(signIns[name].address({ app: settings, redirect: redirectFor(name), state, verifier }))
  })
  // The team's own sign-ins return to the same address and are handled after the sign-in check.
  app.get('/api/social/callback/:provider', async (req, res, next) => {
    const state = String(req.query.state || '')
    if (!state || !await SocialSignIn.exists({ state, invite: { $exists: true } })) return next()
    const browser = hash(browserOf(req))
    const started = await SocialSignIn.findOneAndDelete({ state, user: 'invite:' + browser, provider: String(req.params.provider), expires: { $gt: new Date() } }).lean()
    if (!started) return failed(res, 'This sign-in expired, or it was started in another browser.')
    const invite = await SocialInvite.findOne({ _id: started.invite, used: null, expires: { $gt: new Date() } }).lean()
    const client = invite && await records.clients.findById(invite.client).select('title').lean()
    if (!client) return ended(res)
    if (!req.query.code) return failed(res, 'Access was not allowed.')
    try {
      const accounts = await signIns[started.provider].accounts({ app: await appFor(started.provider), redirect: redirectFor(started.provider), code: String(req.query.code), verifier: started.verifier })
      // A Facebook Page and its Instagram account belong together.
      const keyOf = account => account.page || account.externalId
      const groups = [...new Set(accounts.map(keyOf))].map(key => accounts.filter(account => keyOf(account) === key))
      if (!groups.length) return failed(res, words[invite.platform].none)
      if (groups.length === 1) return await connect(res, invite, client.title, groups[0])
      await SocialInvite.updateOne({ _id: invite._id }, { $set: { choices: seal(groups), chooser: browser, chooseBy: new Date(Date.now() + 15 * 60_000) } })
      show(res, 200, 'Which one is for ' + text(client.title) + '?', '<p>You shared more than one. Choose the one that Brands in House will publish on. We do not save the others.</p>'
        + groups.map((group, index) => '<form method="post" action="/connect/choose/' + index + '"><button class="choice"><strong>' + text(group[0].name) + '</strong><span>' + text(group.map(account => account.platform + (account.platform === 'Instagram' ? ' @' + account.handle : '')).join(' and ')) + '</span></button></form>').join(''))
    } catch (error) {
      if (!(error instanceof SocialError)) console.error('Connecting from a client link failed', error.code || error.name)
      failed(res, error instanceof SocialError ? error.message : 'Something went wrong on our side.')
    }
  })
  app.post('/connect/choose/:index', async (req, res) => {
    const invite = await SocialInvite.findOne({ chooser: hash(browserOf(req)), chooseBy: { $gt: new Date() }, used: null, expires: { $gt: new Date() } }).lean()
    const client = invite && await records.clients.findById(invite.client).select('title').lean()
    const group = client && unseal(invite.choices)?.[Number(req.params.index)]
    if (!group) return failed(res, 'This choice expired.')
    await connect(res, invite, client.title, group)
  })
}
