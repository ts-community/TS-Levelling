const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { withPageMeta } = require('../app/page-meta')

const homeHtmlPath = path.join(__dirname, '../app/html/home.html')
const homeCssPath = path.join(__dirname, '../app/css/home.css')
const homeHtml = fs.readFileSync(homeHtmlPath, 'utf8')
const homeCss = fs.readFileSync(homeCssPath, 'utf8')

function extractInlineScript(html) {
    const scripts = html.split('<script>').slice(1).map(part => part.split('</script>')[0])
    assert.equal(scripts.length, 1, 'home.html debe tener un único script inline')
    return scripts[0]
}

const inlineScript = extractInlineScript(homeHtml)

function createMockEnv({
    homeTopData = undefined,
    search = '',
    origin = 'https://niveles.tscommunity.es',
    onLine = true,
    storageMap = new Map(),
    storageThrows = false,
    fetchImpl = null,
} = {}) {
    let now = 0
    let nextTimerId = 1
    const timers = new Map()
    const windowListeners = new Map()
    const historyCalls = []
    const locationCalls = { replace: [], reload: 0 }

    const doc = {
        activeElement: null,
        body: null,
        _byId: new Map(),
        getElementById(id) {
            return this._byId.get(id) || null
        },
        createElement(tag) {
            return makeElement(tag)
        },
        createTextNode(text) {
            return { nodeType: 3, textContent: String(text), parentNode: null }
        },
    }

    function makeElement(tag, id = '') {
        const attrs = new Map()
        const listeners = new Map()
        let _text = ''
        const el = {
            nodeType: 1,
            tagName: tag.toUpperCase(),
            children: [],
            childNodes: [],
            parentNode: null,
            style: {},
            hidden: false,
            disabled: false,
            type: '',
            href: '',
            src: '',
            alt: '',
            width: 0,
            height: 0,
            decoding: '',
            get id() { return attrs.get('id') || '' },
            set id(value) {
                const prev = attrs.get('id')
                if (prev && doc._byId.get(prev) === el) doc._byId.delete(prev)
                if (value) {
                    attrs.set('id', String(value))
                    doc._byId.set(String(value), el)
                } else {
                    attrs.delete('id')
                }
            },
            get className() { return attrs.get('class') || '' },
            set className(value) { attrs.set('class', String(value)) },
            get firstChild() { return el.childNodes[0] || null },
            get textContent() {
                if (el.childNodes.length === 0) return _text
                return el.childNodes.map(c => c.textContent).join('')
            },
            set textContent(value) {
                for (const child of el.childNodes) child.parentNode = null
                el.childNodes = []
                el.children = []
                _text = String(value ?? '')
            },
            setAttribute(name, value) {
                const val = String(value)
                attrs.set(name, val)
                if (name === 'id') el.id = val
                if (name === 'href') el.href = val
                if (name === 'src') el.src = val
                if (name === 'class') attrs.set('class', val)
            },
            getAttribute(name) {
                if (name === 'href' && el.href) return el.href
                if (name === 'src' && el.src) return el.src
                return attrs.has(name) ? attrs.get(name) : null
            },
            removeAttribute(name) {
                attrs.delete(name)
            },
            appendChild(child) {
                child.parentNode = el
                el.childNodes.push(child)
                if (child.nodeType === 1) el.children.push(child)
                return child
            },
            removeChild(child) {
                const idx = el.childNodes.indexOf(child)
                if (idx >= 0) el.childNodes.splice(idx, 1)
                const cidx = el.children.indexOf(child)
                if (cidx >= 0) el.children.splice(cidx, 1)
                child.parentNode = null
                if (child.id && doc._byId.get(child.id) === child) doc._byId.delete(child.id)
                for (const nested of child.children || []) {
                    if (nested.id && doc._byId.get(nested.id) === nested) doc._byId.delete(nested.id)
                }
                return child
            },
            contains(node) {
                if (node === el) return true
                for (const child of el.childNodes) {
                    if (child === node) return true
                    if (child.nodeType === 1 && child.contains(node)) return true
                }
                return false
            },
            addEventListener(type, fn) {
                if (!listeners.has(type)) listeners.set(type, new Set())
                listeners.get(type).add(fn)
            },
            dispatch(type, event = {}) {
                for (const fn of [...(listeners.get(type) || [])]) fn(event)
            },
            click() {
                if (el.disabled) return
                el.dispatch('click', { target: el })
            },
            focus() {
                doc.activeElement = el
            },
        }
        if (id) el.id = id
        return el
    }

    doc.body = makeElement('body')
    doc.activeElement = doc.body

    const homeTop = makeElement('aside', 'homeTop')
    homeTop.setAttribute('tabindex', '-1')
    const homeTopList = makeElement('ol', 'homeTopList')
    homeTopList.setAttribute('aria-busy', 'true')
    const homeTopFallback = makeElement('div', 'homeTopFallback')
    homeTopFallback.hidden = true
    const homeTopNotice = makeElement('p', 'homeTopNotice')
    homeTopNotice.hidden = true
    const homeTopStatus = makeElement('p', 'homeTopStatus')
    homeTopStatus.textContent = 'Cargando la clasificación…'
    const statMembers = makeElement('b', 'statMembers')
    statMembers.textContent = '—'
    statMembers.setAttribute('aria-label', 'Dato no disponible')
    const statMessages = makeElement('b', 'statMessages')
    statMessages.textContent = '—'
    statMessages.setAttribute('aria-label', 'Dato no disponible')
    const manageLink = makeElement('a', 'manageLink')
    manageLink.setAttribute('href', '/discord?next=%2Frango')
    const manageButtonText = makeElement('span', 'manageButtonText')
    manageButtonText.textContent = 'Iniciar sesión con Discord'
    const addLink = makeElement('a', 'addLink')
    addLink.hidden = true

    doc.body.appendChild(manageLink)
    manageLink.appendChild(manageButtonText)
    doc.body.appendChild(addLink)
    doc.body.appendChild(homeTop)
    homeTop.appendChild(homeTopStatus)
    homeTop.appendChild(homeTopNotice)
    homeTop.appendChild(homeTopList)
    homeTop.appendChild(homeTopFallback)
    homeTop.appendChild(statMembers)
    homeTop.appendChild(statMessages)

    function setTimer(fn, delay) {
        const id = nextTimerId++
        timers.set(id, { id, fn, runAt: now + Math.max(0, Number(delay) || 0) })
        return id
    }
    function clearTimer(id) {
        timers.delete(id)
    }
    async function flushMicrotasks(turns = 4) {
        for (let i = 0; i < turns; i++) await new Promise(resolve => setImmediate(resolve))
    }
    async function advanceTime(ms) {
        const target = now + ms
        while (true) {
            let next = null
            for (const entry of timers.values()) {
                if (entry.runAt <= target && (!next || entry.runAt < next.runAt)) next = entry
            }
            if (!next) break
            timers.delete(next.id)
            now = next.runAt
            next.fn()
            await flushMicrotasks()
        }
        now = target
        await flushMicrotasks()
    }

    const navigatorObj = { onLine }
    const localStorageObj = {
        getItem(k) {
            if (storageThrows) throw new Error('blocked')
            return storageMap.has(k) ? storageMap.get(k) : null
        },
        removeItem(k) {
            if (storageThrows) throw new Error('blocked')
            storageMap.delete(k)
        },
    }
    const locationObj = {
        origin,
        search,
        href: origin + '/' + search,
        replace(url) { locationCalls.replace.push(url) },
        reload() { locationCalls.reload++ },
    }
    const historyObj = {
        replaceState(state, title, url) { historyCalls.push({ state, title, url }) },
    }

    const fetchCalls = []
    const defaultFetch = (url, options = {}) => {
        fetchCalls.push({ url, options })
        if (fetchImpl) return fetchImpl(url, options)
        return new Promise(() => {})
    }

    const win = {
        __HOME_TOP__: homeTopData,
        document: doc,
        navigator: navigatorObj,
        localStorage: localStorageObj,
        location: locationObj,
        history: historyObj,
        fetch: defaultFetch,
        URL,
        URLSearchParams,
        Intl,
        AbortController,
        setTimeout: setTimer,
        clearTimeout: clearTimer,
        addEventListener(type, fn) {
            if (!windowListeners.has(type)) windowListeners.set(type, new Set())
            windowListeners.get(type).add(fn)
        },
        dispatchEvent(type) {
            for (const fn of [...(windowListeners.get(type) || [])]) fn({})
        },
    }
    win.window = win
    win.globalThis = win

    vm.runInNewContext(inlineScript, win)

    return {
        window: win,
        document: doc,
        navigator: navigatorObj,
        fetchCalls,
        historyCalls,
        locationCalls,
        advanceTime,
        flushMicrotasks,
        elements: {
            homeTop,
            homeTopList,
            homeTopFallback,
            homeTopNotice,
            homeTopStatus,
            statMembers,
            statMessages,
            manageLink,
            manageButtonText,
            addLink,
        },
    }
}

