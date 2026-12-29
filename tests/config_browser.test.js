// Carga config.html con jQuery real en Chrome sin interfaz. Todas las peticiones se
// interceptan y responden con datos inventados: no hay servidor, base de datos ni red.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { StringDecoder } = require('node:string_decoder')

const root = path.join(__dirname, '..')
const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser']
    .find(file => file && fs.existsSync(file))
const ROLE = '111111111111111111', CHANNEL = '222222222222222222', USER = '333333333333333333'

function settings() {
    return {
        enabled: true, gain: { min: 50, max: 100, time: 60 }, curve: { 1: 100, 2: 50, 3: 1 }, rounding: 100, maxLevel: 1000,
        rewardSyncing: { sync: 'level', noManual: false, noWarning: false },
        levelUp: { enabled: true, embed: false, rewardRolesOnly: false, message: 'Hola', channel: 'current', multiple: 1, multipleUntil: 20 },
        multipliers: { roles: [{ id: ROLE, boost: 2 }], rolePriority: 'largest', channels: [{ id: CHANNEL, boost: 1.5 }], channelStacking: 'multiply' },
        rewards: [{ id: ROLE, level: 5, keep: false }],
        leaderboard: { disabled: false, ephemeral: false, hideRoles: false, maxEntries: 0, private: false, minLevel: 0, embedColor: -1 },
        rankCard: { disabled: false, hideCooldown: false, ephemeral: false, relativeLevel: false, embedColor: -1 },
        hideMultipliers: false, manualPerms: false
    }
}

