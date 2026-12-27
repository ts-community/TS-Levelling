// Las APIs de lectura también se pueden llamar sin ID; se rellena el del
// servidor principal. Solo en GET/HEAD: los POST llevan el servidor en el
// cuerpo y su ruta no tiene ID (POST /api/settings acababa en 404).
module.exports = guildId => (req, res, next) => {
    if (["GET", "HEAD"].includes(req.method) && /^\/api\/(leaderboard|settings|xp)\/?$/.test(req.path)) {
        req.url = req.url.replace(/^(\/api\/[a-z]+)\/?/, `$1/${guildId}`)
    }
    next()
}
