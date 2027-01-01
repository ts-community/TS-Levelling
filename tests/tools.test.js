const { test } = require("node:test")
const assert = require("node:assert/strict")

const Tools = require("../classes/Tools.js")
const tools = new Tools()
const recordsConfig = require("../config/records.js")

for (const deferred of [false, true]) {
    test(`confirmation buttons use ${deferred ? "editReply after deferReply" : "reply for a new interaction"}`, async () => {
        const calls = []
        const collector = new (require("node:events").EventEmitter)()
        const msg = { createMessageComponentCollector: () => collector }
        const interaction = {
            deferred,
            reply: async data => { calls.push({ method: "reply", data }); return msg },
            editReply: async data => { calls.push({ method: "editReply", data }); return msg },
        }
        const instance = new Tools(undefined, interaction)
        await instance.createConfirmationButtons({ message: { content: "Confirmar" }, buttons: ["Sí", "No"] })
        assert.equal(calls.length, 1)
        assert.equal(calls[0].method, deferred ? "editReply" : "reply")
        assert.equal(calls[0].data.components.length, 1)
        assert.equal(collector.listenerCount("collect"), 1)
        const buttons = calls[0].data.components[0].toJSON().components
        assert.deepEqual(buttons.map(b => b.label), ["Sí", "No"])
        // Un style ausente hace que Discord rechace el mensaje (error genérico).
        assert.deepEqual(buttons.map(b => b.style), [3, 4])
    })
}

for (const customId of ["confirm", "cancel"]) {
    test(`confirmation button ${customId} acknowledges once and invokes its callback`, async () => {
        const collector = new (require("node:events").EventEmitter)()
        const edits = []
        const calls = []
        const msg = {
            createMessageComponentCollector: () => collector,
            edit: async data => edits.push(data),
        }
        const interaction = {
            user: { id: "admin-1" },
            reply: async () => msg,
        }
        const instance = new Tools(undefined, interaction)
        let callbackResult
        await instance.createConfirmationButtons({
            message: { content: "Confirmar" },
            buttons: ["Sí", "No"],
            onClick: async confirmed => { callbackResult = confirmed },
        })

        const button = {
            customId,
            user: interaction.user,
            deferUpdate: async () => calls.push("deferUpdate"),
        }
        await collector.listeners("collect")[0](button)

        assert.deepEqual(calls, ["deferUpdate"])
        assert.equal(callbackResult, customId === "confirm")
        assert.equal(edits.length, 1)
        assert.equal(edits[0].components[0].components.length, 1)
        assert.equal(edits[0].components[0].components[0].data.custom_id, customId)
        assert.equal(edits[0].components[0].components[0].data.disabled, true)
    })
}

const settings = {
    maxLevel: 1000,
    curve: { "1": 100, "2": 50, "3": 1 },
    rounding: 100,
    gain: { min: 50, max: 100, time: 60 }
}

// original linear implementation, kept as a reference oracle
function referenceGetLevel(xp, settings, returnRequirement) {
    let lvl = 0
    let previousLevel = 0
    let xpRequired = 0
    while (xp >= xpRequired && lvl <= settings.maxLevel) {
        lvl++
        previousLevel = xpRequired
        xpRequired = tools.xpForLevel(lvl, settings)
    }
    lvl--
    return returnRequirement ? { level: lvl, xpRequired, previousLevel } : lvl
}

test("xpForLevel computes rounded requirement", () => {
    assert.equal(tools.xpForLevel(5, settings), 1900)
    assert.equal(tools.xpForLevel(0, settings), 0)
})

test("xpForLevel caps at maxLevel", () => {
    assert.equal(tools.xpForLevel(2000, settings), tools.xpForLevel(1000, settings))
})

test("getLevel matches the reference implementation", () => {
    const samples = [0, 1, 50, 99, 100, 101, 1899, 1900, 1901, 50000, 1000000, 5e9]
    for (const xp of samples) {
        assert.equal(tools.getLevel(xp, settings), referenceGetLevel(xp, settings), `level mismatch for xp=${xp}`)
        assert.deepEqual(
            tools.getLevel(xp, settings, true),
            referenceGetLevel(xp, settings, true),
            `requirement mismatch for xp=${xp}`
        )
    }
})

