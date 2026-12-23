const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { EventEmitter } = require('node:events')
const C = require('../classes/ChristmasCalendar')
const M = require('../classes/ChristmasMissions')
const R = require('../classes/ChristmasReminders')
const Drops = require('../classes/Drops')
const page = require('../app/christmas-page')
const { eventRoleIds: roles } = require('../config.json')
const cfg = C.settings({ TS_NAVIDAD_2026: '1', TS_NAVIDAD_AVISOS: '1' })
const uri = process.env.STAFF_TEST_MONGO
const uid = i => String(105000000000000000n + BigInt(i))
const user = uid(0)
const [first, second] = cfg.days

test('14 aperturas en Madrid, sin huecos ni prórroga en Reyes', () => {
    assert.equal(C.settings({}).enabled, false)
    assert.equal(cfg.channel, '1585375388778102904')
    assert.equal(first.open, Date.parse('2026-12-24T17:00:00Z'))
    assert.equal(C.current(cfg, first.open - 1), undefined)
    assert.equal(cfg.days.length, 14)
    assert.equal(cfg.days.reduce((n, d) => n + d.coins, 0), 200000)
    assert.equal(cfg.days.at(-1).close, 1799276340000)
    for (const day of cfg.days) {
        assert.equal(C.current(cfg, day.open), day)
        assert.equal(C.current(cfg, day.close - 1), day)
        assert.equal(C.current(cfg, day.close), cfg.days[day.id])
        assert.ok(day.mission.goal > 0)
        const msg = R.message(day)
        assert.deepEqual(msg.allowedMentions.parse, [])
        assert.ok(!msg.content.includes('@'))
        const buttons = msg.components[0].toJSON().components
        assert.equal(buttons[0].custom_id, 'reyes26:view:' + day.id)
        assert.equal(buttons[1].url, C.base)
    }
})

test('actividad válida de récords, sin comandos ni reacciones propias o de bots', () => {
    const client = new EventEmitter()
    const saved = []
    client.db = { model: { db: { collection: () => ({ updateOne: filter => saved.push(filter._id) }) } } }
    M.listen(client, cfg)
    const msg = { guild: { id: C.guild }, id: 'm', channelId: 'c', author: { id: user }, createdTimestamp: first.open }
    for (const content of [',work', '!rank', '/top', 'hola']) client.emit('christmasXpMessage', { ...msg, content })
    for (const reactor of [{ id: user }, { id: uid(1), bot: true }, { id: uid(2) }]) {
        client.emit('christmasReaction', msg, reactor, second.open)
    }
    assert.deepEqual(saved, [M.key(first, user), M.key(second, uid(2))])
})

async function setup(t) {
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/?$/)
    const dbName = 'navidad_' + randomUUID().replaceAll('-', '')
    const con = await require('mongoose').createConnection(uri, { dbName }).asPromise()
    t.after(async () => { if (con.name === dbName) await con.dropDatabase(); await con.close() })
    const model = con.model('servers', require('../database_schema').schema)
    await model.create({ _id: C.guild })
    return {
        user: { id: uid(80) }, guilds: { cache: new Map([[C.guild, {}]]) },
        db: { model, fetch: (id, fields) => model.findById(id, fields), update: (id, data) => model.findByIdAndUpdate(id, data) },
    }
}
async function complete(client, day, id) {
    return Promise.all(Array.from({ length: day.mission.goal }, (_, i) =>
        M.track(client, cfg, { type: day.mission.type, user: id, guild: C.guild, at: day.open + i, id: 'm' + i })))
}
const mongo = { skip: !uri }

test('contador personal, reinicio a las 18 h, privacidad, canal y aviso único', mongo, async t => {
    const client = await setup(t)
    const event = { type: 'reactions', user, guild: C.guild, at: second.open, id: 'one' }
    await Promise.all([event, event, { ...event, guild: 'other', id: 'two' }, { ...event, at: first.open, id: 'early' }]
        .map(e => M.track(client, cfg, e)))
    const now = second.open + 9 * 3600000
    const model = await C.state(client, cfg, user, now)
    assert.equal(model.days[1].progress, 1)
    assert.equal((await C.state(client, cfg, uid(1), now)).days[1].progress, 0)
    assert.match(page(model), /1\/3/)
    assert.equal(await C.claim(client, cfg, 2, user, { now: () => now, member: async () => true, pay: assert.fail }), 'mission')
    const sent = []
    t.mock.method(Drops, 'boatEnabled', () => true)
    client.channels = { fetch: id => {
        assert.equal(id, cfg.channel)
        return { guildId: C.guild, isSendable: () => true, send: async m => { sent.push(m); return { id: 'done' } } }
    } }
    await R.tick(client, { ...cfg, notify: false }, second.open)
    await R.tick(client, cfg, now)
    assert.equal(sent.length, 0)
    await Promise.all([1, 2, 3].map(() => R.tick(client, cfg, second.open)))
    await R.tick(client, cfg, second.open + 100)
    assert.equal(sent.length, 1)
    const channels = cfg.days[3]
    await complete(client, channels, user)
    await complete(client, channels, user)
    assert.equal((await C.state(client, cfg, user, channels.open)).days[3].progress, 2)
})

