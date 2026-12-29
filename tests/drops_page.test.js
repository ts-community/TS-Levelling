const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const { renderCelebrationPage } = require('../app/celebration-page.js')

function extractScripts(html) {
    return html.split('<script>').slice(1).map(part => part.split('</script>')[0])
}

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

function createCelebrationVm({
    clientNow,
    expiresAt,
    dataNow = null,
    hidden = false,
    online = true,
    hasActions = false,
} = {}) {
    let wallNow = clientNow
    let perfNow = 0
    let nextId = 1
    let reloads = 0
    const intervals = new Map()
    const timeouts = new Map()
    const docEvents = makeEmitter()
    const winEvents = makeEmitter()
    const actionsEvents = makeEmitter()
    const storage = new Map()

    const primaryLink = {
        tagName: 'A',
        target: '',
        attrs: new Map([['href', '/discord?next=%2Fdrop%2F1']]),
        getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null },
        hasAttribute(k) { return this.attrs.has(k) },
        setAttribute(k, v) { this.attrs.set(k, String(v)) },
        removeAttribute(k) { this.attrs.delete(k) },
        closest(sel) { return sel.includes('a') ? this : null },
    }
    const blankLink = {
        tagName: 'A',
        target: '_blank',
        attrs: new Map([['href', 'https://tscommunity.es/discord']]),
        getAttribute(k) { return this.attrs.has(k) ? this.attrs.get(k) : null },
        hasAttribute(k) { return this.attrs.has(k) },
        setAttribute(k, v) { this.attrs.set(k, String(v)) },
        removeAttribute(k) { this.attrs.delete(k) },
        closest(sel) { return sel.includes('a') ? this : null },
    }
    const actionsEl = hasActions ? {
        addEventListener: actionsEvents.addEventListener,
        dispatch: actionsEvents.dispatch,
        contains: el => el === primaryLink || el === blankLink,
        querySelectorAll(sel) {
            if (sel === '[aria-busy="true"]') {
                return [primaryLink, blankLink].filter(el => el.attrs.get('aria-busy') === 'true')
            }
            return []
        },
    } : null

    const countdownEl = expiresAt != null ? {
        dataset: {},
        textContent: '…',
        getAttribute(name) {
            if (name === 'data-expires') return String(expiresAt)
            if (name === 'data-now' && dataNow != null) return String(dataNow)
            return null
        },
    } : null

    const navigator = { onLine: online }
    const document = {
        hidden,
        documentElement: { classList: { toggle() {} } },
        addEventListener: docEvents.addEventListener,
        removeEventListener: docEvents.removeEventListener,
        querySelector: sel => (sel === '.actions' ? actionsEl : null),
        getElementById: id => (id === 'dropCountdown' ? countdownEl : null),
    }
    const window = {
        addEventListener: winEvents.addEventListener,
        removeEventListener: winEvents.removeEventListener,
        matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    }
    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [wallNow])) }
        static now() { return wallNow }
    }

    const ctx = vm.createContext({
        window,
        document,
        navigator,
        Date: FakeDate,
        Math,
        Number,
        String,
        Boolean,
        performance: { now: () => perfNow },
        location: { pathname: '/drop/1/CODE123', reload() { reloads++ } },
        sessionStorage: {
            getItem: k => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
        },
        setInterval(fn, ms) {
            const id = nextId++
            intervals.set(id, { fn, ms })
            return id
        },
        clearInterval(id) { intervals.delete(id) },
        setTimeout(fn, ms) {
            const id = nextId++
            timeouts.set(id, { fn, runAt: perfNow + ms })
            return id
        },
        clearTimeout(id) { timeouts.delete(id) },
        requestAnimationFrame: () => nextId++,
        cancelAnimationFrame() {},
    })

    return {
        run(html) {
            for (const s of extractScripts(html)) vm.runInContext(s, ctx)
        },
        countdownEl,
        primaryLink,
        blankLink,
        actionsEl,
        intervals,
        get reloads() { return reloads },
        jumpWallClock(deltaMs) { wallNow += deltaMs },
        step(ms) {
            perfNow += ms
            wallNow += ms
            for (const [, entry] of [...intervals]) entry.fn()
            for (const [id, t] of [...timeouts]) {
                if (t.runAt <= perfNow) {
                    timeouts.delete(id)
                    t.fn()
                }
            }
        },
        setHidden(val) {
            document.hidden = Boolean(val)
            docEvents.dispatch('visibilitychange')
        },
        setOnline(val) {
            navigator.onLine = Boolean(val)
            winEvents.dispatch(navigator.onLine ? 'online' : 'offline')
        },
        dispatchPageshow() {
            winEvents.dispatch('pageshow')
        },
    }
}

