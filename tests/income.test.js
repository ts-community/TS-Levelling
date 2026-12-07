const { test } = require("node:test")
const assert = require("node:assert/strict")
const { Collection, PermissionsBitField, PermissionFlagsBits } = require("discord.js")
const Drops = require("../classes/Drops.js")
const command = require("../commands/slash/income.js")
const config = require("../config.json")

const [ROLE_A, ROLE_B, ROLE_C] = config.incomeRoleIds
const [EVENT_A, EVENT_B] = config.eventRoleIds

function fakeMember(id, roles = [], bot = false) {
    const added = []
    const removed = []
    const member = {
        id,
        user: { id, bot },
        added,
        removed,
        roles: {
            cache: { has: roleId => roles.includes(roleId) },
            add: async list => {
                const ids = [].concat(list)
                added.push(...ids)
                for (const roleId of ids) if (!roles.includes(roleId)) roles.push(roleId)
            },
            remove: async list => {
                const ids = [].concat(list)
                removed.push(...ids)
                for (const roleId of ids) {
                    const index = roles.indexOf(roleId)
                    if (index >= 0) roles.splice(index, 1)
                }
            },
        },
    }
    return member
}

function fakeInteraction(action, { admin = true, amount = null } = {}) {
    const replies = []
    const warnings = []
    const values = { subcommand: action, cantidad: amount }
    const int = {
        guild: {
            id: "guild-1",
            members: {
                list: async () => int.guild.members.cache,
                cache: new Collection(),
            },
        },
        user: { id: "admin-1" },
        memberPermissions: new PermissionsBitField(admin ? PermissionFlagsBits.Administrator : PermissionFlagsBits.ManageGuild),
        options: {
            getSubcommand: () => values.subcommand,
            getInteger: key => values[key],
        },
        deferReply: async payload => replies.push(payload),
        editReply: async payload => replies.push(payload),
    }
    return { int, replies, warnings }
}

function fakeTools(warnings) {
    return {
        commafy: n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, "."),
        fetchSettings: async () => ({}),
        warn: async text => warnings.push(text),
        createConfirmationButtons: async options => options,
    }
}

test("income metadata is administrator-only and exposes the three actions", () => {
    assert.equal(command.metadata.permission, "Administrator")
    assert.deepEqual(command.metadata.args.map(a => a.name), ["guardar", "cargar", "reiniciar"])
})

test("income rejects non-administrators before touching the API or DB", async () => {
    const { int, replies, warnings } = fakeInteraction("guardar", { admin: false })
    let called = false
    const original = Drops.fetchBoatLeaderboardAll
    Drops.fetchBoatLeaderboardAll = async () => { called = true; return [] }
    try {
        await command.run({ db: {} }, int, fakeTools(warnings))
    } finally {
        Drops.fetchBoatLeaderboardAll = original
    }
    assert.equal(called, false)
    assert.equal(replies.length, 0)
    assert.match(warnings[0], /Administrador/)
})

test("income guardar stores coins and income roles from the API and guild", async () => {
    const { int, replies, warnings } = fakeInteraction("guardar")
    int.guild.members.cache.set("1", fakeMember("1", [ROLE_A]))
    int.guild.members.cache.set("2", fakeMember("2"))
    int.guild.members.cache.set("3", fakeMember("3", [ROLE_B, ROLE_C]))
    int.guild.members.cache.set("4", fakeMember("4", [ROLE_A], true))

    const writes = []
    const client = { db: {
        fetch: () => ({ exec: async () => ({}) }),
        update: (guildId, update) => ({ exec: async () => writes.push({ guildId, update }) }),
    } }
    const original = Drops.fetchBoatLeaderboardAll
    const originalToken = process.env.UNBELIEVABOAT_TOKEN
    Drops.fetchBoatLeaderboardAll = async () => [
        { user_id: "1", total: 1234 },
        { user_id: "2", total: 50 },
        { user_id: "3", total: 0 },
        { user_id: "9", total: 999 },
    ]
    process.env.UNBELIEVABOAT_TOKEN = "test"
    try {
        await command.run(client, int, fakeTools(warnings))
    } finally {
        Drops.fetchBoatLeaderboardAll = original
        if (originalToken === undefined) delete process.env.UNBELIEVABOAT_TOKEN
        else process.env.UNBELIEVABOAT_TOKEN = originalToken
    }

    assert.equal(warnings.length, 0)
    assert.equal(replies[0], undefined, "public response (deferReply without flags)")
    assert.equal(writes.length, 1)
    const backup = writes[0].update.$set.incomeBackup
    assert.equal(backup.savedBy, "admin-1")
    assert.deepEqual(Object.keys(backup.users).sort(), ["1", "2", "3", "9"])
    assert.deepEqual(backup.users["1"], { coins: 1234, roles: [ROLE_A] })
    assert.deepEqual(backup.users["2"], { coins: 50, roles: [] })
    assert.deepEqual(backup.users["3"], { coins: 0, roles: [ROLE_B, ROLE_C] })
    assert.deepEqual(backup.users["9"], { coins: 999, roles: [] })
    assert.match(replies.at(-1).content, /Cuentas guardadas \(incluye ausentes\): \*\*4\*\*/)
    assert.match(replies.at(-1).content, /Con roles de income: \*\*2\*\*/)
})

