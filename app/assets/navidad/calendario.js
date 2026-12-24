'use strict'
const dialog = document.querySelector('dialog')
const info = document.getElementById('info')
let busy = false
let started = Date.now()

let revealTimer
let frame
let pickerFrame
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

function cleanUp() {
    clearTimeout(revealTimer)
    cancelAnimationFrame(frame)
    cancelAnimationFrame(pickerFrame)
    document.querySelector('.confetti')?.remove()
}

function confetti() {
    if (reduced()) return
    const layer = document.createElement('canvas')
    const ctx = layer.getContext('2d')
    if (!ctx) return
    layer.className = 'confetti'
    layer.setAttribute('aria-hidden', 'true')
    if (layer.showPopover) {
        layer.popover = 'manual'
        document.body.append(layer)
        layer.showPopover()
    } else dialog.append(layer)
    const w = innerWidth, h = innerHeight
    const scale = Math.min(devicePixelRatio, 1.5, 2400 / w)
    layer.width = Math.round(w * scale)
    layer.height = Math.round(h * scale)
    ctx.scale(scale, scale)
    const colors = ['#ffd343','#ff5e83','#5beec2','#8deeff','#d5a3ff','#fff3bd']
    const random = Math.random
    const count = Math.min(290, Math.round(w * h / 5600) + 82)
    // Two lateral bursts followed by lighter, tumbling pieces across the whole screen.
    const bits = Array.from({ length: count }, (_, i) => {
        const rain = i >= count * .53
        const right = i % 2
        const r = 3 + random() * 4
        return {
            delay: rain ? .22 + random() ** 1.65 * 1.95 : random() * .3,
            // Smaller flakes drift down more slowly. Each piece leaves independently.
            fall: h * (.17 + r * .035 + random() * .28),
            drag: 1.45 + random() * .9,
            drift: 12 + random() * 35,
            sway: 2 + random() * 3,
            opacity: rain ? .8 : 1,
            lifetime: 2.8 + random() * 2.4,
            x: rain ? random() * w : right * w,
            y: rain ? -20 : h * (.55 + random() * .28),
            vx: rain ? random() * 100 - 50 : (right ? -1 : 1) * w * (.12 + random() * .59),
            vy: rain ? -h * (.07 + random() * .12) : -h * (.74 + random() * .68),
            r, phase: random() * 6.28, spin: random() * 8 - 4,
            color: colors[i % colors.length],
        }
    })
    let start
    function draw(now) {
        start ??= now
        const elapsed = (now - start) / 1000
        if (!layer.isConnected || reduced()) return layer.remove()
        let pending = false
        ctx.clearRect(0, 0, w, h)
        for (const p of bits) {
            const t = elapsed - p.delay
            if (t < 0) { pending = true; continue }
            if (t >= p.lifetime) continue
            const travel = 1 - Math.exp(-p.drag * t)
            const x = p.x + (p.vx + p.drift * Math.sin(p.sway * t + p.phase)) * travel
            const y = p.y + p.vy * travel + p.fall * t
            if (y >= h + 8) continue
            pending = true
            if (y < -20) continue
            const angle = p.phase + p.spin * t
            ctx.save()
            ctx.translate(x, y)
            ctx.rotate(angle)
            ctx.globalAlpha = Math.min(1, (p.lifetime - t) / .55, (h + 8 - y) / (h * .1)) * p.opacity
            ctx.fillStyle = p.color
            ctx.scale(.16 + Math.abs(Math.cos(angle + t * 5)), 1)
            ctx.fillRect(-p.r / 2, -p.r, p.r, p.r * 2)
            ctx.restore()
        }
        if (!pending) return layer.remove()
        frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
}

function celebrate(replay = false) {
    cleanUp()
    const stage = info.querySelector('.surprise')
    const receipt = info.querySelector('.receipt')
    dialog.scrollTop = 0
    const finish = (burst = true) => {
        clearTimeout(revealTimer)
        const transition = stage && !stage.hidden && !reduced() && info.animate
        // Crossfade the two views in place, easing the change in dialog height.
        const height = info.offsetHeight
        if (stage) stage.hidden = true
        receipt.hidden = false
        receipt.classList.add('celebrate')
        if (transition) {
            const nextHeight = info.offsetHeight
            stage.hidden = false
            stage.classList.add('leaving')
            info.animate([{height: height + 'px'}, {height: nextHeight + 'px'}],
                { duration: 460, easing: 'ease-in-out' })
            revealTimer = setTimeout(() => {
                stage.hidden = true
                stage.classList.remove('leaving')
            }, 470)
        }
        if (burst) confetti()
    }
    if (!stage || (reduced() && !replay)) return finish()
    receipt.hidden = true
    receipt.classList.remove('celebrate')
    stage.hidden = false
    stage.classList.remove('leaving')
    stage.querySelector('[data-skip]').onclick = () => finish(false)
    revealTimer = setTimeout(finish, 8050)
}


function detail(id, animate = false) {
    cleanUp()
    dialog.dataset.day = id.startsWith('day-') ? id.slice(4) : ''
    info.replaceChildren(document.getElementById(id).content.cloneNode(true))
    if (!dialog.open) dialog.showModal()
    dialog.scrollTop = 0
    if (info.querySelector('.receipt')) {
        const replay = info.querySelector('[data-replay]')
        if (replay) replay.onclick = () => celebrate(true)
        if (animate) celebrate()
    }
}
document.getElementById('rules').onclick = () => detail('help')
dialog.addEventListener('click', event => {
    const rect = dialog.getBoundingClientRect()
    const outside = event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right ||
        event.clientY < rect.top || event.clientY > rect.bottom)
    if (outside || event.target.closest('[data-back]')) dialog.close()
})
dialog.addEventListener('close', () => {
    if (dialog.open) return
    cleanUp()
    info.replaceChildren()
    const url = new URL(location.href)
    if (url.searchParams.has('dia')) {
        url.searchParams.delete('dia')
        history.replaceState(null, '', url)
    }
})
const previous = new URLSearchParams(location.search).get('dia')
if (previous && /^[0-9]+$/.test(previous) && document.getElementById('day-' + previous)) detail('day-' + previous)

