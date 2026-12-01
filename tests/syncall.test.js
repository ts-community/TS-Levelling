const { test } = require("node:test")
const assert = require("node:assert/strict")
const { PermissionFlagsBits } = require("discord.js")
const Tools = require("../classes/Tools.js")
const command = require("../commands/slash/syncall.js")

function fixture({ admin = true, failMember = null } = {}) {
    const calls = { warnings: [], replies: [], updates: [] }
    const role = { id: "reward", level: 2 }
    const guild = {
        id: "guild",
        roles: { cache: [role] },
        members: {
            me: { permissions: { has: () => true } },
            fetch: async () => new Map([
                ["old-role", makeMember("old-role", [role])],
                ["new-role", makeMember("new-role", [])],
                ["no-xp", makeMember("no-xp", [])],
            ]),
        },
    }

    function makeMember(id, currentRoles) {
        return {
            id,
            user: { bot: false },
            guild,
            roles: {
                cache: currentRoles,
                set: async ids => {
                    if (id === failMember) throw new Error("role hierarchy")
                    calls.updatedRoles = calls.updatedRoles || {}
                    calls.updatedRoles[id] = ids
                },
            },
        }
    }

    const db = {
        settings: {
            curve: { 1: 0, 2: 0, 3: 0.5 },
            maxLevel: 10,
            rounding: 1,
            rewards: [role],
        },
        users: {
            "old-role": { xp: 5 },
            "new-role": { xp: 8 },
        },
    }
    const interaction = {
        guild,
        memberPermissions: { has: permission => admin && permission === PermissionFlagsBits.Administrator },
        reply: async payload => calls.replies.push({ method: "reply", payload }),
        deferReply: async (...args) => calls.replies.push({ method: "defer", args }),
        editReply: async payload => calls.replies.push({ method: "edit", payload }),
    }
    const client = {
        db: {
            update: (guildId, update) => ({
                exec: async () => calls.updates.push({ guildId, update }),
            }),
        },
    }
    const tools = new Tools(client, interaction)
    tools.fetchAll = async () => db
    tools.warn = async message => calls.warnings.push(message)
    return { client, interaction, tools, calls }
}

test("syncall is restricted to administrators", async () => {
    const f = fixture({ admin: false })
    await command.run(f.client, f.interaction, f.tools)
    assert.equal(command.metadata.permission, "Administrator")
    assert.equal(f.calls.warnings.length, 0)
    assert.equal(f.calls.replies[0].method, "reply")
    assert.equal(f.calls.replies[0].payload.flags, undefined, "permission errors should also be public")
    assert.equal(f.calls.updates.length, 0)
})

test("syncall preserves the configured curve and syncs roles publicly", async () => {
    const f = fixture()
    await command.run(f.client, f.interaction, f.tools)

    assert.deepEqual(f.calls.updates, [])
    assert.equal(f.calls.replies[0].method, "defer")
    assert.equal(f.calls.replies[0].args.length, 0, "deferReply should not make the response ephemeral")
    assert.equal(f.calls.updatedRoles?.["old-role"], undefined, "roles must be evaluated using the existing 0.5 cubic coefficient")
    assert.deepEqual(f.calls.updatedRoles["new-role"], ["reward"])

    const finalReply = f.calls.replies.at(-1).payload
    assert.match(finalReply.content, /Curva usada: 0\.5x³/)
    assert.match(finalReply.content, /Actualizados: 1/)
    assert.match(finalReply.content, /Sin XP\/bots: 1/)
    assert.deepEqual(finalReply.allowedMentions, { parse: [] })
})

test("syncall reports per-member role failures and continues processing", async () => {
    const f = fixture({ failMember: "new-role" })
    await command.run(f.client, f.interaction, f.tools)

    const finalReply = f.calls.replies.at(-1).payload
    assert.match(finalReply.content, /terminada con errores/)
    assert.match(finalReply.content, /Fallidos: 1/)
    assert.match(finalReply.content, /new-role: role hierarchy/)
    assert.equal(f.calls.updatedRoles?.["new-role"], undefined)
})

test("syncall identifies the phase when loading server data fails", async () => {
    const f = fixture()
    f.tools.fetchAll = async () => {
        throw new Error("database unavailable")
    }

    await command.run(f.client, f.interaction, f.tools)

    const finalReply = f.calls.replies.at(-1).payload
    assert.match(finalReply.content, /al cargar los datos del servidor/)
    assert.match(finalReply.content, /Error: database unavailable/)
    assert.deepEqual(finalReply.allowedMentions, { parse: [] })
})
