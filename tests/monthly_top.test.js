const test = require("node:test")
const assert = require("node:assert/strict")
const { MessageFlags, ComponentType } = require("discord.js")
const MonthlyTop = require("../classes/MonthlyTop.js")

const emojis = { xp: "<:XP:1>", messages: "<:messages:2>" }

function makeUser(id, level = 10, xp = 1000, messages = 10) {
    return { id, level, xp, messages }
}

const snapshot = {
    period: "2026-11",
    members: [
        makeUser("m1", 10, 1000, 10),
        makeUser("m2", 9, 900, 9),
        makeUser("m3", 8, 800, 8),
        makeUser("m4", 7, 700, 7),
        makeUser("m5", 6, 600, 6),
    ],
    staff: [
        makeUser("s1", 20, 2000, 20),
        makeUser("s2", 19, 1900, 19),
        makeUser("s3", 18, 1800, 18),
        makeUser("s4", 17, 1700, 17),
        makeUser("s5", 16, 1600, 16),
    ],
    totals: { members: 5, staff: 5 },
}

test("el top público muestra primero miembros y luego staff", () => {
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis)
    assert.match(text, /<:TS:1573805431212740629> MIEMBROS Y STAFF DEL MES - NOVIEMBRE DE 2026/)
    assert.ok(text.indexOf("## 🏆 Miembros del Mes") < text.indexOf("## 🛡️ Staff del Mes"))
})

