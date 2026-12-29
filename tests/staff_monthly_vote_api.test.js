const test = require("node:test")
const assert = require("node:assert/strict")
const Drops = require("../classes/Drops.js")
const StaffMonthlyVoteApi = require("../classes/StaffMonthlyVoteApi.js")

test("la API interna abre la votación con las credenciales y servidor esperados", async () => {
    let requestUrl
    let requestOptions
    const response = await StaffMonthlyVoteApi.openMonthlyVote(
        { period: "2026-11" },
        async (url, options) => {
            requestUrl = url
            requestOptions = options
            return { ok: true, json: async () => ({ status: "open" }) }
        },
        { TS_API_URL: "https://api.example.test/base", INTERNAL_API_KEY: "test-key" },
    )

    assert.equal(requestUrl.href, "https://api.example.test/api/internal/staff/monthly-vote/open")
    assert.equal(requestOptions.method, "POST")
    assert.equal(requestOptions.headers["x-internal-key"], "test-key")
    assert.equal(requestOptions.headers["x-staff-guild"], Drops.MAIN_GUILD_ID)
    assert.deepEqual(JSON.parse(requestOptions.body), { period: "2026-11" })
    assert.equal(response.status, "open")
})

test("la API interna informa errores de respuesta y configuración", async () => {
    await assert.rejects(
        StaffMonthlyVoteApi.closeMonthlyVote(
            { period: "2026-11" },
            async () => ({ ok: false, status: 409, json: async () => ({ error: "Votación aún abierta." }) }),
            { INTERNAL_API_KEY: "test-key" },
        ),
        /Votación aún abierta/,
    )
    await assert.rejects(
        StaffMonthlyVoteApi.openMonthlyVote({}, async () => {}),
        /Falta INTERNAL_API_KEY/,
    )
})

test("sin clave HTTP espera la confirmación de TS-API en la base de Niveles y la reutiliza al reintentar", async t => {
    const old = process.env.INTERNAL_API_KEY
    delete process.env.INTERNAL_API_KEY
    t.after(() => {
        if (old === undefined) delete process.env.INTERNAL_API_KEY
        else process.env.INTERNAL_API_KEY = old
    })
    let job
    let writes = 0
    const jobs = {
        findOne: async query => {
            if (query.requestId) {
                assert.equal(query.requestId, job.requestId)
                assert.equal(query.pending, false)
                job = { ...job, pending: false, result: { status: "open", period: job.period } }
            }
            return job
        },
        replaceOne: async (filter, data) => {
            assert.equal(filter._id, Drops.MAIN_GUILD_ID + ":open")
            writes++
            job = data
        },
    }
    const db = { collection: name => { assert.equal(name, "staff_vote_jobs"); return jobs } }
    const api = StaffMonthlyVoteApi.forClient({ db: { model: { db: { db } } } })
    const payload = { period: "2026-12" }
    assert.equal((await api.openMonthlyVote(payload)).status, "open")
    assert.equal((await api.openMonthlyVote(payload)).status, "open")
    assert.equal(writes, 1)
    assert.equal(job.body, payload)
})
