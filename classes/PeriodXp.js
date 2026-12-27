// Suma XP de un premio a los tres totales. Si la ficha todavía es del día o del
// mes anterior, ese contador empieza de nuevo con el premio: incrementarlo a
// secas lo dejaba en el periodo viejo y el siguiente mensaje lo borraba.
// `user` necesita dailyPeriod y monthlyPeriod.
function periodXpUpdate(userId, amount, user = {}, now = new Date()) {
    // Aquí dentro: RecordTracker también carga Drops
    const { getMadridDay, getMadridMonth } = require("./RecordTracker.js")
    const path = `users.${userId}.`
    const $inc = { [path + "xp"]: amount }
    const $set = {}
    for (const [name, period] of [["daily", getMadridDay(now)], ["monthly", getMadridMonth(now)]]) {
        if (String(user?.[name + "Period"] || "") === period) {
            $inc[path + name + "XP"] = amount
            continue
        }
        $set[path + name + "XP"] = amount
        $set[path + name + "Messages"] = 0
        $set[path + name + "Period"] = period
    }
    return Object.keys($set).length ? { $inc, $set } : { $inc }
}

const periodFields = userId => [`users.${userId}.dailyPeriod`, `users.${userId}.monthlyPeriod`]

module.exports = { periodXpUpdate, periodFields }
