// circuit-visibility.js — quels circuits officiels montrer ici.
//
// Une destination peut ne montrer aux visiteurs que ses circuits testés
// (`testedCircuitsOnly` dans destinations.json : la Wallonie, Stefan, 01/01/2027).
// Les autres restent publiés et se montrent dès que l'admin les marque « fait ».
// Djerba garde les siens visibles : ce sont les circuits préparés pour les voyages.
//
// Ce n'est pas une protection : l'index des circuits se lit en ligne.

import { state } from './state.js';
import { hasTrialAccess } from './trial-access.js';

/**
 * La destination ouverte ne montre-t-elle que ses circuits testés ?
 * @returns {boolean}
 */
export function showsTestedCircuitsOnly() {
    return state.destinations?.maps?.[state.currentMapId]?.testedCircuitsOnly === true;
}

/**
 * Ce circuit officiel se montre-t-il ici ? Toujours pour l'admin et avec le lien
 * d'essai (marcher un nouveau circuit comme un visiteur), et s'il a déjà été fait
 * sur cet appareil. Aucun circuit testé connu (liste pas encore reçue, hors ligne
 * à la première visite) : tout se montre, plutôt qu'une liste vide.
 * @param {{id: string|number}} circuit
 * @returns {boolean}
 */
export function isOfficialCircuitShown(circuit) {
    if (!showsTestedCircuitsOnly() || state.isAdmin || hasTrialAccess()) return true;
    const tested = state.testedCircuits || {};
    const id = String(circuit.id);
    if (tested[id] === true || state.officialCircuitsStatus?.[id] === true) return true;
    return !Object.values(tested).includes(true);
}

/** Les circuits officiels montrés ici (source commune des listes et des comptes). */
export function getShownOfficialCircuits() {
    return (state.officialCircuits || []).filter(isOfficialCircuitShown);
}
