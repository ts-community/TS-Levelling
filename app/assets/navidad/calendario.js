'use strict'
const dialog = document.querySelector('dialog')
function detail(id) {
    document.getElementById('info').replaceChildren(document.getElementById(id).content.cloneNode(true))
    dialog.showModal()
}
document.getElementById('rules').onclick = () => detail('help')
for (const tile of document.querySelectorAll('.tile')) tile.onclick = () => detail('day-' + tile.dataset.day)
const refresh = document.getElementById('refresh')
if (refresh) refresh.onclick = () => location.reload()

const timer = document.querySelector('time')
const started = Date.now()
function tick() {
    const diff = Number(timer.dataset.to) - Number(document.body.dataset.now) - (Date.now() - started)
    if (diff <= 0) return location.reload()
    const seconds = Math.ceil(diff / 1000)
    const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    timer.textContent = parts.map(n => String(n).padStart(2, '0')).join(':')
}
if (timer) { tick(); setInterval(tick, 1000) }
// On mobile people switch to Discord to finish the mission.
document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !dialog.open && (refresh || (claim && !claim.disabled))) location.reload()
})
const claim = document.getElementById('claim')
if (claim) claim.onclick = async () => {
    claim.disabled = true
    claim.textContent = 'Comprobando…'
    try {
        const response = await fetch('/navidad/reclamar', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ day: Number(claim.dataset.id) }),
        })
        const { result } = await response.json()
        if (['paid', 'already', 'pending', 'soldout', 'closed', 'expired', 'login', 'mission'].includes(result)) return location.reload()
        document.getElementById('notice').textContent = result === 'member' ? 'Debes ser miembro de TS Community Brawl.' : 'No hemos podido entregar el regalo. Revisa tu progreso.'
    } catch {
        document.getElementById('notice').textContent = 'Comprueba el estado antes de volver a reclamar.'
    }
    claim.textContent = 'Consultar estado'
    claim.disabled = false
    claim.onclick = () => location.reload()
}