function tick() {
    const timer = document.querySelector('time')
    if (!timer) return
    const diff = Number(timer.dataset.to) - Number(document.body.dataset.now) - (Date.now() - started)
    if (diff <= 0) { if (!busy) update(); return }
    const seconds = Math.ceil(diff / 1000)
    const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    timer.textContent = parts.map(n => String(n).padStart(2, '0')).join(':')
}
info.addEventListener('change', event => {
    if (event.target.name === 'objective') info.querySelector('[data-mode=comodin]').disabled = false
})
// Keep <details> open while folding. A single eased timeline drives both
// the panel height and the dialog scroll, including a mid-animation reversal.
info.addEventListener('click', event => {
    const summary = event.target.closest('.choose > summary')
    if (!summary || event.defaultPrevented) return
    event.preventDefault()
    cancelAnimationFrame(pickerFrame)
    const menu = summary.parentElement
    const opening = !menu.open || menu.classList.contains('closing')
    const from = menu.getBoundingClientRect().height
    const scroll = dialog.scrollTop
    if (!menu.open) menu.dataset.before = scroll
    menu.open = true
    menu.classList.toggle('closing', !opening)
    menu.style.height = ''
    const expanded = menu.getBoundingClientRect().height
    const collapsed = summary.getBoundingClientRect().height + menu.offsetHeight - menu.clientHeight
    const to = opening ? expanded : collapsed
    const destination = opening
        ? Math.min(dialog.scrollHeight - dialog.clientHeight, menu.offsetTop)
        : Math.min(scroll, Number(menu.dataset.before) || 0)
    const distance = Math.abs(to - from) / Math.max(1, expanded - collapsed)
    const duration = reduced() ? 0 : 390 * Math.min(1, Math.sqrt(distance))
    const start = performance.now()
    function step(now) {
        if (!menu.isConnected || !dialog.open) return
        const t = duration ? Math.min(1, Math.max(0, now - start) / duration) : 1
        const ease = t * t * (3 - 2 * t)
        menu.style.height = (from + (to - from) * ease) + 'px'
        dialog.scrollTop = scroll + (destination - scroll) * ease
        if (t < 1) {
            pickerFrame = requestAnimationFrame(step)
        } else {
            menu.open = opening
            menu.classList.remove('closing')
            menu.style.height = ''
        }
    }
    step(start)
})

