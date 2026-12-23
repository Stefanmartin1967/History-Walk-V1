// circuit-lookup.js — résolution centralisée d'un circuit par id.
//
// AVANT ce module, une dizaine de sites ré-implémentaient « chercher un circuit
// dans state.myCircuits ET state.officialCircuits » (avec des variantes :
// ordre des listes, comparaison `===` vs `String()`). Le piège récurrent : un
// nouveau point d'usage qui oublie la liste officielle — fréquent puisque l'admin
// édite couramment des circuits officiels (re-scout). Source unique ici.
//
// Module FEUILLE : il n'importe QUE `state` → aucun risque de cycle d'import,
// quel que soit le module consommateur.
import { state } from './state.js';

/**
 * Cherche un circuit par son id dans les circuits officiels PUIS perso.
 * Comparaison en `String()` : les ids sont des chaînes (« HW-… ») mais on reste
 * robuste si un id arrive en nombre. Renvoie null si introuvable ou id nul.
 *
 * Officiels d'abord : c'est la même priorité que `getAllCircuits` (diff et
 * publication). Un id ne devrait exister qu'une fois (cf. circuit-store) ; si un
 * doublon traîne malgré tout, le panneau montre ce qui sera publié.
 * @param {string|number|null|undefined} id
 * @returns {object|null}
 */
export function findCircuitById(id) {
    if (id == null) return null;
    const sid = String(id);
    return (state.officialCircuits || []).find(c => String(c.id) === sid)
        || (state.myCircuits || []).find(c => String(c.id) === sid)
        || null;
}

/**
 * Tous les circuits, officiels d'abord, UNE entrée par id. Source commune du
 * moteur de diff et de la publication : le 12/09/2026, le diff parcourait les
 * deux listes (et voyait la copie modifiée) tandis que la publication prenait la
 * première correspondance (l'officiel resté ancien) — d'où des commits vides.
 * @returns {object[]}
 */
export function getAllCircuits() {
    const officials = state.officialCircuits || [];
    const officialIds = new Set(officials.map(c => String(c.id)));
    return [...officials, ...(state.myCircuits || []).filter(c => !officialIds.has(String(c.id)))];
}

/**
 * Le circuit actuellement actif (consulté, ou en cours de création/édition),
 * d'après `state.activeCircuitId`. null si aucun n'est actif.
 * @returns {object|null}
 */
export function getActiveCircuit() {
    return findCircuitById(state.activeCircuitId);
}

/**
 * Ce circuit enregistré se modifie-t-il en place ? Le sien, ou un officiel pour
 * l'admin (un user qui modifie un officiel en fait une copie, cf. convertToDraft).
 * @param {string|number|null|undefined} id
 * @returns {boolean} false aussi pour un circuit introuvable ou un brouillon.
 */
export function canEditCircuitInPlace(id) {
    if (!findCircuitById(id)) return false;
    return !!state.isAdmin || !(state.officialCircuits || []).some(c => String(c.id) === String(id));
}

/**
 * Fusionne l'entrée d'index d'un circuit officiel avec sa copie locale (IDB).
 *
 * Le local prime — c'est ainsi qu'une édition admin pas encore publiée reste
 * visible (nom, poiIds, realTrack, ascend, description). DEUX EXCEPTIONS :
 * `file` et `distance` sont des **artefacts de publication**, recalculés par
 * `buildCircuitIndexEntry` à chaque publication. La copie locale n'en détient
 * qu'un instantané figé — `saveAndExportCircuit` persiste l'objet officiel
 * ENTIER, ces champs compris, sans jamais les rafraîchir. Les laisser gagner
 * produit deux dégâts, mesurés le 12/09/2026 :
 *  - `distance` périmée → la carte du circuit annonce 5,7 km là où l'index
 *    publié dit 7,7, le panneau affichant 7,7 puisqu'il recalcule depuis le
 *    tracé : deux chiffres contradictoires au même écran ;
 *  - `file` périmé après un renommage → le GPX est cherché sous l'ancien nom,
 *    404, donc aucun tracé chargé et repli silencieux en vol d'oiseau.
 *
 * @param {object} off Entrée telle que lue dans l'index publié.
 * @param {object|null} loc Copie locale (IndexedDB), ou null s'il n'y en a pas.
 * @returns {object} Le circuit officiel fusionné.
 */
export function mergeOfficialWithLocal(off, loc) {
    if (!loc) return off;
    const merged = {
        ...off,
        ...loc,
        // L'index est la source de vérité ; repli sur le local s'il ne la porte pas.
        file: off.file ?? loc.file,
        distance: off.distance ?? loc.distance,
        isOfficial: true
    };
    // D+ : celui de la copie locale s'il existe, sinon celui de l'index (publié
    // depuis le 13/11/2026). Une copie plus ancienne que la publication du D+
    // ne l'efface pas — ni à l'écran, ni au diff (qui sinon proposerait de le
    // retirer de l'index).
    const ascend = publishedAscend(loc.ascend) ?? publishedAscend(off.ascend);
    if (ascend === undefined) delete merged.ascend;
    else merged.ascend = ascend;
    return merged;
}

/**
 * D+ publiable : un nombre de mètres > 0, sinon undefined (BRouter muet, valeur
 * absente ou nulle — l'affichage masque alors la métrique).
 * @param {*} v
 * @returns {number|undefined}
 */
export function publishedAscend(v) {
    return (Number.isFinite(v) && v > 0) ? v : undefined;
}

// Un circuit est « suivable » s'il a une VRAIE trace : soit un fichier GPX
// (officiels — chargé à la volée par loadCircuitById), soit un realTrack déjà
// peuplé (perso ayant importé un GPX). Le « vol d'oiseau » (lignes droites
// POI→POI, échafaudage temporaire avant routage) n'est jamais suivi.
// (Venue de l'ancien suivi du téléphone, mobile-follow.js, retiré à la PR 8b.)
export function circuitHasTrace(circuit) {
    return !!(circuit && (circuit.file ||
        (Array.isArray(circuit.realTrack) && circuit.realTrack.length > 0)));
}
