const express = require('express')
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

// Solo las importaciones necesitan admitir copias completas de servidores.
const parseImport = express.json({ limit: '20mb' })
const parseSettings = express.json({ limit: '1mb' })
const parseAction = express.json({ limit: '100kb' })
function parseWebJSON(req, res, next) {
    if (req.method === 'POST') {
        if (/^\/api\/importfrombot\/?$/i.test(req.path)) return parseImport(req, res, next)
        if (/^\/api\/settings\/?$/i.test(req.path)) return parseSettings(req, res, next)
    }
    return parseAction(req, res, next)
}

// Las escrituras reciben guildID en el cuerpo y conservan su ruta original.
function defaultGuildReads(guildID) {
    return (req, res, next) => {
        if (req.method === 'GET' || req.method === 'HEAD') {
            req.url = req.url.replace(/^(\/api\/(?:leaderboard|settings|xp))\/?(?=\?|$)/i, `$1/${guildID}`)
        }
        next()
    }
}

const headers = {
    'Strict-Transport-Security': 'max-age=15552000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()'
}

function responsePolicy(req, res, next) {
    res.set(headers)
    if (/^\/(api|internal|auth|discord|logout|drop)(\/|$)/i.test(req.path)) {
        res.set('Cache-Control', 'private, no-store')
    }
    next()
}

// Por visitante y minuto. nginx fija X-Real-IP y es el único que llega a este puerto.
function requestLimit(limit, options = {}) {
    return rateLimit({
        windowMs: 60 * 1000, limit, standardHeaders: 'draft-7', legacyHeaders: false,
        keyGenerator: req => ipKeyGenerator(req.get('X-Real-IP') || req.ip || 'desconocida'),
        handler(req, res) {
            res.set('Cache-Control', 'private, no-store')
            res.status(429).json({ apiError: true, code: 'rateLimit', message: 'Demasiadas peticiones seguidas. Espera un minuto y vuelve a intentarlo.' })
        },
        ...options
    })
}

// Los códigos también aparecen en rutas cortas y en redirecciones.
function dropPrivacy(req, res, next) {
    res.set({
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'X-Robots-Tag': 'noindex, nofollow'
    })
    next()
}

const requestErrors = new Map([
    ['entity.parse.failed', [400, 'El JSON enviado no es válido.']],
    ['entity.too.large', [413, 'La solicitud supera el tamaño permitido.']],
    ['charset.unsupported', [415, 'El juego de caracteres no es compatible.']],
    ['encoding.unsupported', [415, 'La codificación no es compatible.']]
])

function webError(err, req, res, next) {
    if (res.headersSent) return next(err)
    const [status, message] = req.timedout
        ? [503, 'El servidor ha tardado demasiado en responder. Inténtalo de nuevo.']
        : requestErrors.get(err.type) || (err instanceof URIError && [400, 'La dirección no es válida.']) || [500, 'Error interno del servidor. Inténtalo de nuevo.']
    // No registrar el cuerpo de la petición ni la URL con los códigos de acceso.
    if (status === 500) console.warn('Error web', req.method, err.name, err.stack?.split('\n').filter(line => /^ +at /.test(line)).slice(0, 5))
    res.set('Cache-Control', 'private, no-store')
    res.status(status).json({ apiError: true, ...(status >= 500 && { internalError: true }), message })
}

module.exports = { defaultGuildReads, parseWebJSON, responsePolicy, requestLimit, dropPrivacy, webError }
