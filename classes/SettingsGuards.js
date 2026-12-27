// La dash solo envía los ajustes que cambian. Las reglas que cruzan varios se
// comprueban con el resultado final (lo guardado + lo nuevo), no solo con lo
// recibido. Modifica y devuelve `changes` ({ "settings.gain.min": 5, ... }).
function applySettingsGuards(changes, saved = {}) {
    const value = path => {
        const key = "settings." + path
        return key in changes ? changes[key] : path.split(".").reduce((obj, part) => obj?.[part], saved)
    }
    const touches = prefix => Object.keys(changes).some(key => key.startsWith("settings." + prefix))

    // prevent min > max
    const min = value("gain.min"), max = value("gain.max")
    if (touches("gain.") && min > max) {
        changes["settings.gain.min"] = max
        changes["settings.gain.max"] = min
    }

    // prevent 0 curve
    if (touches("curve.") && [1, 2, 3].every(n => !Number(value("curve." + n)))) changes["settings.curve.1"] = 1
    return changes
}

module.exports = { applySettingsGuards }
