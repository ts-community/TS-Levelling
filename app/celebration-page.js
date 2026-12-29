// Página "celebración" compartida por /easteregg y los drops (/drop/<guild>/<CODE>).
// Un solo render: fondo animado, tarjeta cristal con rejilla que se ilumina
// bajo el cursor + tilt 3D, anillo con icono SVG, barra superior con colores
// en deriva, confetti DETRÁS de la tarjeta y botones simples.
//
// status → paleta completa (fondo, acentos, confetti):
//   info | success | claimed | expired | login | error | warning | easter
// celebration: false | true (burst al conseguirlo, luego lluvia suave tarde)
//              | "soft" (solo lluvia suave, con retardo).

function escapeHtml(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
}

// Iconos SVG (trazo), por nombre. Sin emojis.
// egg · gift · trophy · check · search · hourglass · lock · login · soldout · shield · alert
const GIFT_FILL = '<rect x="2.7" y="7.3" width="18.6" height="4" rx="1.3"/><path d="M4.4 11.3h15.2v8a2.4 2.4 0 0 1-2.4 2.4H6.8a2.4 2.4 0 0 1-2.4-2.4z"/>'
const GIFT_STROKE = '<rect x="2.7" y="7.3" width="18.6" height="4" rx="1.3"/><path d="M4.4 11.3v8a2.4 2.4 0 0 0 2.4 2.4h10.4a2.4 2.4 0 0 0 2.4-2.4v-8"/><path d="M12 7.3v14.4"/><path d="M12 7.3c-1.3 0-4.7-.3-4.7-2.2 0-1.2.9-1.9 2-1.9 1.9 0 2.7 1.8 2.7 4.1zm0 0c1.3 0 4.7-.3 4.7-2.2 0-1.2-.9-1.9-2-1.9-1.9 0-2.7 1.8-2.7 4.1z"/>'
const ICONS = {
    claimed: {
        f: '<path d="m12 2 3 2 3.6.4.4 3.6 2 4-2 3-.4 3.6-3.6.4-3 2-3-2-3.6-.4L4 15l-2-3 2-4 .4-3.6L8 4z"/>',
        s: '<path d="m12 2 3 2 3.6.4.4 3.6 2 4-2 3-.4 3.6-3.6.4-3 2-3-2-3.6-.4L4 15l-2-3 2-4 .4-3.6L8 4z"/><path d="m7.5 11.8 3 3 6-6" stroke-width="2.2"/>',
    },
    // f = relleno suave (duotono, del color del estado) · s = trazo
    egg: {
        f: '<path d="M12 2.9c-3.7 0-6.6 5.1-6.6 10 0 4.9 2.9 8.2 6.6 8.2s6.6-3.3 6.6-8.2c0-4.9-2.9-10-6.6-10z"/>',
        s: '<path d="M12 2.9c-3.7 0-6.6 5.1-6.6 10 0 4.9 2.9 8.2 6.6 8.2s6.6-3.3 6.6-8.2c0-4.9-2.9-10-6.6-10z"/><path d="M6.2 14.2c1.3-1 2.5-1 3.8 0s2.5 1 3.8 0 2.5-1 3.8 0"/><path d="M9.2 8.1c.5-1.2 1.2-2.1 2.1-2.8"/><path d="M20.3 2.3c.18 1.05.63 1.5 1.68 1.68-1.05.18-1.5.63-1.68 1.68-.18-1.05-.63-1.5-1.68-1.68 1.05-.18 1.5-.63 1.68-1.68z"/><path d="M4.1 6.2c.13.75.45 1.07 1.2 1.2-.75.13-1.07.45-1.2 1.2-.13-.75-.45-1.07-1.2-1.2.75-.13 1.07-.45 1.2-1.2z"/>',
    },
    gift: {
        f: GIFT_FILL,
        s: GIFT_STROKE,
    },
    trophy: {
        f: '<path d="M7.2 3.2h9.6v6.1a4.8 4.8 0 0 1-9.6 0z"/><path d="M11.2 14h1.6v4.1h-1.6z"/><path d="M9.2 18.1h5.6v2.9H9.2z"/>',
        s: '<path d="M7.2 3.2h9.6v6.1a4.8 4.8 0 0 1-9.6 0z"/><path d="M16.8 4.9h3.4v1.7a3.7 3.7 0 0 1-3.7 3.7M7.2 4.9H3.8v1.7a3.7 3.7 0 0 0 3.7 3.7"/><path d="M12 14.1v4.1"/><path d="M8.2 21h7.6M9.2 18.1h5.6v2.9H9.2z"/>',
    },
    check: {
        f: '<circle cx="12" cy="12" r="9.2"/>',
        s: '<circle cx="12" cy="12" r="9.2"/><path d="M7.5 12.3l3.1 3.1 6-6.4"/>',
    },
    search: {
        f: '<circle cx="10.6" cy="10.6" r="6.9"/>',
        s: '<circle cx="10.6" cy="10.6" r="6.9"/><path d="M15.5 15.5 21 21"/>',
    },
    // Reloj de arena: arena arriba, chorrito y montón abajo.
    hourglass: {
        f: '<path d="M9 5.1h6c-.18 1.65-1.28 3.05-2.8 4h-.4C10.28 8.15 9.18 6.75 9 5.1zM8.1 19.7c.35-2.5 1.9-4.2 3.9-4.2s3.55 1.7 3.9 4.2z"/>',
        s: '<path d="M5.7 2.6h12.6M5.7 21.4h12.6"/><path d="M7.6 2.6v4c0 1.5.8 2.9 2 3.7L12 12l-2.4 1.7c-1.2.8-2 2.2-2 3.7v4"/><path d="M16.4 2.6v4c0 1.5-.8 2.9-2 3.7L12 12l2.4 1.7c1.2.8 2 2.2 2 3.7v4"/><path d="M12 11.6v3.8"/>',
    },
    lock: {
        f: '<rect x="4.6" y="10.2" width="14.8" height="10.8" rx="2.6"/>',
        s: '<rect x="4.6" y="10.2" width="14.8" height="10.8" rx="2.6"/><path d="M8.1 10.2V7.4a3.9 3.9 0 0 1 7.8 0v2.8"/><circle cx="12" cy="14.7" r="1.15" fill="currentColor" stroke="none"/><path d="M12 15.6v1.8"/>',
    },
    // Sesión: persona dentro de un círculo (cuenta de Discord).
    login: {
        f: '<circle cx="12" cy="12" r="9.2"/>',
        s: '<circle cx="12" cy="12" r="9.2"/><circle cx="12" cy="9.4" r="3.1"/><path d="M6.2 18.2c1.2-2.4 3.3-3.7 5.8-3.7s4.6 1.3 5.8 3.7"/>',
    },
    // Agotado: el mismo regalo del drop, tachado con una raya diagonal limpia.
    soldout: {
        f: `<g mask="url(#soldMask)">${GIFT_FILL}</g>`,
        s: `<defs><mask id="soldMask"><rect width="24" height="24" fill="#fff"/><path d="M4 4l16 16" stroke="#000" stroke-width="4.6" stroke-linecap="round" fill="none"/></mask></defs><g mask="url(#soldMask)">${GIFT_STROKE}</g><path d="M4 4l16 16" stroke-width="1.8"/>`,
    },
    shield: {
        f: '<path d="M12 2.6 4.5 5.3v6.4c0 5.7 7.5 9.4 7.5 9.4s7.5-3.7 7.5-9.4V5.3z"/>',
        s: '<path d="M12 2.6 4.5 5.3v6.4c0 5.7 7.5 9.4 7.5 9.4s7.5-3.7 7.5-9.4V5.3z"/><path d="M12 8.3v4.6"/><circle cx="12" cy="16.1" r=".95" fill="currentColor" stroke="none"/>',
    },
    alert: {
        f: '<path d="M10.9 3.1 2.6 18.1a2.2 2.2 0 0 0 1.9 3.3h15a2.2 2.2 0 0 0 1.9-3.3L13.1 3.1a1.3 1.3 0 0 0-2.2 0z"/>',
        s: '<path d="M10.9 3.1 2.6 18.1a2.2 2.2 0 0 0 1.9 3.3h15a2.2 2.2 0 0 0 1.9-3.3L13.1 3.1a1.3 1.3 0 0 0-2.2 0z"/><path d="M12 9.2v4.7"/><circle cx="12" cy="17.3" r=".95" fill="currentColor" stroke="none"/>',
    },
}

