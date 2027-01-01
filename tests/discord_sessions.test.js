const test = require('node:test')
const assert = require('node:assert/strict')
const createSessions = require('../classes/DiscordSessions')
const { SESSION_LIFETIME } = createSessions
const { calendarToken, verifyCalendarToken } = require('../classes/BrowserSession')
const DAY = 24 * 60 * 60 * 1000

function fixture() {
    let time = Date.now()
    const records = new Map(), writes = [], requests = []
    const copy = value => value ? structuredClone(value) : null
    const authDB = {
        async fetch(id) { return copy(records.get(id)) },
        async create(doc) { records.set(doc._id, copy(doc)); return copy(doc) },
        async update(id, change) {
            writes.push({ id, change })
            const doc = records.get(id)
            if (!doc) return null
            Object.assign(doc, change.$set)
            return copy(doc)
        },
        async delete(filter) {
            if (filter._id) records.delete(filter._id)
            else for (const [id, doc] of records) {
                if ((doc.sessionExpires ?? doc.expires) <= time) records.delete(id)
            }
        },
    }
    const tokens = () => ({ access_token: 'fresh-access', refresh_token: 'fresh-refresh', expires_in: 604800 })
    let respond = async () => Response.json(tokens())
    const make = () => createSessions({
        authDB, siteURL: 'https://niveles.tscommunity.es', dropsHostname: 'drops.tscommunity.es',
        clientId: 'test-client', clientSecret: 'test-secret', now: () => time,
        request: async (url, options) => { requests.push({ url, options }); return respond(url, options) },
    })
    const sessions = make()
    function browser(cookie = 'polaris=session') {
        const cookies = [], cleared = []
        const res = {
            cookie(name, value, options) { cookies.push({ name, value, options }) },
            clearCookie(name, options) { cleared.push({ name, options }) },
        }
        return { headers: { cookie }, res, cookies, cleared, get(name) { return this.headers[name] } }
    }
    const seed = overrides => records.set('session', { _id: 'session', access_token: 'old-access',
        refresh_token: 'old-refresh', expires: time + 7 * DAY, sessionExpires: time + SESSION_LIFETIME, ...overrides })
    return { sessions, make, records, authDB, browser, seed, tokens, writes, requests,
        now: () => time, advance: ms => { time += ms }, respond: fn => { respond = fn } }
}

test('La sesión nueva dura 30 días y su cookie se comparte entre drops y niveles', async () => {
    const f = fixture(), req = f.browser('')
    await f.sessions.create(req.res, f.tokens())
    const [cookie] = req.cookies
    assert.match(cookie.value, /^[a-f0-9]{64}$/)
    assert.deepEqual(cookie.options, { path: '/', httpOnly: true, sameSite: 'lax', secure: true,
        domain: '.tscommunity.es', expires: new Date(f.now() + SESSION_LIFETIME) })
    assert.equal(f.records.get(cookie.value).expires, f.now() + 7 * DAY)
    assert.equal(f.records.get(cookie.value).sessionExpires, f.now() + 30 * DAY)
    assert.equal(req.cleared[0].options.domain, undefined)
})

test('El uso amplía la sesión sin escribir en Mongo en cada petición', async () => {
    const f = fixture()
    f.seed()
    f.advance(2 * 60 * 60 * 1000)
    await f.sessions.resolve(f.browser())
    const expected = f.now() + SESSION_LIFETIME
    assert.equal(f.records.get('session').sessionExpires, expected)
    assert.equal(f.writes.length, 1)
    const req = f.browser()
    await f.sessions.resolve(req)
    assert.equal(f.writes.length, 1)
    assert.equal(+req.cookies[0].options.expires, expected)
})

test('Un access token caducado se renueva y conserva el mismo ID de sesión', async () => {
    const f = fixture()
    f.seed({ expires: f.now() - 1 })
    const a = f.browser(), b = f.browser()
    const results = await Promise.all([f.sessions.resolve(a), f.sessions.resolve(b)])
    assert.ok(results.every(token => token.access_token === 'fresh-access'))
    assert.equal(f.requests.length, 1, 'las peticiones simultáneas comparten la renovación')
    const { url, options } = f.requests[0]
    assert.equal(url, 'https://discord.com/api/oauth2/token')
    assert.equal(options.body.get('grant_type'), 'refresh_token')
    assert.equal(options.body.get('refresh_token'), 'old-refresh')
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from('test-client:test-secret').toString('base64'))
    assert.equal(f.records.get('session').refresh_token, 'fresh-refresh')
    assert.equal(a.cookies[0].value, 'session')
    assert.equal(b.cookies[0].value, 'session')
})

