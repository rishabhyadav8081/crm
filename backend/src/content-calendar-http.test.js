import test from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { mountContentCalendarRoutes } from './content-calendar-routes.js'

test('HTTP gate and mutation wrapper with fake dependencies', async () => {
    const user = { id: 'server-user', active: true, deletedAt: null }
    const calls = []
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => { if (req.get('x-test-user') === 'active') req.user = user; next() })
    const store = { edit: async (...args) => { calls.push(args); return { ok: true } } }
    const readMonth = async (actor, month) => ({ actor: actor.id, month })
    mountContentCalendarRoutes(app, { store, readMonth, targets: {} })
    app.use((error, _req, res, _next) => res.status(error.name === 'ZodError' ? 422 : (error.status || 500)).json({ error: error.message }))
    const server = app.listen(0, '127.0.0.1')
    await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject) })
    const base = `http://127.0.0.1:${server.address().port}/api/content-calendar`
    try {
        let response = await fetch(`${base}?month=2026-12`)
        assert.equal(response.status, 401)
        assert.equal(calls.length, 0)
        response = await fetch(`${base}?month=2026-12`, { headers: { 'x-test-user': 'active' } })
        assert.equal(response.status, 200)
        assert.deepEqual(await response.json(), { actor: 'server-user', month: '2026-12' })
        const options = { method: 'PATCH', headers: { 'x-test-user': 'active', 'content-type': 'application/json' }, body: JSON.stringify({ version: 1, data: { title: 'Sample' }, extra: true }) }
        response = await fetch(`${base}/item`, options)
        assert.equal(response.status, 422)
        assert.equal(calls.length, 0)
        options.body = JSON.stringify({ version: 1, data: { title: 'Sample' } })
        response = await fetch(`${base}/item`, options)
        assert.equal(response.status, 200)
        assert.deepEqual(await response.json(), { ok: true })
        assert.equal(calls.length, 1)
        assert.strictEqual(calls[0][0], user)

    } finally {
        server.closeAllConnections()
        await new Promise(resolve => server.close(resolve))
    }
})