test("getLevel returns level 0 for no xp", () => {
    assert.equal(tools.getLevel(0, settings), 0)
})

test("getLevel handles the max level cap", () => {
    const maxRequirement = tools.xpForLevel(settings.maxLevel, settings)
    assert.equal(tools.getLevel(maxRequirement + 999999, settings), settings.maxLevel)
})

test("getLevel requirement fields point at the next jump", () => {
    const result = tools.getLevel(1900, settings, true)
    assert.equal(result.level, 5)
    assert.equal(result.previousLevel, tools.xpForLevel(5, settings))
    assert.equal(result.xpRequired, tools.xpForLevel(6, settings))
})

test("getRolesForLevel keeps only the top role unless keep is set", () => {
    const rewards = [
        { id: "a", level: 5 },
        { id: "b", level: 10, keep: true },
        { id: "c", level: 15 }
    ]
    const expected = rewards.filter(r => r.id === "b")
    assert.deepEqual(tools.getRolesForLevel(12, rewards), expected)
    assert.deepEqual(tools.getRolesForLevel(20, rewards), [rewards[2], rewards[1]])
    assert.deepEqual(tools.getRolesForLevel(3, rewards), [])
})

test("commafy uses Spanish grouping separators", () => {
    assert.equal(tools.commafy(0), "0")
    assert.equal(tools.commafy(1234567), "1.234.567")
})

test("clamp limits a number between two values", () => {
    assert.equal(tools.clamp(5, 0, 10), 5)
    assert.equal(tools.clamp(-5, 0, 10), 0)
    assert.equal(tools.clamp(15, 0, 10), 10)
})

test("rng stays within the inclusive range", () => {
    for (let i = 0; i < 1000; i++) {
        const value = tools.rng(10, 20)
        assert.ok(value >= 10 && value <= 20)
    }
    assert.equal(tools.rng(5, 5), 5)
})

test("capitalize uppercases the first letter", () => {
    assert.equal(tools.capitalize("hello"), "Hello")
    assert.equal(tools.capitalize("hello world"), "Hello world")
    assert.equal(tools.capitalize("hello world", true), "Hello World")
})

test("limitLength truncates with an ellipsis", () => {
    assert.equal(tools.limitLength("short", 10), "short")
    assert.equal(tools.limitLength("this is long", 7), "this is...")
})

test("time formats durations", () => {
    assert.equal(tools.time(30_000), "30 seconds")
    assert.equal(tools.time(90_000), "2 minutes")
    assert.equal(tools.time(3_600_000), "1 hour")
    assert.equal(tools.time(3.6e19), "Forever")
})

test("xpObjToArray converts the stored object into an array with ids", () => {
    const users = { "1": { xp: 100 }, "2": { xp: 200 } }
    assert.deepEqual(tools.xpObjToArray(users), [
        { id: "1", xp: 100 },
        { id: "2", xp: 200 }
    ])
})

test("getLeaderboard filters hidden and low-xp users, sorted desc", () => {
    const lbSettings = { ...settings, leaderboard: { minLevel: 0 } }
    const users = {
        a: { xp: 100 },
        b: { xp: 300, hidden: true },
        c: { xp: 200 },
        d: { xp: 0 },
    }
    assert.deepEqual(
        tools.getLeaderboard(users, lbSettings).map(u => u.id),
        ["c", "a"]
    )
})

test("getRankPosition matches /rank ordering and returns null when absent", () => {
    const lbSettings = { ...settings, leaderboard: { minLevel: 0 } }
    const users = {
        a: { xp: 100 },
        b: { xp: 300, hidden: true },
        c: { xp: 200 },
    }
    assert.equal(tools.getRankPosition(users, "c", lbSettings), 1)
    assert.equal(tools.getRankPosition(users, "a", lbSettings), 2)
    assert.equal(tools.getRankPosition(users, "b", lbSettings), null)
    assert.equal(tools.getRankPosition(users, "zzz", lbSettings), null)
})

