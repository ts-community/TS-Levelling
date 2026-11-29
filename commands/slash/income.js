const { MessageFlags, PermissionFlagsBits } = require("discord.js")
const config = require("../../config.json")
const Drops = require("../../classes/Drops.js")

// Roles que cuentan como "income". Se pueden cambiar en config.json
// (incomeRoleIds) sin tocar el código.
const INCOME_ROLE_IDS = (Array.isArray(config.incomeRoleIds) ? config.incomeRoleIds : [])
    .map(id => String(id).trim())
    .filter(Boolean)
const INCOME_ROLE_SET = new Set(INCOME_ROLE_IDS)

// Roles de eventos de economía que se quitan al cargar un respaldo.
const EVENT_ROLE_IDS = (Array.isArray(config.eventRoleIds) ? config.eventRoleIds : [])
    .map(id => String(id).trim())
    .filter(Boolean)

const DEFAULT_RESET_BALANCE = 5000
const MAX_BALANCE = 2147483647
// Pausa entre escrituras: ~3 peticiones/s a Boat y margen de sobra para
// Discord. El mensaje de progreso se edita como mucho cada 2 s.
const WRITE_DELAY_MS = 300
const PROGRESS_INTERVAL_MS = 2000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function rolesOf(member, roleIds) {
    if (!member?.roles?.cache) return []
    return roleIds.filter(id => member.roles.cache.has(id))
}

function incomeRolesOf(member) {
    return rolesOf(member, INCOME_ROLE_IDS)
}

function makeProgress(edit) {
    let lastAt = 0
    let lastText = ""
    return async (text, force = false) => {
        const now = Date.now()
        if (!force && now - lastAt < PROGRESS_INTERVAL_MS) return
        if (text === lastText) return
        lastAt = now
        lastText = text
        await edit(text).catch(() => {})
    }
}

async function fetchGuildMembers(guild) {
    try {
        return { members: await guild.members.fetch(), complete: true }
    } catch {
        return { members: guild.members.cache, complete: false }
    }
}

function normalizeCoins(value) {
    return Math.min(MAX_BALANCE, Math.max(0, Math.round(Number(value) || 0)))
}

// Guarda en DB el saldo actual (total de Boat) y los roles de income de
// cada miembro. No escribe en la API: solo lee el leaderboard.
async function saveBackup(client, guild, userId, progress) {
    await progress("💾 Leyendo los saldos de UnbelievaBoat...", true)
    const boatUsers = await Drops.fetchBoatLeaderboardAll(guild.id)
    const balances = new Map()
    for (const user of boatUsers) {
        const id = String(user?.user_id || "")
        if (!id) continue
        balances.set(id, normalizeCoins(user?.total ?? Drops.boatBalanceTotal(user)))
    }

    await progress(`💾 Leyendo miembros... (${balances.size} cuentas en la API)`, true)
    const { members, complete } = await fetchGuildMembers(guild)

    const users = {}
    let withRoles = 0
    for (const member of members.values()) {
        if (member.user?.bot) continue
        const roles = incomeRolesOf(member)
        const hasBalance = balances.has(member.id)
        if (!hasBalance && !roles.length) continue
        users[member.id] = { coins: balances.get(member.id) ?? 0, roles }
        if (roles.length) withRoles++
    }

    const backup = { savedAt: Date.now(), savedBy: String(userId), users }
    await client.db.update(guild.id, { $set: { incomeBackup: backup } }).exec()

    return { saved: Object.keys(users).length, withRoles, apiUsers: balances.size, complete }
}

// Restaura los saldos y roles guardados. Los roles de income se dejan
// exactamente como en el respaldo (quita los que sobren y añade los que
// falten); el resto de roles del miembro no se toca. Además quita los roles
// del evento de economía a todo el mundo.
async function restoreBackup(client, guild, progress) {
    const doc = await client.db.fetch(guild.id, ["incomeBackup"]).exec().catch(() => null)
    const entries = Object.entries(doc?.incomeBackup?.users || {})
    if (!entries.length) return { error: "No hay datos guardados. Usa /income guardar primero." }

    const { members, complete } = await fetchGuildMembers(guild)

    const eventHolders = []
    for (const member of members.values()) {
        if (member.user?.bot) continue
        const roles = rolesOf(member, EVENT_ROLE_IDS)
        if (roles.length) eventHolders.push({ member, roles })
    }

    let eventChanged = 0
    let eventFail = 0
    for (let index = 0; index < eventHolders.length; index++) {
        const { member, roles } = eventHolders[index]
        try {
            await member.roles.remove(roles)
            eventChanged++
        } catch {
            eventFail++
        }
        await sleep(WRITE_DELAY_MS)
        await progress(`🧨 Quitando roles de evento ${index + 1}/${eventHolders.length} | ${eventChanged} ok / ${eventFail} fallos`)
    }

    let coinsOk = 0
    let coinsFail = 0
    let rolesChanged = 0
    let rolesFail = 0
    let missing = 0

    for (let index = 0; index < entries.length; index++) {
        const [userId, data] = entries[index]
        try {
            await Drops.setBoatBalance(guild.id, userId, normalizeCoins(data?.coins), "Restauración income")
            coinsOk++
        } catch {
            coinsFail++
        }

        let member = members.get(userId)
        if (!member && !complete) member = await guild.members.fetch(userId).catch(() => null)
        if (!member) {
            missing++
        } else {
            const current = incomeRolesOf(member)
            const target = (Array.isArray(data?.roles) ? data.roles : [])
                .map(String)
                .filter(id => INCOME_ROLE_SET.has(id))
            const remove = current.filter(id => !target.includes(id))
            const add = target.filter(id => !current.includes(id))
            if (remove.length || add.length) {
                try {
                    if (remove.length) await member.roles.remove(remove)
                    if (add.length) await member.roles.add(add)
                    rolesChanged++
                } catch {
                    rolesFail++
                }
            }
        }

        await sleep(WRITE_DELAY_MS)
        await progress(`♻️ Restaurando ${index + 1}/${entries.length} | 🪙 ${coinsOk} ok / ${coinsFail} fallos | 🎭 ${rolesChanged} roles | ${missing} fuera del servidor`)
    }

    return { total: entries.length, coinsOk, coinsFail, rolesChanged, rolesFail, missing, eventChanged, eventFail, complete }
}

