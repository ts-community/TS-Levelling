const { randomBytes } = require('node:crypto')
const { sessionIds } = require('./BrowserSession')

const SESSION_LIFETIME = 30 * 24 * 60 * 60 * 1000
const TOUCH_INTERVAL = 60 * 60 * 1000
const CACHE_LIFETIME = 60 * 1000

function sharedDomain(siteURL, dropsHostname) {
    if (!dropsHostname) return undefined
    const site = new URL(siteURL).hostname.split('.').reverse()
    const drops = dropsHostname.split('.').reverse()
    const common = []
    for (let i = 0; i < Math.min(site.length, drops.length) && site[i] === drops[i]; i++) common.push(site[i])
    return common.length >= 2 ? '.' + common.reverse().join('.') : undefined
}

module.exports = function createDiscordSessions({
    authDB, siteURL, dropsHostname, clientId, clientSecret,
    request = (...args) => fetch(...args), now = Date.now, onClose = () => {},
}) {
    const cache = new Map(), pending = new Map(), closed = new Map()
    const options = { path: '/', httpOnly: true, sameSite: 'lax', secure: new URL(siteURL).protocol === 'https:' }
    const domain = sharedDomain(siteURL, dropsHostname)
    const deadline = token => Number(token?.sessionExpires ?? token?.expires)
    const plain = doc => doc?.toObject ? doc.toObject() : doc

    function setCookie(res, id, token) {
        if (res.headersSent) return
        if (domain) res.clearCookie('polaris', options)
        res.cookie('polaris', id, { ...options, domain, expires: new Date(deadline(token)) })
    }

    async function invalidate(id, token) {
        closed.set(id, Math.max(deadline(token) || 0, now() + SESSION_LIFETIME))
        cache.delete(id)
        if (token) onClose(token)
        await authDB.delete({ _id: id })
    }

    async function load(id) {
        if (!id || closed.has(id)) return null
        const hit = cache.get(id)
        let token = hit && hit.until > now() ? hit.token : plain(await authDB.fetch(id))
        if (!token?.access_token || !(deadline(token) > now()) || closed.has(id)) return null

        if (token.refresh_token && token.expires <= now() + 60000) {
            const response = await request('https://discord.com/api/oauth2/token', {
                method: 'POST',
                headers: {
                    Authorization: 'Basic ' + Buffer.from(clientId + ':' + clientSecret).toString('base64'),
                    'Content-Type': 'application/x-www-form-urlencoded',
                },
                body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: token.refresh_token }),
                signal: AbortSignal.timeout(15000),
            })
            if (!response.ok) {
                if (response.status === 400 && (await response.json()).error === 'invalid_grant') await invalidate(id, token)
                return null
            }
            const tokens = await response.json()
            if (!tokens.access_token || !(tokens.expires_in > 0) || closed.has(id)) return null
            token = plain(await authDB.update(id, { $set: {
                access_token: tokens.access_token,
                refresh_token: tokens.refresh_token || token.refresh_token,
                expires: now() + tokens.expires_in * 1000,
            } }, { returnDocument: 'after' }))
        }
        if (!token || !(token.expires > now()) || closed.has(id)) return null

        // Las sesiones antiguas se amplían al usarlas antes de que caduquen.
        // El límite del navegador y el de Mongo siempre usan la misma fecha.
        if (token.refresh_token && (!token.sessionExpires || token.sessionExpires <= now() + SESSION_LIFETIME - TOUCH_INTERVAL)) {
            token = plain(await authDB.update(id, { $set: {
                sessionExpires: now() + SESSION_LIFETIME,
            } }, { returnDocument: 'after' }))
        }
        if (!token || closed.has(id)) return null
        cache.set(id, { token, until: now() + CACHE_LIFETIME })
        return token
    }

    async function get(id) {
        if (!id || closed.has(id)) return null
        if (!pending.has(id)) {
            const task = load(id).catch(() => null).finally(() => pending.delete(id))
            pending.set(id, task)
        }
        return pending.get(id)
    }

    return {
        async create(res, tokens) {
            const id = randomBytes(32).toString('hex')
            const expires = now() + tokens.expires_in * 1000
            const token = { _id: id, createdAt: now(), access_token: tokens.access_token, refresh_token: tokens.refresh_token,
                expires, sessionExpires: tokens.refresh_token ? now() + SESSION_LIFETIME : expires }
            await authDB.create(token)
            setCookie(res, id, token)
            // No borrar sesiones renovables solo porque haya vencido su access token.
            void authDB.delete({ $or: [
                { sessionExpires: { $lte: now() } },
                { sessionExpires: { $exists: false }, expires: { $lte: now() } },
            ] }).catch(() => {})
        },
        async resolve(req) {
            const candidates = await Promise.all(sessionIds(req).map(async id => ({ id, token: await get(id) })))
            // Una cookie antigua del host puede seguir siendo válida para
            // otra cuenta. Prevalece el inicio de sesión más reciente.
            const selected = candidates.filter(({ id, token }) => token && !closed.has(id))
                .sort((a, b) => (b.token.createdAt || 0) - (a.token.createdAt || 0))[0]
            if (selected) {
                req.authSessionId = selected.id
                setCookie(req.res, selected.id, selected.token)
                return selected.token
            }
            req.authSessionId = null
            return null
        },
        async close(req, res) {
            res.clearCookie('polaris', { ...options, domain })
            if (domain) res.clearCookie('polaris', options)
            const ids = sessionIds(req)
            // Marcar antes de esperar a la DB o a una renovación en curso.
            for (const id of ids) closed.set(id, now() + SESSION_LIFETIME)
            for (const id of ids) {
                const token = cache.get(id)?.token || plain(await authDB.fetch(id))
                await invalidate(id, token)
                if (token?.access_token) {
                    void request('https://discord.com/api/oauth2/token/revoke', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
                        body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, token: token.access_token }),
                        signal: AbortSignal.timeout(15000),
                    }).catch(() => {})
                }
            }
        },
        cleanup() {
            for (const [id, entry] of cache) if (entry.until <= now()) cache.delete(id)
            for (const [id, expires] of closed) if (expires <= now()) closed.delete(id)
        },
    }
}

module.exports.SESSION_LIFETIME = SESSION_LIFETIME
