const { test } = require("node:test")
const assert = require("node:assert/strict")
const vm = require("node:vm")
const { renderCelebrationPage, escapeHtml, createDropRateLimiter, badgeIcon } = require("../app/celebration-page.js")

function extractScripts(html) {
    return html.split('<script>').slice(1).map(part => part.split('</script>')[0])
}

function createBrowserEnv({
    hidden = false,
    reducedMotion = false,
    fineHover = true,
    width = 1280,
    height = 720,
    dpr = 1,
    hasCountdown = false,
    expiresAt = 0,
    hasConfetti = true,
    now = 1_700_000_000_000,
    storage = new Map(),
} = {}) {
    let currentTime = now
    let perfNow = 0
    let nextTimerId = 1
    let nextIntervalId = 1
    let nextRafId = 1
    const timeouts = new Map()
    const intervals = new Map()
    const rafs = new Map()
    const canceledRafs = []
    let reloads = 0
    let getContextCalls = 0
    let clearRectCalls = 0
    let canvasResizeCount = 0

    function makeEmitter() {
        const map = new Map()
        return {
            addEventListener(type, fn) {
                if (!map.has(type)) map.set(type, new Set())
                map.get(type).add(fn)
            },
            removeEventListener(type, fn) {
                map.get(type)?.delete(fn)
            },
            dispatch(type, event = {}) {
                for (const fn of [...(map.get(type) || [])]) fn(event)
            },
            listenerCount(type) {
                return map.get(type)?.size || 0
            },
            totalListeners() {
                let total = 0
                for (const set of map.values()) total += set.size
                return total
            },
        }
    }

    const docEvents = makeEmitter()
    const winEvents = makeEmitter()
    const cardEvents = makeEmitter()

    const motionEmitter = makeEmitter()
    const motionQuery = {
        matches: reducedMotion,
        addEventListener: motionEmitter.addEventListener,
        removeEventListener: motionEmitter.removeEventListener,
        setMatches(value) {
            this.matches = Boolean(value)
            motionEmitter.dispatch("change", { matches: this.matches })
        },
        listenerCount: () => motionEmitter.listenerCount("change"),
    }
    const pointerQuery = { matches: fineHover }

    const rootClasses = new Set()
    const documentElement = {
        classList: {
            toggle(name, force) {
                if (force === undefined) {
                    if (rootClasses.has(name)) { rootClasses.delete(name); return false }
                    rootClasses.add(name)
                    return true
                }
                if (force) rootClasses.add(name)
                else rootClasses.delete(name)
                return Boolean(force)
            },
            contains(name) { return rootClasses.has(name) },
        },
    }

    let styleWrites = 0
    const styleProps = new Map()
    let transformVal = ""
    let willChangeVal = ""
    const card = {
        addEventListener: cardEvents.addEventListener,
        removeEventListener: cardEvents.removeEventListener,
        dispatch: cardEvents.dispatch,
        listenerCount: cardEvents.listenerCount,
        totalListeners: cardEvents.totalListeners,
        getBoundingClientRect: () => ({ left: 100, top: 80, width: 600, height: 420 }),
        style: {
            setProperty(k, v) { styleWrites++; styleProps.set(k, v) },
            get transform() { return transformVal },
            set transform(v) { styleWrites++; transformVal = v },
            get willChange() { return willChangeVal },
            set willChange(v) { styleWrites++; willChangeVal = v },
        },
    }

    const countdownEl = hasCountdown ? {
        dataset: {},
        textContent: "…",
        getAttribute(name) { return name === "data-expires" ? String(expiresAt) : null },
    } : null

    const ctx = {
        setTransform() {},
        clearRect() { clearRectCalls++ },
        save() {},
        translate() {},
        rotate() {},
        scale() {},
        beginPath() {},
        arc() {},
        fill() {},
        fillRect() {},
        restore() {},
        globalAlpha: 1,
        fillStyle: "",
    }
    let canvasW = 0
    let canvasH = 0
    const canvas = hasConfetti ? {
        get width() { return canvasW },
        set width(v) { canvasW = v; canvasResizeCount++ },
        get height() { return canvasH },
        set height(v) { canvasH = v },
        getContext(type) {
            if (type !== "2d") return null
            getContextCalls++
            return ctx
        },
    } : null

    const document = {
        hidden,
        documentElement,
        addEventListener: docEvents.addEventListener,
        removeEventListener: docEvents.removeEventListener,
        querySelector: selector => (selector === ".card" ? card : null),
        getElementById: id => {
            if (id === "confetti") return canvas
            if (id === "dropCountdown") return countdownEl
            return null
        },
    }

    const FakeDate = class extends Date {
        constructor(...args) { super(...(args.length ? args : [currentTime])) }
        static now() { return currentTime }
    }

    const window = {
        innerWidth: width,
        innerHeight: height,
        devicePixelRatio: dpr,
        addEventListener: winEvents.addEventListener,
        removeEventListener: winEvents.removeEventListener,
        matchMedia(query) {
            if (query.includes("prefers-reduced-motion")) return motionQuery
            if (query.includes("pointer: fine")) return pointerQuery
            return { matches: false }
        },
    }

    const context = {
        window,
        document,
        Date: FakeDate,
        Math,
        Number,
        String,
        Boolean,
        Object,
        Set,
        Map,
        performance: { now: () => perfNow },
        location: { pathname: "/drop/1234567890/ABCDEF", reload() { reloads++ } },
        sessionStorage: {
            getItem: k => (storage.has(k) ? storage.get(k) : null),
            setItem: (k, v) => storage.set(k, String(v)),
        },
        setTimeout(fn, delay = 0) {
            const id = nextTimerId++
            timeouts.set(id, { fn, runAt: currentTime + delay })
            return id
        },
        clearTimeout(id) {
            timeouts.delete(id)
        },
        setInterval(fn, delay = 0) {
            const id = nextIntervalId++
            intervals.set(id, { fn, delay: Math.max(1, delay), nextAt: currentTime + Math.max(1, delay) })
            return id
        },
        clearInterval(id) {
            intervals.delete(id)
        },
        requestAnimationFrame(fn) {
            const id = nextRafId++
            rafs.set(id, fn)
            return id
        },
        cancelAnimationFrame(id) {
            if (rafs.delete(id)) canceledRafs.push(id)
        },
    }
    vm.createContext(context)

    function advanceTime(ms) {
        const target = currentTime + ms
        while (true) {
            let nextDue = null
            for (const [id, t] of timeouts) {
                if (t.runAt <= target && (!nextDue || t.runAt < nextDue.at)) {
                    nextDue = { kind: "timeout", id, at: t.runAt }
                }
            }
            for (const [id, it] of intervals) {
                if (it.nextAt <= target && (!nextDue || it.nextAt < nextDue.at)) {
                    nextDue = { kind: "interval", id, at: it.nextAt }
                }
            }
            if (!nextDue) break
            perfNow += nextDue.at - currentTime
            currentTime = nextDue.at
            if (nextDue.kind === "timeout") {
                const entry = timeouts.get(nextDue.id)
                timeouts.delete(nextDue.id)
                entry?.fn()
            } else {
                const entry = intervals.get(nextDue.id)
                if (entry) {
                    entry.nextAt += entry.delay
                    entry.fn()
                }
            }
        }
        perfNow += target - currentTime
        currentTime = target
    }

    function flushRaf(stepMs = 16.667) {
        perfNow += stepMs
        currentTime += stepMs
        const pending = [...rafs.entries()]
        rafs.clear()
        for (const [, fn] of pending) fn(perfNow)
        return pending.length
    }

    function setHidden(value) {
        document.hidden = Boolean(value)
        docEvents.dispatch("visibilitychange")
    }

    return {
        run(html) {
            for (const script of extractScripts(html)) vm.runInContext(script, context)
        },
        window,
        document,
        card,
        canvas,
        countdownEl,
        motionQuery,
        docEvents,
        winEvents,
        rootClasses,
        timeouts,
        intervals,
        rafs,
        canceledRafs,
        advanceTime,
        flushRaf,
        setHidden,
        get reloads() { return reloads },
        get getContextCalls() { return getContextCalls },
        get clearRectCalls() { return clearRectCalls },
        get canvasResizeCount() { return canvasResizeCount },
        get styleWrites() { return styleWrites },
        resetStyleWrites() { styleWrites = 0 },
    }
}

