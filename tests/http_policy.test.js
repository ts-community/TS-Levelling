const { test } = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const { once } = require('node:events')
const { responsePolicy, dropPrivacy, webError } = require('../app/http-policy')

test('La política HTTP protege también errores y conserva la caché pública', async t => {
    const app = express()
    app.use(responsePolicy)
    app.use(express.json({ limit: 32 }))
    app.get('/public', (_, res) => res.set('Cache-Control', 'public, max-age=60').send('ok'))
    app.get('/api/timeout', require('connect-timeout')('25ms'), () => {})
    app.get('/api/error', () => { throw new Error('detalle privado') })
    app.get('/api/loggedin', (_, res) => res.json(false))
    const limit = require('../app/celebration-page').createDropRateLimiter({ max: 1 })
    app.get('/:code', dropPrivacy, limit, (_, res) => res.redirect('/drop/1234567890/ABCDEF'))
    app.use(webError)
    const server = app.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port
    const page = await fetch(url + '/public')
    assert.match(page.headers.get('strict-transport-security'), /max-age=\d+/)
    assert.equal((await fetch(url + '/%E0%A4%A')).status, 400)
    assert.equal(page.headers.get('cache-control'), 'public, max-age=60')
    assert.match(page.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.equal(page.headers.get('referrer-policy'), 'same-origin')
    for (const status of [302, 429]) {
        const drop = await fetch(url + '/ABCDEF', { redirect: 'manual' })
        assert.equal(drop.status, status)
        assert.match(drop.headers.get('cache-control'), /no-store/)
        assert.equal(drop.headers.get('referrer-policy'), 'no-referrer')
        assert.match(drop.headers.get('x-robots-tag'), /noindex/)
    }
    const timeout = await fetch(url + '/api/timeout')
    assert.equal(timeout.status, 503)
    assert.equal((await timeout.json()).internalError, true)
    const session = await fetch(url + '/api/loggedin')
    assert.equal(session.headers.get('cache-control'), 'private, no-store')
    for (const [status, body] of [[400, '{detalle privado'], [413, 'x'.repeat(33)], [500, null]]) {
        const response = await fetch(url + '/api/error', body ? {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body
        } : {})
        assert.equal(response.status, status)
        assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
        assert.match(response.headers.get('cache-control'), /no-store/)
        const error = await response.json()
        assert.equal(error.apiError, true)
        assert.doesNotMatch(error.message, /detalle privado/)
    }
})

test('Los límites JSON reservan las cargas grandes para la importación', async t => {
    const { parseWebJSON } = require('../app/http-policy')
    const app = express()
    app.use(parseWebJSON)
    app.post('*', (req, res) => res.json({ length: req.body.text.length }))
    app.use(webError)
    const server = app.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    async function send(path, size, status) {
        const res = await fetch('http://127.0.0.1:' + server.address().port + path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: 'a'.repeat(size) })
        })
        assert.equal(res.status, status)
        const result = await res.json()
        if (status === 200) assert.equal(result.length, size)
        else assert.equal(result.apiError, true)
    }
    await send('/api/rankStyle', 60, 200)
    await send('/api/rankStyle', 110000, 413)
    await send('/api/settings', 110000, 200)
    await send('/api/settings', 1100000, 413)
    await send('/api/importfrombot/?format=json', 1100000, 200)
})

test('Los alias de lectura respetan la consulta y dejan pasar el guardado de ajustes', async t => {
    const { defaultGuildReads, parseWebJSON } = require('../app/http-policy')
    const app = express()
    app.use(parseWebJSON, defaultGuildReads('1234567890'))
    app.get('/api/:resource/:id', (req, res) => res.json({ ...req.params, ...req.query }))
    app.post('/api/settings', (req, res) => res.json(req.body))
    const server = app.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const base = 'http://127.0.0.1:' + server.address().port
    for (const resource of ['settings', 'leaderboard', 'xp']) {
        const get = await fetch(base + '/api/' + resource + '/?page=2')
        assert.deepEqual(await get.json(), { resource, id: '1234567890', page: '2' })
    }
    const explicit = await fetch(base + '/api/settings/9999999999')
    assert.equal((await explicit.json()).id, '9999999999')
    const input = { guildID: '9999999999', enabled: false }
    const save = await fetch(base + '/api/settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
    })
    assert.equal(save.status, 200)
    assert.deepEqual(await save.json(), input)
})