test("getLevel binary search matches the reference across many curves and xp values", () => {
    const curves = [
        { "1": 100, "2": 50, "3": 1 },
        { "1": 100, "2": 0, "3": 0 },
        { "1": 5, "2": 0, "3": 0 },
        { "1": 0, "2": 0, "3": 10 },
        { "1": 1000, "2": 3, "3": 0 }
    ]
    const maxLevels = [1, 2, 10, 100, 1000]
    const roundings = [1, 100, 1000]

    // deterministic pseudo-random xp values, capturing edge values too
    const xpSamples = [0, 1, 99, 100, 101, 999, 1000, 123456, 1e6, 1e9, 5e9, 0.5, 2 ** 31]
    let seed = 12345
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648)

    for (const curve of curves) {
        for (const maxLevel of maxLevels) {
            for (const rounding of roundings) {
                const settings = { maxLevel, curve, rounding }
                const values = [...xpSamples]
                for (let i = 0; i < 200; i++) values.push((rnd() % 5e7) + (rnd() % 1000))
                for (const xp of values) {
                    assert.equal(
                        tools.getLevel(xp, settings),
                        referenceGetLevel(xp, settings),
                        `level mismatch xp=${xp} maxLevel=${maxLevel} rounding=${rounding}`
                    )
                    assert.deepEqual(
                        tools.getLevel(xp, settings, true),
                        referenceGetLevel(xp, settings, true),
                        `requirement mismatch xp=${xp} maxLevel=${maxLevel} rounding=${rounding}`
                    )
                }
            }
        }
    }
})

function fakeClient() {
    const docs = {}
    const apply = (doc, data) => {
        for (const [operator, values] of Object.entries(data)) {
            if (operator !== "$set") continue
            for (const [path, value] of Object.entries(values)) {
                const parts = path.split(".")
                let node = doc
                for (let i = 0; i < parts.length - 1; i++) {
                    node = node[parts[i]] ??= {}
                }
                node[parts[parts.length - 1]] = value
            }
        }
    }
    return {
        docs,
        db: {
            fetch: async id => docs[id],
            update: (id, data) => ({
                exec: async () => { docs[id] ??= {}; apply(docs[id], data); return docs[id] }
            })
        }
    }
}

test("getDailyMessages and getDailyXP default to zero", () => {
    assert.equal(tools.getDailyMessages(undefined), 0)
    assert.equal(tools.getDailyMessages({}), 0)
    assert.equal(tools.getDailyMessages({ dailyMessages: 7 }), 7)
    assert.equal(tools.getDailyXP(undefined), 0)
    assert.equal(tools.getDailyXP({ dailyXP: 350 }), 350)
})

test("getRecordsCompleted counts completed records including hidden ones", () => {
    assert.equal(tools.getRecordsCompleted(undefined), 0)
    assert.equal(tools.getRecordsCompleted({}), 0)
    assert.equal(tools.getRecordsCompleted({ records: {} }), 0)

    const record = recordsConfig.allRecords().find(x => !x.record.hidden).record
    const tier = record.tiers[0]
    const userData = { records: { [`${record.id}:${tier.threshold}`]: true } }
    assert.equal(tools.getRecordsCompleted(userData), 1)
})

test("unlockRecord lazily creates the records field in the db", async () => {
    const fake = fakeClient()
    const t = new Tools(fake, {})

    const record = recordsConfig.allRecords().find(x => !x.record.hidden).record
    const tier = record.tiers[0]

    const first = await t.unlockRecord("guild", "user", record.id, tier.threshold)
    assert.equal(first, true, "first unlock should return true")
    assert.equal(fake.docs["guild"].users.user.records[`${record.id}:${tier.threshold}`], true)

    const second = await t.unlockRecord("guild", "user", record.id, tier.threshold)
    assert.equal(second, false, "already unlocked should return false")
})

test("unlockRecord rejects unknown records and tiers", async () => {
    const t = new Tools(fakeClient(), {})
    assert.equal(await t.unlockRecord("guild", "user", "does-not-exist", 1), false)

    const record = recordsConfig.allRecords()[0].record
    assert.equal(await t.unlockRecord("guild", "user", record.id, -1), false)
})

