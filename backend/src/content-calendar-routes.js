import { z } from 'zod'
import { must } from './access.js'

const version = z.number().int().nonnegative()
const mutation = z.object({ version, data: z.unknown() }).strict()
const assignment = z.object({ version, socialManagerIds: z.array(z.string()).max(100) }).strict()
const readiness = z.object({ version, ready: z.boolean() }).strict()

// Dependencies must load the authenticated user, projects and client scope on the server.
// Do not mount until upload, download and integration tests are complete.
export function mountContentCalendarRoutes(app, { store, readMonth, targets }) {
    app.use('/api/content-calendar', (req, _res, next) => { must(req.user?.id && req.user.active && !req.user.deletedAt, 401, 'Sign in with an active account to continue.'); next() })
    app.get('/api/content-calendar', async (req, res) => { res.json(await readMonth(req.user, req.query.month)) })
    app.post('/api/content-calendar', async (req, res) => { res.status(201).json(await store.create(req.user, req.body)) })
    app.patch('/api/content-calendar/:id', async (req, res) => { const { version, data } = mutation.parse(req.body); res.json(await store.edit(req.user, req.params.id, version, data)) })
    app.put('/api/content-calendar/:id/social-managers', async (req, res) => { const { version, socialManagerIds } = assignment.parse(req.body); res.json(await store.assign(req.user, req.params.id, version, socialManagerIds)) })
    app.put('/api/content-calendar/:id/ready', async (req, res) => { const { version, ready } = readiness.parse(req.body); res.json(await store.ready(req.user, req.params.id, version, ready)) })
    app.put('/api/content-calendar/:id/destination', async (req, res) => { const { version, data } = mutation.parse(req.body); res.json(await store.post(req.user, req.params.id, version, data, new Date())) })
    app.get('/api/content-calendar/targets/:clientId/:month', async (req, res) => { res.json(await targets.read(req.user, req.params.clientId, req.params.month)) })
    app.put('/api/content-calendar/targets/:clientId/:month', async (req, res) => { res.json(await targets.write(req.user, req.params.clientId, req.params.month, req.body)) })
}