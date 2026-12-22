const { test } = require('node:test')
const assert = require('node:assert/strict')
const Store = require('../classes/DropStoreRewards')

function fixture(overrides = {}) {
    const state = { roles: new Set(), bank: 0, cash: 100, inventory: new Map(), log: [] }
    const item = { id: 'vip', name: 'VIP', price: '500', is_inventory: false,
        requirements: [{ type: 1, match_type: 3, ids: ['vip-role'], trigger_flags: 1 }],
        actions: [{ type: 2, ids: ['vip-role'], trigger_flags: 1 }], ...overrides }
    const deps = {
        getItem: async () => item,
        getMember: async () => ({ roles: [...state.roles], allowedRoles: ['vip-role', 'old-role'], roleNames: { 'vip-role': 'VIP' } }),
        getBalance: async () => state.bank + state.cash,
        getCash: async () => state.cash,
        getInventory: async (g, u, id) => state.inventory.get(id) || 0,
        addCoins: async (g, u, n) => { state.bank += n; state.log.push(['bank', n]) },
        addCash: async (g, u, n) => { state.cash += n; state.log.push(['cash', n]) },
        grantRole: async (c, g, u, id) => { state.roles.add(id); state.log.push(['role', id]) },
        revokeRole: async (c, g, u, id) => { state.roles.delete(id); state.log.push(['unrole', id]) },
        addItem: async (g, u, id, n) => { state.inventory.set(id, (state.inventory.get(id) || 0) + n); state.log.push(['item', id, n]) },
        removeItem: async (g, u, id, n) => { state.inventory.set(id, state.inventory.get(id) - n); state.log.push(['unitem', id, n]) },
    }
    const options = { client: {}, guildId: 'guild', userId: 'user', code: 'ABC234', actorId: 'staff', reward: { id: 'vip', qty: 2 }, deps }
    return { state, item, deps, options, deliver: () => Store.deliver(options) }
}

test('a direct role reward grants its role without sending the store item to inventory', async () => {
    const f = fixture()
    const delivery = await f.deliver()
    assert.deepEqual(f.state.log, [['role', 'vip-role']])
    assert.equal(delivery.receipt.kind, 'actions')
    assert.deepEqual(delivery.receipt.details, ['Rol recibido: VIP'])
    await delivery.revert()
    assert.equal(f.state.roles.has('vip-role'), false)
})

test('an unmet role requirement pays price times units, explains it and never grants the role', async () => {
    const f = fixture()
    f.state.roles.add('vip-role')
    const { receipt, revert } = await f.deliver()
    assert.deepEqual(f.state.log, [['bank', 1000]])
    assert.equal(receipt.kind, 'coins')
    assert.equal(receipt.coins, 1000)
    assert.match(receipt.reason, /no tener ninguno de los roles/)
    await revert()
    assert.equal(f.state.bank, 0)
    assert.equal(f.state.roles.has('vip-role'), true)
})

test('inventory rewards keep their original delivery, without executing store actions or replacing them with money', async () => {
    const f = fixture({ is_inventory: true })
    f.state.roles.add('vip-role')
    const delivery = await f.deliver()
    assert.deepEqual(f.state.log, [['item', 'vip', 2]])
    assert.equal(delivery.receipt.kind, 'inventory')
})

test('all/any/none conditions respect roles and required item quantities', async () => {
    for (const type of [1, 3]) for (const [match_type, passed] of [[1, false], [2, true], [3, false]]) {
        const f = fixture({ requirements: [{ type, match_type, ids: ['a', 'b'], quantities: { a: 2, b: 3 }, trigger_flags: 1 }] })
        f.state.roles.add('a')
        f.state.inventory.set('a', 2)
        f.state.inventory.set('b', 2)
        assert.equal((await f.deliver()).receipt.kind, passed ? 'actions' : 'coins', `type=${type}, match=${match_type}`)
    }
})

test('balance restrictions use total wealth; API failures preserve the claim rather than paying a fallback', async () => {
    const f = fixture({ requirements: [{ type: 2, balance: 200, trigger_flags: 1 }] })
    const plan = await Store.prepare(f.options)
    f.state.bank += 1000
    assert.equal((await plan()).receipt.kind, 'coins', 'requirements use the balance before pack rewards')
    f.deps.getBalance = async () => { throw new Error('boat-503') }
    f.state.log.length = 0
    await assert.rejects(f.deliver(), /boat-503/)
    assert.deepEqual(f.state.log, [])
})

test('a later action failure undoes only newly granted roles, leaving existing roles intact', async () => {
    const f = fixture({ requirements: [], actions: [
        { type: 2, ids: ['old-role', 'vip-role'], trigger_flags: 1 },
        { type: 6, ids: ['item'], trigger_flags: 1 },
    ] })
    f.state.roles.add('old-role')
    f.deps.addItem = async () => { throw new Error('boat-500') }
    await assert.rejects(f.deliver(), /boat-500/)
    assert.deepEqual([...f.state.roles], ['old-role'])
    assert.deepEqual(f.state.log, [['role', 'vip-role'], ['unrole', 'vip-role']])
})

test('use-only actions are not executed, and direct cash/item actions respect quantities', async () => {
    const f = fixture({ requirements: [], actions: [
        { type: 2, ids: ['vip-role'], trigger_flags: 2 },
        { type: 4, balance: 20, trigger_flags: 1 },
        { type: 6, ids: ['token'], quantities: { token: 3 }, trigger_flags: 1 },
        { type: 5, balance: 10, trigger_flags: 1 },
        { type: 7, ids: ['token'], quantities: { token: 2 }, trigger_flags: 1 },
    ] })
    const delivery = await f.deliver()
    assert.equal(f.state.cash, 120)
    assert.equal(f.state.inventory.get('token'), 2)
    assert.equal(f.state.roles.size, 0)
    await delivery.revert()
    assert.equal(f.state.cash, 100)
    assert.equal(f.state.inventory.get('token'), 0)
})