async function openPanel(t) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'config-test-'))
    const proc = spawn(chrome, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`,
        '--no-first-run', '--disable-gpu', '--disable-background-networking'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
    const pending = new Map(), posts = [], errors = []
    let nextID = 0, buffer = '', sessionId
    const closed = new Promise(resolve => proc.once('close', resolve))
    const rejectPending = error => {
        for (const task of pending.values()) task.reject(error)
        pending.clear()
    }
    proc.once('error', rejectPending)
    proc.stdio[3].on('error', rejectPending)
    proc.once('exit', () => rejectPending(new Error('Chrome se cerró antes de responder')))
    const send = (method, params = {}) => new Promise((resolve, reject) => {
        if (proc.exitCode !== null || proc.signalCode) return reject(new Error('Chrome no está disponible'))
        pending.set(++nextID, { resolve, reject })
        proc.stdio[3].write(JSON.stringify({ id: nextID, method, params, sessionId }) + '\0')
    })
    t.after(async () => {
        sessionId = undefined
        const timer = setTimeout(() => proc.kill('SIGKILL'), 5000)
        send('Browser.close').catch(() => {})
        await closed
        clearTimeout(timer)
        await fs.promises.rm(profile, { recursive: true, force: true, maxRetries: 8 })
    })

    function respond({ requestId, request }) {
        const url = new URL(request.url)
        let status = 200, type = 'application/json', body = ''
        const file = url.pathname === '/ajustes' ? 'app/html/config.html'
            : url.pathname === '/polaris.js' ? 'app/js/extras.js'
            : /^\/(js\/vendor|css)\/[\w.-]+$/.test(url.pathname) ? 'app' + url.pathname : null
        if (url.host !== 'panel.test') status = 404
        else if (file) {
            body = fs.readFileSync(path.join(root, file))
            type = file.endsWith('.html') ? 'text/html; charset=utf-8' : file.endsWith('.css') ? 'text/css' : 'text/javascript'
        } else if (request.method === 'POST') {
            posts.push({ path: url.pathname, body: JSON.parse(request.postData) })
            body = url.pathname === '/api/settings' ? 'cool and good' : 'ok'
            type = 'text/plain'
        } else if (url.pathname === '/api/settings') {
            body = JSON.stringify({
                settings: settings(), guild: { id: '42', name: 'Pruebas', members: 3 }, ownedServers: [],
                roles: [{ id: ROLE, name: 'Veterano', color: '#000000', grantable: true }],
                channels: [{ id: CHANNEL, name: 'general', type: 'channel' }],
                curvePresets: require('../json/curve_presets.json')
            })
        } else status = 404
        send('Fetch.fulfillRequest', { requestId, responseCode: status, responseHeaders: [{ name: 'Content-Type', value: type }],
            body: Buffer.from(body).toString('base64') }).catch(() => {})
    }

    const decoder = new StringDecoder('utf8')
    proc.stdio[4].on('data', chunk => {
        const parts = (buffer + decoder.write(chunk)).split('\0')
        buffer = parts.pop()
        for (const message of parts.map(JSON.parse)) {
            if (message.method === 'Fetch.requestPaused') respond(message.params)
            else if (message.method === 'Runtime.exceptionThrown') errors.push(message.params.exceptionDetails.exception?.description)
            else if (pending.has(message.id)) {
                const { resolve, reject } = pending.get(message.id)
                pending.delete(message.id)
                message.error ? reject(new Error(message.error.message)) : resolve(message.result)
            }
        }
    })

    const { targetId } = await send('Target.createTarget', { url: 'about:blank' })
    sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setFocusEmulationEnabled', { enabled: true })
    await send('Fetch.enable', { patterns: [{ urlPattern: '*' }] })
    await send('Page.addScriptToEvaluateOnNewDocument', {
        source: 'window.alerts = []; window.alert = m => alerts.push(m); window.confirm = () => true'
    })
    await send('Page.navigate', { url: 'https://panel.test/ajustes' })

    async function run(expression) {
        const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text)
        return result.value
    }
    async function until(expression) {
        for (let i = 0; i < 200; i++) {
            if (await run(expression).catch(() => false)) return
            await new Promise(resolve => setTimeout(resolve, 25))
        }
        throw new Error('Sin respuesta: ' + expression + ' ' + errors.join('\n'))
    }
    async function press(key) {
        const code = { Enter: 13, ' ': 32, Tab: 9 }[key]
        const text = key === 'Enter' ? '\r' : key === ' ' ? ' ' : undefined
        await send('Input.dispatchKeyEvent', { type: 'keyDown', key, windowsVirtualKeyCode: code, text })
        await send('Input.dispatchKeyEvent', { type: 'keyUp', key, windowsVirtualKeyCode: code })
    }
    const tab = name => run(`$('.category[category="${name}"]').trigger('click')`)
    const edit = (selector, value) => run(`{ const e = document.querySelector('${selector}'); e.focus(); e.value = ${JSON.stringify(value)}; e.blur() }`)

    await until(`window.$ && $('#everything').is(':visible')`)
    return { run, until, press, tab, edit, posts, errors }
}

test('Panel de ajustes en un navegador', { timeout: 30000, skip: !chrome && 'sin Chrome ni Chromium' }, async t => {
    const { run, until, press, tab, edit, posts, errors } = await openPanel(t)
    const value = selector => run(`document.querySelector('${selector}').value`)
    const reset = () => run('alerts.length = 0')

    await t.test('todos los controles de formulario tienen nombre accesible', async () => {
        assert.deepEqual(await run(`[...document.querySelectorAll('#everything input, #everything select, #everything textarea')]
            .filter(e => !e.getAttribute('aria-label') && !(e.labels && [...e.labels].some(l => l.textContent.trim())))
            .map(e => e.outerHTML)`), [])
    })

    await t.test('un máximo fuera de rango se ajusta antes de intercambiarlo con el mínimo', async () => {
        await tab('xp')
        await edit('#num_max', '-5')
        assert.equal(await value('#num_min'), '0')
        assert.equal(await value('#num_max'), '50')
        await edit('#num_min', '9000')
        assert.equal(await value('#num_min'), '50')
        assert.equal(await value('#num_max'), '5000')
    })

    await t.test('el nivel máximo no admite 0', async () => {
        await tab('advanced')
        await edit('[db="maxLevel"]', '0')
        assert.equal(await value('[db="maxLevel"]'), '1')
    })

    await t.test('las celdas se editan con teclado, aceptan coma y conservan el foco', async () => {
        await tab('multipliers')
        await run(`document.querySelector('.roleMultiplierAmount').focus(); document.querySelector('.roleMultiplierAmount').textContent = '2,5'`)
        await press('Enter')
        await until(`document.querySelector('.roleMultiplierAmount').textContent === '2.5' && document.activeElement.classList.contains('roleMultiplierAmount')`)
        await run(`document.activeElement.textContent = 'mucho'; document.activeElement.blur()`)
        assert.equal(await run(`document.querySelector('.roleMultiplierAmount').textContent`), '2.5x')
    })

    await t.test('los botones de las tablas responden al teclado', async () => {
        await tab('rewardroles')
        await run(`document.querySelector('.toggleRow[tr="keep"]').focus()`)
        await press(' ')
        assert.deepEqual(await run(`[document.activeElement.getAttribute('tr'), document.activeElement.getAttribute('aria-pressed')]`), ['keep', 'true'])
        await tab('multipliers')
        await run(`document.querySelector('.deleteChannelMultiplier').focus()`)
        await press('Enter')
        assert.equal(await run(`$('#channelMultiplierCount').text()`), '0')
        assert.equal(await run(`document.activeElement.id`), 'channelMultiplierSelect')
    })

    await t.test('añadir sin datos explica el motivo', async () => {
        await reset()
        await run(`$('#addRewardRole, #addRoleMultiplier, #addChannelMultiplier').trigger('click')`)
        assert.equal(await run('alerts.length'), 3)
    })

    await t.test('no se envían embeds ni mensajes que el servidor borraría o recortaría', async () => {
        await tab('levelup')
        const sent = posts.length
        await run(`document.querySelector('#toggleLvlUpEmbed').click()`)
        for (const text of ['', '{"embeds":[null]}', '{"embeds":[]}', 'no es json']) {
            await reset()
            await edit('#lvlUpEmbed', text)
            await run(`$('#saveChanges').trigger('click')`)
            assert.match(await run('alerts.join()'), /no válidos/, text)
        }
        await run(`document.querySelector('#toggleLvlUpEmbed').click()`)
        await reset()
        await edit('#lvlUpMessage', 'a'.repeat(6001))
        await run(`$('#saveChanges').trigger('click')`)
        assert.match(await run('alerts.join()'), /6000/)
        assert.equal(posts.length, sent)
        await edit('#lvlUpMessage', 'Hola')
    })

    await t.test('guardar confirma el estado', async () => {
        await run(`$('#saveChanges').trigger('click')`)
        await until(`$('#saveStatus').text() === 'Cambios guardados'`)
        assert.equal(posts.at(-1).body['gain.max'], 5000)
    })

    async function importFile(content) {
        await reset()
        await run(`{ const files = new DataTransfer(); files.items.add(new File([${JSON.stringify(content)}], 'datos.json'));
            document.querySelector('#importJSONFile').files = files.files; $('#confirmBotImport').trigger('click') }`)
    }

    await t.test('un archivo que no contiene datos válidos no se envía', async () => {
        await tab('data')
        const sent = posts.length
        for (const content of ['42', '"texto"', '[]', '[{"id":"x","xp":1}]', '{mal']) {
            await importFile(content)
            await until('alerts.length === 1')
            assert.match(await run('alerts[0]'), /No se pudo procesar/, content)
        }
        assert.equal(posts.length, sent)
    })

    await t.test('el .json descargado se puede volver a importar', async () => {
        // La página se recarga al terminar, así que se comprueba la petición enviada
        const sent = posts.length
        await importFile(JSON.stringify([{ id: USER, xp: 0 }]))
        for (let i = 0; i < 200 && posts.length === sent; i++) await new Promise(resolve => setTimeout(resolve, 25))
        assert.deepEqual(posts.at(-1).body.jsonData, { users: { [USER]: { xp: 0 } } })
    })

    assert.deepEqual(errors, [])
})
