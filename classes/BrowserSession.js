const { parse } = require('cookie')
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto')
const { siteURL, dropsHostname } = require('../config.json')
const secret = randomBytes(32)
const site = new URL(siteURL)
const hosts = new Map([[site.hostname, site.origin]])
if (dropsHostname) hosts.set(dropsHostname, 'https://' + dropsHostname)
// La web principal solo envía aquí /calendario-navideno.
hosts.set('tscommunity.es', 'https://tscommunity.es')

function sessionId(req) {
    return sessionIds(req)[0]
}

function sessionIds(req) {
    // Pueden coexistir una cookie antigua del host y la compartida del dominio.
    // cookie.parse conserva solo la primera, que a veces ya está caducada.
    const ids = [...new Set(String(req.headers.cookie || '').split(';')
        .map(part => parse(part.trim()).polaris).filter(id => id && id.length <= 128))].slice(0, 5)
    return Object.hasOwn(req, 'authSessionId') ? ids.filter(id => id === req.authSessionId) : ids
}

// Internal staff routes authenticate separately and are mounted before this guard.
// Only same-origin browser requests may change state with a Discord session.
function csrfGuard(req, res, next) {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next()
    const expected = hosts.get(req.hostname)
    const source = req.get('Sec-Fetch-Site')
    if (!expected || req.get('Origin') !== expected || (source && source !== 'same-origin')) {
        return res.status(403).json({ result: 'origin' })
    }
    return next()
}

// The calendar also requires a token bound to the opaque login session.
// Never expose the session ID or the Discord access token to the page.
function calendarToken(req) {
    const id = sessionId(req)
    return id ? createHmac('sha256', secret).update('navidad:' + id).digest('hex') : ''
}
function verifyCalendarToken(req) {
    const token = req.get('X-CSRF-Token') || ''
    if (!/^[0-9a-f]{64}$/.test(token)) return false
    for (const id of sessionIds(req)) {
        const expected = createHmac('sha256', secret).update('navidad:' + id).digest('hex')
        if (timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
            req.authSessionId = id
            return true
        }
    }
    return false
}
module.exports = { csrfGuard, sessionId, sessionIds, calendarToken, verifyCalendarToken }