test('unsafe roles and unsupported timed/random actions never become permanent role grants', async () => {
    const f = fixture()
    f.deps.getMember = async () => ({ roles: [], allowedRoles: [], roleNames: {} })
    await assert.rejects(f.deliver(), /role-unsafe/)
    assert.deepEqual(f.state.log, [])
    f.item.actions[0].duration = 3600
    await assert.rejects(f.deliver(), { code: 'item-unavailable' })
    delete f.item.actions[0].duration
    f.item.outcome_pools = [{ trigger_flags: 1 }]
    await assert.rejects(f.deliver(), { code: 'item-unavailable' })
})

const { renderDropRewards } = require('../app/drop-rewards')

test('saved compensation survives refresh and never injects store text or raw markup', () => {
    const drop = { kind: 'item', itemId: 'vip', itemName: 'VIP', amount: 1,
        claimReceipts: { user: [{ itemId: 'vip', name: '<img src=x>', kind: 'coins', coins: 500,
            reasonCode: 'excluded-role', relatedRole: '<VIP>', reason: 'internal requirement details' }] } }
    const html = renderDropRewards(drop, 'user')
    assert.match(html, /500 monedas/)
    assert.match(html, /&lt;img src=x&gt;/)
    assert.match(html, /ya tenías &lt;VIP&gt;/)
    assert.doesNotMatch(html, /<img src=x|internal requirement|inventario/)
    assert.equal(renderDropRewards(JSON.parse(JSON.stringify(drop)), 'user'), html)
    assert.doesNotMatch(renderDropRewards(drop, null), /Compensaciones|500 monedas/)
})

test('old receipts get a neutral explanation, even after the price changes', () => {
    const drop = { kind: 'bundle', prizes: { items: [{ id: 'snow', price: 50000, qty: 1 }] },
        claimReceipts: { user: [{ itemId: 'snow', kind: 'coins', coins: 10000, name: 'Distintivo Invernal', reason: 'requisitos internos' }] } }
    const html = renderDropRewards(drop, 'user')
    assert.match(html, /10\.000 monedas/)
    assert.match(html, /En lugar de Distintivo Invernal/)
    assert.doesNotMatch(html, /requisitos internos|50\.000|Ya tenías/)
})

test('compensations are separate, with a bank total and the actual role that blocked delivery', async () => {
    const f = fixture({ requirements: [{ type: 1, match_type: 3, ids: ['vip-role', 'old-role'] }] })
    f.state.roles.add('old-role')
    f.deps.getMember = async () => ({ roles: ['old-role'], roleNames: { 'old-role': 'Rey' } })
    const { receipt } = await f.deliver()
    assert.equal(receipt.reasonCode, 'excluded-role')
    const drop = { kind: 'bundle', prizes: { coins: 75000, items: [{ id: 'vip' }, { id: 'snow' }] },
        claimReceipts: { me: [receipt, { itemId: 'snow', name: 'Copo', kind: 'coins', coins: 10000, reasonCode: 'owned-role' }] } }
    const html = renderDropRewards(drop, 'me')
    assert.match(html, /Recompensas.*Compensaciones.*ya tenías Rey.*Ya tenías el rol Copo.*86\.000 monedas/)
    assert.doesNotMatch(renderDropRewards(drop, 'other'), /Compensaciones|86\.000|Rey/)
})

test('reward icons cover XP, coins, Discord, Unicode and unknown data', async () => {
    const f = fixture({ is_inventory: true, emoji_id: '123456789012345678' })
    const { receipt } = await f.deliver()
    const drop = { kind: 'bundle', prizes: { xp: 500, coins: 200, items: [
        { id: 'vip' }, { id: 'elf', emoji: '🧝', name: '🧝 Elfo' }, { id: 'bad', emoji: '"><script>' },
    ] }, claimReceipts: { me: [receipt] } }
    const html = renderDropRewards(drop, 'me')
    assert.match(html, /icons\/xp.png/)
    assert.match(html, /icons\/drop-coin.png/)
    assert.match(html, /cdn.discordapp.com\/emojis\/123456789012345678.png/)
    assert.equal(html.split('🧝').length, 2)
    assert.match(html, /📦/)
    assert.doesNotMatch(html, /<script>|Compensaciones/)
    assert.equal(Store.storeEmoji({ emoji_id: 'broken', emoji_unicode: '❄️' }), '❄️')
})

test('a repeated role without exclusions never displays a payment that did not happen', async () => {
    const f = fixture({ requirements: [] })
    f.state.roles.add('vip-role')
    const { receipt } = await f.deliver()
    const html = renderDropRewards({ kind: 'item', itemId: 'vip', amount: 1, claimReceipts: { me: [receipt] } }, 'me')
    assert.match(html, /Ya tenías este rol/)
    assert.doesNotMatch(html, /monedas|Rol recibido/)
    assert.equal(f.state.bank, 0)
})

test('custom Discord emoji IDs use the native menu field, never markup in the label', () => {
    const command = require('../commands/slash/drops')
    const item = { id: 'ice', name: 'Hielo', emoji: Store.storeEmoji({ emoji_id: '123456789012345678' }) }
    const panel = command.buildPickContainer('item', { tools: { commafy: String }, boat: true, storeItems: [item] })
    const menu = panel.toJSON().components.flatMap(c => c.components || []).find(c => c.custom_id === 'wizmk:item')
    assert.equal(menu.options[0].label, 'Hielo')
    assert.equal(menu.options[0].emoji.id, '123456789012345678')
})
