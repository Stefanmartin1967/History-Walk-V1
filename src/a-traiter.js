// a-traiter.js — ce qui revient du terrain, à traiter sur PC (« Saisie sur le
// terrain », PR C1, 19/12/2026 ; Design 3B, choisi par Stefan : balade par
// balade). L'écran est dans a-traiter-ui.js, sa carte dans l'onglet Outils
// du Centre de contrôle.
//
// Deux sources :
//  - les lieux de terrain à valider : ceux qui portent la marque d'origine
//    (terrain-mark.js), arrivés par la publication du téléphone ;
//  - les notes de balade : un fichier par note dans le dépôt privé
//    (`<destination>/balades/`), envoyées par le téléphone (walk-notes.js).
//
// Une balade = un circuit et un jour ; les notes et lieux sans circuit sont
// rangés par jour (« Sans circuit »).

import { state } from './state.js';
import { getStoredToken } from './github-sync.js';
import { terrainMark } from './terrain-mark.js';
import { getPoiId, getPoiName, getPoiProp } from './utils.js';
import { listWalkNoteFiles, readWalkNoteFile, removeWalkNoteFile } from './private-notes.js';

/**
 * Les lieux de terrain à valider de la destination chargée.
 * @param {object[]} features state.loadedFeatures
 * @param {string[]} [hiddenIds] lieux supprimés (state.hiddenPoiIds)
 * @returns {Array<{index: number, id: string, name: string, feature: object, mark: object, hidden: boolean}>}
 */
export function terrainPlaces(features, hiddenIds = []) {
    const hidden = new Set((hiddenIds || []).map(String));
    const out = [];
    (features || []).forEach((feature, index) => {
        const mark = terrainMark(feature);
        if (!mark) return;
        const id = String(getPoiId(feature));
        if (hidden.has(id)) return;
        out.push({
            index, id, feature, mark,
            name: getPoiName(feature) || 'Lieu sans nom',
            hidden: !!getPoiProp(feature, 'introuvableCarte'),
        });
    });
    return out;
}

/** Combien de notes de balade attendent dans le dépôt (une requête). LÈVE si illisible. */
async function countWalkNotes(mapId) {
    return (await listWalkNoteFiles(mapId)).length;
}

/**
 * Les notes de balade du dépôt, avec leur version (pour « Traitée »). LÈVE si
 * le dossier est illisible ; une note illisible seule est laissée de côté.
 * @returns {Promise<object[]>}
 */
export async function loadWalkNotes(mapId) {
    const files = await listWalkNoteFiles(mapId);
    const notes = await Promise.all(files.map(async ({ id, sha }) => {
        try {
            const note = await readWalkNoteFile(mapId, id);
            return note ? { ...note, id: note.id || id, mapId, sha } : null;
        } catch (e) {
            console.warn('[À traiter] note illisible :', id, e.message);
            return null;
        }
    }));
    return notes.filter(Boolean);
}

/** « Traitée » : la note quitte le dépôt. */
export function markWalkNoteDone(note) {
    return removeWalkNoteFile(note.mapId, note.id, note.sha);
}

/** Le jour local d'une heure ISO : 'AAAA-MM-JJ'. */
export function localDay(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Les balades : un bloc par circuit et par jour, les plus récentes d'abord.
 * @param {object[]} notes loadWalkNotes
 * @param {object[]} places terrainPlaces
 * @returns {Array<{key: string, circuitId: string|null, circuit: string|null, day: string,
 *   notes: object[], places: object[]}>}
 */
export function groupByWalk(notes, places) {
    const blocks = new Map();
    const blockFor = (circuitId, circuit, day) => {
        const key = circuitId ? `c:${circuitId}:${day}` : `d:${day}`;
        if (!blocks.has(key)) blocks.set(key, { key, circuitId: circuitId || null, circuit: null, day, notes: [], places: [] });
        const b = blocks.get(key);
        if (circuitId && circuit && !b.circuit) b.circuit = circuit;
        return b;
    };
    (notes || []).forEach((n) => {
        blockFor(n.circuitId, n.circuit, localDay(n.at)).notes.push(n);
    });
    (places || []).forEach((p) => {
        blockFor(p.mark.circuitId, p.mark.circuit, p.mark.date).places.push(p);
    });
    const list = [...blocks.values()];
    list.forEach((b) => {
        b.notes.sort((x, y) => String(x.at).localeCompare(String(y.at)));
        if (b.circuitId && !b.circuit) b.circuit = 'Circuit';
    });
    // Les plus récentes d'abord ; le même jour, les circuits avant « Sans circuit ».
    return list.sort((a, b) => b.day.localeCompare(a.day)
        || Number(!a.circuitId) - Number(!b.circuitId)
        || String(a.circuit).localeCompare(String(b.circuit)));
}

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

/** Le résumé du haut : « 2 lieux à valider, 3 notes. » */
export function summaryText(placeCount, noteCount) {
    const parts = [];
    if (placeCount) parts.push(plural(placeCount, 'lieu à valider', 'lieux à valider'));
    if (noteCount) parts.push(plural(noteCount, 'note de balade', 'notes de balade'));
    return parts.join(', ');
}

/**
 * Combien de choses à traiter : les lieux tout de suite, les notes après une
 * lecture du dépôt (null si elle échoue ou sans jeton).
 * @returns {Promise<{places: number, notes: number|null}>}
 */
export async function countATraiter() {
    const places = terrainPlaces(state.loadedFeatures, state.hiddenPoiIds).length;
    if (!getStoredToken() || !state.currentMapId) return { places, notes: null };
    try {
        return { places, notes: await countWalkNotes(state.currentMapId) };
    } catch {
        return { places, notes: null };
    }
}
