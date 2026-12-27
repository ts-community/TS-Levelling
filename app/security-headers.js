// Cabeceras de protección comunes a todas las respuestas. Las rutas que
// necesiten algo más estricto (el calendario de Navidad) las amplían después.
module.exports = (req, res, next) => {
    res.set({
        "Strict-Transport-Security": "max-age=15552000",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "SAMEORIGIN",
        "Referrer-Policy": "strict-origin-when-cross-origin",
        "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    })
    next()
}
