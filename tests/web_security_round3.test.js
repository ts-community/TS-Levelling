const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { once } = require('node:events')
const { randomUUID } = require('node:crypto')
const mongoose = require('mongoose')
const { createWebApp } = require('../web_app')
const { DEFAULT_EASTEREGG_GUILD_ID: guildID } = require('../classes/WebEasterEgg')
const site = new URL(require('../config.json').siteURL)
const schema = require('../database_schema').schema
const Guild = mongoose.models.WebSecurityFixture || mongoose.model('WebSecurityFixture', schema)
const member = '123456789012345678'
const role = '223456789012345678'
const uri = process.env.STAFF_TEST_MONGO

async function fixture(t, { db: customDB, authDB, isMember = true, inGuild = true, guilds } = {}) {
    const guild = new Guild({ _id: guildID, users: { [member]: { xp: 250 } } })
    guild.settings.enabled = true
    const updates = [], created = [], contexts = []
    const query = value => Object.assign(Promise.resolve(value), { exec: async () => value })
    const db = customDB || {
        fetch: id => query(id === guildID ? guild : null),
        create: async doc => { created.push(doc); return new Guild(doc) },
        update: (id, change) => ({ async exec() { updates.push({ id, change }); if (change.$set) guild.set(change.$set) } })
    }
    const shard = {
        async broadcastEval(_, { context }) {
            contexts.push(context)
            if ('guild' in context) return [isMember]
            if (!inGuild) return [null]
            if (context.members) return [{ server: { name: 'Comunidad' }, roles: [], members: [] }]
            return [context.userID ? { server: { name: 'Comunidad' }, roles: [{ id: role }], channels: [], member: {} } : { roles: [role], channels: [] }]
        }
    }
    const client = { db, shard, user: { id: '1' }, guilds: { cache: new Map() }, channels: { fetch: async () => null } }
    const app = createWebApp(client, {
        preload: false,
        authDB: authDB || { async fetch() { return { access_token: 'fixture', expires: Date.now() + 60000 } } },
        rest: { async get(path) { return path === '/users/@me' ? { id: member, username: 'ana' } : guilds || [{ id: guildID, owner: true }] } }
    })
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => { app.locals.stopCleanup(); server.close() })
    const request = (path, body) => new Promise((resolve, reject) => {
        const headers = { Host: site.hostname, Origin: site.origin, Cookie: 'polaris=fixture' }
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
        req.end(body && (typeof body === 'string' ? body : JSON.stringify(body)))
    })
    return { request, guild, updates, created, contexts }
}

test('Las escrituras rechazan un guildID que no sea un ID de Discord', async t => {
    const { request, updates } = await fixture(t)
    for (const path of ['settings', 'sendexample', 'pruneMembers', 'importfrombot', 'editXP', 'leaderboardHide', 'rankStyle']) {
        for (const bad of [[guildID], { toString: 1 }, { $ne: null }, 'a.b']) {
            const res = await request('/api/' + path, { guildID: bad, message: 'x', amount: 5, import: { xp: true }, xp: 1, style: 'old' })
            assert.equal(res.status, 400, path)
            assert.equal(JSON.parse(res.text).code, 'invalidServer')
        }
    }
    assert.equal(updates.length, 0)
})

test('Editar u ocultar a un miembro no acepta rutas de Mongo ni nombres heredados', async t => {
    const { request, updates } = await fixture(t)
    for (const path of ['editXP', 'leaderboardHide']) {
        for (const user of ['constructor', '__proto__', member + '.records', [member], { toString: 1 }, undefined]) {
            assert.equal((await request('/api/' + path, { guildID, user, xp: 5, hide: true })).status, 400)
        }
    }
    for (const xp of [null, '', [], false, {}, { toString: 1 }]) {
        assert.equal((await request('/api/editXP', { guildID, user: member, xp })).status, 400, 'no debe poner la XP a cero')
    }
    assert.equal(updates.length, 0)
    assert.equal((await request('/api/editXP', { guildID, user: member, xp: 0 })).status, 200)
    assert.equal((await request('/api/leaderboardHide', { guildID, user: member, hide: { a: 1 } })).status, 200)
    assert.deepEqual(updates.map(u => u.change.$set), [{ [`users.${member}.xp`]: 0 }, { [`users.${member}.hidden`]: true }])
})

