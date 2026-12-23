const { escapeHtml } = require('./page-meta')
const { fmt, current } = require('../classes/ChristmasCalendar')

const gift = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<g id="present" stroke="#131746" stroke-width="3" stroke-linejoin="round">
<path fill="var(--bow)" d="M56 35C15 34 18 2 35 6Q49 8 56 26Q71-4 86 8Q104 28 56 35Z"/>
<path fill="var(--shade)" stroke="none" d="M48 27Q32 26 33 16Q38 11 48 27M65 26Q75 11 81 15Q84 22 65 26"/>
<path fill="var(--box)" d="M13 46 99 43 98 88 64 102 14 92Z"/>
<path fill="#240e63" stroke="none" opacity=".34" d="M63 51 98 45 97 87 64 100Z"/>
<path fill="var(--bow)" stroke="none" d="M32 52 46 54 46 97 32 94ZM74 56 85 51 85 92 74 97Z"/>
<path fill="#291247" stroke="none" opacity=".25" d="M15 49H97V62L63 74 15 65Z"/>
<path fill="var(--box)" d="M7 36 51 24 105 33 105 52 63 67 7 56Z"/>
<path fill="#fff" opacity=".3" stroke="none" d="M10 36 51 26 102 33 63 46Z"/>
<path fill="#16096c" opacity=".31" stroke="none" d="M63 46 104 33 104 51 63 65Z"/>
<path fill="var(--bow)" stroke="none" d="M27 41 66 28 80 30 43 43V62L27 59ZM25 32 41 28 90 38V56L76 61V42Z"/>
<path fill="none" stroke="#fff" opacity=".55" d="M10 38 63 48 101 35"/>
<path fill="#fff" stroke="none" d="m22 68 2 6 5 2-5 1-2 6-1-6-5-1 5-2Z"/>
</g></defs></svg>`

function box(id) {
    const color = [1, 8, 14].includes(id) ? 'red' : [2, 9].includes(id) ? 'gold' : ['aqua','lilac','blue'][id % 3]
    return `<svg class="gift ${color}" aria-hidden="true" viewBox="0 0 112 108"><use href="#present"/></svg>`
}
const coin = '<img class="coin" src="/assets/navidad/moneda.png" alt="">'
const statuses = { locked: 'Próximamente', expired: 'Finalizado', claimed: 'Reclamado', available: 'Hoy', soldout: 'Agotado', pending: 'En revisión' }
const icon = {
    locked: '<rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
    claimed: '<path d="m4 12 5 5L20 6"/>',
    available: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
}

function card(d, active) {
    const label = statuses[d.status]
    const date = d.date.toUpperCase()
    return `<button type="button" class="tile ${d.status} ${active ? 'today' : ''}" data-day="${d.id}"
        aria-label="${date}, ${label}, ${fmt(d.coins)} monedas${d.id === 1 ? ' y dos roles' : ''}">
        <span class="date">${date}<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" aria-hidden="true">${icon[d.status] || '<path d="M5 5l14 14M19 5 5 19"/>'}</svg></span>
        ${box(d.id)}
        <span class="amount">${coin}${fmt(d.coins)}</span>
        <span class="tag">${d.status === 'locked' ? 'Día ' + d.id : label}</span>
    </button>`
}

function reward(d) {
    const roles = d.receipt?.roles
    if (d.receipt) return `<strong>${coin}${fmt(d.receipt.coins)} en tu banco</strong>
        ${roles?.length ? '<p>' + roles.map(escapeHtml).join(' y ') + '</p>' : ''}
        ${d.receipt.coins > d.coins ? '<p>Incluye ' + fmt(d.receipt.coins - d.coins) + ' por roles que ya tienes o has superado.</p>' : ''}`
    return `<strong>${coin}${fmt(d.coins)} monedas</strong>${d.id === 1 ? '<p>+ Elfo Navideño y Distintivo Invernal</p>' : ''}`
}

module.exports = function page(model) {
    const { days, signedIn, now, enabled, hour } = model
    const today = current(model, now)
    const d = today || (now < days[0].open ? days[0] : days.at(-1))
    const count = days.filter(x => x.receipt).length
    const ready = d.progress >= d.mission.goal
    const active = enabled && d.status === 'available'
    const login = '<a class="cta" href="/discord?next=%2Fnavidad">Entrar con Discord</a>'
    const action = !enabled ? 'Calendario en preparación' : !active ? statuses[d.status] : !signedIn ? login
        : ready ? `<button class="cta" id="claim" data-id="${d.id}">Reclamar regalo</button>`
            : '<button id="refresh" class="cta">Actualizar progreso</button>'
    const timer = now < d.open ? d.open : today ? d.close : null
    return `<!doctype html><html lang="es"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#091335">
    <title>Camino a Reyes · TS Community Brawl</title>
    <link rel="icon" href="/assets/server-icon-128.webp"><link rel="stylesheet" href="/css/navidad.css">
    <script defer src="/assets/navidad/calendario.js"></script></head>
    <body data-now="${now}">${gift}
    <header><div class="wrap"><div class="brand"><img width="34" height="34" src="/assets/server-icon-128.webp" alt="">TS Community Brawl</div>
    <button class="help" id="rules">Cómo jugar <b>?</b></button></div></header>
    <main class="wrap">
    <section class="title"><span>24 DIC &nbsp; ✦ &nbsp; 6 ENE</span><h1>CAMINO A <em>REYES</em></h1>
    <p>14 días, 14 misiones y un regalo cada día.</p></section>
    <section class="focus">
        <div class="picture">${box(d.id)}</div>
        <div class="details"><div class="kicker">DÍA ${d.id} · ${d.date}${d.id === 1 && !d.receipt ? ' &nbsp; • &nbsp; ' + d.left + ' de 30 disponibles' : ''}</div>
            ${reward(d)}
            <div class="task"><span>${d.mission.label}</span>${signedIn ? `<b>${d.progress}/${d.mission.goal}</b>` : ''}</div>
            ${signedIn ? `<progress value="${d.progress}" max="${d.mission.goal}" aria-label="Progreso de la misión"></progress>` : ''}
        </div>
        <div class="actions"><div id="action">${action}</div>
        ${timer ? `<small>${now < d.open ? 'Abre en' : d.id === 14 ? 'Termina en' : 'Siguiente en'} <time data-to="${timer}"></time></small>` : '<small>Evento finalizado</small>'}
        <div id="notice" role="status"></div></div>
    </section>
    <div class="heading"><h2>Calendario de regalos</h2>${signedIn ? `<span>${count} / 14 reclamados</span>` : ''}</div>
    <section class="grid" aria-label="Regalos">${days.map(x => card(x, x === today)).join('')}</section>
    <footer>Nuevo regalo cada día a las ${hour} · Hora peninsular española</footer></main>
    <dialog><form method="dialog"><button class="close" aria-label="Cerrar">×</button></form><div id="info"></div></dialog>
    <template id="help"><h2>Cómo jugar</h2>
    <p>Cada día a las ${hour} se abre una misión en Discord. Participa en TS Community Brawl y consulta tu progreso aquí o en «Ver mi misión». No hace falta activar la misión.</p>
    <p>Cuentan los mensajes que dan XP, sin comandos. Para las reacciones elige mensajes distintos de otras personas. Los canales deben dar XP.</p>
    <p>Reclama antes de la siguiente apertura. El 6 de enero tendrás hasta las 23:59. Todas las horas son peninsulares.</p>
    <p>El 24 hay 30 plazas por orden de reclamación. Después hay un regalo por persona y día. Las monedas van al banco de la economía navideña.</p></template>
    ${days.map(x => `<template id="day-${x.id}">${box(x.id)}<h2>Día ${x.id} · ${x.date}</h2>
    ${reward(x)}<p>${x.mission.label}${signedIn ? ' · ' + x.progress + '/' + x.mission.goal : ''}</p>
    ${x.id === 1 ? '<p>Solo para las primeras 30 personas que reclamen. Si ya tienes Elfo o un rango superior, recibes 10.000 monedas en su lugar. Lo mismo si tienes el Distintivo.</p>' : ''}
    <p>${x.status === 'locked' ? 'Se abre a las ' + hour : statuses[x.status]}${x.id === 14 ? ' · Cierre a las 23:59' : ''}</p></template>`).join('')}
    </body></html>`
}
