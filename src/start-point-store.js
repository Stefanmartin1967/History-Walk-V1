// start-point-store.js — où est gardé le point de départ (tri « Proximité »).
//
// Un point PAR DESTINATION (31/12/2026) : jusque-là il n'y en avait qu'un, et
// les circuits de Wallonie se triaient depuis le Rym Beach. Clé IndexedDB
// `homeLocation_<destination>` ; `null` = effacé par l'utilisateur.

import { state, setHomeLocation, getActiveMapId } from './state.js';
import { getAppState, saveAppState, deleteAppState } from './database.js';
import { calculateDistance } from './utils.js';

const OLD_KEY = 'homeLocation'; // l'ancien point unique
const keyOf = (mapId) => `${OLD_KEY}_${mapId}`;

const isPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng);

/** Le centre d'une destination, [lat, lng], ou null. */
function centerOf(dest) {
    if (Array.isArray(dest?.startView?.center)) return dest.startView.center;
    const b = dest?.bounds;
    return Array.isArray(b?.[0]) && Array.isArray(b?.[1])
        ? [(b[0][0] + b[1][0]) / 2, (b[0][1] + b[1][1]) / 2] : null;
}

/** La destination la plus proche d'un point, ou null. */
export function nearestDestination(point, maps) {
    let best = null;
    let min = Infinity;
    for (const [id, dest] of Object.entries(maps || {})) {
        const c = centerOf(dest);
        const m = c ? calculateDistance(point.lat, point.lng, c[0], c[1]) : Infinity;
        if (m < min) { min = m; best = id; }
    }
    return best;
}

/**
 * Au démarrage : le point de départ de la destination ouverte. L'ancien point
 * unique revient à la destination la plus proche de lui, la première fois
 * qu'elle s'ouvre ; ailleurs il attend, sans servir.
 */
export async function loadStartPoint(mapId) {
    let home = await getAppState(keyOf(mapId));
    if (home === undefined) {
        const old = await getAppState(OLD_KEY);
        if (isPoint(old) && nearestDestination(old, state.destinations?.maps) === mapId) {
            home = old;
            await saveAppState(keyOf(mapId), home);
            await deleteAppState(OLD_KEY);
        }
    }
    setHomeLocation(isPoint(home) ? home : null);
}

/** Retient (ou efface, avec null) le point de départ de la destination ouverte. */
export async function saveStartPoint(home) {
    setHomeLocation(home);
    try {
        await saveAppState(keyOf(getActiveMapId()), home);
    } catch (e) {
        console.warn('[StartPoint] Persistance échouée:', e.message);
    }
}
