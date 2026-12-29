const test = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const express = require('express')
const { registerDiscordLogin } = require('../app/discord-login')

async function setup(t, publicURL) {
    const app = express()
    const calls = []
    let time = Date.now()
    const server = app.listen(0, '127.0.0.1')
    await require('node:events').once(server, 'listening')
    t.after(() => server.close())
    const local = 'http://127.0.0.1:' + server.address().port
    const siteURL = publicURL || local
    registerDiscordLogin(app, {
        siteURL, clientId: 'id', clientSecret: 'secret', now: () => time,
        request: async (url, options) => {
            calls.push({ url, ...options })
            return options.body.get('code') === 'bad' ? new Response(null, { status: 400 }) :
                Response.json({ access_token: 'token', expires_in: 60 })
        },
        storeAuthToken: (res, tokens, next) => res.redirect(next || '/?authorized')
    })
    const get = (path, cookie = '') => fetch(local + path, { redirect: 'manual', headers: { cookie } })
    async function start(next = '') {
        const response = await get('/discord?next=' + encodeURIComponent(next))
        const params = new URL(response.headers.get('location')).searchParams
        const cookie = response.headers.get('set-cookie')
        assert.match(cookie, /HttpOnly; SameSite=Lax/)
        assert.match(cookie, /Max-Age=600/)
        return { params, cookie: cookie.split(';')[0], path: '/auth?state=' + params.get('state') }
    }
    return { server, get, start, calls, expire: () => { time += 600000 }, siteURL }
}

test('Discord enlaza cada pestaña con su propio state, destino y desafío S256', async t => {
    const { get, start, calls, siteURL } = await setup(t)
    const next = '/drop/123456789012345678/ABCDEF?view=staff'
    const a = await start(next), b = await start('//example.org')
    assert.notEqual(a.params.get('state'), b.params.get('state'))
    assert.notEqual(a.params.get('code_challenge'), b.params.get('code_challenge'))
    assert.equal(a.params.get('code_challenge_method'), 'S256')
    assert.equal(a.params.has('code_verifier'), false)
    const cookies = a.cookie + '; ' + b.cookie
    const result = await get(a.path + '&code=valid&iss=https%3A%2F%2Fdiscord.com', cookies)
    assert.equal(result.headers.get('location'), next)
    assert.match(result.headers.get('set-cookie'), /Expires=Thu, 01 Jan 1970/)
    const { body, headers } = calls[0]
    assert.equal(headers.Authorization, 'Basic ' + Buffer.from('id:secret').toString('base64'))
    assert.equal(body.get('redirect_uri'), siteURL + '/auth')
    const verifier = body.get('code_verifier')
    assert.match(verifier, /^[\w-]{43}$/)
    assert.equal(createHash('sha256').update(verifier).digest('base64url'), a.params.get('code_challenge'))
    assert.equal((await get(a.path + '&code=valid', cookies)).headers.get('location'), '/')
    assert.equal(calls.length, 1)
    assert.equal((await get(b.path + '&code=valid', cookies)).headers.get('location'), '/?authorized')
})

test('Discord rechaza datos ausentes, ajenos, cancelados o caducados antes del canje', async t => {
    const { get, start, calls, expire } = await setup(t)
    const a = await start(), b = await start()
    await get('/auth?code=valid', a.cookie)
    await get(a.path + '&code=valid', b.cookie)
    await get(a.path + '&error=access_denied', a.cookie)
    await get(a.path + '&code=valid', a.cookie)
    await get(b.path + '&code=valid&iss=invalid', b.cookie)
    const c = await start()
    expire()
    await get(c.path + '&code=valid', c.cookie)
    assert.equal(calls.length, 0)
    const d = await start()
    assert.equal((await get(d.path + '&code=bad', d.cookie)).headers.get('location'), '/')
    assert.equal(calls.length, 1)
})

test('Drops conserva el destino y solo Niveles crea la cookie HTTPS del intento', async t => {
    const { server, siteURL } = await setup(t, 'https://niveles.tscommunity.es')
    const path = '/discord?next=' + encodeURIComponent('/ABCDEF?view=staff')
    function visit(host) {
        return new Promise((resolve, reject) => {
            require('node:http').get({
                hostname: '127.0.0.1', port: server.address().port, path, headers: { Host: host }
            }, response => {
                response.resume()
                resolve(response.headers)
            }).on('error', reject)
        })
    }
    const drops = await visit('drops.tscommunity.es')
    assert.equal(drops.location, siteURL + path)
    assert.equal(drops['set-cookie'], undefined)
    const levels = await visit('niveles.tscommunity.es')
    const [cookie] = levels['set-cookie']
    assert.match(cookie, /^__Host-discord-/)
    assert.match(cookie, /Path=\/; .*HttpOnly; Secure; SameSite=Lax/)
    assert.doesNotMatch(cookie, /Domain=/)
    assert.equal(new URL(levels.location).searchParams.get('redirect_uri'), siteURL + '/auth')
})
