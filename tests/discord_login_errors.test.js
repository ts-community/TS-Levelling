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
