const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('load more appends, retries a failed page and replaces on sort',async()=>{
 const html=fs.readFileSync('app/html/leaderboard.html','utf8');
 const source=html.slice(html.indexOf('    let loadingPage = false'),html.indexOf('    /* teclado:'));
 let fail=false;const renders=[],urls=[];
 const chain={is:()=>true,scrollTop:()=>0,val(){return this},prop(){return this},text(){return this},toggle(){return this}};
 const context={page:1,totalPages:3,statSort:'xp',pageCache:{},$:()=>chain,document:{activeElement:{blur(){}}},console:{error(){}},alert(){},setSortPending(){},updateRankedCount(){},appendLeaderboard:(rows,append)=>renders.push({rows,append}),Fetch:async url=>{urls.push(url);if(fail)throw Error('network');return {leaderboard:[{id:'user'}],pageInfo:{page:Number(new URL(url,'https://local').searchParams.get('page')),pageCount:3}}}};
 vm.createContext(context);vm.runInContext(source,context);
 await context.setPage(2);assert.equal(renders[0].append,true);assert.match(urls[0],/pageSize=10/);
 fail=true;await context.setPage(3);assert.equal(context.page,2);
 fail=false;await context.setPage(3);assert.equal(context.page,3);
 context.statSort='monthlyXP';await context.setPage(1,true);assert.equal(renders.at(-1).append,false);assert.equal(context.page,1);
});

test('Las categorías conservan la última lista válida al fallar, reintentar o recibir respuestas antiguas', async () => {
    const html = fs.readFileSync('app/html/leaderboard.html', 'utf8')
    const source = html.slice(html.indexOf('    let loadingPage = false'), html.indexOf('    /* teclado:'))
    const pending = [], rendered = [], controls = {}
    function $(selector) {
        return controls[selector] ||= {
            prop(key, value) { this[key] = value; return this },
            text(value) { this.value = value; return this },
            toggle(show) { this.show = show; return this },
            off() { return this },
            on(event, handler) { this[event] = handler; return this }
        }
    }
    const views = ['xp', 'monthly', 'daily'].map(key => ({ key, label: key }))
    const context = {
        page: 3, totalPages: 4, pageCache: {}, statSort: 'xp', TOP_VIEWS: views, $,
        document: { activeElement: null }, statView: () => views.find(v => v.key === context.statSort),
        setSortPending() {}, buildStatPicker() {}, syncSortURL() { context.url = context.statSort },
        appendLeaderboard(rows) { rendered.push(rows[0].id) },
        Fetch: () => new Promise((resolve, reject) => pending.push({ resolve, reject }))
    }
    vm.runInNewContext(source, context)
    const result = id => ({ pageInfo: { page: 1, pageCount: 2 }, leaderboard: [{ id }] })
    const first = context.setPage(1, 'sort', 'monthly')
    pending.shift().reject(new Error('offline'))
    await first
    assert.equal(context.page, 3)
    assert.equal(context.url, 'xp')
    assert.equal($('#retrySort').hidden, false)
    const retry = $('#retrySort').click()
    const newer = context.setPage(1, 'sort', 'daily')
    pending[1].resolve(result('daily'))
    await newer
    pending[0].resolve(result('monthly'))
    await retry
    assert.deepEqual(rendered, ['daily'])
    assert.equal(context.url, 'daily')
    assert.equal(context.page, 1)
    assert.equal($('#retrySort').hidden, true)
})

test('El historial guarda categorías distintas, conserva los demás parámetros y no duplica entradas', () => {
    const html = fs.readFileSync('app/html/leaderboard.html', 'utf8')
    const source = html.slice(html.indexOf('function syncSortURL('), html.indexOf("$(document).on('click', '.statMenuBtn'"))
    const location = new URL('https://local/clasificacion?ref=discord#top')
    const actions = []
    const context = {
        URL, window: { location }, currentBox: 'leaderboard', statSort: 'daily',
        history: {
            pushState(state, title, url) { actions.push('push'); location.href = url.href },
            replaceState(state, title, url) { actions.push('replace'); location.href = url.href }
        }
    }
    vm.runInNewContext(source, context)
    context.syncSortURL(true)
    context.syncSortURL(true)
    assert.equal(location.href, 'https://local/clasificacion?ref=discord&sort=daily#top')
    context.currentBox = 'rank'
    context.statSort = 'xp'
    context.syncSortURL(true)
    assert.equal(location.searchParams.get('sort'), 'daily')
    context.currentBox = 'leaderboard'
    context.syncSortURL()
    assert.equal(location.href, 'https://local/clasificacion?ref=discord#top')
    assert.deepEqual(actions, ['push', 'replace'])
})

