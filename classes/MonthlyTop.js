const {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ContainerBuilder,
    MessageFlags,
    SeparatorBuilder,
    SeparatorSpacingSize,
    TextDisplayBuilder,
} = require("discord.js")
const Drops = require("./Drops.js")
const { STAFF_ROLE_IDS, STAFF_TRIAL_ROLE_ID, STAFF_CANDIDATE_ROLE_IDS, STAFF_CANDIDATE_ROLES } = require("../config/staff.js")
const StaffMonthlyVoteApi = require("./StaffMonthlyVoteApi.js")

const MAIN_GUILD_ID = Drops.MAIN_GUILD_ID
const TOP_SIZE = 5
const PODIUM_SIZE = 3

const REWARD_COINS = [100000, 75000, 50000, 30000, 20000]

const LEGACY_STAFF_TOP_ROLES = [
    "1566503897747427489",
    "1566503915825004696",
]
// Solo controla los avisos de apertura y resultado de la votación.
const STAFF_VOTE_MESSAGES_ENABLED = true
const STAFF_VOTE_CHANNEL_ID = "1160813323655331850"
const STAFF_VOTE_URL = "https://panel.tscommunity.es/votacion"

const XP_EMOJI_FALLBACK = "<:XP:1566510335123259442>"
const MESSAGES_EMOJI_FALLBACK = "<:messages:1566509692190982315>"

const CHANNELS = {
    public: "1566501706785624114",
    admin: "1127922884568957010",
    staffVote: STAFF_VOTE_CHANNEL_ID,
}

const TOP_ROLES = {
    members: [
        "1566503932937638069",
        "1566503977728737342",
        "1566503994006700062",
    ],
    staff: [
        "1566503572726882476",
    ],
}

const MEDALS = ["🥇", "🥈", "🥉"]
const TS_EMOJI = "<:TS:1573805431212740629>"
const COINS_EMOJI = "<:moneda:1578139310752923778>"
const TOP_COMMAND = "</top:1442957320408666191>"
const ANNOUNCEMENT_OPENING = "Continuamos con esta dinámica en **TS Community Brawl**, reconociendo a los miembros más activos y al Staff más destacado de cada mes."
const DEFAULT_STAFF_APPRECIATION = "Queremos agradecerle especialmente su labor instruyendo al Staff, gestionando y buscando nuevas alianzas, así como su gran actividad y compromiso con el servidor."
const DEFAULT_ANNOUNCEMENT_NOTE = "Disculpad los tres días de retraso. Estamos trabajando en varios proyectos internos, entre ellos el **Evento Navideño de Economía**, que esperamos abrir en los próximos días en ⁠💲┇economía."

function commafy(value) {
    return (Number(value) || 0).toLocaleString("en-US", { maximumFractionDigits: 10 }).replace(/,/g, ".")
}

function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text
}

function getSpanishMonthName(period) {
    return new Intl.DateTimeFormat("es-ES", {
        timeZone: "Europe/Madrid",
        month: "long",
        year: "numeric",
    }).format(new Date(`${period}-02T12:00:00Z`))
}

async function resolveEmojis(guild) {
    const find = (name) => guild?.emojis?.cache?.find(emoji =>
        String(emoji.name || "").toLowerCase() === name.toLowerCase())

    let xp = find("XP")
    let messages = find("messages")

    if ((!xp || !messages) && typeof guild?.emojis?.fetch === "function") {
        const fetched = await guild.emojis.fetch().catch(() => null)
        if (fetched) {
            xp = xp || fetched.find(emoji => String(emoji.name || "").toLowerCase() === "xp")
            messages = messages || fetched.find(emoji => String(emoji.name || "").toLowerCase() === "messages")
        }
    }

    return {
        xp: xp ? xp.toString() : XP_EMOJI_FALLBACK,
        messages: messages ? messages.toString() : MESSAGES_EMOJI_FALLBACK,
    }
}

function formatMemberEntry(user, index, emojis, reward, announcement = false) {
    if (!user?.id) return ""
    const position = index + 1
    const level = Number(user.level) || 0
    const medal = MEDALS[index] || "🎖️"
    const heading = announcement
        ? `- ${medal} **#${position} - <@${user.id}>**`
        : `${medal} **#${position} - Nivel ${level} - <@${user.id}>**`
    const lines = [heading]

    const messages = Number(user.messages) || 0
    const messageWord = messages === 1 ? "mensaje" : "mensajes"
    lines.push(`> ${emojis.messages} **${commafy(messages)} ${messageWord}** - ${emojis.xp} **${commafy(user.xp)} XP**`)

    if (reward) {
        const role = reward.roleId ? ` + <@&${reward.roleId}>` : ""
        lines.push(`-# ${COINS_EMOJI} **${commafy(reward.coins)} monedas**${role}`)
    }

    return lines.join("\n")
}

