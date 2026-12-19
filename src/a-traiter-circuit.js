// a-traiter-circuit.js — « Ajouter ici » et « Ne pas ajouter » de l'écran « À
// traiter » (« Saisie sur le terrain », PR C2, validée par Stefan le
// 19/12/2026). Un lieu de terrain validé, né pendant le suivi d'un circuit :
// où il irait dans ce circuit (circuit-insert.js), puis l'y mettre ou non.
//
// L'ajout modifie le circuit sur ce poste (comme « Modifier » puis enregistrer) :
// le Centre de contrôle le voit dans « Modifications » et « Tout publier »
// l'envoie, avec le tracé déjà publié. Rien ne part d'ici.

import { state } from './state.js';
import { getPoiId, getPoiName, getAccessPoint } from './utils.js';
import { findCircuitById } from './circuit-lookup.js';
import { ensureCircuitTrace, loadCircuitById } from './circuit.js';
import { persistCircuit } from './circuit-store.js';
import { updatePoiData } from './data.js';
import { forgetCircuitMark } from './terrain-mark.js';
import { insertionPoint, withStep } from './circuit-insert.js';

// Le point d'un lieu sur le tracé : son point d'accès, sinon le lieu (comme le
// suivi), en [lat, lon].
function trackPointOf(feature) {
    const c = getAccessPoint(feature) || feature?.geometry?.coordinates;
    return Array.isArray(c) ? [c[1], c[0]] : null;
}

const featureById = (id) => state.loadedFeatures.find(f => String(getPoiId(f)) === String(id)) || null;

/**
 * Où irait le lieu dans son circuit.
 * @param {{id: string, feature: object, mark: {circuitId: string, circuit: string|null, nextStep?: string|null}}} place
 * @returns {Promise<{status: 'missing'}|{status: 'already', circuit: object}|
 *   {status: 'ok', circuit: object, index: number, far: boolean, distM: number|null,
 *    how: string, before: {n: number, name: string}|null, after: {n: number, name: string}|null}>}
 */
export async function planJoin(place) {
    const circuit = findCircuitById(place.mark.circuitId);
    if (!circuit) return { status: 'missing' };
    const poiIds = (circuit.poiIds || []).map(String);
    if (poiIds.includes(String(place.id))) return { status: 'already', circuit };
    const track = await ensureCircuitTrace(circuit);
    const r = insertionPoint({
        poiIds,
        coordsOf: (id) => trackPointOf(featureById(id)),
        place: trackPointOf(place.feature),
        track,
        nextStep: place.mark.nextStep || null,
    });
    const step = (i) => (i >= 0 && i < poiIds.length
        ? { n: i + 1, name: getPoiName(featureById(poiIds[i])) || 'Lieu sans nom' }
        : null);
    return { status: 'ok', circuit, ...r, before: step(r.index - 1), after: step(r.index) };
}

/** « Ne pas ajouter » (ou déjà fait) : le lieu oublie son circuit. */
export async function forgetJoin(place) {
    for (const [key, value] of Object.entries(forgetCircuitMark())) {
        await updatePoiData(place.id, key, value);
    }
}

/**
 * « Ajouter ici » : le lieu entre dans le circuit à la place prévue, puis
 * oublie son circuit.
 * @param {object} place
 * @param {{circuit: object, index: number}} plan planJoin()
 */
export async function joinCircuit(place, plan) {
    const { circuit, index } = plan;
    await persistCircuit({ ...circuit, poiIds: withStep((circuit.poiIds || []).map(String), String(place.id), index) });
    await forgetJoin(place);
    // Le circuit est affiché (hors édition) : il se redessine avec sa nouvelle étape.
    if (String(state.activeCircuitId) === String(circuit.id) && !state.editingMode) await loadCircuitById(circuit.id);
}

/** « Ouvrir le circuit » (lieu loin du tracé) : sur la carte, à modifier comme d'habitude. */
export function openCircuit(id) {
    return loadCircuitById(id);
}
