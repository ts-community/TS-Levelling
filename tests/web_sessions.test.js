const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { createWebApp } = require('../web_app')
const Drops = require('../classes/Drops')
const { SESSION_LIFETIME } = require('../classes/DiscordSessions')
const site = new URL(require('../config.json').siteURL)
const dropsHost = require('../config.json').dropsHostname
const member = '123456789012345678'
const DAY = 24 * 60 * 60 * 1000

test('Entrar desde Drops mantiene la sesión en Niveles, la renueva y permite cerrarla en ambos', async t => {
    let time = Date.now()
    const records = new Map(), jar = new Map(), refreshes = [], bearerTokens = []
    const drop = { name: 'Premio', kind: 'xp', amount: 50, maxClaims: 5, claims: [], expiresAt: time + DAY }
    const claim = t.mock.method(Drops, 'claimDrop', async () => ({ ok: true, drop, claimsLeft: 4 }))
    const query = value => Object.assign(Promise.resolve(value), { exec: async () => value })
    const authDB = {
        async fetch(id) { return records.has(id) ? structuredClone(records.get(id)) : null },
        async create(doc) { records.set(doc._id, structuredClone(doc)) },
        async update(id, change) {
            const doc = records.get(id)
            if (!doc) return null
            Object.assign(doc, change.$set)
            return structuredClone(doc)
        },
        async delete(filter) { if (filter._id) records.delete(filter._id) },
    }
    const client = {
        user: { id: '1' }, application: { fetch: async () => ({ botPublic: true }) },
        guilds: { cache: new Map([[Drops.MAIN_GUILD_ID, { name: 'Comunidad' }]]) },
        db: { fetch: () => query({ drops: { ABCD2345: drop } }) },
        shard: { broadcastEval: async () => [true] },
    }
    const app = createWebApp(client, {
        preload: false, authDB, sessionNow: () => time,
        oauthRequest: async (url, options) => {
            if (url.endsWith('/revoke')) return new Response(null, { status: 200 })
            const isRefresh = options.body.get('grant_type') === 'refresh_token'
            if (isRefresh) refreshes.push(options.body.get('refresh_token'))
            return Response.json({ access_token: isRefresh ? 'new-access' : 'initial-access',
                refresh_token: isRefresh ? 'new-refresh' : 'initial-refresh', expires_in: 604800 })
        },
        rest: { async get(path, options) {
            bearerTokens.push(options.headers.authorization)
            return path === '/users/@me' ? { id: member, username: 'ana' } : []
        } },
    })
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { app.locals.stopCleanup(); server.close() })

    // Navegador mínimo: diferencia cookies del host y del dominio padre,
    // conserva sus caducidades y aplica los Set-Cookie de cada respuesta.
    function saveCookie(raw, host) {
        const [pair, ...attributes] = raw.split(';').map(part => part.trim())
        const [name, value] = pair.split('=')
        const attrs = Object.fromEntries(attributes.map(part => {
            const i = part.indexOf('=')
            return i < 0 ? [part.toLowerCase(), true] : [part.slice(0, i).toLowerCase(), part.slice(i + 1)]
        }))
        const domain = attrs.domain ? attrs.domain.replace(/^\./, '') : host
        const hostOnly = !attrs.domain
        const key = `${name}|${domain}|${hostOnly}`
        const expires = attrs.expires ? Date.parse(attrs.expires) : Infinity
        if (expires <= time) jar.delete(key)
        else jar.set(key, { name, value, domain, hostOnly, expires })
    }
    function request(host, path) {
        const cookie = [...jar.values()].filter(c => c.expires > time
            && (c.hostOnly ? host === c.domain : host === c.domain || host.endsWith('.' + c.domain)))
            .sort((a, b) => Number(b.hostOnly) - Number(a.hostOnly))
            .map(c => `${c.name}=${c.value}`).join('; ')
        return new Promise((resolve, reject) => {
            http.get({ hostname: '127.0.0.1', port: server.address().port, path,
                headers: { Host: host, Cookie: cookie } }, res => {
                let text = ''
                res.setEncoding('utf8')
                res.on('data', chunk => { text += chunk })
                res.on('end', () => {
                    for (const raw of res.headers['set-cookie'] || []) saveCookie(raw, host)
                    resolve({ status: res.statusCode, headers: res.headers, text })
                })
            }).on('error', reject)
        })
    }

    // Cookies antiguas independientes: ninguna debe ocultar la sesión común.
    saveCookie('polaris=old-levels; Path=/', site.hostname)
    saveCookie('polaris=old-drops; Path=/', dropsHost)
    records.set('old-drops', { _id: 'old-drops', access_token: 'another-account', expires: time + DAY })
    const startPath = '/discord?next=%2FABCD2345'
    assert.equal((await request(dropsHost, startPath)).headers.location, site.origin + startPath)
    const start = await request(site.hostname, startPath)
    const state = new URL(start.headers.location).searchParams.get('state')
    const callback = await request(site.hostname, '/auth?state=' + state + '&code=valid')
    assert.equal(callback.headers.location, 'https://' + dropsHost + '/ABCD2345')
    const shared = [...jar.values()].find(c => c.name === 'polaris' && !c.hostOnly)
    assert.equal(shared.domain, 'tscommunity.es')
    assert.ok(Math.abs(shared.expires - time - SESSION_LIFETIME) < 1000)
    assert.equal((await request(dropsHost, '/ABCD2345')).status, 200)
    assert.equal(claim.mock.callCount(), 1)
    assert.equal(claim.mock.calls[0].arguments[3], member)
    assert.equal((await request(site.hostname, '/niveles')).status, 200)
    assert.equal(JSON.parse((await request(site.hostname, '/api/loggedin')).text).login.id, member)
    assert.equal([...jar.values()].filter(c => c.name === 'polaris').length, 1)

    time += 8 * DAY
    assert.equal(JSON.parse((await request(site.hostname, '/api/loggedin')).text).login.id, member)
    assert.deepEqual(refreshes, ['initial-refresh'])
    assert.ok(bearerTokens.includes('Bearer new-access'))
    assert.equal(records.get(shared.value).sessionExpires, time + SESSION_LIFETIME)
    assert.equal([...jar.values()].find(c => c.name === 'polaris').value, shared.value)

    assert.equal((await request(site.hostname, '/logout')).status, 302)
    assert.equal(records.has(shared.value), false)
    assert.equal(JSON.parse((await request(site.hostname, '/api/loggedin')).text).login, null)
    await request(dropsHost, '/ABCD2345')
    assert.equal(claim.mock.callCount(), 1, 'Drops tampoco conserva el acceso tras cerrar sesión en Niveles')
})
