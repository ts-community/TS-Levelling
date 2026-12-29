const { randomBytes, createHash } = require('node:crypto')
const { parse } = require('cookie')
const { rateLimit, ipKeyGenerator } = require('express-rate-limit')

const lifetime = 10 * 60 * 1000
const nonce = () => randomBytes(32).toString('base64url')

function safeNext(value) {
    return typeof value === 'string' && value.length <= 200 && /^\/(?!\/)[\w\-\/?=&.%]*$/.test(value) ? value : ''
}

function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, char => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[char]))
}

function renderNotice({ title, heading, message, role = 'status', links = [] }) {
    const live = role === 'status' ? ' aria-live="polite"' : ''
    const actions = links.map(({ href, label, primary }) =>
        `<a class="${primary ? 'btn primary' : 'btn'}" href="${escapeHtml(href)}">${escapeHtml(label)}</a>`
    ).join('')
    return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:dark light;--bg:#11131a;--fg:#f3f5fa;--muted:#c6ccda;--card:#1a1e29;--accent:#5865f2;--accent-fg:#fff;--border:#55607d}
@media (prefers-color-scheme:light){:root{--bg:#f6f7fb;--fg:#151822;--muted:#3c4356;--card:#fff;--accent:#4752c4;--accent-fg:#fff;--border:#7a849e}}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:clamp(.9rem,4vw,1.5rem);overflow-x:clip;font:16px/1.5 system-ui,-apple-system,sans-serif;background:var(--bg);color:var(--fg)}
main{min-width:0;overflow-wrap:anywhere;max-width:30rem;width:100%;padding:clamp(1.1rem,4vw,1.5rem);border:1px solid var(--border);border-radius:.75rem;background:var(--card)}
h1{margin:0 0 .75rem;font-size:clamp(1.2rem,4.5vw,1.35rem);line-height:1.25}
p{margin:0 0 1.25rem;color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;gap:.75rem}
.btn{display:inline-flex;align-items:center;justify-content:center;max-width:100%;min-height:44px;padding:.55rem 1rem;border-radius:.5rem;border:1px solid var(--border);color:var(--fg);text-align:center;text-decoration:none;font-weight:600;overflow-wrap:anywhere}
.btn.primary{background:var(--accent);border-color:transparent;color:var(--accent-fg)}
.btn:focus-visible{outline:3px solid var(--fg);outline-offset:3px}
@media (max-width:420px){.actions{flex-direction:column}.btn{width:100%}}
@media (forced-colors:active){.btn.primary{border-color:ButtonText}}
</style>
</head>
<body>
<main aria-labelledby="login-title">
<h1 id="login-title">${escapeHtml(heading)}</h1>
<p role="${escapeHtml(role)}"${live}>${escapeHtml(message)}</p>
${actions ? `<div class="actions">${actions}</div>` : ''}
</main>
</body>
</html>`
}

function sendRedirect(res, location, { title, heading, message, linkLabel, role = 'status' }) {
    const target = res.location(location).get('Location')
    res.status(302)
    return res.format({
        html: () => res.type('html').send(renderNotice({
            title, heading, message, role, links: [{ href: target, label: linkLabel, primary: true }]
        })),
        text: () => res.type('text').send(`${message} ${target}\n`),
        default: () => res.end()
    })
}

function sendBusy(res, { retryAfter, retryPath, status = 503 }) {
    const title = 'Inicio de sesión ocupado — TSCommunity'
    const heading = 'Inicio de sesión temporalmente ocupado'
    const message = 'Hay demasiados intentos de inicio de sesión con Discord activos ahora mismo. Inténtalo de nuevo en unos instantes.'
    res.status(status).set('Retry-After', String(retryAfter))
    return res.format({
        html: () => res.type('html').send(renderNotice({
            title, heading, message, role: 'alert',
            links: [
                { href: retryPath, label: 'Reintentar inicio de sesión con Discord', primary: true },
                { href: '/', label: 'Volver al inicio' }
            ]
        })),
        text: () => res.type('text').send(`${message}\n`),
        default: () => res.end()
    })
}

function registerDiscordLogin(app, { siteURL, clientId, clientSecret, storeAuthToken, request = fetch, now = Date.now, maxPending = 5000, maxPerMinute = 30 }) {
    const site = new URL(siteURL)
    const baseURL = siteURL.replace(/\/+$/, '')
    const redirect_uri = baseURL + '/auth'
    const secure = site.protocol === 'https:'
    const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' }
    const cookieName = state => (secure ? '__Host-' : '') + 'discord-' + state
    const sameHost = req => (req.hostname || '').toLowerCase() === site.hostname
    const pending = new Map()

    // Por visitante: uno solo no puede agotar los intentos pendientes de todos.
    // nginx fija X-Real-IP y es el único que llega a este puerto.
    const loginLimit = rateLimit({
        windowMs: 60 * 1000, limit: maxPerMinute, standardHeaders: 'draft-7', legacyHeaders: false,
        keyGenerator: req => ipKeyGenerator(req.get('X-Real-IP') || req.ip || 'desconocida'),
        handler(req, res) {
            res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
            return sendBusy(res, { status: 429, retryAfter: 60, retryPath: '/discord' })
        }
    })

    app.get('/discord', loginLimit, (req, res) => {
        res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
        const next = safeNext(req.query.next)
        const query = next ? '?next=' + encodeURIComponent(next) : ''
        // Drops inicia el flujo en Niveles para que la cookie solo pertenezca al host del callback.
        if (!sameHost(req)) {
            return sendRedirect(res, baseURL + '/discord' + query, {
                title: 'Continuar inicio de sesión — TSCommunity',
                heading: 'Redirigiendo al inicio de sesión',
                message: 'Te estamos llevando al dominio principal para continuar el inicio de sesión con Discord.',
                linkLabel: 'Continuar al inicio de sesión con Discord'
            })
        }
        const time = now()
        for (const [key, attempt] of pending) {
            if (attempt.expires > time) break
            pending.delete(key)
        }
        if (pending.size >= maxPending) {
            const oldest = pending.values().next().value
            const retryAfter = oldest ? Math.max(1, Math.ceil((oldest.expires - time) / 1000)) : 60
            return sendBusy(res, { retryAfter, retryPath: '/discord' + query })
        }

        const state = nonce()
        const browser = nonce()
        const verifier = nonce()
        pending.set(state, { browser, verifier, next, expires: time + lifetime })
        res.cookie(cookieName(state), browser, { ...options, maxAge: lifetime })
        const params = new URLSearchParams({
            client_id: clientId, redirect_uri, response_type: 'code', scope: 'identify guilds', state,
            code_challenge_method: 'S256',
            code_challenge: createHash('sha256').update(verifier).digest('base64url')
        })
        return sendRedirect(res, 'https://discord.com/oauth2/authorize?' + params, {
            title: 'Redirigiendo a Discord — TSCommunity',
            heading: 'Redirigiendo a Discord',
            message: 'Te estamos redirigiendo a Discord para autorizar tu sesión.',
            linkLabel: 'Continuar en Discord'
        })
    })

    const failRedirect = (res, notice = {
        title: 'Error al iniciar sesión — TSCommunity',
        heading: 'No se pudo completar el inicio de sesión',
        message: 'No pudimos verificar tu sesión con Discord. Volviendo al inicio.'
    }) => sendRedirect(res, '/', { ...notice, linkLabel: 'Volver al inicio', role: 'alert' })

    app.get('/auth', loginLimit, async (req, res) => {
        res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
        const { state, code, error, iss } = req.query
        const attempt = pending.get(state)
        if (!attempt || !sameHost(req) ||
            parse(req.headers.cookie || '')[cookieName(state)] !== attempt.browser) return failRedirect(res)

        // Consumir antes del primer await, incluso si se canceló el consentimiento.
        pending.delete(state)
        res.clearCookie(cookieName(state), options)
        if (attempt.expires <= now()) {
            return failRedirect(res, {
                title: 'Intento caducado — TSCommunity',
                heading: 'El inicio de sesión ha caducado',
                message: 'El intento de inicio de sesión con Discord caducó. Volviendo al inicio.'
            })
        }
        if (error !== undefined) {
            return failRedirect(res, {
                title: 'Inicio de sesión cancelado — TSCommunity',
                heading: 'Inicio de sesión cancelado',
                message: 'Has cancelado el acceso con Discord. Volviendo al inicio.'
            })
        }
        if (typeof code !== 'string' || !code ||
            (iss !== undefined && iss !== 'https://discord.com')) return failRedirect(res)

        const unavailableNotice = {
            title: 'Discord no disponible — TSCommunity',
            heading: 'Discord no responde ahora mismo',
            message: 'No pudimos conectar con Discord a tiempo. Inténtalo de nuevo en unos instantes. Volviendo al inicio.'
        }
        try {
            const response = await request('https://discord.com/api/oauth2/token', {
                method: 'POST',
                headers: {
                    Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
                    'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: new URLSearchParams({
                    grant_type: 'authorization_code', code, redirect_uri, code_verifier: attempt.verifier
                }),
                signal: AbortSignal.timeout(15000)
            })
            if (response.status >= 500 || response.status === 429) return failRedirect(res, unavailableNotice)
            if (!response.ok) return failRedirect(res)
            const tokens = await response.json()
            if (tokens.error || !tokens.access_token || !(tokens.expires_in > 0)) return failRedirect(res)
            return await storeAuthToken(res, tokens, attempt.next)
        } catch {
            if (!res.headersSent) return failRedirect(res, unavailableNotice)
        }
    })
}

module.exports = { registerDiscordLogin }