function formatMembersSection(entries, emojis, rewards, announcement = false) {
    const heading = announcement ? "## 🏆 `MIEMBROS DEL MES`" : "## 🏆 Miembros del Mes"
    const list = (entries || []).slice(0, TOP_SIZE)
    if (!list.length) return `${heading}\n-# Sin actividad registrada`

    return [
        heading,
        ...list.map((user, index) => {
            const reward = (rewards?.members || []).find(item => Number(item.position) === index + 1)
            return formatMemberEntry(user, index, emojis, reward, announcement)
        }),
    ].filter(Boolean).join("\n")
}

function formatStaffWinner(entries, appreciation = DEFAULT_STAFF_APPRECIATION) {
    const winner = (entries || []).find(user => user?.id)
    if (!winner) return "-# Sin elección registrada"

    return `Tras la votación interna, el reconocimiento como Staff del Mes es para <@${winner.id}>, que recibe <@&${TOP_ROLES.staff[0]}>, por su dedicación, actividad y compromiso con el servidor.\n${appreciation}`
}

function formatStaffSection(entries, announcement = false, appreciation) {
    const heading = announcement ? "## 🛡️ `STAFF DEL MES`" : "## 🛡️ Staff del Mes"
    return `${heading}\n${formatStaffWinner(entries, appreciation)}`
}

function buildRewardSection(rewards) {
    const lines = []
    for (const kind of ["members", "staff"]) {
        const entries = rewards?.[kind] || []
        if (!entries.length) continue
        const parts = entries.map(reward => {
            const medal = MEDALS[reward.position - 1] || "🎖️"
            return `${medal} <@${reward.userId}> **${commafy(reward.coins)} monedas**`
        })
        lines.push(`-# ${kind === "members" ? "👥" : "🛠️"} ${parts.join(" - ")}`)
    }
    return lines.length ? `### 🎁  RECOMPENSAS DEL MES\n${lines.join("\n")}` : ""
}

function buildRewardView(snapshot, existing = null) {
    const view = { members: [], staff: [] }
    for (const kind of ["members"]) {
        (snapshot?.[kind] || []).slice(0, REWARD_COINS.length).forEach((user, index) => {
            const position = index + 1
            const old = (existing?.[kind] || []).find(item =>
                Number(item?.position) === position && String(item?.userId) === String(user.id))
            const delivered = old?.delivered === true
            view[kind].push({
                position,
                userId: String(user.id),
                coins: delivered && Number.isFinite(Number(old?.coins))
                    ? Number(old.coins)
                    : (REWARD_COINS[index] || 0),
                roleId: TOP_ROLES[kind]?.[index] || "",
                delivered,
            })
        })
    }
    return view
}

function hasStaffRole(member) {
    return Boolean(member?.roles?.cache?.some(role => STAFF_ROLE_IDS.includes(role.id)))
}

function truncatePollText(text, max = 55) {
    const clean = String(text || "").replace(/\s+/g, " ").trim()
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean
}

function monthlyUserStats(server, period, userId) {
    const data = server?.users?.[userId]
    const inPeriod = data?.monthlyPeriod
        ? String(data.monthlyPeriod) === String(period)
        : false
    return {
        monthlyXP: inPeriod ? (Number(data.monthlyXP) || 0) : 0,
        monthlyMessages: inPeriod ? (Number(data.monthlyMessages) || 0) : 0,
        totalXP: Number(data?.xp) || 0,
    }
}

// Compartir el mismo criterio con las candidaturas del staff. No clasificar
// como miembro normal a alguien cuyos roles no se han podido consultar.
function buildMonthlySnapshot(server, members, period, getLevel) {
    const users = Object.entries(server.users || {})
        .map(([id, data]) => ({
            id, data, member: members.get(id),
            ...monthlyUserStats(server, period, id),
        }))
        .filter(user => user.member && !user.member.user?.bot && user.monthlyXP > 0)
        .sort((a, b) => b.monthlyXP - a.monthlyXP || b.monthlyMessages - a.monthlyMessages)
    const staff = users.filter(user => hasStaffRole(user.member))
    const regular = users.filter(user => !hasStaffRole(user.member))
    const serialize = entries => entries.slice(0, 10).map(user => ({
        id: user.id,
        level: getLevel(user.data.xp || 0, server.settings),
        xp: user.monthlyXP,
        messages: user.monthlyMessages,
    }))
    return {
        staff: serialize(staff),
        members: serialize(regular),
        totals: { staff: staff.length, members: regular.length },
    }
}

