function getMadridParts(date) {
    const parts = new Intl.DateTimeFormat("en", {
        timeZone: "Europe/Madrid",
        hourCycle: "h23",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit"
    }).formatToParts(date)
    return Object.fromEntries(parts.map(part => [part.type, part.value]))
}

function getMadridDateAt(year, month, day, hour = 0, minute = 0) {
    const utcGuess = Date.UTC(year, month - 1, day, hour, minute)
    for (const offset of [1, 2]) {
        const candidate = new Date(utcGuess - offset * 60 * 60 * 1000)
        const parts = getMadridParts(candidate)
        if (Number(parts.year) === year &&
            Number(parts.month) === month &&
            Number(parts.day) === day &&
            Number(parts.hour) === hour &&
            Number(parts.minute) === minute) return candidate
    }
    return new Date(utcGuess)
}

function getStaffVoteWindow(now = new Date()) {
    const parts = getMadridParts(now)
    const year = Number(parts.year)
    const month = Number(parts.month)
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
    const period = `${parts.year}-${parts.month}`
    // Solo diciembre de 2026 se adelanta un día. Después, los tres últimos días naturales.
    const openDay = period === "2026-12" ? 28 : daysInMonth - 2
    return {
        period,
        openAt: getMadridDateAt(year, month, openDay, 0, 0),
        closeAt: new Date(getMadridDateAt(year, month, daysInMonth, 23, 59).getTime() + 59_999),
    }
}

module.exports = { getMadridParts, getStaffVoteWindow }
