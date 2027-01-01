const { test } = require('node:test')
const assert = require('node:assert/strict')
const { findPrevious } = require('../classes/CountingMessages.js')
const { isCountingMessage } = require('../classes/RecordTracker.js')

const number = { id: '10', content: '100', author: { id: 'player', bot: false } }
const notice = id => ({
    id: String(id), author: { id: 'our-bot', bot: true }, reference: { messageId: '10' },
    content: '<@1> ha adelantado a <@2> en Counting y se coloca en el **puesto #1**, con **11 números válidos**.',
})

function setup(history) {
    const calls = []
    const message = { id: '100', channelId: 'counting', content: '101', author: { bot: false },
        channel: { messages: { fetch: async options => {
            calls.push(options)
            return new Map(history.filter(m => BigInt(m.id) < BigInt(options.before))
                .sort((a, b) => Number(BigInt(b.id) - BigInt(a.id)))
                .slice(0, options.limit).map(m => [m.id, m]))
        } } } }
    return { message, calls }
}

test('Counting: salta los avisos propios y conserva el último número real', async () => {
    const { message } = setup([number, notice(11), notice(12)])
    const previous = await findPrevious(message, 'our-bot')
    assert.equal(previous, number)
    assert.equal(isCountingMessage(message, 'counting', previous), true)
})

test('Counting: busca más allá de una página de avisos propios', async () => {
    const { message, calls } = setup([number, ...Array.from({ length: 12 }, (_, i) => notice(11 + i))])
    assert.equal(await findPrevious(message, 'our-bot'), number)
    assert.deepEqual(calls, [{ limit: 10, before: '100' }, { limit: 10, before: '13' }])
})

test('Counting: no salta texto de usuarios, mensajes ajenos ni otros mensajes propios', async () => {
    const blockers = [
        { id: '11', content: 'hola', author: { id: 'player', bot: false } },
        { ...notice(11), author: { id: 'other-bot', bot: true } },
        { ...notice(11), reference: null },
        { ...notice(11), content: 'Aviso distinto del bot' },
    ]
    for (const blocker of blockers) {
        const { message } = setup([number, blocker, notice(12)])
        const previous = await findPrevious(message, 'our-bot')
        assert.equal(previous, blocker)
        assert.equal(isCountingMessage(message, 'counting', previous), false)
    }
})

test('Counting: un número incorrecto sigue invalidando la secuencia tras un aviso', async () => {
    const wrong = { ...number, id: '11', content: '999' }
    const { message } = setup([number, wrong, notice(12)])
    assert.equal(await findPrevious(message, 'our-bot'), wrong)
    assert.equal(isCountingMessage(message, 'counting', wrong), false)
})

test('Counting: si no hay historial no inventa un número previo', async () => {
    const { message } = setup([notice(11)])
    assert.equal(await findPrevious(message, 'our-bot'), null)
})