function buildStaffCandidates(server, members, period) {
    const source = members?.values ? [...members.values()] : []
    const candidates = []

    for (const member of source) {
        if (!member?.id || member.user?.bot) continue
        const roleId = STAFF_CANDIDATE_ROLE_IDS.find(id => member.roles?.cache?.some(role => role.id === id))
        if (!roleId) continue
        const stats = monthlyUserStats(server, period, member.id)
        candidates.push({
            id: String(member.id),
            label: truncatePollText(member.displayName || member.user?.username || member.id),
            name: member.displayName || member.user?.globalName || member.user?.username || String(member.id),
            avatarUrl: typeof member.displayAvatarURL === "function"
                ? member.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
                : "",
            role: STAFF_CANDIDATE_ROLES[roleId],
            joinedTimestamp: Number(member.joinedTimestamp) || 0,
            ...stats,
        })
    }

    candidates.sort((a, b) =>
        b.monthlyXP - a.monthlyXP
        || b.monthlyMessages - a.monthlyMessages
        || b.totalXP - a.totalXP
        || a.joinedTimestamp - b.joinedTimestamp
        || a.id.localeCompare(b.id))

    const usedLabels = new Set()
    return candidates.map(candidate => {
        let label = candidate.label
        let suffix = 2
        while (usedLabels.has(label)) {
            const ending = ` (${suffix++})`
            label = truncatePollText(candidate.label, 55 - ending.length) + ending
        }
        usedLabels.add(label)
        return { ...candidate, label }
    })
}

// Staff en Pruebas no vota, salvo que tenga además otro rango.
function canVoteStaff(member) {
    return Boolean(member?.roles?.cache?.some(role => role.id !== STAFF_TRIAL_ROLE_ID && STAFF_ROLE_IDS.includes(role.id)))
}

function buildStaffVoters(members) {
    const source = members?.values ? [...members.values()] : []
    return source
        .filter(member => member?.id && !member.user?.bot && canVoteStaff(member))
        .map(member => ({
            id: String(member.id),
            name: member.displayName || member.user?.globalName || member.user?.username || String(member.id),
            avatarUrl: typeof member.displayAvatarURL === "function"
                ? member.displayAvatarURL({ extension: "png", forceStatic: true, size: 128 })
                : "",
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "es"))
}

function formatVoteClose(closeAt) {
    return new Intl.DateTimeFormat("es-ES", {
        timeZone: "Europe/Madrid",
        day: "numeric",
        month: "long",
        hour: "2-digit",
        minute: "2-digit",
    }).format(closeAt)
}

function staffVoteCard(period) {
    return new ContainerBuilder()
        .setAccentColor(0xe5ad73)
        .addTextDisplayComponents(new TextDisplayBuilder()
            .setContent(`# ${TS_EMOJI} Staff del Mes - ${capitalize(getSpanishMonthName(period))}`))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
}

function buildStaffVoteMessage(period, closeAt) {
    const button = new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Votar en la web")
        .setURL(STAFF_VOTE_URL)
    const container = staffVoteCard(period)
        .addTextDisplayComponents(new TextDisplayBuilder().setContent([
            "¿Quién ha destacado este mes por su trabajo en el servidor?",
            "",
            "Elegid a **una persona** del equipo. Podéis cambiar vuestro voto hasta el cierre.",
        ].join("\n")))
        .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
        .addTextDisplayComponents(new TextDisplayBuilder()
            .setContent(`🕒 **Cierre** - ${formatVoteClose(closeAt)} (hora peninsular)`))
        .addActionRowComponents(new ActionRowBuilder().addComponents(button))
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [new TextDisplayBuilder().setContent("@everyone"), container],
        allowedMentions: { parse: ["everyone"] },
        nonce: `staff-open-${period}`,
        enforceNonce: true,
    }
}