test("income cargar restores income and removes economy event roles", async () => {
    const { int, warnings } = fakeInteraction("cargar")
    const christmasRoles = ["1578121089488261171", "1578123691718475887"]
    const unrelatedRole = "unrelated-role"
    const member1 = fakeMember("1", [EVENT_A, christmasRoles[0], unrelatedRole])
    const member2 = fakeMember("2", [EVENT_B, christmasRoles[1], unrelatedRole])
    const member3 = fakeMember("3")
    int.guild.members.cache.set("1", member1)
    int.guild.members.cache.set("2", member2)
    int.guild.members.cache.set("3", member3)

    const doc = {
        incomeBackup: {
            savedAt: Date.now(),
            users: {
                "1": { coins: 100, roles: [ROLE_A] },
                "3": { coins: 300, roles: [] },
            },
        },
    }
    const client = { db: { fetch: () => ({ exec: async () => doc }) } }
    const balances = []
    const originalSet = Drops.setBoatBalance
    const originalToken = process.env.UNBELIEVABOAT_TOKEN
    Drops.setBoatBalance = async (guildId, userId, amount) => { balances.push({ guildId, userId, amount }) }
    process.env.UNBELIEVABOAT_TOKEN = "test"
    try {
        const options = await command.run(client, int, fakeTools(warnings))
        const edits = []
        await options.onClick(true, { edit: async payload => edits.push(payload) })

        assert.deepEqual(member1.removed, [EVENT_A, christmasRoles[0]])
        assert.deepEqual(member2.removed, [EVENT_B, christmasRoles[1]])
        assert.equal(member1.roles.cache.has(unrelatedRole), true)
        assert.equal(member2.roles.cache.has(unrelatedRole), true)
        assert.deepEqual(member1.added, [ROLE_A])
        assert.deepEqual(member3.added, [])
        assert.deepEqual(balances.map(x => x.userId).sort(), ["1", "3"])
        assert.match(edits.at(-1).content, /Roles de evento quitados: \*\*2\*\*/)
        assert.match(edits.at(-1).content, /Roles de income actualizados: \*\*1\*\*/)
    } finally {
        Drops.setBoatBalance = originalSet
        if (originalToken === undefined) delete process.env.UNBELIEVABOAT_TOKEN
        else process.env.UNBELIEVABOAT_TOKEN = originalToken
    }
})

test("fetchBoatLeaderboardAll walks every page", async () => {
    const calls = []
    const fetchImpl = async url => {
        calls.push(url)
        const page = Number(new URL(url).searchParams.get("page"))
        return {
            ok: true,
            status: 200,
            json: async () => page === 1
                ? { users: [{ user_id: "1", total: 10 }, { user_id: "2", total: 20 }], total_pages: 2 }
                : { users: [{ user_id: "3", total: 30 }], total_pages: 2 },
        }
    }
    const original = process.env.UNBELIEVABOAT_TOKEN
    process.env.UNBELIEVABOAT_TOKEN = "test"
    try {
        const users = await Drops.fetchBoatLeaderboardAll("guild-1", { fetchImpl })
        assert.deepEqual(users.map(u => u.user_id), ["1", "2", "3"])
        assert.equal(calls.length, 2)
        assert.match(calls[0], /page=1/)
        assert.match(calls[1], /page=2/)
    } finally {
        if (original === undefined) delete process.env.UNBELIEVABOAT_TOKEN
        else process.env.UNBELIEVABOAT_TOKEN = original
    }
})

