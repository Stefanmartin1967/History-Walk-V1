// terrain-mark.js
// La marque d'un lieu créé sur le terrain (note de conception « Saisie sur le
// terrain », 19/12/2026). Un lieu que l'admin crée sur le téléphone est caché
// aux visiteurs d'office (drapeau `introuvableCarte`, « Caché aux visiteurs ») et
// porte la date de sa création et, s'il est né pendant un suivi, le circuit
// suivi. C'est cette marque, et pas le drapeau, qui fait de lui un lieu à
// valider : un lieu disparu, caché lui aussi, n'en est pas un. « Valider &
// enregistrer » enlève la date et le drapeau, mais garde le circuit : « À
// traiter » propose ensuite de l'y ajouter (décidé par Stefan le 19/12/2026).
//
// La marque est un champ du lieu, publié avec lui : c'est ainsi qu'elle passe du
// téléphone au PC (le lieu, caché, n'est montré à aucun visiteur).
//
// PR C2 (19/12/2026) : né pendant un suivi, le lieu retient aussi la prochaine
// étape du circuit à ce moment-là (« créé avant l'étape 5 »), ou END s'il les
// avait toutes passées. « À traiter » le place ainsi dans le circuit (« Ajouter
// ici ») ; « Ne pas ajouter » lui fait oublier le circuit.

import { getPoiProp } from './utils.js';

const DATE = 'terrainDate';             // 'AAAA-MM-JJ'
const CIRCUIT_ID = 'terrainCircuitId';  // le circuit suivi, s'il y en avait un
const CIRCUIT_NAME = 'terrainCircuit';  // son nom à ce moment-là
const NEXT_STEP = 'terrainNextStep';    // la prochaine étape (id du lieu), ou END

/** Toutes les étapes passées : le lieu vient après la dernière. */
export const END = '#fin';

/**
 * Les champs à poser sur un lieu créé sur le terrain.
 * @param {{id?: string, name?: string, nextStep?: string|null}|null} circuit le
 *   circuit suivi, ou null ; nextStep : la prochaine étape, si le suivi la connaît
 * @param {Date} [now]
 * @returns {object}
 */
export function newTerrainMark(circuit, now = new Date()) {
    const pad = (n) => String(n).padStart(2, '0');
    const mark = {
        introuvableCarte: true,
        [DATE]: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    };
    if (circuit?.id) {
        mark[CIRCUIT_ID] = circuit.id;
        mark[CIRCUIT_NAME] = circuit.name || '';
        if (circuit.nextStep) mark[NEXT_STEP] = String(circuit.nextStep);
    }
    return mark;
}

/**
 * Les champs qui valident un lieu de terrain : la date part, le lieu devient
 * visible. Le circuit reste, jusqu'à la décision de l'y ajouter ou non (« À
 * traiter »). `null` retire la clé (custom) ou la masque dans l'overlay
 * (publié) ; la publication retire les clés nulles (admin-geojson.js).
 * @returns {object}
 */
export function validatedTerrainMark() {
    return { introuvableCarte: false, [DATE]: null };
}

/** Les clés de la marque (la publication retire celles qui sont nulles). */
export const TERRAIN_KEYS = [DATE, CIRCUIT_ID, CIRCUIT_NAME, NEXT_STEP];

/**
 * « Ajouter ici » fait ou « Ne pas ajouter » : le lieu oublie son circuit.
 * @returns {object} les clés à null (même règle que validatedTerrainMark)
 */
export function forgetCircuitMark() {
    return { [CIRCUIT_ID]: null, [CIRCUIT_NAME]: null, [NEXT_STEP]: null };
}

/**
 * Un lieu de terrain validé qui attend la décision de l'ajouter au circuit
 * pendant lequel il est né : plus de date (validé), un circuit retenu.
 * @param {object} feature
 * @returns {{circuitId: string, circuit: string|null, nextStep: string|null}|null}
 */
export function circuitToJoin(feature) {
    if (getPoiProp(feature, DATE)) return null;
    const circuitId = getPoiProp(feature, CIRCUIT_ID);
    if (!circuitId) return null;
    return {
        circuitId: String(circuitId),
        circuit: getPoiProp(feature, CIRCUIT_NAME) || null,
        nextStep: getPoiProp(feature, NEXT_STEP) || null,
    };
}

/**
 * La marque d'un lieu, ou null s'il n'a pas été créé sur le terrain.
 * @param {object} feature
 * @returns {{date: string, circuitId: string|null, circuit: string|null}|null}
 */
export function terrainMark(feature) {
    const date = getPoiProp(feature, DATE);
    if (!date) return null;
    return {
        date,
        circuitId: getPoiProp(feature, CIRCUIT_ID) || null,
        circuit: getPoiProp(feature, CIRCUIT_NAME) || null,
    };
}

/**
 * « Créé sur le terrain le 19/12/2026, pendant « Boucle … » ».
 * @param {{date: string, circuit: string|null}} mark
 * @returns {string}
 */
export function terrainMarkText(mark) {
    const [y, m, d] = String(mark.date).split('-');
    const when = y && m && d ? `${d}/${m}/${y}` : mark.date;
    return mark.circuit
        ? `Créé sur le terrain le ${when}, pendant « ${mark.circuit} »`
        : `Créé sur le terrain le ${when}`;
}
