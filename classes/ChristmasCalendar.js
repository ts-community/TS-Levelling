const Missions = require('./ChristmasMissions')
const Drops = require('./Drops')
const { siteURL, eventRoleIds } = require('../config.json')
const guild = Drops.MAIN_GUILD_ID
const calendarKey = 'navidad2026'
const base = new URL('/navidad', siteURL).href
const end = Date.parse('2027-01-06T23:59:00+01:00')
const dayMs = 86400000
// Both December and January are in CET in Madrid.
const amounts = [75000, 20000, 5000, 10000, 5000, 5000, 5000, 10000, 15000, 5000, 10000, 5000, 10000, 20000]
const [king, ambassador, guardian, master, elf, badge] = eventRoleIds
const openingRoles = [[elf, [king, ambassador, guardian, master, elf]], [badge, [badge]]]
const fmt = n => Number(n).toLocaleString('es-ES', { useGrouping: true })

function settings(env = process.env) {
    const hour = env.TS_NAVIDAD_HORA || '18:00'
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(hour) || hour >= '23:59') throw Error('Hora de Navidad no válida')
    const start = Date.parse('2026-12-24T' + hour + ':00+01:00')
    const days = amounts.map((coins, i) => ({
        id: i + 1, coins, mission: Missions.missions[i], open: start + i * dayMs, close: Math.min(start + (i + 1) * dayMs, end),
        date: i < 8 ? (24 + i) + ' dic' : (i - 7) + ' ene',
    }))
    const code = (env.TS_NAVIDAD_DROP || '').trim().toUpperCase()
    if (code && !/^[A-Z0-9]{6,12}$/.test(code)) throw Error('Código de Navidad no válido')
    return {
        days, hour, code,
        enabled: env.TS_NAVIDAD_2026 === '1',
        notify: env.TS_NAVIDAD_AVISOS === '1',
        channel: env.TS_NAVIDAD_CANAL || '1585375388778102904',
    }
}
const current = (cfg, now) => cfg.days.find(d => d.open <= now && now < d.close)
const servers = client => client.db.model.collection
const ledger = client => client.db.model.db.collection('christmas_2026')

// Resolve the real store items by role, never by display name. Refuse an
// unexpected price, side effect or exclusion instead of changing the economy.
function validItem(item, role, exclusions) {
    if (!item || item.is_inventory !== false || +item.price !== 10000 || Drops.boatItemDropError(item)) return false
    const buying = x => (Number(x.trigger_flags ?? 1) & 1) !== 0
    const actions = (item.actions || []).filter(buying).filter(a => +a.type !== 1)
    const rules = (item.requirements || []).filter(buying)
    return actions.length === 1 && +actions[0].type === 2 && actions[0].ids?.length === 1
        && String(actions[0].ids[0]) === role && rules.length === 1 && +rules[0].type === 1
        && +rules[0].match_type === 3 && rules[0].ids?.length === exclusions.length
        && exclusions.every(id => rules[0].ids.includes(id))
}

async function openingCode(client, cfg) {
    const path = 'dropOperations.' + calendarKey
    const doc = await servers(client).findOne({ _id: guild }, { projection: { [path]: 1 } })
    const code = doc?.dropOperations?.[calendarKey]
    if (code && cfg.code && code !== cfg.code) throw Error('El calendario ya tiene otro drop asignado')
    return code || cfg.code
}

async function openingDrop(client, cfg) {
    const code = await openingCode(client, cfg)
    if (!code) return null
    const doc = await servers(client).findOne({ _id: guild }, { projection: { ['drops.' + code]: 1 } })
    return doc?.drops?.[code] && { code, drop: doc.drops[code] }
}

function checkPack(drop) {
    const p = drop?.prizes
    if (drop?.kind !== 'bundle' || drop.maxClaims !== 30 || p?.coins !== amounts[0] || p.xp || p.roles?.length
        || p.items?.length !== 2 || p.items.some(it => it.qty !== 1) || drop.allow?.length) {
        throw Error('Comprueba el pack de Navidad y su cupo')
    }
}

async function openingItems() {
    const store = await Drops.fetchBoatStore(guild)
    return openingRoles.map(([role, excluded], index) => {
        const matches = store.filter(it => validItem(it, role, excluded))
        if (matches.length !== 1) throw Error('Revisa en la tienda el rol ' + role)
        const it = matches[0]
        return { id: it.id, name: it.name, emoji: it.emoji || (index ? '❄️' : '🧝'), qty: 1, price: 10000, delivery: 'actions' }
    })
}

// Use the normal /drops ledger for the first day, including claims via its link.
async function ensureOpening(client, cfg, now = Date.now()) {
    if (!cfg.enabled || current(cfg, now)?.id !== 1) return
    const code = await openingCode(client, cfg)
    if (code) {
        const linked = await openingDrop(client, cfg)
        checkPack(linked?.drop)
        if (!(linked.drop.expiresAt >= cfg.days[0].close)) throw Error('La duración del drop no cubre el día de apertura')
        const items = await Promise.all(linked.drop.prizes.items.map(it => Drops.getBoatStoreItem(guild, it.id)))
        if (!openingRoles.every(args => items.some(it => validItem(it, ...args)))) throw Error('Revisa los objetos del pack')
        linked.items = items
        if (cfg.code) {
            await servers(client).updateOne({ _id: guild, ['dropOperations.' + calendarKey]: { $exists: false } },
                { $set: { ['dropOperations.' + calendarKey]: code } })
        }
        if (!linked.drop.christmas2026) {
            await servers(client).updateOne({ _id: guild, ['drops.' + code]: { $exists: true } },
                { $set: { ['drops.' + code + '.christmas2026']: true } })
        }
        return linked
    }
    const items = await openingItems()
    // The bot grants only these two whitelisted store roles. Using its own
    // identity keeps the usual creator/bot permission checks in place.
    const result = await Drops.createDrop(client, guild, {
        name: 'Drop de Navidad', createdBy: client.user.id, maxClaims: 30,
        requestKey: calendarKey, kind: 'bundle', prizes: { coins: amounts[0], items },
        durationMin: 1440, now: cfg.days[0].open,
    })
    if (!result.ok) throw Error('No se pudo crear el drop inicial')
    if (!await openingCode(client, cfg)) throw Error('Falta el código del drop inicial')
    return ensureOpening(client, cfg, now)
}