function buildStaffVoteResult(vote) {
    // El rol se entrega al cerrar el periodo y se conserva todo el mes siguiente.
    const [year, month] = vote.period.split("-").map(Number)
    const rewardMonth = new Date(Date.UTC(year, month, 1)).toLocaleDateString("es-ES", {
        timeZone: "Europe/Madrid", month: "long",
    })
    const result = vote.winnerId
        ? [
            `## ¡Enhorabuena, <@${vote.winnerId}>!`,
            `El equipo te ha elegido como **Staff del Mes**. Como reconocimiento, llevarás el rol <@&${TOP_ROLES.staff[0]}> durante todo el mes de **${rewardMonth}**.`,
            "",
            "Gracias por tu dedicación y por contribuir al crecimiento de TS Community Brawl.",
        ].join("\n")
        : "La votación ha terminado sin votos. Este mes el reconocimiento queda desierto."
    return {
        flags: MessageFlags.IsComponentsV2,
        components: [staffVoteCard(vote.period).addTextDisplayComponents(new TextDisplayBuilder().setContent(result))],
        reply: { messageReference: vote.messageId, failIfNotExists: false },
        allowedMentions: { parse: [], users: vote.winnerId ? [String(vote.winnerId)] : [], repliedUser: false },
        nonce: `staff-result-${vote.period}`,
        enforceNonce: true,
    }
}

function shouldSkipStaffVote(vote, period, messagesEnabled = STAFF_VOTE_MESSAGES_ENABLED) {
    if (vote?.period !== period) return false
    if (vote.closedAt || vote.winnerId || vote.resultsFinalized) return true
    return vote.source === "web" && Boolean(vote.messageId || !messagesEnabled || vote.closesAt <= Date.now())
}

async function closeLegacyStaffPolls(channel, vote) {
    const messageIds = [...new Set([
        ...(Array.isArray(vote.pollMessageIds) ? vote.pollMessageIds : []),
        ...(Array.isArray(vote.messageIds) ? vote.messageIds : []),
    ])]
    for (const messageId of messageIds) {
        let message
        try {
            message = await channel.messages.fetch(messageId)
        } catch (error) {
            if (error.code === 10008) continue
            throw error
        }
        if (message.poll && !message.poll.resultsFinalized) await message.poll.end()
    }
}

async function startStaffVote(client, guild, server, members, period, closeAt, api = StaffMonthlyVoteApi.forClient(client), messagesEnabled = STAFF_VOTE_MESSAGES_ENABLED) {
    const existing = server?.info?.monthlyStaffVote
    if (shouldSkipStaffVote(existing, period, messagesEnabled) || closeAt.getTime() <= Date.now()) {
        return { skipped: true, vote: existing }
    }

    let vote = existing?.period === period && existing.source === "web" ? existing : null
    try {
        if (!vote) {
            const candidates = buildStaffCandidates(server, members, period)
            if (!candidates.length) return { error: "no hay candidatos de staff", candidates }
            const voters = buildStaffVoters(members)
            if (!voters.length) return { error: "no hay votantes de staff", candidates }
            const response = await api.openMonthlyVote({
                period,
                closesAt: closeAt.toISOString(),
                candidates: candidates.map(({ id, label, name, avatarUrl, role }) =>
                    ({ id, label, name, avatarUrl, role })),
                voters,
            })
            const closesAt = new Date(response?.closesAt ?? closeAt).getTime()
            if (response?.status !== "open" || !Number.isFinite(closesAt) || closesAt <= Date.now()) {
                return { error: "la API no confirmó una votación abierta" }
            }
            if (existing?.period === period) {
                const channel = await resolveChannel(client, existing.channelId || STAFF_VOTE_CHANNEL_ID)
                if (channel?.guild?.id !== guild.id) return { error: "no se encontró el canal de la encuesta anterior" }
                await closeLegacyStaffPolls(channel, existing)
            }
            vote = {
                source: "web", period, channelId: STAFF_VOTE_CHANNEL_ID, messageId: null,
                candidates, openedAt: Date.now(), closesAt,
                winnerId: null, winnerLabel: null, winnerVotes: null, tieBreak: false, results: [],
            }
            // La apertura se conserva aunque Discord falle o se activen los avisos más tarde.
            await client.db.update(guild.id, { $set: { "info.monthlyStaffVote": vote } }).exec()
        }
        if (!messagesEnabled) return { vote }
        // Un aviso pendiente siempre se publica en el canal configurado en la actualidad.
        const channel = await client.channels.fetch(STAFF_VOTE_CHANNEL_ID)
        if (channel?.guild?.id !== guild.id || !channel.isTextBased() || channel.isSendable?.() === false) {
            return { vote, error: "no se puede publicar en el canal de la votación" }
        }
        if (vote.closesAt <= Date.now()) return { skipped: true, vote }
        const message = await channel.send(buildStaffVoteMessage(period, new Date(vote.closesAt)))
        await client.db.update(guild.id, {
            $set: { "info.monthlyStaffVote.channelId": STAFF_VOTE_CHANNEL_ID, "info.monthlyStaffVote.messageId": message.id }
        }).exec()
        return { vote: { ...vote, channelId: STAFF_VOTE_CHANNEL_ID, messageId: message.id }, message }
    } catch (error) {
        return { error: error.message, vote }
    }
}