test("setBoatBalance PUTs the exact total into the bank", async () => {
    const requests = []
    const fetchImpl = async (url, options) => {
        requests.push({ url, options })
        return { ok: true, status: 200, json: async () => ({ total: 5000 }) }
    }
    const original = process.env.UNBELIEVABOAT_TOKEN
    process.env.UNBELIEVABOAT_TOKEN = "test"
    try {
        await Drops.setBoatBalance("guild-1", "user-1", 5000, "Reinicio income", fetchImpl)
    } finally {
        if (original === undefined) delete process.env.UNBELIEVABOAT_TOKEN
        else process.env.UNBELIEVABOAT_TOKEN = original
    }
    assert.equal(requests.length, 1)
    assert.equal(requests[0].options.method, "PUT")
    assert.match(requests[0].url, /guilds\/guild-1\/users\/user-1$/)
    assert.deepEqual(JSON.parse(requests[0].options.body), { cash: 0, bank: 5000, reason: "Reinicio income" })
})

// Los dobles de API evitan tocar Discord, Boat o la base de datos real.
async function withBoatMocks(run) {
    const original = {
        token: process.env.UNBELIEVABOAT_TOKEN,
        fetch: Drops.fetchBoatLeaderboardAll,
        set: Drops.setBoatBalance,
    }
    process.env.UNBELIEVABOAT_TOKEN = "test"
    const balances = []
    Drops.fetchBoatLeaderboardAll = async () => [{ user_id: "9", total: 999 }]
    Drops.setBoatBalance = async (guildId, userId, amount) => balances.push({ guildId, userId, amount })
    try {
        await run(balances)
    } finally {
        Drops.fetchBoatLeaderboardAll = original.fetch
        Drops.setBoatBalance = original.set
        if (original.token === undefined) delete process.env.UNBELIEVABOAT_TOKEN
        else process.env.UNBELIEVABOAT_TOKEN = original.token
    }
}

function backupClient(initial = {}) {
    const doc = initial
    const writes = []
    return {
        doc, writes,
        db: {
            fetch: () => ({ exec: async () => doc }),
            update: (guildId, update) => ({ exec: async () => {
                writes.push(update)
                Object.assign(doc, update.$set)
            } }),
        },
    }
}

for (const amount of [null, 123]) {
    test(`income reiniciar resets API accounts and removes income roles (amount=${amount})`, async () => withBoatMocks(async balances => {
        const { int, warnings } = fakeInteraction("reiniciar", { amount })
        const member = fakeMember("1", [ROLE_A, ROLE_B, EVENT_A, "unrelated-role"])
        int.guild.members.cache.set("1", member)
        const client = backupClient({ incomeBackup: { savedAt: 1, users: { "1": { coins: 321, roles: [ROLE_C] } } } })
        const before = JSON.stringify(client.doc)
        const confirmation = await command.run(client, int, fakeTools(warnings))
        assert.deepEqual(balances, [], "reset waits for confirmation")
        assert.deepEqual(member.removed, [])
        const edits = []
        await confirmation.onClick(true, { edit: async data => edits.push(data) })
        assert.deepEqual(balances, [{ guildId: "guild-1", userId: "9", amount: amount ?? 5000 }])
        assert.deepEqual(member.removed, [ROLE_A, ROLE_B])
        assert.equal(member.roles.cache.has(EVENT_A), true)
        assert.equal(member.roles.cache.has("unrelated-role"), true)
        assert.equal(JSON.stringify(client.doc), before, "reset preserves the backup")
        assert.match(edits.at(-1).content, /Reinicio completado/)
    }))
}

for (const action of ["guardar", "cargar", "reiniciar"]) {
    test(`income ${action} aborts before any write when member fetch is incomplete`, async () => withBoatMocks(async balances => {
        const { int, replies, warnings } = fakeInteraction(action)
        const member = fakeMember("1", [ROLE_A, EVENT_A])
        int.guild.members.cache.set("1", member)
        int.guild.members.list = async () => { throw new Error("Discord unavailable") }
        const client = backupClient(action === "cargar"
            ? { incomeBackup: { savedAt: 1, users: { "1": { coins: 123, roles: [ROLE_A] } } } }
            : {})
        const before = JSON.stringify(client.doc)
        const edits = []
        const confirmation = await command.run(client, int, fakeTools(warnings))
        if (action !== "guardar") await confirmation.onClick(true, { edit: async data => edits.push(data) })
        assert.equal(client.writes.length, 0)
        assert.equal(JSON.stringify(client.doc), before)
        assert.deepEqual(balances, [])
        assert.deepEqual(member.removed, [])
        assert.deepEqual(member.added, [])
        assert.match((action === "guardar" ? replies : edits).at(-1).content, /Operación cancelada sin modificar/)
    }))
}

