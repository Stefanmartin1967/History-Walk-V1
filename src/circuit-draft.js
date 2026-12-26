// circuit-draft.js — le brouillon du circuit qu'on crée ou modifie, sur PC.
//
// Un seul par destination, gardé sur l'appareil. Tout le monde l'écrit par
// `writeCircuitDraft`, qui retient aussi s'il contient du travail à perdre :
// « Mes Circuits » montre alors « Continuer » à la place de « Créer ».
//
// Pourquoi (Stefan, 26/12/2026) : « Créer » effaçait le brouillon sans prévenir,
// et ouvrir un autre circuit de la liste aussi.
import { state } from './state.js';
import { saveAppState } from './database.js';
import { eventBus } from './events.js';
import { findCircuitById } from './circuit-lookup.js';
import { stripCircuitSignature } from './circuit-description.js';

const TRANSPORT_KEYS = ['allerTemps', 'allerCout', 'retourTemps', 'retourCout'];

let _pending = null;

/**
 * Ce brouillon contient-il quelque chose qui n'est pas enregistré ?
 * @param {object|null} draft
 * @param {object|null} saved le circuit qu'il modifie ; null pour une création
 */
export function draftHasWork(draft, saved) {
    const ids = Array.isArray(draft?.poiIds) ? draft.poiIds : [];
    if (ids.length === 0) return false;
    if (!draft.circuitId) return true;
    if (!saved) return false; // son circuit est introuvable : rien à reprendre
    const text = (v) => String(v ?? '').trim();
    return ids.join('|') !== (saved.poiIds || []).join('|')
        || (!!draft.customDraftName && draft.customDraftName !== saved.name)
        || text(stripCircuitSignature(draft.description)) !== text(stripCircuitSignature(saved.description))
        || TRANSPORT_KEYS.some(k => text(draft.transport?.[k]) !== text(saved.transport?.[k]));
}

/** Retient le brouillon lu ou écrit, et annonce qu'il y en a un, ou plus. */
export function noteCircuitDraft(draft) {
    const before = !!_pending;
    _pending = draftHasWork(draft, draft?.circuitId ? findCircuitById(draft.circuitId) : null) ? draft : null;
    if (before !== !!_pending) eventBus.emit('circuit:draft-changed');
}

/** Écrit le brouillon de la destination ; null l'efface. */
export async function writeCircuitDraft(draft) {
    noteCircuitDraft(draft);
    await saveAppState(`circuitDraft_${state.currentMapId}`, draft);
}

/** Le brouillon à continuer ; null s'il n'y en a pas, ou si son circuit n'existe plus. */
export function getPendingDraft() {
    if (_pending?.circuitId && !findCircuitById(_pending.circuitId)) return null;
    return _pending;
}

/**
 * Le circuit à l'écran est-il celui qu'on crée ou modifie ? Un circuit qu'on
 * regarde ne touche jamais au brouillon.
 */
export function ownsDraft() {
    if (state.activeCircuitId) return !!state.editingMode;
    return !!state.isCircuitCreationMode || state.currentCircuit.length > 0;
}