function initialReceipt(drop, user) {
    if (!user || !drop?.claims?.includes(user)) return null
    const receipts = drop.claimReceipts?.[user] || []
    const coins = receipts.reduce((sum, r) => sum + (r.kind === 'coins' ? Number(r.coins) : 0), drop.prizes.coins)
    const roles = receipts.filter(r => r.kind === 'actions' && r.details?.some(x => x.startsWith('Rol recibido:'))).map(r => r.name)
    return { coins, roles }
}

async function state(client, cfg, user, now = Date.now()) {
    const [opening, records] = await Promise.all([
        openingDrop(client, cfg),
        user ? ledger(client).find({ _id: { $in: cfg.days.flatMap(d => [Missions.key(d, user), d.id + ':' + user]) } }).toArray() : [],
    ])
    const drop = opening?.drop
    const days = cfg.days.map(day => {
        const first = day.id === 1
        const record = records.find(r => r.day === day.id)
        const receipt = first ? initialReceipt(drop, user) : record?.status === 'paid' ? { coins: record.coins } : null
        const left = first ? (drop ? Drops.claimsLeft(drop) : 30) : undefined
        const progress = records.find(r => r._id === Missions.key(day, user))?.ids?.length || 0
        let status = 'available'
        if (receipt) status = 'claimed'
        else if (record?.status === 'pending') status = 'pending'
        else if (day.open > now) status = 'locked'
        else if (day.close <= now || (first && drop && drop.expiresAt <= now)) status = 'expired'
        else if (left === 0) status = 'soldout'
        return { ...day, status, receipt, left, progress }
    })
    return { days, now, enabled: cfg.enabled, signedIn: !!user, hour: cfg.hour }
}

async function member(client, user) {
    const results = await client.shard.broadcastEval(async (c, data) => {
        const server = c.guilds.cache.get(data.guild)
        if (!server) return null
        try {
            const m = await server.members.fetch({ user: data.user, force: true })
            return !m.user.bot
        } catch (e) {
            if (e.code === 10007) return false
            throw e
        }
    }, { context: { guild, user } })
    if (!results.some(v => v !== null)) throw Error('Servidor no disponible')
    return results.includes(true)
}

async function claim(client, cfg, dayId, user, deps = {}) {
    const clock = deps.now || Date.now
    const day = current(cfg, clock())
    if (!cfg.enabled || !day || day.id !== dayId) return 'closed'
    if (!/^\d{17,20}$/.test(user) || !await (deps.member || member)(client, user)) return 'member'
    if (!Drops.boatEnabled() && !deps.pay) return 'offline'
    const progress = await ledger(client).findOne({ _id: Missions.key(day, user) })
    if (!(progress?.ids?.length >= day.mission.goal)) return 'mission'
    if (dayId === 1) {
        const linked = await ensureOpening(client, cfg, clock())
        if (!linked) return 'closed'
        const { code, drop } = linked
        checkPack(drop)
        if (drop.claims.includes(user)) return 'already'
        if (Drops.claimsLeft(drop) === 0) return 'soldout'
        const items = linked.items
        if (current(cfg, clock())?.id !== dayId) return 'closed'
        const reservations = ledger(client)
        const key = '1:' + user
        try {
            await reservations.insertOne({ _id: key, day: 1, user, status: 'pending', at: new Date(clock()) })
        } catch (e) {
            if (e.code !== 11000) throw e
            return 'pending'
        }
        const result = await Drops.claimDrop(client, guild, code, user, clock(), {
            christmas2026: { open: day.open, close: day.close, prizes: drop.prizes },
            getStoreItem: async (g, id) => items[drop.prizes.items.findIndex(it => it.id === id)],
        })
        // Native drop receipts are authoritative. Keep the reservation if a transfer is uncertain.
        if (result.reason === 'api-error') return 'pending'
        await reservations.deleteOne({ _id: key })
        return result.ok ? 'paid' : result.reason
    }
    if (current(cfg, clock())?.id !== dayId) return 'closed'
    const collection = ledger(client)
    const key = dayId + ':' + user
    // A unique insert is the payment reservation, even across restarts.
    try {
        await collection.insertOne({ _id: key, day: dayId, user, coins: day.coins, status: 'pending', at: new Date(clock()) })
    } catch (e) {
        if (e.code !== 11000) throw e
        return (await collection.findOne({ _id: key }))?.status === 'paid' ? 'already' : 'pending'
    }
    try {
        await (deps.pay || Drops.addBoatCoins)(guild, user, day.coins, 'Navidad 2026 · ' + key)
        await collection.updateOne({ _id: key }, { $set: { status: 'paid' } })
        return 'paid'
    } catch (error) {
        // Never repeat an external credit when the response could have been lost.
        if (/^boat-(400|401|403|404|429|disabled)$/.test(error.message)) {
            await collection.deleteOne({ _id: key, status: 'pending' })
            return 'offline'
        }
        console.error('[navidad] Revisar ingreso', key, error.message)
        return 'pending'
    }
}

module.exports = { settings, current, claim, state, ensureOpening, openingItems, validItem, ledger, guild, base, fmt }
