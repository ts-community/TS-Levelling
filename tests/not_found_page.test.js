const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('404.html conserva contraste AA sin opacidad degradada, semántica accesible y reduced-motion efectivo', () => {
    const html = fs.readFileSync(path.join(__dirname, '../app/html/404.html'), 'utf8')
    assert.match(html, /<main class="heroWrap middleflex" aria-labelledby="errorTitle">/)
    assert.match(html, /<h1 class="heroTitle" id="errorTitle">Esta página no existe<\/h1>/)
    assert.match(html, /<img class="heroBgLogo"[^>]+aria-hidden="true">/)
    assert.doesNotMatch(html, /\.heroSubtitle\s*\{[^}]*opacity:\s*70%/s)
    assert.match(html, /@media \(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*transform:\s*none !important/)
})
