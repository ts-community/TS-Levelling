const Calendar = require('../classes/ChristmasCalendar')
const { createDropRateLimiter } = require('../app/celebration-page')
const page = require('../app/christmas-page')

module.exports = function register(app, client, getDiscordInfo, options = {}) {
    const cfg = options.config || Calendar.settings()
    const limit = createDropRateLimiter({ max: 90 })
    const privatePage = (req, res, next) => {
        res.set('Cache-Control', 'private, no-store')
        res.set('X-Robots-Tag', 'noindex, nofollow')
        next()
    }
    app.get('/navidad', privatePage, limit, async (req, res) => {
        const user = await getDiscordInfo(req, true)
        const model = await Calendar.state(client, cfg, user?.id, options.now?.())
        res.send(page(model))
    })
    app.post('/navidad/reclamar', privatePage, limit, async (req, res) => {
        if (req.get('origin') !== new URL(Calendar.base).origin || !req.is('application/json')) {
            return res.status(403).json({ result: 'origin' })
        }
        const user = await getDiscordInfo(req, true)
        if (!user?.id) return res.status(401).json({ result: 'login' })
        try {
            const result = await Calendar.claim(client, cfg, req.body?.day, user.id, options)
            return res.json({ result })
        } catch (error) {
            console.error('[navidad] Reclamo', error.message)
            return res.status(503).json({ result: 'offline' })
        }
    })
}
