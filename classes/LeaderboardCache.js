// Shared snapshots: the interactive web can refresh in the background, while
// machine resources wait for an expired snapshot to refresh (fail closed).
module.exports = function createLeaderboardCache({ load, onLoad = () => {}, onError = console.error, ttl = 60000, max = 100, now = Date.now }) {
    const entries = new Map()
    function refresh(key) {
        const entry = entries.get(key) || {}
        if (entry.pending) return entry.pending
        entry.pending = Promise.resolve().then(() => load(key)).then(data => {
            // Si hubo una escritura durante la lectura, compartir la nueva versión.
            if (entries.get(key) !== entry) return get(key, { fresh: true })
            entry.data = data
            entry.at = now()
            // Un ID inventado no ocupa sitio: así no se puede expulsar al servidor real de la caché.
            if (data == null) entries.delete(key)
            const settled = [...entries].filter(([, item]) => item.at !== undefined)
            if (settled.length > max) {
                const removable = settled.find(([id, item]) => id !== key && !item.pending)
                if (removable) entries.delete(removable[0])
            }
            onLoad(key, data)
            return data
        }).finally(() => {
            entry.pending = null
            if (entry.at === undefined && entries.get(key) === entry) entries.delete(key)
        })
        entries.set(key, entry)
        return entry.pending
    }
    function current(key) {
        const entry = entries.get(key)
        return entry && entry.at !== undefined && now() - entry.at < ttl ? entry.data : undefined
    }
    function get(key, { fresh = false } = {}) {
        const entry = entries.get(key)
        if (!entry || entry.data === undefined || entry.at === undefined) return refresh(key)
        if (now() - entry.at >= ttl) {
            const pending = refresh(key)
            if (fresh) return pending
            pending.catch(onError)
        }
        return Promise.resolve(entry.data)
    }
    return {
        refresh, get, current,
        invalidate: key => entries.delete(key),
        peek: key => entries.get(key),
    }
}