test("conserva contratos públicos, escape y reglas de accesibilidad previas", () => {
    assert.equal(escapeHtml(`"a" & <b'>`), "&quot;a&quot; &amp; &lt;b&#39;&gt;")
    assert.match(badgeIcon("gift"), /<svg[^>]+aria-hidden="true"/)
    assert.equal(typeof createDropRateLimiter, "function")

    const noConfetti = renderCelebrationPage({
        title: "Drop <b>Agotado</b>",
        message: "Sin usos.",
        status: "unknown-status",
        celebration: false,
    })
    assert.match(noConfetti, /<body class="status-info">/)
    assert.match(noConfetti, /<main class="card" aria-labelledby="pageTitle">/)
    assert.match(noConfetti, /<h1 id="pageTitle">Drop &lt;b&gt;Agotado&lt;\/b&gt;<\/h1>/)
    assert.doesNotMatch(noConfetti, /id="confetti"/)

    const claimedDrop = renderCelebrationPage({
        title: "Ya reclamado",
        message: "Listo",
        badge: "gift",
        status: "claimed",
        celebration: "soft",
    })
    assert.match(claimedDrop, /<body class="status-claimed">/)
    assert.match(claimedDrop, /<canvas id="confetti" aria-hidden="true"><\/canvas>/)
    assert.match(claimedDrop, /const mode = 'soft';/)
    assert.match(claimedDrop, /<span class="srOnly">\(se abre en una pestaña nueva\)<\/span>\s*<\/a>/)
})

