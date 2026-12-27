const { test } = require("node:test")
const assert = require("node:assert/strict")
const OAuthState = require("../classes/OAuthState.js")

const request = (cookie, state) => ({ headers: { cookie }, query: { state } })

test("el inicio de sesión solo vale en el navegador que lo empezó", () => {
    const { nonce, state } = OAuthState.start(request(""), "/drop/1/ABC?view=staff")
    const cookie = `otra=1; ${OAuthState.COOKIE}=${nonce}`
    assert.equal(OAuthState.finish(request(cookie, state)), "/drop/1/ABC?view=staff")
    assert.equal(OAuthState.finish(request("", state)), null, "sin cookie")
    assert.equal(OAuthState.finish(request(`${OAuthState.COOKIE}=${"a".repeat(32)}`, state)), null, "cookie de otro intento")
    for (const bad of [undefined, "", "Lw", "a", ["x", "y"], { a: 1 }]) assert.equal(OAuthState.finish(request(cookie, bad)), null)
})

test("dos pestañas a la vez comparten el valor y conservan su destino", () => {
    const first = OAuthState.start(request(""), "/a")
    const cookie = `${OAuthState.COOKIE}=${first.nonce}`
    const second = OAuthState.start(request(cookie), "")
    assert.equal(second.nonce, first.nonce)
    assert.equal(OAuthState.finish(request(cookie, first.state)), "/a")
    assert.equal(OAuthState.finish(request(cookie, second.state)), "")
    assert.notEqual(OAuthState.start(request("")).nonce, first.nonce)
})
