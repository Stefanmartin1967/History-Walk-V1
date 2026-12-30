// route-preview.js — le tracé provisoire du circuit qu'on modifie (state.routePreview).
//
// Posé par route-follow.js quand les étapes changent, lu par la carte, l'en-tête
// et le bloc tracé. Il ne vaut que pour la liste de lieux qui l'a fait naître.
import { state } from './state.js';
import { getPoiId } from './utils.js';

/**
 * Le tracé provisoire de ces étapes, ou null.
 * @param {Object[]} [features]
 * @returns {{key: string, status: 'busy'|'ready'|'error', segments: Object[],
 *   result?: Object, routing: Object, engine?: Object, message?: string} | null}
 *   `segments` : un par passage, dessinable dans tous les états (`ok: false` :
 *   ligne droite, pas encore calculé ou sans chemin).
 */
export function routePreview(features = state.currentCircuit) {
    const p = state.routePreview;
    if (!p || !features || features.length < 2) return null;
    return features.map(getPoiId).join('|') === p.key ? p : null;
}
