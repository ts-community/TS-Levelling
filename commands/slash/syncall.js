const { PermissionFlagsBits } = require("discord.js")

module.exports = {
    metadata: {
        permission: "Administrator",
        name: "syncall",
        description: "Sincroniza los roles de todos los miembros según la curva de XP actual.",
    },

    async run(client, int, tools) {
        const replyPublic = content => int.reply({
            content,
            allowedMentions: { parse: [] },
        })

        if (!int.guild) return replyPublic("Este comando solo puede usarse dentro de un servidor.")
        if (!int.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
            return replyPublic("Necesitas el permiso de Administrador para usar este comando.")
        }
        if (!int.guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles)) {
            return replyPublic("No tengo permiso para gestionar roles.")
        }

        await int.deferReply()

        let phase = "cargar los datos del servidor"
        try {
            const db = await tools.fetchAll(int.guild.id)
            if (!db?.settings) {
                return int.editReply({ content: "Este servidor aún no tiene datos." })
            }

            const settings = {
                maxLevel: db.settings.maxLevel,
                curve: { ...db.settings.curve },
                rounding: db.settings.rounding,
                rewards: db.settings.rewards || [],
            }
            phase = "obtener la lista de miembros"
            const members = await int.guild.members.fetch()
            const allMembers = [...members.values()]
            const progressStep = Math.max(1, Math.ceil(allMembers.length / 15))
            let checked = 0
            let updated = 0
            let unchanged = 0
            let skipped = 0
            let failed = 0
            const failures = []

            await int.editReply({
                content: `🔄 Sincronizando roles con la curva ${settings.curve[3]}x³ + ${settings.curve[2]}x² + ${settings.curve[1]}x. Revisando ${allMembers.length} miembros...`,
            })

            phase = "sincronizar los roles"
            for (const member of allMembers) {
                checked++
                const userData = db.users?.[member.id]
                const xp = Number(userData?.xp)

                if (member.user.bot || !Number.isFinite(xp) || xp <= 0) {
                    skipped++
                } else {
                    try {
                        const level = tools.getLevel(xp, settings)
                        const roleCheck = tools.checkLevelRoles(
                            int.guild.roles.cache,
                            member.roles.cache,
                            level,
                            settings.rewards
                        )

                        if (roleCheck.incorrect.length || roleCheck.missing.length) {
                            await tools.syncLevelRoles(member, roleCheck)
                            updated++
                        } else {
                            unchanged++
                        }
                    } catch (error) {
                        failed++
                        if (failures.length < 5) {
                            failures.push(`${member.id}: ${String(error.message || error).replace(/\s+/g, " ").slice(0, 120)}`)
                        }
                        console.warn(`Could not sync reward roles for ${member.id} in ${int.guild.id}:`, error.message)
                    }
                }

                if (checked % progressStep === 0 || checked === allMembers.length) {
                    phase = "actualizar el progreso"
                    await int.editReply({
                        content: `🔄 Sincronizando roles... ${checked}/${allMembers.length} miembros revisados.\nActualizados: ${updated} · Sin cambios: ${unchanged} · Sin XP: ${skipped} · Fallidos: ${failed}`,
                    })
                    phase = "sincronizar los roles"
                }
            }

            const status = failed ? "⚠️ Sincronización terminada con errores." : "✅ Sincronización completada."
            const summary = [
                status,
                `Curva usada: ${settings.curve[3]}x³ + ${settings.curve[2]}x² + ${settings.curve[1]}x.`,
                `Miembros revisados: ${checked}/${allMembers.length} · Actualizados: ${updated} · Sin cambios: ${unchanged} · Sin XP/bots: ${skipped} · Fallidos: ${failed}`,
            ]
            if (failures.length) summary.push(`Primeros fallos:\n${failures.join("\n")}`)

            phase = "publicar el resumen"
            return int.editReply({
                content: summary.join("\n"),
                allowedMentions: { parse: [] },
            })
        } catch (error) {
            console.warn(`Could not run syncall for ${int.guild.id} while trying to ${phase}:`, error)
            const errorMessage = error instanceof Error ? error.message : String(error)
            const displayedError = errorMessage.length > 1500
                ? `${errorMessage.slice(0, 1497)}...`
                : errorMessage
            return int.editReply({
                content: `❌ No se pudo completar la sincronización de roles al ${phase}.\nError: ${displayedError || String(error)}`,
                allowedMentions: { parse: [] },
            })
        }
    },
}