function makeJsonResponse(data, { ok = true, status = 200 } = {}) {
    return {
        ok,
        status,
        async json() { return data },
    }
}

test('home.html mantiene SEO, accesibilidad semántica, noscript y elimina scripts bloqueantes innecesarios', () => {
    const withMeta = withPageMeta(homeHtml, '/')
    assert.match(withMeta, /<link rel="canonical" href="https:\/\/niveles\.tscommunity\.es\/">/)
    assert.match(homeHtml, /<section class="homeIntro" aria-labelledby="heroTitle">/)
    assert.match(homeHtml, /<h1 class="heroTitle heading-gradient" id="heroTitle">/)
    assert.match(homeHtml, /<aside class="homeTop" id="homeTop" aria-labelledby="homeTopTitle" tabindex="-1">/)
    assert.match(homeHtml, /id="homeTopStatus"[^>]*role="status"[^>]*aria-live="polite"[^>]*aria-atomic="true"/)
    assert.match(homeHtml, /id="homeTopNotice"[^>]*hidden/)
    assert.match(homeHtml, /id="homeTopFallback"[^>]*hidden/)
    assert.match(homeHtml, /<noscript><style>\.homePage #homeTopList\{display:none\}<\/style><\/noscript>/)
    assert.match(homeHtml, /<noscript><div class="homeTopEmpty">/)
    assert.match(homeHtml, /<a\b[^>]*rel="noopener noreferrer"[^>]*id="addLink"/)
    assert.match(homeHtml, /abre en una pestaña nueva/)
    assert.match(homeHtml, /Ver todo<span class="homeSrOnly"> en la clasificación<\/span>/)
    assert.match(homeHtml, /id="statMembers"[^>]*aria-label="Dato no disponible"/)
    assert.match(homeHtml, /id="statMessages"[^>]*aria-label="Dato no disponible"/)
    assert.doesNotMatch(homeHtml, /jquery-3\.6\.0\.min\.js/, 'no debe bloquear la portada descargando jQuery')
    assert.doesNotMatch(homeHtml, /src="\/polaris\.js"/, 'no debe bloquear la portada descargando /polaris.js')
})

test('home.css cubre nombres largos, foco visible, botones de reintento, móviles estrechos, movimiento reducido y forced-colors', () => {
    assert.match(homeCss, /\.homePage \[hidden\]\s*\{\s*display:\s*none\s*!important;/)
    assert.match(homeCss, /\.homePage a:focus-visible,\s*\.homePage button:focus-visible/)
    assert.match(homeCss, /\.homePage \.homeTop:focus-visible/)
    assert.match(homeCss, /\.homePage #homeTopList \.nm\s*\{[^}]*min-width:\s*0;[^}]*white-space:\s*nowrap;[^}]*overflow:\s*hidden;[^}]*text-overflow:\s*ellipsis;[^}]*unicode-bidi:\s*isolate;/)
    assert.match(homeCss, /\.homePage \.homeStats\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/)
    assert.match(homeCss, /\.homePage \.homeRetryBtn,\s*\.homePage \.homeEmptyLink\s*\{[^}]*min-height:\s*44px;/)
    assert.match(homeCss, /@media \(max-width: 560px\)/)
    assert.match(homeCss, /@media \(max-width: 380px\)[\s\S]*grid-template-columns:\s*22px 30px minmax\(0, 1fr\) auto/)
    assert.match(homeCss, /@media \(prefers-reduced-motion: reduce\)/)
    assert.match(homeCss, /@media \(forced-colors: active\)[\s\S]*\.homeRetryBtn/)
})

test('en conexión lenta muestra aviso tras 4s sin cancelar la petición y pinta los datos cuando llegan', async () => {
    let resolveTop
    let topSignal
    const env = createMockEnv({
        fetchImpl(url, options) {
            if (url.startsWith('/api/leaderboard')) {
                topSignal = options.signal
                return new Promise(resolve => { resolveTop = resolve })
            }
            return Promise.resolve(makeJsonResponse({ login: null, botPublic: false }))
        },
    })

    await env.flushMicrotasks()
    assert.equal(env.elements.homeTopList.getAttribute('aria-busy'), 'true')
    assert.equal(env.elements.homeTopList.children.length, 5)
    assert.equal(env.elements.homeTopNotice.hidden, true)

    await env.advanceTime(3999)
    assert.equal(env.elements.homeTopNotice.hidden, true)

    await env.advanceTime(1)
    assert.equal(env.elements.homeTopNotice.hidden, false)
    assert.match(env.elements.homeTopNotice.textContent, /conexión va lenta/i)
    assert.match(env.elements.homeTopStatus.textContent, /conexión va lenta/i)
    assert.equal(topSignal.aborted, false, 'el aviso de lentitud no debe abortar la petición en curso')

    await env.advanceTime(5000)
    resolveTop(makeJsonResponse({
        guild: { members: 1450, totalMessages: 98500 },
        leaderboard: [
            { nickname: 'Alpha', xp: 25000, avatar: 'https://cdn.discordapp.com/avatars/1/a.png' },
            { displayName: 'Beta', xp: 12500, avatar: '/assets/avatar.png' },
        ],
    }))
    await env.flushMicrotasks()

    assert.equal(env.elements.homeTopNotice.hidden, true)
    assert.equal(env.elements.homeTopList.hidden, false)
    assert.equal(env.elements.homeTopList.getAttribute('aria-busy'), 'false')
    assert.equal(env.elements.homeTopList.children.length, 2)
    assert.equal(env.elements.statMembers.textContent, (1450).toLocaleString('es-ES'))
    assert.equal(env.elements.statMembers.getAttribute('aria-label'), null)
    assert.match(env.elements.statMessages.textContent, /98,5/)
    assert.equal(env.elements.statMessages.getAttribute('aria-label'), null)
    assert.equal(env.elements.homeTopStatus.textContent, 'Clasificación cargada')
})

test('si la conexión agota el tiempo de espera, muestra error claro y permite reintentar sin recargar', async () => {
    let topAttempt = 0
    const signals = []
    let resolveSecond
    const env = createMockEnv({
        fetchImpl(url, options) {
            if (url.startsWith('/api/leaderboard')) {
                topAttempt++
                signals.push(options.signal)
                if (topAttempt === 1) {
                    return new Promise((_, reject) => {
                        options.signal.addEventListener('abort', () => {
                            const err = new Error('aborted')
                            err.name = 'AbortError'
                            reject(err)
                        })
                    })
                }
                return new Promise(resolve => { resolveSecond = resolve })
            }
            return Promise.resolve(makeJsonResponse({ login: null, botPublic: false }))
        },
    })

    await env.advanceTime(25000)
    assert.equal(signals[0].aborted, true)
    assert.equal(env.elements.homeTopNotice.hidden, true)
    assert.equal(env.elements.homeTopList.hidden, true)
    assert.equal(env.elements.homeTopList.getAttribute('aria-busy'), 'false')
    assert.equal(env.elements.homeTopFallback.hidden, false)
    assert.match(env.elements.homeTopFallback.className, /homeTopError/)

    const errorMsg = env.document.getElementById('homeTopErrorMsg')
    const retryBtn = env.document.getElementById('homeTopRetry')
    assert.ok(errorMsg && retryBtn)
    assert.match(errorMsg.textContent, /tardando demasiado/i)
    assert.equal(retryBtn.getAttribute('aria-describedby'), 'homeTopErrorMsg')
    assert.equal(env.elements.statMembers.textContent, '—')
    assert.equal(env.elements.statMessages.textContent, '—')

    // Reintentar con foco en el botón: no recarga, lanza petición fresca con cache no-store y no duplica si se pulsa de nuevo
    retryBtn.focus()
    retryBtn.click()
    retryBtn.click()
    await env.flushMicrotasks()

    assert.equal(env.locationCalls.reload, 0)
    assert.equal(topAttempt, 2)
    assert.equal(env.document.activeElement, env.elements.homeTop)
    const retryCall = env.fetchCalls.filter(c => c.url.startsWith('/api/leaderboard'))[1]
    assert.equal(retryCall.options.credentials, 'omit')
    assert.equal(retryCall.options.cache, 'no-store')
    assert.equal(env.elements.homeTopList.hidden, false)
    assert.equal(env.elements.homeTopList.getAttribute('aria-busy'), 'true')
    assert.match(env.elements.homeTopStatus.textContent, /Reintentando/i)

    resolveSecond(makeJsonResponse({
        guild: { members: 500, totalMessages: 12000 },
        leaderboard: [{ nickname: 'Recuperado', xp: 4200 }],
    }))
    await env.flushMicrotasks()

    assert.equal(env.locationCalls.reload, 0)
    assert.equal(env.elements.homeTopFallback.hidden, true)
    assert.equal(env.elements.homeTopList.hidden, false)
    assert.equal(env.elements.homeTopList.children.length, 1)
    assert.equal(env.elements.homeTopList.children[0].children[2].textContent, 'Recuperado')
    assert.equal(env.elements.statMembers.textContent, '500')
})

test('gestiona errores HTTP/apiError/offline, conserva foco sin robarlo y se recupera al volver la red (online)', async () => {
    let mode = 'http503'
    let pendingReject = null
    const env = createMockEnv({
        fetchImpl(url) {
            if (url.startsWith('/api/leaderboard')) {
                if (mode === 'http503') return Promise.resolve(makeJsonResponse({ message: 'busy' }, { ok: false, status: 503 }))
                if (mode === 'apiError') return Promise.resolve(makeJsonResponse({ apiError: true, message: 'Discord caído' }))
                if (mode === 'pendingOffline') return new Promise((_, reject) => { pendingReject = reject })
                return Promise.resolve(makeJsonResponse({
                    guild: { members: 321, totalMessages: 4500 },
                    leaderboard: [{ username: 'OnlineUser', xp: 900 }],
                }))
            }
            return Promise.resolve(makeJsonResponse({ login: null, botPublic: false }))
        },
    })

    await env.flushMicrotasks()
    assert.equal(env.elements.homeTopFallback.hidden, false)
    assert.equal(env.document.getElementById('homeTopErrorMsg').textContent, 'No se pudo cargar el top.')

    // Reintentar con foco en el botón y fallo consecutivo -> devuelve foco al nuevo botón de reintento
    mode = 'apiError'
    const firstRetry = env.document.getElementById('homeTopRetry')
    firstRetry.focus()
    firstRetry.click()
    await env.flushMicrotasks()
    const secondRetry = env.document.getElementById('homeTopRetry')
    assert.ok(secondRetry)
    assert.equal(env.document.activeElement, secondRetry)

    // Si el usuario mueve el foco fuera mientras reintenta, un error tardío no le roba el foco
    mode = 'pendingOffline'
    secondRetry.focus()
    secondRetry.click()
    env.elements.manageLink.focus()
    env.navigator.onLine = false
    pendingReject(new Error('network'))
    await env.flushMicrotasks()

    assert.equal(env.document.activeElement, env.elements.manageLink)
    assert.match(env.document.getElementById('homeTopErrorMsg').textContent, /Sin conexión/i)

    // Al volver la conexión, se recupera automáticamente sin recargar
    mode = 'ok'
    env.navigator.onLine = true
    env.window.dispatchEvent('online')
    await env.flushMicrotasks()

    assert.equal(env.locationCalls.reload, 0)
    assert.equal(env.elements.homeTopFallback.hidden, true)
    assert.equal(env.elements.homeTopList.hidden, false)
    assert.equal(env.elements.homeTopList.children[0].children[2].textContent, 'OnlineUser')
})

test('usa window.__HOME_TOP__ al instante, soporta ranking vacío y recurre a la red si viene corrupto', async () => {
    const preloaded = createMockEnv({
        homeTopData: {
            guild: { members: 0, totalMessages: '' },
            leaderboard: [],
        },
    })
    await preloaded.flushMicrotasks()
    assert.equal(preloaded.fetchCalls.filter(c => c.url.startsWith('/api/leaderboard')).length, 0)
    assert.equal(preloaded.elements.homeTopList.hidden, true)
    assert.equal(preloaded.elements.homeTopFallback.hidden, false)
    assert.match(preloaded.elements.homeTopFallback.textContent, /Todavía no hay miembros/)
    assert.equal(preloaded.elements.statMembers.textContent, '0')
    assert.equal(preloaded.elements.statMessages.textContent, '—', 'cadena vacía nunca debe mostrarse como 0')

    const malformed = createMockEnv({
        homeTopData: { invalid: true },
        fetchImpl(url) {
            if (url.startsWith('/api/leaderboard')) {
                return Promise.resolve(makeJsonResponse({
                    guild: { members: 42, totalMessages: 900 },
                    leaderboard: [{ displayName: 'FallbackNet', xp: 100 }],
                }))
            }
            return Promise.resolve(makeJsonResponse({ login: null, botPublic: false }))
        },
    })
    await malformed.flushMicrotasks()
    assert.equal(malformed.fetchCalls.filter(c => c.url.startsWith('/api/leaderboard')).length, 1)
    assert.equal(malformed.elements.homeTopList.children[0].children[2].textContent, 'FallbackNet')
})

test('maneja nombres muy largos, RTL, espacios/saltos, payloads XSS, avatares inseguros y errores de imagen sin bucle', async () => {
    const longUnbroken = 'SuperUltraMegaNombreSinEspaciosDeOchentaCaracteresParaEstresarElContenedor1234567890'
    const xssName = '<img src=x onerror="alert(1)"> & "comillas"'
    const rtlName = 'مرحبا_بالعالم_اسم_طويل_جدا_جدا'

    const env = createMockEnv({
        homeTopData: {
            guild: { members: 10, totalMessages: 100 },
            leaderboard: [
                { nickname: longUnbroken, xp: 10000, avatar: 'https://cdn.discordapp.com/avatars/1/ok.png' },
                { nickname: '   \n\t  ', displayName: '  Jugador\n  con   espacios  ', xp: 5000, avatar: 'javascript:alert(1)' },
                { nickname: xssName, xp: 2500, avatar: '//evil.example/a.png' },
                { nickname: rtlName, xp: -50, avatar: '/assets/custom.png' },
                { nickname: '   ', displayName: '', username: '', xp: NaN, avatar: '' },
            ],
        },
    })
    await env.flushMicrotasks()

    const rows = env.elements.homeTopList.children
    assert.equal(rows.length, 5)

    // 1. Nombre larguísimo: conserva nombre completo en title y textContent, con dir="auto"
    const nm0 = rows[0].children[2]
    assert.equal(nm0.textContent, longUnbroken)
    assert.equal(nm0.getAttribute('title'), longUnbroken)
    assert.equal(nm0.getAttribute('dir'), 'auto')
    assert.match(rows[0].getAttribute('style'), /--p:100%/)

    // 2. Whitespace-only nickname cae a displayName normalizado y bloquea javascript: en avatar
    const img1 = rows[1].children[1]
    const nm1 = rows[1].children[2]
    assert.equal(nm1.textContent, 'Jugador con espacios')
    assert.equal(img1.src, '/assets/avatar.png')

    // 3. Payload XSS queda como texto literal sin inyectar nodos HTML y bloquea protocol-relative //evil
    const img2 = rows[2].children[1]
    const nm2 = rows[2].children[2]
    assert.equal(nm2.textContent, xssName)
    assert.equal(nm2.children.length, 0)
    assert.equal(img2.src, '/assets/avatar.png')

    // 4. RTL con dir="auto", XP negativo acotado a 0 y fallback de error de imagen sin bucle
    const img3 = rows[3].children[1]
    const nm3 = rows[3].children[2]
    const lv3 = rows[3].children[3]
    assert.equal(nm3.textContent, rtlName)
    assert.equal(nm3.getAttribute('dir'), 'auto')
    assert.equal(lv3.textContent, '0 XP')
    assert.match(rows[3].getAttribute('style'), /--p:0%/)
    assert.equal(img3.src, '/assets/custom.png')
    img3.dispatch('error')
    assert.equal(img3.src, '/assets/avatar.png')
    // Un segundo error no vuelve a reescribir src en bucle
    img3.src = '/assets/sentinel.png'
    img3.dispatch('error')
    assert.equal(img3.src, '/assets/sentinel.png')

    // 5. Todos vacíos -> "Miembro"
    assert.equal(rows[4].children[2].textContent, 'Miembro')
})

test('conserva el flujo ?authorized (seguro contra open-redirect) y los estados del botón /api/loggedin', async () => {
    const redirected = createMockEnv({
        search: '?authorized=1',
        storageMap: new Map([['polaris_url', '/clasificacion?sort=monthly']]),
        homeTopData: { guild: { members: 1, totalMessages: 1 }, leaderboard: [] },
        fetchImpl: () => Promise.resolve(makeJsonResponse({ login: { id: '42' }, botPublic: true })),
    })
    await redirected.flushMicrotasks()
    assert.deepEqual(redirected.historyCalls, [{ state: null, title: '', url: '/' }])
    assert.deepEqual(redirected.locationCalls.replace, ['https://niveles.tscommunity.es/clasificacion?sort=monthly'])
    assert.equal(redirected.elements.manageLink.getAttribute('href'), '/rango')
    assert.equal(redirected.elements.manageButtonText.textContent, 'Ver mi progreso')
    assert.equal(redirected.elements.addLink.hidden, false)

    const blockedExternal = createMockEnv({
        search: '?authorized=1',
        storageMap: new Map([['polaris_url', '//evil.example/phish']]),
        homeTopData: { guild: { members: 1, totalMessages: 1 }, leaderboard: [] },
        fetchImpl: () => Promise.reject(new Error('offline')),
    })
    await blockedExternal.flushMicrotasks()
    assert.deepEqual(blockedExternal.locationCalls.replace, [])
    assert.equal(blockedExternal.elements.manageLink.getAttribute('href'), '/rango')
    assert.equal(blockedExternal.elements.manageButtonText.textContent, 'Ver mi rango')

    const noStorage = createMockEnv({
        search: '?authorized=1',
        storageThrows: true,
        homeTopData: { guild: { members: 1, totalMessages: 1 }, leaderboard: [] },
        fetchImpl: () => Promise.resolve(makeJsonResponse({ login: null, botPublic: false })),
    })
    await noStorage.flushMicrotasks()
    assert.equal(noStorage.elements.manageLink.getAttribute('href'), '/discord?next=%2Frango')
    assert.equal(noStorage.elements.manageButtonText.textContent, 'Iniciar sesión con Discord')
})
