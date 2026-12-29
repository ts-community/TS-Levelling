const test = require('node:test')
const assert = require('node:assert/strict')
const vm = require('node:vm')
const fs = require('node:fs')
const path = require('node:path')

const html = fs.readFileSync(path.join(__dirname, '../app/html/config.html'), 'utf8')
const script = html.split('<script>')[1].split('</script>')[0]
const saveScript = script.slice(script.indexOf('let saving ='), script.indexOf('function validateEmbedJSON')) +
    script.slice(script.indexOf('let requestInProgress ='), script.indexOf("$('#resetSettings').click"))

function panel() {
    const values = { enabled: true, rewards: [] }
    const requests = []
    const controls = {}
    function $(selector) {
        return controls[selector] ||= {
            click(fn) { this.press = fn },
            prop(key, value) {
                if (arguments.length === 1) return this[key]
                this[key] = value
                return this
            },
            attr(key, value) { this[key] = value },
            toggleClass(key, value) { this[key] = value },
            text(value) {
                if (!arguments.length) return this.label
                this.label = value
            }
        }
    }
    $.ajax = options => {
        const request = {
            options,
            done(fn) { this.success = fn; return this },
            fail(fn) { this.failure = fn; return this }
        }
        requests.push(request)
        return request
    }
    const context = {
        $, guildID: '42', generateSaveJSON: () => values, lastSavedData: JSON.stringify(values),
        updateHomeInfo(data) { context.preview = data },
        window: { addEventListener(event, fn) { this[event] = fn } },
        setTimeout(fn) { context.timer = fn }, clearTimeout() { context.timer = undefined }
    }
    vm.runInNewContext(saveScript, context)
    function warns() {
        const event = { preventDefault() { this.prevented = true } }
        context.window.beforeunload(event)
        return !!event.prevented
    }
    return { values, requests, context, warns, save: $('#saveChanges'), status: $('#saveStatus') }
}

test('El script de ajustes es válido y la barra anuncia el resultado', () => {
    new vm.Script(script)
    assert.match(html, /id="saveStatus" role="status"/)
    assert.match(html, /id="saveChanges" type="button" disabled/)
})

test('Un doble clic envía una sola vez y conserva las ediciones posteriores', () => {
    const { values, requests, context, warns, save } = panel()
    assert.equal(warns(), false)
    values.rewards.push({ level: 1 })
    assert.equal(warns(), true)
    save.press()
    save.press()
    assert.equal(requests.length, 1)
    assert.equal(save.disabled, true)
    assert.deepEqual(JSON.parse(requests[0].options.data), { rewards: [{ level: 1 }], guildID: '42' })
    values.rewards[0].level = 2
    requests[0].success('cool and good')
    assert.equal(context.preview.rewards[0].level, 1)
    assert.equal(save.disabled, false)
    assert.equal(warns(), true)
    save.press()
    assert.equal(JSON.parse(requests[1].options.data).rewards[0].level, 2)
    requests[1].success('cool and good')
    assert.equal(warns(), false)
    assert.equal(save.disabled, true)
    values.enabled = false
    context.timer()
    assert.equal(save.disabled, false)
})

test('El tiempo de espera conserva la opción de reenviar el valor original', () => {
    const { values, requests, warns, save, status } = panel()
    values.enabled = false
    save.press()
    values.enabled = true
    assert.equal(warns(), true)
    assert.ok(requests[0].options.timeout > 0)
    requests[0].failure({ status: 0 }, 'timeout')
    assert.match(status.label, /Tiempo agotado/)
    assert.equal(warns(), true)
    save.press()
    assert.deepEqual(JSON.parse(requests[1].options.data), { enabled: true, guildID: '42' })
    requests[1].success('cool and good')
    assert.equal(warns(), false)
})

test('Sin conexión, sin permisos o con respuesta inesperada, se puede reintentar', () => {
    const { values, requests, warns, save, status } = panel()
    values.enabled = false
    save.press()
    requests[0].failure({ status: 0 }, 'error')
    assert.match(status.label, /conexión/)
    save.press()
    requests[1].failure({ status: 400, responseJSON: { code: 'login' } }, 'error')
    assert.match(status.label, /permisos/)
    save.press()
    requests[2].success('<html>login</html>')
    assert.equal(warns(), true)
    assert.equal(save.disabled, false)
    assert.match(status.label, /sin confirmar/)
})
