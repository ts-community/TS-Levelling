const test = require("node:test")
const assert = require("node:assert")
const { renderCelebrationPage } = require("../app/celebration-page.js")

const html = renderCelebrationPage({ title: "Drop <A>", message: "Hola", celebration: true })

test("main toma su nombre accesible del título", () => {
    assert.match(html, /<main class="card" aria-labelledby="pageTitle">/)
    assert.match(html, /<h1 id="pageTitle">Drop &lt;A&gt;<\/h1>/)
})

test("los adornos quedan ocultos a los lectores de pantalla", () => {
    for (const marker of ['class="bg"', 'class="cardGrid"', 'class="cardSpot"', 'class="badgeWrap"', 'id="confetti"']) {
        assert.ok(html.includes(`${marker} aria-hidden="true"`), marker)
    }
})

test("el enlace al servidor avisa de que abre otra pestaña", () => {
    assert.match(html, /<span class="srOnly">\(se abre en una pestaña nueva\)<\/span>\s*<\/a>/)
})
