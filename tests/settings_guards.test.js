const { test } = require("node:test")
const assert = require("node:assert/strict")
const { applySettingsGuards } = require("../classes/SettingsGuards.js")

const saved = { gain: { min: 50, max: 100 }, curve: { 1: 50, 2: 0, 3: 0 } }

test("los límites se comprueban con lo ya guardado, aunque solo cambie un campo", () => {
    assert.deepEqual(applySettingsGuards({ "settings.gain.min": 300 }, saved), { "settings.gain.min": 100, "settings.gain.max": 300 })
    assert.deepEqual(applySettingsGuards({ "settings.gain.min": 60 }, saved), { "settings.gain.min": 60 })
    assert.deepEqual(applySettingsGuards({ "settings.curve.1": 0 }, saved), { "settings.curve.1": 1 })
    assert.deepEqual(applySettingsGuards({ "settings.curve.1": 0, "settings.curve.2": 4 }, saved), { "settings.curve.1": 0, "settings.curve.2": 4 })
    assert.deepEqual(applySettingsGuards({ "settings.enabled": true }, { gain: { min: 9, max: 1 } }), { "settings.enabled": true })
})