test('cobro simultáneo en Discord y web, sesión, origen, caducidad y rechazo', mongo, async t => {
    const client = await setup(t)
    const express = require('express')
    const app = express()
    app.use(express.json())
    let paid = 0
    const deps = { config: cfg, now: () => second.open, member: async () => true, pay: async (g, id, n) => { paid += n } }
    require('../routes/christmas')(app, client, req => req.headers.guest ? null : { id: user }, deps)
    const http = app.listen(0, '127.0.0.1')
    await require('node:events').once(http, 'listening')
    t.after(() => http.close())
    const url = 'http://127.0.0.1:' + http.address().port + '/navidad'
    const post = headers => fetch(url + '/reclamar', { method: 'POST', headers: {
        origin: new URL(C.base).origin, 'content-type': 'application/json', ...headers,
    }, body: JSON.stringify({ day: 2, coins: 999999, user: uid(123) }) })
    assert.match(await (await fetch(url, { headers: { guest: '1' } })).text(), /Entrar con Discord/)
    assert.equal((await post({ origin: 'https://other.invalid' })).status, 403)
    assert.equal((await post({ guest: '1' })).status, 401)
    await complete(client, second, user)
    const replies = []
    const int = { guildId: C.guild, user: { id: user }, customId: 'reyes26:claim:2',
        deferReply: async opts => assert.equal(opts.flags, 64), editReply: async data => replies.push(data) }
    await Promise.all([post(), post(), R.interact(client, int, cfg, deps)])
    assert.equal(paid, 20000)
    assert.equal(replies.length, 1)
    assert.equal((await (await post()).json()).result, 'already')
    assert.equal(await C.claim(client, cfg, 1, user, deps), 'closed')
    assert.equal(await C.claim(client, cfg, 2, user, { ...deps, member: async () => false }), 'member')
    await complete(client, second, uid(1))
    const failing = reason => ({ ...deps, pay: async () => { throw Error(reason) } })
    assert.equal(await C.claim(client, cfg, 2, uid(1), failing('boat-429')), 'offline')
    assert.equal(await C.claim(client, cfg, 2, uid(1), failing('timeout')), 'pending')
    assert.equal(await C.claim(client, cfg, 2, uid(1), deps), 'pending')
    assert.equal(paid, 20000)
})

test('apertura real del pack en Mongo, límite compartido, misión obligatoria y compensaciones', mongo, async t => {
    const client = await setup(t)
    const store = ['Elfo Navideño', 'Distintivo Invernal'].map((name, i) => ({
        name, id: String(i + 1), price: 10000, is_inventory: false, max_quantity: 1,
        actions: [{ type: 2, ids: [roles[i + 4]] }],
        requirements: [{ type: 1, match_type: 3, ids: i ? [roles[5]] : roles.slice(0, 5) }],
    }))
    const token = process.env.UNBELIEVABOAT_TOKEN
    process.env.UNBELIEVABOAT_TOKEN = 'local-test'
    t.after(() => { if (token) process.env.UNBELIEVABOAT_TOKEN = token; else delete process.env.UNBELIEVABOAT_TOKEN })
    t.mock.method(Drops, 'fetchBoatStore', async () => store)
    t.mock.method(Drops, 'getBoatStoreItem', async (g, id) => store[Number(id) - 1])
    const amounts = {}
    t.mock.method(global, 'fetch', async (url, opts) => {
        assert.equal(opts.method, 'PATCH')
        const id = url.split('/').pop()
        amounts[id] = (amounts[id] || 0) + JSON.parse(opts.body).bank
        return { ok: true, json: async () => ({}) }
    })
    client.shard = { broadcastEval: async (_, { context: ctx }) => {
        if (ctx.roleId) return [{ ok: true }]
        const held = ctx.userId === uid(1) ? [roles[0]] : ctx.userId === uid(2) ? [roles[3], roles[5]] : []
        return [{ roles: held, roleNames: {}, allowedRoles: roles }]
    } }
    const deps = { now: () => first.open, member: async () => true }
    const [a, b] = await Promise.all([1, 2].map(() => C.ensureOpening(client, cfg, first.open)))
    assert.equal(a.code, b.code)
    assert.equal((await Drops.claimDrop(client, C.guild, a.code, user, first.open)).reason, 'mission')
    assert.equal(await C.claim(client, cfg, 1, user, deps), 'mission')
    const people = Array.from({ length: 31 }, (_, i) => uid(i))
    await Promise.all(people.map(id => complete(client, first, id)))
    const claim = id => C.claim(client, cfg, 1, id, deps)
    const result = await Promise.all([claim(user), claim(user)])
    assert.equal(result.filter(r => r === 'paid').length, 1)
    await claim(uid(1))
    await claim(uid(2))
    assert.deepEqual([amounts[user], amounts[uid(1)], amounts[uid(2)]], [75000, 85000, 95000])
    const others = await Promise.all(people.slice(3).map(claim))
    assert.equal(others.filter(r => r === 'soldout').length, 1)
    assert.equal(Object.keys(amounts).length, 30)
    const model = await C.state(client, cfg, uid(2), first.open)
    assert.equal(model.days[0].left, 0)
    assert.deepEqual(model.days[0].receipt, { coins: 95000, roles: [] })
    assert.equal((await C.state(client, cfg, user, first.open)).days[0].receipt.roles.length, 2)
})