test("CSS cubre móviles estrechos, textos largos, foco visible y reducción de movimiento", () => {
    const html = renderCelebrationPage({
        title: "SUPER_MEGA_DROP_CON_TITULO_LARGUISIMO_SIN_ESPACIOS_2026",
        kicker: "RECOMPENSA_EXCLUSIVA_DEL_EVENTO_DE_COMUNIDAD",
        message: "Texto largo con enlaces <a href=\"/rango\">ver_rango_completo_del_servidor</a>.",
        status: "success",
        celebration: true,
        detailsHtml: `<div class="detail"><span>Recompensas</span><div class="rewardRow"><b>+50.000 monedas por SuperObjetoUltraLargo</b><small>En tu banco: sustitución completa del objeto por saldo equivalente.</small></div></div>`,
        actionsHtml: `<a class="btn-primary" href="/rango">Iniciar sesión con Discord para reclamar ahora</a><a class="secondary" href="/records">Ver mis records</a>`,
    })

    // Safe areas en los 4 lados y protección frente a scroll horizontal.
    for (const side of ["top", "right", "bottom", "left"]) {
        assert.ok(html.includes(`env(safe-area-inset-${side})`), `falta safe-area-inset-${side}`)
    }
    assert.match(html, /overflow-x:\s*clip/)

    // Breakpoints progresivos para móviles estrechos (hasta 330px) y horizontal bajo.
    assert.match(html, /@media \(max-width:\s*600px\)/)
    assert.match(html, /@media \(max-width:\s*480px\)/)
    assert.match(html, /@media \(max-width:\s*380px\)/)
    assert.match(html, /@media \(max-width:\s*330px\)/)
    assert.match(html, /@media \(max-height:\s*560px\)/)

    // Protección de textos largos en kicker, título, rewardRow y botones.
    assert.match(html, /\.kicker\s*\{[^}]*max-width:\s*100%[^}]*overflow-wrap:\s*anywhere/s)
    assert.match(html, /\.kicker::before\s*\{[^}]*flex:\s*none/s)
    assert.match(html, /\.rewardRow\s*\{[^}]*flex-wrap:\s*wrap[^}]*min-width:\s*0/s)
    assert.match(html, /\.rewardRow b\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/s)
    assert.match(html, /\.rewardRow small\s*\{[^}]*min-width:\s*0[^}]*overflow-wrap:\s*anywhere/s)
    assert.match(html, /\.actions a,\s*\.actions button\s*\{[^}]*max-width:\s*100%[^}]*white-space:\s*normal[^}]*overflow-wrap:\s*anywhere/s)

    // Foco visible de alto contraste y soporte forced-colors.
    assert.match(html, /:is\(a,\s*button,\s*\[tabindex\]\):focus-visible\s*\{[^}]*outline:\s*3px solid #ffffff[^}]*scroll-margin-block:\s*24px/s)
    assert.match(html, /\.actions a:focus-visible[^{]*\{[^}]*outline:\s*3px solid #ffffff/s)
    assert.match(html, /\.communityLink:focus-visible\s*\{[^}]*outline:\s*2\.5px solid #ffffff/s)
    assert.match(html, /@media \(forced-colors:\s*active\)/)

    // Pausa global al ocultar pestaña y desactivación total con reduced-motion.
    assert.match(html, /html\.is-paused \*[^{]*\{\s*animation-play-state:\s*paused !important;/)
    assert.match(html, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*animation:\s*none !important;[\s\S]*transition:\s*none !important;[\s\S]*#confetti\s*\{\s*display:\s*none !important;\s*\}/)
    // La tarjeta no reserva will-change: transform de forma permanente en reposo.
    assert.doesNotMatch(html, /\.card\s*\{[^}]*will-change:\s*transform/s)
})

test("con prefers-reduced-motion activo no inicializa confetti ni tilt", () => {
    const html = renderCelebrationPage({ title: "Drop", message: "Ganado", status: "success", celebration: true })
    const env = createBrowserEnv({ reducedMotion: true })
    env.run(html)

    assert.equal(env.getContextCalls, 0, "no debe pedir contexto 2d")
    assert.equal(env.canvas.width, 0, "no debe reservar buffer de canvas")
    assert.equal(env.timeouts.size, 0, "no debe programar timers de confetti")
    assert.equal(env.rafs.size, 0, "no debe iniciar RAF")
    assert.equal(env.winEvents.listenerCount("resize"), 0, "no debe escuchar resize")
    assert.equal(env.card.totalListeners(), 0, "no debe registrar tilt en la tarjeta")
})

test("activar prefers-reduced-motion dinámicamente detiene confetti y limpia tilt", () => {
    const html = renderCelebrationPage({ title: "Drop", message: "Ganado", status: "success", celebration: true })
    const env = createBrowserEnv({ reducedMotion: false })
    env.run(html)

    // Activa tilt con puntero sobre la tarjeta.
    env.card.dispatch("mouseenter", { clientX: 250, clientY: 180 })
    env.flushRaf()
    assert.match(env.card.style.transform, /perspective\(950px\)/)
    assert.equal(env.card.style.willChange, "transform")

    // Arranca la primera descarga de confetti.
    env.advanceTime(200)
    assert.ok(env.rafs.size > 0, "confetti en marcha")
    assert.ok(env.canvas.width > 0, "canvas dimensionado")

    // El usuario activa reducción de movimiento a mitad de la animación.
    env.motionQuery.setMatches(true)
    assert.equal(env.rafs.size, 0, "RAF de confetti cancelado")
    assert.equal(env.timeouts.size, 0, "timers pendientes cancelados")
    assert.equal(env.canvas.width, 0, "buffer de canvas liberado")
    assert.equal(env.canvas.height, 0)
    assert.equal(env.card.style.transform, "", "tilt limpiado")
    assert.equal(env.card.style.willChange, "", "will-change liberado")

    // Nuevos movimientos de ratón ya no reintroducen tilt.
    env.card.dispatch("mousemove", { clientX: 300, clientY: 200 })
    env.flushRaf()
    assert.equal(env.card.style.transform, "")
})

test("en pestaña oculta pausa animaciones CSS, difiere confetti y no hace trabajo hasta ser visible", () => {
    const html = renderCelebrationPage({ title: "Drop", message: "Ganado", status: "success", celebration: true })
    const env = createBrowserEnv({ hidden: true })
    env.run(html)

    assert.equal(env.rootClasses.has("is-paused"), true, "CSS pausado al abrir oculta")
    assert.equal(env.canvas.width, 0, "no dimensiona canvas mientras está oculta")
    assert.equal(env.timeouts.size, 0, "no programa confetti en pestaña oculta")
    assert.equal(env.rafs.size, 0)

    // Un resize mientras está oculta no debe reservar canvas.
    env.window.innerWidth = 400
    env.winEvents.dispatch("resize")
    env.flushRaf()
    assert.equal(env.canvas.width, 0)

    // Al hacerse visible, arranca limpiamente.
    env.setHidden(false)
    assert.equal(env.rootClasses.has("is-paused"), false)
    assert.ok(env.canvas.width > 0)
    const initialResizes = env.canvasResizeCount

    // Múltiples eventos resize seguidos con mismas dimensiones no reasignan el buffer.
    env.winEvents.dispatch("resize")
    env.winEvents.dispatch("resize")
    env.flushRaf()
    assert.equal(env.canvasResizeCount, initialResizes, "sin reasignar buffer si tamaño y DPR no cambian")

    env.advanceTime(200)
    assert.ok(env.rafs.size > 0, "confetti inicia al mostrarse")

    // Al volver a ocultarse, cancela el RAF inmediatamente.
    env.setHidden(true)
    assert.equal(env.rootClasses.has("is-paused"), true)
    assert.equal(env.rafs.size, 0, "RAF cancelado al ocultarse")
    assert.ok(env.canceledRafs.length > 0)

    // Al regresar, retoma el bucle.
    env.setHidden(false)
    assert.ok(env.rafs.size > 0, "RAF reanudado al volver")
})

test("la lluvia de confetti termina de forma finita y libera canvas y listeners", () => {
    for (const celebration of [true, "soft"]) {
        const html = renderCelebrationPage({ title: "Drop", message: "Premio", status: "success", celebration })
        const env = createBrowserEnv({ width: 390, height: 844, dpr: 2 })
        env.run(html)

        // Deja disparar los temporizadores iniciales (cañones y/o lluvia).
        env.advanceTime(2000)
        assert.ok(env.rafs.size > 0, `celebration=${celebration} debe animar inicialmente`)

        // Simula frames a 32ms (~15s acumulados) hasta que acabe la lluvia y se desvanezcan las piezas.
        let steps = 0
        while (env.rafs.size > 0 && steps < 600) {
            env.flushRaf(32)
            steps++
        }
        assert.ok(steps < 600, `celebration=${celebration} debe finalizar sin bucle infinito (steps=${steps})`)
        assert.equal(env.rafs.size, 0, "sin RAF activo tras terminar")
        assert.equal(env.timeouts.size, 0, "sin timeouts pendientes")
        assert.equal(env.canvas.width, 0, "buffer de canvas liberado al terminar")
        assert.equal(env.canvas.height, 0)
        // Solo queda el listener de resize del tilt (el de confetti ya se quitó).
        assert.equal(env.winEvents.listenerCount("resize"), 1)
    }
})

test("el tilt respeta foco de teclado y evita trabajo en táctil o en reposo", () => {
    const html = renderCelebrationPage({ title: "Drop", message: "Hola", celebration: false })

    // En dispositivo táctil no registra listeners de tilt.
    const touchEnv = createBrowserEnv({ fineHover: false, hasConfetti: false })
    touchEnv.run(html)
    assert.equal(touchEnv.card.totalListeners(), 0)

    // En escritorio, scroll/resize en reposo no escriben estilos innecesariamente.
    const deskEnv = createBrowserEnv({ fineHover: true, hasConfetti: false })
    deskEnv.run(html)
    deskEnv.resetStyleWrites()
    deskEnv.winEvents.dispatch("scroll")
    deskEnv.winEvents.dispatch("resize")
    assert.equal(deskEnv.styleWrites, 0, "sin escrituras de estilo cuando el tilt está inactivo")

    // Al entrar el puntero aplica tilt y al enfocar con teclado (Tab / focusin) lo limpia.
    deskEnv.card.dispatch("mouseenter", { clientX: 500, clientY: 220 })
    deskEnv.flushRaf()
    assert.match(deskEnv.card.style.transform, /perspective\(950px\)/)
    deskEnv.card.dispatch("focusin")
    assert.equal(deskEnv.card.style.transform, "")
    assert.equal(deskEnv.card.style.willChange, "")

    deskEnv.card.dispatch("mouseenter", { clientX: 500, clientY: 220 })
    deskEnv.flushRaf()
    assert.match(deskEnv.card.style.transform, /perspective\(950px\)/)
    deskEnv.winEvents.dispatch("keydown", { key: "Tab" })
    assert.equal(deskEnv.card.style.transform, "")
    assert.equal(deskEnv.card.style.willChange, "")
})

test("la cuenta atrás pausa en pestaña oculta, se detiene al caducar y conserva el tope de recarga", () => {
    const start = 1_700_000_000_000
    const expiresAt = start + 3000
    const html = renderCelebrationPage({
        title: "Drop",
        message: "Activo",
        celebration: false,
        detailsHtml: `<div class="detail dropMetric"><span>Caduca en</span><strong class="countdown" id="dropCountdown" data-expires="${expiresAt}">…</strong></div>`,
    })
    const storage = new Map()
    const env = createBrowserEnv({ now: start, hasCountdown: true, expiresAt, hasConfetti: false, storage })
    env.run(html)

    assert.equal(env.countdownEl.textContent, "00:00:03")
    assert.equal(env.intervals.size, 1, "intervalo activo mientras está visible")

    // Ocultar la pestaña detiene el intervalo para no despertar la CPU cada segundo.
    env.setHidden(true)
    assert.equal(env.intervals.size, 0, "intervalo pausado al ocultar pestaña")

    // Al volver 1 segundo después actualiza inmediatamente y reanuda el intervalo.
    env.advanceTime(1000)
    env.setHidden(false)
    assert.equal(env.countdownEl.textContent, "00:00:02")
    assert.equal(env.intervals.size, 1)

    // Al llegar a cero detiene el intervalo permanentemente y recarga una sola vez.
    env.advanceTime(2500)
    assert.equal(env.countdownEl.textContent, "00:00:00")
    assert.equal(env.countdownEl.dataset.done, "1")
    assert.equal(env.intervals.size, 0, "sin intervalo activo tras caducar")
    assert.equal(env.reloads, 1)

    // Cambiar visibilidad después de caducar no reabre el intervalo ni recarga otra vez.
    env.setHidden(true)
    env.setHidden(false)
    assert.equal(env.intervals.size, 0)
    assert.equal(env.reloads, 1)

    // Dentro de los 30s de enfriamiento, una nueva carga ya caducada no entra en bucle de reload.
    const secondEnv = createBrowserEnv({ now: start + 4000, hasCountdown: true, expiresAt, hasConfetti: false, storage })
    secondEnv.run(html)
    assert.equal(secondEnv.countdownEl.textContent, "00:00:00")
    assert.equal(secondEnv.intervals.size, 0, "no inicia intervalo si ya caducó")
    assert.equal(secondEnv.reloads, 0, "respeta enfriamiento de 30s en sessionStorage")
})
