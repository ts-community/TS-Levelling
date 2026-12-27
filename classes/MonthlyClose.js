// Cierre del mes en dos partes:
//  1. freeze: en cuanto cambia el mes se guarda una copia de los contadores y se
//     avanza el periodo, sin depender de Discord ni de la API de la votación.
//  2. finish: con esa copia se resuelve la votación, el top y los premios. Si algo
//     falla se reintenta más tarde con los mismos datos.
// Antes todo iba junto: si fallaba la votación el mes no se cerraba, cada mensaje
// volvía a leerlo todo y quien hablaba en el mes nuevo se caía del top anterior.
const MonthlyTop = require("./MonthlyTop.js")

const REWARD_DAYS = 3

const pick = data => ({
    xp: Number(data.xp) || 0,
    monthlyXP: Number(data.monthlyXP) || 0,
    monthlyMessages: Number(data.monthlyMessages) || 0,
    monthlyPeriod: data.monthlyPeriod,
})

function buildFreeze(server, period, now = Date.now()) {
    const vote = server.info?.monthlyStaffVote
    const ownVote = String(vote?.period) === String(period) ? vote : null
    const candidates = new Set((ownVote?.candidates || []).map(item => String(item.id)))
    const users = {}
    for (const [id, data] of Object.entries(server.users || {})) {
        if (!data) continue
        const active = String(data.monthlyPeriod) === String(period) && Number(data.monthlyXP) > 0
        if (active || candidates.has(id)) users[id] = pick(data)
    }
    return { period, frozenAt: now, vote: ownVote, users }
}

// Una sola escritura: o se guarda la copia y se avanza el mes, o ninguna.
async function freeze(client, guildId, server, period, currentPeriod) {
    await client.db.update(guildId, {
        $set: {
            "info.monthlyMessagesPeriod": currentPeriod,
            [`monthlyClose.${period}`]: buildFreeze(server, period),
        },
    }).exec()
}

async function finishOne(client, guild, server, frozen, deps) {
    const { period } = frozen
    if (frozen.top) {
        const saved = server.info?.monthlyTop
        return rewardOne(client, guild, frozen, String(saved?.period) === String(period) ? saved.rewards : null, deps)
    }
    const members = await deps.getMembers(guild)
    if (!members) return { error: "no se pudo leer la lista completa de miembros" }

    const saved = server.info?.monthlyStaffVote
    const view = {
        settings: server.settings,
        users: frozen.users || {},
        info: { ...server.info, monthlyStaffVote: String(saved?.period) === String(period) ? saved : frozen.vote },
    }
    const top = MonthlyTop.buildMonthlySnapshot(view, members, period, deps.getLevel)
    top.staff = []

    if (guild.id === MonthlyTop.MAIN_GUILD_ID) {
        const vote = await deps.resolveStaffVote(client, guild, view, period)
        if (vote?.error) return { error: `votación del staff: ${vote.error}` }
        if (!vote) console.warn(`No monthly staff vote found for ${period} in ${guild.id}: closing without Staff del Mes`)
        if (vote?.winnerId) {
            top.staff = [MonthlyTop.buildStaffWinnerEntry(view, period, vote.winnerId,
                deps.getLevel(view.users[vote.winnerId]?.xp || 0, server.settings))]
            top.staffVote = {
                winnerId: vote.winnerId,
                winnerLabel: vote.winnerLabel,
                votes: vote.winnerVotes,
                tieBreak: vote.tieBreak === true,
                totalVotes: (vote.results || []).reduce((sum, item) => sum + (Number(item.votes) || 0), 0),
            }
        }
    }

    // Con el top decidido solo quedan los premios: la copia ya no hace falta
    const main = guild.id === MonthlyTop.MAIN_GUILD_ID
    const next = { period, frozenAt: frozen.frozenAt, top }
    await client.db.update(guild.id, {
        $set: { "info.monthlyTop": { period, ...top }, ...(main ? { [`monthlyClose.${period}`]: next } : {}) },
        ...(main ? {} : { $unset: { [`monthlyClose.${period}`]: "" } }),
    }).exec()
    return main ? rewardOne(client, guild, next, null, deps) : { top }
}

// Reparte los premios. El anuncio solo va en el primer intento; las monedas que
// UnbelievaBoat rechace se reintentan hasta REWARD_DAYS días.
async function rewardOne(client, guild, close, rewards, deps) {
    const { period, top } = close
    const first = !close.rewarded
    if (first) {
        await client.db.update(guild.id, { $set: { [`monthlyClose.${period}.rewarded`]: true } }).exec()
    }
    const { failed } = await deps.reward(guild, top, period, { first, rewards })
    if (failed > 0 && Date.now() - close.frozenAt < REWARD_DAYS * 24 * 3600 * 1000) {
        return { top, error: `faltan ${failed} pagos del top mensual` }
    }
    if (failed > 0) console.warn(`Monthly close ${period} for ${guild.id}: ${failed} payments given up`)
    await client.db.update(guild.id, { $unset: { [`monthlyClose.${period}`]: "" } }).exec()
    return { top }
}

// Termina los meses pendientes, del más antiguo al más nuevo.
const running = new Set()
async function finish(client, guild, deps) {
    if (running.has(guild.id)) return []
    running.add(guild.id)
    try {
        const server = await client.db.fetch(guild.id, ["info", "settings", "monthlyClose"]).exec()
        const pending = Object.values(server?.monthlyClose || {}).filter(item => item?.period)
            .sort((a, b) => String(a.period).localeCompare(String(b.period)))
        const results = []
        for (const frozen of pending) {
            const result = await finishOne(client, guild, server, frozen,
                { resolveStaffVote: MonthlyTop.resolveStaffVote, ...deps }).catch(error => ({ error: error.message }))
            if (result.error) console.warn(`Monthly close ${frozen.period} for ${guild.id} will be retried: ${result.error}`)
            results.push({ period: frozen.period, ...result })
        }
        return results
    } finally {
        running.delete(guild.id)
    }
}

module.exports = { buildFreeze, freeze, finish }
