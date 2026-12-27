const test = require("node:test")
const assert = require("node:assert/strict")
const { visibleRows } = require("../classes/WebLeaderboard")

const rows = [500, 400, 300, 200].map((xp, i) => ({ id: String(i), xp, rank: i + 1 }))
const ids = list => list.map(row => row.id).join("")

test("la clasificación respeta el máximo de entradas y 0 enseña a todos", () => {
    assert.equal(ids(visibleRows(rows, { maxEntries: 2 })), "01")
    assert.equal(ids(visibleRows(rows, { maxEntries: 0 })), "0123")
    assert.equal(ids(visibleRows(rows, { maxEntries: 100 })), "0123")
    assert.equal(ids(visibleRows(rows, { maxEntries: 3 }, 400)), "01")
})
