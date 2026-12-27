const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { pruneMembers } = require("../classes/PruneMembers.js")

const uri = process.env.STAFF_TEST_MONGO

test("podar quita solo a quien no llega al mínimo y no pisa la XP ganada a la vez", { skip: !uri }, async t => {
    const dbName = "prune_" + randomUUID().replaceAll("-", "")
    const con = await require("mongoose").createConnection(uri, { dbName }).asPromise()
    t.after(async () => { await con.dropDatabase(); await con.close() })
    const servers = con.collection("servers")
    const client = { db: { model: { collection: servers } } }
    await servers.insertOne({ _id: "g1", settings: { enabled: true }, users: {
        1: { xp: 100, records: { a: true } }, 2: { xp: 99 }, 3: { messages: 4 }, 4: { xp: 5000 }, 5: { xp: 1 },
    } })

    // Quien gana XP mientras se poda conserva lo ganado
    await Promise.all([
        pruneMembers(client, "g1", 100),
        ...Array.from({ length: 50 }, () => servers.updateOne({ _id: "g1" }, { $inc: { "users.4.xp": 1 } })),
    ])
    const after = await servers.findOne({ _id: "g1" })
    assert.deepEqual(after.users, { 1: { xp: 100, records: { a: true } }, 4: { xp: 5050 } })
    assert.deepEqual(after.settings, { enabled: true })
    assert.equal(await pruneMembers(client, "no-existe", 100), false)
})
