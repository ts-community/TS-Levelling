const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const christmasPage = require('../app/christmas-page.js')
const Calendar = require('../classes/ChristmasCalendar.js')

function makeEmitter() {
    const map = new Map()
    return {
        addEventListener(type, fn, opts) {
            if (!map.has(type)) map.set(type, [])
            map.get(type).push({ fn, once: Boolean(opts && opts.once) })
        },
        removeEventListener(type, fn) {
            const list = map.get(type)
            if (!list) return
            map.set(type, list.filter(entry => entry.fn !== fn))
        },
        dispatch(type, event = {}) {
            const list = [...(map.get(type) || [])]
            for (const entry of list) {
                if (entry.once) this.removeEventListener(type, entry.fn)
                entry.fn(event)
            }
        },
    }
}

test('christmas-page interpola el icono del comodín, acota barras y escapa HTML/atributos/avatares inseguros', () => {
    const cfg = Calendar.settings()
    const baseDay = cfg.days[3]
    const days = cfg.days.map((d, idx) => {
        if (idx === 3) {
            return {
                ...baseDay,
                title: 'Título <script>alert(1)</script>',
                date: '27 "dic"',
                status: 'active',
                canSkip: true,
                tasks: [
                    { ...baseDay.tasks[0], label: 'Meta "1" <x>', value: 99, goal: 10, skipped: true },
                    { ...baseDay.tasks[1], type: 'reacciones" onclick="alert(1)', value: 0, goal: 0 },
                ],
            }
        }
        return { id: d.id, open: d.open, close: d.close, art: d.art, title: d.title, date: d.date, status: 'locked' }
    })

    const html = christmasPage({
        days,
        now: baseDay.open + 1000,
        enabled: true,
        signedIn: true,
        hour: '18:00"<svg onload=alert(1)>',
        end: cfg.end,
        indexable: false,
        csrf: 'tok"onload="1',
        viewer: { name: 'Ana <b>', avatar: 'javascript:alert(1)' },
    })

    // El icono de tarea cubierta por comodín interpola la ruta real, nunca "${path}" literal.
    assert.doesNotMatch(html, /\$\{path\}/)
    assert.match(html, /<img class="joker-icon" alt="" src="\/calendario-navideno\/assets\/navidad\/inocentes\.svg">/)

    // Las barras de progreso nunca desbordan >100% ni producen NaN%.
    assert.doesNotMatch(html, /width:NaN%|width:990%/)
    assert.match(html, /style="width:100%"/)
    assert.match(html, /style="width:0%"/)

    // Ningún dato sin escapar ni esquema javascript: en el avatar.
    assert.doesNotMatch(html, /<script>alert\(1\)<\/script>|<svg onload=alert\(1\)>|javascript:alert\(1\)/)
    assert.match(html, /src=""/)

    // Contraste AA >= 4.5:1 en botones .cta de navidad.css.
    const css = fs.readFileSync(path.join(__dirname, '../app/css/navidad.css'), 'utf8')
    assert.match(css, /\.cta\{[^}]*background:#3462e8/)
    assert.match(css, /\.summary\{flex-wrap:wrap;gap:6px 10px;/)
})

test('calendario.js evita bucles de recarga, pausa en oculto, gestiona offline/429/doble envío y restaura foco', async () => {
    const scriptSource = fs.readFileSync(path.join(__dirname, '../app/assets/navidad/calendario.js'), 'utf8')

    let perfNow = 1000
    let hidden = false
    let online = true
    let activeElement = null
    let replacedUrl = null
    const intervals = new Map()
    const timeouts = new Map()
    let nextTimer = 1
    const docEvents = makeEmitter()
    const winEvents = makeEmitter()
    const dialogEvents = makeEmitter()
    const infoEvents = makeEmitter()
    const fetchCalls = []
    let fetchHandler = async () => ({ ok: true, status: 200, text: async () => '' })

    const makeEl = (overrides = {}) => {
        const el = {
            dataset: {},
            style: {},
            disabled: false,
            hidden: false,
            isConnected: true,
            textContent: '',
            classList: {
                set: new Set(),
                contains(c) { return this.set.has(c) },
                add(c) { this.set.add(c) },
                remove(c) { this.set.delete(c) },
                toggle(c, f) {
                    const add = f === undefined ? !this.set.has(c) : Boolean(f)
                    if (add) this.set.add(c); else this.set.delete(c)
                    return add
                },
            },
            focus() { activeElement = el },
            contains(other) { return other === el },
            getClientRects: () => [],
            getBoundingClientRect: () => ({ left: 0, right: 100, top: 0, bottom: 100, width: 100, height: 100 }),
            querySelector: () => null,
            querySelectorAll: () => [],
            replaceChildren() {},
            replaceWith() {},
            closest: () => null,
            ...overrides,
        }
        return el
    }

    const closeBtn = makeEl({ label: 'close' })
    const backBtn = makeEl({ label: 'back' })
    const skipBtn = makeEl({ label: 'skip' })
    const stageEl = makeEl({
        hidden: false,
        contains: other => other === skipBtn,
        querySelector: sel => (sel === '[data-skip]' ? skipBtn : null),
    })
    const receiptEl = makeEl({
        hidden: true,
        querySelector: sel => (sel === '[data-back]' ? backBtn : null),
    })
    const noticeInInfo = makeEl()
    const feedbackEl = makeEl({ id: 'feedback' })
    const csrfMeta = { content: 'csrf-1' }
    let timeEl = makeEl({ dataset: { to: '5000' }, textContent: '' })
    const body = { dataset: { now: '2000' }, append() {} }
    const rulesBtn = makeEl({ id: 'rules' })
    const openDay1Btn = makeEl({ label: 'open-day-1' })
    const tile1 = makeEl({
        dataset: { day: '1' },
        querySelector: sel => (sel === '.open-day' ? openDay1Btn : null),
    })

    const claimBtn = makeEl({
        textContent: '¡Reclamar regalo!',
        dataset: { mode: 'reclamar', id: '1' },
        closest: sel => (sel === 'button[data-mode]' ? claimBtn : null),
    })
    const jokerBtn = makeEl({
        textContent: 'Confirmar uso',
        dataset: { mode: 'comodin', id: '1' },
    })
    const logoutBtn = makeEl({
        textContent: 'Cerrar sesión',
        dataset: { mode: 'logout' },
        closest: sel => (sel === 'button[data-mode]' ? logoutBtn : null),
    })

    let infoHasReceipt = false
    const info = makeEl({
        addEventListener: infoEvents.addEventListener,
        contains: other => other === claimBtn || other === skipBtn || other === backBtn,
        querySelector: sel => {
            if (sel === '.notice') return dialog.open ? noticeInInfo : null
            if (sel === '.surprise') return infoHasReceipt ? stageEl : null
            if (sel === '.receipt') return infoHasReceipt ? receiptEl : null
            if (sel === '[data-replay]') return null
            if (sel.startsWith('.cta')) return infoHasReceipt ? backBtn : claimBtn
            return null
        },
    })

    const dialog = makeEl({
        open: false,
        scrollTop: 0,
        addEventListener: dialogEvents.addEventListener,
        contains: other => other === dialog || other === closeBtn || info.contains(other),
        showModal() { this.open = true },
        close() { this.open = false; dialogEvents.dispatch('close') },
        querySelector: sel => (sel === '.close' ? closeBtn : null),
    })

    const templates = new Map([
        ['help', { id: 'help', content: { cloneNode: () => ({}) }, replaceWith() {} }],
        ['day-1', { id: 'day-1', content: { cloneNode: () => ({}) }, replaceWith() {} }],
    ])

    const accountEl = makeEl({ id: 'account' })
    const mainEl = makeEl()

    class FakeDOMParser {
        parseFromString(str) {
            // str encodes new server "now" and "to" as JSON for testing
            const data = JSON.parse(str)
            return {
                body: { dataset: { now: String(data.now) } },
                querySelector: sel => {
                    if (sel === 'template#day-14') return {}
                    if (sel === 'meta[name="csrf-token"]') return { content: data.csrf || 'csrf-2' }
                    if (sel === 'main') {
                        timeEl = data.to != null ? makeEl({ dataset: { to: String(data.to) } }) : null
                        return mainEl
                    }
                    return null
                },
                getElementById: id => (id === 'account' ? accountEl : null),
                querySelectorAll: () => [],
            }
        }
    }

    const document = {
        get hidden() { return hidden },
        get activeElement() { return activeElement },
        body,
        addEventListener: docEvents.addEventListener,
        contains: el => Boolean(el && el.isConnected),
        createElement: () => makeEl({ getContext: () => null }),
        getElementById: id => {
            if (id === 'info') return info
            if (id === 'rules') return rulesBtn
            if (id === 'feedback') return feedbackEl
            if (id === 'account') return accountEl
            return templates.get(id) || null
        },
        querySelector: sel => {
            if (sel === 'dialog') return dialog
            if (sel === 'time') return timeEl
            if (sel === 'meta[name="csrf-token"]') return csrfMeta
            if (sel === 'main') return mainEl
            if (sel === '#profile') return null
            if (sel === '.confetti') return null
            if (sel === '.tile[data-day="1"] .open-day') return openDay1Btn
            if (sel === '.tile[data-day="1"]') return tile1
            return null
        },
        querySelectorAll: sel => {
            if (sel === 'button[data-mode]:not(:disabled)') {
                return [claimBtn, jokerBtn, logoutBtn].filter(b => !b.disabled)
            }
            return []
        },
    }

    const ctx = vm.createContext({
        document,
        window: { addEventListener: winEvents.addEventListener },
        navigator: { get onLine() { return online } },
        performance: { now: () => perfNow },
        DOMParser: FakeDOMParser,
        CSS: { escape: s => String(s) },
        URL,
        URLSearchParams,
        location: {
            href: 'https://tscommunity.es/calendario-navideno',
            search: '',
            replace(u) { replacedUrl = u },
        },
        history: { replaceState() {} },
        matchMedia: () => ({ matches: false }),
        innerWidth: 1280,
        innerHeight: 720,
        devicePixelRatio: 1,
        fetch: async (url, opts) => {
            fetchCalls.push({ url, opts })
            return fetchHandler(url, opts)
        },
        queueMicrotask,
        setInterval(fn, ms) { const id = nextTimer++; intervals.set(id, fn); return id },
        clearInterval(id) { intervals.delete(id) },
        setTimeout(fn, ms) { const id = nextTimer++; timeouts.set(id, { fn, at: perfNow + ms }); return id },
        clearTimeout(id) { timeouts.delete(id) },
        requestAnimationFrame: () => nextTimer++,
        cancelAnimationFrame() {},
    })

    vm.runInContext(scriptSource, ctx)
    const flushAsync = async () => {
        for (let i = 0; i < 6; i++) await new Promise(r => setImmediate(r))
    }

    // 1) Cuenta atrás inicial activa (5000 - 2000 = 3s -> 00:00:03) y pausa al ocultar pestaña.
    assert.equal(timeEl.textContent, '00:00:03')
    assert.equal(intervals.size, 1)
    hidden = true
    docEvents.dispatch('visibilitychange')
    assert.equal(intervals.size, 0, 'detiene el intervalo en pestaña oculta')

    // Reanuda al mostrar sin hacer fetch si solo pasó 1s (< 15s).
    perfNow += 1000
    hidden = false
    docEvents.dispatch('visibilitychange')
    assert.equal(timeEl.textContent, '00:00:02')
    assert.equal(fetchCalls.length, 0)

    // 2) Prevención de bucle de recarga cuando el servidor devuelve un timer ya vencido (to <= now).
    fetchHandler = async () => ({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ now: 5000, to: 5000 }),
    })
    perfNow += 2500
    for (const fn of [...intervals.values()]) fn()
    await flushAsync()
    assert.equal(fetchCalls.length, 1, 'hace 1 refresco al llegar a cero')

    // Ticks subsiguientes cada segundo NO deben disparar otro fetch durante el enfriamiento de 15s.
    for (let s = 0; s < 5; s++) {
        perfNow += 1000
        for (const fn of [...intervals.values()]) fn()
        await flushAsync()
    }
    assert.equal(fetchCalls.length, 1, 'no entra en bucle de recarga cada segundo')

    // 3) Modo sin conexión: clic de usuario avisa en español sin lanzar fetch.
    online = false
    docEvents.dispatch('click', { target: claimBtn })
    await flushAsync()
    assert.equal(fetchCalls.length, 1)
    assert.match(feedbackEl.textContent, /Sin conexión a internet/)

    // 4) Respuesta HTTP 429 HTML del rate limiter: no rompe response.json() y muestra aviso claro.
    online = true
    fetchHandler = async () => ({
        ok: false,
        status: 429,
        text: async () => '<html>Demasiados intentos</html>',
        json: async () => { throw new SyntaxError('Unexpected token <') },
    })
    docEvents.dispatch('click', { target: claimBtn })
    await flushAsync()
    assert.match(feedbackEl.textContent, /Demasiados intentos seguidos/)

    // 5) Doble envío bloqueado mientras una petición está en vuelo + deshabilita botones hermanos.
    let resolveInFlight
    fetchHandler = () => new Promise(resolve => { resolveInFlight = resolve })
    docEvents.dispatch('click', { target: claimBtn })
    assert.equal(claimBtn.disabled, true)
    assert.equal(jokerBtn.disabled, true, 'deshabilita otros botones data-mode durante el envío')
    const callsWhileBusy = fetchCalls.length
    docEvents.dispatch('click', { target: claimBtn })
    assert.equal(fetchCalls.length, callsWhileBusy, 'ignora segundo clic mientras está ocupado')

    // Si el POST devolvió "paid" pero falla el GET de refresco posterior, avisa de que el regalo SÍ se entregó.
    resolveInFlight({ ok: true, status: 200, json: async () => ({ result: 'paid' }) })
    fetchHandler = async () => ({ ok: false, status: 502 })
    await flushAsync()
    assert.match(feedbackEl.textContent, /¡Regalo entregado!/)
    assert.equal(claimBtn.disabled, false)
    assert.equal(jokerBtn.disabled, false)

    // 6) Foco accesible: saltar animación de Inocentes mueve el foco de [data-skip] a [data-back],
    //    y cerrar el diálogo cuando el foco cayó al body restaura el foco a la casilla del día.
    infoHasReceipt = true
    dialog.open = false
    dialog.dataset.day = '1'
    dialog.showModal()
    // Abre con animación sorpresa:
    fetchHandler = async (url) => {
        if (url.endsWith('/reclamar')) return { ok: true, status: 200, json: async () => ({ result: 'paid' }) }
        return { ok: true, status: 200, text: async () => JSON.stringify({ now: 6000, to: 90000 }) }
    }
    claimBtn.classList.add('direct')
    docEvents.dispatch('click', { target: claimBtn })
    await flushAsync()
    // Cambiar de pestaña a media animación no cancela la aparición del recibo.
    const pendingReveals = timeouts.size
    hidden = true
    docEvents.dispatch('visibilitychange')
    assert.ok(pendingReveals > 0)
    assert.equal(timeouts.size, pendingReveals)
    hidden = false
    skipBtn.focus()
    assert.equal(activeElement, skipBtn)
    skipBtn.onclick()
    assert.equal(stageEl.hidden, true)
    assert.equal(activeElement, backBtn, 'mueve el foco al botón visible del recibo al saltar animación')

    activeElement = null // Simula foco perdido tras reemplazo de <main>
    dialog.close()
    await flushAsync()
    assert.equal(activeElement, openDay1Btn, 'restaura el foco a la casilla del día al cerrar el diálogo')

    // 7) Logout mantiene bloqueados los botones mientras location.replace navega.
    fetchHandler = async () => ({ ok: true, status: 200, json: async () => ({ result: 'logout' }) })
    docEvents.dispatch('click', { target: logoutBtn })
    await flushAsync()
    assert.equal(replacedUrl, '/calendario-navideno')
    assert.equal(logoutBtn.disabled, true, 'permanece deshabilitado durante la navegación de salida')
})
