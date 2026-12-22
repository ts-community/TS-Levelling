const { escapeHtml: esc } = require('./celebration-page')

const format = n => Number(n).toLocaleString('es-ES', { useGrouping: 'always' })
// Copia local de la moneda de /drops (1568735886861144165).
const coin = 'ts-coin'
const emojiPattern = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}{2})\uFE0F?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}\uFE0F?\p{Emoji_Modifier}?)*$/u

function icon(emoji, fallback = '📦') {
    const custom = /^<a?:\w+:(\d{17,20})>$/.exec(emoji)
    const src = emoji === coin ? '/assets/icons/drop-coin.png'
        : custom ? `https://cdn.discordapp.com/emojis/${custom[1]}.png?size=64`
        : emoji === 'xp' ? '/assets/icons/xp.png' : null
    const symbol = emojiPattern.test(emoji) ? emoji : fallback
    const content = src
        ? `<img width="26" height="26" referrerpolicy="no-referrer" src="${src}" alt="${esc(fallback)}">`
        : esc(symbol)
    return `<span class="dropIcon" aria-hidden="true">${content}</span>`
}

function row(symbol, title, note = '') {
    return `<div class="dropPrize">${symbol}<div><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ''}</div></div>`
}

// No inferir el motivo de un recibo antiguo a partir de la tienda actual.
function substitution(receipt) {
    const name = receipt.name || 'el artículo'
    switch (receipt.reasonCode) {
        case 'owned-role': return `Ya tenías el rol ${receipt.relatedRole || name}.`
        case 'excluded-role': return receipt.relatedRole
            ? `Por ${name} (ya tenías ${receipt.relatedRole}).` : `En lugar de ${name}.`
        case 'balance': return `Saldo insuficiente para ${name}.`
        case 'missing-role': return receipt.relatedRole
            ? `Necesitabas ${receipt.relatedRole} para obtener ${name}.` : `Te faltaba un rol para obtener ${name}.`
        case 'item': return `No cumplías los requisitos de inventario de ${name}.`
        default: return `En lugar de ${name}.`
    }
}

function renderDropRewards(drop, userId) {
    const claimed = userId != null && drop.claims?.includes(String(userId))
    const receipts = userId == null ? [] : drop.claimReceipts?.[String(userId)] || []
    const pack = drop.kind === 'bundle' ? drop.prizes || {} : {}
    const coins = Number(drop.kind === 'coins' ? drop.amount : pack.coins || 0)
    const xp = Number(!drop.kind || drop.kind === 'xp' ? drop.amount : pack.xp || 0)
    const roles = drop.kind === 'role' ? [{ name: drop.roleName }] : pack.roles || []
    const items = drop.kind === 'item'
        ? [{ id: drop.itemId, name: drop.itemName, qty: drop.amount, emoji: drop.itemEmoji }]
        : pack.items || []

    const rewards = [], substitutions = []
    const money = icon(coin, '🪙')
    let total = coins
    if (xp > 0) rewards.push(row(icon('xp', '⭐'), `+${format(xp)} XP`))
    if (coins > 0) rewards.push(row(money, `+${format(coins)} monedas`, 'Banco de UnbelievaBoat'))
    for (const role of roles) rewards.push(row(icon('🎭'), role.name || 'Rol del evento'))
    for (const item of items) {
        const receipt = receipts.find(r => r.itemId === item.id)
        if (receipt?.kind === 'coins') {
            total += Number(receipt.coins)
            substitutions.push(row(money, `+${format(receipt.coins)} monedas`, substitution(receipt)))
            continue
        }
        const rawName = String(receipt?.name || item.name || 'Objeto')
        const prefix = rawName.split(/\s+/, 1)[0]
        const namedIcon = emojiPattern.test(prefix) && rawName.length > prefix.length
        const name = namedIcon ? rawName.slice(prefix.length).trim() : rawName
        const emoji = receipt?.emoji || item.emoji || (namedIcon ? prefix : '')
        const qty = receipt?.qty || item.qty || 1
        let note = ''
        if (receipt?.kind === 'actions') {
            const details = receipt.details || []
            note = details.length === 1 && details[0] === `Rol recibido: ${name}`
                ? 'Rol recibido' : details.join(' · ') || (receipt.alreadyOwned ? 'Ya tenías este rol' : 'Acciones completadas')
        } else if (receipt?.kind === 'inventory' || item.delivery === 'inventory') {
            note = 'Inventario de UnbelievaBoat'
        } else if (!claimed && item.delivery === 'actions' && Number.isSafeInteger(item.price)) {
            note = `Si no cumples los requisitos, recibirás ${format(item.price * qty)} monedas.`
        }
        rewards.push(row(icon(emoji), qty > 1 ? `${format(qty)} × ${name}` : name, note))
    }
    const group = (title, rows) => rows.length ? `<div class="dropGroup"><span>${title}</span>${rows.join('')}</div>` : ''
    const summary = substitutions.length > 0 && (coins > 0 || substitutions.length > 1)
        ? `<div class="dropTotal">Total ingresado <b>${format(total)} monedas</b></div>` : ''
    return `<div class="detail dropRewards">${group('Recompensas', rewards)}${group('Compensaciones', substitutions)}${summary}</div>`
}

module.exports = { renderDropRewards }
