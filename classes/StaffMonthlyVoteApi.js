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
        throw Object.assign(new Error(result?.error || `La API de votación respondió ${response.status}.`), { status: response.status })
    }
    return result
}

async function openMonthlyVote(payload, request, env) {
    return requestStaffVote("open", payload, request, env)
}

async function closeMonthlyVote(payload, request, env) {
    return requestStaffVote("close", payload, request, env)
}

module.exports = { openMonthlyVote, closeMonthlyVote }