function badgeIcon(name) {
    const ic = ICONS[name] || ICONS.gift
    const fill = ic.f ? `<g style="fill:var(--accent);fill-opacity:.32;stroke:none">${ic.f}</g>` : ""
    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${fill}${ic.s}</svg>`
}

// Paletas por situación. bg = 3 tonos del degradado de fondo; a / b = acentos
// principal y secundario; confetti = colores de las piezas.
const PALETTES = {
    // Neutro: cian + violeta sobre azul noche.
    info: {
        bg: ["#070b1f", "#111b3b", "#1b0f2f"], a: "#87f3ff", b: "#a78bfa",
        confetti: ["#87f3ff", "#a78bfa", "#7ef0bc", "#f5d76e", "#f78fb3"],
    },
    // Conseguido: verde esmeralda + oro sobre verde profundo.
    success: {
        bg: ["#031510", "#063326", "#08213a"], a: "#5df2b0", b: "#ffd166",
        confetti: ["#5df2b0", "#ffd166", "#87f3ff", "#f78fb3", "#ffffff", "#a78bfa"],
    },
    // Ya reclamado: violeta + oro sobre morado.
    claimed: {
        bg: ["#0f0824", "#1e1245", "#2d0f33"], a: "#c9b6ff", b: "#ffd166",
        confetti: ["#c9b6ff", "#ffd166", "#f78fb3", "#87f3ff"],
    },
    // Caducado: naranja ardiente sobre marrón rojizo.
    expired: {
        bg: ["#1c0b08", "#321510", "#1c0e22"], a: "#ff9d7a", b: "#ff6b6b",
        confetti: ["#ff9d7a", "#ff6b6b", "#ffd166"],
    },
    // Necesita iniciar sesión: azul eléctrico tipo Discord.
    login: {
        bg: ["#050a26", "#0d1b52", "#1b1257"], a: "#7ea2ff", b: "#b4a7ff",
        confetti: ["#7ea2ff", "#b4a7ff", "#87f3ff"],
    },
    // Error: rojo rosado.
    error: {
        bg: ["#1d0810", "#33101c", "#1c0b24"], a: "#ff6b81", b: "#ff9d7a",
        confetti: ["#ff6b81", "#ff9d7a"],
    },
    // Aviso / límite de intentos: ámbar.
    warning: {
        bg: ["#1d1505", "#33230a", "#1d0f22"], a: "#ffd166", b: "#ff9d7a",
        confetti: ["#ffd166", "#ff9d7a"],
    },
    // Easter egg: rosa chicle + oro + cian.
    easter: {
        bg: ["#140726", "#2a0f45", "#0e1c3d"], a: "#ff8fd8", b: "#ffe08a",
        confetti: ["#ff8fd8", "#ffe08a", "#87f3ff", "#b79bff", "#7ef0bc", "#ffffff"],
    },
}

// Etiqueta que va encima del icono. Todas las pantallas llevan una (si no se pasa
// `kicker`, sale la de su estado) para que el espacio de arriba sea siempre el mismo.
const DEFAULT_KICKERS = {
    info: "Información",
    success: "¡Conseguido!",
    claimed: "Ya lo tienes",
    expired: "Terminado",
    login: "Sesión necesaria",
    error: "Error",
    warning: "Aviso",
    easter: "Logro oculto",
}

function hexToRgb(hex) {
    const h = hex.replace("#", "")
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(", ")
}

function paletteVars(p) {
    return `
                    --bg1: ${p.bg[0]};
                    --bg2: ${p.bg[1]};
                    --bg3: ${p.bg[2]};
                    --accent: ${p.a};
                    --accent-rgb: ${hexToRgb(p.a)};
                    --accent-2: ${p.b};
                    --accent-2-rgb: ${hexToRgb(p.b)};`
}

// Anti-enumeración de códigos: tope de peticiones por IP y ventana.
// Detrás de nginx la IP real viene en X-Real-IP; en local cae a req.ip.
function createDropRateLimiter({ max = 120, windowMs = 60 * 1000 } = {}) {
    const hits = new Map()
    return function dropRateLimit(req, res, next) {
        const now = Date.now()
        for (const [ip, entry] of hits) {
            if (entry.resetAt <= now) hits.delete(ip)
        }
        const ip = String(req.headers?.["x-real-ip"] || req.ip || "unknown")
        const entry = hits.get(ip) || { count: 0, resetAt: now + windowMs }
        if (entry.resetAt <= now) {
            entry.count = 0
            entry.resetAt = now + windowMs
        }
        entry.count++
        hits.set(ip, entry)
        if (entry.count > max) {
            res.set?.("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)))
            return res.status(429).send(renderCelebrationPage({
                title: "Demasiados intentos",
                kicker: "Espera un poco",
                message: "Estás abriendo demasiados enlaces seguidos. Espera un minuto y vuelve a intentarlo.",
                badge: "shield",
                status: "warning",
                celebration: false,
                actionsHtml: `<a class="secondary" href="/">Volver al inicio</a>`,
            }))
        }
        return next()
    }
}

function renderCelebrationPage({ title, message, badge = "gift", kicker = "", status = "info", celebration = false, detailsHtml = "", actionsHtml = "", meta }) {
    const { base, renderPageMeta } = require('./page-meta')
    const mode = celebration === "soft" ? "soft" : celebration ? "full" : "none"
    const statusKey = PALETTES[status] ? status : "info"
    const pal = PALETTES[statusKey]
    const kickerText = kicker || DEFAULT_KICKERS[statusKey]
    const kickerHtml = `<div class="kicker">${escapeHtml(kickerText)}</div>`
    return `
        <!DOCTYPE html>
        <html lang="es">
        <head>
            <meta charset="utf-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
            <meta name="theme-color" content="${pal.bg[0]}">
            <meta name="referrer" content="no-referrer">
            <link rel="icon" href="/assets/favicon.ico" sizes="32x32">
            <link rel="icon" href="/assets/favicon-48.png" type="image/png" sizes="48x48">
            <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png">
            ${renderPageMeta(meta || {
                title: badge === 'egg' ? 'Logro oculto' : (title || 'Celebración'),
                description: badge === 'egg' ? 'Descubre el logro oculto del sistema de niveles de TS Community Brawl.' : 'Consulta el estado y las recompensas de este drop de TS Community Brawl.',
                url: base + (badge === 'egg' ? '/easteregg' : '/'),
            })}
            <style>
                :root {${paletteVars(pal)}
                    --text: #f2fbff;
                    --muted: #c3d8f2;
                    --success: #7ef0bc;
                    --warning: #ffd166;
                }
                * { box-sizing: border-box; }
                html {
                    margin: 0;
                    max-width: 100%;
                    overflow-x: hidden;
                    overflow-x: clip;
                    background: var(--bg1);
                    -webkit-text-size-adjust: 100%;
                    text-size-adjust: 100%;
                }
                body {
                    margin: 0;
                    min-height: 100vh;
                    min-height: 100dvh;
                    max-width: 100%;
                    display: flex;
                    flex-direction: column;
                    align-items: center;
                    justify-content: flex-start;
                    overflow-x: hidden;
                    overflow-x: clip;
                    padding: clamp(16px, 4vw, 36px) clamp(12px, 3vw, 24px);
                    padding-top: max(clamp(16px, 4vw, 36px), env(safe-area-inset-top));
                    padding-right: max(clamp(12px, 3vw, 24px), env(safe-area-inset-right));
                    padding-bottom: max(clamp(16px, 4vw, 36px), env(safe-area-inset-bottom));
                    padding-left: max(clamp(12px, 3vw, 24px), env(safe-area-inset-left));
                    font-family: Inter, "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
                    color: var(--text);
                    position: relative;
                }

                /* ── Fondo: degradado en deriva + luces + polvo de estrellas ── */
                .bg {
                    position: fixed;
                    inset: 0;
                    z-index: 0;
                    overflow: hidden;
                    pointer-events: none;
                    background: linear-gradient(135deg, var(--bg1) 0%, var(--bg2) 38%, var(--bg3) 70%, var(--bg2) 100%);
                    background-size: 220% 220%;
                    animation: gradientFlow 18s ease-in-out infinite alternate;
                }
                .bg::after {
                    content: "";
                    position: absolute;
                    inset: -50%;
                    background-image:
                        radial-gradient(1.5px 1.5px at 20px 30px, rgba(255,255,255,.6), transparent),
                        radial-gradient(1px 1px at 90px 80px, rgba(var(--accent-rgb), .7), transparent),
                        radial-gradient(1.5px 1.5px at 150px 20px, rgba(255,255,255,.4), transparent),
                        radial-gradient(1px 1px at 60px 105px, rgba(var(--accent-2-rgb), .6), transparent);
                    background-size: 180px 120px;
                    opacity: .38;
                    animation: starDrift 90s linear infinite;
                }
                @keyframes gradientFlow {
                    0% { background-position: 0% 50%; }
                    100% { background-position: 100% 50%; }
                }
                @keyframes starDrift { to { transform: translate3d(-180px, 120px, 0); } }
                .glow {
                    position: absolute;
                    border-radius: 999px;
                    filter: blur(84px);
                    animation: floatGlow 11s ease-in-out infinite alternate;
                }
                .glow.one { width: min(34rem, 70vw); height: min(34rem, 70vw); top: -6%; left: -8%; background: radial-gradient(circle, rgba(var(--accent-rgb), .5), transparent 70%); opacity: .55; }
                .glow.two { width: min(32rem, 66vw); height: min(32rem, 66vw); bottom: -8%; right: -8%; background: radial-gradient(circle, rgba(var(--accent-2-rgb), .46), transparent 70%); opacity: .5; animation-delay: 2s; }
                .glow.three { width: min(22rem, 50vw); height: min(22rem, 50vw); top: 38%; left: 52%; background: radial-gradient(circle, rgba(var(--accent-rgb), .22), transparent 70%); opacity: .6; animation-delay: 4s; }
                @keyframes floatGlow {
                    from { transform: translate3d(0, 0, 0) scale(1); }
                    to { transform: translate3d(0, -28px, 0) scale(1.1); }
                }

                /* ── Tarjeta cristal ── */
                .card {
                    position: relative;
                    width: min(100%, 640px);
                    max-width: 100%;
                    margin: auto;
                    padding: clamp(1.45rem, 4vw, 2.2rem) clamp(1.15rem, 4vw, 2rem) clamp(1.25rem, 3.4vw, 1.8rem);
                    background: linear-gradient(180deg, rgba(18, 26, 44, 0.78), rgba(8, 12, 24, 0.88));
                    border: 1px solid rgba(var(--accent-rgb), 0.28);
                    border-radius: clamp(22px, 5vw, 30px);
                    box-shadow:
                        0 34px 90px rgba(0, 0, 0, 0.55),
                        0 0 0 1px rgba(255, 255, 255, 0.03),
                        0 0 60px rgba(var(--accent-rgb), 0.08),
                        inset 0 1px 0 rgba(255, 255, 255, 0.1);
                    -webkit-backdrop-filter: blur(16px);
                    backdrop-filter: blur(16px);
                    text-align: center;
                    z-index: 2; /* por encima del confetti */
                    animation: cardIn 0.72s cubic-bezier(.2,.8,.2,1) backwards;
                    transition: transform 0.18s ease-out;
                }
                @keyframes cardIn {
                    from { opacity: 0; transform: translateY(20px) scale(0.975); }
                    to { opacity: 1; transform: none; }
                }
                /* Barra superior con colores en deriva y halo suave. */
                .card::before {
                    content: "";
                    position: absolute;
                    top: 0; left: 8%; right: 8%;
                    height: 3px;
                    border-radius: 999px;
                    background: linear-gradient(90deg, transparent, var(--accent), var(--accent-2), var(--accent), transparent);
                    background-size: 300% 100%;
                    -webkit-mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent);
                    mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent);
                    animation: barDrift 6s linear infinite;
                    opacity: .95;
                }
                .card::after {
                    content: "";
                    position: absolute;
                    top: -3px; left: 12%; right: 12%;
                    height: 9px;
                    pointer-events: none;
                    background: linear-gradient(90deg, transparent, var(--accent), var(--accent-2), transparent);
                    filter: blur(7px);
                    opacity: .6;
                }
                @keyframes barDrift { to { background-position: 300% 0; } }

                /* Rejilla y foco que siguen al cursor (solo escritorio con puntero fino). */
                .cardGrid, .cardSpot {
                    position: absolute;
                    inset: 0;
                    border-radius: inherit;
                    pointer-events: none;
                    opacity: 0;
                    transition: opacity .25s ease;
                }
                .cardGrid {
                    background-image:
                        linear-gradient(rgba(var(--accent-rgb), 0.2) 1px, transparent 1px),
                        linear-gradient(90deg, rgba(var(--accent-rgb), 0.2) 1px, transparent 1px);
                    background-size: 22px 22px;
                    -webkit-mask-image: radial-gradient(160px circle at var(--mx, 50%) var(--my, 50%), black 0%, transparent 75%);
                    mask-image: radial-gradient(160px circle at var(--mx, 50%) var(--my, 50%), black 0%, transparent 75%);
                }
                .cardSpot { background: radial-gradient(240px circle at var(--mx, 50%) var(--my, 50%), rgba(var(--accent-rgb), 0.11), transparent 70%); }
                @media (hover: hover) and (pointer: fine) {
                    .card:hover .cardGrid, .card:hover .cardSpot { opacity: 1; }
                }
                @media (hover: none), (pointer: coarse) {
                    .cardGrid, .cardSpot { display: none; }
                }

                .content { position: relative; min-width: 0; max-width: 100%; }
                .content > * { animation: rise .6s cubic-bezier(.2,.8,.2,1) both; }
                .content > :nth-child(1) { animation-delay: .06s; }
                .content > :nth-child(2) { animation-delay: .13s; }
                .content > :nth-child(3) { animation-delay: .2s; }
                .content > :nth-child(4) { animation-delay: .27s; }
                .content > :nth-child(5) { animation-delay: .34s; }
                .content > :nth-child(6) { animation-delay: .4s; }
                @keyframes rise { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }

                /* ── Icono: anillo en los colores del estado + halo compositado ── */
                .badgeWrap {
                    position: relative;
                    width: 100px;
                    height: 100px;
                    margin: 0 auto 1rem;
                    padding: 4px;
                    border-radius: 50%;
                    background: conic-gradient(from 0deg, var(--accent), var(--accent-2), var(--accent), var(--accent-2), var(--accent));
                    box-shadow: 0 16px 38px rgba(var(--accent-rgb), 0.24);
                    animation: badgeIn .8s cubic-bezier(.2,1.3,.4,1) .1s both;
                }
                .badgeWrap::after {
                    content: "";
                    position: absolute;
                    inset: -14px;
                    border-radius: 50%;
                    background: radial-gradient(circle, rgba(var(--accent-rgb), .34), transparent 68%);
                    z-index: -1;
                    filter: blur(6px);
                    animation: haloPulse 4.5s ease-in-out infinite;
                }
                @keyframes haloPulse {
                    0%, 100% { opacity: .68; transform: scale(.96); }
                    50% { opacity: 1; transform: scale(1.06); }
                }
                .badge {
                    display: flex;
                    align-items: center;
                    justify-content: center;
                    width: 100%;
                    height: 100%;
                    border-radius: 50%;
                    background: radial-gradient(circle at 30% 24%, rgba(var(--accent-rgb), 0.38), rgba(8, 13, 24, 0.97) 74%);
                    border: 1px solid rgba(255, 255, 255, 0.16);
                }
                .badge svg {
                    width: 2.8rem;
                    height: 2.8rem;
                    color: #fff;
                    stroke-linecap: round;
                    stroke-linejoin: round;
                    filter: drop-shadow(0 2px 10px rgba(var(--accent-rgb), 0.55));
                }
                @keyframes badgeIn { from { opacity: 0; transform: scale(.58) rotate(-8deg); } to { opacity: 1; transform: none; } }

                .kicker {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                    max-width: 100%;
                    margin-bottom: 0.75rem;
                    padding: 0.38rem 1rem;
                    border-radius: 1.25rem;
                    font-size: 0.8rem;
                    font-weight: 700;
                    line-height: 1.3;
                    letter-spacing: 0.04em;
                    text-align: center;
                    color: var(--text);
                    background: rgba(var(--accent-rgb), 0.14);
                    border: 1px solid rgba(var(--accent-rgb), 0.34);
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .kicker::before {
                    content: "";
                    flex: none;
                    width: 7px;
                    height: 7px;
                    border-radius: 50%;
                    background: var(--accent);
                    box-shadow: 0 0 10px rgba(var(--accent-rgb), .75);
                    animation: dotPulse 2.2s ease-in-out infinite;
                }
                @keyframes dotPulse {
                    0%, 100% { opacity: 1; transform: scale(1); }
                    50% { opacity: .45; transform: scale(.78); }
                }

                h1 {
                    margin: 0;
                    max-width: 100%;
                    padding-bottom: 0.06em;
                    font-size: clamp(1.85rem, 4.5vw, 2.65rem);
                    line-height: 1.12;
                    letter-spacing: -0.032em;
                    font-weight: 800;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    hyphens: auto;
                    text-wrap: balance;
                    background: linear-gradient(180deg, #ffffff 30%, var(--accent) 145%);
                    -webkit-background-clip: text;
                    background-clip: text;
                    -webkit-text-fill-color: transparent;
                    color: transparent;
                }
                p {
                    margin: 0.85rem auto 0;
                    max-width: min(100%, 52ch);
                    color: var(--muted);
                    font-size: clamp(0.98rem, 2vw, 1.1rem);
                    line-height: 1.6;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    hyphens: auto;
                    text-wrap: pretty;
                }
                p a {
                    display: inline;
                    min-height: 0;
                    padding: 0;
                    background: none;
                    box-shadow: none;
                    color: var(--accent);
                    text-decoration: underline;
                    text-underline-offset: 0.18em;
                    font-weight: 600;
                    overflow-wrap: anywhere;
                }
                strong { color: var(--accent); }

                /* ── Apartados ── */
                .details {
                    margin: 1.3rem auto 0;
                    width: 100%;
                    max-width: 100%;
                    min-width: 0;
                    display: grid;
                    grid-template-columns: repeat(2, minmax(0, 1fr));
                    gap: 0.65rem;
                    text-align: left;
                }
                .detail {
                    display: grid;
                    gap: 0.25rem;
                    min-width: 0;
                    max-width: 100%;
                    padding: 0.85rem 1.05rem;
                    border-radius: 18px;
                    background: linear-gradient(135deg, rgba(var(--accent-rgb), 0.09), rgba(var(--accent-2-rgb), 0.05)), #0b1120;
                    border: 1px solid rgba(var(--accent-rgb), 0.2);
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    animation: detailIn .55s cubic-bezier(.2,.8,.2,1) both;
                }
                .detail:not(.dropMetric) { grid-column: 1 / -1; }
                .dropMetric { align-content: start; }
                .details:not(:has(.dropMetric ~ .dropMetric)) > .dropMetric { grid-column: 1 / -1; }
                .detail:nth-child(1) { animation-delay: .28s; }
                .detail:nth-child(2) { animation-delay: .36s; }
                .detail:nth-child(3) { animation-delay: .44s; }
                .detail:nth-child(n+4) { animation-delay: .52s; }
                @keyframes detailIn { from { opacity: 0; transform: translateX(-14px); } to { opacity: 1; transform: none; } }
                .detail > span {
                    min-width: 0;
                    font-size: 0.8rem;
                    font-weight: 600;
                    letter-spacing: 0.02em;
                    color: var(--accent);
                    opacity: .92;
                    overflow-wrap: anywhere;
                }
                .detail > strong {
                    min-width: 0;
                    max-width: 100%;
                    font-size: 1.12rem;
                    line-height: 1.32;
                    color: var(--text);
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .dropMetric > strong { font-variant-numeric: tabular-nums; }
                .detail > strong img {
                    max-width: 100%;
                    height: 1.35em;
                    width: auto;
                    vertical-align: -0.28em;
                    margin-right: 0.2em;
                }
                .detail > small {
                    min-width: 0;
                    max-width: 100%;
                    color: var(--muted);
                    font-size: 0.94rem;
                    line-height: 1.48;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .rewardRow {
                    display: flex;
                    flex-wrap: wrap;
                    justify-content: space-between;
                    align-items: baseline;
                    gap: 0.22rem 1rem;
                    min-width: 0;
                    padding: 0.42rem 0;
                }
                .rewardRow b {
                    min-width: 0;
                    max-width: 100%;
                    font-size: 1.04rem;
                    line-height: 1.35;
                    color: var(--text);
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .rewardRow small {
                    min-width: 0;
                    max-width: 100%;
                    color: var(--muted);
                    font-size: 0.9rem;
                    line-height: 1.42;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                }
                .rewardRow + .rewardRow { border-top: 1px solid rgba(255,255,255,0.08); }
                .claimBar { height: 10px; border-radius: 999px; background: rgba(255,255,255,0.1); overflow: hidden; margin-top: 0.4rem; }
                .claimBar i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), var(--accent-2)); box-shadow: 0 0 12px rgba(var(--accent-rgb), .5); transition: width 0.8s ease; }
                .countdown { font-variant-numeric: tabular-nums; font-weight: 800; color: var(--warning); }
                .countdownPast { color: var(--muted); font-weight: 700; }

                /* ── Botones ── */
                .actions {
                    margin-top: 1.45rem;
                    display: flex;
                    justify-content: center;
                    gap: 0.75rem;
                    flex-wrap: wrap;
                }
                .actions a, .actions button {
                    position: relative;
                    overflow: hidden;
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: 0.5rem;
                    max-width: 100%;
                    min-height: 52px;
                    padding: 0.82rem 1.65rem;
                    border: 0;
                    border-radius: 1.75rem;
                    font: inherit;
                    text-decoration: none;
                    text-align: center;
                    color: #04141c;
                    font-size: 1.02rem;
                    font-weight: 800;
                    line-height: 1.25;
                    letter-spacing: 0.005em;
                    white-space: normal;
                    overflow-wrap: anywhere;
                    word-break: break-word;
                    cursor: pointer;
                    background: linear-gradient(135deg, var(--accent), var(--accent-2));
                    box-shadow: 0 14px 32px rgba(var(--accent-rgb), 0.28), inset 0 1px 0 rgba(255,255,255,.35);
                    transition: transform 0.18s ease, filter 0.18s ease, background 0.18s ease, color 0.18s ease, border-color 0.18s ease, box-shadow 0.18s ease;
                    -webkit-tap-highlight-color: transparent;
                }
                .actions a::after, .actions button::after {
                    content: "";
                    position: absolute;
                    inset: 0;
                    background: linear-gradient(110deg, transparent 35%, rgba(255,255,255,.45) 50%, transparent 65%);
                    transform: translateX(-120%);
                    transition: transform .7s ease;
                }
                @media (hover: hover) and (pointer: fine) {
                    .actions a:hover, .actions button:hover {
                        transform: translateY(-2px);
                        filter: brightness(1.07);
                        box-shadow: 0 18px 38px rgba(var(--accent-rgb), 0.38), inset 0 1px 0 rgba(255,255,255,.35);
                    }
                    .actions a:hover::after, .actions button:hover::after { transform: translateX(120%); }
                }
                @media (hover: none), (pointer: coarse) {
                    .actions a::after, .actions button::after { display: none; }
                }
                .actions a:active, .actions button:active { transform: translateY(0) scale(.98); }
                .actions a[aria-busy="true"], .actions button[aria-busy="true"], .actions button:disabled {
                    opacity: 0.72;
                    cursor: wait;
                    pointer-events: none;
                }
                .actions a.secondary, .actions button.secondary {
                    background: #0d1424;
                    color: var(--text);
                    border: 1px solid rgba(var(--accent-rgb), 0.4);
                    box-shadow: none;
                }
                .actions a.secondary::after, .actions button.secondary::after { display: none; }
                @media (hover: hover) and (pointer: fine) {
                    .actions a.secondary:hover, .actions button.secondary:hover {
                        background: linear-gradient(rgba(var(--accent-rgb), 0.2), rgba(var(--accent-rgb), 0.2)), #0d1424;
                        border-color: var(--accent);
                        color: #fff;
                        filter: none;
                        box-shadow: 0 10px 26px rgba(var(--accent-rgb), 0.18);
                    }
                }

                /* ── Foco accesible de alto contraste ── */
                :is(a, button, [tabindex]):focus-visible {
                    outline: 3px solid #ffffff;
                    outline-offset: 3px;
                    scroll-margin-block: 24px;
                }
                p a:focus-visible, .detail a:focus-visible {
                    border-radius: 4px;
                    background: rgba(var(--accent-rgb), 0.16);
                }
                .actions a:focus-visible, .actions button:focus-visible {
                    outline: 3px solid #ffffff;
                    outline-offset: 3px;
                    box-shadow: 0 0 0 6px rgba(var(--accent-rgb), 0.36), 0 14px 32px rgba(var(--accent-rgb), 0.28);
                }
                .actions a.secondary:focus-visible, .actions button.secondary:focus-visible {
                    border-color: #ffffff;
                    background: linear-gradient(rgba(var(--accent-rgb), 0.2), rgba(var(--accent-rgb), 0.2)), #0d1424;
                    color: #ffffff;
                    box-shadow: 0 0 0 6px rgba(var(--accent-rgb), 0.32);
                }

                /* ── Pie de comunidad ── */
                .communityFooter {
                    position: relative;
                    margin-top: 1.35rem;
                    padding-top: .65rem;
                    border-top: 1px solid rgba(var(--accent-rgb), .17);
                }
                .communityLink {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    flex-wrap: wrap;
                    column-gap: .45rem;
                    row-gap: .2rem;
                    min-height: 44px;
                    max-width: 100%;
                    padding: .35rem .45rem;
                    border-radius: 10px;
                    color: var(--muted);
                    font-size: .84rem;
                    line-height: 1.45;
                    text-align: center;
                    text-decoration: none;
                    overflow-wrap: anywhere;
                }
                .communityLink img { width: 23px; height: 23px; border-radius: 6px; flex: none; }
                .communityName { font-weight: 650; min-width: 0; max-width: 100%; }
                .communityAction {
                    display: inline-flex;
                    align-items: center;
                    justify-content: center;
                    gap: .3rem;
                    min-width: 0;
                    max-width: 100%;
                    color: var(--accent);
                    text-underline-offset: .24em;
                }
                .communitySeparator { color: var(--muted); }
                .communityLink:is(:hover, :focus-visible) .communityActionLabel { text-decoration: underline; }
                .communityLink:focus-visible {
                    outline: 2.5px solid #ffffff;
                    outline-offset: 3px;
                    background: rgba(var(--accent-rgb), 0.14);
                    color: var(--text);
                }
                .communityLink svg { flex: none; width: 13px; height: 13px; }
                .srOnly { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

                canvas {
                    position: fixed;
                    inset: 0;
                    width: 100%;
                    height: 100%;
                    pointer-events: none;
                    z-index: 1; /* detrás de la tarjeta */
                }

                /* ── Responsive: móvil y pantallas estrechas o bajas ── */
                @media (max-width: 600px) {
                    body {
                        padding: 14px 12px;
                        padding-top: max(14px, env(safe-area-inset-top));
                        padding-right: max(12px, env(safe-area-inset-right));
                        padding-bottom: max(14px, env(safe-area-inset-bottom));
                        padding-left: max(12px, env(safe-area-inset-left));
                    }
                    .glow { filter: blur(60px); }
                    .glow.three { display: none; }
                    .card {
                        width: 100%;
                        padding: 1.45rem 1.1rem 1.3rem;
                        border-radius: 24px;
                    }
                    .cardGrid, .cardSpot { display: none; }
                    .badgeWrap { width: 92px; height: 92px; margin-bottom: 0.9rem; }
                    .badge svg { width: 2.55rem; height: 2.55rem; }
                    .kicker { font-size: 0.8rem; padding: 0.36rem 0.9rem; margin-bottom: 0.72rem; }
                    h1 { font-size: clamp(1.6rem, 7.2vw, 2.15rem); line-height: 1.14; }
                    p { font-size: clamp(0.95rem, 3.8vw, 1.05rem); line-height: 1.56; margin-top: 0.78rem; }
                    .details { margin-top: 1.2rem; gap: 0.65rem; }
                    .detail { padding: 0.85rem 0.95rem; border-radius: 18px; }
                    .detail > span { font-size: 0.78rem; }
                    .detail > strong { font-size: 1.08rem; }
                    .detail > small { font-size: 0.92rem; }
                    .rewardRow { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.18rem; padding: 0.45rem 0; }
                    .rewardRow b { font-size: 1.02rem; }
                    .rewardRow small { text-align: left; font-size: 0.9rem; }
                    .claimBar { height: 10px; }
                    .actions { flex-direction: column; align-items: stretch; gap: 0.65rem; margin-top: 1.35rem; }
                    .actions a, .actions button { width: 100%; min-height: 50px; font-size: 1rem; padding: 0.82rem 1.25rem; }
                }
                @media (max-width: 480px) {
                    .details { grid-template-columns: minmax(0, 1fr); }
                }
                @media (max-width: 380px) {
                    body {
                        padding: 10px 8px;
                        padding-top: max(10px, env(safe-area-inset-top));
                        padding-right: max(8px, env(safe-area-inset-right));
                        padding-bottom: max(10px, env(safe-area-inset-bottom));
                        padding-left: max(8px, env(safe-area-inset-left));
                    }
                    .card { padding: 1.25rem 0.9rem 1.1rem; border-radius: 20px; }
                    .badgeWrap { width: 78px; height: 78px; margin-bottom: 0.75rem; }
                    .badge svg { width: 2.2rem; height: 2.2rem; }
                    .kicker { font-size: 0.75rem; padding: 0.32rem 0.78rem; margin-bottom: 0.62rem; }
                    h1 { font-size: clamp(1.38rem, 7vw, 1.72rem); }
                    p { font-size: 0.93rem; line-height: 1.5; }
                    .detail { padding: 0.75rem 0.85rem; border-radius: 16px; }
                    .detail > strong { font-size: 1rem; }
                    .detail > small { font-size: 0.87rem; }
                    .rewardRow b { font-size: 0.96rem; }
                    .rewardRow small { font-size: 0.85rem; }
                    .actions { margin-top: 1.15rem; gap: 0.55rem; }
                    .actions a, .actions button { min-height: 48px; font-size: 0.95rem; padding: 0.75rem 1rem; }
                    .communityFooter { margin-top: 1.05rem; padding-top: 0.55rem; }
                    .communityLink { column-gap: .35rem; font-size: .78rem; }
                    .communityLink img { width: 19px; height: 19px; }
                }
                @media (max-width: 330px) {
                    .card { padding: 1.1rem 0.75rem 1rem; border-radius: 18px; }
                    .badgeWrap { width: 68px; height: 68px; }
                    .badge svg { width: 1.95rem; height: 1.95rem; }
                    h1 { font-size: 1.3rem; }
                    .detail { padding: 0.68rem 0.75rem; }
                    .communitySeparator { display: none; }
                }
                /* Pantallas bajas (móvil en horizontal): compacta el icono y márgenes. */
                @media (max-height: 560px) {
                    .badgeWrap { width: 68px; height: 68px; margin-bottom: 0.55rem; }
                    .badge svg { width: 1.95rem; height: 1.95rem; }
                    .card { padding-top: 1rem; padding-bottom: 1rem; }
                    .kicker { margin-bottom: 0.5rem; }
                    .details { margin-top: 0.95rem; }
                    .actions { margin-top: 1rem; }
                    .communityFooter { margin-top: 0.9rem; }
                }

                @media (forced-colors: active) {
                    h1 { background: none; -webkit-text-fill-color: CanvasText; color: CanvasText; }
                    .card, .detail, .kicker, .claimBar, .actions a, .actions button { border: 1px solid CanvasText; }
                    .claimBar i { background: Highlight; forced-color-adjust: none; }
                    :is(a, button, [tabindex]):focus-visible { outline: 3px solid Highlight; }
                }

                html.is-paused *, html.is-paused *::before, html.is-paused *::after {
                    animation-play-state: paused !important;
                }

                @media (prefers-reduced-motion: reduce) {
                    *, *::before, *::after {
                        animation: none !important;
                        transition: none !important;
                        scroll-behavior: auto !important;
                    }
                    .bg { background-size: 100% 100%; background-position: 50% 50%; }
                    .bg::after { inset: 0; transform: none; }
                    .glow { transform: none; }
                    .card { transform: none !important; will-change: auto; }
                    .cardGrid, .cardSpot, #confetti { display: none !important; }
                    .actions a::after, .actions button::after { display: none !important; }
                    .actions a:hover, .actions a:active, .actions button:hover, .actions button:active { transform: none !important; }
                }
            </style>
        </head>
        <body class="status-${escapeHtml(statusKey)}">
            <div class="bg" aria-hidden="true">
                <div class="glow one"></div>
                <div class="glow two"></div>
                <div class="glow three"></div>
            </div>

            <main class="card" aria-labelledby="pageTitle">
                <div class="cardGrid" aria-hidden="true"></div>
                <div class="cardSpot" aria-hidden="true"></div>
                <div class="content">
                    ${kickerHtml}
                    <div class="badgeWrap" aria-hidden="true"><div class="badge">${badgeIcon(statusKey === "claimed" && badge !== "egg" ? "claimed" : badge)}</div></div>
                    <h1 id="pageTitle">${escapeHtml(title)}</h1>
                    <p>${message ?? ""}</p>
                    ${detailsHtml ? `<div class="details">${detailsHtml}</div>` : ""}
                    ${actionsHtml ? `<div class="actions">${actionsHtml}</div>` : ""}
                </div>
                <footer class="communityFooter">
                    <a class="communityLink" href="https://tscommunity.es/discord" target="_blank" rel="noopener">
                        <img src="/assets/server-icon-128.webp" width="23" height="23" alt="">
                        <span class="communityName">TS Community Brawl</span>
                        <span class="communityAction">
                            <span class="communitySeparator" aria-hidden="true">-</span>
                            <span class="communityActionLabel">Entrar al servidor</span>
                            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10" stroke-linecap="round" stroke-linejoin="round"/></svg>
                        </span>
                        <span class="srOnly">(se abre en una pestaña nueva)</span>
                    </a>
                </footer>
            </main>

            <script>
                // Pausa animaciones CSS mientras la pestaña está oculta.
                (function() {
                    var root = document.documentElement;
                    function syncVisibility() {
                        if (root && root.classList) root.classList.toggle('is-paused', Boolean(document.hidden));
                    }
                    syncVisibility();
                    document.addEventListener('visibilitychange', syncVisibility);
                })();
                // Tilt + rejilla: solo con puntero fino, hover real y sin reducción de movimiento.
                (function() {
                    var card = document.querySelector('.card');
                    if (!card || !window.matchMedia) return;
                    var pointerQuery = window.matchMedia('(hover: hover) and (pointer: fine)');
                    var motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
                    if (!pointerQuery.matches || motionQuery.matches) return;
                    var raf = null, bounds = null, point = null, active = false, disabled = false;
                    function clamp(v, min, max) { return v < min ? min : v > max ? max : v; }
                    function reset() {
                        if (raf) { cancelAnimationFrame(raf); raf = null; }
                        bounds = null;
                        point = null;
                        if (!active) return;
                        active = false;
                        card.style.transform = '';
                        card.style.willChange = '';
                    }
                    function update(e) {
                        if (disabled || document.hidden) return;
                        point = { x: e.clientX, y: e.clientY };
                        if (raf) return;
                        raf = requestAnimationFrame(function() {
                            raf = null;
                            if (disabled || document.hidden || !point) return;
                            var r = bounds || (bounds = card.getBoundingClientRect());
                            if (!r || !r.width || !r.height) return;
                            var x = point.x - r.left, y = point.y - r.top;
                            active = true;
                            card.style.willChange = 'transform';
                            card.style.setProperty('--mx', x + 'px');
                            card.style.setProperty('--my', y + 'px');
                            var px = clamp((x - r.width / 2) / r.width, -0.5, 0.5);
                            var py = clamp((y - r.height / 2) / r.height, -0.5, 0.5);
                            card.style.transform = 'perspective(950px) rotateX(' + (-py * 6).toFixed(2) + 'deg) rotateY(' + (px * 9).toFixed(2) + 'deg)';
                        });
                    }
                    function onEnter(e) {
                        if (disabled || document.hidden) return;
                        bounds = card.getBoundingClientRect();
                        update(e);
                    }
                    function onKeyDown(e) {
                        if (e && e.key === 'Tab') reset();
                    }
                    function onVisibility() {
                        if (document.hidden) reset();
                    }
                    function onMotionChange(e) {
                        disabled = Boolean(e && e.matches);
                        if (disabled) reset();
                    }
                    card.addEventListener('mouseenter', onEnter, { passive: true });
                    card.addEventListener('mousemove', update, { passive: true });
                    card.addEventListener('mouseleave', reset);
                    card.addEventListener('focusin', reset);
                    window.addEventListener('keydown', onKeyDown, { passive: true });
                    window.addEventListener('blur', reset);
                    window.addEventListener('resize', reset, { passive: true });
                    window.addEventListener('scroll', reset, { passive: true });
                    document.addEventListener('visibilitychange', onVisibility);
                    if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
                    else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
                })();
                // Evita doble envío / doble navegación al pulsar acciones repetidamente.
                (function() {
                    var actions = document.querySelector('.actions');
                    if (!actions) return;
                    var locked = false, unlockTimer = null;
                    function resetLock() {
                        locked = false;
                        if (unlockTimer) { clearTimeout(unlockTimer); unlockTimer = null; }
                        var busyEls = actions.querySelectorAll('[aria-busy="true"]');
                        for (var i = 0; i < busyEls.length; i++) busyEls[i].removeAttribute('aria-busy');
                    }
                    actions.addEventListener('click', function(e) {
                        if (e.defaultPrevented) return;
                        if (e.button && e.button !== 0) return;
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                        var ctrl = e.target && e.target.closest ? e.target.closest('a, button') : null;
                        if (!ctrl || !actions.contains(ctrl)) return;
                        if (ctrl.tagName === 'A') {
                            var href = ctrl.getAttribute('href') || '';
                            if (!href || href.charAt(0) === '#' || ctrl.target === '_blank' || ctrl.hasAttribute('download')) return;
                        }
                        if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
                        if (locked) {
                            e.preventDefault();
                            e.stopPropagation();
                            return;
                        }
                        locked = true;
                        ctrl.setAttribute('aria-busy', 'true');
                        unlockTimer = setTimeout(resetLock, 8000);
                    });
                    window.addEventListener('pageshow', resetLock);
                    window.addEventListener('offline', resetLock);
                })();
                // Cuenta atrás (solo si la página la incluye y no ha cerrado).
                (function() {
                    var el = document.getElementById('dropCountdown');
                    if (!el) return;
                    var expires = Number(el.getAttribute('data-expires')) || 0;
                    var serverNow = ${Date.now()};
                    var attrNow = Number(el.getAttribute('data-now')) || 0;
                    var clientStart = Date.now();
                    var perfStart = typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : null;
                    var baseNow = attrNow > 0 ? attrNow : (serverNow > 0 && serverNow < expires ? serverNow : clientStart);
                    var timer = null, pendingReload = false, waitingOnline = false;
                    function currentNow() {
                        // performance.now() puede pararse al suspender el equipo: vale el que más avance.
                        var elapsed = Math.max(0, Date.now() - clientStart, perfStart !== null ? performance.now() - perfStart : 0);
                        return baseNow + elapsed;
                    }
                    function pad(n) { return String(n).padStart(2, '0'); }
                    function stop() {
                        if (timer !== null) {
                            clearInterval(timer);
                            timer = null;
                        }
                    }
                    function tryReload() {
                        if (!pendingReload || document.hidden) return;
                        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                            if (!waitingOnline && window.addEventListener) {
                                waitingOnline = true;
                                window.addEventListener('online', function onOnline() {
                                    waitingOnline = false;
                                    tryReload();
                                }, { once: true });
                            }
                            return;
                        }
                        pendingReload = false;
                        // Un solo reload cada 30 s: evita un bucle si el reloj
                        // o la respuesta aún no reflejan el cierre.
                        var k = 'celebReload:' + location.pathname, last = 0, nowMs = Date.now();
                        try { last = Number(sessionStorage.getItem(k)) || 0; } catch (e) {}
                        if (!last || nowMs - last > 30000 || nowMs < last) {
                            try { sessionStorage.setItem(k, String(nowMs)); } catch (e) {}
                            location.reload();
                        }
                    }
                    function tick() {
                        var left = Math.max(0, expires - currentNow());
                        var h = Math.floor(left / 3600000);
                        var m = Math.floor(left % 3600000 / 60000);
                        var s = Math.floor(left % 60000 / 1000);
                        var d = Math.floor(h / 24);
                        var nextText = d > 0 ? d + 'd ' + pad(h % 24) + ':' + pad(m) + ':' + pad(s) : pad(h) + ':' + pad(m) + ':' + pad(s);
                        if (el.textContent !== nextText) el.textContent = nextText;
                        if (left <= 0) {
                            stop();
                            if (el.dataset.done !== "1") {
                                el.dataset.done = "1";
                                pendingReload = true;
                            }
                            tryReload();
                        }
                    }
                    function start() {
                        if (timer === null && !document.hidden && el.dataset.done !== "1") {
                            timer = setInterval(tick, 1000);
                        }
                    }
                    tick();
                    start();
                    document.addEventListener('visibilitychange', function() {
                        if (document.hidden) {
                            stop();
                        } else if (el.dataset.done !== "1") {
                            tick();
                            start();
                        } else if (pendingReload) {
                            tryReload();
                        }
                    });
                })();
            </script>
            ${mode !== "none" ? `
                <canvas id="confetti" aria-hidden="true"></canvas>
                <script>
                    (function() {
                        const canvas = document.getElementById('confetti');
                        if (!canvas) return;
                        const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
                        if (motionQuery && motionQuery.matches) return;
                        const ctx = canvas.getContext ? canvas.getContext('2d') : null;
                        if (!ctx) return;

                        const pieces = [];
                        const timers = new Set();
                        const colors = ${JSON.stringify(pal.confetti)};
                        const mode = '${mode}';
                        const rainDuration = mode === 'full' ? 9500 : 7500;
                        let W = 0, H = 0, dpr = 1, small = false, scale = 1;
                        let rafId = 0, resizeRaf = 0, lastTime = 0;
                        let started = false, rainStarted = false, rainLooping = true, rainElapsed = 0, stopped = false;

                        function schedule(fn, delay) {
                            if (stopped) return;
                            const id = setTimeout(() => {
                                timers.delete(id);
                                if (!stopped) fn();
                            }, delay);
                            timers.add(id);
                        }

                        function clearTimers() {
                            for (const id of timers) clearTimeout(id);
                            timers.clear();
                        }

                        function resize() {
                            if (stopped) return;
                            const nextW = window.innerWidth || 0;
                            const nextH = window.innerHeight || 0;
                            const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
                            if (nextW === W && nextH === H && nextDpr === dpr && canvas.width > 0) return;
                            W = nextW;
                            H = nextH;
                            dpr = nextDpr;
                            small = W < 600;
                            // En móvil las piezas son algo más grandes para que se vean.
                            scale = small ? 1.3 : 1;
                            canvas.width = Math.round(W * dpr);
                            canvas.height = Math.round(H * dpr);
                            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
                        }

                        function onResize() {
                            if (stopped || !started || document.hidden || resizeRaf) return;
                            resizeRaf = requestAnimationFrame(() => {
                                resizeRaf = 0;
                                resize();
                            });
                        }

                        function pick() { return colors[Math.floor(Math.random() * colors.length)]; }

                        function piece(o) {
                            return Object.assign({
                                w: (7 + Math.random() * 8) * scale,
                                h: (12 + Math.random() * 10) * scale,
                                color: pick(),
                                rot: Math.random() * Math.PI * 2,
                                spin: (Math.random() - 0.5) * 0.3,
                                tilt: Math.random() * Math.PI * 2,
                                tiltSpeed: 0.08 + Math.random() * 0.18,
                                round: Math.random() < 0.22,
                                alpha: 1,
                                age: 0,
                                gravity: 0.3,
                                drag: 0.985,
                                loop: false
                            }, o);
                        }

                        // Una tanda de los dos cañones (esquinas de abajo), disparando
                        // hacia arriba y hacia el centro.
                        function cannonBatch(count) {
                            if (stopped || document.hidden || !W || !H) return;
                            const power = Math.min(Math.max(H, 480), 900) / 32;
                            for (let i = 0; i < count; i++) {
                                const left = i % 2 === 0;
                                const angle = (56 + Math.random() * 26) * Math.PI / 180;
                                const speed = power * (0.6 + Math.random() * 0.8);
                                pieces.push(piece({
                                    x: left ? -8 : W + 8,
                                    y: H * (0.78 + Math.random() * 0.2),
                                    dx: (left ? 1 : -1) * Math.cos(angle) * speed,
                                    dy: -Math.sin(angle) * speed
                                }));
                            }
                            ensureLoop();
                        }

                        // La descarga sale en 6 tandas seguidas (no todo de golpe),
                        // así parece una ráfaga y no un bloque.
                        function cannons(total) {
                            const batches = 6;
                            for (let b = 0; b < batches; b++) {
                                schedule(() => cannonBatch(Math.ceil(total / batches)), b * 90);
                            }
                        }

                        // Lluvia suave que ENTRA POR ARRIBA y termina tras unos segundos
                        // para no dejar trabajo de animación infinito en segundo plano.
                        function rain(count) {
                            if (stopped || document.hidden || !W || !H) return;
                            rainStarted = true;
                            for (let i = 0; i < count; i++) {
                                pieces.push(piece({
                                    x: Math.random() * W,
                                    y: -20 - Math.random() * H * 1.1,
                                    w: (5 + Math.random() * 6) * scale,
                                    h: (8 + Math.random() * 9) * scale,
                                    dx: (Math.random() - 0.5) * 1.2,
                                    dy: 1.1 + Math.random() * 1.7,
                                    spin: (Math.random() - 0.5) * 0.15,
                                    alpha: 0.45 + Math.random() * 0.3,
                                    loop: true
                                }));
                            }
                            ensureLoop();
                        }

                        function cleanup() {
                            if (stopped) return;
                            stopped = true;
                            clearTimers();
                            if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
                            if (resizeRaf) { cancelAnimationFrame(resizeRaf); resizeRaf = 0; }
                            pieces.length = 0;
                            if (W && H) ctx.clearRect(0, 0, W, H);
                            canvas.width = 0;
                            canvas.height = 0;
                            window.removeEventListener('resize', onResize);
                            document.removeEventListener('visibilitychange', onVisibilityChange);
                            if (motionQuery) {
                                if (typeof motionQuery.removeEventListener === 'function') motionQuery.removeEventListener('change', onMotionChange);
                                else if (typeof motionQuery.removeListener === 'function') motionQuery.removeListener(onMotionChange);
                            }
                        }

                        function pauseLoop() {
                            if (rafId) {
                                cancelAnimationFrame(rafId);
                                rafId = 0;
                            }
                            lastTime = 0;
                        }

                        function frame(now) {
                            rafId = 0;
                            if (stopped || document.hidden) { lastTime = 0; return; }
                            const ts = typeof now === 'number' ? now : performance.now();
                            const dtMs = lastTime ? Math.min(Math.max(ts - lastTime, 4), 48) : 16.667;
                            lastTime = ts;
                            const dt = dtMs / 16.667;

                            if (rainStarted && rainLooping) {
                                rainElapsed += dtMs;
                                if (rainElapsed >= rainDuration) rainLooping = false;
                            }

                            ctx.clearRect(0, 0, W, H);
                            for (let i = pieces.length - 1; i >= 0; i--) {
                                const p = pieces[i];
                                p.age += dt;
                                if (p.loop) {
                                    p.x += p.dx * dt;
                                    p.y += p.dy * dt;
                                    if (!rainLooping) {
                                        p.alpha -= 0.008 * dt;
                                        if (p.alpha <= 0 || p.y > H + 24) { pieces.splice(i, 1); continue; }
                                    } else {
                                        if (p.y > H + 24) { p.y = -24; p.x = Math.random() * W; }
                                        if (p.x < -24) p.x = W + 24;
                                        if (p.x > W + 24) p.x = -24;
                                    }
                                } else {
                                    const drag = Math.pow(p.drag, dt);
                                    p.dx *= drag;
                                    p.dy = Math.min(p.dy * drag + p.gravity * dt, 5.5);
                                    p.x += p.dx * dt;
                                    p.y += p.dy * dt;
                                    if (p.age > 110) p.alpha -= 0.012 * dt;
                                    if (p.alpha <= 0 || p.y > H + 40) { pieces.splice(i, 1); continue; }
                                }
                                p.rot += p.spin * dt;
                                p.tilt += p.tiltSpeed * dt;
                                // Las piezas de la lluvia aún fuera de pantalla no se dibujan.
                                if (p.y < -30) continue;
                                ctx.save();
                                ctx.translate(p.x, p.y);
                                ctx.rotate(p.rot);
                                // El "giro" 3D de cada pieza: se aplasta y se estira.
                                ctx.scale(1, Math.cos(p.tilt));
                                ctx.globalAlpha = Math.max(0, p.alpha);
                                ctx.fillStyle = p.color;
                                if (p.round) {
                                    ctx.beginPath();
                                    ctx.arc(0, 0, p.w / 2, 0, Math.PI * 2);
                                    ctx.fill();
                                } else {
                                    ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
                                }
                                ctx.restore();
                            }

                            if (pieces.length) {
                                rafId = requestAnimationFrame(frame);
                            } else if (started && timers.size === 0) {
                                cleanup();
                            }
                        }

                        function ensureLoop() {
                            if (!stopped && !rafId && !document.hidden && pieces.length) {
                                lastTime = 0;
                                rafId = requestAnimationFrame(frame);
                            }
                        }

                        function startCelebration() {
                            if (stopped || started || document.hidden) return;
                            started = true;
                            resize();
                            if (mode === "full") {
                                // Descarga de los cañones y, mientras todavía hay confetti en
                                // el aire, la lluvia empieza a entrar por arriba: sin cortes.
                                schedule(() => cannons(small ? 54 : 84), 150);
                                schedule(() => rain(small ? 36 : 60), 700);
                            } else {
                                // "Ya lo tienes": solo lluvia suave, entrando por arriba.
                                schedule(() => rain(small ? 34 : 56), 900);
                            }
                        }

                        function onVisibilityChange() {
                            if (stopped) return;
                            if (document.hidden) {
                                pauseLoop();
                            } else if (!started) {
                                startCelebration();
                            } else if (pieces.length) {
                                resize();
                                ensureLoop();
                            } else if (timers.size === 0) {
                                cleanup();
                            }
                        }

                        function onMotionChange(e) {
                            if (e && e.matches) cleanup();
                        }

                        window.addEventListener('resize', onResize, { passive: true });
                        document.addEventListener('visibilitychange', onVisibilityChange);
                        if (motionQuery) {
                            if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotionChange);
                            else if (typeof motionQuery.addListener === 'function') motionQuery.addListener(onMotionChange);
                        }
                        if (!document.hidden) startCelebration();
                    })();
                </script>
            ` : ""}
        </body>
        </html>
    `
}

module.exports = { renderCelebrationPage, escapeHtml, createDropRateLimiter, badgeIcon }
