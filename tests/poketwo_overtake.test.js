const { test } = require('node:test')
const assert = require('node:assert/strict')
const { recordCatch } = require('../classes/PoketwoOvertake.js')

const settings = {
    enabled: true, leaderboard: {},
    curve: { 1: 100, 2: 0, 3: 0 }, rounding: 1, maxLevel: 100,
}
const player = (pokemonCaught, extra = {}) => ({ xp: 1000, pokemonCaught, ...extra })

function setup(users, overrides = {}) {
    const doc = { users: structuredClone(users), settings: { ...settings, ...overrides } }
    const replies = []
    const writes = []
    const client = { db: {
        update(guildId, update, options) {
            writes.push({ guildId, update, options })
            return { async exec() {
                // Simula el $inc atómico y su imagen anterior, sin red ni MongoDB.
                const before = structuredClone(doc)
                const [path, increment] = Object.entries(update.$inc)[0]
                const [, id, field] = path.split('.')
                const user = doc.users[id] ||= {}
                user[field] = (user[field] || 0) + increment
                return before
            } }
        },
    } }
    const message = id => ({
        id, guild: { id: 'guild' }, author: { id: 'poketwo', bot: true },
        async reply(payload) { replies.push({ messageId: id, ...payload }) },
    })
    return { client, doc, replies, writes, message }
}

test('Pokétwo: responde a la captura, muestra ambos @ y solo permite el ping del ganador', async () => {
    const ctx = setup({ a: player(10), b: player(10, { xp: 2000 }), c: player(20) })
    await recordCatch(ctx.client, ctx.message('catch-1'), 'a')

    assert.equal(ctx.doc.users.a.pokemonCaught, 11)
    assert.equal(ctx.replies.length, 1)
    const reply = ctx.replies[0]
    assert.equal(reply.messageId, 'catch-1')
    assert.equal(reply.content, '<@a> ha adelantado a <@b> en Pokétwo y se coloca en el **puesto #2**, con **11 capturas**.')
    assert.deepEqual(reply.allowedMentions, { parse: [], users: ['a'], roles: [], repliedUser: false })
    assert.equal(reply.failIfNotExists, false)
    assert.deepEqual(ctx.writes, [{
        guildId: 'guild', update: { $inc: { 'users.a.pokemonCaught': 1 } },
        options: { returnDocument: 'before' },
    }])
})

test('Pokétwo: el mínimo de 10 capturas incluye la décima', async () => {
    for (const [previous, expected] of [[8, 0], [9, 1]]) {
        const ctx = setup({ a: player(previous), b: player(previous, { xp: 2000 }) })
        await recordCatch(ctx.client, ctx.message('catch'), 'a')
        assert.equal(ctx.doc.users.a.pokemonCaught, previous + 1)
        assert.equal(ctx.replies.length, expected)
    }
})

test('Pokétwo: no anuncia una captura sin mejora de puesto', async () => {
    const ctx = setup({ a: player(10), b: player(20) })
    await recordCatch(ctx.client, ctx.message('catch'), 'a')
    assert.equal(ctx.doc.users.a.pokemonCaught, 11)
    assert.deepEqual(ctx.replies, [])
})

test('Pokétwo: los empates se resuelven por XP como en /top', async () => {
    for (const [xp, expected] of [[500, 0], [1000, 0], [2000, 1]]) {
        const ctx = setup({ b: player(11), a: player(10, { xp }) })
        await recordCatch(ctx.client, ctx.message('catch'), 'a')
        assert.equal(ctx.replies.length, expected)
    }
})

test('Pokétwo: agrupa a los adelantados y limita las menciones en grupos grandes', async () => {
    const ctx = setup({
        a: player(10), b: player(10, { xp: 5000 }), c: player(10, { xp: 4000 }),
        d: player(10, { xp: 3000 }), e: player(10, { xp: 2000 }),
    })
    await recordCatch(ctx.client, ctx.message('catch'), 'a')
    assert.equal(ctx.replies.length, 1)
    assert.equal(ctx.replies[0].content, '<@a> ha adelantado a <@b>, <@c> y <@d> y a **1 más** en Pokétwo y se coloca en el **puesto #1**, con **11 capturas**.')
    assert.deepEqual(ctx.replies[0].allowedMentions.users, ['a'])
})

test('Pokétwo: respeta los usuarios ocultos y el nivel mínimo para aparecer en /top', async () => {
    for (const excluded of [{ hidden: true }, { xp: 0 }, { xp: 50 }]) {
        const rival = setup({ a: player(10), b: player(10, { xp: 2000, ...excluded }) })
        await recordCatch(rival.client, rival.message('catch'), 'a')
        assert.deepEqual(rival.replies, [])

        const catcher = setup({ a: player(10, excluded), b: player(10, { xp: 2000 }) })
        await recordCatch(catcher.client, catcher.message('catch'), 'a')
        assert.equal(catcher.doc.users.a.pokemonCaught, 11)
        assert.deepEqual(catcher.replies, [])
    }
})

test('Pokétwo: cuenta las capturas con la clasificación desactivada sin anunciar', async () => {
    for (const overrides of [{ enabled: false }, { leaderboard: { disabled: true } }]) {
        const ctx = setup({ a: player(10), b: player(10, { xp: 2000 }) }, overrides)
        await recordCatch(ctx.client, ctx.message('catch'), 'a')
        assert.equal(ctx.doc.users.a.pokemonCaught, 11)
        assert.deepEqual(ctx.replies, [])
    }
})

test('Pokétwo: una primera captura se cuenta sin anunciar una entrada nueva', async () => {
    const ctx = setup({ b: player(10) })
    await recordCatch(ctx.client, ctx.message('catch'), 'a')
    assert.equal(ctx.doc.users.a.pokemonCaught, 1)
    assert.deepEqual(ctx.replies, [])
})

test('Pokétwo: dos capturas simultáneas cuentan dos veces y anuncian el cruce solo una vez', async () => {
    const ctx = setup({ a: player(10), b: player(10, { xp: 2000 }) })
    await Promise.all([
        recordCatch(ctx.client, ctx.message('catch-1'), 'a'),
        recordCatch(ctx.client, ctx.message('catch-2'), 'a'),
    ])
    assert.equal(ctx.doc.users.a.pokemonCaught, 12)
    assert.equal(ctx.replies.length, 1)
    assert.equal(ctx.replies[0].messageId, 'catch-1')
    assert.match(ctx.replies[0].content, /\*\*11 capturas\*\*/)
})

test('Pokétwo: no anuncia si falla la escritura o no hay documento del servidor', async () => {
    const ctx = setup({})
    ctx.client.db.update = () => ({ exec: async () => null })
    await recordCatch(ctx.client, ctx.message('missing'), 'a')
    ctx.client.db.update = () => ({ exec: async () => { throw Error('offline') } })
    await assert.rejects(recordCatch(ctx.client, ctx.message('failed'), 'a'), /offline/)
    assert.deepEqual(ctx.replies, [])
})

test('Pokétwo: un fallo al responder conserva la captura registrada', async () => {
    const ctx = setup({ a: player(10), b: player(10, { xp: 2000 }) })
    const message = ctx.message('catch')
    message.reply = async () => { throw Error('sin permisos') }
    await assert.rejects(recordCatch(ctx.client, message, 'a'), /sin permisos/)
    assert.equal(ctx.doc.users.a.pokemonCaught, 11)
})
