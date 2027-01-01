const { test } = require("node:test")
const assert = require("node:assert/strict")

const LevelUpMessage = require("../classes/LevelUpMessage.js")
const NewMessage = require("../commands/events/message.js")
const Tools = require("../classes/Tools.js")

// freeze the clock so cooldown/xp writes are deterministic
Date.now = () => 1_700_000_000_000
const NOW = Date.now()

// ---------------------------------------------------------------
// Fake in-memory MongoDB model (dotted paths, $set/$inc/$max/$unset)
// ---------------------------------------------------------------
function deepClone(value) {
    return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

function defaultSettings() {
    return {
        enabled: true,
        gain: { min: 50, max: 100, time: 60 },
        curve: { "1": 100, "2": 50, "3": 1 },
        rounding: 100,
        maxLevel: 10,
        levelUp: {
            enabled: false, embed: false, rewardRolesOnly: false,
            message: "", channel: "current", multiple: 1, multipleUntil: 20
        },
        multipliers: { roles: [], rolePriority: "largest", channels: [], channelStacking: "multiply" },
        rewards: [],
        rewardSyncing: { sync: "level", noManual: false, noWarning: false },
        leaderboard: { disabled: false, private: false, hideRoles: false, maxEntries: 0, minLevel: 0, ephemeral: false, embedColor: -1 },
        rankCard: { disabled: false, relativeLevel: false, hideCooldown: false, ephemeral: false, embedColor: -1 },
        hideMultipliers: false,
        manualPerms: false
    }
}

function getPath(obj, path) {
    return path.split(".").reduce((cur, seg) => (cur === undefined ? undefined : cur[seg]), obj)
}

function setPath(obj, path, value) {
    const segs = path.split(".")
    let cur = obj
    for (let i = 0; i < segs.length - 1; i++) {
        if (typeof cur[segs[i]] !== "object" || cur[segs[i]] === null) cur[segs[i]] = {}
        cur = cur[segs[i]]
    }
    cur[segs[segs.length - 1]] = value
}

function unsetPath(obj, path) {
    const segs = path.split(".")
    let cur = obj
    for (let i = 0; i < segs.length - 1; i++) {
        if (cur[segs[i]] === undefined) return
        cur = cur[segs[i]]
    }
    delete cur[segs[segs.length - 1]]
}

function createFakeDb(overrides = {}) {
    const doc = {
        _id: "g1",
        users: {},
        settings: defaultSettings(),
        info: { lastUpdate: 0, monthlyMessagesPeriod: "", monthlyTop: {} }
    }
    if (overrides.settings) Object.assign(doc.settings, deepClone(overrides.settings))
    if (overrides.users) Object.assign(doc.users, deepClone(overrides.users))
    if (overrides.info) Object.assign(doc.info, deepClone(overrides.info))
    if (overrides.enabled !== undefined) doc.settings.enabled = overrides.enabled
    return {
        doc,
        fetch: (id) => ({
            exec: async () => deepClone(doc)
        }),
        update: (id, data, options) => ({
            exec: async () => {
                const before = options?.returnDocument === 'before' ? deepClone(doc) : null
                if (data.$set) for (const [p, v] of Object.entries(data.$set)) setPath(doc, p, v)
                if (data.$inc) {
                    for (const [p, v] of Object.entries(data.$inc)) {
                        const current = getPath(doc, p)
                        setPath(doc, p, (current === undefined ? 0 : current) + v)
                    }
                }
                if (data.$max) {
                    for (const [p, v] of Object.entries(data.$max)) {
                        const current = getPath(doc, p)
                        if (current === undefined || current < v) setPath(doc, p, v)
                    }
                }
                if (data.$unset) for (const p of Object.keys(data.$unset)) unsetPath(doc, p)
                return before || doc
            }
        }),
        create: async (data) => { if (data._id) doc._id = data._id }
    }
}

// ---------------------------------------------------------------
// Harness: the real handler, stubbed tools/client/message
// ---------------------------------------------------------------
let levelUpSends = 0
LevelUpMessage.prototype.send = function () { levelUpSends++ }

function makeTools(db, { banRoleId, multiplier } = {}) {
    return {
        isDev: () => false,
        // mirrors Tools.fetchSettings: settings + the author's user entry
        fetchSettings: async (userId, serverId) => {
            const server = await db.fetch(serverId).exec()
            if (!server) {
                await db.create({ _id: serverId })
                return makeTools(db, { banRoleId, multiplier }).fetchSettings(userId, serverId)
            }
            const data = { _id: server._id, settings: server.settings, info: server.info, users: {} }
            if (userId && server.users && server.users[userId] !== undefined) {
                data.users[userId] = server.users[userId]
            }
            return data
        },
        getMultiplier: (member) => {
            if (banRoleId && member.roles.cache.has(banRoleId)) return { multiplier: 0, role: 0, channel: 0, roleList: [], channelList: [] }
            if (multiplier !== undefined) return { multiplier, role: multiplier, channel: 1, roleList: [{ id: "r_boost", boost: multiplier }], channelList: [] }
            return { multiplier: 1, role: 1, channel: 1, roleList: [], channelList: [] }
        },
        rng: () => 100,
        // keep `this` bound to the real Tools instance (getLevel uses this.xpForLevel)
        getLevel: (...args) => Tools.global.getLevel(...args),
        checkLevelRoles: () => ({}),
        syncLevelRoles: async function () { this.calls.push("sync"); },
        ensureMilestoneRole: (...args) => Tools.global.ensureMilestoneRole(...args),
        calls: []
    }
}

function makeMember({ id = "u1", roles = [] } = {}) {
    const roleMap = new Map()
    roles.forEach((r, i) => {
        const rid = typeof r === "string" ? r : r.id
        roleMap.set(rid, { id: rid, position: i })
    })
    return {
        id,
        displayName: "User",
        displayAvatarURL: () => "https://x.example/avatar.png",
        roles: {
            cache: roleMap,
            has: rid => roleMap.has(rid),
            add: async () => {}
        }
    }
}

function makeMessage({ member, guildId = "g1", channelId = "c1", thread = false, parentId = null } = {}) {
    const guildRoles = [{ id: "r_reward", name: "Reward" }]
    return {
        id: "m1",
        channelId,
        author: { id: member.id, bot: false, username: "tester", discriminator: "0001", displayName: "User" },
        guild: {
            id: guildId,
            name: "Guild",
            iconURL: () => "https://x.example/icon.png",
            roles: { cache: { get: rid => guildRoles.find(r => r.id === rid), find: fn => guildRoles.find(fn) } },
            memberCount: 5
        },
        member,
        channel: {
            id: channelId,
            name: "general",
            isThread: () => thread,
            parentId,
            parent: parentId ? { id: parentId } : null,
        }
    }
}

// the handler fires one db.update without awaiting it: flush pending promises
async function flush() {
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
}

function makeHarness(dbOverrides = {}, toolOpts = {}, messageOptions = {}) {
    const db = createFakeDb(dbOverrides)
    const tools = makeTools(db, toolOpts)
    const maintenanceCalls = []
    const client = {
        db,
        monthlyMaintenance: async (guild, knownServer) => { maintenanceCalls.push({ guild, knownServer }) }
    }
    const member = makeMember({ roles: toolOpts.memberRoles || [] })
    const message = makeMessage({ member, ...messageOptions })
    return {
        client, message, db, tools, maintenanceCalls,
        run: async () => {
            levelUpSends = 0
            tools.calls.length = 0
            await NewMessage.run(client, message, tools)
            await flush()
        }
    }
}

// ---------------------------------------------------------------
// Behaviour tests
// ---------------------------------------------------------------
test("message flow: disabled server writes nothing", async () => {
    const h = makeHarness({ enabled: false })
    const before = deepClone(h.db.doc)
    await h.run()
    assert.deepEqual(h.db.doc, before)
    assert.equal(h.maintenanceCalls.length, 0)
})

test("message flow: first message grants xp and bumps counters", async () => {
    const h = makeHarness()
    await h.run()
    const user = h.db.doc.users.u1
    assert.equal(user.messages, 1)
    assert.equal(user.monthlyMessages, 1)
    assert.equal(user.dailyMessages, 1)
    assert.equal(user.monthlyMessagesMax, 1)
    assert.equal(user.dailyMessagesMax, 1)
    assert.equal(user.xp, 100) // rng() is stubbed to 100
    assert.equal(user.monthlyXP, 100)
    assert.equal(user.dailyXP, 100)
    assert.equal(user.cooldown, NOW + 60 * 1000)
    assert.equal(user.hidden, false)
})

test("message flow: minigame thread grants participation record", async () => {
    const h = makeHarness({}, {}, { channelId: "thread1", thread: true, parentId: "1552390158081331419" })
    await h.run()
    assert.equal(h.db.doc.users.u1.records["minigame_participation:1"], true)
})

test("message flow: messages outside minigame threads do not grant it", async () => {
    const h = makeHarness({}, {}, { channelId: "thread2", thread: true, parentId: "otro-canal" })
    await h.run()
    assert.equal(h.db.doc.users.u1.records?.["minigame_participation:1"], undefined)
})

test("message flow: maintenance receives period markers and the current user", async () => {
    const h = makeHarness({
        users: {
            u1: { xp: 10, cooldown: 0 },
            u2: { xp: 20, cooldown: 0 },
            u3: { xp: 30, cooldown: 0 }
        },
        info: { lastUpdate: 0, monthlyMessagesPeriod: "2026-09", monthlyTop: {} }
    })
    await h.run()
    assert.equal(h.maintenanceCalls.length, 1)
    const known = h.maintenanceCalls[0].knownServer
    // Maintenance revalidates the full document itself if a rollover is needed.
    assert.deepEqual(Object.keys(known.users), ["u1"])
    assert.equal(known.info.monthlyMessagesPeriod, "2026-09")
})

test("message flow: cooldown blocks xp on the second message", async () => {
    const h = makeHarness()
    await h.run()
    await h.run()
    const user = h.db.doc.users.u1
    assert.equal(user.messages, 2)
    assert.equal(user.monthlyMessages, 2)
    assert.equal(user.dailyMessages, 2)
    assert.equal(user.monthlyMessagesMax, 2)
    assert.equal(user.dailyMessagesMax, 2)
    assert.equal(user.xp, 100) // no extra xp inside the cooldown
    assert.equal(user.monthlyXP, 100)
    assert.equal(user.dailyXP, 100)
})

test("message flow: 0x ban role blocks xp but still counts the message", async () => {
    const h = makeHarness({}, { banRoleId: "r_ban", memberRoles: ["r_ban"] })
    await h.run()
    const user = h.db.doc.users.u1
    assert.equal(user.messages, 1)
    assert.equal(user.monthlyMessages, 1)
    assert.equal(user.dailyMessages, 1)
    assert.equal(user.xp || 0, 0)
    assert.equal(user.monthlyXP || 0, 0)
    assert.equal(user.dailyXP || 0, 0)
})

test("message flow: crossing a level sends the level-up message and syncs roles", async () => {
    const h = makeHarness({
        settings: {
            maxLevel: 10,
            gain: { min: 100, max: 100, time: 0 },
            curve: { "1": 100, "2": 0, "3": 0 },
            rounding: 1,
            rewardSyncing: { sync: "level", noManual: false, noWarning: false },
            levelUp: { enabled: true, embed: false, rewardRolesOnly: false, message: "xx", channel: "current", multiple: 1, multipleUntil: 20 },
            rewards: [{ id: "r_reward", level: 1 }]
        },
        users: { u1: { xp: 50, cooldown: 0 } }
    })
    await h.run()
    const user = h.db.doc.users.u1
    assert.equal(user.xp, 150)
    assert.equal(Tools.global.getLevel(50, h.db.doc.settings), 0)
    assert.equal(Tools.global.getLevel(150, h.db.doc.settings), 1)
    assert.equal(levelUpSends, 1)
    assert.ok(h.tools.calls.includes("sync"))
})

test("message flow: hidden user gets unhidden", async () => {
    const h = makeHarness({ users: { u1: { xp: 0, cooldown: 0, hidden: true } } })
    await h.run()
    assert.equal(h.db.doc.users.u1.hidden, false)
})

test("withAuthorLock serializes same-author work", async () => {
    const order = []
    const slow = async id => {
        order.push(`start-${id}`)
        await new Promise(r => setTimeout(r, 20))
        order.push(`end-${id}`)
        return id
    }
    const [a, b] = await Promise.all([
        NewMessage.withAuthorLock("g1", "u1", () => slow("a")),
        NewMessage.withAuthorLock("g1", "u1", () => slow("b")),
    ])
    assert.equal(a, "a")
    assert.equal(b, "b")
    assert.deepEqual(order, ["start-a", "end-a", "start-b", "end-b"])
})

test("withAuthorLock isolates different authors and guilds", async () => {
    const order = []
    const slow = async id => {
        order.push(`start-${id}`)
        await new Promise(r => setTimeout(r, 20))
        order.push(`end-${id}`)
    }
    await Promise.all([
        NewMessage.withAuthorLock("g1", "u1", () => slow("a")),
        NewMessage.withAuthorLock("g1", "u2", () => slow("b")),
        NewMessage.withAuthorLock("g2", "u1", () => slow("c")),
    ])
    assert.deepEqual(order.slice(0, 3), ["start-a", "start-b", "start-c"])
})

test("withAuthorLock serializes a burst queued while one is in flight", async () => {
    // Ráfaga: 7 mensajes del mismo autor llegan mientras el primero sigue en
    // marcha. Todos deben correr en serie, no todos juntos al liberarse el
    // primero (ese desbordamiento anunciaba el mismo level-up X veces, una
    // por mensaje, porque todos leían el XP antes de los $inc de los demás).
    const order = []
    const slow = async id => {
        order.push(`start-${id}`)
        await new Promise(r => setTimeout(r, 5))
        order.push(`end-${id}`)
        return id
    }
    const jobs = []
    for (let i = 1; i <= 7; i++) jobs.push(NewMessage.withAuthorLock("g1", "u1", () => slow(i)))
    await Promise.all(jobs)
    // nunca hay solapamiento: todo start va tras su end anterior
    for (let i = 0; i < order.length; i += 2) {
        assert.equal(order[i], `start-${(i / 2) + 1}`)
        assert.equal(order[i + 1], `end-${(i / 2) + 1}`)
    }
    assert.deepEqual(order, [...Array(7)].flatMap((_, i) => [`start-${i + 1}`, `end-${i + 1}`]))
})

test("withAuthorLock releases after failure", async () => {
    await assert.rejects(NewMessage.withAuthorLock("g1", "u9", async () => { throw new Error("x") }))
    const ok = await NewMessage.withAuthorLock("g1", "u9", async () => "fine")
    assert.equal(ok, "fine")
})

test('XP skips Nova lookups and duplicate calendar events after the permanent record was earned', async () => {
    const ia = require('../config/records').CHANNELS.iaBotId
    for (const mention of [true, false]) {
        const h = makeHarness({ users: { u1: { xp: 0, cooldown: NOW + 1000, records: { 'talk_to:1': true } } } })
        const events = []
        h.client.emit = (name, data) => { if (name === 'christmasRecord') events.push(data.type) }
        h.client.christmasNovaActive = () => true
        if (mention) h.message.mentions = { users: new Map([[ia, { id: ia }]]) }
        else {
            h.message.reference = { messageId: 'ref' }
            h.message.channel.messages = { fetch: async () => { throw Error('unnecessary lookup') } }
        }
        await h.run()
        assert.deepEqual(events, [])
        assert.equal(h.db.doc.users.u1.xp, 0)
    }
})

test('current periods reuse the settings snapshot without loading all members', async () => {
    const h = makeHarness({ users: { u1: { xp: 0, cooldown: NOW + 100000 } } })
    let reads = 0
    const fetch = h.db.fetch
    h.db.fetch = (...args) => { reads++; return fetch(...args) }
    h.client.monthlyMaintenance = async () => ({ dailyReset: false, monthlyReset: false })
    await h.run()
    assert.equal(reads, 1)
    assert.equal(h.db.doc.users.u1.xp, 0)
    assert.equal(h.db.doc.users.u1.messages, 1)
})

test('Nova reply checks share one Discord request, including in-flight requests', async () => {
    const tracker = require('../classes/RecordTracker')
    const ia = require('../config/records').CHANNELS.iaBotId
    let calls = 0, release
    const gate = new Promise(resolve => { release = resolve })
    const message = { author: { bot: false }, reference: { messageId: 'ref' }, channel: { messages: {
        fetch: async () => { calls++; await gate; return { author: { id: ia } } },
    } } }
    const a = tracker.resolveTalkToIA(message, ia)
    const b = tracker.resolveTalkToIA(message, ia)
    release()
    assert.deepEqual(await Promise.all([a, b]), [true, true])
    assert.equal(calls, 1)
    assert.equal(await tracker.resolveTalkToIA(message, ia), true)
    assert.equal(calls, 1)
})

test('slow record notifications do not hold the author XP lock', async () => {
    const tracker = require('../classes/RecordTracker')
    const ia = require('../config/records').CHANNELS.iaBotId
    const grant = tracker.grantRecord, send = tracker.sendBatchedUnlocks
    let release, started = false, done = false, run
    const gate = new Promise(resolve => { release = resolve })
    try {
        tracker.grantRecord = async () => ({ recordId: 'talk_to' })
        tracker.sendBatchedUnlocks = async () => { started = true; await gate }
        const h = makeHarness()
        h.message.mentions = { users: new Map([[ia, { id: ia }]]) }
        run = h.run().then(() => { done = true })
        await flush()
        await flush()
        assert.equal(started, true)
        assert.equal(done, true)
        assert.equal(h.db.doc.users.u1.xp, 100)
    } finally {
        release()
        if (run) await run
        tracker.grantRecord = grant
        tracker.sendBatchedUnlocks = send
    }
})

function makeCountingHarness(countingSent = 10) {
    const channelId = require('../config/records').CHANNELS.countingChannelId
    const h = makeHarness({ users: {
        u1: { xp: 1000, countingSent, cooldown: NOW + 100000, records: { 'counting:10': true } },
        u2: { xp: 2000, countingSent, records: { 'counting:10': true } },
    } }, {}, { channelId })
    h.client.user = { id: 'our-bot' }
    h.history = [{ id: '100', content: '100', author: { id: 'u2', bot: false } }]
    h.replies = []
    h.message.id = '101'
    h.message.content = '101'
    h.history.push({ ...h.message })
    h.message.channel.messages = { fetch: async ({ before, limit }) => new Map(h.history
        .filter(message => BigInt(message.id) < BigInt(before))
        .sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)))
        .slice(0, limit).map(message => [message.id, message])) }
    h.message.reply = async payload => {
        h.replies.push({ messageId: h.message.id, ...payload })
        h.history.push({ id: String(BigInt(h.message.id) + 1n), ...payload,
            author: { id: h.client.user.id, bot: true }, reference: { messageId: h.message.id } })
    }
    return h
}

