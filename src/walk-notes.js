// walk-notes.js — les notes de balade (« Saisie sur le terrain », PR B1,
// validée par Stefan le 19/12/2026 ; note de conception dans la documentation).
//
// Une note de balade : un texte, avec l'endroit, l'heure et le circuit suivi
// ajoutés par le téléphone. Plus générale que la note d'un lieu (« passage
// barré par une nouvelle construction », « les deux puits créés tout à
// l'heure sont à ajouter au circuit »).
//
// Stockage : sur l'appareil d'abord, toutes destinations ensemble (clé
// `walkNotes` ; chaque note retient sa destination). Une note prise à Djerba
// part donc même si on a changé de destination avant le retour du réseau.
//
// Transport :
//  - l'admin (avec jeton) : le dépôt privé, un fichier par note
//    (private-notes.js), envoyé tout de suite ou au retour du réseau ;
//  - un visiteur : sa synchronisation Google (PR B2, 19/12/2026), dans le
//    fichier de la destination (google-sync.js) ; sans compte relié, la note
//    reste sur son téléphone.
//
// Une note ne se modifie pas : la synchro réunit les notes des deux appareils.
// Une note supprimée par un visiteur est retenue (`deletedWalkNotes_<dest.>`,
// gardé pour toujours, comme les circuits) : elle ne revient pas d'ailleurs.

import { state } from './state.js';
import { getAppState, saveAppState } from './database.js';
import { getStoredToken } from './github-sync.js';
import { isOffline, onNetworkBack } from './network-status.js';
import { writeWalkNoteFile } from './private-notes.js';
import { eventBus } from './events.js';

const KEY = 'walkNotes';
const deletedKey = (mapId) => `deletedWalkNotes_${mapId}`;

const canSend = () => !!state.isAdmin && !!getStoredToken();

/** Identifiant d'une note : l'heure (base 36) et un peu de hasard. */
function newId(now) {
    const rand = Math.random().toString(36).slice(2, 7);
    return `bn_${now.getTime().toString(36)}_${rand}`;
}

/**
 * Une note neuve, prête à enregistrer.
 * @param {{text: string, mapId: string, latLng?: number[]|null, accuracy?: number|null,
 *          circuit?: {id: string, name: string}|null, now?: Date}} p
 */
export function newWalkNote({ text, mapId, latLng = null, accuracy = null, circuit = null, now = new Date() }) {
    const note = {
        id: newId(now),
        mapId,
        text: String(text ?? '').trim(),
        at: now.toISOString(),
    };
    if (Array.isArray(latLng) && latLng.length === 2) {
        note.lat = Math.round(latLng[0] * 1e6) / 1e6;
        note.lng = Math.round(latLng[1] * 1e6) / 1e6;
        if (Number.isFinite(accuracy)) note.acc = Math.round(accuracy);
    }
    if (circuit?.id) {
        note.circuitId = String(circuit.id);
        note.circuit = String(circuit.name || '');
    }
    return note;
}

// Lecture-écriture en file : deux enregistrements rapprochés (une note, puis
// la fin d'un envoi) ne s'écrasent pas.
let _queue = Promise.resolve();
function withStore(fn) {
    const run = _queue.then(async () => {
        const list = (await getAppState(KEY)) || [];
        const out = await fn(Array.isArray(list) ? list : []);
        if (out?.save) { await saveAppState(KEY, out.list); remember(out.list); }
        return out?.result;
    });
    _queue = run.catch(() => {});
    return run;
}

// Nombre de notes par destination, gardé à jour à chaque lecture ou écriture :
// le menu du téléphone le lit sans attendre la base.
const _counts = new Map();
function remember(list) {
    _counts.clear();
    for (const n of list) _counts.set(n.mapId, (_counts.get(n.mapId) || 0) + 1);
}

/** Nombre de notes de l'appareil pour une destination (dernier état connu). */
export function walkNoteCount(mapId) {
    return _counts.get(mapId) || 0;
}

/** Toutes les notes de balade de l'appareil (option : d'une destination). */
export async function listWalkNotes(mapId = null) {
    const raw = (await getAppState(KEY)) || [];
    const list = Array.isArray(raw) ? raw : [];
    remember(list);
    return list.filter(n => !mapId || n.mapId === mapId);
}

/** Nombre de notes qui attendent le réseau pour partir (admin seulement). */
export async function pendingWalkNotes() {
    if (!canSend()) return 0;
    return (await listWalkNotes()).filter(n => !n.sent).length;
}

/**
 * Enregistre une note sur l'appareil, puis l'envoie si possible.
 * @returns {Promise<'sent'|'pending'|'local'>} « local » : pas de transport
 *   (visiteur, ou admin sans jeton) ; « pending » : partira au retour du réseau.
 */