async function saveStaffVoteResult(client, guild, vote, messagesEnabled) {
    await client.db.update(guild.id, { $set: { "info.monthlyStaffVote": vote } }).exec()
    if (!messagesEnabled || !vote.messageId) return vote
    try {
        const channel = await resolveChannel(client, vote.channelId || STAFF_VOTE_CHANNEL_ID)
        if (channel?.guild?.id !== guild.id || !channel.isTextBased()) throw new Error("Canal no disponible")
        await channel.send(buildStaffVoteResult(vote))
    } catch (error) {
        console.warn(`Could not announce monthly staff vote for ${guild.id}:`, error.message)
    }
    return vote
}

async function resolveLegacyStaffVote(client, guild, server, period, vote, channel, messagesEnabled) {
    const messageIds = Array.isArray(vote.pollMessageIds) && vote.pollMessageIds.length
        ? vote.pollMessageIds
        : Array.isArray(vote.messageIds) && vote.messageIds.length
            ? vote.messageIds
            : [vote.messageId]
    const results = []
    let resultsFinalized = true
    for (let groupIndex = 0; groupIndex < messageIds.length; groupIndex++) {
        let message = await channel.messages.fetch(messageIds[groupIndex]).catch(() => null)
        if (!message?.poll) return { ...vote, error: "no se encontró una encuesta anterior" }
        if (!message.poll.resultsFinalized) {
            const ended = await message.poll.end().catch(() => null)
            if (ended) message = ended
            if (!message.poll?.resultsFinalized) await message.poll?.fetch().catch(() => null)
        }
        resultsFinalized = resultsFinalized && message.poll?.resultsFinalized === true
        const groupCandidates = vote.candidates.slice(groupIndex * 10, groupIndex * 10 + 10)
        const answers = [...(message.poll?.answers?.values?.() || [])].sort((a, b) => a.id - b.id)
        results.push(...answers.map((answer, index) => ({
            id: groupCandidates[index]?.id || null,
            label: groupCandidates[index]?.label || truncatePollText(answer.text || ""),
            votes: Number(answer.voteCount) || 0,
        })).filter(item => item.id))
    }
    if (!results.length) return { ...vote, error: "la encuesta anterior no tiene resultados" }

    const candidateById = new Map((vote.candidates || []).map(candidate => [String(candidate.id), candidate]))
    const ranked = results.slice().sort((a, b) => {
        const candidateA = candidateById.get(String(a.id)) || {}
        const candidateB = candidateById.get(String(b.id)) || {}
        const statsA = monthlyUserStats(server, period, a.id)
        const statsB = monthlyUserStats(server, period, b.id)
        return b.votes - a.votes
            || statsB.monthlyXP - statsA.monthlyXP
            || statsB.monthlyMessages - statsA.monthlyMessages
            || statsB.totalXP - statsA.totalXP
            || (Number(candidateA.joinedTimestamp) || 0) - (Number(candidateB.joinedTimestamp) || 0)
            || String(a.id).localeCompare(String(b.id))
    })
    const winner = ranked[0]
    const tied = results.filter(item => item.votes === winner.votes).length > 1
    const finalVote = {
        ...vote,
        results,
        winnerId: winner.id,
        winnerLabel: winner.label,
        winnerVotes: winner.votes,
        tieBreak: tied,
        resultsFinalized,
        closedAt: Date.now(),
    }
    return saveStaffVoteResult(client, guild, finalVote, messagesEnabled)
}