test("el top 3 lleva emoji delante, XP, mensajes y su rol", () => {
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis)
    assert.match(text, /🥇 \*\*#1 - Nivel 10 - <@m1>\*\*\n> <:messages:2> \*\*10 mensajes\*\* - <:XP:1> \*\*1\.000 XP\*\*\n-# <:moneda:1578139310752923778> \*\*100\.000 monedas\*\* \+ <@&1566503932937638069>/)
    assert.match(text, /🥉 \*\*#3 - Nivel 8 - <@m3>\*\*\n> <:messages:2> \*\*8 mensajes\*\* - <:XP:1> \*\*800 XP\*\*\n-# <:moneda:1578139310752923778> \*\*50\.000 monedas\*\* \+ <@&1566503994006700062>/)
})

test("el top 4 y 5 muestra nivel, estadisticas y monedas sin rol", () => {
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis)
    assert.match(text, /🎖️ \*\*#4 - Nivel 7 - <@m4>\*\*\n> <:messages:2> \*\*7 mensajes\*\* - <:XP:1> \*\*700 XP\*\*\n-# <:moneda:1578139310752923778> \*\*30\.000 monedas\*\*/)
    assert.match(text, /🎖️ \*\*#5 - Nivel 6 - <@m5>\*\*\n> <:messages:2> \*\*6 mensajes\*\* - <:XP:1> \*\*600 XP\*\*\n-# <:moneda:1578139310752923778> \*\*20\.000 monedas\*\*/)
    assert.doesNotMatch(text, /#4[^\n]*<@&156650/)
})

test("el top público usa el contenedor dorado y separa los puestos", () => {
    const container = MonthlyTop.buildTopContainer("2026-11", snapshot, emojis).toJSON()
    const firstMember = container.components.findIndex(component =>
        component.type === 10 && component.content.startsWith("🥇 **#1"))
    assert.equal(container.accent_color, 0xe5ad73)
    assert.ok(firstMember > 0)
    assert.equal(container.components[firstMember + 1].type, 14)
    assert.ok(container.components.some(component =>
        component.type === 10 && component.content.includes("## 🛡️ Staff del Mes")))
})

test("las recompensas de miembros se ven en el cierre y el staff no cobra", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot)
    for (const reward of rewards.members) reward.delivered = true
    assert.deepEqual(MonthlyTop.REWARD_COINS, [100000, 75000, 50000, 30000, 20000])
    assert.deepEqual(rewards.members.map(reward => reward.coins), [100000, 75000, 50000, 30000, 20000])
    assert.equal(rewards.staff.length, 0)

    const publicText = MonthlyTop.buildTopText("2026-11", snapshot, emojis, { rewards })
    assert.match(publicText, /-# <:moneda:1578139310752923778> \*\*100\.000 monedas\*\* \+ <@&1566503932937638069>/)
    assert.match(publicText, /-# <:moneda:1578139310752923778> \*\*50\.000 monedas\*\* \+ <@&1566503994006700062>/)
    assert.match(publicText, /-# <:moneda:1578139310752923778> \*\*20\.000 monedas\*\*/)

    const adminText = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis, { rewards })
    assert.match(adminText, /-# <:moneda:1578139310752923778> \*\*100\.000 monedas\*\* \+ <@&1566503932937638069>/)
    assert.doesNotMatch(adminText, /🥇 <@s1> \*\*\+100\.000 monedas\*\*/)
    assert.doesNotMatch(adminText, /ENLACES DE DROPS|Reclamar recompensa/)
})

test("el mensaje muestra la recompensa prevista aunque aún no se haya entregado", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot)
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis, { rewards })
    assert.match(text, /-# <:moneda:1578139310752923778> \*\*100\.000 monedas\*\* \+ <@&1566503932937638069>/)
    assert.match(text, /-# <:moneda:1578139310752923778> \*\*20\.000 monedas\*\*/)
})

test("la vista conserva premios entregados y actualiza importes pendientes", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot, {
        members: [
            { position: 1, userId: "m1", coins: 123, delivered: true },
            { position: 2, userId: "m2", coins: 456, delivered: false },
        ],
    })
    assert.equal(rewards.members[0].coins, 123)
    assert.equal(rewards.members[0].delivered, true)
    assert.equal(rewards.members[1].coins, 75000)
    assert.equal(rewards.members[1].delivered, false)
})

test("el envío mensual normal publica top y anuncio con los valores por defecto", async () => {
    const sent = []
    const client = {
        channels: {
            fetch: async id => ({
                id,
                guild: { id: MonthlyTop.MAIN_GUILD_ID },
                isTextBased: () => true,
                send: async payload => { sent.push({ id, payload }) },
            }),
        },
    }
    const guild = {
        id: MonthlyTop.MAIN_GUILD_ID,
        emojis: { cache: { find: () => null } },
    }

    const result = await MonthlyTop.sendMonthlyTop(client, guild, snapshot, snapshot.period)
    assert.deepEqual(result, { public: true, admin: true })
    assert.equal(sent.length, 2)

    const publicText = JSON.stringify(sent.find(item => item.id === MonthlyTop.CHANNELS.public).payload.components)
    const announcement = sent.find(item => item.id === MonthlyTop.CHANNELS.admin).payload.content
    for (const amount of ["100.000", "75.000", "50.000", "30.000", "20.000"]) {
        assert.ok(publicText.includes(`${amount} monedas`))
        assert.ok(announcement.includes(`${amount} monedas`))
    }
    assert.ok(publicText.includes("Queremos agradecerle especialmente"))
    assert.ok(announcement.includes("Queremos agradecerle especialmente"))
    assert.ok(announcement.includes("Disculpad los tres días de retraso"))
    assert.ok(!publicText.includes("Disculpad los tres días de retraso"))
})

test("entrega las monedas directamente a los ganadores", async () => {
    const Drops = require("../classes/Drops.js")
    const original = { boatEnabled: Drops.boatEnabled, addBoatCoins: Drops.addBoatCoins }
    const calls = []
    const updates = []

    Drops.boatEnabled = () => true
    Drops.addBoatCoins = async (guildId, userId, amount, reason) => {
        calls.push({ guildId, userId, amount, reason })
    }

    const guild = {
        id: "g1",
        members: { fetch: async id => ({ id: String(id), user: { bot: false } }) },
    }
    const client = { db: { update: (id, data) => ({ exec: async () => { updates.push(data) } }) } }

    try {
        const summary = await MonthlyTop.giveMonthlyCoins(client, guild, snapshot, "2026-11")
        assert.equal(summary.given, 5)
        assert.equal(summary.failed, 0)
        assert.equal(calls.length, 5)
        assert.deepEqual(calls[0], {
            guildId: "g1",
            userId: "m1",
            amount: 100000,
            reason: "Top Noviembre de 2026 - Miembro #1",
        })
        assert.deepEqual(calls.map(call => call.amount), [100000, 75000, 50000, 30000, 20000])
        assert.equal(summary.rewards.members[0].delivered, true)
        assert.equal(summary.rewards.staff.length, 0)
        assert.equal(updates.at(-1).$set["info.monthlyTop.rewards"].members[4].delivered, true)
    } finally {
        Drops.boatEnabled = original.boatEnabled
        Drops.addBoatCoins = original.addBoatCoins
    }
})

test("no vuelve a entregar monedas ya entregadas", async () => {
    const Drops = require("../classes/Drops.js")
    const original = { boatEnabled: Drops.boatEnabled, addBoatCoins: Drops.addBoatCoins }
    const calls = []

    Drops.boatEnabled = () => true
    Drops.addBoatCoins = async () => { calls.push(true) }

    const rewardsFor = entries => entries.slice(0, MonthlyTop.REWARD_COINS.length).map((user, index) => ({
        position: index + 1,
        userId: user.id,
        coins: MonthlyTop.REWARD_COINS[index],
        delivered: true,
    }))
    const existing = {
        members: rewardsFor(snapshot.members),
    }
    const guild = { id: "g1", members: { fetch: async () => null } }
    const client = { db: { update: () => ({ exec: async () => {} }) } }

    try {
        const summary = await MonthlyTop.giveMonthlyCoins(client, guild, snapshot, "2026-11", existing)
        assert.equal(summary.given, 0)
        assert.equal(summary.skipped, 5)
        assert.equal(calls.length, 0)
        assert.equal(summary.rewards.members[0].delivered, true)
    } finally {
        Drops.boatEnabled = original.boatEnabled
        Drops.addBoatCoins = original.addBoatCoins
    }
})

test("sin economía las monedas quedan pendientes", async () => {
    const Drops = require("../classes/Drops.js")
    const original = { boatEnabled: Drops.boatEnabled, addBoatCoins: Drops.addBoatCoins }
    const calls = []

    Drops.boatEnabled = () => false
    Drops.addBoatCoins = async () => { calls.push(true) }

    try {
        const summary = await MonthlyTop.giveMonthlyCoins(
            { db: { update: () => ({ exec: async () => {} }) } },
            { id: "g1" },
            snapshot,
            "2026-11",
        )
        assert.equal(summary.error, "la economía no está conectada")
        assert.equal(summary.given, 0)
        assert.equal(summary.rewards.members[0].delivered, false)
        assert.equal(calls.length, 0)
    } finally {
        Drops.boatEnabled = original.boatEnabled
        Drops.addBoatCoins = original.addBoatCoins
    }
})

test("la plantilla usa el título, introducción y textos por defecto del anuncio", () => {
    const text = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis)
    assert.match(text, /^# <:TS:1573805431212740629> MIEMBROS Y STAFF DEL MES - NOVIEMBRE DE 2026/)
    assert.match(text, /Continuamos con esta dinámica en \*\*TS Community Brawl\*\*/)
    assert.match(text, /## 🏆 `MIEMBROS DEL MES`/)
    assert.match(text, /## 🛡️ `STAFF DEL MES`/)
    assert.match(text, /> <:messages:2> \*\*10 mensajes\*\* - <:XP:1> \*\*1\.000 XP\*\*/)
    assert.match(text, /Queremos agradecerle especialmente su labor instruyendo al Staff/)
    assert.match(text, /Disculpad los tres días de retraso/)
    assert.match(text, /\*\*Evento Navideño de Economía\*\*/)
    assert.ok(text.endsWith("@everyone"))
})

test("el agradecimiento al Staff y la nota del anuncio se pueden personalizar", () => {
    const staffAppreciation = "Gracias por liderar al equipo."
    const announcementNote = "La próxima actividad empieza pronto."
    const publicText = MonthlyTop.buildTopText("2026-11", snapshot, emojis, { staffAppreciation })
    const announcementText = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis, {
        staffAppreciation,
        announcementNote,
    })
    assert.match(publicText, /Gracias por liderar al equipo\./)
    assert.doesNotMatch(publicText, /Disculpad los tres días de retraso/)
    assert.match(announcementText, /Gracias por liderar al equipo\./)
    assert.match(announcementText, /La próxima actividad empieza pronto\./)
    assert.doesNotMatch(announcementText, /Queremos agradecerle especialmente|Disculpad los tres días de retraso/)
})

test("los roles se asignan a los 3 miembros y al único staff del mes", () => {
    const assignments = MonthlyTop.buildRoleAssignments(snapshot)
    assert.deepEqual(assignments, [
        { kind: "members", position: 1, roleId: "1566503932937638069", userId: "m1" },
        { kind: "members", position: 2, roleId: "1566503977728737342", userId: "m2" },
        { kind: "members", position: 3, roleId: "1566503994006700062", userId: "m3" },
        { kind: "staff", position: 1, roleId: "1566503572726882476", userId: "s1" },
    ])
})

test("una categoría vacía se marca como sin actividad", () => {
    const text = MonthlyTop.buildTopText("2026-11", { members: [], staff: snapshot.staff }, emojis)
    assert.match(text, /## 🏆 Miembros del Mes\n-# Sin actividad registrada/)
})

function makeStaffMember(id, displayName, roleIds = [MonthlyTop.STAFF_ROLE_IDS[0]]) {
    return {
        id,
        displayName,
        joinedTimestamp: Number(id.replace(/\D/g, "")) || 0,
        user: { bot: false, username: displayName },
        roles: { cache: { some: predicate => roleIds.some(roleId => predicate({ id: roleId })) } },
    }
}

test("los siete roles cuentan como Staff pero Fundador, Co-Fundador y Pruebas no son candidatos", () => {
    const roleIds = [
        "1106553480803516437", "1107345436492185753", "1106553536839422022",
        "1202685031219200040", "1107329826982989906", "1577092700136808468",
        "1107331844866846770",
    ]
    assert.deepEqual(MonthlyTop.STAFF_ROLE_IDS, roleIds)
    assert.deepEqual(MonthlyTop.STAFF_CANDIDATE_ROLE_IDS, roleIds.slice(2, 6))
    const period = "2026-11"
    const members = new Map()
    const users = {}
    for (const [index, roleId] of roleIds.entries()) {
        const id = `staff${index}`
        members.set(id, makeStaffMember(id, id, [roleId]))
        users[id] = { monthlyPeriod: period, monthlyXP: 10000 + index, monthlyMessages: 50, xp: 20000 }
    }
    for (let index = 0; index < 6; index++) {
        const id = `member${index}`
        members.set(id, makeStaffMember(id, id, []))
        users[id] = { monthlyPeriod: period, monthlyXP: 1000 - index, monthlyMessages: 10, xp: 2000 }
    }
    const server = { users, settings: {} }
    const result = MonthlyTop.buildMonthlySnapshot(server, members, period, () => 10)
    assert.deepEqual(result.members.map(user => user.id), Array.from({ length: 6 }, (_, index) => `member${index}`))
    assert.equal(result.staff.length, 7)
    assert.deepEqual(result.totals, { staff: 7, members: 6 })
    assert.deepEqual(
        MonthlyTop.buildStaffCandidates(server, members, period).map(user => user.id),
        ["staff5", "staff4", "staff3", "staff2"],
    )
    assert.deepEqual(result.members[0], { id: "member0", level: 10, xp: 1000, messages: 10 })
})

test("el cierre mensual excluye desconocidos, bots y periodos viejos y desempata por mensajes", () => {
    const period = "2026-11"
    const data = (monthlyXP, monthlyMessages, monthlyPeriod = period) => ({ monthlyXP, monthlyMessages, monthlyPeriod, xp: 10000 })
    const bot = makeStaffMember("bot", "Bot", [])
    bot.user.bot = true
    const members = new Map([
        ["bot", bot],
        ["old", makeStaffMember("old", "Antiguo", [])],
        ["untagged", makeStaffMember("untagged", "Sin periodo", [])],
        ["a", makeStaffMember("a", "A", [])],
        ["b", makeStaffMember("b", "B", [])],
    ])
    const result = MonthlyTop.buildMonthlySnapshot({ users: {
        absent: data(99999, 99), bot: data(99999, 99),
        old: data(99999, 99, "2026-10"), untagged: { monthlyXP: 99999 },
        a: data(100, 1), b: data(100, 2),
    } }, members, period, () => 5)
    assert.deepEqual(result.members.map(user => user.id), ["b", "a"])
    assert.deepEqual(result.totals, { staff: 0, members: 2 })
})

test("la votación solo nomina staff y ordena por actividad del mes", () => {
    const members = new Map([
        ["s1", makeStaffMember("s1", "Staff Uno", [MonthlyTop.STAFF_CANDIDATE_ROLE_IDS[0]])],
        ["s2", makeStaffMember("s2", "Staff Dos", [MonthlyTop.STAFF_CANDIDATE_ROLE_IDS[0]])],
        ["m1", makeStaffMember("m1", "Miembro", [])],
    ])
    const server = {
        users: {
            s1: { monthlyPeriod: "2026-11", monthlyXP: 10, monthlyMessages: 3, xp: 100 },
            s2: { monthlyPeriod: "2026-11", monthlyXP: 20, monthlyMessages: 1, xp: 200 },
            m1: { monthlyPeriod: "2026-11", monthlyXP: 999, monthlyMessages: 99, xp: 999 },
        },
    }

    const candidates = MonthlyTop.buildStaffCandidates(server, members, "2026-11")
    assert.deepEqual(candidates.map(candidate => candidate.id), ["s2", "s1"])
    assert.equal(candidates[0].monthlyXP, 20)
})

test("el anuncio de apertura incluye el plazo y el enlace a la web", () => {
    const payload = MonthlyTop.buildStaffVoteMessage("2026-11", new Date("2026-11-30T22:59:00Z"))
    const [mention, card] = payload.components.map(component => component.toJSON())
    assert.equal(payload.flags, MessageFlags.IsComponentsV2)
    assert.equal(payload.content, undefined)
    assert.equal(payload.embeds, undefined)
    assert.equal(mention.content, "@everyone")
    assert.equal(card.type, ComponentType.Container)
    assert.match(card.components[0].content, /Staff del Mes - Noviembre de 2026/)
    assert.match(card.components[2].content, /cambiar vuestro voto/)
    assert.match(card.components[4].content, /30 de noviembre a las 23:59/)
    const button = card.components.at(-1).components[0]
    assert.equal(button.label, "Votar en la web")
    assert.equal(button.url, "https://panel.tscommunity.es/votacion")
    assert.equal(payload.enforceNonce, true)
})

test("el ganador web se decide por votos y el desempate conserva los criterios mensuales", async () => {
    const vote = {
        source: "web",
        period: "2026-11",
        channelId: "vote-channel",
        messageId: "poll-message",
        candidates: [
            { id: "s1", label: "Staff Uno", joinedTimestamp: 1 },
            { id: "s2", label: "Staff Dos", joinedTimestamp: 2 },
        ],
        results: [],
    }
    const server = {
        info: { monthlyStaffVote: vote },
        users: {
            s1: { monthlyPeriod: "2026-11", monthlyXP: 10, monthlyMessages: 1, xp: 100 },
            s2: { monthlyPeriod: "2026-11", monthlyXP: 20, monthlyMessages: 1, xp: 100 },
        },
    }
    const message = {
        id: "poll-message",
    }
    const sent = []
    const channel = {
        id: "vote-channel",
        guild: { id: "g1" },
        isTextBased: () => true,
        send: async payload => { sent.push(payload); return message },
    }
    const client = {
        channels: { fetch: async () => channel },
        db: { update: () => ({ exec: async () => {} }) },
    }

    const result = await MonthlyTop.resolveStaffVote(client, { id: "g1" }, server, "2026-11", {
        closeMonthlyVote: async () => ({
            results: [
                { id: "s1", label: "Staff Uno", votes: 5 },
                { id: "s2", label: "Staff Dos", votes: 5 },
            ],
        }),
    }, true)
    assert.equal(result.winnerId, "s2")
    assert.equal(result.tieBreak, true)
    assert.equal(result.winnerVotes, 5)
    assert.equal(sent[0].flags, MessageFlags.IsComponentsV2)
    assert.match(JSON.stringify(sent[0].components), /<@s2>/)
    assert.match(JSON.stringify(sent[0].components), /<@&1566503572726882476>/)
    assert.doesNotMatch(JSON.stringify(sent[0].components), /🏆/)
    assert.deepEqual(sent[0].allowedMentions, { parse: [], users: ["s2"], repliedUser: false })
    assert.equal(sent[0].reply.messageReference, "poll-message")
})

test("las encuestas de Discord ya abiertas antes del cambio pueden cerrarse sin perder el ganador", async () => {
    const vote = {
        period: "2026-11",
        channelId: "vote-channel",
        messageId: "opening-message",
        pollMessageIds: ["legacy-poll"],
        candidates: [
            { id: "s1", label: "Staff Uno" },
            { id: "s2", label: "Staff Dos" },
        ],
    }
    const server = {
        info: { monthlyStaffVote: vote },
        users: {
            s1: { monthlyPeriod: "2026-11", monthlyXP: 10, xp: 100 },
            s2: { monthlyPeriod: "2026-11", monthlyXP: 20, xp: 200 },
        },
    }
    const sent = []
    const channel = {
        id: "vote-channel",
        guild: { id: "g1" },
        isTextBased: () => true,
        messages: {
            fetch: async () => ({
                poll: {
                    resultsFinalized: true,
                    answers: new Map([
                        [1, { id: 1, text: "Staff Uno", voteCount: 1 }],
                        [2, { id: 2, text: "Staff Dos", voteCount: 3 }],
                    ]),
                },
            }),
        },
        send: async payload => { sent.push(payload); return { id: "result-message" } },
    }
    const client = {
        channels: { fetch: async () => channel },
        db: { update: () => ({ exec: async () => {} }) },
    }

    const result = await MonthlyTop.resolveStaffVote(client, { id: "g1" }, server, "2026-11", undefined, true)

    assert.equal(result.winnerId, "s2")
    assert.equal(result.resultsFinalized, true)
    assert.equal(sent[0].reply.messageReference, "opening-message")
})

test("la apertura anuncia el enlace y registra candidatos y votantes en la API", async () => {
    const members = new Map([
        ["s1", makeStaffMember("s1", "Staff Uno", [MonthlyTop.STAFF_CANDIDATE_ROLE_IDS[0]])],
        ["s2", makeStaffMember("s2", "Staff Dos", [MonthlyTop.STAFF_ROLE_IDS[0]])],
        ["s3", makeStaffMember("s3", "Staff Tres", [MonthlyTop.STAFF_ROLE_IDS[6]])],
    ])
    const server = { info: {}, users: {} }
    const updates = []
    const sent = []
    let openPayload
    const channel = {
        id: MonthlyTop.STAFF_VOTE_CHANNEL_ID,
        guild: { id: "g1" },
        isTextBased: () => true,
        send: async payload => {
            sent.push(payload)
            return { id: `message-${sent.length}` }
        },
    }
    const client = {
        channels: { fetch: async () => channel },
        db: { update: (id, data) => ({ exec: async () => { updates.push({ id, data }) } }) },
    }
    const api = {
        openMonthlyVote: async payload => { openPayload = payload; return { status: "open" } },
    }

    const result = await MonthlyTop.startStaffVote(
        client,
        { id: "g1" },
        server,
        members,
        "2026-11",
        new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
        api,
        true,
    )

    assert.equal(result.vote.messageId, "message-1")
    assert.equal(sent.length, 1)
    assert.equal(sent[0].components[0].toJSON().content, "@everyone")
    assert.equal(openPayload.candidates[0].role, "Administrador")
    assert.ok(sent[0].allowedMentions.parse.includes("everyone"))
    assert.deepEqual(openPayload.candidates.map(candidate => candidate.id), ["s1"])
    assert.deepEqual(openPayload.voters.map(voter => voter.id), ["s2", "s3", "s1"])
    assert.equal(openPayload.period, "2026-11")
    assert.equal(updates[0].data.$set["info.monthlyStaffVote"].period, "2026-11")
})

test("solo diciembre de 2026 empieza el 28 y se respetan los cambios de hora de Madrid", () => {
    const { getStaffVoteWindow } = require("../classes/StaffVoteSchedule.js")
    for (const [period, start, end] of [
        ["2026-12", "2026-12-27T23:00Z", "2026-12-31T22:59:59.999Z"],
        ["2027-01", "2027-01-28T23:00Z", "2027-01-31T22:59:59.999Z"],
        ["2027-02", "2027-02-25T23:00Z", "2027-02-28T22:59:59.999Z"],
        ["2027-04", "2027-04-27T22:00Z", "2027-04-30T21:59:59.999Z"],
        ["2027-10", "2027-10-28T22:00Z", "2027-10-31T22:59:59.999Z"],
        ["2027-12", "2027-12-28T23:00Z", "2027-12-31T22:59:59.999Z"],
        ["2028-02", "2028-02-26T23:00Z", "2028-02-29T22:59:59.999Z"],
    ]) {
        assert.deepEqual(getStaffVoteWindow(new Date(start)), {
            period, openAt: new Date(start), closeAt: new Date(end),
        })
    }
    assert.equal(getStaffVoteWindow(new Date("2026-12-31T23:00Z")).period, "2027-01")
})

function voteFixture() {
    const server = { info: {}, users: {} }
    const guild = { id: "g1" }
    const members = new Map([["s1", makeStaffMember("s1", "Uno", [MonthlyTop.STAFF_CANDIDATE_ROLE_IDS[2]])]])
    const period = "2026-12"
    const closeAt = new Date(Date.now() + 86400000)
    const calls = []
    const client = {
        channels: {
            fetch: async () => {
                calls.push("channel")
                return { guild, isTextBased: () => true, send: async () => {
                    calls.push("send")
                    return { id: "opening" }
                } }
            },
        },
        db: { update: (id, { $set }) => ({ exec: async () => {
            if ($set["info.monthlyStaffVote"]) {
                server.info.monthlyStaffVote = structuredClone($set["info.monthlyStaffVote"])
                calls.push("save")
            } else {
                server.info.monthlyStaffVote.messageId = $set["info.monthlyStaffVote.messageId"]
                calls.push("saveId")
            }
        } }) },
    }
    const api = {
        openMonthlyVote: async () => {
            calls.push("open")
            return { status: "open", closesAt: closeAt.toISOString() }
        },
        closeMonthlyVote: async () => {
            calls.push("close")
            return { results: [{ id: "s1", label: "Uno", votes: 1 }] }
        },
    }
    return {
        calls, client, server, api,
        open: enabled => MonthlyTop.startStaffVote(client, guild, server, members, period, closeAt, api, enabled),
        close: enabled => MonthlyTop.resolveStaffVote(client, guild, server, period, api, enabled),
    }
}

test("abre y cierra en la web sin tocar Discord ni repetir la operación", async () => {
    const f = voteFixture()
    assert.equal((await f.open(false)).vote.messageId, null)
    assert.equal((await f.open(false)).skipped, true)
    assert.equal((await f.close(false)).winnerId, "s1")
    assert.equal((await f.close(true)).resultsFinalized, true)
    assert.equal((await f.open(true)).skipped, true)
    assert.deepEqual(f.calls, ["open", "save", "close", "save"])
})

test("al reiniciar con los avisos desactivados tampoco responde a un anuncio anterior", async () => {
    const f = voteFixture()
    await f.open(true)
    f.calls.length = 0
    assert.equal((await f.open(false)).skipped, true)
    assert.equal((await f.close(false)).winnerId, "s1")
    assert.deepEqual(f.calls, ["close", "save"])
})

test("los avisos activos por defecto publican una sola apertura y un solo resultado tras reiniciar", async () => {
    const f = voteFixture()
    await f.open(false)
    assert.equal((await f.open()).vote.messageId, "opening")
    assert.equal((await f.open()).skipped, true)
    assert.equal((await f.close()).winnerId, "s1")
    assert.equal((await f.close()).resultsFinalized, true)
    assert.equal((await f.open()).skipped, true)
    assert.deepEqual(f.calls, ["open", "save", "channel", "send", "saveId", "close", "save", "channel", "send"])
})

test("el resultado muestra el mes del rol incluso al cambiar de año", () => {
    for (const [period, month] of [["2026-12", "enero"], ["2027-01", "febrero"], ["2027-09", "octubre"]]) {
        const payload = MonthlyTop.buildStaffVoteResult({ period, winnerId: "s1", messageId: "opening" })
        const result = payload.components[0].toJSON().components.at(-1).content
        assert.ok(result.includes(`<@&1566503572726882476> durante todo el mes de **${month}**.`))
        assert.match(result, /contribuir al crecimiento de TS Community Brawl/)
        assert.deepEqual(payload.allowedMentions, { parse: [], users: ["s1"], repliedUser: false })
    }
})

test("un fallo del canal permite reintentar el aviso y no bloquea el resultado", async () => {
    const f = voteFixture()
    const channels = f.client.channels
    f.client.channels = { fetch: async () => null }
    assert.match((await f.open(true)).error, /canal/)
    assert.equal(f.server.info.monthlyStaffVote.source, "web")
    f.client.channels = channels
    await f.open(true)
    f.client.channels = { fetch: async () => null }
    assert.equal((await f.close(true)).winnerId, "s1")
    assert.equal(f.server.info.monthlyStaffVote.resultsFinalized, true)
    assert.deepEqual(f.calls, ["open", "save", "channel", "send", "saveId", "close", "save"])
})

test("no anuncia si la API devuelve un periodo ya cerrado o falla al guardar", async () => {
    const f = voteFixture()
    f.api.openMonthlyVote = async () => ({ status: "closed" })
    assert.ok((await f.open(true)).error)
    assert.deepEqual(f.calls, [])
    const other = voteFixture()
    other.client.db.update = () => { throw new Error("offline") }
    assert.equal((await other.open(true)).error, "offline")
    assert.deepEqual(other.calls, ["open"])
})

test("sin votos no hay ganador ni mención", async () => {
    const f = voteFixture()
    await f.open(false)
    f.api.closeMonthlyVote = async () => ({ results: [{ id: "s1", votes: 0 }] })
    const vote = await f.close(true)
    assert.equal(vote.winnerId, null)
    const result = MonthlyTop.buildStaffVoteResult(vote)
    assert.match(JSON.stringify(result.components), /sin votos/)
    assert.deepEqual(result.allowedMentions.users, [])
    assert.deepEqual(f.calls, ["open", "save", "save"])
})

test("una apertura pendiente usa el canal oficial y conserva los errores de permisos para el reintento", async () => {
    const f = voteFixture()
    await f.open(false)
    f.server.info.monthlyStaffVote.channelId = "canal-antiguo"
    const fetch = f.client.channels.fetch
    const channels = []
    f.client.channels.fetch = async id => {
        channels.push(id)
        if (channels.length === 1) throw new Error("Missing Access")
        return fetch(id)
    }
    assert.equal((await f.open()).error, "Missing Access")
    assert.equal(f.server.info.monthlyStaffVote.messageId, null)
    assert.equal((await f.open()).vote.channelId, "1160813323655331850")
    assert.equal((await f.open()).skipped, true)
    assert.deepEqual(channels, ["1160813323655331850", "1160813323655331850"])
    assert.deepEqual(f.calls, ["open", "save", "channel", "send", "saveId"])
})
