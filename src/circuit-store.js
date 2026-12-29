// circuit-store.js — LE point d'écriture d'un circuit (mémoire + IndexedDB).
//
// Pourquoi ce module existe (audit du cycle circuits, 12/09/2026) : sept sites
// écrivaient un circuit chacun à sa façon — liste choisie à la main, ordre de
// recherche propre, `mapId` posé ou non. Deux défauts en sont nés :
//  - des COPIES d'un officiel dans `myCircuits` (lazy-load du tracé, import GPX).
//    L'édition allait dans la copie, la publication prenait l'original resté
//    ancien → commits « MAJ » à +0 −0 sous l'ancien nom ;
//  - des écritures sans `mapId`, stockées mais invisibles au rechargement.
//
// Règle : un id n'existe qu'UNE fois en mémoire, dans la liste officielle s'il y
// est, sinon dans la liste perso. Tout enregistrement passe par `persistCircuit`.
//
// Module FEUILLE (state + database) : importable partout sans cycle.
import { state, setOfficialCircuits, addMyCircuit, updateMyCircuit, removeMyCircuit } from './state.js';
import { saveCircuit, deleteCircuitById, getAppState, getAllCircuitsForMap } from './database.js';
import { eventBus } from './events.js';
import { writeCircuitDraft, noteCircuitSaved } from './circuit-draft.js';

/**
 * Écrit un circuit en IndexedDB PUIS le pose en mémoire, à sa place unique.
 * L'écriture passe d'abord : si elle échoue, l'état mémoire reste celui du
 * disque (jamais une version en avance qu'un F5 ferait disparaître).
 *
 * INVARIANT `mapId` : `savedCircuits` se relit par `index('mapId_index')`, et un
 * index IndexedDB IGNORE les enregistrements où la clé indexée est absente. Une
 * entrée d'index publié n'a pas de `mapId` → on pose celui de la carte courante
 * s'il manque (un `mapId` existant n'est jamais réécrit).
 *
 * ⚠️ N'appeler que pour une VRAIE modification. Enregistrer un officiel
 * simplement consulté figerait sa version chez l'utilisateur : au boot, la copie
 * locale prime sur l'index publié (mergeOfficialWithLocal), donc les
 * publications suivantes seraient masquées.
 *
 * @param {object} circuit Objet complet du circuit (remplace l'existant).
 * @returns {Promise<object>} Le circuit enregistré.
 */
export async function persistCircuit(circuit) {
    if (!circuit || circuit.id == null) throw new Error('persistCircuit : circuit sans id');
    if (!circuit.mapId) circuit.mapId = state.currentMapId;

    await saveCircuit(circuit);
    placeCircuitInState(circuit);
    noteCircuitSaved(circuit.id);
    // Une vraie modification : la synchro Google des users l'envoie (sans effet
    // en admin ou sans compte relié, cf. google-sync-ui.js).
    eventBus.emit('sync:local-change');
    return circuit;
}

/**
 * Pose un circuit en mémoire à sa place unique, sans écrire en base.
 * Officiel si son id figure dans `officialCircuits` (remplacé, et toute copie du
 * même id retirée de `myCircuits`) ; sinon perso (remplacé ou ajouté).
 * @param {object} circuit
 */
export function placeCircuitInState(circuit) {
    const sid = String(circuit.id);
    const officials = state.officialCircuits || [];
    const offIdx = officials.findIndex(c => String(c.id) === sid);

    if (offIdx > -1) {
        const next = [...officials];
        next[offIdx] = { ...circuit, isOfficial: true };
        setOfficialCircuits(next);
        if ((state.myCircuits || []).some(c => String(c.id) === sid)) removeMyCircuit(sid);
        return;
    }

    if ((state.myCircuits || []).some(c => String(c.id) === sid)) updateMyCircuit(circuit);
    else addMyCircuit(circuit);
}

