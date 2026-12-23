// Read-only preflight. No Discord messages, drop creation or balance updates.
require('dotenv').config()
const Calendar = require('../classes/ChristmasCalendar')
async function check() {
    const cfg = Calendar.settings()
    console.log('Hora peninsular', cfg.hour, 'Canal', cfg.channel, 'Código', cfg.code || 'automático')
    const items = await Calendar.openingItems()
    console.table(items.map(({ name, price, id }) => ({ name, price, id })))
    console.log('Objetos válidos. Comprueba los permisos del bot en Discord y el pack si has indicado un código.')
}
check().catch(e => {
    console.error('Comprueba UnbelievaBoat.', e.message)
    process.exitCode = 1
})
