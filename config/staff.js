const STAFF_TRIAL_ROLE_ID = "1107331844866846770"

// Rangos de TS: identidad de staff y permiso específico de gestión de drops.
const STAFF_ROLE_IDS = [
    "1106553480803516437", // Fundador
    "1107345436492185753", // Co-Fundador
    "1106553536839422022", // Administrador
    "1202685031219200040", // Instructor
    "1107329826982989906", // Moderador
    "1577092700136808468", // Ayudante
    STAFF_TRIAL_ROLE_ID, // Staff en Pruebas
]

// Nombres exactos que acepta TS-API, en orden de prioridad si se tienen varios roles.
const STAFF_CANDIDATE_ROLES = {
    "1106553536839422022": "Administrador",
    "1202685031219200040": "Instructor",
    "1107329826982989906": "Moderador",
    "1577092700136808468": "Ayudante",
}
const STAFF_CANDIDATE_ROLE_IDS = Object.keys(STAFF_CANDIDATE_ROLES)

const DROP_MANAGER_ROLE_IDS = [
    "1106553480803516437",
    "1107345436492185753",
    "1106553536839422022",
    "1202685031219200040",
]

module.exports = { STAFF_ROLE_IDS, STAFF_TRIAL_ROLE_ID, STAFF_CANDIDATE_ROLES, STAFF_CANDIDATE_ROLE_IDS, DROP_MANAGER_ROLE_IDS }
