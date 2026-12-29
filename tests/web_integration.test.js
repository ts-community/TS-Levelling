const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const mongoose = require('mongoose')
const { createWebApp } = require('../web_app')
const { DEFAULT_EASTEREGG_GUILD_ID: guildID } = require('../classes/WebEasterEgg')
const site = new URL(require('../config.json').siteURL)
const Guild = mongoose.model('WebFixture', require('../database_schema').schema)
const member = '123456789012345678'

async function fixture(t) {
    const guild = new Guild({ _id: guildID, users: { [member]: { xp: 250, messages: 42, records: { sample: true } } } })
    guild.settings.enabled = true
    guild.settings.leaderboard.private = false
    const db = {
        async fetch() { return guild },
        update(id, change) {
            assert.equal(id, guildID)
            return { async exec() { guild.set(change.$set) } }
        }
    }
    const shard = {
        async broadcastEval(_, { context }) {
            return [{
                server: { name: 'Comunidad', members: 15 },
                roles: [], channels: [],
                members: (context.members || []).map(id => ({ id, displayName: 'Ana', roles: [] }))
            }]
        }
    }
    const app = createWebApp({ db, shard }, {
        preload: false,
        authDB: { async fetch() { return { access_token: 'fixture', expires: Date.now() + 60000 } } },
        rest: { async get(path) { return path === '/users/@me' ? { id: member } : [{ id: guildID, owner: true }] } }
    })
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { app.locals.stopCleanup(); server.close() })
    return (path, { body, signedIn = false } = {}) => new Promise((resolve, reject) => {
        const headers = { Host: site.hostname, Origin: site.origin }
        if (signedIn) headers.Cookie = 'polaris=fixture'
        if (body) headers['Content-Type'] = 'application/json'
        const req = http.request({
            hostname: '127.0.0.1', port: server.address().port, path, headers, method: body ? 'POST' : 'GET'
        }, res => {
            let text = ''
            res.setEncoding('utf8')
            res.on('data', chunk => { text += chunk })
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, text }))
        })
        req.on('error', reject)
        req.end(body && JSON.stringify(body))
    })
}

test('El guardado real de privacidad actualiza la portada, la clasificación y los recursos públicos', async t => {
    const request = await fixture(t)
    const preview = await request('/api/home-top')
    assert.equal(preview.status, 200)
    assert.deepEqual(JSON.parse(preview.text).leaderboard, [{ xp: 250, displayName: 'Ana' }])
    const home = await request('/')
    assert.match(home.text, /window\.__HOME_TOP__=/)
    assert.equal(home.headers['x-frame-options'], 'DENY')
    const save = await request('/api/settings', { signedIn: true, body: { guildID, 'leaderboard.private': true } })
    assert.equal(save.status, 200)
    assert.equal(save.text, 'cool and good')
    assert.doesNotMatch((await request('/')).text, /window\.__HOME_TOP__=/)
    assert.equal((await request('/api/home-top')).status, 403)
    assert.equal((await request('/ai/leaderboard.json')).status, 403)
    const ranking = await request('/api/leaderboard')
    assert.equal(JSON.parse(ranking.text).code, 'privateLeaderboard')
    assert.equal((await request('/api/leaderboard', { signedIn: true })).status, 200)
})

test('El perfil personal queda separado de la lista pública y la exportación conserva su formato', async t => {
    const request = await fixture(t)
    const profile = await request('/api/leaderboard?pageSize=10', { signedIn: true })
    assert.equal(profile.status, 200)
    assert.match(profile.headers['cache-control'], /no-store/)
    const data = JSON.parse(profile.text)
    assert.equal(data.user.messages, 42)
    assert.equal(data.leaderboard[0].messages, undefined)
    assert.equal(data.leaderboard[0].records, undefined)
    const guest = JSON.parse((await request('/api/leaderboard')).text)
    assert.deepEqual(guest.user, { noLogin: true })
    assert.deepEqual(guest.leaderboard, data.leaderboard)
    const file = await request('/api/xp?format=json', { signedIn: true })
    assert.match(file.headers['content-disposition'], /attachment.*niveles.json/)
    assert.deepEqual(JSON.parse(file.text), [{ id: member, xp: 250 }])
    const csv = await request('/api/xp?format=csv', { signedIn: true })
    assert.match(csv.headers['content-type'], /^text\/csv/)
    assert.equal(csv.text, 'ID,Total XP\n' + member + ',250')
})

test('Los mensajes inválidos no se recortan ni se borran con una confirmación de guardado', async t => {
    const request = await fixture(t)
    for (const message of ['x'.repeat(6001), '{"embeds":[null]}']) {
        const response = await request('/api/settings', {
            signedIn: true, body: { guildID, 'levelUp.message': message, 'levelUp.embed': true }
        })
        assert.equal(response.status, 400)
        assert.equal(JSON.parse(response.text).code, 'invalidMessage')
    }
    const valid = await request('/api/settings', {
        signedIn: true, body: { guildID, 'levelUp.message': '{"embeds":[{"title":"Nuevo nivel"}]}', 'levelUp.embed': true }
    })
    assert.equal(valid.status, 200)
})

test('Las escrituras tienen un límite por minuto que no bloquea la lectura', async t => {
    const request = await fixture(t)
    const statuses = []
    for (let i = 0; i < 61; i++) statuses.push((await request('/api/editXP', { body: {} })).status)
    assert.ok(statuses.slice(0, 60).every(status => status === 400))
    assert.equal(statuses[60], 429)
    const blocked = await request('/api/editXP', { body: {} })
    assert.equal(JSON.parse(blocked.text).code, 'rateLimit')
    assert.ok(Number(blocked.headers['retry-after']) > 0)
    assert.equal((await request('/api/home-top')).status, 200)
})