test('Counting: un número válido que adelanta responde con ambos @ y ping solo al autor', async () => {
    const h = makeCountingHarness()
    await h.run()
    assert.equal(h.db.doc.users.u1.countingSent, 11)
    assert.equal(h.replies.length, 1)
    assert.equal(h.replies[0].messageId, '101')
    assert.equal(h.replies[0].content, '<@u1> ha adelantado a <@u2> en Counting y se coloca en el **puesto #1**, con **11 números válidos**.')
    assert.deepEqual(h.replies[0].allowedMentions, { parse: [], users: ['u1'], roles: [], repliedUser: false })
    assert.equal(h.db.doc.users.u1.xp, 1000, 'también funciona con el XP en cooldown')
})

test('Counting: el aviso no impide contar el siguiente número ni repite el cruce', async () => {
    const h = makeCountingHarness()
    await h.run()
    h.message.id = '103'
    h.message.content = '102'
    h.history.push({ ...h.message })
    await h.run()
    assert.equal(h.db.doc.users.u1.countingSent, 12)
    assert.equal(h.replies.length, 1)
})

test('Counting: solo anuncia desde el décimo número válido', async () => {
    for (const [previous, expected] of [[8, 0], [9, 1]]) {
        const h = makeCountingHarness(previous)
        await h.run()
        assert.equal(h.db.doc.users.u1.countingSent, previous + 1)
        assert.equal(h.replies.length, expected)
    }
})

