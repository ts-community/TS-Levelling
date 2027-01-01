function isOvertakeNotice(message, botId) {
    return !!botId && message.author?.bot && message.author.id === botId
        && !!message.reference?.messageId
        && message.content?.startsWith('<@')
        && message.content.includes(' ha adelantado a ')
        && message.content.includes(' en Counting y se coloca en el **puesto #')
        && message.content.endsWith(' números válidos**.')
}

// Solo se saltan nuestros avisos de adelantamiento. Un mensaje de texto,
// un número incorrecto o un mensaje de otro bot conserva la validación previa.
async function findPrevious(message, botId) {
    let before = message.id
    while (before) {
        const messages = await message.channel.messages.fetch({ limit: 10, before })
        const batch = [...messages.values()]
        for (const previous of batch) {
            if (!isOvertakeNotice(previous, botId)) return previous
        }
        const next = batch.at(-1)?.id
        if (!next || next === before) return null
        before = next
    }
    return null
}

module.exports = { findPrevious }
