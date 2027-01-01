const { announce } = require('./StatOvertake.js')

async function recordCatch(client, message, catcherId) {
    // La imagen anterior del $inc es propia de esta captura, incluso si
    // llegan varias a la vez. No comparar con una lectura posterior compartida.
    const before = await client.db.update(message.guild.id, {
        $inc: { [`users.${catcherId}.pokemonCaught`]: 1 },
    }, { returnDocument: 'before' }).exec()
    await announce(message, before, catcherId, 'pokemonCaught')
}

module.exports = { recordCatch }