export async function addWalkNote(note) {
    await withStore(list => ({ save: true, list: [...list, { ...note, sent: false }] }));
    eventBus.emit('walknotes:changed');
    // Un visiteur relié à Google : la note part avec sa synchronisation.
    if (!state.isAdmin) eventBus.emit('sync:local-change');
    if (!canSend()) return 'local';
    if (isOffline()) return 'pending';
    const sent = await sendOne(note);
    if (sent) eventBus.emit('walknotes:changed'); // plus rien n'attend : la pastille de « Note »
    return sent ? 'sent' : 'pending';
}

async function markSent(id) {
    await withStore(list => ({
        save: true,
        list: list.map(n => (n.id === id ? { ...n, sent: true } : n)),
    }));
}

async function sendOne(note) {
    // Le fichier ne porte pas l'état local (`sent`).
    const { sent: _sent, ...payload } = note;
    try {
        await writeWalkNoteFile(payload);
    } catch (e) {
        // 422 : le fichier existe déjà (envoi arrivé, réponse perdue).
        if (e.status !== 422) {
            console.warn('[WalkNotes] envoi impossible (réessayé au retour du réseau) :', note.id, e.message);
            return false;
        }
    }
    await markSent(note.id);
    return true;
}

let _sending = false;
/** Envoie les notes en attente, toutes destinations. */
export async function sendPendingWalkNotes() {
    if (!canSend() || isOffline() || _sending) return 0;
    _sending = true;
    let sent = 0;
    try {
        for (const note of (await listWalkNotes()).filter(n => !n.sent)) {
            if (await sendOne(note)) sent++;
            else break; // réseau ou jeton en défaut : on réessaiera plus tard
        }
    } finally {
        _sending = false;
    }
    if (sent) eventBus.emit('walknotes:changed');
    return sent;
}

let _bound = false;
/** Au démarrage : envoi de ce qui attend, puis à chaque retour du réseau. */
export function initWalkNoteSync() {
    void listWalkNotes().catch(() => {}); // le compte du menu
    if (!_bound) { _bound = true; onNetworkBack(() => { void sendPendingWalkNotes(); }); }
    void sendPendingWalkNotes();
}

// ─── Visiteurs : supprimer, synchroniser (PR B2) ───────────────────────────────

/**
 * « Supprimer » (un visiteur) : la note quitte l'appareil, et sa suppression
 * est retenue pour que la synchronisation ne la ramène pas.
 * @returns {Promise<boolean>} false si la note n'existait plus
 */
export async function deleteWalkNote(id, at = Date.now()) {
    const gone = await withStore(list => {
        const note = list.find(n => n.id === id);
        if (!note) return { save: false, result: null };
        return { save: true, list: list.filter(n => n.id !== id), result: note };
    });
    if (!gone) return false;
    const deletions = (await getAppState(deletedKey(gone.mapId))) || {};
    deletions[id] = at;
    await saveAppState(deletedKey(gone.mapId), deletions);
    eventBus.emit('walknotes:changed');
    if (!state.isAdmin) eventBus.emit('sync:local-change');
    return true;
}

/** Une note telle qu'elle voyage : sans l'état local de l'envoi au dépôt. */
const portable = ({ sent: _sent, ...note }) => note;

/**
 * Réunion de deux listes de notes : toutes celles d'un côté ou de l'autre,
 * moins les supprimées. Rien à choisir : une note ne se modifie pas.
 * @returns {{list: object[], arrived: number}} arrived : notes venues de `remote`
 */
export function mergeWalkNotes(local = [], remote = [], deletions = {}) {
    const byId = new Map();
    for (const n of local || []) if (n?.id && !deletions[n.id]) byId.set(n.id, n);
    let arrived = 0;
    for (const n of remote || []) {
        if (!n?.id || deletions[n.id] || byId.has(n.id)) continue;
        byId.set(n.id, portable(n));
        arrived++;
    }
    const list = [...byId.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
    return { list, arrived };
}

/** Ce que la synchronisation lit sur l'appareil pour une destination. */
export async function walkNotesForSync(mapId) {
    return {
        notes: (await listWalkNotes(mapId)).map(portable),
        deletions: (await getAppState(deletedKey(mapId))) || {},
    };
}

/**
 * Après réunion : les notes de la destination sont remplacées par `notes`
 * (l'état local d'une note déjà là est gardé), les suppressions retenues.
 * @returns {Promise<boolean>} true si la liste de l'appareil a changé
 */
export async function applySyncedWalkNotes(mapId, notes, deletions) {
    const changed = await withStore(list => {
        const mine = list.filter(n => n.mapId === mapId);
        const kept = new Map(mine.map(n => [n.id, n]));
        const next = notes.map(n => kept.get(n.id) || { ...n, mapId, sent: false });
        const same = next.length === mine.length && next.every(n => kept.has(n.id));
        if (same) return { save: false, result: false };
        return { save: true, list: [...list.filter(n => n.mapId !== mapId), ...next], result: true };
    });
    await saveAppState(deletedKey(mapId), deletions);
    if (changed) eventBus.emit('walknotes:changed');
    return changed;
}
