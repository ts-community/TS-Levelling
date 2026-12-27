const { test } = require("node:test")
const assert = require("node:assert/strict")
const mongoose = require("mongoose")

test("guardar no trae de vuelta el documento entero salvo que se pida", t => {
    t.mock.method(mongoose, "connect", async () => {})
    t.mock.method(console, "log", () => {})
    const Model = require("../classes/DatabaseModel.js")
    const db = new Model("prueba_update", new mongoose.Schema({ _id: String, users: Object }))
    assert.deepEqual(db.update("g", { $inc: { "users.1.xp": 1 } }).projection(), { _id: 1 })
    assert.deepEqual(db.update("g", {}, { projection: { users: 1 } }).projection(), { users: 1 })
    assert.equal(db.update("g", {}, { upsert: true }).getOptions().upsert, true)
})
