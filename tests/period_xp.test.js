const { test } = require("node:test")
const assert = require("node:assert/strict")
const { periodXpUpdate } = require("../classes/PeriodXp.js")

test("la XP de un premio cuenta en el día y el mes actuales aunque aún no se haya hablado", () => {
    const now = new Date("2026-12-31T23:30:00Z") // 1 de enero, 00:30 en Madrid
    assert.deepEqual(periodXpUpdate("1", 50, { dailyPeriod: "2026-12-31", monthlyPeriod: "2026-12" }, now), {
        $inc: { "users.1.xp": 50 },
        $set: {
            "users.1.dailyXP": 50, "users.1.dailyMessages": 0, "users.1.dailyPeriod": "2027-01-01",
            "users.1.monthlyXP": 50, "users.1.monthlyMessages": 0, "users.1.monthlyPeriod": "2027-01",
        },
    })
    assert.deepEqual(periodXpUpdate("1", 50, { dailyPeriod: "2027-01-01", monthlyPeriod: "2027-01" }, now), {
        $inc: { "users.1.xp": 50, "users.1.dailyXP": 50, "users.1.monthlyXP": 50 },
    })
    assert.equal(periodXpUpdate("1", 50, undefined, now).$set["users.1.monthlyXP"], 50)
})
