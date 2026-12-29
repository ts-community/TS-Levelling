const { randomUUID } = require("node:crypto")
const { setTimeout: wait } = require("node:timers/promises")
const DEFAULT_API_URL = "http://127.0.0.1:4322"

async function requestStaffVote(action, body, request = fetch, env = process.env) {
    const key = env.INTERNAL_API_KEY
    if (!key) throw new Error("Falta INTERNAL_API_KEY para la votación web del Staff.")

    const baseUrl = env.TS_API_URL || DEFAULT_API_URL
    const response = await request(
        new URL(`/api/internal/staff/monthly-vote/${action}`, baseUrl),
        {
            method: "POST",
            headers: {
                "content-type": "application/json",
                "x-internal-key": key,
                "x-staff-guild": require("./Drops.js").MAIN_GUILD_ID,
            },
            body: JSON.stringify(body),
            redirect: "error",
            signal: AbortSignal.timeout(10000),
        },
    )
    const result = await response.json()
    if (!response.ok) {
        throw new Error(result?.error || `La API de votación respondió ${response.status}.`)
    }
    return result
}

async function openMonthlyVote(payload, request, env) {
    return requestStaffVote("open", payload, request, env)
}

async function closeMonthlyVote(payload, request, env) {
    return requestStaffVote("close", payload, request, env)
}

// La conexión de Niveles ya se comparte con el panel para gestionar drops.
// Si el bot no tiene credenciales HTTP, TS-API procesa la petición en su propia
// base y devuelve solo el estado o los totales finales. No publicar sin respuesta.
function forClient(client) {
    if (process.env.INTERNAL_API_KEY) return { openMonthlyVote, closeMonthlyVote }
    const db = client.db.model?.db?.db
    if (!db) return { openMonthlyVote, closeMonthlyVote }
    const jobs = db.collection("staff_vote_jobs")
    const guildId = require("./Drops.js").MAIN_GUILD_ID
    async function submit(action, body) {
        const _id = guildId + ":" + action
        const period = body.period
        const prior = await jobs.findOne({ _id, period })
        if (prior?.result && !prior.pending) return prior.result
        const requestId = prior?.pending ? prior.requestId : randomUUID()
        if (!prior?.pending) {
            await jobs.replaceOne({ _id }, { _id, period, requestId, pending: true, body }, { upsert: true })
        }
        const deadline = Date.now() + 22_000
        while (Date.now() < deadline) {
            await wait(1000)
            const answer = await jobs.findOne({ _id, requestId, pending: false })
            if (answer?.error) throw new Error(answer.error)
            if (answer?.result) return answer.result
        }
        throw new Error("TS-API no ha confirmado la solicitud en Niveles. Comprueba el despliegue y LEVELS_DB_NAME.")
    }
    return {
        openMonthlyVote: body => submit("open", body),
        closeMonthlyVote: body => submit("close", body),
    }
}

module.exports = { openMonthlyVote, closeMonthlyVote, forClient }
