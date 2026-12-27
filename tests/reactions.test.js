const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const { undoReaction } = require("../classes/RecordTracker.js")

const uri = process.env.STAFF_TEST_MONGO

test("quitar una reacción la descuenta a los dos lados, sin bajar de 0", { skip: !uri }, async t => {
    const dbName = "reactions_" + randomUUID().replaceAll("-", "")
    const con = await require("mongoose").createConnection(uri, { dbName }).asPromise()
    t.after(async () => { await con.dropDatabase(); await con.close() })
    const servers = con.collection("servers")
    const client = { db: { model: { collection: servers } } }
    await servers.insertOne({ _id: "g", users: { ana: { reactionsSent: 1, reactionsReceived: 4 }, beto: { reactionsReceived: 1 } } })
    const message = { author: { id: "beto" } }

    await undoReaction(client, "g", message, { id: "beto" }) // a sí mismo: no contaba
    await undoReaction(client, "g", message, { id: "robot", bot: true })
    await undoReaction(client, "g", message, { id: "ana" })
    await undoReaction(client, "g", message, { id: "ana" })
    await undoReaction(client, "g", message, { id: "nuevo" })
    assert.deepEqual((await servers.findOne({ _id: "g" })).users, { ana: { reactionsSent: 0, reactionsReceived: 4 }, beto: { reactionsReceived: 0 } })
})
