// Same events as records, with a separate 18:00–18:00 counter. Only IDs
// are retained. The permanent records and their midnight rollover are untouched.
const messages = n => ({ type: 'messages', goal: n, label: `Envía ${n} mensajes que den XP` })
const reactions = n => ({ type: 'reactions', goal: n, label: `Reacciona a ${n} mensajes distintos de otros miembros` })
const channels = { type: 'channels', goal: 2, label: 'Envía mensajes que den XP en 2 canales distintos' }
const missions = [
    messages(3), reactions(3), messages(5), channels, reactions(4), messages(8), channels,
    messages(5), reactions(3), messages(6), channels, reactions(4), messages(8), messages(3),
]
const key = (day, user) => 'mission:' + day.id + ':' + user

async function track(client, cfg, event) {
    const Calendar = require('./ChristmasCalendar')
    if (!cfg.enabled || event.guild !== Calendar.guild || !event.user || !event.id) return
    const day = Calendar.current(cfg, event.at)
    if (!day || event.type !== day.mission.type) return
    const store = Calendar.ledger(client)
    const _id = key(day, event.user)
    // Pipeline updates stay atomic under concurrent reactions. Cap growth at the goal.
    const distinct = { $setUnion: [{ $ifNull: ['$ids', []] }, [String(event.id)]] }
    const update = [{ $set: { ids: { $slice: [distinct, day.mission.goal] } } }]
    try {
        await store.updateOne({ _id }, update, { upsert: true })
    } catch (e) {
        if (e.code !== 11000) throw e
        await store.updateOne({ _id }, update)
    }
}

function listen(client, cfg) {
    const save = event => track(client, cfg, event).catch(e => console.error('[navidad] Progreso', e.message))
    client.on('christmasXpMessage', msg => {
        if (msg.author.bot || msg.webhookId || /^[,./!]/.test(msg.content?.trim())) return
        const base = { guild: msg.guild.id, user: msg.author.id, at: msg.createdTimestamp }
        save({ ...base, type: 'messages', id: msg.id })
        save({ ...base, type: 'channels', id: msg.channelId })
    })
    client.on('christmasReaction', (msg, user, at) => {
        const author = msg.author
        if (!author || author.bot || user.bot || author.id === user.id || msg.webhookId) return
        save({ guild: msg.guild.id, user: user.id, at, type: 'reactions', id: msg.id })
    })
}
module.exports = { missions, key, track, listen }
