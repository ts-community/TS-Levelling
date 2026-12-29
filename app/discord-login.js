const { randomBytes, createHash } = require('node:crypto')
const { parse } = require('cookie')

const lifetime = 10 * 60 * 1000
const nonce = () => randomBytes(32).toString('base64url')

function safeNext(value) {
    return typeof value === 'string' && value.length <= 200 && /^\/(?!\/)[\w\-\/?=&.%]*$/.test(value) ? value : ''
}

function registerDiscordLogin(app, { siteURL, clientId, clientSecret, storeAuthToken, request = fetch, now = Date.now }) {
    const site = new URL(siteURL)
    const redirect_uri = siteURL + '/auth'
    const secure = site.protocol === 'https:'
    const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' }
    const cookieName = state => (secure ? '__Host-' : '') + 'discord-' + state
    const pending = new Map()

    app.get('/discord', (req, res) => {
        res.set('Cache-Control', 'no-store')
        const next = safeNext(req.query.next)
        // Drops inicia el flujo en Niveles para que la cookie solo pertenezca al host del callback.
        if (req.hostname !== site.hostname) {
            return res.redirect(siteURL + '/discord' + (next ? '?next=' + encodeURIComponent(next) : ''))
        }
        const time = now()
        for (const [key, attempt] of pending) {
            if (attempt.expires > time) break
            pending.delete(key)
        }
        if (pending.size >= 5000) return res.sendStatus(503)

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
        return res.redirect('https://discord.com/oauth2/authorize?' + params)
    })

    app.get('/auth', async (req, res) => {
        res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' })
        const { state, code, error, iss } = req.query
        const attempt = pending.get(state)
        if (!attempt || req.hostname !== site.hostname ||
            parse(req.headers.cookie || '')[cookieName(state)] !== attempt.browser) return res.redirect('/')

        // Consumir antes del primer await, incluso si se canceló el consentimiento.
        pending.delete(state)
        res.clearCookie(cookieName(state), options)
        if (attempt.expires <= now() || error !== undefined || typeof code !== 'string' || !code ||
            (iss !== undefined && iss !== 'https://discord.com')) return res.redirect('/')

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
            if (!response.ok) return res.redirect('/')
            const tokens = await response.json()
            if (tokens.error || !tokens.access_token || !(tokens.expires_in > 0)) return res.redirect('/')
            return storeAuthToken(res, tokens, attempt.next)
        } catch {
            return res.redirect('/')
        }
    })
}

module.exports = { registerDiscordLogin }