test("getXPToOvertakeFromData matches getXPToOvertake exactly", async () => {
    // Refactor de rendimiento (/rank): el helper síncrono debe devolver lo
    // mismo que la versión con lectura a DB, para todos los casos.
    const settings = {
        maxLevel: 100, curve: { 1: 100, 2: 0, 3: 0 }, rounding: 1,
        leaderboard: { minLevel: 0 },
    }
    const users = {
        top: { xp: 5000 },
        hiddenAbove: { xp: 4000, hidden: true }, // overtake SÍ cuenta ocultos
        mid: { xp: 3000 },
        zero: { xp: 0 }, // filtrado (xp > 0)
        bottom: { xp: 100 },
    }
    const fake = fakeClient()
    fake.docs.g = { users, settings }
    let fetchCalls = 0
    const origFetch = fake.db.fetch
    fake.db.fetch = async id => { fetchCalls++; return origFetch(id) }
    const t = new Tools(fake, {})

    for (const id of ["top", "hiddenAbove", "mid", "bottom", "zero", "missing"]) {
        assert.deepEqual(
            t.getXPToOvertakeFromData(users, settings, id),
            await t.getXPToOvertake(id, "g"),
            `mismatch for ${id}`,
        )
    }
    // La versión con DB hace exactamente 1 lectura; la FromData, 0 por
    // construcción (síncrona, sin acceso a client.db).
    assert.equal(fetchCalls, 6)
    assert.deepEqual(t.getXPToOvertakeFromData(users, settings, "mid"), {
        targetUserID: "hiddenAbove",
        targetXP: 4000,
        belowXP: 100,
        targetLevel: t.getLevel(4000, settings),
        myXP: 3000,
        xpNeeded: 1001,
    })
    assert.equal(t.getXPToOvertakeFromData(users, settings, "missing"), null)
    assert.equal(t.getXPToOvertakeFromData(null, settings, "mid"), null)
    assert.equal(t.getXPToOvertakeFromData({}, settings, "mid"), null)
})

test("getTargetUser resolves the inspected user for bot checks", () => {
    const bot = { id: "1", bot: true }
    const human = { id: "2", bot: false }
    const withOptions = found => new Tools(fakeClient(), { options: { get: () => found } })
    assert.equal(withOptions({ user: bot }).getTargetUser(), bot)
    assert.equal(withOptions({ user: human }).getTargetUser(), human)
    assert.equal(withOptions({ member: { user: bot } }).getTargetUser(), bot)
    assert.equal(withOptions(null).getTargetUser(), null)
    assert.equal(new Tools(fakeClient(), {}).getTargetUser(), null)
    assert.equal(tools.errors.noBotView.length > 0, true)
})

test("ensureMilestoneRole gives the milestone once and never throws", async () => {
    const MILESTONE_ID = require("../config.json").roles.milestones.id
    assert.ok(/^\d{17,20}$/.test(MILESTONE_ID), "hito configurado")
    const guildWith = () => ({ roles: { cache: new Map([[MILESTONE_ID, { id: MILESTONE_ID }]]) } })
    const memberWith = (hasIt, add) => ({
        roles: { cache: { has: () => hasIt }, add: add || (async () => {}) },
    })

    let added = 0
    assert.equal(await tools.ensureMilestoneRole(guildWith(), memberWith(false, async () => { added++ })), true)
    assert.equal(added, 1)
    assert.equal(await tools.ensureMilestoneRole(guildWith(), memberWith(true, async () => { added++ })), false, "si ya lo tiene no lo repite")
    assert.equal(added, 1)
    assert.equal(await tools.ensureMilestoneRole({ roles: { cache: new Map() } }, memberWith(false)), false, "sin rol en el server no hace nada")
    assert.equal(await tools.ensureMilestoneRole(null, memberWith(false)), false)
    assert.equal(await tools.ensureMilestoneRole(guildWith(), null), false)
    assert.equal(
        await tools.ensureMilestoneRole(guildWith(), memberWith(false, async () => { throw new Error("no perms") })),
        false, "fallo de permisos no lanza",
    )
})

test("la clasificación incluye a quien tiene justo la XP del nivel mínimo", () => {
    const min = { ...settings, leaderboard: { minLevel: 2 } }
    const need = tools.xpForLevel(2, min)
    const users = { justo: { xp: need }, menos: { xp: need - 1 }, mas: { xp: need + 1 }, oculto: { xp: need + 5, hidden: true } }
    assert.deepEqual(tools.getLeaderboard(users, min).map(u => u.id), ["mas", "justo"])
    assert.deepEqual(tools.getLeaderboard({ a: { xp: 0 }, b: { xp: 1 } }, { ...settings, leaderboard: { minLevel: 0 } }).map(u => u.id), ["b"])
})
