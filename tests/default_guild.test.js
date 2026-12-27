const { test } = require("node:test")
const assert = require("node:assert/strict")
const { once } = require("node:events")
const express = require("express")

test("rellena el servidor al leer y no desvía el guardado de ajustes", async t => {
    const app = express()
    app.use(require("../app/default-guild")("123"))
    app.get("/api/settings/:id", (req, res) => res.send(`leer ${req.params.id} ${req.query.a || ""}`.trim()))
    app.post("/api/settings", (req, res) => res.send("guardar"))
    const server = app.listen(0, "127.0.0.1")
    t.after(() => server.close())
    await once(server, "listening")
    const call = async (path, method = "GET") => {
        const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method })
        return [res.status, await res.text()]
    }
    assert.deepEqual(await call("/api/settings"), [200, "leer 123"])
    assert.deepEqual(await call("/api/settings/?a=1"), [200, "leer 123 1"])
    assert.deepEqual(await call("/api/settings/456"), [200, "leer 456"])
    assert.deepEqual(await call("/api/settings", "POST"), [200, "guardar"])
    assert.equal((await call("/api/settings", "HEAD"))[0], 200)
})