test('Al volver a una categoría se recuperan también sus contadores sin otra petición', async () => {
    const html = fs.readFileSync('app/html/leaderboard.html', 'utf8')
    const source = html.slice(html.indexOf('    let loadingPage = false'), html.indexOf('    /* teclado:'))
    const counts = [], pushes = []
    let requests = 0
    const chain = { prop() { return this }, text() { return this }, toggle() { return this } }
    const context = {
        page: 1, totalPages: 1, pageCache: {}, statSort: 'xp', document: { activeElement: null },
        $: () => chain, appendLeaderboard() {}, setSortPending() {}, buildStatPicker() {},
        syncSortURL(push) { pushes.push(push) },
        updateRankedCount(response) { counts.push(response.guild.totalRanked) },
        async Fetch() {
            requests++
            return { leaderboard: [], pageInfo: { page: 1, pageCount: 1 }, guild: { totalRanked: requests } }
        }
    }
    vm.runInNewContext(source, context)
    await context.setPage(1, 'sort', 'daily', true)
    await context.setPage(1, 'sort', 'monthly', true)
    await context.setPage(1, 'sort', 'daily')
    assert.equal(requests, 2)
    assert.deepEqual(counts, [1, 2, 1])
    assert.deepEqual(pushes, [true, true, false])
})

test('Mostrar más mueve el foco a la primera fila nueva salvo si el usuario ya se desplazó', async () => {
    const html = fs.readFileSync('app/html/leaderboard.html', 'utf8')
    const source = html.slice(html.indexOf('    let loadingPage = false'), html.indexOf('    /* teclado:'))
    const document = { body: {}, activeElement: { id: 'moreLeaderboard' } }
    let focused = 0
    const row = { hasAttribute: () => false, focus() { focused++ } }
    const chain = {
        prop(key, value) { if (key === 'disabled' && value) document.activeElement = document.body; return this },
        text() { return this }, toggle() { return this }
    }
    const context = {
        page: 1, totalPages: 3, pageCache: {}, statSort: 'xp', currentBox: 'leaderboard',
        document, $: () => chain, appendLeaderboard: () => row, setSortPending() {},
        async Fetch() { return { leaderboard: [{}], pageInfo: { page: context.page + 1, pageCount: 3 } } }
    }
    vm.runInNewContext(source, context)
    await context.setPage(2)
    assert.equal(row.tabIndex, -1)
    assert.equal(focused, 1)
    document.activeElement = { id: 'moreLeaderboard' }
    const loading = context.setPage(3)
    document.activeElement = { id: 'sidebarToggle' }
    await loading
    assert.equal(focused, 1)
})

test('El menú móvil enfoca la sección actual y libera el contenido al cerrarse', () => {
    const html = fs.readFileSync('app/html/leaderboard.html', 'utf8')
    const start = html.indexOf('function setMobileMenu(open)')
    const source = html.slice(start, html.indexOf("$('#sidebarToggle').on('click'", start))
    const controls = {}
    function $(selector) {
        return controls[selector] ||= {
            length: 1,
            toggleClass(key, value) { this[key] = value },
            attr(key, value) { this[key] = value; return this },
            prop(key, value) { this[key] = value },
            trigger(event) { this.event = event }
        }
    }
    const context = { $, setAccountMenu() {}, toggleSortMenu() {} }
    vm.runInNewContext(source, context)
    context.setMobileMenu(true)
    assert.equal($('.lbContent').inert, true)
    assert.equal($('.lbNavItem.selectedlb:visible').event, 'focus')
    assert.equal($('#sidebarToggle')['aria-expanded'], 'true')
    context.setMobileMenu(false)
    assert.equal($('.lbContent').inert, false)
    assert.equal($('#sidebarToggle')['aria-expanded'], 'false')
})
