const { test } = require("node:test")
const assert = require("node:assert/strict")
const { randomUUID } = require("node:crypto")
const MonthlyClose = require("../classes/MonthlyClose.js")
const MonthlyTop = require("../classes/MonthlyTop.js")

const uri = process.env.STAFF_TEST_MONGO
const guildId = MonthlyTop.MAIN_GUILD_ID
const stats = (monthlyXP, extra = {}) => ({ xp: monthlyXP * 10, monthlyXP, monthlyMessages: monthlyXP / 10, monthlyPeriod: "2026-12", records: { a: true }, ...extra })
const members = new Map(["ana", "beto", "staff"].map(id => [id, { id, user: {}, roles: { cache: { some: fn => id === "staff" && fn({ id: MonthlyTop.STAFF_ROLE_IDS[0] }) } } }]))

function makeServer() {
    return {
        _id: guildId, settings: {},
        info: { monthlyMessagesPeriod: "2026-12", monthlyStaffVote: { period: "2026-12", messageId: "m", candidates: [{ id: "staff" }] } },
        users: { ana: stats(500), beto: stats(300), staff: stats(900), fuera: stats(800), viejo: stats(999, { monthlyPeriod: "2026-11" }) },
    }
}

test("la copia del mes guarda solo lo necesario para el top y la votación", () => {
    const server = makeServer()
    server.info.monthlyStaffVote.candidates.push({ id: "viejo" })
    const copy = MonthlyClose.buildFreeze(server, "2026-12", 1)
    assert.deepEqual(Object.keys(copy.users).sort(), ["ana", "beto", "fuera", "staff", "viejo"])
    assert.deepEqual(copy.users.ana, { xp: 5000, monthlyXP: 500, monthlyMessages: 50, monthlyPeriod: "2026-12" })
    assert.equal(copy.vote.messageId, "m")
    assert.equal(MonthlyClose.buildFreeze({ ...server, info: {} }, "2026-12").vote, null)
})

test("si la votación falla, el mes avanza y al reintentar se premia a quien toca", { skip: !uri }, async t => {
    const dbName = "close_" + randomUUID().replaceAll("-", "")
    const con = await require("mongoose").createConnection(uri, { dbName }).asPromise()
    t.after(async () => { await con.dropDatabase(); await con.close() })
    const servers = con.collection("servers")
    await servers.insertOne(makeServer())
    const get = () => servers.findOne({ _id: guildId })
    const client = { db: {
        fetch: () => ({ exec: get }),
        update: (id, data) => ({ exec: () => servers.updateOne({ _id: id }, data) }),
    } }
    const guild = { id: guildId }
    const rewarded = []
    const failures = [1]
    let vote = async () => ({ error: "API caída" })
    const deps = {
        getLevel: xp => xp / 1000,
        getMembers: async () => members,
        resolveStaffVote: (...args) => vote(...args),
        reward: async (g, top, period, { first }) => { rewarded.push({ top, period, first }); return { failed: failures.shift() || 0 } },
    }

    await MonthlyClose.freeze(client, guildId, await get(), "2026-12", "2027-01")
    assert.equal((await get()).info.monthlyMessagesPeriod, "2027-01", "el mes avanza sin esperar a nadie")

    // Ana habla en enero antes de que se resuelva la votación
    await servers.updateOne({ _id: guildId }, { $set: { "users.ana.monthlyXP": 5, "users.ana.monthlyPeriod": "2027-01" } })
    assert.match((await MonthlyClose.finish(client, guild, deps))[0].error, /API caída/)
    assert.equal(rewarded.length, 0)
    assert.ok((await get()).monthlyClose["2026-12"], "sigue pendiente")

    vote = async (c, g, view) => {
        assert.equal(view.users.staff.monthlyXP, 900)
        return { winnerId: "staff", winnerLabel: "Staff", winnerVotes: 3, results: [{ votes: 3 }] }
    }
    // Dos intentos a la vez solo premian una vez
    await Promise.all([MonthlyClose.finish(client, guild, deps), MonthlyClose.finish(client, guild, deps)])
    await MonthlyClose.finish(client, guild, deps)
    assert.deepEqual(rewarded.map(r => r.first), [true, false], "un pago rechazado se reintenta sin repetir el anuncio")
    assert.deepEqual(rewarded[0].top.members.map(m => [m.id, m.xp]), [["ana", 500], ["beto", 300]])
    assert.equal(rewarded[0].top.staff[0].id, "staff")
    const after = await get()
    assert.deepEqual(after.monthlyClose, {})
    assert.equal(after.info.monthlyTop.period, "2026-12")
    assert.equal(after.users.ana.monthlyXP, 5, "el mes nuevo no se toca")
})

test("sin votación en la API el mes se cierra sin Staff del Mes", async () => {
    const info = { monthlyStaffVote: { period: "2026-12", source: "web", messageId: "m", candidates: [] } }
    const channel = { guild: { id: "g1" }, isTextBased: () => true, send: async () => { throw new Error("sin permisos") } }
    const client = { channels: { fetch: async () => channel, cache: new Map() }, db: { update: () => ({ exec: async () => {} }) } }
    const close = error => MonthlyTop.resolveStaffVote(client, { id: "g1" }, { info, users: {} }, "2026-12", { closeMonthlyVote: async () => { throw error } })
    assert.equal(await close(Object.assign(new Error("No hay"), { status: 404 })), null)
    assert.match((await close(new Error("red"))).error, /red/)

    // Que Discord rechace el aviso del ganador no invalida el resultado
    const done = await MonthlyTop.resolveStaffVote(client, { id: "g1" }, { info, users: {} }, "2026-12",
        { closeMonthlyVote: async () => ({ results: [{ id: "s1", label: "S", votes: 2 }] }) })
    assert.equal(done.error, undefined)
    assert.equal(done.winnerId, "s1")
})