/**
 * Oublie localement un circuit SUPPRIMÉ DU SERVEUR : sa copie IndexedDB, sa
 * présence éventuelle dans `myCircuits` et le brouillon qui le viserait.
 *
 * Pourquoi (13/09/2026) : éditer un officiel enregistre sa version modifiée en
 * base locale. Supprimer ensuite le circuit du serveur ne le retirait que de
 * `officialCircuits` en mémoire ; au F5, la copie locale, rattachée à aucune
 * entrée d'index, devenait un circuit orphelin — masqué de la liste (marqué
 * officiel) mais « NOUVEAU » au diff du CC, et republié au « Tout publier »
 * suivant.
 *
 * À n'appeler qu'une fois la suppression effective sur le serveur. Jamais au
 * boot par déduction : un index illisible (hors-ligne) ferait passer toutes les
 * copies d'officiels pour orphelines.
 * @param {string|number} id
 */
export async function forgetDeletedCircuit(id) {
    await forgetLocalCopy(id);
}

/**
 * Annule une modification NON PUBLIÉE d'un officiel : oublie sa copie locale
 * (base, `myCircuits`, brouillon lié) et remet en mémoire l'entrée telle que
 * publiée dans l'index. Le tracé n'étant pas dans l'index, il sera rechargé
 * depuis le GPX publié à la prochaine ouverture (lazy-load).
 *
 * Pourquoi (13/09/2026) : « Annuler » sur une carte « MODIFIÉ » du CC ne savait
 * défaire qu'une SUPPRESSION de circuit. Sur une modification, il recalculait le
 * diff et la carte revenait à l'identique — l'édition locale restait.
 * @param {object} publishedEntry Entrée lue dans l'index publié (id requis).
 */
export async function revertCircuitToPublished(publishedEntry) {
    if (!publishedEntry || publishedEntry.id == null) throw new Error('revertCircuitToPublished : entrée sans id');
    const sid = String(publishedEntry.id);
    await forgetLocalCopy(sid);

    const restored = {
        ...publishedEntry,
        id: sid,
        isOfficial: true,
        poiIds: (publishedEntry.poiIds || []).map(String),
    };
    const officials = state.officialCircuits || [];
    const idx = officials.findIndex(c => String(c.id) === sid);
    const next = [...officials];
    if (idx > -1) next[idx] = restored; else next.push(restored);
    setOfficialCircuits(next);
}

/**
 * Renomme un circuit qu'on vient de PUBLIER sous un nouveau nom (nom automatique
 * mis à jour au Centre de contrôle, 17/11/2026) : sa copie IndexedDB s'il en a
 * une — elle prime au démarrage et ramènerait l'ancien nom — et son entrée en
 * mémoire. Un officiel sans copie locale n'en reçoit pas : on n'écrit jamais en
 * base un circuit simplement consulté (cf. persistCircuit).
 * @param {string|number} id
 * @param {string} name
 * @param {string} [file] fichier GPX publié (`<dest>/<nom>.gpx`), pour l'entrée en mémoire
 */
export async function renameCircuitCopies(id, name, file) {
    const sid = String(id);
    const copies = await getAllCircuitsForMap(state.currentMapId);
    const copy = copies.find(c => String(c.id) === sid);
    if (copy) await saveCircuit({ ...copy, name });
    const inMemory = [...(state.officialCircuits || []), ...(state.myCircuits || [])]
        .find(c => String(c.id) === sid);
    if (inMemory) placeCircuitInState({ ...inMemory, name, ...(file ? { file } : {}) });
}

// Copie IndexedDB + présence dans myCircuits + brouillon qui vise ce circuit.
async function forgetLocalCopy(id) {
    const sid = String(id);
    await deleteCircuitById(sid);
    if ((state.myCircuits || []).some(c => String(c.id) === sid)) removeMyCircuit(sid);

    const draft = await getAppState(`circuitDraft_${state.currentMapId}`);
    if (draft && draft.circuitId != null && String(draft.circuitId) === sid) {
        await writeCircuitDraft(null);
    }
}
