const Tools = require('./Tools.js')

const MODES = {
    pokemonCaught: { label: 'Pokétwo', unit: 'capturas' },
    countingSent: { label: 'Counting', unit: 'números válidos' },
}
const MIN_PROGRESS = 10

// Misma visibilidad y desempate que /top: estadística y luego XP.
function leaderboard(users, settings, stat) {
    return Object.entries(users)
        .map(([id, user]) => ({
            id, xp: Number(user?.xp) || 0,
            value: Number(user?.[stat]) || 0,
            hidden: user?.hidden,
        }))
        .filter(user => !user.hidden && user.value > 0 && user.xp > 0
            && Tools.global.getLevel(user.xp, settings) > 0)
        .sort((a, b) => b.value - a.value || b.xp - a.xp)
}

// `before` es la imagen anterior del $inc atómico de esta captura/número.
// Así cada evento anuncia su propio cruce, aunque lleguen varios a la vez.
async function announce(message, before, userId, stat) {
    const mode = MODES[stat]
    const settings = before?.settings
    if (!mode || !settings?.enabled || settings.leaderboard?.disabled) return

    const users = before.users || {}
    const user = users[userId]
    const value = (Number(user?.[stat]) || 0) + 1
    if (value < MIN_PROGRESS) return

    const oldBoard = leaderboard(users, settings, stat)
    const oldIndex = oldBoard.findIndex(row => row.id === userId)
    if (oldIndex < 0) return
    const newBoard = leaderboard({
        ...users, [userId]: { ...user, [stat]: value },
    }, settings, stat)
    const newIndex = newBoard.findIndex(row => row.id === userId)
    if (newIndex < 0 || newIndex >= oldIndex) return

    const overtaken = oldBoard.slice(newIndex, oldIndex).map(row => row.id)
    const mentions = overtaken.slice(0, 3).map(id => `<@${id}>`)
    const names = mentions.length > 1
        ? `${mentions.slice(0, -1).join(', ')} y ${mentions.at(-1)}`
        : mentions[0]
    const extra = overtaken.length > mentions.length ? ` y a **${overtaken.length - mentions.length} más**` : ''
    await message.reply({
        content: `<@${userId}> ha adelantado a ${names}${extra} en ${mode.label} y se coloca en el **puesto #${newIndex + 1}**, con **${value.toLocaleString('es-ES')} ${mode.unit}**.`,
        // Solo se avisa a quien adelanta. El autor del mensaje original
        // puede ser el bot de Pokétwo, por eso repliedUser queda desactivado.
        allowedMentions: { parse: [], users: [userId], roles: [], repliedUser: false },
        failIfNotExists: false,
    })
}

module.exports = { announce }
