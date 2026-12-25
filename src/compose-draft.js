// compose-draft.js — le circuit qu'on prépare sur le téléphone (« Mon circuit »).
//
// Chantier « Créer un circuit sur le téléphone », PR 1 (24/12/2026) ; note de
// conception : C:\Heripia\Documentation\Circuit sur téléphone - note de conception.md.
//
// Il vit à part du circuit OUVERT (state.currentCircuit, circuitDraft_<carte>,
// ceux du PC) : ouvrir un circuit passe par clearCircuit, qui efface ce
// brouillon-là. Sur le téléphone on compose en regardant d'autres circuits :
// ici, rien de ce qu'on ouvre ne touche à ce qu'on prépare.
//
// Un par destination, enregistré sur l'appareil à chaque changement. Le retour
// au départ (« Boucler ») n'est pas une étape de plus dans la liste, mais il
// compte dans le maximum, comme sur PC où il est la dernière étape.
//
// « Modifier » un de ses circuits (PR 3) : ses étapes se copient ici, avec son
// id (circuitId) ; le circuit enregistré ne change qu'à « Enregistrer ».
//
// En pause (25/12/2026) : la croix met le brouillon de côté, « Reprendre » y
// revient. La carte et les aperçus n'en montrent rien entre-temps. Heripia
// rouvert, il est en pause.

import { state, MAX_CIRCUIT_POINTS } from './state.js';
import { getAppState, saveAppState } from './database.js';
import { getPoiId } from './utils.js';

const EMPTY = { active: false, ids: [], loop: false, name: null, circuitId: null };

let _mapId = null; // la destination du brouillon en mémoire (null : pas encore lu)
let _draft = { ...EMPTY };

const keyOf = (mapId) => `monCircuit_${mapId}`;
const findPlace = (id) => state.loadedFeatures.find((f) => String(getPoiId(f)) === id);

function save() {
    const { ids, loop, name, circuitId } = _draft;
    saveAppState(keyOf(_mapId), ids.length ? { ids, loop, name, circuitId } : null)
        .catch((e) => console.error('[MonCircuit] brouillon non enregistré :', e));
}

function change(next) {
    _draft = { ..._draft, ...next };
    if (_draft.ids.length < 2) _draft.loop = false;
    save();
}

/** Le brouillon de la destination ouverte est-il lu ? Avant, on ne compose pas. */
export function isDraftReady() {
    return _mapId !== null && _mapId === state.currentMapId;
}

/**
 * Lit le brouillon de la destination ouverte (une fois).
 */
export async function loadDraft() {
    const mapId = state.currentMapId;
    if (!mapId || isDraftReady() || !state.loadedFeatures.length) return;
    let saved = null;
    try {
        saved = await getAppState(keyOf(mapId));
    } catch (e) {
        console.error('[MonCircuit] brouillon illisible :', e);
    }
    if (mapId !== state.currentMapId || isDraftReady()) return;
    _mapId = mapId;
    // Un lieu disparu depuis (supprimé, refusé) quitte la liste.
    const ids = (Array.isArray(saved?.ids) ? saved.ids.map(String) : []).filter(findPlace);
    _draft = ids.length
        ? {
            active: false, ids, loop: saved.loop === true && ids.length > 1,
            name: saved.name || null, circuitId: saved.circuitId || null,
        }
        : { ...EMPTY };
}

/** On compose (même sans lieu encore : « Créer » vient d'être touché). */
export const isComposing = () => isDraftReady() && _draft.active;
/** Un brouillon attend : « Reprendre ». */
export const isPaused = () => isDraftReady() && !_draft.active && _draft.ids.length > 0;
export const isLoop = () => _draft.loop;
/** Le nom tapé à la main ; null : le nom automatique. */
export const draftName = () => _draft.name;
/** Le circuit enregistré qu'on modifie ; null : un nouveau. */
export const editedId = () => _draft.circuitId;

/** Les lieux, dans l'ordre. Un lieu supprimé en cours de route quitte la liste. */
export function draftSteps() {
    if (!state.loadedFeatures.length) return [];
    const steps = _draft.ids.map(findPlace);
    if (steps.every(Boolean)) return steps;
    change({ ids: _draft.ids.filter(findPlace) });
    return steps.filter(Boolean);
}

/** Rang du lieu dans le circuit, de 0 ; -1 s'il n'y est pas. */
export const indexInDraft = (id) => _draft.ids.indexOf(String(id));

/** Le maximum est atteint (le retour au départ compte). */
export function isDraftFull() {
    return _draft.ids.length + (_draft.loop ? 1 : 0) >= MAX_CIRCUIT_POINTS;
}

/** « Créer », ou « Reprendre » : le brouillon en pause revient. */
export function startDraft() {
    _draft = { ..._draft, active: true };
}

/** La croix : le brouillon attend. Sans aucun lieu, il n'y a rien à garder. */
export function pauseDraft() {
    _draft = _draft.ids.length ? { ..._draft, active: false } : { ...EMPTY };
}

/**
 * Copie un circuit enregistré, à la place de ce qu'on préparait.
 * @param {{circuitId: string, ids: string[], loop: boolean, name: string|null}} circuit
 *   ids sans le retour au départ
 */
export function editInDraft({ circuitId, ids, loop, name }) {
    _draft = { ...EMPTY };
    change({ active: true, circuitId: String(circuitId), ids: ids.map(String), loop, name });
}

/**
 * @param {string} id
 * @param {number} [index] son rang ; à la fin par défaut
 * @returns {boolean} false si le lieu y est déjà, ou si le maximum est atteint
 */
export function addToDraft(id, index = _draft.ids.length) {
    if (indexInDraft(id) >= 0 || isDraftFull()) return false;
    const ids = [..._draft.ids];
    ids.splice(index, 0, String(id));
    change({ active: true, ids });
    return true;
}

/**
 * @param {string} id
 * @returns {() => void} « Annuler » : le lieu revient à son rang, la boucle aussi
 */
export function removeFromDraft(id) {
    const index = indexInDraft(id);
    if (index < 0) return () => {};
    const { loop } = _draft;
    change({ ids: _draft.ids.filter((x) => x !== String(id)) });
    return () => {
        // Brouillon supprimé ou enregistré entre-temps : il n'y a plus où le remettre.
        if (!(isComposing() || isPaused()) || indexInDraft(id) >= 0 || isDraftFull()) return;
        const ids = [..._draft.ids];
        ids.splice(index, 0, String(id));
        change({ ids });
        if (loop) setLoop(true);
    };
}

/** Déplace une étape de `from` à `to` (rangs de 0). */
export function moveInDraft(from, to) {
    const ids = [..._draft.ids];
    if (from === to || !(from in ids) || !(to in ids)) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    change({ ids });
}

export function setLoop(on) {
    if (on && (_draft.ids.length < 2 || isDraftFull())) return;
    change({ loop: on });
}

/** @param {string|null} name */
export function setDraftName(name) {
    if (name !== _draft.name) change({ name });
}

/** « Supprimer ce brouillon », ou le circuit enregistré. */
export function clearDraft() {
    _draft = { ...EMPTY };
    save();
}