test('La renovación también funciona después de reiniciar la web', async () => {
    const f = fixture()
    f.seed()
    f.advance(8 * DAY)
    assert.equal((await f.make().resolve(f.browser())).access_token, 'fresh-access')
    assert.equal(f.records.get('session').sessionExpires, f.now() + SESSION_LIFETIME)
})

test('Tras 30 días sin usarla la sesión caduca y no se renueva', async () => {
    const f = fixture()
    f.seed()
    f.advance(SESSION_LIFETIME)
    assert.equal(await f.sessions.resolve(f.browser()), null)
    assert.equal(f.requests.length, 0)
})

test('Las sesiones antiguas activas se migran y las ya caducadas no se reactivan', async () => {
    for (const active of [true, false]) {
        const f = fixture()
        f.seed({ sessionExpires: undefined, expires: f.now() + (active ? DAY : -1) })
        const token = await f.sessions.resolve(f.browser())
        assert.equal(!!token, active)
        assert.equal(f.requests.length, 0)
        if (active) assert.equal(f.records.get('session').sessionExpires, f.now() + SESSION_LIFETIME)
    }
})

test('Una cookie antigua no oculta la sesión compartida y el CSRF usa la sesión válida', async () => {
    const f = fixture()
    f.seed()
    const req = f.browser('polaris=old-host-cookie; polaris=session')
    assert.ok(await f.sessions.resolve(req))
    assert.equal(req.authSessionId, 'session')
    assert.equal(req.cookies[0].value, 'session')
    const post = f.browser(req.headers.cookie)
    post.headers['X-CSRF-Token'] = calendarToken(req)
    assert.equal(verifyCalendarToken(post), true)
    assert.equal(post.authSessionId, 'session')
    assert.ok(await f.sessions.resolve(post))
    post.headers.cookie = 'polaris=another-session'
    assert.equal(verifyCalendarToken(post), false)
})

test('Entre dos cookies válidas prevalece la cuenta del inicio de sesión más reciente', async () => {
    const f = fixture()
    f.seed({ createdAt: f.now() })
    f.records.set('old-host-cookie', { _id: 'old-host-cookie', access_token: 'another-account',
        expires: f.now() + DAY })
    const req = f.browser('polaris=old-host-cookie; polaris=session')
    assert.equal((await f.sessions.resolve(req)).access_token, 'old-access')
    assert.equal(req.cookies[0].value, 'session')
})

test('Una caída temporal de Discord conserva la sesión para reintentar', async () => {
    const f = fixture()
    f.seed({ expires: f.now() - 1 })
    f.respond(async () => new Response(null, { status: 503 }))
    assert.equal(await f.sessions.resolve(f.browser()), null)
    assert.equal(f.records.get('session').refresh_token, 'old-refresh')
    f.respond(async () => Response.json(f.tokens()))
    assert.equal((await f.sessions.resolve(f.browser())).access_token, 'fresh-access')
})

test('Un refresh token revocado invalida la sesión', async () => {
    const f = fixture()
    f.seed({ expires: f.now() - 1 })
    f.respond(async () => Response.json({ error: 'invalid_grant' }, { status: 400 }))
    assert.equal(await f.sessions.resolve(f.browser()), null)
    assert.equal(f.records.has('session'), false)
    assert.equal(await f.sessions.resolve(f.browser()), null)
    assert.equal(f.requests.length, 1)
})

test('Cerrar sesión durante una renovación no la reactiva', async () => {
    const f = fixture()
    f.seed({ expires: f.now() - 1 })
    let release, started
    const waiting = new Promise(resolve => { started = resolve })
    const gate = new Promise(resolve => { release = resolve })
    f.respond(async url => {
        if (url.endsWith('/revoke')) return new Response(null, { status: 200 })
        started()
        await gate
        return Response.json(f.tokens())
    })
    const pending = f.sessions.resolve(f.browser())
    await waiting
    const logout = f.browser()
    await f.sessions.close(logout, logout.res)
    release()
    assert.equal(await pending, null)
    assert.equal(f.records.has('session'), false)
    assert.equal(await f.sessions.resolve(f.browser()), null)
    assert.ok(logout.cleared.some(cookie => cookie.options.domain === '.tscommunity.es'))
})

test('La limpieza al iniciar sesión conserva los tokens caducados que aún se pueden renovar', async () => {
    const f = fixture()
    f.seed({ expires: f.now() - 1 })
    await f.sessions.create(f.browser().res, f.tokens())
    assert.equal(f.records.has('session'), true)
})