test('Counting: texto y números incorrectos no incrementan ni anuncian', async () => {
    for (const content of ['103', '101abc', 'hola']) {
        const h = makeCountingHarness()
        h.message.content = content
        await h.run()
        assert.equal(h.db.doc.users.u1.countingSent, 10)
        assert.deepEqual(h.replies, [])
    }
})

test('Counting: sin mejora de puesto no anuncia', async () => {
    const h = makeCountingHarness()
    h.db.doc.users.u2.countingSent = 20
    await h.run()
    assert.equal(h.db.doc.users.u1.countingSent, 11)
    assert.deepEqual(h.replies, [])
})

test('Counting: un fallo de envío conserva el progreso', async () => {
    const h = makeCountingHarness()
    h.message.reply = async () => { throw Error('sin permisos') }
    await h.run()
    assert.equal(h.db.doc.users.u1.countingSent, 11)
    assert.equal(h.db.doc.users.u1.messages, 1)
})

test('Counting: un fallo al guardar no anuncia el adelantamiento', async () => {
    const h = makeCountingHarness()
    const update = h.db.update
    h.db.update = (id, data, options) => data.$inc?.['users.u1.countingSent']
        ? { exec: async () => { throw Error('offline') } }
        : update(id, data, options)
    await h.run()
    assert.equal(h.db.doc.users.u1.countingSent, 10)
    assert.deepEqual(h.replies, [])
})

test('Counting: un envío lento no retiene el candado del autor', async () => {
    const h = makeCountingHarness()
    let release, started = false, done = false
    const gate = new Promise(resolve => { release = resolve })
    h.message.reply = async () => { started = true; await gate }
    const run = h.run().then(() => { done = true })
    try {
        await flush()
        await flush()
        assert.equal(started, true)
        assert.equal(done, true)
        assert.equal(h.db.doc.users.u1.countingSent, 11)
    } finally {
        release()
        await run
    }
})
