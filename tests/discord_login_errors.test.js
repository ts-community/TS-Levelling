const test = require('node:test')
const assert = require('node:assert/strict')
const { once } = require('node:events')
const express = require('express')
const { registerDiscordLogin } = require('../app/discord-login.js')

test('discord-login protege Referrer-Policy en /discord y maneja caídas de Discord o storeAuthToken sin colgar', async t => {
    const app = express()
    let mode = '503'
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const siteURL = `http://127.0.0.1:${server.address().port}`

    registerDiscordLogin(app, {
        siteURL,
        clientId: 'id',
        clientSecret: 'secret',
        request: async () => {
            if (mode === '503') return new Response('unavailable', { status: 503 })
            if (mode === 'network') throw new TypeError('fetch failed')
            return Response.json({ access_token: 'tok', expires_in: 60 })
        },
        storeAuthToken: async () => {
            throw new Error('db write failed')
        },
    })

    const startAttempt = async () => {
        const res = await fetch(`${siteURL}/discord?next=%2Fdrop%2F1234567890%2FSECRET1`, {
            redirect: 'manual',
            headers: { Accept: 'text/html' },
        })
        assert.equal(res.headers.get('referrer-policy'), 'no-referrer')
        const state = new URL(res.headers.get('location')).searchParams.get('state')
        const cookie = res.headers.get('set-cookie').split(';')[0]
        return { state, cookie }
    }

    for (const currentMode of ['503', 'network', 'store-reject']) {
        mode = currentMode
        const { state, cookie } = await startAttempt()
        const authRes = await fetch(`${siteURL}/auth?state=${state}&code=ok`, {
            redirect: 'manual',
            headers: { cookie, Accept: 'text/html' },
        })
        assert.equal(authRes.status, 302)
        assert.equal(authRes.headers.get('location'), '/')
        const body = await authRes.text()
        assert.match(body, /Discord no responde ahora mismo/)
        assert.match(body, /role="alert"/)
    }
})

test('Un visitante no puede agotar los accesos pendientes de los demás', async t => {
    const app = express()
    registerDiscordLogin(app, {
        siteURL: 'http://127.0.0.1', clientId: 'id', clientSecret: 'fixture',
        storeAuthToken() {}, maxPending: 5, maxPerMinute: 3
    })
    const server = app.listen(0, '127.0.0.1')
    t.after(() => server.close())
    await once(server, 'listening')
    const open = ip => fetch(`http://127.0.0.1:${server.address().port}/discord`, {
        redirect: 'manual', headers: { 'X-Real-IP': ip, Accept: 'text/html' }
    })
    for (let i = 0; i < 3; i++) assert.equal((await open('203.0.113.1')).status, 302)
    for (let i = 0; i < 4; i++) {
        const blocked = await open('203.0.113.1')
        assert.equal(blocked.status, 429)
        assert.ok(Number(blocked.headers.get('retry-after')) > 0)
        assert.match(await blocked.text(), /Reintentar/)
    }
    assert.equal((await open('203.0.113.2')).status, 302)
})
