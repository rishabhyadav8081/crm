import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { autoPlatforms, profileLink, providers } from '../../shared/social.js'
import { administrator, management, must } from './access.js'
import { records } from './db.js'
import { createInvite, invitePlatforms } from './social-invites.js'
import { appFor } from './social-posts.js'
import { ClientSocial, SocialAccount, SocialApp, SocialImage, SocialSignIn } from './social-models.js'
import { signIns, SocialError } from './social-platforms.js'
import { seal } from './social-secrets.js'

const id = z.string().regex(/^[a-f\d]{24}$/)
const provider = z.enum(Object.keys(providers))
const appInput = z.object({ clientId: z.string().trim().min(3).max(300), secret: z.string().trim().max(500).default(''), configId: z.string().trim().max(60).regex(/^\d*$/, 'The configuration ID has only numbers.').default('') })
const profilesInput = z.object({ profiles: z.partialRecord(z.enum(autoPlatforms), z.object({ link: z.string().trim().max(300).default(''), account: id.or(z.literal('')).default('') })) })
const redirectFor = name => (process.env.APP_ORIGIN || '').replace(/\/$/, '') + '/api/social/callback/' + name
const day = 86_400_000

export function mountSocial(app) {
  const path = '/api/social'
  // Covers are chosen while scheduling, so everyone who schedules content can add one.
  app.post(path + '/covers', async (req, res) => {
    must(req.user.role !== 'client', 403, 'Access denied.')
    const { image } = z.object({ image: z.string().max(3_500_000).regex(/^[A-Za-z0-9+/]+={0,2}$/) }).parse(req.body)
    const bytes = Buffer.from(image, 'base64')
    must(bytes.length <= 2_000_000 && bytes[0] === 0xFF && bytes[1] === 0xD8 && bytes[2] === 0xFF, 422, 'Use a picture for the cover.')
    const saved = await SocialImage.create({ owner: req.user.id, bytes })
    res.status(201).json({ id: saved.id })
  })
  app.get(path + '/covers/:id', async (req, res) => {
    must(req.user.role !== 'client', 403, 'Access denied.')
    const image = await SocialImage.findById(id.parse(req.params.id))
    must(image, 404, 'Cover not found.')
    res.set('Cache-Control', 'private, max-age=86400').type('jpeg').send(image.bytes)
  })

  // ---- Managers connect accounts and choose which one belongs to each client.
  app.use(path, (req, _res, next) => { must(management(req.user), 403, 'Manager access is required.'); next() })
  app.get(path, async (_req, res) => {
    const [accounts, chosen, clients] = await Promise.all([SocialAccount.find().select('-secret').sort({ platform: 1, name: 1 }).lean(), ClientSocial.find().lean(), records.clients.find().select('title').sort({ title: 1 }).lean()])
    const owner = new Map(chosen.flatMap(entry => Object.values(entry.profiles || {}).filter(profile => profile?.account).map(profile => [profile.account, entry.client])))
    const apps = {}
    for (const name of Object.keys(providers)) {
      const found = await appFor(name)
      apps[name] = { ready: Boolean(found), shared: Boolean(found?.shared), clientId: found && !found.shared ? found.clientId : '', configId: found?.configId || '', redirect: redirectFor(name) }
    }
    res.json({ apps, clients, profiles: Object.fromEntries(chosen.map(entry => [entry.client, entry.profiles || {}])),
      accounts: accounts.map(({ _id, platform, name, handle, url, expiresAt, problem }) => ({ _id, platform, name, handle, url, client: owner.get(String(_id)) || '',
        problem: problem || (platform === 'LinkedIn' && expiresAt && expiresAt < new Date(Date.now() + 7 * day) ? 'Access ends soon. Connect again.' : '') })) })
  })
  app.put(path + '/apps/:provider', async (req, res) => {
    must(administrator(req.user), 403, 'Only an administrator can change app keys.')
    const name = provider.parse(req.params.provider), { clientId, secret, configId } = appInput.parse(req.body)
    const current = await SocialApp.findOne({ provider: name }).lean()
    must(secret || current?.clientId === clientId, 422, 'Enter the app secret.')
    await SocialApp.updateOne({ provider: name }, { $set: { clientId, configId, ...(secret ? { secret: seal({ value: secret }) } : {}) } }, { upsert: true })
    res.json({ saved: true })
  })
  app.get(path + '/connect/:provider', async (req, res) => {
    const name = provider.parse(req.params.provider)
    const settings = await appFor(name)
    must(settings, 409, 'An admin must add the ' + providers[name].label + ' app keys first.')
    const client = id.safeParse(req.query.client).data || ''
    const state = randomBytes(24).toString('base64url'), verifier = randomBytes(48).toString('base64url')
    await SocialSignIn.create({ state, user: req.user.id, provider: name, client, verifier, expires: new Date(Date.now() + 15 * 60_000) })
    res.redirect(signIns[name].address({ app: settings, redirect: redirectFor(name), state, verifier }))
  })
  app.get(path + '/callback/:provider', async (req, res) => {
    const name = provider.parse(req.params.provider)
    const started = await SocialSignIn.findOneAndDelete({ state: String(req.query.state || ''), user: req.user.id, provider: name, expires: { $gt: new Date() } }).lean()
    const back = (result, message = '') => res.redirect('/#social?' + new URLSearchParams({ result, message, ...(started?.client ? { client: started.client } : {}) }))
    if (!started) return back('failed', 'This sign-in expired. Connect again.')
    if (!req.query.code) return back('failed', 'Nothing was connected, because access was not allowed.')
    try {
      const accounts = await signIns[name].accounts({ app: await appFor(name), redirect: redirectFor(name), code: String(req.query.code), verifier: started.verifier })
      if (!accounts.length) return back('failed', name === 'meta' ? 'No Facebook Page was shared. Connect again and select every Page.' : 'This sign-in has no ' + providers[name].label + ' page or channel that it manages.')
      for (const { secret, platform, externalId, ...account } of accounts) {
        await SocialAccount.updateOne({ platform, externalId }, { $set: { ...account, secret: seal(secret), problem: '', connectedBy: req.user.id } }, { upsert: true })
      }
      back('connected', accounts.length === 1 ? accounts[0].name + ' is connected.' : accounts.length + ' accounts are connected.')
    } catch (error) {
      if (!(error instanceof SocialError)) console.error('Connecting failed', name, error.code || error.name)
      back('failed', error instanceof SocialError ? error.message : 'The account could not be connected. Try again.')
    }
  })
  app.delete(path + '/accounts/:id', async (req, res) => {
    const account = id.parse(req.params.id)
    for (const platform of autoPlatforms) await ClientSocial.updateMany({ ['profiles.' + platform + '.account']: account }, { $set: { ['profiles.' + platform + '.account']: '' } })
    await SocialAccount.deleteOne({ _id: account })
    res.json({ deleted: true })
  })
  app.post(path + '/clients/:id/invites', async (req, res) => {
    const client = id.parse(req.params.id), { platform } = z.object({ platform: z.enum(Object.keys(invitePlatforms)) }).parse(req.body)
    must(await records.clients.exists({ _id: client }), 404, 'Client not found.')
    const settings = await appFor(invitePlatforms[platform])
    // The Drive app cannot be used here: clients would only see an error from Google.
    must(settings && !settings.shared, 409, 'An admin must add the ' + platform + ' app keys first.')
    res.status(201).json(await createInvite({ client, platform, user: req.user.id }))
  })
  app.put(path + '/clients/:id', async (req, res) => {
    const client = id.parse(req.params.id), { profiles } = profilesInput.parse(req.body)
    must(await records.clients.exists({ _id: client }), 404, 'Client not found.')
    const changes = {}
    for (const [platform, { link, account }] of Object.entries(profiles)) {
      const address = profileLink(platform, link)
      must(address !== null, 422, 'Enter a ' + platform + ' link' + (platform === 'LinkedIn' ? '.' : ' or username.'))
      if (account) {
        must(await SocialAccount.exists({ _id: account, platform }), 422, 'Select a connected ' + platform + ' account.')
        const other = await ClientSocial.findOne({ client: { $ne: client }, ['profiles.' + platform + '.account']: account }).lean()
        const title = other && (await records.clients.findById(other.client).select('title').lean())?.title
        must(!other, 409, 'This ' + platform + ' account already belongs to ' + (title || 'another client') + '. Remove it there first.')
      }
      changes['profiles.' + platform] = { link: address, account }
    }
    await ClientSocial.updateOne({ client }, { $set: changes }, { upsert: true })
    res.json({ saved: true })
  })
}