async function resolveStaffVote(client, guild, server, period, api = StaffMonthlyVoteApi.forClient(client), messagesEnabled = STAFF_VOTE_MESSAGES_ENABLED) {
    const vote = server?.info?.monthlyStaffVote
    if (!vote || String(vote.period) !== String(period)) return null
    if (vote.closedAt && vote.resultsFinalized) return vote
    if (vote.source !== "web") {
        if (!vote.messageId) return { ...vote, error: "la votación no tiene mensaje de apertura" }
        const channel = await resolveChannel(client, vote.channelId || STAFF_VOTE_CHANNEL_ID)
        if (channel?.guild?.id !== guild.id || !channel.isTextBased()) {
            return { ...vote, error: "no se encontró el canal de la votación" }
        }
        try {
            return await resolveLegacyStaffVote(client, guild, server, period, vote, channel, messagesEnabled)
        } catch (error) {
            return { ...vote, error: error.message }
        }
    }

    let response
    try {
        response = await api.closeMonthlyVote({ period })
    } catch (error) {
        return { ...vote, error: error.message }
    }
    const results = Array.isArray(response?.results) ? response.results : []
    if (!results.length) return { ...vote, error: "la votación web no devolvió resultados" }

    const candidateById = new Map((vote.candidates || []).map(candidate => [String(candidate.id), candidate]))
    const ranked = results.slice().sort((a, b) => {
        const candidateA = candidateById.get(String(a.id)) || {}
        const candidateB = candidateById.get(String(b.id)) || {}
        const statsA = monthlyUserStats(server, period, a.id)
        const statsB = monthlyUserStats(server, period, b.id)
        return b.votes - a.votes
            || statsB.monthlyXP - statsA.monthlyXP
            || statsB.monthlyMessages - statsA.monthlyMessages
            || statsB.totalXP - statsA.totalXP
            || (Number(candidateA.joinedTimestamp) || 0) - (Number(candidateB.joinedTimestamp) || 0)
            || String(a.id).localeCompare(String(b.id))
    })

    const winner = Number(ranked[0]?.votes) > 0 ? ranked[0] : null
    const tied = winner ? results.filter(item => Number(item.votes) === Number(winner.votes)).length > 1 : false
    const finalVote = {
        ...vote,
        results,
        winnerId: winner?.id || null,
        winnerLabel: winner?.label || null,
        winnerVotes: winner?.votes ?? null,
        tieBreak: tied,
        resultsFinalized: true,
        closedAt: Date.now(),
    }

    return saveStaffVoteResult(client, guild, finalVote, messagesEnabled)
}

function buildStaffWinnerEntry(server, period, winnerId, level) {
    const stats = monthlyUserStats(server, period, winnerId)
    return {
        id: String(winnerId),
        level: Number(level) || 0,
        xp: stats.monthlyXP,
        messages: stats.monthlyMessages,
    }
}

function buildTopText(period, snapshot, emojis, options = {}) {
    const rewards = options.rewards || buildRewardView(snapshot)
    return [
        `# ${TS_EMOJI} MIEMBROS Y STAFF DEL MES - ${capitalize(getSpanishMonthName(period)).toUpperCase()}`,
        formatMembersSection(snapshot?.members, emojis, rewards),
        formatStaffSection(snapshot?.staff, false, options.staffAppreciation),
        `-# Consulta la clasificación del mes en curso mediante ${TOP_COMMAND}.`,
    ].join("\n\n")
}

function buildAnnouncementTemplate(period, snapshot, emojis, options = {}) {
    const rewards = options.rewards || buildRewardView(snapshot)
    return [
        `# ${TS_EMOJI} MIEMBROS Y STAFF DEL MES - ${capitalize(getSpanishMonthName(period)).toUpperCase()}`,
        "",
        ANNOUNCEMENT_OPENING,
        "",
        formatMembersSection(snapshot?.members, emojis, rewards, true),
        "",
        formatStaffSection(snapshot?.staff, true, options.staffAppreciation),
        "",
        options.announcementNote || DEFAULT_ANNOUNCEMENT_NOTE,
        "",
        "@everyone",
    ].join("\n")
}

