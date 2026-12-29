const { escapeHtml } = require('./page-meta')
const { fmt, current } = require('../classes/ChristmasCalendar')

const rarity = { verde: 'Especial', azul: 'Superespecial', morado: 'Épico', rojo: 'Mítico', oro: 'Legendario' }
const { guild, path, base } = require('../classes/ChristmasCalendar')
const { siteURL } = require('../config.json')
function theme(day) {
    return rarity[day.art] ? 'standard ' + day.art : day.art === 'inocentes' ? 'prank' : 'festive'
}
function edition(day) {
    return rarity[day.art] || (day.art === 'inocentes' ? '¡Inocente!' : 'Edición festiva')
}
function box(day) {
    const ext = rarity[day.art] ? 'png' : 'svg'
    const art = escapeHtml(day.art === 'morado' ? 'rosa' : day.art)
    const marks = day.art === 'inocentes' ? '<i class="questions" aria-hidden="true"><b>?</b><b>?</b></i>' : ''
    return `${marks}<img class="gift" src="${path}/assets/navidad/${art}.${ext}" alt="">`
}
const statuses = { locked: 'Bloqueado', expired: 'Finalizado', claimed: 'Reclamado', active: 'En curso', ready: 'Reclamar', pending: 'En revisión' }
const icons = {
    locked: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    claimed: '<path d="m4 12 5 5L20 6"/>', ready: '<path d="M12 3v11m0 5v1"/>',
    expired: '<path d="M5 5l14 14M19 5 5 19"/>',
}
function bar(t, mini = false) {
    const val = Math.max(0, Number(t.value) || 0)
    const goal = Math.max(0, Number(t.goal) || 0)
    const pct = goal > 0 ? Math.min(100, 100 * val / goal) : 0
    return `<span class="meter${mini ? ' mini' : ''}${t.skipped ? ' wild' : ''}" role="progressbar" aria-label="${escapeHtml(t.label)}"
        aria-valuenow="${val}" aria-valuemin="0" aria-valuemax="${goal}">
        <i style="width:${pct}%"></i>${mini ? '' : `<b>${fmt(val)}/${fmt(goal)}</b>`}</span>`
}
function card(d, active, canClaim) {
    const label = statuses[d.status] || ''
    const statusClass = Object.hasOwn(statuses, d.status) ? d.status : 'locked'
    const dayId = escapeHtml(d.id)
    const dayDate = escapeHtml(d.date)
    const direct = d.status === 'ready' && canClaim
    const bottom = direct
        ? `<button type="button" class="tag direct" data-mode="reclamar" data-id="${dayId}" aria-label="Reclamar regalo del ${dayDate}">Reclamar</button>`
        : d.status === 'active' ? `<span class="segments">${d.tasks.map(t => bar(t, true)).join('')}</span>`
            : d.status === 'locked' ? '' : `<span class="tag">${escapeHtml(label)}</span>`
    return `<div class="tile ${theme(d)} ${statusClass} ${active ? 'today' : ''}" data-day="${dayId}">
        <button type="button" class="open-day" aria-haspopup="dialog"
        aria-label="${dayDate}, ${escapeHtml(d.title)}, ${edition(d)}, ${direct ? 'Ver misión completada' : escapeHtml(label)}" ${active ? 'aria-current="date"' : ''}></button>
        <span class="date">${dayDate}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[d.status] || '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>'}</svg></span>
        ${box(d)}<span class="name">${escapeHtml(d.title)}</span>${bottom}</div>`
}
function reward(d) {
    if (d.art === 'inocentes' && d.status !== 'claimed') return '<section class="prize"><h3>Recompensa sorpresa</h3><div class="items"><span class="mystery">???</span></div></section>'
    const { coins, roles, xp, joker, stickerName } = d.prize
    const paid = d.status === 'claimed'
    const items = [
        coins && `<span><img src="${path}/assets/navidad/moneda.png" alt="">${fmt(coins)} ${coins === 1 ? 'moneda' : 'monedas'}</span>`,
        xp && `<span><img src="${path}/assets/icons/xp.png" alt="">${fmt(xp)} XP</span>`,
        ...roles.filter(r => !r.replaced).map(r => `<span>${r.key === 'elfo' ? '🧝' : '❄️'} ${escapeHtml(r.name)}</span>`),
        d.prize.item && `<span>😊 ${escapeHtml(d.prize.item.name)}</span>`,
        joker && '<span>🃏 Comodín de Navidad</span>',
        stickerName && `<span>Sticker «${escapeHtml(stickerName)}»</span>`,
    ].filter(Boolean)
    const extra = roles.filter(r => r.replaced).map(r => `${escapeHtml(r.name)} (+${fmt(r.value)})`)
    const compensation = roles.map(r => {
        const condition = r.key === 'elfo' ? 'Elfo Navideño o un rango superior' : escapeHtml(r.name)
        return `Si ya tienes ${condition}, recibes ${fmt(r.value)} monedas en su lugar.`
    }).join(' ')
    return `<section class="prize"><h3>${paid ? 'Has recibido' : items.length > 1 ? 'Recompensas' : 'Recompensa'}</h3>
        <div class="items">${items.join('')}</div>
        ${d.prize.item ? `<p>${paid ? 'Ya está en tu inventario.' : 'Se añadirá a tu inventario.'} Para personalizarlo, <a class="channel" href="https://discord.com/channels/${guild}/1163179831203221644" target="_blank" rel="noopener">abre un ticket ↗</a>.</p>` : ''}
        ${extra.length ? `<p>El total incluye la compensación por ${extra.join(' y ')}.</p>` : ''}
        ${compensation && !paid && d.status !== 'pending' ? `<p>${compensation}</p>` : ''}
        ${joker ? `<p>${d.jokerUsed ? 'Comodín utilizado' : 'Elige un objetivo pendiente de otra casilla y complétalo al instante. Un solo uso.'}</p>` : ''}
        ${stickerName && paid ? `<a class="cta" download href="${path}/sticker/${encodeURIComponent(d.id)}">Descargar sticker PNG</a>` : ''}</section>`
}
function mission(d) {
    return d.tasks.map((t, i) => {
        const label = escapeHtml(t.label)
        const link = t.channel ? `<a class="channel" href="https://discord.com/channels/${escapeHtml(guild)}/${encodeURIComponent(t.channel)}" target="_blank" rel="noopener">${label} ↗</a>` : label
        const marker = d.tasks.length > 1 ? `<b class="step ${t.value >= t.goal ? 'done' : ''}">${t.value >= t.goal ? '✓' : i + 1}</b>` : ''
        const hint = t.skipped || t.type !== 'ahorro' ? '' : t.base == null
            ? 'La primera comprobación fija tu saldo inicial. Cuenta lo que aumente entre efectivo y banco.'
            : `Saldo inicial: ${fmt(t.base)}. Meta: ${fmt(t.base + t.goal)}. Cuenta tu mejor saldo entre efectivo y banco.`
        return `<div class="task${t.skipped ? ' covered' : ''}">${marker}${link}${bar(t)}${t.skipped ? `<div class="used"><img class="joker-icon" alt="" src="${path}/assets/navidad/inocentes.svg"> Completado con el comodín</div>` : ''}${hint ? `<p>${hint}</p>` : ''}</div>`
    }).join('')
}
function login(id) {
    const next = path + (id ? '?dia=' + encodeURIComponent(id) : '')
    return `<a class="cta" href="${escapeHtml(siteURL)}/discord?next=${encodeURIComponent(next)}">Entrar con Discord</a>`
}
function jokerPicker(d) {
    if (!d.canSkip) return ''
    const choices = d.tasks.filter(t => t.value < t.goal)
    return `<details class="choose"><summary><img src="${path}/assets/navidad/inocentes.svg" alt="">Usar comodín</summary>
        <p>${choices.length > 1 ? 'Elige un objetivo. Tendrás que completar el otro.' : 'Confirmar consume tu único comodín.'}</p>
        ${choices.map(t => `<label><input type="radio" name="objective" value="${escapeHtml(t.type)}" ${choices.length === 1 ? 'checked' : ''}>
        <span>${escapeHtml(t.label)}</span></label>`).join('')}
        <button type="button" class="cta" data-id="${escapeHtml(d.id)}" data-mode="comodin" ${choices.length > 1 ? 'disabled' : ''}>Confirmar uso</button></details>`
}
function action(d, model) {
    if (!model.enabled) return 'Calendario en preparación'
    if (!['active', 'ready'].includes(d.status)) return escapeHtml(statuses[d.status] || '')
    if (!model.signedIn) return login(d.id)
    const ready = d.status === 'ready'
    const balance = d.tasks.some(t => ['ahorro','saldo'].includes(t.type) && t.value < t.goal)
    return `<button type="button" class="cta ${ready ? 'collect' : ''}" data-id="${escapeHtml(d.id)}" data-mode="${ready ? 'reclamar' : balance ? 'saldo' : 'actualizar'}">
        ${ready ? '¡Reclamar regalo!' : balance ? (d.tasks.some(t => t.type === 'ahorro' && t.base == null) ? 'Registrar saldo inicial' : 'Comprobar saldo') : 'Actualizar progreso'}</button>
        ${jokerPicker(d)}`
}
function detail(d, model) {
    const locked = d.status === 'locked'
    const paid = d.status === 'claimed'
    const dayId = escapeHtml(d.id)
    const heading = `<h2>${escapeHtml(d.title)} <small>${escapeHtml(d.date)}</small></h2>`
    const keepsake = `<b class="number">#${escapeHtml(String(d.id).padStart(2, '0'))}</b>` + (paid ? `
        <i class="spark" aria-hidden="true">✦</i><i class="spark right" aria-hidden="true">✦</i>` : '')
    const cap = `<div class="cap ${theme(d)}">${keepsake}${box(d)}<span>${edition(d)}</span></div>`
    const prank = paid && d.art === 'inocentes' && d.prize.coins === 1 && d.prize.joker
    const reveal = prank ? `<aside class="surprise" hidden>
        <div class="flip-coin" aria-hidden="true"><img alt="" src="${path}/assets/navidad/moneda-giro.svg">
            ${Array.from({ length: 7 }, (_, i) => `<i style="transform:translateZ(${i - 3}px)"></i>`).join('')}
            <img alt="" src="${path}/assets/navidad/moneda-giro.svg"></div>
        <div class="magic" aria-hidden="true">${Array.from({ length: 16 }, (_, i) =>
            `<i style="--angle:${i * 22.5}deg">✦</i>`).join('')}</div>
        <div class="joker-card">
            <div class="foil reverse" aria-hidden="true">?</div>
            <div class="foil front"><img alt="" src="${path}/assets/navidad/inocentes.svg">Comodín<br>de Navidad</div>
        </div>
        <b>¡Has recibido 1 moneda!</b><strong>¡Inocente!</strong>
        <button type="button" data-skip>Saltar animación</button></aside>` : ''
    if (paid) return `<template id="day-${dayId}">${reveal}<div class="receipt">${cap}
        <div class="content">${heading}<div class="success" role="status">✓ Regalo reclamado</div>
        ${reward(d)}${prank ? '<button type="button" class="replay" data-replay>↻ Repetir animación</button>' : ''}<button type="button" class="cta" data-back>Volver al calendario</button></div></div></template>`
    return `<template id="day-${dayId}">${cap}
        <div class="content">${heading}${locked ? `<p>Se abre a las ${escapeHtml(model.hour)} (hora peninsular).</p>` : `
        <section><h3>${d.tasks.length === 2 ? 'Completa los dos objetivos' : 'Tu misión'}</h3>${mission(d)}${d.tasks.some(t => t.type === 'saldo' && t.value < t.goal) && !locked ? '<p>Comprobar el saldo no gasta monedas.</p>' : ''}</section>
        ${reward(d)}<div class="actions">${action(d, model)}<div class="notice" role="status"></div></div>`}
        </div></template>`
}
module.exports = function page(model) {
    const { days, signedIn, now, hour, end } = model
    const avatarSrc = /^(?:https?:\/\/|\/(?!\/))/.test(String(model.viewer?.avatar || '')) ? escapeHtml(model.viewer.avatar) : ''
    const account = signedIn && model.viewer ? `<button type="button" class="avatar" aria-label="Sesión iniciada como ${escapeHtml(model.viewer.name)}" popovertarget="profile">
        <img alt="" width="34" height="34" referrerpolicy="no-referrer" src="${avatarSrc}"></button>
        <div id="profile" popover>Sesión iniciada como <strong>${escapeHtml(model.viewer.name)}</strong>
        <button id="logout" type="button" data-mode="logout">Cerrar sesión</button>
        <div role="status" class="notice"></div></div>` : ''
    const today = current(model, now)
    const count = days.filter(x => x.status === 'claimed').length
    const timer = days.find(x => x.open > now)?.open || (now < end ? end : null)
    const endText = escapeHtml(new Date(end).toLocaleString('es-ES', { timeZone: 'Europe/Madrid', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }))
    const safeNow = Number(now) || 0
    const safeTimer = timer != null ? Number(timer) || 0 : null
    const safeHour = escapeHtml(hour)
    const title = 'Calendario Navideño - TS Community Brawl'
    const summary = escapeHtml(`Del 24 de diciembre al 6 de enero, abre un regalo cada día a las ${hour} (hora peninsular). Completa misiones en Discord y recupera las de días anteriores.`)
    const canonical = escapeHtml(base)
    const cover = escapeHtml(new URL(path + '/assets/navidad/portada.jpg', base).href)
    return `<!doctype html><html lang="es"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#FFD550">
    <meta name="csrf-token" content="${escapeHtml(model.csrf || '')}">
    <title>${title}</title>
    <meta name="description" content="${summary}">
    <meta name="robots" content="${model.indexable && !signedIn ? 'index, follow, max-image-preview:large' : 'noindex, nofollow'}">
    <link rel="canonical" href="${canonical}">
    <meta property="og:type" content="website">
    <meta property="og:locale" content="es_ES">
    <meta property="og:site_name" content="TS Community Brawl">
    <meta property="og:title" content="${title}">
    <meta property="og:description" content="${summary}">
    <meta property="og:url" content="${canonical}">
    <meta property="og:image" content="${cover}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="Calendario Navideño de TS Community Brawl del 24 de diciembre al 6 de enero">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${title}">
    <meta name="twitter:description" content="${summary}">
    <meta name="twitter:image" content="${cover}">
    <link rel="icon" href="${path}/assets/server-icon-128.webp"><link rel="stylesheet" href="${path}/css/navidad.css?v=2412m">
    <script defer src="${path}/assets/navidad/calendario.js?v=2412i"></script></head>
    <body data-now="${safeNow}">
    <header><div class="wrap"><a class="brand" href="https://tscommunity.es/"><img width="38" height="38" src="${path}/assets/server-icon-128.webp" alt="">
    <span>TS Community <em>Brawl</em></span></a><div class="tools">
    <button type="button" id="rules" aria-label="Cómo jugar" aria-haspopup="dialog"><b aria-hidden="true">?</b><span>Cómo jugar</span></button>
    <div id="account">${account}</div></div></div></header>
    <main class="wrap">
    <section class="title"><span>24 DIC &nbsp; ✦ &nbsp; 6 ENE</span><h1>CALENDARIO <em>NAVIDEÑO</em></h1></section>
    <div class="summary">${signedIn ? `<strong>${count}/${days.length} regalos</strong>` : login()}
    ${safeTimer ? `<span>${!today ? 'Abre en' : timer === end ? 'Cierra en' : 'Siguiente en'} <time data-to="${safeTimer}"></time></span>` : '<span>Evento finalizado</span>'}</div>
    <section class="grid" aria-label="Regalos">${days.map(x => card(x, x === today, signedIn && model.enabled)).join('')}</section>
    <div class="notice" role="status" id="feedback"></div></main>
    <dialog aria-label="Calendario Navideño"><form method="dialog"><button class="close" aria-label="Cerrar">×</button></form><div id="info"></div></dialog>
    <template id="help"><div class="content help"><h2>Cómo jugar</h2>
    <ol><li><b>Entra con Discord</b><p>Cada día a las ${safeHour} (hora peninsular) se abre una nueva casilla.</p></li>
    <li><b>Completa la misión</b><p>Tu actividad cuenta desde que se abre la casilla. Si ves dos objetivos, completa ambos para reclamar el regalo.</p></li>
    <li><b>Pulsa «Reclamar»</b><p>Puedes hacerlo desde el calendario o dentro de la misión. Recupera los regalos pendientes hasta el ${endText}.</p></li></ol></div></template>
    ${days.map(x => detail(x, model)).join('')}
    </body></html>`
}
