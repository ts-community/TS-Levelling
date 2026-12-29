const { test } = require("node:test")
const assert = require("node:assert/strict")
const jsonImport = require("../commands/misc/json_import.js")
const transfer = require("../commands/misc/polaris_transfer.js")

const A = "105000000000000001"
const B = "105000000000000002"

test("importar JSON solo toca la XP y descarta entradas no válidas", async () => {
    const { data, details } = await jsonImport.run({}, "g1", { xp: true }, { users: {
        [A]: { xp: "500", cooldown: 12.4, messages: 9, records: { a: true } },
        [B]: { xp: 0, hidden: true },
        "105000000000000003": { xp: "" },
        "105000000000000004": { xp: -5 },
        "105000000000000005": { xp: "Infinity" },
        "105000000000000006": null,
        [A + ".records"]: { xp: 1 },
        "toString": { xp: 1 },
    } })
    assert.deepEqual(data, {
        [`users.${A}.xp`]: 500,
        [`users.${A}.cooldown`]: 12,
        [`users.${B}.xp`]: 0,
        [`users.${B}.hidden`]: true,
    })
    assert.match(details[0], /^2 /)
})

test("traer la XP de otro servidor no sustituye la ficha del miembro", async () => {
    const future = Date.now() + 60_000
    const client = { db: { fetch: async () => ({ users: { [A]: { xp: 70, messages: 3, cooldown: future }, [B]: { messages: 1, cooldown: 5 } } }) } }
    const { data } = await transfer.run(client, "g1", { xp: true, serverID: "g2" }, [{ id: "g2", owner: true, name: "Otro" }])
    assert.deepEqual(data, { [`users.${A}.xp`]: 70, [`users.${A}.cooldown`]: future, [`users.${B}.xp`]: 0 })
})
