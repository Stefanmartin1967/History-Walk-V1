// src/config.js
// ============================================================
// SOURCE UNIQUE DE VÉRITÉ — Configuration du dépôt GitHub
// Modifier ici si le repo est renommé, forké ou migré.
// ============================================================

// Adresse de contact (mentions légales, bouton Contact, suggestion d'un lieu).
// Adresse au nom de Heripia depuis le 11/11/2026 (avant : l'ancienne adresse « History Walk »).
export const CONTACT_EMAIL = 'contact@heripia.com';

export const GITHUB_OWNER  = 'Stefanmartin1967';
export const GITHUB_REPO   = 'History-Walk-V1';
export const GITHUB_BRANCH = 'main';

/**
 * Dépôt PRIVÉ des photos de travail (chantier 10/08/2026).
 *
 * Photos de tiers (Facebook, envois de contacts, extraits de PDF) servant à
 * identifier un lieu pas encore visité. Elles ne sont JAMAIS publiées — règle
 * absolue de Stefan : rien de public qui ne soit de lui.
 *
 * Dépôt SÉPARÉ et non un simple drapeau, pour trois raisons :
 *  - le pipeline de publication ne lit pas ce dépôt → aucun filtre à oublier ;
 *  - privé = on ne republie pas le travail d'autrui (question de droit d'auteur,
 *    pas seulement d'affichage) ;
 *  - hors du dépôt public → aucun poids ajouté au site GitHub Pages.
 *
 * Lecture : dépôt privé ⇒ pas de `raw.githubusercontent` anonyme, il faut
 * l'API Contents authentifiée (cf. work-photos.js).
 */
export const GITHUB_WORK_REPO = 'heripia-travail';

/** Base URL pour lire les fichiers publics (sans authentification) */
export const RAW_BASE = `https://raw.githubusercontent.com/${GITHUB_OWNER}/${GITHUB_REPO}/${GITHUB_BRANCH}`;

/** Chemins standardisés dans le dépôt */
export const GITHUB_PATHS = {
    geojson:     (mapId)    => `public/${mapId}.geojson`,
    zones:       (mapId)    => `public/${mapId}-zones.geojson`,
    rejected:    (mapId)    => `public/${mapId}-rejected.json`,
    circuits:    (mapId)    => `public/circuits/${mapId}.json`,
    circuitFile: (mapId, filename) => `public/circuits/${mapId}/${filename}`,
    photo:       (filename) => `public/photos/${filename}`,
    tested:      (mapId)    => `public/circuits/tested_${mapId}.json`,
    destinations: ()        => `public/destinations.json`,
};

/**
 * Dépôts de photos par destination (chantier du 02/11/2026).
 *
 * Chaque site GitHub Pages est limité à 1 Go, sans offre payante pour relever
 * la limite. Une destination peut donc publier ses photos dans son propre dépôt
 * public, servi par GitHub Pages : champ `photosRepo` de son entrée dans
 * destinations.json. Sans ce champ, elles restent dans public/photos/ du dépôt
 * principal. Le data garde l'adresse COMPLÈTE de chaque photo d'un dépôt :
 * l'affichage n'a rien à calculer, et les deux formes coexistent.
 *
 * Nom imposé `heripia-photos-…` : le service worker (vite.config.js) et le
 * hors-ligne (circuit-photos-offline.js) ne reconnaissent que ce motif.
 */
const PHOTOS_REPO_NAME = /^heripia-photos-[a-z0-9-]+$/;

/**
 * Où publier une photo : dépôt, chemin dans le dépôt, adresse à enregistrer
 * dans le data.
 * @param {string} filename    ex. "poi_HW-xxx_1234567890.jpg"
 * @param {string} [photosRepo] champ `photosRepo` de la destination
 * @returns {{repo: string, path: string, url: string}}
 */
export function photoStorage(filename, photosRepo) {
    if (!photosRepo) {
        return { repo: GITHUB_REPO, path: GITHUB_PATHS.photo(filename), url: `photos/${filename}` };
    }
    if (!PHOTOS_REPO_NAME.test(photosRepo)) {
        throw new Error(`Dépôt de photos invalide : « ${photosRepo} » (attendu : heripia-photos-…).`);
    }
    const path = `photos/${filename}`;
    return { repo: photosRepo, path, url: `https://${GITHUB_OWNER.toLowerCase()}.github.io/${photosRepo}/${path}` };
}