function buildTopContainer(period, snapshot, emojis, options = {}) {
    const rewards = options.rewards || buildRewardView(snapshot)
    const separator = () => new SeparatorBuilder()
        .setDivider(true)
        .setSpacing(SeparatorSpacingSize.Small)
    const text = content => new TextDisplayBuilder().setContent(content)

    const container = new ContainerBuilder()
        .setAccentColor(0xe5ad73)
        .addTextDisplayComponents(text(`# ${TS_EMOJI} MIEMBROS Y STAFF DEL MES - ${capitalize(getSpanishMonthName(period)).toUpperCase()}`))
        .addSeparatorComponents(separator())

    container.addTextDisplayComponents(text("## 🏆 Miembros del Mes"))
    container.addSeparatorComponents(separator())

    const members = (snapshot?.members || []).slice(0, TOP_SIZE)
    if (!members.length) {
        container.addTextDisplayComponents(text("-# Sin actividad registrada"))
    } else {
        members.forEach((user, index) => {
            const reward = (rewards?.members || []).find(item => Number(item.position) === index + 1)
            container.addTextDisplayComponents(text(formatMemberEntry(user, index, emojis, reward)))
            container.addSeparatorComponents(separator())
        })
    }

    container
        .addTextDisplayComponents(text("## 🛡️ Staff del Mes"))
        .addSeparatorComponents(separator())
        .addTextDisplayComponents(text(formatStaffWinner(snapshot?.staff, options.staffAppreciation)))
        .addSeparatorComponents(separator())
        .addTextDisplayComponents(text(`-# Consulta la clasificación del mes en curso mediante ${TOP_COMMAND}.`))
    return container
}

async function resolveChannel(client, target) {
    if (!target) return null
    if (typeof target === "string") return client.channels.fetch(target).catch(() => null)
    return target
}

async function sendPublicTop(client, guild, channelTarget, snapshot, period, options = {}) {
    const channel = await resolveChannel(client, channelTarget)
    if (!channel || channel.guild?.id !== guild.id || !channel.isTextBased()) return false

    const emojis = await resolveEmojis(guild)
    const rewards = options.rewards ? buildRewardView(snapshot, options.rewards) : null
    const container = buildTopContainer(period, snapshot, emojis, {
        rewards,
        staffAppreciation: options.staffAppreciation,
    })

    try {
        await channel.send({
            components: [container],
            flags: MessageFlags.IsComponentsV2,
            allowedMentions: { parse: [] },
        })
        return true
    } catch (error) {
        console.warn(`Could not send monthly top to ${channel.id}:`, error.message)
        return false
    }
}

async function sendAdminTemplate(client, guild, channelTarget, snapshot, period, options = {}) {
    const channel = await resolveChannel(client, channelTarget)
    if (!channel || channel.guild?.id !== guild.id || !channel.isTextBased()) return false

    const emojis = await resolveEmojis(guild)
    const rewards = options.rewards ? buildRewardView(snapshot, options.rewards) : null
    const content = buildAnnouncementTemplate(period, snapshot, emojis, {
        rewards,
        staffAppreciation: options.staffAppreciation,
        announcementNote: options.announcementNote,
    })

    try {
        await channel.send({
            content,
            allowedMentions: { parse: [] },
        })
        return true
    } catch (error) {
        console.warn(`Could not send monthly announcement template to ${channel.id}:`, error.message)
        return false
    }
}

async function sendMonthlyTop(client, guild, snapshot, period, options = {}) {
    const [publicSent, adminSent] = await Promise.all([
        sendPublicTop(client, guild, CHANNELS.public, snapshot, period, options),
        sendAdminTemplate(client, guild, CHANNELS.admin, snapshot, period, options),
    ])
    return { public: publicSent, admin: adminSent }
}

async function giveMonthlyCoins(client, guild, snapshot, period, existingRewards = null) {
    const rewards = buildRewardView(snapshot, existingRewards)
    const summary = { rewards, given: 0, failed: 0, skipped: 0, error: null }
    const monthName = capitalize(getSpanishMonthName(period))
    const save = () => client.db.update(guild.id, {
        $set: { "info.monthlyTop.rewards": rewards }
    }).exec().catch(error => {
        console.warn(`Could not save monthly rewards for ${guild.id}:`, error.message)
    })

    if (!Drops.boatEnabled()) {
        summary.error = "la economía no está conectada"
        await save()
        return summary
    }

    for (const kind of ["members"]) {
        for (const reward of rewards[kind]) {
            if (reward.delivered) {
                summary.skipped++
                continue
            }
            if (Number(reward.coins) <= 0) continue

            const member = await guild.members.fetch(reward.userId).catch(() => null)
            if (!member || member.user?.bot) {
                summary.failed++
                continue
            }

            const kindLabel = kind === "members" ? "Miembro" : "Staff"
            try {
                await Drops.addBoatCoins(
                    guild.id,
                    reward.userId,
                    reward.coins,
                    `Top ${monthName} - ${kindLabel} #${reward.position}`,
                )
                reward.delivered = true
                summary.given++
                await save()
            } catch (error) {
                summary.failed++
                console.warn(`Could not give monthly coins to ${reward.userId}:`, error.message)
            }
        }
    }

    await save()
    return summary
}