test('celebration-page traduce el título meta del logro oculto al español y evita literales undefined', () => {
    const eggHtml = renderCelebrationPage({
        title: 'Al otro lado',
        badge: 'egg',
        status: 'easter',
        celebration: false,
    })
    assert.match(eggHtml, /<title>Logro oculto - TS Community Brawl<\/title>/)
    assert.doesNotMatch(eggHtml, /<title>Easteregg/i)
    assert.doesNotMatch(eggHtml, /<p>undefined<\/p>/)
})

test('celebration-page corrige desfase de reloj cliente/servidor, saltos de hora, pestaña oculta y modo sin conexión', (t) => {
    const serverTime = 1_800_000_000_000
    const expiresAt = serverTime + 60_000 // Queda 1 minuto real en el servidor
    t.mock.method(Date, 'now', () => serverTime)

    const html = renderCelebrationPage({
        title: 'Drop activo',
        message: 'Premio disponible',
        celebration: false,
        detailsHtml: `<div class="detail dropMetric"><span>Caduca en</span><strong class="countdown" id="dropCountdown" data-expires="${expiresAt}">…</strong></div>`,
    })

    // 1) Reloj del cliente adelantado 10 minutos: no debe mostrar 00:00:00 ni recargar antes de tiempo.
    const aheadEnv = createCelebrationVm({ clientNow: serverTime + 600_000, expiresAt })
    aheadEnv.run(html)
    assert.equal(aheadEnv.countdownEl.textContent, '00:01:00')
    assert.equal(aheadEnv.reloads, 0)

    // Un ajuste hacia atrás no añade tiempo.
    aheadEnv.jumpWallClock(-1_800_000)
    aheadEnv.step(10_000)
    assert.equal(aheadEnv.countdownEl.textContent, '00:00:50')
    assert.equal(aheadEnv.reloads, 0)

    // Tras suspender el equipo, performance.now() puede no haber avanzado: cuenta la hora real y recarga una vez.
    aheadEnv.jumpWallClock(3_600_000)
    aheadEnv.step(1000)
    assert.equal(aheadEnv.countdownEl.textContent, '00:00:00')
    assert.equal(aheadEnv.reloads, 1)

    // 2) Reloj del cliente atrasado 10 minutos: muestra 00:01:00 (no 00:11:00).
    const behindEnv = createCelebrationVm({ clientNow: serverTime - 600_000, expiresAt })
    behindEnv.run(html)
    assert.equal(behindEnv.countdownEl.textContent, '00:01:00')

    // 3) Si caduca sin conexión (offline), conserva la página visible y solo recarga al recuperar red y visibilidad.
    const offlineEnv = createCelebrationVm({ clientNow: serverTime, expiresAt: serverTime + 1000, online: false })
    offlineEnv.run(html)
    offlineEnv.step(1500)
    assert.equal(offlineEnv.countdownEl.textContent, '00:00:00')
    assert.equal(offlineEnv.reloads, 0, 'no debe recargar sin conexión')

    // Si además la pestaña está oculta cuando vuelve la red, espera a que sea visible.
    offlineEnv.setHidden(true)
    offlineEnv.setOnline(true)
    assert.equal(offlineEnv.reloads, 0, 'no debe recargar en pestaña oculta')
    offlineEnv.setHidden(false)
    assert.equal(offlineEnv.reloads, 1, 'recarga una sola vez al estar visible y con red')
})

test('celebration-page bloquea doble clic en acciones de navegación y se restablece en pageshow', () => {
    const html = renderCelebrationPage({
        title: 'Drop',
        message: 'Inicia sesión',
        celebration: false,
        actionsHtml: '<a class="btn-primary" href="/discord?next=%2Fdrop%2F1">Iniciar sesión</a>',
    })
    const env = createCelebrationVm({ clientNow: 1_800_000_000_000, hasActions: true })
    env.run(html)

    const click = (target, extra = {}) => {
        let prevented = false
        env.actionsEl.dispatch('click', {
            button: 0,
            target,
            ...extra,
            get defaultPrevented() { return prevented },
            preventDefault() { prevented = true },
            stopPropagation() {},
        })
        return prevented
    }

    // Los enlaces target="_blank" o con tecla modificadora nunca se bloquean.
    assert.equal(click(env.blankLink), false)
    assert.equal(click(env.primaryLink, { ctrlKey: true }), false)

    // Primer clic normal: permitido y marca aria-busy. Segundo clic seguido: bloqueado.
    assert.equal(click(env.primaryLink), false)
    assert.equal(env.primaryLink.getAttribute('aria-busy'), 'true')
    assert.equal(click(env.primaryLink), true)

    // Al volver atrás desde BFCache (pageshow), desbloquea el botón.
    env.dispatchPageshow()
    assert.equal(env.primaryLink.getAttribute('aria-busy'), null)
    assert.equal(click(env.primaryLink), false)
})