/**
 * L'inverse de photoStorage : où se trouve le fichier d'une photo publiée.
 * null si l'adresse n'est pas celle d'une photo de l'app (jamais deviner un
 * fichier à supprimer).
 * @param {string} url adresse enregistrée dans le data
 * @returns {{repo: string, path: string, filename: string}|null}
 */
export function photoFileFromUrl(url) {
    const m = String(url || '').match(/^(?:https:\/\/([a-z0-9-]+)\.github\.io\/([a-z0-9-]+)\/)?photos\/(poi_[\w-]+\.jpg)$/);
    if (!m) return null;
    const [, owner, repo, filename] = m;
    if (!repo) return { repo: GITHUB_REPO, path: GITHUB_PATHS.photo(filename), filename };
    if (owner !== GITHUB_OWNER.toLowerCase() || !PHOTOS_REPO_NAME.test(repo)) return null;
    return { repo, path: `photos/${filename}`, filename };
}

/** Chemins dans le dépôt privé des photos de travail (cf. GITHUB_WORK_REPO). */
export const WORK_PATHS = {
    photo: (mapId, filename) => `${mapId}/${filename}`,
};

/**
 * Clés personnelles synchronisées via Gist privé — JAMAIS poussées dans le geojson public.
 * Source unique partagée par admin-geojson.js (purge au publish), admin-diff-engine.js
 * (filtrage reconcile + display) et data.js (tracking admin) pour éviter les fuites
 * de données perso vers la source publique.
 */
export const PERSONAL_KEYS = [
    'vu',                  // dérivé : visité (manuel ou via circuits)
    'vuManual',            // user a explicitement coché "vu"
    'visitedByCircuits',   // liste des circuits qui marquent ce POI comme fait
    'vuUpdatedAt',         // date (ms) du dernier changement du statut visité — synchro Gist (visited-state.js)
    'visited',             // legacy — garde pour rétro-compat
    'notes',               // notes personnelles user
    'incontournable',      // favori user, affiché « À voir » (court-circuite filtres planifiés/visités)
    'planifie',            // legacy — plus stocké depuis 03/05/2026 (calculé à la volée), filet anti-leak data historique
    'planifieCounter',     // legacy — idem `planifie`, calculé via computePlanifieCounter()
    'hidden',              // POI masqué côté user
    'accessPointStatus',   // état de travail du drapeau (osm/moved/locked/on-track/failed) — admin only, dérivé de accessPoint ; ne pas publier ni diffuser (seul lecteur map.js est gardé isAdmin + userData-first)
    'workPhotos',          // photos de travail : chemins dans le dépôt PRIVÉ (cf. GITHUB_WORK_REPO). Photos de tiers, jamais publiables — leur place ici est la garantie structurelle qu'elles ne fuient pas dans le geojson public.
    'keptWorkPhotos',      // sous-ensemble de workPhotos marqué « gardé » (survit à l'import des photos de Stefan) — mêmes chemins privés, même garantie.
    'incontournableUpdatedAt', // date (ms) du dernier changement d'Incontournable — synchro Gist (sync-stamps.js)
    '_fieldDates',         // date (ms) du dernier changement de chaque champ modifié (field-dates.js) — fusion/synchro, propre à l'appareil
    '_fieldFrom',          // date de la version dont part chaque changement (field-dates.js) — distingue « corrigé après » de « écrit des deux côtés »
    'workPhotosUpdatedAt', // date (ms) du dernier changement des photos de travail — synchro Gist (sync-stamps.js)
    '_officialBase',       // valeur officielle de chaque champ au moment où le user l'a modifié (overlay-base.js, 20/11/2026) — détecte « fiche officielle mise à jour depuis votre modification » ; jamais publiée.
    'noteSync',            // version du dépôt privé sur laquelle la note d'ici est basée, et conflit en attente (note-sync.js, 18/11/2026) — propre à l'appareil, jamais publiée.
    // Champs retirés de l'éditeur (29/12/2026) : plus lus, plus publiés. Ce qui
    // reste dans une carte en ligne part à la publication suivante des lieux.
    'info_gpx',            // « Info GPX », remplacée par la description (gpxDescription)
    'Description_courte',  // son ancien nom (sauvegardes)
    'commons_ref',         // « Catégorie Commons »
];
