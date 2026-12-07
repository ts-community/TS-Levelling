const { PermissionFlagsBits } = require("discord.js")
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
const MEMBER_FETCH_BATCH_SIZE = 1000
const MEMBER_FETCH_PAGE_DELAY_MS = 500
const MEMBER_FETCH_MAX_RETRIES = 2
const MEMBER_FETCH_RETRY_DELAY_MS = 500
const activeOperations = new Set()

// Protege las tres acciones, también cuando se ejecutan desde un botón.
async function withOperation(guildId, progress, operation) {
    if (activeOperations.has(guildId)) {
        return progress("❌ Ya hay una operación /income en curso. Espera a que termine.", true)
    }
    activeOperations.add(guildId)
    try {
        return await operation()
    } finally {
        activeOperations.delete(guildId)
    }
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

// Lee todos los miembros por REST paginado en vez de guild.members.fetch():
// ese último usa el gateway (RequestGuildMembers), que caduca a los 120 s y
// Discord limita con fuerza en servidores grandes, que es lo que hacía fallar
// /income. Aquí se pide de 1000 en 1000 y se reintenta cada página.
async function requireGuildMembers(guild) {
    const members = new Map()
    let after = "0"
    let attempt = 0
    while (true) {
        try {
            const batch = await guild.members.list({ limit: MEMBER_FETCH_BATCH_SIZE, after })
            batch.forEach((member, id) => members.set(id, member))
            if (batch.size < MEMBER_FETCH_BATCH_SIZE) return members
            const nextAfter = batch.lastKey()
            if (!nextAfter || nextAfter === after) throw new Error("La paginación de miembros no avanzó.")
            after = nextAfter
            attempt = 0
            await sleep(MEMBER_FETCH_PAGE_DELAY_MS)
        } catch (error) {
            attempt++
            if (attempt > MEMBER_FETCH_MAX_RETRIES) {
                console.warn(`Could not list guild members in ${guild.id}:`, error.message)
                throw new Error("No se pudieron leer todos los miembros. Operación cancelada sin modificar saldos, roles ni respaldo; vuelve a intentarlo.")
            }
            await sleep(MEMBER_FETCH_RETRY_DELAY_MS * attempt)
        }
    }
}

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

function normalizeCoins(value) {
    return Math.min(MAX_BALANCE, Math.max(0, Math.round(Number(value) || 0)))
}

// Guarda en DB el saldo actual (total de Boat) y los roles de income de
// cada miembro. No escribe en la API: solo lee el leaderboard.
async function saveBackup(client, guild, userId, progress, expectedSavedAt) {
    const doc = await client.db.fetch(guild.id, ["incomeBackup"]).exec()
    const current = doc?.incomeBackup
    if (current?.savedAt !== expectedSavedAt) {
        throw new Error("El respaldo ha cambiado. Ejecuta /income guardar de nuevo y confirma la copia actual.")
    }
    await progress("💾 Leyendo los saldos de UnbelievaBoat...", true)
    const boatUsers = await Drops.fetchBoatLeaderboardAll(guild.id)
    const balances = new Map()
    for (const user of boatUsers) {
        const id = String(user?.user_id || "")
        if (!id) continue
        balances.set(id, normalizeCoins(user?.total ?? Drops.boatBalanceTotal(user)))
    }

    await progress(`💾 Leyendo miembros... (${balances.size} cuentas en la API)`, true)
    const members = await requireGuildMembers(guild)

    const users = {}
    // Reiniciar afecta a todas las cuentas de Boat, incluidas las ausentes.
    // Conservarlas permite restaurar su saldo aunque no estén en Discord.
    for (const [id, coins] of balances) {
        users[id] = { coins, roles: [] }
    }
    let withRoles = 0
    for (const member of members.values()) {
        if (member.user?.bot) continue
        const roles = incomeRolesOf(member)
        const hasBalance = balances.has(member.id)
        if (!hasBalance && !roles.length) continue
        users[member.id] = { coins: balances.get(member.id) ?? 0, roles }
        if (roles.length) withRoles++
    }

    const backup = { savedAt: Math.max(Date.now(), Number(expectedSavedAt || 0) + 1), savedBy: String(userId), users }
    await client.db.update(guild.id, { $set: { incomeBackup: backup } }).exec()

    return { saved: Object.keys(users).length, withRoles, apiUsers: balances.size }
}

// Restaura los saldos y roles guardados. Los roles de income se dejan
// exactamente como en el respaldo (quita los que sobren y añade los que
// falten); el resto de roles del miembro no se toca. Además quita los roles
// del evento de economía a todo el mundo.
async function restoreBackup(client, guild, progress, expectedSavedAt) {
    const doc = await client.db.fetch(guild.id, ["incomeBackup"]).exec()
    if (doc?.incomeBackup?.savedAt !== expectedSavedAt) {
        throw new Error("El respaldo ha cambiado. Ejecuta /income cargar de nuevo para confirmar la copia actual.")
    }
    const entries = Object.entries(doc?.incomeBackup?.users || {})
    if (!entries.length) return { error: "No hay datos guardados. Usa /income guardar primero." }

    const members = await requireGuildMembers(guild)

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

        const member = members.get(userId)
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

    return { total: entries.length, coinsOk, coinsFail, rolesChanged, rolesFail, missing, eventChanged, eventFail }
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

    const members = await requireGuildMembers(guild)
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

        const member = members.get(userId)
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
        await int.deferReply()
        let doc
        try {
            doc = await client.db.fetch(int.guild.id, ["incomeBackup"]).exec()
        } catch (error) {
            return int.editReply({ content: `❌ No se pudo comprobar el respaldo existente: ${error.message}` })
        }
        const existing = doc?.incomeBackup
        const expectedSavedAt = existing?.savedAt
        const execute = async progress => withOperation(int.guild.id, progress, async () => {
            try {
                const result = await saveBackup(client, int.guild, int.user.id, progress, expectedSavedAt)
                const lines = [
                    "✅ **Datos guardados.**",
                    `👥 Cuentas guardadas (incluye ausentes): **${tools.commafy(result.saved)}**`,
                    `🎭 Con roles de income: **${tools.commafy(result.withRoles)}**`,
                    `🪙 Cuentas leídas de la API: **${tools.commafy(result.apiUsers)}**`,
                ]
                return progress(lines.join("\n"), true)
            } catch (error) {
                console.warn(`Could not save income backup in ${int.guild.id}:`, error.message)
                return progress(`❌ No se pudieron guardar los datos: ${error.message}`, true)
            }
        })
        if (Object.keys(existing?.users || {}).length || existing?.savedAt) {
            // Tools permite reutilizar la confirmación después de deferReply.
            return tools.createConfirmationButtons({
                message: { content: "⚠️ Ya existe un respaldo de income. Sobrescribirlo elimina la copia anterior. No lo hagas durante el evento si necesitas restaurar la economía previa. ¿Sobrescribir?" },
                buttons: ["Sobrescribir", "Cancelar"],
                secs: 30,
                timeoutMessage: "Guardado cancelado; se conserva el respaldo anterior.",
                onClick: async (confirmed, msg) => {
                    if (!confirmed) return msg.edit({ content: "❌ Guardado cancelado; se conserva el respaldo anterior.", components: [] })
                    return execute(makeProgress(text => msg.edit({ content: text, components: [] })))
                },
            })
        }
        return execute(makeProgress(text => int.editReply({ content: text })))
    }

    if (action === "cargar") {
        let doc
        try {
            doc = await client.db.fetch(int.guild.id, ["incomeBackup"]).exec()
        } catch (error) {
            return tools.warn(`No se pudo leer el respaldo: ${error.message}`)
        }
        const backup = doc?.incomeBackup
        const expectedSavedAt = backup?.savedAt
        const count = Object.keys(backup?.users || {}).length
        if (!count) return tools.warn("No hay datos guardados. Usa /income guardar primero.")

        const savedAt = Number(backup.savedAt) ? ` del <t:${Math.floor(Number(backup.savedAt) / 1000)}:f>` : ""
        return tools.createConfirmationButtons({
            message: {
                content: `♻️ ¿Restaurar **${tools.commafy(count)}** miembros desde el respaldo${savedAt}?\nSe pondrán sus monedas y sus roles de income guardados y se quitarán los roles del evento de economía.`,
            },
            buttons: ["Restaurar", "Cancelar"],
            secs: 30,
            timeoutMessage: "Restauración cancelada.",
            onClick: async (confirmed, msg) => {
                if (!confirmed) return msg.edit({ content: "❌ Restauración cancelada.", components: [] }).catch(() => {})
                const progress = makeProgress(text => msg.edit({ content: text, components: [] }))
                return withOperation(int.guild.id, progress, async () => {
                    try {
                        const result = await restoreBackup(client, int.guild, progress, expectedSavedAt)
                        if (result.error) return progress(`❌ ${result.error}`, true)
                        const lines = [
                            "✅ **Datos restaurados.**",
                            `👥 Miembros procesados: **${tools.commafy(result.total)}**`,
                            `🪙 Monedas restauradas: **${tools.commafy(result.coinsOk)}** (${tools.commafy(result.coinsFail)} fallos)`,
                            `🎭 Roles de income actualizados: **${tools.commafy(result.rolesChanged)}** (${tools.commafy(result.rolesFail)} fallos)`,
                            `🧨 Roles de evento quitados: **${tools.commafy(result.eventChanged)}** (${tools.commafy(result.eventFail)} fallos)`,
                        ]
                        if (result.missing) lines.push(`🚪 Fuera del servidor: **${tools.commafy(result.missing)}**`)
                        return progress(lines.join("\n"), true)
                    } catch (error) {
                        console.warn(`Could not restore income backup in ${int.guild.id}:`, error.message)
                        return progress(`❌ No se pudieron restaurar los datos: ${error.message}`, true)
                    }
                })
            },
        })
    }

    if (action === "reiniciar") {
        const amount = normalizeCoins(int.options.getInteger("cantidad") ?? DEFAULT_RESET_BALANCE)
        return tools.createConfirmationButtons({
            message: {
                content: `🧹 ¿Poner a **${tools.commafy(amount)}** las monedas de todos los usuarios de la API y quitar los roles de income a todo el mundo?`,
            },
            buttons: ["Reiniciar", "Cancelar"],
            secs: 30,
            timeoutMessage: "Reinicio cancelado.",
            onClick: async (confirmed, msg) => {
                if (!confirmed) return msg.edit({ content: "❌ Reinicio cancelado.", components: [] }).catch(() => {})
                const progress = makeProgress(text => msg.edit({ content: text, components: [] }))
                return withOperation(int.guild.id, progress, async () => {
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
                })
            },
        })
    }

    return tools.warn("Acción de income no válida.")
},
}
