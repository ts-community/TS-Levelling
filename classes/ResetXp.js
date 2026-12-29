// Pone a 0 la XP (total, mensual y diaria) de todos los miembros y conserva el
// resto de su ficha: mensajes, récords, rachas, voz, monedas, etc.
// Es un pipeline para que Mongo lo haga en una sola escritura atómica: lo que
// gane alguien mientras tanto no se pierde ni se pisa.
async function resetXp(client, guildId, now = Date.now()) {
    const result = await client.db.model.collection.updateOne({ _id: String(guildId) }, [{
        $set: {
            users: {
                $arrayToObject: {
                    $map: {
                        input: { $objectToArray: { $ifNull: ["$users", {}] } },
                        as: "user",
                        in: { k: "$$user.k", v: { $mergeObjects: ["$$user.v", { xp: 0, monthlyXP: 0, dailyXP: 0 }] } },
                    },
                },
            },
            "info.lastUpdate": { $literal: now },
        },
    }])
    return result.matchedCount > 0
}

module.exports = { resetXp }