function buildRoleAssignments(snapshot, roleIds = TOP_ROLES) {
    const assignments = []
    const collect = (kind, entries, roles) => {
        (roles || []).forEach((roleId, index) => {
            const user = entries?.[index]
            if (!roleId || !user?.id) return
            assignments.push({ kind, position: index + 1, roleId, userId: String(user.id) })
        })
    }

    collect("members", snapshot?.members, roleIds.members)
    collect("staff", snapshot?.staff, roleIds.staff)
    return assignments
}

async function assignTopRoles(guild, snapshot, period, roleIds = TOP_ROLES) {
    const assignments = buildRoleAssignments(snapshot, roleIds)
    const summary = { assigned: 0, removed: 0, skipped: 0, error: null }
    const configuredRoleIds = [...new Set([
        ...(roleIds.members || []),
        ...(roleIds.staff || []),
        ...LEGACY_STAFF_TOP_ROLES,
    ])].filter(Boolean)
    if (!configuredRoleIds.length) return summary

    const me = guild.members.me
    if (!me?.permissions?.has("ManageRoles")) {
        summary.error = "el bot no tiene permiso para gestionar roles"
        return summary
    }

    const roles = new Map()
    for (const roleId of configuredRoleIds) {
        const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null)
        if (!role) continue
        if (role.position >= me.roles.highest.position) {
            console.warn(`Monthly top role ${roleId} is above the bot's highest role in ${guild.id}`)
            continue
        }
        roles.set(roleId, role)
    }

    if (!roles.size) {
        summary.error = "no se encontraron los roles configurados"
        return summary
    }

    const winnerByRole = new Map(assignments.map(item => [item.roleId, item.userId]))
    for (const [roleId, role] of roles) {
        const winnerId = winnerByRole.get(roleId)
        const holders = await guild.members.fetch({ role: roleId })
            .catch(() => guild.members.cache.filter(member => member.roles.cache.has(roleId)))

        for (const member of holders.values()) {
            if (String(member.id) === String(winnerId)) continue
            try {
                await member.roles.remove(role, `Top mensual ${period}: limpieza de roles`)
                summary.removed++
            } catch (error) {
                console.warn(`Could not remove monthly top role ${roleId} from ${member.id}:`, error.message)
            }
        }
    }

    for (const assignment of assignments) {
        const role = roles.get(assignment.roleId)
        if (!role) continue
        const member = await guild.members.fetch(assignment.userId).catch(() => null)
        if (!member || member.user?.bot) {
            summary.skipped++
            continue
        }
        if (member.roles.cache.has(assignment.roleId)) continue

        try {
            await member.roles.add(role, `Top mensual ${period}: ${assignment.kind} #${assignment.position}`)
            summary.assigned++
        } catch (error) {
            console.warn(`Could not assign monthly top role ${assignment.roleId} to ${member.id}:`, error.message)
            summary.skipped++
        }
    }

    return summary
}

module.exports = {
    MAIN_GUILD_ID,
    TOP_SIZE,
    PODIUM_SIZE,
    CHANNELS,
    TOP_ROLES,
    STAFF_ROLE_IDS,
    STAFF_CANDIDATE_ROLE_IDS,
    LEGACY_STAFF_TOP_ROLES,
    STAFF_VOTE_CHANNEL_ID,
    REWARD_COINS,
    buildTopText,
    buildAnnouncementTemplate,
    buildTopContainer,
    buildRewardView,
    buildRewardSection,
    buildRoleAssignments,
    buildStaffCandidates,
    buildStaffVoters,
    buildMonthlySnapshot,
    buildStaffVoteMessage,
    buildStaffVoteResult,
    shouldSkipStaffVote,
    buildStaffWinnerEntry,
    startStaffVote,
    resolveStaffVote,
    resolveEmojis,
    sendPublicTop,
    sendAdminTemplate,
    sendMonthlyTop,
    giveMonthlyCoins,
    assignTopRoles,
    getSpanishMonthName,
    commafy,
}
