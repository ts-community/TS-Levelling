const { randomBytes, timingSafeEqual } = require("node:crypto")
const { parse } = require("cookie")

// El `state` de OAuth lleva un valor aleatorio que también se guarda en una
// cookie: al volver de Discord solo se acepta el inicio de sesión que empezó en
// ese mismo navegador. Detrás del punto va la ruta a la que volver.
const COOKIE = "polaris_oauth"
const NONCE = /^[a-f0-9]{32}$/
const nonceFrom = req => {
    const value = parse(req.headers.cookie || "")[COOKIE] || ""
    return NONCE.test(value) ? value : ""
}

// Con varias pestañas abiertas se comparte el valor, así ninguna falla.
function start(req, next = "") {
    const nonce = nonceFrom(req) || randomBytes(16).toString("hex")
    return { nonce, state: `${nonce}.${Buffer.from(next).toString("base64url")}` }
}

// Devuelve la ruta de vuelta ("" si no había), o null si no es de este navegador.
function finish(req) {
    const expected = nonceFrom(req)
    const [nonce, next = ""] = String(req.query.state || "").split(".")
    if (!expected || !NONCE.test(nonce) || !timingSafeEqual(Buffer.from(nonce), Buffer.from(expected))) return null
    return Buffer.from(next, "base64url").toString()
}

module.exports = { COOKIE, start, finish }