test('Los ajustes con tipos inesperados no provocan errores ni guardan filas incompletas', async t => {
    const { request, updates } = await fixture(t)
    const res = await request('/api/settings', {
        guildID, enabled: { a: 1 }, 'gain.time': { toString: 1, valueOf: 1 }, 'levelUp.channel': { toString: 1 }, maxLevel: null,
        'multipliers.roles': [null, 'x', { id: role }, { id: role, boost: null }, { id: '999', boost: 2 }, { id: role, boost: 2, constructor: 1 }],
        rewards: [{ id: role, level: 5, keep: { a: 1 } }]
    })
    assert.equal(res.status, 200, res.text)
    const saved = updates[0].change.$set
    assert.equal(saved['settings.enabled'], true)
    assert.equal(saved['settings.gain.time'], 60)
    assert.equal(saved['settings.levelUp.channel'], 'current')
    assert.equal(saved['settings.maxLevel'], 1000)
    assert.deepEqual(saved['settings.multipliers.roles'], [{ id: role, boost: 2 }])
    assert.deepEqual(saved['settings.rewards'], [{ id: role, level: 5, keep: true }])
    for (const rewards of [null, 'x', Array(1001).fill({ id: role, level: 1 })]) {
        const invalid = await request('/api/settings', { guildID, rewards })
        assert.equal(JSON.parse(invalid.text).code, 'invalidCollection')
    }
    assert.equal(updates.length, 1)
})

test('Los cambios parciales se validan junto a los ajustes guardados', async t => {
    const { request, guild } = await fixture(t)
    guild.settings.curve = { 1: 100, 2: 0, 3: 0 }
    assert.equal((await request('/api/settings', { guildID, 'curve.1': 0 })).status, 200)
    assert.equal(guild.settings.curve[1], 1, 'una curva nula pondría a todos al nivel máximo')
    await request('/api/settings', { guildID, 'gain.min': 300 })
    assert.deepEqual([guild.settings.gain.min, guild.settings.gain.max], [100, 300])
    guild.settings.levelUp.message = 'Texto sin formato'
    const embed = await request('/api/settings', { guildID, 'levelUp.embed': true })
    assert.equal(JSON.parse(embed.text).code, 'invalidMessage')
    assert.equal(guild.settings.levelUp.embed, false)
    assert.equal((await request('/api/settings', { guildID, hideMultipliers: true })).status, 200)
})

test('El panel se abre aunque el mensaje guardado no sea JSON', async t => {
    const { request, guild } = await fixture(t)
    guild.settings.levelUp.embed = true
    guild.settings.levelUp.message = 'Texto sin formato'
    const res = await request('/api/settings')
    assert.equal(res.status, 200)
    assert.equal(JSON.parse(res.text).settings.levelUp.message, 'Texto sin formato')
})

test('Consultar los ajustes de un servidor sin el bot no crea documentos', async t => {
    const other = '323456789012345678'
    const { request, created } = await fixture(t, { inGuild: false, guilds: [{ id: other, owner: true }] })
    assert.equal((await request('/api/settings/' + other)).status, 400)
    assert.deepEqual(created, [])
})

test('El mensaje de prueba rechaza contenidos que no son texto', async t => {
    const { request } = await fixture(t)
    for (const message of [5, ['x'], { a: 1 }]) assert.equal((await request('/api/sendexample', { guildID, message })).status, 400)
})

