const Calendar = require('./ChristmasCalendar')

const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js')
function buttons(day, claim = false) {
    const action = (id, label, style) => new ButtonBuilder().setStyle(style).setCustomId(`reyes26:${id}:${day.id}`).setLabel(label)
    const row = new ActionRowBuilder().addComponents(action('view', 'Ver mi misión', ButtonStyle.Primary))
    if (claim) row.addComponents(action('claim', 'Reclamar regalo', ButtonStyle.Success))
    return [row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel('Calendario').setURL(Calendar.base))]
}

function message(day) {
    const title = day.id === 1 ? 'Drop de Navidad' : day.id === 14 ? 'Regalo de Reyes' : 'Camino a Reyes'
    const reward = day.id === 1
        ? 'Las **30 primeras personas** en completar la misión y reclamar recibirán **75.000 monedas**, **Elfo Navideño** y **Distintivo Invernal**. Cada rol que ya tengáis se compensará con 10.000 monedas. Un rango superior también cuenta como Elfo.'
        : `Hoy podéis conseguir **${Calendar.fmt(day.coins)} monedas**. Hay un regalo para cada miembro.`
    return {
        content: `### 🎁 ${title} · ${day.date}\n${reward}\n\n🎯 **${day.mission.label}**.\n-# Disponible hasta <t:${day.close / 1000}:f>. Pulsa «Ver mi misión» para consultar tu progreso en privado.`,
        components: buttons(day), allowedMentions: { parse: [] }, flags: MessageFlags.SuppressEmbeds,
        nonce: 'navidad2026-' + day.id, enforceNonce: true,
    }
}

async function interact(client, int, cfg = Calendar.settings(), deps = {}) {
    try {
        await int.deferReply({ flags: MessageFlags.Ephemeral })
        const [, action, id] = int.customId.split(':')
        const now = deps.now || Date.now
        const day = Calendar.current(cfg, now())
        if (!cfg.enabled || int.guildId !== Calendar.guild || !day || String(day.id) !== id) {
            return await int.editReply('Esta misión no está activa. Consulta el calendario para ver la de hoy.')
        }
        const user = int.user.id
        const result = action === 'claim' ? await Calendar.claim(client, cfg, day.id, user, deps) : null
        const today = (await Calendar.state(client, cfg, user, now())).days[day.id - 1]
        const ready = today.progress >= day.mission.goal
        const note = today.receipt ? `✅ Regalo reclamado · **${Calendar.fmt(today.receipt.coins)} monedas** en tu banco`
                + (today.receipt.roles?.length ? ' · ' + today.receipt.roles.join(' y ') : '')
            : today.status === 'soldout' ? 'Se han agotado las 30 plazas. Mañana habrá regalo para todos.'
            : today.status === 'pending' || result === 'pending' ? 'Ingreso en revisión. El equipo puede comprobarlo sin repetir el pago.'
            : result && result !== 'mission' ? 'No se ha podido confirmar la entrega. Comprueba el calendario.'
            : ready ? '¡Misión completada! Ya puedes reclamar tu regalo.' : 'Vuelve a pulsar «Ver mi misión» para actualizar.'
        const left = today.left && !today.receipt ? ` · Quedan ${today.left} de 30` : ''
        await int.editReply({
            content: `### 🎯 Día ${day.id} · ${day.date}\n${day.mission.label} · **${today.progress}/${day.mission.goal}**${left}\n${note}`,
            components: buttons(day, ready && today.status === 'available' && !result),
            allowedMentions: { parse: [] },
        })
    } catch (e) {
        console.error('[navidad] Botón', e.message)
        if (int.deferred) await int.editReply('No se ha podido consultar el regalo. Revisa el calendario.').catch(() => {})
    }
}

async function tick(client, cfg, now = Date.now()) {
    const day = Calendar.current(cfg, now)
    if (!cfg.enabled || !day || !client.guilds.cache.has(Calendar.guild) || !require('./Drops').boatEnabled()) return
    const collection = Calendar.ledger(client)
    const key = 'notice:' + day.id
    if (await collection.findOne({ _id: key })) return
    if (day.id === 1) {
        const opening = await Calendar.ensureOpening(client, cfg, now)
        if (!opening || opening.drop.claims.length >= 30) return
    }
    if (!cfg.notify || now - day.open >= 3600000) return
    const channel = await client.channels.fetch(cfg.channel)
    if (channel?.guildId !== Calendar.guild || !channel.isSendable()) throw Error('Canal de avisos de Navidad no válido')
    try {
        await collection.insertOne({ _id: key, at: new Date(now), channel: cfg.channel, status: 'pending' })
    } catch (e) {
        if (e.code === 11000) return
        throw e
    }
    try {
        const sent = await channel.send(message(day))
        await collection.updateOne({ _id: key }, { $set: { status: 'sent', message: sent.id } })
    } catch (e) {
        // Only retry a definite rejection. A timeout may already have published the message.
        if ([403, 404, 429].includes(e.status)) await collection.deleteOne({ _id: key, status: 'pending' })
        throw e
    }
}

function start(client) {
    if (process.env.TS_NAVIDAD_2026 !== '1' || client.christmasTimer) return
    const cfg = Calendar.settings()
    require('./ChristmasMissions').listen(client, cfg)
    let lastDay, busy = false
    const run = async () => {
        const day = Calendar.current(cfg, Date.now())
        if (!day || busy || lastDay === day.id || !client.guilds.cache.has(Calendar.guild)) return
        busy = true
        try {
            if (!require('./Drops').boatEnabled()) throw Error('Falta la conexión con UnbelievaBoat')
            await tick(client, cfg)
            lastDay = day.id
        } catch (error) {
            console.error('[navidad] Aviso', day.id, error.message)
        } finally { busy = false }
    }
    client.christmasTimer = setInterval(run, 30000)
    client.christmasTimer.unref()
    void run()
}
module.exports = { start, tick, message, interact }
