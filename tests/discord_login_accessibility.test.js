const test = require('node:test')
const assert = require('node:assert/strict')
const express = require('express')
const { registerDiscordLogin } = require('../app/discord-login')

async function setup(t, options = {}) {
    const app = express()
    let time = 1_700_000_000_000
    const server = app.listen(0, '127.0.0.1')
    await require('node:events').once(server, 'listening')
    t.after(() => server.close())
    const local = 'http://127.0.0.1:' + server.address().port
    const siteURL = options.siteURL || local
    registerDiscordLogin(app, {
        siteURL,
        clientId: 'id',
        clientSecret: 'secret',
        now: () => time,
        maxPending: options.maxPending,
        request: async () => Response.json({ access_token: 'token', expires_in: 60 }),
        storeAuthToken: (res, _tokens, next) => res.redirect(next || '/?authorized')
    })
    const get = (path, headers = {}) => fetch(local + path, { redirect: 'manual', headers })
    return { server, get, advance: ms => { time += ms }, siteURL }
}

test('El redireccionamiento de inicio de sesión expone HTML accesible en español', async t => {
    const { get } = await setup(t)
    const response = await get('/discord?next=%2Fdrop%2F123', { Accept: 'text/html' })
    assert.equal(response.status, 302)
    assert.match(response.headers.get('content-type'), /^text\/html/)
    const html = await response.text()
    assert.match(html, /<html lang="es">/)
    assert.match(html, /<main aria-labelledby="login-title">/)
    assert.match(html, /<h1 id="login-title">Redirigiendo a Discord<\/h1>/)
    assert.match(html, /role="status" aria-live="polite"/)
    assert.match(html, /:focus-visible/)
    assert.match(html, /Continuar en Discord<\/a>/)

    const plain = await get('/discord', { Accept: 'text/plain' })
    assert.equal(plain.status, 302)
    assert.match(plain.headers.get('content-type'), /^text\/plain/)
    assert.match(await plain.text(), /https:\/\/discord\.com\/oauth2\/authorize\?/)
})

test('Al saturarse los intentos devuelve 503 accesible con Retry-After y reintento con destino', async t => {
    const { get, advance } = await setup(t, { maxPending: 1 })
    const first = await get('/discord')
    assert.equal(first.status, 302)
    advance(15_000)

    const busy = await get('/discord?next=' + encodeURIComponent('/drop/123?view=staff'), { Accept: 'text/html' })
    assert.equal(busy.status, 503)
    assert.equal(busy.headers.get('retry-after'), '585')
    assert.equal(busy.headers.get('cache-control'), 'no-store')
    const html = await busy.text()
    assert.match(html, /<html lang="es">/)
    assert.match(html, /<main aria-labelledby="login-title">/)
    assert.match(html, /role="alert"/)
    assert.match(html, /href="\/discord\?next=%2Fdrop%2F123%3Fview%3Dstaff"/)
    assert.match(html, /Reintentar inicio de sesión con Discord<\/a>/)
    assert.match(html, /href="\/"/)
})

test('Los avisos de cancelación y caducidad en /auth informan con role="alert" y mantienen Location /', async t => {
    const { get, advance } = await setup(t)

    const startCancel = await get('/discord')
    const cancelState = new URL(startCancel.headers.get('location')).searchParams.get('state')
    const cancelCookie = startCancel.headers.get('set-cookie').split(';')[0]
    const canceled = await get(`/auth?state=${cancelState}&error=access_denied`, {
        cookie: cancelCookie,
        Accept: 'text/html'
    })
    assert.equal(canceled.status, 302)
    assert.equal(canceled.headers.get('location'), '/')
    const canceledHtml = await canceled.text()
    assert.match(canceledHtml, /role="alert"/)
    assert.match(canceledHtml, /Inicio de sesión cancelado/)
    assert.match(canceledHtml, /Volver al inicio<\/a>/)

    const startExpired = await get('/discord')
    const expiredState = new URL(startExpired.headers.get('location')).searchParams.get('state')
    const expiredCookie = startExpired.headers.get('set-cookie').split(';')[0]
    advance(10 * 60 * 1000)
    const expired = await get(`/auth?state=${expiredState}&code=valid`, {
        cookie: expiredCookie,
        Accept: 'text/html'
    })
    assert.equal(expired.status, 302)
    assert.equal(expired.headers.get('location'), '/')
    const expiredHtml = await expired.text()
    assert.match(expiredHtml, /role="alert"/)
    assert.match(expiredHtml, /El inicio de sesión ha caducado/)
})

test('Acepta cabecera Host con mayúsculas en el dominio principal sin bucle de redirección', async t => {
    const { server } = await setup(t, { siteURL: 'https://niveles.tscommunity.es/' })
    const headers = await new Promise((resolve, reject) => {
        require('node:http').get({
            hostname: '127.0.0.1',
            port: server.address().port,
            path: '/discord',
            headers: { Host: 'Niveles.TSCommunity.ES' }
        }, res => {
            res.resume()
            resolve(res.headers)
        }).on('error', reject)
    })
    const authUrl = new URL(headers.location)
    assert.equal(authUrl.origin, 'https://discord.com')
    assert.equal(authUrl.searchParams.get('redirect_uri'), 'https://niveles.tscommunity.es/auth')
})
