const config = require('../config.json')
const recordsConfig = require('../config/records.js')
const Discord = require('discord.js')

// this class contains all sorts of misc functions used around the bot

class Tools {
    constructor(client, int) {
        
        this.WEBSITE = config.siteURL
        if (!this.WEBSITE.startsWith("http")) this.WEBSITE = "https://gdcolon.com/polaris" // backup URL or some buttons will break

        this.COLOR = 0x00ff80   // polaris green

        // has manage guild perm
        this.canManageServer = function(member=int?.member, nahnvm) {
            return nahnvm || (member && member.permissions.has(Discord.PermissionFlagsBits.ManageGuild))
        }

        // has manage roles perm
        this.canManageRoles = function(member=int?.member, nahnvm) {
            return nahnvm || (member && member.permissions.has(Discord.PermissionFlagsBits.ManageRoles))
        }

        // is in developer list
        this.isDev = function(user=int.user) {
            return config.developer_ids.includes(user?.id)
        }

        // converts a string (e.g. "rank") into a clickable slash command
        this.commandTag = function(cmd) {
            let foundCmd = client.application.commands.cache.find(x => x.name == cmd && x.type == Discord.ApplicationCommandType.ChatInput)
            return foundCmd?.id ? `</${cmd}:${foundCmd.id}>`: `\`/${cmd}\``
        }

        // some common error messages
        this.errors = {
            xpDisabled: `¡El XP no está activado en este servidor!${this.canManageServer() ? ` (actívalo con ${this.commandTag("config")})` : ""}`,
            noData: "Este servidor aún no tiene datos.",
            noBotXP: "¡Los bots no pueden ganar XP, bobo!",
            noBotView: "Los bots no ganan XP, no hay nada que ver aquí.",
            cantManageRoles: "¡No tengo permiso para gestionar roles!",
            notMod: "¡No tienes permiso para usar este comando!"
        }

        // Usuario objetivo de los comandos de consulta (/rank, /records,
        // /top): la opción "user" o "member", o el objetivo del menú de
        // contexto (Check XP y cía no tienen options). null si es el autor.
        this.getTargetUser = function() {
            const found = int?.options?.get?.("user") || int?.options?.get?.("member")
            return found?.user ?? found?.member?.user ?? int?.targetUser ?? null
        }

        // Miembro objetivo unificado para slash (opción member) y menús de
        // contexto (targetMember/targetUser). Devuelve { member, user }.
        // member es null si el usuario salió del servidor o no se encontró.
        this.resolveTargetMember = async function() {
            const opt = int?.options?.get?.("user") || int?.options?.get?.("member")
            if (opt?.member) return { member: opt.member, user: opt.user || opt.member.user }
            if (opt?.user && int?.guild) {
                // La opción ya suele traer el miembro resuelto: no gastar un
                // fetch de API (menos latencia en /rank <member>, /addxp...).
                const fetched = opt.member || await int.guild.members.fetch(opt.user.id).catch(() => null)
                return { member: fetched, user: opt.user }
            }
            if (int?.targetMember) return { member: int.targetMember, user: int.targetUser || int.targetMember.user }
            if (int?.targetUser) {
                const fetched = int?.guild ? await int.guild.members.fetch(int.targetUser.id).catch(() => null) : null
                return { member: fetched, user: int.targetUser }
            }
            return { member: int?.member || null, user: int?.user || null }
        }

        // fetch settings from db/cache (+ some xp)
        // Se incluye "info" para que /records pueda aplicar el fallback
        // diario (dailyMessagesPeriod) sin lectura extra.
        this.fetchSettings = async function(userID, serverID=int.guild.id) {
            let data = await client.db.fetch(serverID, ["settings", "info", userID ? `users.${userID}` : null])
            if (!data) {
                await client.db.create({ _id: serverID })
                return await this.fetchSettings(userID, serverID)
            }
            if (!data.users) data.users = {}
            return data
        }

        // fetch all xp in the server
        this.fetchAll = async function(serverID=int.guild.id) {
            return await client.db.fetch(serverID).then(data => {
                if (!data) return
                return data
            })
        }

        // calculates current level from xp (binary search instead of a linear scan)
        this.getLevel = function(xp, settings, returnRequirement) {
            if (xp < 0) xp = 0
            let low = 0
            let high = settings.maxLevel
            while (low <= high) {
                const mid = Math.floor((low + high) / 2)
                if (this.xpForLevel(mid, settings) <= xp) low = mid + 1
                else high = mid - 1
            }
            // low is the first level whose requirement exceeds xp (capped above maxLevel)
            const level = Math.min(Math.max(low - 1, 0), settings.maxLevel)
            if (!returnRequirement) return level
            return {
                level,
                xpRequired: this.xpForLevel(level + 1, settings),
                previousLevel: this.xpForLevel(level, settings)
            }
        }

        // Reset lógico: si se pasa `info` (doc del server con
        // dailyMessagesPeriod/monthlyMessagesPeriod) y el periodo no es el
        // actual en Madrid, el valor efectivo es 0 aunque en DB siga lo de
        // ayer. Sin `info` se devuelve el valor guardado (compatibilidad).
        // Si el usuario ya tiene marcador propio (dailyPeriod/monthlyPeriod),
        // este manda sobre el global.
        const madridDay = () => {
            try {
                return new Intl.DateTimeFormat("en-CA", {
                    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit",
                }).format(new Date())
            } catch { return null }
        }
        const madridMonth = () => {
            try {
                const parts = new Intl.DateTimeFormat("en", {
                    timeZone: "Europe/Madrid", year: "numeric", month: "2-digit",
                }).formatToParts(new Date())
                const v = Object.fromEntries(parts.map(p => [p.type, p.value]))
                return `${v.year}-${v.month}`
            } catch { return null }
        }
        const dailyStale = (userData, info) => {
            const today = madridDay()
            if (!today) return false
            if (userData?.dailyPeriod) return String(userData.dailyPeriod) !== today
            // Sin marcador propio no hay prueba de actividad de hoy: el valor
            // guardado es de otro día (usuarios anteriores al reset lógico, que
            // no tienen marcador). El global NO sirve de prueba: solo dice en
            // qué periodo está el servidor, no cuándo habló este usuario.
            // Sin `info` el llamador devuelve el guardado por compatibilidad.
            return true
        }
        const monthlyStale = (userData, info) => {
            const month = madridMonth()
            if (!month) return false
            if (userData?.monthlyPeriod) return String(userData.monthlyPeriod) !== month
            // Igual que en diario: sin marcador propio el acumulado es del mes
            // pasado y debe mostrarse como 0.
            return true
        }

        this.getMessages = function(userData) {
            return userData?.messages || 0
        }

        this.getMonthlyMessages = function(userData, info) {
            if (info && monthlyStale(userData, info)) return 0
            return userData?.monthlyMessages || 0
        }

        this.getDailyMessages = function(userData, info) {
            if (info && dailyStale(userData, info)) return 0
            return userData?.dailyMessages || 0
        }

        this.getDailyXP = function(userData, info) {
            if (info && dailyStale(userData, info)) return 0
            return userData?.dailyXP || 0
        }

        this.getMonthlyXP = function(userData, info) {
            if (info && monthlyStale(userData, info)) return 0
            return userData?.monthlyXP || 0
        }

        // cuenta cuántos récords completos tiene el usuario (visibles + ocultos)
        this.getRecordsCompleted = function(userData) {
            if (!userData?.records) return 0
            let count = 0
            // recorremos todos los récords y cuentan los tiers completados
            const allRecords = recordsConfig.allRecords()
            for (const { record } of allRecords) {
                for (const tier of record.tiers) {
                    const key = `${record.id}:${tier.threshold}`
                    if (userData.records[key]) count++
                }
            }
            return count
        }

        // marca como completado un nivel (tier) de un logro. Crea users.<id>.records
        // en la DB la primera vez (lazy create), por eso no hace falta migración ni backfill.
        // Devuelve true solo si acaba de desbloquearse (útil para entregar recompensas después).
        this.unlockRecord = async function(guildID, userID, recordID, threshold) {
            const found = recordsConfig.allRecords().find(x => x.record.id === recordID)
            const tier = found?.record.tiers.find(t => t.threshold === threshold)
            if (!tier) return false

            const key = `${recordID}:${threshold}`
            const data = await client.db.fetch(guildID)
            if (data?.users?.[userID]?.records?.[key]) return false

            await client.db.update(guildID, {
                $set: { [`users.${userID}.records.${key}`]: true }
            }).exec()
            return true
        }

        // calculate xp to reach a level (memoized per settings object: the
        // function is pure, so caching by (settings, lvl) returns identical
        // values while skipping the curve reduce on repeated calls)
        const xpForLevelCache = new WeakMap()
        this.xpForLevel = function(lvl, settings) {
            if (lvl > settings.maxLevel) lvl = settings.maxLevel
            let byLevel = xpForLevelCache.get(settings)
            if (!byLevel) {
                byLevel = new Map()
                xpForLevelCache.set(settings, byLevel)
            }
            if (byLevel.has(lvl)) return byLevel.get(lvl)
            let xpRequired = Object.entries(settings.curve).reduce((total, n) => total + (n[1] * (lvl ** n[0])), 0)
            const out = settings.rounding > 1 ? settings.rounding * Math.round(xpRequired / settings.rounding) : Math.round(xpRequired)
            byLevel.set(lvl, out)
            return out
        }

        // get expected reward roles for a certain level
        this.getRolesForLevel = function(lvl, rewards) {
            if (!lvl || !rewards) return []

            let levelRoles = rewards.filter(x => x.level <= lvl) // get all reward roles less than or equal to level
            .sort((a, b) => b.level - a.level) // sort from highest to lowest level

            let topRole = levelRoles[0] // get highest level role
            if (topRole) levelRoles = levelRoles.filter(x => x.keep || (x.level == topRole.level)) // remove the rest of the non-keep roles

            return levelRoles
        }

        // check which level roles member should and shouldn't have
        this.checkLevelRoles = function(allRoles, roles, lvl, rewards, shouldHave, oldLevel) {
            rewards = rewards.filter(x => allRoles.some(r => r.id == x.id))
            if (!oldLevel) oldLevel = lvl
            if (!shouldHave) shouldHave = this.getRolesForLevel(lvl, rewards)
            let currentLevelRoles = rewards.filter(x => roles.some(r => r.id == x.id))
            
            let correct = []
            let missing = []
            shouldHave.forEach(x => {
                if (currentLevelRoles.some(r => r.id == x.id)) correct.push(x)
                else if (!x.noSync || (x.noSync && oldLevel < x.level)) missing.push(x)
            })
            let incorrect = currentLevelRoles.filter(x => !x.noSync && !shouldHave.some(r => r.id == x.id))

            return { current: currentLevelRoles, shouldHave, correct, incorrect, missing }
        }

        // adds missing level roles and removes incorrect ones
        this.syncLevelRoles = async function(member, list) {
            if (!member.guild.members.me.permissions.has(Discord.PermissionFlagsBits.ManageRoles)) return
            if (!list.incorrect.length && !list.missing.length) return
            let currentRoles = member.roles.cache
            let newRoles = currentRoles.map(x => x.id)
            .filter(x => !list.incorrect.some(r => r.id == x)) // remove incorrect roles
            .concat(list.missing.map(x => x.id)) // add missing roles
            return member.roles.set(newRoles)
        }

        // asegura el rol de hitos (config.roles.milestones.id) al miembro.
        // Misma regla que el flujo de mensajes: lo recibe cualquiera activo,
        // sin esperar a que hable. Devuelve true solo si lo acaba de dar.
        // Nunca lanza (fallos de permisos/jerarquía se ignoran como antes).
        this.ensureMilestoneRole = async function(guild, member) {
            try {
                const milestoneRoleId = config.roles?.milestones?.id
                if (!milestoneRoleId || !guild || !member) return false
                const role = guild.roles?.cache?.get(milestoneRoleId)
                if (!role || member.roles?.cache?.has(milestoneRoleId)) return false
                await member.roles.add(role)
                return true
            } catch {
                return false
            }
        }

        // get and calculate xp multiplier (for both channels and roles)
        this.getMultiplier = function(member, settings, channel=int.channel) {
            let obj = { multiplier: 1, role: 1, channel: 1, roleList: [], channelList: [] }
            let memberRoles = member.roles.cache

            obj.rolePriority = settings.multipliers.rolePriority
            obj.channelStacking = settings.multipliers.channelStacking

            let thread = {}
            if (channel && channel.isThread()) {
                thread = channel
                channel = channel.parent
            }

            let channelIDs = [ thread?.id, channel?.id, channel?.parent?.id ]  // channel order of priority (thread > channel > category)
            let foundChannelBoost = channelIDs.map(x => settings.multipliers.channels.find(c => c.id == x)).find(x => x)

            if (foundChannelBoost) {
                obj.channel = foundChannelBoost.boost
                obj.channelList = [foundChannelBoost]
            }
            
            let roleBoosts = settings.multipliers.roles.filter(x => memberRoles.has(x.id))
            let foundRoleBoost;
            if (roleBoosts.length) {

                let foundXPBan = roleBoosts.find(x => x.boost <= 0)
                if (foundXPBan) foundRoleBoost = foundXPBan

                else switch (obj.rolePriority) {
                    case "smallest": // lowest boost
                        foundRoleBoost = roleBoosts.sort((a, b) => a.boost - b.boost)[0]; break;
                    case "highest": // highest role
                        let foundTopBoost = memberRoles.sort((a, b) => b.position - a.position).find(x => roleBoosts.find(y => y.id == x.id))
                        foundRoleBoost = roleBoosts.find(x => x.id == foundTopBoost.id); break;
                    case "combine": // multiply all, holy shit
                        let combined = roleBoosts.map(x => x.boost).reduce((a, b) => a * b, 1).toFixed(4) 
                        combined = Math.min(+combined, 1000000) // 1 million max
                        obj.role = combined; obj.roleList = roleBoosts; break;
                    case "add": // add (n-1) from each
                        let filteredBoosts = roleBoosts.filter(x => x.boost != 1)
                        let summed = filteredBoosts.length == 1 ? filteredBoosts[0].boost : filteredBoosts.map(x => x.boost).reduce((a, b) => a + (b-1), 1)
                        obj.role = Number(summed.toFixed(4)); obj.roleList = filteredBoosts; break;
                    default: // largest boost 
                        obj.rolePriority = "largest"
                        foundRoleBoost = roleBoosts.sort((a, b) => b.boost - a.boost)[0]; break;
                }

                if (foundRoleBoost) {
                    obj.role = foundRoleBoost.boost
                    obj.roleList = [foundRoleBoost]
                }
            }   

            if (obj.role <= 0 || obj.channel <= 0) obj.multiplier = 0 // 0 always takes priority
            else switch (settings.multipliers.channelStacking) {
                case "largest": obj.multiplier = Math.max(obj.role, obj.channel); break; // pick largest between channel and role
                case "channel": obj.multiplier = foundChannelBoost ? obj.channel : obj.role; break; // channel always takes priority if it exists
                case "role": obj.multiplier = foundRoleBoost ? obj.role : obj.channel; break; // role takes priority if it exists
                case "add": obj.multiplier = Math.max(0, 1 + (obj.role - 1) + (obj.channel - 1)); break; // add (n-1) from each
                default: obj.channelStacking = "multiply"; obj.multiplier = obj.role * obj.channel; break; // just multiply them together
            }

            obj.multiplier = Math.round(obj.multiplier * 10000) / 10000

            return obj
        }

        this.getIndividualRoleMultiplier = function(roleID, settings) {
            const roleConfig = settings.multipliers.roles.find(r => r.id === roleID);
            return roleConfig ? roleConfig.boost : 1;
        }

        // error message if user has no xp
        this.noXPYet = function(user) {
            return this.warn(user.bot ? "*noBotXP" : user.id != int.user.id ? `¡${user.displayName} aún no tiene XP!` : `¡Aún no tienes XP! Habla un poco y vuelve a mirar.`)
        }

        // crea un embed desde un objeto, porque desprezar cómo lo hace discord.js
        this.createEmbed = function(options={}) {
            let embed = new Discord.EmbedBuilder()
            if (options.title) embed.setTitle(options.title)
            if (options.description) embed.setDescription(options.description)
            if (options.color) embed.setColor(options.color)
            if (options.author) embed.setAuthor(typeof options.author == "string" ? {name: options.author, iconURL: int.member.displayAvatarURL()} : options.author)
            if (options.footer) embed.setFooter(typeof options.footer == "string" ? {text: options.footer} : options.footer)
            if (options.fields) embed.addFields(options.fields)
            if (options.timestamp) embed.setTimestamp()
            return embed
        }

        // creates a button (or multiple)
        this.button = function(buttonOptions) {
            let isArr = Array.isArray(buttonOptions)
            if (!isArr) buttonOptions = [buttonOptions]
            buttonOptions = buttonOptions.map(b => {
                if (typeof b.style == "string") b.style = Discord.ButtonStyle[b.style]
                return b
            })

            if (isArr) return buttonOptions.map(x => new Discord.ButtonBuilder(x))
            else return new Discord.ButtonBuilder(buttonOptions[0])
        }

        // creates two confirmation buttons
        this.confirmButtons = function(titleText, titleColor, cancelText, cancelColor) {
            return this.button([
                {style: titleColor || "Success", label: titleText || 'Confirm', customId: 'confirm'},
                {style: cancelColor || "Danger", label: cancelText || 'Cancel', customId: 'cancel'}
            ])
        }

        // check if user is allowed to interact with a button
        // allowedUsers: array de IDs (o un solo ID). Por defecto solo el autor del comando.
        this.canPressButton = function(b, allowedUsers) {
            const allowed = allowedUsers ?? [int?.user.id]
            const list = Array.isArray(allowed) ? allowed : [allowed]
            return list.map(String).includes(String(b?.user?.id))
        }

        // Aviso en español cuando alguien que no es el autor intenta usar botones/menús de otro.
        // commandName (opcional): "top", "records"... para añadir "Usa /comando para abrir el tuyo."
        this.notYourButtonMsg = function(commandName) {
            const suffix = commandName ? ` Usa ${this.commandTag(commandName)} para abrir el tuyo.` : ""
            return `⛔ Solo quien usó este comando puede usar estos botones.${suffix}`
        }

        // Responde efímero en español al usuario que no puede interactuar.
        this.denyButton = function(interaction, commandName) {
            const content = this.notYourButtonMsg(commandName)
            try {
                if (interaction?.deferred || interaction?.replied) return interaction.followUp({ content, ephemeral: true }).catch(() => {})
                return interaction.reply({ content, ephemeral: true }).catch(() => {})
            } catch { return null }
        }

        // ignore the press if the user can't press that button
        this.buttonReply = function(interaction, message) {
            if (!interaction) return null
            try {
                return message ? interaction.reply(message) : interaction.deferUpdate().catch(() => {})
            } catch { return null }
        }

        // creates a component row without all the bullshit
        this.row = function(components) {
            if (!components || (Array.isArray(components) && !components[0])) return null
            if (!components.length) components = [components]
            return [new Discord.ActionRowBuilder({components})]
        }

        // disables all clickable buttons, optionally hide all except clicked
        this.disableButtons = function(btns, selected) {
            let disabledBtns = btns.map(x => x.data.style == Discord.ButtonStyle.Link ? x : x.setDisabled())
            if (selected) {
                disabledBtns = disabledBtns.filter(x => x.data.custom_id == selected.customId)
            }
            return this.row(disabledBtns)
        }

        this.getRank = async function(userID, serverID=int.guild.id) {
            // obtenemos todos los usuarios con XP
            let data = await this.fetchAll(serverID)
            if (!data?.users) return null

            // convertimos a array y ordenamos de mayor a menor XP
            let usersArray = this.xpObjToArray(data.users)
            usersArray.sort((a, b) => (b.xp || 0) - (a.xp || 0))

            // buscamos la posición del usuario
            let rank = usersArray.findIndex(u => u.id === userID)
            if (rank === -1) return null

            return rank + 1  // +1 porque el índice empieza en 0
        }

        // leaderboard global filtrado+ordenado (misma regla en /rank, /top y level up):
        // usuarios no ocultos con al menos el XP minimo, de mayor a menor XP
        this.getLeaderboard = function(users, settings) {
            const minLeaderboardXP = settings.leaderboard?.minLevel > 1
                ? this.xpForLevel(settings.leaderboard.minLevel, settings)
                : 0
            return this.xpObjToArray(users || {})
                .filter(u => !u.hidden && u.xp > 0 && u.xp >= minLeaderboardXP)
                .sort((a, b) => (b.xp || 0) - (a.xp || 0))
        }

        // posicion 1-indexed de un usuario en el leaderboard global (null si no esta)
        this.getRankPosition = function(users, userID, settings) {
            const idx = this.getLeaderboard(users, settings).findIndex(u => u.id === String(userID))
            return idx !== -1 ? idx + 1 : null
        }

        // retorna datos para adelantar al siguiente usuario con más XP
        // devuelve: { targetUserID, targetXP, belowXP, myXP, xpNeeded }
        // Versión síncrona sobre datos ya leídos (mismo cálculo que
        // getXPToOvertake pero sin lectura a DB: /rank la usa con el `db`
        // que ya tiene, ahorrando un fetchAll completo).
        this.getXPToOvertakeFromData = function(users, settings, memberID) {
            if (!users) return null

            let usersArray = this.xpObjToArray(users)
                .filter(u => u.xp > 0)
                .sort((a, b) => (b.xp || 0) - (a.xp || 0))

            let myIndex = usersArray.findIndex(u => u.id === memberID)
            if (myIndex === -1) return null

            let myXP = usersArray[myIndex].xp || 0

            // usuario directamente encima (menor índice = más XP)
            let above = myIndex > 0 ? usersArray[myIndex - 1] : null
            // usuario directamente debajo (mayor índice = menos XP), usado como ancla de inicio de la barra
            let below = myIndex < usersArray.length - 1 ? usersArray[myIndex + 1] : null

            return {
                targetUserID: above?.id || null,
                targetXP: above?.xp || 0,
                belowXP: below?.xp || 0,
                targetLevel: this.getLevel(above?.xp || 0, settings),
                myXP: myXP,
                xpNeeded: above ? (above.xp || 0) - myXP + 1 : 0,

            }
        }

        // retorna datos para adelantar al siguiente usuario con más XP
        // devuelve: { targetUserID, targetXP, belowXP, myXP, xpNeeded }
        this.getXPToOvertake = async function(memberID, serverID=int.guild.id) {
            let data = await this.fetchAll(serverID)
            if (!data?.users) return null

            return this.getXPToOvertakeFromData(data.users, data.settings, memberID)
        }

        // creates a timed yes/no confirmation (options: secs, buttons, message, timeoutMessage, onClick, onTimeout)
        this.createConfirmationButtons = function(options={}) {
            
            let secs = options.secs || 20
            let buttonData = options.buttons || []
            if (typeof buttonData == "string") buttonData = [buttonData]
            // "buttons" también acepta etiquetas: ["Confirmar", "Cancelar"].
            // La firma antigua (texto, color, texto, color) se mantiene.
            let confirmBtns
            if (buttonData.length && buttonData.every(x => typeof x === "string")) {
                const [confirmLabel, cancelLabel] = buttonData
                confirmBtns = this.button([
                    { style: "Success", label: confirmLabel || "Confirm", customId: "confirm" },
                    { style: "Danger", label: cancelLabel || "Cancel", customId: "cancel" },
                ])
            } else {
                confirmBtns = this.confirmButtons(...buttonData)
            }

            let messageData = options.message || {}
            messageData.components = this.row(confirmBtns)
            messageData.fetchReply = true

            let activeConfirmation = true
            const response = int.deferred ? int.editReply(messageData) : int.reply(messageData)
            return response.then(msg => {

                let collector = msg.createMessageComponentCollector({ time: secs * 1000 })

                collector.on('collect', async (b) => {
                    // Solo el autor del comando puede confirmar. Aviso en español.
                    if (!this.canPressButton(b)) return this.denyButton(b)
                    if (!activeConfirmation) return this.buttonReply(b)

                    else {
                        activeConfirmation = false
                        try {
                            await b.deferUpdate()
                            await msg.edit({components: this.disableButtons(confirmBtns, b)})
                            if (options.onClick) return await options.onClick(b.customId == "confirm", msg, b)
                        } catch (error) {
                            console.error("Could not handle confirmation button:", error)
                        }
                    }

                 })
                collector.on('end', () => {
                    if (activeConfirmation) {
                        msg.edit({content: `~~${messageData.content}~~\n${options.timeoutMessage}`, components: this.disableButtons(confirmBtns)}).catch(() => {})
                        if (options.onTimeout) return options.onTimeout(msg)
                    }
                })
            })
        }

        // edit the message if possible, otherwise post as reply
        // En slash no hay int.message: se usa editReply si ya se respondió/difirió.
        this.editOrReply = function(data, forceReply) {
            try {
                if (forceReply || (!int.deferred && !int.replied && !int.message)) return int.reply(data).catch(() => null)
                if (int.deferred || int.replied) return int.editReply(data).catch(() => null)
                return int.message.edit(data).then(() => int.deferUpdate().catch(() => null)).catch(() => {
                    int.reply(data).catch(() => null)
                })
            } catch { return null }
        }

        // xp is stored as an object, convert to array
        this.xpObjToArray = function(users) {
            return Object.entries(users).map(x => Object.assign({id: x[0]}, x[1]))
        }

        // sends an ephemeral reply, usually when the user did something wrong
        this.warn = function(msg) {
            if (msg.startsWith("*")) msg = this.errors[msg.slice(1)] || msg
            const data = { content: this.errors[msg] || msg, ephemeral: true }
            if (int.deferred) return int.editReply(data)
            if (int.replied) return int.followUp(data)
            return int.reply(data)
        }

        // get detailed position info on a channel, for sorting
        this.getTrueChannelPos = function(c, ChannelType=Discord.ChannelType) {
            let isThread = c.isThread()
            let channel = isThread ? c.parent : c
            let isCategory = channel?.type == ChannelType.GuildCategory
            return {
              group: isCategory ? channel.position : channel?.parent?.position ?? -1,
              section: channel && channel.isVoiceBased() ? 1 : 0,
              position: isCategory ? -1 : channel?.position + (isThread ? 0.5 : 0)
            }
        }

        // get setting from an id, e.g. "levelUp.multiple"
        this.getSettingFromID = function(id, settings) {
            let val = settings
            id.split(".").forEach(x => { val = val[x] })
            return val;
        }

        // random number between min and max, inclusive
        this.rng = function(min, max) {
            if (max == undefined && +min) { max = min; min = 1 } // rng(5) is the same as rng(1, 5)
            return Math.floor(Math.random() * (max - min + 1)) + min
        }
    
        // randomly pick from array
        this.choose = function(arr) {
            return arr[Math.floor(Math.random() * arr.length)];
        }
    
        // remove duplicates from array
        this.undupe = function(array) {
            if (!Array.isArray(array)) return array
            else return array.filter((x, y) => array.indexOf(x) == y)
        }
    
        // shuffle array
        this.shuffle = function(arr) {
            for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]] }
            return arr
        }
    
        // limit number between two values
        this.clamp = function(num, min, max) {
            return Math.min(Math.max(num, min), max)
        };
    
        // cut off text once it passes a certain length and add "..."
        this.limitLength = function(string, max, after="...") {
            if (string.length <= max) return string
            else return string.slice(0, max) + after
        }

        // capitalize first letter of word(s)
        this.capitalize = function(str, all) {
            let text = all ? str.split(" ") : [str]
            text = text.map(x => x.charAt(0).toUpperCase() + x.slice(1).toLowerCase())
            return text.join(" ")
        }

        this.commafy = function(num) {
            return num.toLocaleString("en-US", { maximumFractionDigits: 10 }).replace(/,/g, '.');
        }

        // convert timestamp to neat string (e.g. "3 minutes")
        this.time = function(ms, decimals=0, noS, shortTime) {
            let commafy = this.commafy
            if (ms > 3e16) return "Forever"
            function timeFormat(amount, str) {
                amount = +amount
                return `${commafy(amount)} ${str}${noS || amount == 1 ? "" : "s"}`
            }
            ms = Math.abs(ms)
            let seconds = (ms / 1000).toFixed(0)
            let minutes = (ms / (1000 * 60)).toFixed(decimals)
            let hours = (ms / (1000 * 60 * 60)).toFixed(decimals)
            let days = (ms / (1000 * 60 * 60 * 24)).toFixed(decimals)
            let years = (ms / (1000 * 60 * 60 * 24 * 365)).toFixed(decimals)
            if (seconds < 1) return timeFormat((ms / 1000).toFixed(2), shortTime ? "sec" : "second")
            if (seconds < 60) return timeFormat(seconds, shortTime ? "sec" : "second")
            else if (minutes < 60) return timeFormat(minutes, shortTime ? "min" : "minute")
            else if (hours <= 24) return timeFormat(hours, "hour")
            else if (days <= 365) return timeFormat(days, "day")
            else return timeFormat(years, "year")
        }

        // convert timestamp to h:m:s (e.g. 4:20)
        this.timestamp = function(ms) {
            let secs = Math.ceil(Math.max(ms, 0) / 1000)
            return `${secs} seg${secs === 1 ? "" : "s"} de cooldown`
        }

        // adds either 's or ' for plural nouns
        this.pluralS = function(msg="", full=true) {
            let extraS = msg.toLowerCase().endsWith("s") ? "" : "s"
            return full ? msg + "'" + extraS : extraS
        }

        // adds an extra s for plurals (e.g. 1 level, 2 levels)
        this.extraS = function(msg, count, onlyExtra, extra={}) {
            let extraStr = (count == 1) ? (extra.s || "") : (extra.p || "s")
            return onlyExtra ? extraStr : msg + extraStr
        }

        // debug: import xp from json
        this.jsonImport = function(serverID, url, xpKey="xp", idKey="id",) {
            fetch(url).then(res => res.json()).then(list => {
                let xpStuff = list.map(x => ({xp: Math.round(x[xpKey]), id: x[idKey]}));
                let users = {};
                xpStuff.forEach(x => users[x.id] = { xp: x.xp });
                client.db.update(serverID, { $set: { users } }).exec().then(() => { int.channel.send({ content: "Success!" }) })
            }).catch(e => { int.channel.send({ content: "Failed! " + e.message }) })
        }

    }
}

Tools.global = new Tools();  // use for files that never run functions involving the client
module.exports = Tools;
