const Tools = require("../../classes/Tools.js")
let tools = Tools.global

module.exports = {

    async run(client, serverID, importSettings={}, guilds) {

        let transferFrom = importSettings.serverID
        let foundServer = guilds.find(x => x.id == transferFrom)

        if (!foundServer) return { error: "No estás en el servidor de origen." }
        else if (foundServer && !foundServer.owner) return { error: "Tienes que ser propietario del servidor de origen." }
        else if (foundServer.id == serverID) return { error: "El origen y el destino no pueden ser el mismo servidor." }

        let toTransfer = []
        if (importSettings.xp) toTransfer.push("users")
        if (importSettings.settings) toTransfer.push("settings")
        if (!toTransfer.length) return { error: "Elige si quieres importar la XP o los ajustes." }

        let details = []
        let importedUsers = 0

        let transferData = await client.db.fetch(transferFrom, toTransfer)
        if (!transferData) return { error: `No hay datos guardados de ${foundServer.name}.`, code: "invalidImport" }

        let newData = {}

        if (importSettings.xp) {
            let now = Date.now();
            for (const [id, user] of Object.entries(transferData.users || {})) {
                const xp = Number(user?.xp ?? NaN)
                if (!/^\d{16,20}$/.test(id) || !Number.isFinite(xp) || xp < 0) continue
                importedUsers++
                // Solo los campos trasladados: la ficha del destino conserva mensajes, rachas y récords.
                newData[`users.${id}.xp`] = xp
                if (user.cooldown > now) newData[`users.${id}.cooldown`] = user.cooldown
            }
            if (!importedUsers && !importSettings.settings) return { error: "El servidor de origen no tiene miembros con XP.", code: "noData" }
            details.push(`${tools.commafy(importedUsers)} miembro${importedUsers === 1 ? "" : "s"}`)
        }

        if (importSettings.settings) {
            let currentSettings = await client.db.fetch(serverID, "settings").then(x => x.settings)
            let transferSettings = transferData.settings
            transferSettings.rewards = currentSettings.rewards
            transferSettings.multipliers.roles = currentSettings.multipliers.roles
            transferSettings.multipliers.channels = currentSettings.multipliers.channels
            if (transferSettings.levelUp.channel.length > 8) transferSettings.levelUp.channel = currentSettings.levelUp.channel
            newData["settings"] = transferSettings
            details.push("Ajustes del servidor")
        }

        return { data: newData, details }

    }
    
}