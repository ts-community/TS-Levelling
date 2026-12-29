const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { run } = require('../commands/misc/json_import')
const id = '123456789012345678'
const options = { xp: true }
const uri = process.env.STAFF_TEST_MONGO

test('Una importación simple solo modifica la XP indicada, incluso con cero', async () => {
    const result = await run(null, 'guild', options, { users: { [id]: { xp: 0 }, '333333333333333333': { messages: 3 } } })
    assert.deepEqual(result.data, { [`users.${id}.xp`]: 0 })
    const invalid = await run(null, 'guild', options, { [id]: { xp: 1 }, '555555555555555555': { xp: -1 } })
    assert.equal(invalid.code, 'invalidImport')
    assert.equal(invalid.data, undefined)
})

test('Una copia con XP no sustituye el resto de la ficha en MongoDB', { skip: !uri }, async t => {
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:\d+\/?$/)
    const dbName = 'web_import_' + randomUUID().replaceAll('-', '')
    const con = await require('mongoose').createConnection(uri, { dbName }).asPromise()
    t.after(async () => { if (con.name === dbName) await con.dropDatabase(); await con.close() })
    const Guild = con.model('Guild', require('../database_schema').schema)
    const user = { xp: 10, messages: 27, hidden: true, streak: { current: 3 }, records: { first: true } }
    await Guild.create({ _id: 'guild', users: { [id]: user } })
    const result = await run(null, 'guild', options, { users: { [id]: { xp: 123 } } })
    await Guild.findByIdAndUpdate('guild', { $set: result.data })
    assert.deepEqual((await Guild.findById('guild').lean()).users[id], { ...user, xp: 123 })
})

test('Trasladar la XP de otro servidor conserva el resto de cada ficha', async () => {
    const transfer = require('../commands/misc/polaris_transfer').run
    const client = users => ({ db: { fetch: async () => ({ users }) } })
    const guilds = [{ id: 'origen', owner: true, name: 'Origen' }]
    const settings = { serverID: 'origen', xp: true }
    const cooldown = Date.now() + 60000
    const { data } = await transfer(client({ [id]: { xp: 50, cooldown, messages: 9 }, '333333333333333333': { messages: 3 } }), 'destino', settings, guilds)
    assert.deepEqual(data, { [`users.${id}.xp`]: 50, [`users.${id}.cooldown`]: cooldown })
    assert.equal((await transfer(client(undefined), 'destino', settings, guilds)).code, 'noData')
})