// Pone a `amount` las monedas de todos los usuarios que constan en la API
// (leaderboard de Boat) y quita los roles de income a todos los miembros.
async function resetEveryone(guild, amount, progress) {
    await progress("🧹 Leyendo los usuarios de UnbelievaBoat...", true)
    const boatUsers = await Drops.fetchBoatLeaderboardAll(guild.id)
    const boatIds = new Set()
    for (const user of boatUsers) {
        const id = String(user?.user_id || "")
        if (id) boatIds.add(id)
    }

    const { members, complete } = await fetchGuildMembers(guild)
    const ids = new Set(boatIds)
    for (const member of members.values()) {
        if (!member.user?.bot && incomeRolesOf(member).length) ids.add(member.id)
    }
    const list = [...ids]

    let coinsOk = 0
    let coinsFail = 0
    let rolesChanged = 0
    let rolesFail = 0
    let missing = 0

    for (let index = 0; index < list.length; index++) {
        const userId = list[index]
        if (boatIds.has(userId)) {
            try {
                await Drops.setBoatBalance(guild.id, userId, amount, "Reinicio income")
                coinsOk++
            } catch {
                coinsFail++
            }
        }

        let member = members.get(userId)
        if (!member && !complete) member = await guild.members.fetch(userId).catch(() => null)
        if (!member) {
            if (boatIds.has(userId)) missing++
        } else {
            const current = incomeRolesOf(member)
            if (current.length) {
                try {
                    await member.roles.remove(current)
                    rolesChanged++
                } catch {
                    rolesFail++
                }
            }
        }

        await sleep(WRITE_DELAY_MS)
        await progress(`🧹 Reiniciando ${index + 1}/${list.length} | 🪙 ${coinsOk} a ${amount} (${coinsFail} fallos) | 🎭 ${rolesChanged} roles quitados (${rolesFail} fallos)`)
    }

    return { total: list.length, coinsOk, coinsFail, rolesChanged, rolesFail, missing, amount }
}

