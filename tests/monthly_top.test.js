const test = require("node:test")
const assert = require("node:assert/strict")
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
    assert.match(text, /DESTACADOS DE NOVIEMBRE DE 2026/)
    assert.ok(text.indexOf("### 👥  MIEMBROS DEL MES") < text.indexOf("### 🛠️  STAFF DEL MES"))
})

test("el top 3 lleva emoji delante, XP, mensajes y su rol", () => {
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis)
    assert.match(text, /🥇 #1 - <@m1> - Nivel 10\n-# <:XP:1> \*\*1\.000 XP\*\* - <:messages:2> \*\*10 mensajes\*\*\n-# \*\*Rol:\*\* <@&1566503932937638069>/)
    assert.match(text, /🥉 #3 - <@m3> - Nivel 8\n-# <:XP:1> \*\*800 XP\*\* - <:messages:2> \*\*8 mensajes\*\*\n-# \*\*Rol:\*\* <@&1566503994006700062>/)
})

test("el top 4 y 5 sigue el mismo estilo pero solo con mensajes", () => {
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis)
    assert.match(text, /🎖️ #4 - <@m4> - <:messages:2> \*\*7 mensajes\*\*\n🎖️ #5 - <@m5> - <:messages:2> \*\*6 mensajes\*\*/)
    assert.doesNotMatch(text, /🎖️ #4[^\n]*(Nivel|XP)/)
})

test("las recompensas de miembros se ven en el cierre y el staff no cobra", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot)
    for (const reward of rewards.members) reward.delivered = true
    assert.deepEqual(MonthlyTop.REWARD_COINS, [500000, 300000, 200000, 100000, 100000])
    assert.equal(rewards.members[0].coins, 500000)
    assert.equal(rewards.members[2].coins, 200000)
    assert.equal(rewards.members[3].coins, 100000)
    assert.equal(rewards.members[4].coins, 100000)
    assert.equal(rewards.staff.length, 0)

    const publicText = MonthlyTop.buildTopText("2026-11", snapshot, emojis, { rewards })
    assert.match(publicText, /### 🎁  RECOMPENSAS DEL MES/)
    assert.match(publicText, /🥇 <@m1> \*\*500\.000 monedas\*\*/)
    assert.match(publicText, /🥉 <@m3> \*\*200\.000 monedas\*\*/)
    assert.match(publicText, /🎖️ <@m4> \*\*100\.000 monedas\*\*/)
    assert.match(publicText, /🎖️ <@m5> \*\*100\.000 monedas\*\*/)
    assert.doesNotMatch(publicText, /-# 🛠️.*monedas/)

    const adminText = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis, { rewards })
    assert.match(adminText, /🥇 <@m1> \*\*500\.000 monedas\*\*/)
    assert.doesNotMatch(adminText, /🥇 <@s1> \*\*\+500\.000 monedas\*\*/)
    assert.doesNotMatch(adminText, /ENLACES DE DROPS|Reclamar recompensa/)
})

test("el mensaje muestra la recompensa prevista aunque aún no se haya entregado", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot)
    const text = MonthlyTop.buildTopText("2026-11", snapshot, emojis, { rewards })
    assert.match(text, /🥇 <@m1> \*\*500\.000 monedas\*\*/)
    assert.match(text, /🎖️ <@m5> \*\*100\.000 monedas\*\*/)
})

test("la vista de recompensas reutiliza las monedas guardadas", () => {
    const rewards = MonthlyTop.buildRewardView(snapshot, {
        members: [{ position: 1, userId: "m1", coins: 123, delivered: true }],
    })
    assert.equal(rewards.members[0].coins, 123)
    assert.equal(rewards.members[0].delivered, true)
})

test("/topmensual difiere antes de mantener y consultar el snapshot", async () => {
    const command = require("../commands/slash/topmensual.js")
    const originalSendPublicTop = MonthlyTop.sendPublicTop
    const order = []
    const replies = []
    MonthlyTop.sendPublicTop = async () => {
        order.push("send")
        return true
    }

    const int = {
        guild: { id: MonthlyTop.MAIN_GUILD_ID },
        member: {},
        options: {
            getChannel: () => ({}),
            getString: name => name === "tipo" ? "publico" : null,
            getBoolean: () => false,
        },
        deferReply: async () => { order.push("defer") },
        editReply: async data => { replies.push(data) },
    }
    const tools = {
        canManageServer: () => true,
        fetchAll: async () => {
            order.push("fetch")
            return { info: { monthlyTop: snapshot } }
        },
    }
    const client = {
        monthlyMaintenance: async () => { order.push("maintenance") },
    }

    try {
        await command.run(client, int, tools)
        assert.deepEqual(order, ["defer", "maintenance", "fetch", "send"])
        assert.equal(replies.length, 1)
        assert.equal(replies[0].content, "✅ Top público enviado.")
    } finally {
        MonthlyTop.sendPublicTop = originalSendPublicTop
    }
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
            amount: 500000,
            reason: "Top Noviembre de 2026 - Miembro #1",
        })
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