test('La poda rechaza cantidades ambiguas o infinitas', async t => {
    const { request, updates } = await fixture(t)
    for (const amount of ['[5]', '1e999', '"Infinity"', '{"toString":1}', '-1', 'null']) {
        const res = await request('/api/pruneMembers', `{"guildID":"${guildID}","amount":${amount},"confirmPrune":"hell yes"}`)
        assert.equal(res.status, 400, amount)
    }
    assert.equal(updates.length, 0)
})

test('La poda conserva la XP y los miembros guardados durante la operación', { skip: !uri }, async t => {
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/?$/)
    const dbName = 'web_prune_' + randomUUID().replaceAll('-', '')
    const con = await mongoose.createConnection(uri, { dbName }).asPromise()
    t.after(async () => { if (con.name === dbName) await con.dropDatabase(); await con.close() })
    const Real = con.model('Guild', schema)
    const [low, rising, fresh, text] = ['1', '2', '3', '4'].map(n => n.repeat(18))
    await Real.create({ _id: guildID, users: {
        [member]: { xp: 500, records: { 'a:1': true } }, [low]: { xp: 5 }, [rising]: { xp: 90 }, [text]: { xp: '200' }, sinXP: { messages: 3 }
    } })
    let concurrent = null
    const { request } = await fixture(t, { db: {
        fetch: (id, filter) => Real.findById(id, filter),
        update: (id, data, options) => ({ async exec() {
            // El bot guarda mensajes entre la lectura del panel y la escritura.
            await concurrent?.()
            return Real.findByIdAndUpdate(id, data, options).exec()
        } })
    } })
    const preview = await request('/api/pruneMembers', { guildID, amount: 100 })
    assert.deepEqual(JSON.parse(preview.text), { total: 5, matches: 3 })
    concurrent = () => Real.updateOne({ _id: guildID }, {
        $inc: { [`users.${member}.xp`]: 50, [`users.${rising}.xp`]: 50 }, $set: { [`users.${fresh}`]: { xp: 1000 } }
    })
    assert.equal((await request('/api/pruneMembers', { guildID, amount: 100, confirmPrune: 'hell yes' })).status, 200)
    assert.deepEqual((await Real.findById(guildID).lean()).users, {
        [member]: { xp: 550, records: { 'a:1': true } }, [rising]: { xp: 140 }, [text]: { xp: '200' }, [fresh]: { xp: 1000 }
    })
})

test('El easter egg no suma XP a quien no está en el servidor indicado', async t => {
    const outsider = await fixture(t, { isMember: false })
    const other = '423456789012345678'
    assert.equal((await outsider.request('/easteregg?guild=' + other)).status, 403)
    assert.deepEqual(outsider.contexts[0], { guild: other, user: member })
    assert.equal(outsider.updates.length, 0)
    const unknown = await fixture(t, { isMember: null })
    assert.equal((await unknown.request('/easteregg')).status, 503)
    assert.equal(unknown.updates.length, 0)
    const insider = await fixture(t)
    assert.equal((await insider.request('/easteregg')).status, 200)
    assert.equal(insider.updates[0].change.$set[`users.${member}.records.web_easter:1`], true)
})

test('Un drop solo se entrega a miembros y no gasta el reclamo de los demás', async t => {
    const drops = { ABCDEF: { name: 'Premio', kind: 'xp', amount: 50, maxClaims: 5, claims: [], expiresAt: Date.now() + 60000 } }
    const Drops = require('../classes/Drops')
    const claim = t.mock.method(Drops, 'claimDrop', async () => ({ ok: true, drop: drops.ABCDEF, claimsLeft: 4 }))
    const open = async isMember => {
        const site = await fixture(t, { isMember, db: { fetch: () => ({ exec: async () => ({ drops }) }) } })
        return site.request(`/drop/${guildID}/ABCDEF`)
    }
    const outsider = await open(false)
    assert.equal(outsider.status, 403)
    assert.match(outsider.text, /No has gastado tu reclamo/)
    assert.equal((await open(null)).status, 503)
    assert.equal(claim.mock.callCount(), 0)
    assert.equal((await open(true)).status, 200)
    assert.equal(claim.mock.callCount(), 1)
})

