// removed-photos.js
// Photos publiées que l'admin a retirées d'une fiche : leur fichier est supprimé
// du dépôt à la publication suivante (30/12/2026). Avant, il y restait, inutile.
//
// Seul un retrait FAIT EXPRÈS (corbeille de la grille de photos) est noté ici.
// On ne déduit jamais une suppression d'une photo absente de la carte : une
// copie locale en retard pourrait en avoir perdu une par erreur.
//
// L'historique Git garde l'ancien fichier : ceci allège le site, et ne protège
// ni un visage ni une plaque (à flouter AVANT de publier).
import { getAppState, saveAppState } from './database.js';
import { deleteFileFromGitHub } from './github-sync.js';
import { GITHUB_OWNER, photoFileFromUrl } from './config.js';

const key = (mapId) => `removedPhotos_${mapId}`;

async function readRemoved(mapId) {
    const saved = await getAppState(key(mapId));
    return Array.isArray(saved) ? saved : [];
}

/**
 * Note les photos retirées d'une fiche, et oublie celles qui y sont revenues.
 * @param {string} mapId
 * @param {string[]} removed adresses retirées
 * @param {string[]} kept    adresses gardées sur la fiche
 */
export async function noteRemovedPhotos(mapId, removed, kept) {
    const before = await readRemoved(mapId);
    const next = [...new Set([...before, ...removed.filter(photoFileFromUrl)])].filter(u => !kept.includes(u));
    if (next.length === before.length && next.every(u => before.includes(u))) return;
    await saveAppState(key(mapId), next);
}

/**
 * Supprime les fichiers des photos notées que la carte publiée ne cite plus.
 * À appeler APRÈS l'envoi réussi de la carte. Une photo encore citée (retrait
 * mis en attente, annulé) est gardée ; un échec sera retenté à la publication
 * suivante.
 * @param {string} mapId
 * @param {string} token
 * @param {object} geojson la carte qui vient d'être publiée
 * @returns {Promise<{deleted: number, failed: number}>}
 */
export async function deleteRemovedPhotoFiles(mapId, token, geojson) {
    const noted = await readRemoved(mapId);
    if (noted.length === 0) return { deleted: 0, failed: 0 };

    const published = JSON.stringify(geojson);
    const remaining = [];
    let deleted = 0;
    let failed = 0;
    // Un par un : deux suppressions en parallèle se disputeraient la branche.
    for (const url of noted) {
        const file = photoFileFromUrl(url);
        if (!file) continue;
        if (published.includes(file.filename)) { remaining.push(url); continue; }
        try {
            await deleteFileFromGitHub(token, GITHUB_OWNER, file.repo, file.path, `chore(photo): suppression d'une photo retirée — ${file.filename}`);
            deleted++;
        } catch (err) {
            if (err?.status === 404) continue; // déjà supprimée
            console.warn('[removed-photos] suppression échouée :', file.path, err);
            remaining.push(url);
            failed++;
        }
    }
    await saveAppState(key(mapId), remaining);
    return { deleted, failed };
}
