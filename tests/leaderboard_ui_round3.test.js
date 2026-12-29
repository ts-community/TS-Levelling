const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const lbHtml = fs.readFileSync(path.join(__dirname, '../app/html/leaderboard.html'), 'utf8')
const homeHtml = fs.readFileSync(path.join(__dirname, '../app/html/home.html'), 'utf8')
const themeCss = fs.readFileSync(path.join(__dirname, '../app/css/theme.css'), 'utf8')
const homeCss = fs.readFileSync(path.join(__dirname, '../app/css/home.css'), 'utf8')

function loadHelpers() {
    const start = lbHtml.indexOf('function commafy(num)')
    const end = lbHtml.indexOf('function getTierColor(name)')
    assert.ok(start > 0 && end > start, 'helpers slice must exist in leaderboard.html')
    const ctx = { URL }
    vm.runInNewContext(lbHtml.slice(start, end), ctx)
    return ctx
}

test('sanitiza URLs de avatares/banners, colores de rol, nombres y números', () => {
    const h = loadHelpers()

    // safeImageUrl: bloquea javascript:, data:, protocol-relative // y cadenas vacías
    assert.equal(h.safeImageUrl('javascript:alert(1)'), '/assets/avatar.png')
    assert.equal(h.safeImageUrl('  JAVASCRIPT:alert(1)  '), '/assets/avatar.png')
    assert.equal(h.safeImageUrl('data:image/svg+xml,<svg onload=alert(1)>'), '/assets/avatar.png')
    assert.equal(h.safeImageUrl('//evil.example/a.png'), '/assets/avatar.png')
    assert.equal(h.safeImageUrl('', ''), '')
    assert.equal(h.safeImageUrl('/assets/custom.png'), '/assets/custom.png')
    assert.equal(h.safeImageUrl('https://cdn.discordapp.com/avatars/1/a.png'), 'https://cdn.discordapp.com/avatars/1/a.png')

    // roleCol: rechaza inyección HTML/CSS y colores negros/no hex
    assert.equal(h.roleCol('#ff0000"><img src=x onerror=alert(1)>'), 'white')
    assert.equal(h.roleCol('red; background:url(x)'), 'white')
    assert.equal(h.roleCol('#000000'), 'white')
    assert.equal(h.roleCol('#000'), 'white')
    assert.equal(h.roleCol(null, '#9aa0ad'), '#9aa0ad')
    assert.equal(h.roleCol('#2dd4bf'), '#2dd4bf')

    // displayNameFor: colapsa espacios y evita nombres en blanco
    assert.equal(h.displayNameFor({ nickname: '   \n\t  ', displayName: '  Ana\n  Brawl  ' }), 'Ana Brawl')
    assert.equal(h.displayNameFor({ nickname: '', displayName: '', username: '' }, 'Miembro'), 'Miembro')

    // commafy: tolera null, undefined, NaN e Infinity
    assert.equal(h.commafy(null), '0')
    assert.equal(h.commafy(undefined), '0')
    assert.equal(h.commafy(Infinity), '0')
    assert.equal(h.commafy(NaN), '0')

    // getMultiplier con rolePriority='highest' no falla si el rol fue borrado de roleList
    const mult = h.getMultiplier(['deleted_role'], {
        multipliers: { roles: [{ id: 'deleted_role', boost: 1.5 }], rolePriority: 'highest' }
    }, [])
    assert.equal(mult.boost, 1.5)
    assert.equal(mult.roles.length, 1)
})

test('saveRankIconStyle libera el bloqueo ante respuestas no-JSON o timeout y muestra mensaje en español', async () => {
    const source = lbHtml.slice(lbHtml.indexOf('let rankIconStyle ='), lbHtml.indexOf('let rankIconFrame ='))
    const alerts = []
    const ctx = {
        localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
        document: { querySelectorAll: () => [] },
        Fetch: async () => ({ style: 'new' }),
        rankStyleInitialRequest: null,
        guildID: '1093864130030612521',
        alert: msg => alerts.push(msg),
        fetch: async () => ({ ok: false, status: 502, async json() { throw new SyntaxError('Unexpected token <') } }),
    }
    vm.createContext(ctx)
    vm.runInContext(source, ctx)
    await vm.runInContext('rankStyleLoggedIn = true; rankStylePending = "old"; saveRankIconStyle()', ctx)
    assert.equal(vm.runInContext('rankStyleSaving', ctx), false, 'rankStyleSaving debe liberarse tras un error')
    assert.deepEqual(alerts, ['No se ha podido guardar.'])
})

