const tools = require('../../classes/Tools.js').global

module.exports = {
    async run(client, serverID, importSettings = {}, jsonData) {
        const details = []
        const data = {}
        const users = jsonData.xp || jsonData.users || (!jsonData.settings && jsonData)
        if (users && importSettings.xp) {
            const entries = Object.entries(users)
            if (!importSettings.isDev && entries.length > 2000) {
                return { error: 'Puedes importar hasta 2000 miembros por archivo.', code: 'invalidImport' }
            }
            let count = 0
            for (const [id, user] of entries) {
                // Una copia completa también incluye fichas que todavía no tienen XP.
                if (user && typeof user === 'object' && user.xp === undefined) continue
                const xp = user?.xp
                if (!/^\d{16,20}$/.test(id) || !(typeof xp === 'number' || (typeof xp === 'string' && xp.trim())) ||
                    !Number.isFinite(Number(xp)) || Number(xp) < 0) {
                    return { error: 'Hay identificadores o cantidades de XP no válidos. No se ha importado ningún dato.', code: 'invalidImport' }
                }
                // Actualizar únicamente campos presentes. No perder mensajes, rachas ni récords.
                data[`users.${id}.xp`] = Number(xp)
                if (typeof user.cooldown === 'number' && Number.isFinite(user.cooldown)) data[`users.${id}.cooldown`] = Math.round(user.cooldown)
                if (typeof user.hidden === 'boolean') data[`users.${id}.hidden`] = user.hidden
                count++
            }
            if (count) details.push(`${tools.commafy(count)} miembro${count === 1 ? '' : 's'}`)
        }
        if (jsonData.settings && importSettings.settings && importSettings.isDev) {
            data.settings = jsonData.settings
            details.push('Ajustes del servidor')
        }
        if (!details.length) return { error: 'No hay datos que importar para las opciones seleccionadas.', code: 'noData' }
        return { data, details }
    }
}