module.exports = {
metadata: {
    permission: "Administrator",
    name: "income",
    description: "Gestiona las monedas y los roles de income de todo el servidor (solo administradores).",
    args: [
        {
            type: "subcommand", name: "guardar",
            description: "Guarda el saldo de monedas y los roles de income de cada miembro.",
        },
        {
            type: "subcommand", name: "cargar",
            description: "Restaura las monedas y los roles de income guardados y quita los roles del evento de economía.",
        },
        {
            type: "subcommand", name: "reiniciar",
            description: "Pone a 5000 las monedas de la API y quita los roles de income.",
            args: [
                {
                    type: "integer", name: "cantidad",
                    description: "Cantidad de monedas (por defecto 5000)",
                    required: false, min: 0, max: MAX_BALANCE,
                },
            ],
        },
    ],
},

async run(client, int, tools) {
    if (!int.guild) return tools.warn("Este comando solo puede usarse dentro de un servidor.")
    if (!int.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        return tools.warn("Necesitas el permiso de Administrador para usar este comando.")
    }
    if (!Drops.boatEnabled()) {
        return tools.warn("La economía no está conectada (falta UNBELIEVABOAT_TOKEN en el servidor del bot).")
    }
    if (!INCOME_ROLE_IDS.length) {
        return tools.warn("No hay roles de income configurados (config.json → incomeRoleIds).")
    }

    const action = int.options.getSubcommand()

    if (action === "guardar") {
        await tools.fetchSettings().catch(() => null)
        await int.deferReply({ flags: MessageFlags.Ephemeral })
        const progress = makeProgress(text => int.editReply({ content: text }))
        try {
            const result = await saveBackup(client, int.guild, int.user.id, progress)
            const lines = [
                "✅ **Datos guardados.**",
                `👥 Miembros guardados: **${tools.commafy(result.saved)}**`,
                `🎭 Con roles de income: **${tools.commafy(result.withRoles)}**`,
                `🪙 Cuentas leídas de la API: **${tools.commafy(result.apiUsers)}**`,
            ]
            if (!result.complete) lines.push("⚠️ No se pudieron leer todos los miembros; el respaldo puede estar incompleto.")
            return int.editReply({ content: lines.join("\n") })
        } catch (error) {
            console.warn(`Could not save income backup in ${int.guild.id}:`, error.message)
            return int.editReply({ content: `❌ No se pudieron guardar los datos: ${error.message}` })
        }
    }

    if (action === "cargar") {
        const doc = await client.db.fetch(int.guild.id, ["incomeBackup"]).exec().catch(() => null)
        const backup = doc?.incomeBackup
        const count = Object.keys(backup?.users || {}).length
        if (!count) return tools.warn("No hay datos guardados. Usa /income guardar primero.")

        const savedAt = Number(backup.savedAt) ? ` del <t:${Math.floor(Number(backup.savedAt) / 1000)}:f>` : ""
        return tools.createConfirmationButtons({
            message: {
                content: `♻️ ¿Restaurar **${tools.commafy(count)}** miembros desde el respaldo${savedAt}?\nSe pondrán sus monedas y sus roles de income guardados y se quitarán los roles del evento de economía.`,
                flags: MessageFlags.Ephemeral,
            },
            buttons: ["Restaurar", "Cancelar"],
            secs: 30,
            timeoutMessage: "Restauración cancelada.",
            onClick: async (confirmed, msg) => {
                if (!confirmed) return msg.edit({ content: "❌ Restauración cancelada.", components: [] }).catch(() => {})
                const progress = makeProgress(text => msg.edit({ content: text, components: [] }))
                try {
                    const result = await restoreBackup(client, int.guild, progress)
                    if (result.error) return progress(`❌ ${result.error}`, true)
                    const lines = [
                        "✅ **Datos restaurados.**",
                        `👥 Miembros procesados: **${tools.commafy(result.total)}**`,
                        `🪙 Monedas restauradas: **${tools.commafy(result.coinsOk)}** (${tools.commafy(result.coinsFail)} fallos)`,
                        `🎭 Roles de income actualizados: **${tools.commafy(result.rolesChanged)}** (${tools.commafy(result.rolesFail)} fallos)`,
                        `🧨 Roles de evento quitados: **${tools.commafy(result.eventChanged)}** (${tools.commafy(result.eventFail)} fallos)`,
                    ]
                    if (result.missing) lines.push(`🚪 Fuera del servidor: **${tools.commafy(result.missing)}**`)
                    if (!result.complete) lines.push("⚠️ No se pudieron leer todos los miembros; algunos roles de evento podrían no haberse quitado.")
                    return progress(lines.join("\n"), true)
                } catch (error) {
                    console.warn(`Could not restore income backup in ${int.guild.id}:`, error.message)
                    return progress(`❌ No se pudieron restaurar los datos: ${error.message}`, true)
                }
            },
        })
    }

    if (action === "reiniciar") {
        const amount = normalizeCoins(int.options.getInteger("cantidad") ?? DEFAULT_RESET_BALANCE)
        return tools.createConfirmationButtons({
            message: {
                content: `🧹 ¿Poner a **${tools.commafy(amount)}** las monedas de todos los usuarios de la API y quitar los roles de income a todo el mundo?`,
                flags: MessageFlags.Ephemeral,
            },
            buttons: ["Reiniciar", "Cancelar"],
            secs: 30,
            timeoutMessage: "Reinicio cancelado.",
            onClick: async (confirmed, msg) => {
                if (!confirmed) return msg.edit({ content: "❌ Reinicio cancelado.", components: [] }).catch(() => {})
                const progress = makeProgress(text => msg.edit({ content: text, components: [] }))
                try {
                    const result = await resetEveryone(int.guild, amount, progress)
                    const lines = [
                        "✅ **Reinicio completado.**",
                        `👥 Usuarios procesados: **${tools.commafy(result.total)}**`,
                        `🪙 Monedas puestas a ${tools.commafy(result.amount)}: **${tools.commafy(result.coinsOk)}** (${tools.commafy(result.coinsFail)} fallos)`,
                        `🎭 Roles de income quitados: **${tools.commafy(result.rolesChanged)}** (${tools.commafy(result.rolesFail)} fallos)`,
                    ]
                    if (result.missing) lines.push(`🚪 Fuera del servidor (solo monedas): **${tools.commafy(result.missing)}**`)
                    return progress(lines.join("\n"), true)
                } catch (error) {
                    console.warn(`Could not reset income in ${int.guild.id}:`, error.message)
                    return progress(`❌ No se pudo reiniciar: ${error.message}`, true)
                }
            },
        })
    }

    return tools.warn("Acción de income no válida.")
},
}
