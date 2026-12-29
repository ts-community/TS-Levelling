const test = require('node:test')
const assert = require('node:assert/strict')
const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { once } = require('node:events')
const express = require('express')
const { routes, base, withPageMeta, registerSearchRoutes } = require('../app/page-meta')

test('el sitemap contiene las seis páginas públicas con títulos, canónicas y datos estructurados coherentes', async t => {
    const app = express()
    registerSearchRoutes(app)
    const server = app.listen(0, '127.0.0.1')
    await once(server, 'listening')
    t.after(() => server.close())
    const local = 'http://127.0.0.1:' + server.address().port
    assert.match(await (await fetch(local+'/robots.txt')).text(), /Sitemap: https:\/\/niveles\.tscommunity\.es\/sitemap\.xml/)
    const response = await fetch(local+'/sitemap.xml')
    assert.match(response.headers.get('content-type'), /application\/xml/)
    const xml = await response.text()
    assert.deepEqual([...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map(match => match[1]), Object.keys(routes).map(route => base+route))
    const readPage = name => readFile(join(__dirname,'../app/html',name+'.html'),'utf8')
    const template = await readPage('leaderboard')
    const home = await readPage('home')
    for (const [route,[title]] of Object.entries(routes)) {
        const html = withPageMeta(route==='/'?home:template,route)
        assert.ok(html.includes('<link rel="canonical" href="'+base+route+'">'))
        assert.ok(html.includes('<title>'+title+' - TS Community Brawl</title>'))
        const graph = JSON.parse(html.match(/<script type="application\/ld\+json" id="levels-schema">([^<]*)<\/script>/)[1])['@graph']
        assert.equal(graph[1].url,base+route)
        if(route!=='/') {
            assert.ok(html.includes('class="heading-gradient">'+title+'</h1>'))
            assert.ok(html.includes('href="'+route+'" class="lbNavItem'))
        }
    }
    assert.match(withPageMeta(await readPage('config'),'/ajustes'), /name="robots" content="noindex, nofollow"/)
    assert.doesNotMatch(xml,/ajustes|discord|drop|auth|api\//)
})

test('Discord recibe una vista previa por página pública con Open Graph de respaldo', () => {
    const template = '<html><head></head><body></body></html>'
    for (const [path, [title, description]] of Object.entries(routes)) {
        const html = withPageMeta(template, path)
        const [json] = html.split('</head>')[0].match(/(?<=<script id="discord:component-embed" type="application\/json">)[^<]+/g)
        assert.ok(Buffer.byteLength(json) <= 3000)
        const { component } = JSON.parse(json)
        assert.equal(component.type, 17)
        const [text, separator, collapsible, row] = component.components
        assert.ok(text.content.includes('[' + title + '](' + base + path + ')'))
        assert.ok(text.content.includes(description))
        assert.equal(separator.type, 14)
        assert.equal(collapsible.type, 24)
        assert.ok(collapsible.items[0].components[0].content.includes(base + '/rango'))
        assert.equal(row.type, 1)
        assert.deepEqual(row.components.map(button => button.url), ['/clasificacion', '/niveles', '/recompensas'].map(route => base + route))
        assert.ok(row.components.every(button => button.type === 2 && button.style === 5))
        assert.match(html, /property="og:image"/)
    }
    for (const path of ['/ajustes', '/404']) {
        assert.doesNotMatch(withPageMeta(template, path), /discord:component-embed/)
    }
})
