const fs = require('node:fs/promises')
const { REST, Routes } = require('discord.js')
const { MAIN_GUILD_ID } = require('../classes/Drops')
const { active } = require('../classes/DropStaff')
const { guildDropsDefinition } = require('../commands/slash/dev_deploy')
const { metadata } = require('../commands/slash/drops')

function editable(command) {
    const keys = ['name', 'type', 'description', 'name_localizations', 'description_localizations',
        'options', 'default_member_permissions', 'nsfw']
    return Object.fromEntries(keys.filter(key => command[key] !== undefined).map(key => [key, command[key]]))
}

async function syncCommand(rest, applicationId, action = 'status', file) {
    if (!['status', 'install', 'restore'].includes(action)) throw Error('Acción válida: status, install o restore.')
    const route = Routes.applicationGuildCommands(applicationId, MAIN_GUILD_ID)
    const existing = (await rest.get(route)).find(command => command.name === 'drops' && command.type === 1)
    if (action === 'status') return { guild: MAIN_GUILD_ID, id: existing?.id || null, scope: existing ? 'guild' : 'global' }
    if (!file) throw Error('Indica un archivo de respaldo privado de esta activación.')
    if (action === 'install' && !active(MAIN_GUILD_ID)) throw Error('La política de drops de TS debe estar activa para instalar el comando.')
    let backup
    try {
        backup = JSON.parse(await fs.readFile(file, 'utf8'))
    } catch (error) {
        if (error.code !== 'ENOENT' || action !== 'install') throw error
        backup = { applicationId, guild: MAIN_GUILD_ID, before: existing ? editable(existing) : null, originalId: existing?.id || null }
        await fs.writeFile(file, JSON.stringify(backup, null, 2), { flag: 'wx', mode: 0o600 })
    }
    if (backup.applicationId !== applicationId || backup.guild !== MAIN_GUILD_ID) throw Error('El respaldo corresponde a otra aplicación o servidor.')
    const receipt = file + '.id'
    let installedId = null
    try { installedId = (await fs.readFile(receipt, 'utf8')).trim() }
    catch (error) { if (error.code !== 'ENOENT') throw error }
    if (action === 'install') {
        if ((installedId || backup.originalId) && existing?.id !== (installedId || backup.originalId)) throw Error('El comando cambió desde el respaldo.')
        const installed = await rest.post(route, { body: guildDropsDefinition(metadata) })
        if (!installedId) await fs.writeFile(receipt, installed.id, { flag: 'wx', mode: 0o600 })
        return { guild: MAIN_GUILD_ID, id: installed.id, scope: 'guild' }
    }
    if (!backup.before && !existing) return { guild: MAIN_GUILD_ID, id: null, scope: 'global' }
    if (!installedId || existing?.id !== installedId) throw Error('El ID instalado no coincide. Revisa el registro de activación antes de restaurar.')
    const single = Routes.applicationGuildCommand(applicationId, MAIN_GUILD_ID, installedId)
    if (backup.before) await rest.patch(single, { body: backup.before })
    else await rest.delete(single)
    return { guild: MAIN_GUILD_ID, id: backup.originalId, scope: backup.before ? 'guild' : 'global' }
}

if (require.main === module) {
    require('dotenv').config()
    const token = process.env.DISCORD_TOKEN, app = process.env.DISCORD_ID
    if (!token || !app) { console.error('Falta DISCORD_TOKEN o DISCORD_ID.'); process.exitCode = 1 }
    else syncCommand(new REST({ version: '10' }).setToken(token), app, process.argv[2], process.argv[3])
        .then(result => console.log(JSON.stringify(result)))
        .catch(error => { console.error(error.message); process.exitCode = 1 })
}
module.exports = { syncCommand }
