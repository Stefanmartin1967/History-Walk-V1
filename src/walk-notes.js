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
//  - un visiteur : la note reste sur son téléphone (sa synchronisation Google
//    viendra avec la PR B2).

import { state } from './state.js';
import { getAppState, saveAppState } from './database.js';
import { getStoredToken } from './github-sync.js';
import { isOffline, onNetworkBack } from './network-status.js';
import { writeWalkNoteFile } from './private-notes.js';
import { eventBus } from './events.js';

const KEY = 'walkNotes';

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
        if (out?.save) await saveAppState(KEY, out.list);
        return out?.result;
    });
    _queue = run.catch(() => {});
    return run;
}

/** Toutes les notes de balade de l'appareil (option : d'une destination). */
export async function listWalkNotes(mapId = null) {
    const list = (await getAppState(KEY)) || [];
    return (Array.isArray(list) ? list : []).filter(n => !mapId || n.mapId === mapId);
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
    if (!canSend()) return 'local';
    if (isOffline()) return 'pending';
    const sent = await sendOne(note);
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
    if (!_bound) { _bound = true; onNetworkBack(() => { void sendPendingWalkNotes(); }); }
    void sendPendingWalkNotes();
}
