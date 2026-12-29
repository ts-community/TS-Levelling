const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { resetXp } = require("../classes/ResetXp.js")

const uri = process.env.STAFF_TEST_MONGO

test("borrar la XP conserva récords, mensajes, rachas y ajustes", { skip: !uri }, async t => {
    const dbName = "reset_" + randomUUID().replaceAll("-", "")
    const con = await require("mongoose").createConnection(uri, { dbName }).asPromise()
    t.after(async () => { await con.dropDatabase(); await con.close() })
    const servers = con.collection("servers")
    const client = { db: { model: { collection: servers } } }
    const ana = { xp: 900, monthlyXP: 90, dailyXP: 9, messages: 40, monthlyPeriod: "2026-12", records: { "streak:7": true }, streak: { current: 7 }, coins: 5 }
    await servers.insertMany([
        { _id: "g1", settings: { enabled: true }, info: { lastUpdate: 1, monthlyMessagesPeriod: "2026-12" }, users: { 1: ana, 2: { messages: 3 } } },
        { _id: "otro", users: { 1: ana } },
        { _id: "vacio" },
    ])

    assert.equal(await resetXp(client, "g1", 123), true)
    const after = await servers.findOne({ _id: "g1" })
    assert.deepEqual(after.users["1"], { ...ana, xp: 0, monthlyXP: 0, dailyXP: 0 })
    assert.equal(after.users["2"].messages, 3)
    assert.deepEqual(after.settings, { enabled: true })
    assert.deepEqual(after.info, { lastUpdate: 123, monthlyMessagesPeriod: "2026-12" })
    assert.deepEqual((await servers.findOne({ _id: "otro" })).users["1"], ana)

    assert.equal(await resetXp(client, "vacio"), true)
    assert.equal(await resetXp(client, "no-existe"), false)
})