test('evita XSS en estadísticas/banners, elimina textos en inglés y peticiones redundantes', () => {
    // Estadísticas de récords escapan texto/unidades
    assert.match(lbHtml, /escapeRecordText\(group\.rows\[0\]\[1\]\)/)
    assert.match(lbHtml, /escapeRecordText\(value\)/)

    // Banner sanitizado antes de inyectar en CSS url(...)
    assert.match(lbHtml, /const safeBanner = data\.user\.banner \? safeImageUrl\(/)
    assert.match(lbHtml, /url\("\$\{safeBanner\.replace/)

    // Sin petición eager a /api/rankStyle para visitantes ni precarga masiva de todos los rangos
    assert.match(lbHtml, /const rankStyleInitialRequest = null/)
    assert.doesNotMatch(lbHtml, /new Image\(\)\s*\n\s*preload\.src = url/)
    assert.doesNotMatch(lbHtml, /await rankStyleReady/)

    // home.html comparte la misma versión de theme.css que leaderboard.html
    const lbTheme = lbHtml.match(/\/css\/theme\.css\?v=\d+/)?.[0]
    const homeTheme = homeHtml.match(/\/css\/theme\.css\?v=\d+/)?.[0]
    assert.ok(lbTheme && homeTheme)
    assert.equal(homeTheme, lbTheme, 'home.html y leaderboard.html deben compartir el mismo cache-buster de theme.css')

    // Sin restos en inglés visibles al usuario
    assert.doesNotMatch(lbHtml, /\(avg\. /)
    assert.doesNotMatch(lbHtml, /\? "Owner" :/)
    assert.doesNotMatch(lbHtml, />Cooldown</)
    assert.doesNotMatch(lbHtml, />Tus Records</)
    assert.doesNotMatch(lbHtml, /Pokemons capturados/)

    // Accesibilidad: .plsLogIn no añade role=button anidado sobre el botón interno
    assert.doesNotMatch(lbHtml, /\$\('\.plsLogIn'\)\.each\(/)
    // popstate limpia un fallo de ordenación pendiente
    assert.match(lbHtml, /popstate[\s\S]*!\$\('#retrySort'\)\.prop\('hidden'\)/)
})

test('CSS corrige cabecera de Tu Rango, desbordes, contraste, foco visible y prefers-reduced-motion', () => {
    assert.match(themeCss, /#lbPageHeader:not\(\[style\*="none"\]\)/)
    assert.match(themeCss, /\.tierTrack\s*\{\s*grid-template-columns:\s*repeat\(var\(--n\),\s*minmax\(0,\s*1fr\)\)/)
    assert.match(themeCss, /#leaderboard \.xpLabel\s*\{[^}]*flex-wrap:\s*wrap/)
    assert.match(themeCss, /#leaderboard p\[lb=multiplier\]\s*\{[^}]*text-overflow:\s*ellipsis/)
    assert.match(themeCss, /#accountInfo \.statBox \.statHead \+ \.statRow ~ \.statRow \.statValue\s*\{[^}]*overflow-wrap:\s*anywhere/)
    assert.match(themeCss, /unicode-bidi:\s*isolate/)
    assert.match(themeCss, /#leaderboard \.leaderboardSlot\.notInServer\s*\{\s*opacity:\s*\.78;\s*\}/)
    assert.match(themeCss, /\.recordsCategory \.recordTier\.locked \.recordTierReward\s*\{[^}]*color:\s*var\(--c-muted\)/)
    assert.match(themeCss, /@media \(prefers-reduced-motion: no-preference\)\s*\{\s*@view-transition\s*\{\s*navigation:\s*auto;\s*\}\s*\}/)
    assert.match(themeCss, /\.recordCard,\s*\.sTrigger\.isLoading::after,\s*\.xpModal,\s*#unsavedWarning \.unsavedBox p::before\s*\{\s*animation:\s*none !important;\s*\}/)
    assert.match(lbHtml, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.recordCard\s*\{\s*animation:\s*none;\s*\}/)
    assert.match(homeCss, /\.homePage \.homeRetryBtn:active\s*\{\s*transform:\s*none !important;\s*\}/)
})