test("income reads every member page over REST instead of the gateway", async () => withBoatMocks(async () => {
    const { int, replies, warnings } = fakeInteraction("guardar")
    const pageOne = new Collection()
    for (let i = 1; i <= 1000; i++) pageOne.set(String(i), fakeMember(String(i), [ROLE_A]))
    const pageTwo = new Collection()
    pageTwo.set("1001", fakeMember("1001", [ROLE_A]))
    const calls = []
    int.guild.members.list = async ({ limit, after }) => {
        calls.push({ limit, after })
        return after === "0" ? pageOne : pageTwo
    }
    const client = backupClient()
    await command.run(client, int, fakeTools(warnings))

    assert.deepEqual(calls, [{ limit: 1000, after: "0" }, { limit: 1000, after: "1000" }])
    assert.equal(Object.keys(client.doc.incomeBackup.users).length, 1001)
    assert.match(replies.at(-1).content, /Con roles de income: \*\*1\.001\*\*/)
}))

test("income guardar preserves an existing backup unless overwrite is confirmed", async () => withBoatMocks(async () => {
    const client = backupClient({ incomeBackup: { savedAt: 1, users: { "1": { coins: 123, roles: [ROLE_A] } } } })
    const first = fakeInteraction("guardar")
    const confirmation = await command.run(client, first.int, fakeTools(first.warnings))
    assert.equal(client.writes.length, 0)
    const edits = []
    await confirmation.onClick(false, { edit: async data => edits.push(data) })
    assert.equal(client.writes.length, 0)
    assert.equal(client.doc.incomeBackup.savedAt, 1)

    const second = fakeInteraction("guardar")
    const accepted = await command.run(client, second.int, fakeTools(second.warnings))
    await accepted.onClick(true, { edit: async data => edits.push(data) })
    assert.equal(client.writes.length, 1)
    assert.deepEqual(client.doc.incomeBackup.users["9"], { coins: 999, roles: [] })
}))

for (const action of ["guardar", "cargar"]) {
    test(`income ${action} rejects a confirmation for a superseded backup`, async () => withBoatMocks(async balances => {
        const client = backupClient({ incomeBackup: { savedAt: 1, users: { "9": { coins: 123, roles: [] } } } })
        const { int, warnings } = fakeInteraction(action)
        const confirmation = await command.run(client, int, fakeTools(warnings))
        client.doc.incomeBackup.savedAt = 2
        const edits = []
        await confirmation.onClick(true, { edit: async data => edits.push(data) })
        assert.equal(client.writes.length, 0)
        assert.deepEqual(balances, [])
        assert.match(edits.at(-1).content, /respaldo ha cambiado/)
    }))
}

test("income saves and restores balances of absent accounts", async () => withBoatMocks(async balances => {
    const client = backupClient()
    const save = fakeInteraction("guardar")
    await command.run(client, save.int, fakeTools(save.warnings))
    const restore = fakeInteraction("cargar")
    const confirmation = await command.run(client, restore.int, fakeTools(restore.warnings))
    await confirmation.onClick(true, { edit: async () => {} })
    assert.deepEqual(balances, [{ guildId: "guild-1", userId: "9", amount: 999 }])
}))

test("income blocks concurrent save, reset and restore and releases the lock on failure", async () => withBoatMocks(async balances => {
    const client = backupClient({ incomeBackup: { savedAt: 1, users: { "9": { coins: 123, roles: [] } } } })
    const reset = fakeInteraction("reiniciar")
    const resetConfirmation = await command.run(client, reset.int, fakeTools(reset.warnings))
    let unblock
    Drops.fetchBoatLeaderboardAll = () => new Promise(resolve => { unblock = resolve })
    const running = resetConfirmation.onClick(true, { edit: async () => {} })
    // Dejar que el reinicio entre en la lectura de Boat con el bloqueo activo.
    while (!unblock) await new Promise(resolve => setImmediate(resolve))
    try {
        for (const action of ["guardar", "cargar", "reiniciar"]) {
            const request = fakeInteraction(action)
            const confirmation = await command.run(client, request.int, fakeTools(request.warnings))
            const edits = []
            await confirmation.onClick(true, { edit: async data => edits.push(data) })
            assert.match(edits.at(-1).content, /operación \/income en curso/)
        }
        assert.equal(client.writes.length, 0)
        assert.deepEqual(balances, [])
    } finally {
        reset.int.guild.members.list = async () => { throw new Error("Discord unavailable") }
        unblock([])
        await running
    }
    Drops.fetchBoatLeaderboardAll = async () => []
    const retry = fakeInteraction("reiniciar")
    const confirmation = await command.run(client, retry.int, fakeTools(retry.warnings))
    const edits = []
    await confirmation.onClick(true, { edit: async data => edits.push(data) })
    assert.match(edits.at(-1).content, /Reinicio completado/)
}))