function playJoker() {
    const target = info.querySelector('.covered')
    if (!target) return
    target.scrollIntoView({ block: 'nearest' })
    if (reduced()) return
    const seal = document.createElement('i')
    seal.className = 'play-joker'
    seal.setAttribute('aria-hidden', 'true')
    seal.append(info.querySelector('.joker-icon').cloneNode(true))
    const meter = target.querySelector('.meter')
    seal.style.top = (meter.offsetTop + meter.offsetHeight / 2) + 'px'
    target.append(seal)
    target.classList.add('applying')
    setTimeout(() => {
        target.classList.remove('applying')
        seal.remove()
    }, 2200)
}

async function submit(mode, day) {
    const task = mode === 'comodin' ? info.querySelector('input[name=objective]:checked')?.value : undefined
    if (mode === 'comodin' && !task) return 'unavailable'
    const response = await fetch('/calendario-navideno/' + mode, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-CSRF-Token': document.querySelector('meta[name="csrf-token"]').content,
        },
        body: JSON.stringify({ day, task }),
    })
    return (await response.json()).result
}

async function refresh(openId, celebrate) {
    const response = await fetch('/calendario-navideno', { cache: 'no-store' })
    if (!response.ok) throw Error('calendar')
    const page = new DOMParser().parseFromString(await response.text(), 'text/html')
    if (!page.querySelector('template#day-14')) throw Error('calendar')
    const csrf = 'meta[name="csrf-token"]'
    document.querySelector(csrf).content = page.querySelector(csrf).content
    document.getElementById('account').replaceWith(page.getElementById('account'))
    document.querySelector('main').replaceWith(page.querySelector('main'))
    for (const template of page.querySelectorAll('template')) document.getElementById(template.id).replaceWith(template)
    document.body.dataset.now = page.body.dataset.now
    started = Date.now()
    tick()
    if (openId) detail('day-' + openId, celebrate)
    else if (dialog.open && dialog.dataset.day && !info.querySelector('.celebrate,.surprise:not([hidden])')) detail('day-' + dialog.dataset.day, celebrate)
}

function notice(text) {
    const target = document.querySelector('#profile')?.getClientRects().length ? document.querySelector('#profile .notice') :
         info.querySelector('.notice') || document.getElementById('feedback')
    target.textContent = text
    if (target.id === 'feedback' && text) setTimeout(() => { target.textContent = '' }, 6000)
}

async function update(button) {
    if (busy) return
    busy = true
    const { mode, id } = button?.dataset || {}
    const label = button?.textContent
    if (button) {
        notice('')
        button.disabled = true
        button.textContent = button.classList.contains('direct') ? '…' : mode === 'reclamar' ? 'Entregando…' : 'Comprobando…'
    }
    try {
        const result = mode && mode !== 'actualizar' ? await submit(mode, Number(id)) : 'updated'
        if (mode === 'logout' && result === 'logout') {
            location.replace('/calendario-navideno')
            return
        }
        if (['updated','paid','already','pending','closed','login','mission','csrf','unavailable'].includes(result)) {
            const direct = button?.classList.contains('direct')
            await refresh(direct ? id : undefined, result === 'paid')
            if (mode === 'comodin' && result === 'updated' && dialog.open && dialog.dataset.day === id) playJoker()
            if (result === 'csrf') notice('Sesión actualizada. Inténtalo de nuevo.')
            if (result === 'unavailable') notice(mode === 'comodin' ? 'El objetivo o el comodín ya no están disponibles.' : 'Este regalo no está disponible ahora.')
        } else {
            notice(result === 'member' ? 'Debes ser miembro de TS Community Brawl.' : 'Entrega no disponible. Vuelve a intentarlo en unos minutos.')
        }
    } catch {
        notice('No se pudo actualizar. Comprueba el estado antes de volver a reclamar.')
        const timer = document.querySelector('time')
        if (timer && !button) {
            timer.textContent = 'Actualizando…'
            started = Date.now() - (Number(timer.dataset.to) - Number(document.body.dataset.now)) + 30000
        }
    } finally {
        busy = false
        if (button) {
            button.textContent = label
            button.disabled = false
        }
    }
}
document.addEventListener('click', event => {
    const button = event.target.closest('button[data-mode]')
    if (button) return update(button)
    const tile = event.target.closest('.tile')
    if (tile && !busy) detail('day-' + tile.dataset.day)
})
document.addEventListener('visibilitychange', () => {
    if (!document.hidden) update()
})
tick()
setInterval(tick, 1000)