test('La invitación no admite parámetros añadidos a la dirección de Discord', async t => {
    const { request } = await fixture(t)
    const bad = new URL((await request('/invite/1%26client_id=666')).headers.location)
    assert.deepEqual(bad.searchParams.getAll('client_id'), ['1'])
    assert.equal(bad.searchParams.has('guild_id'), false)
    assert.equal(new URL((await request('/invite/' + guildID)).headers.location).searchParams.get('guild_id'), guildID)
})

test('Una lectura simultánea no reactiva la sesión al cerrar sesión', async t => {
    const session = () => ({ access_token: 'fixture', expires: Date.now() + 60000 })
    let reading, release, stored = true
    const started = new Promise(resolve => { reading = resolve })
    let hold = false
    const authDB = {
        async fetch() {
            const value = stored ? session() : null
            if (hold) { hold = false; reading(); await new Promise(resolve => { release = resolve }) }
            return value
        },
        async delete() { stored = false }
    }
    t.mock.method(globalThis, 'fetch', async () => ({ ok: true })) // revocación en Discord
    const { request } = await fixture(t, { authDB })
    hold = true
    const pending = request('/api/discordinfo')
    await started
    assert.equal((await request('/logout')).status, 302)
    release()
    assert.deepEqual(JSON.parse((await pending).text), [null, null])
    assert.deepEqual(JSON.parse((await request('/api/discordinfo')).text), [null, null])
})

test('Los roles con multiplicador no se publican si están ocultos', async t => {
    const { request, guild, contexts } = await fixture(t)
    guild.settings.multipliers.roles = [{ id: role, boost: 2 }]
    guild.settings.hideMultipliers = true
    assert.equal((await request('/api/leaderboard')).status, 200)
    const lookups = contexts.filter(c => c.members)
    assert.ok(lookups.length)
    assert.ok(lookups.every(c => c.importantRoles.length === 0))
})

test('Los ID inventados no expulsan de la caché al servidor real', async () => {
    let reads = 0
    const cache = require('../classes/LeaderboardCache')({ max: 2, load: async key => {
        if (key === 'caído') throw Error('sin conexión')
        return key === 'real' ? { reads: ++reads } : null
    } })
    await cache.get('real')
    await Promise.all(['a', 'b', 'c', 'd'].map(key => cache.get(key)))
    await assert.rejects(cache.get('caído'))
    await cache.get('real')
    assert.equal(reads, 1)
    for (const key of ['a', 'd', 'caído']) assert.equal(cache.peek(key), undefined)
})

test('Un fallo de Discord no oculta a los miembros durante diez minutos ni en otros servidores', async t => {
    t.mock.timers.enable({ apis: ['Date'], now: 1000 })
    let failing = true, calls = 0
    const makeGuild = id => {
        const cache = new Map()
        return { id, roles: { cache: { filter: () => ({ sort: () => [] }) } }, iconURL() {}, members: { cache, async fetch() { calls++; if (failing) throw Error('límite') } } }
    }
    const cl = { guilds: { cache: new Map(['a', 'b'].map(id => [id, makeGuild(id)])) } }
    let load
    const directory = require('../classes/PublicDirectory')({ shard: { async broadcastEval(fn, { context }) { load = () => fn(cl, context); return [await load()] } } })
    await directory('a', [member])
    await load()
    assert.equal(calls, 1)
    t.mock.timers.tick(31000)
    failing = false
    await load()
    assert.equal(calls, 2, 'tras un fallo se vuelve a preguntar')
    t.mock.timers.tick(60000)
    await load()
    assert.equal(calls, 2, 'una ausencia confirmada se recuerda')
    await directory('b', [member])
    assert.equal(calls, 3, 'la ausencia en un servidor no vale para otro')
})

test('El estilo de la tarjeta rechaza un servidor que no sea texto', async t => {
    const { request } = await fixture(t)
    assert.equal((await request(`/api/rankStyle?guildID[]=${guildID}`)).status, 400)
})
