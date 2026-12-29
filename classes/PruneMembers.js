// Elimina a los miembros con menos XP de la indicada. El filtro lo aplica Mongo
// en la propia escritura, con la XP de ese instante: antes se leía a todos, se
// filtraba en memoria y se reescribía el objeto entero, y se perdía lo que
// hubiera ganado cualquiera entre la lectura y la escritura.
const isNumber = { $isNumber: "$$user.v.xp" }

async function pruneMembers(client, guildId, minXp) {
    const result = await client.db.model.collection.updateOne({ _id: String(guildId) }, [{
        $set: {
            users: {
                $arrayToObject: {
                    $filter: {
                        input: { $objectToArray: { $ifNull: ["$users", {}] } },
                        as: "user",
                        cond: { $gte: [{ $cond: [isNumber, "$$user.v.xp", 0] }, { $literal: Number(minXp) }] },
                    },
                },
            },
        },
    }])
    return result.matchedCount > 0
}

module.exports = { pruneMembers }