test("la plantilla de anuncio tiene título, apertura, secciones, cierre y @everyone", () => {
    const text = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis)
    assert.match(text, /^# 🏆  DESTACADOS DE NOVIEMBRE DE 2026/)
    assert.match(text, /\[MENSAJE DE APERTURA - personalízalo antes de publicar\]/)
    assert.match(text, /\[MENSAJE DE CIERRE - personalízalo antes de publicar\]/)
    assert.match(text, /### 👥  MIEMBROS DEL MES/)
    assert.match(text, /### 🛠️  STAFF DEL MES/)
    assert.ok(text.endsWith("@everyone"))
})

test("los textos de apertura y cierre se pueden personalizar", () => {
    const text = MonthlyTop.buildAnnouncementTemplate("2026-11", snapshot, emojis, {
        opening: "Apertura personalizada",
        closing: "Cierre personalizado",
    })
    assert.match(text, /Apertura personalizada/)
    assert.match(text, /Cierre personalizado/)
    assert.doesNotMatch(text, /MENSAJE DE APERTURA|MENSAJE DE CIERRE/)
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
    assert.match(text, /### 👥  MIEMBROS DEL MES\n-# Sin actividad registrada/)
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

test("los siete roles del staff quedan fuera del top de miembros y dentro de las candidaturas", () => {
    const roleIds = [
        "1106553480803516437", "1107345436492185753", "1106553536839422022",
        "1202685031219200040", "1107329826982989906", "1577092700136808468",
        "1107331844866846770",
    ]
    assert.deepEqual(MonthlyTop.STAFF_ROLE_IDS, roleIds)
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
    assert.equal(MonthlyTop.buildStaffCandidates(server, members, period).length, 7)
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
        ["s1", makeStaffMember("s1", "Staff Uno")],
        ["s2", makeStaffMember("s2", "Staff Dos")],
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

test("la votación explica cierre, desempate y que el staff no cobra", () => {
    const text = MonthlyTop.buildStaffVoteContent(
        "2026-11",
        new Date("2026-11-30T22:59:00Z"),
        2,
        2,
    )
    assert.match(text, /^@everyone/)
    assert.match(text, /STAFF DEL MES - NOVIEMBRE DE 2026/)
    assert.match(text, /XP mensual/)
    assert.match(text, /seleccionar varios candidatos/)
})

test("el ganador de la votación se decide sin empates", async () => {
    const vote = {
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
        poll: {
            resultsFinalized: true,
            answers: new Map([
                [1, { id: 1, text: "Staff Uno", voteCount: 5 }],
                [2, { id: 2, text: "Staff Dos", voteCount: 5 }],
            ]),
        },
    }
    const channel = {
        id: "vote-channel",
        guild: { id: "g1" },
        isTextBased: () => true,
        messages: { fetch: async () => message },
    }
    const client = {
        channels: { fetch: async () => channel },
        db: { update: () => ({ exec: async () => {} }) },
    }

    const result = await MonthlyTop.resolveStaffVote(client, { id: "g1" }, server, "2026-11")
    assert.equal(result.winnerId, "s2")
    assert.equal(result.tieBreak, true)
    assert.equal(result.winnerVotes, 5)
})

test("la encuesta se publica con ping, respuestas y guarda el mensaje", async () => {
    const members = new Map([
        ["s1", makeStaffMember("s1", "Staff Uno")],
        ["s2", makeStaffMember("s2", "Staff Dos")],
    ])
    const server = { info: {}, users: {} }
    const updates = []
    const sent = []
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

    const result = await MonthlyTop.startStaffVote(
        client,
        { id: "g1" },
        server,
        members,
        "2026-11",
        new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
    )

    assert.equal(result.vote.messageId, "message-1")
    assert.deepEqual(result.vote.pollMessageIds, ["message-2"])
    assert.equal(sent.length, 2)
    assert.equal(sent[0].flags, 32768)
    assert.ok(sent[0].components?.length)
    assert.ok(sent[0].allowedMentions.parse.includes("everyone"))
    assert.match(JSON.stringify(sent[0].components), /STAFF DEL MES/)
    assert.ok(sent[1].poll)
    assert.equal(sent[1].poll.allowMultiselect, true)
    assert.equal(sent[1].poll.answers.length, 2)
    assert.equal(updates[0].data.$set["info.monthlyStaffVote"].period, "2026-11")
})
