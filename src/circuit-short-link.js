// src/circuit-short-link.js
// ============================================================
// Lien court d'un circuit (PR 2 des liens courts, 01/12/2026).
//
// Les noms courts sont choisis à la main dans public/circuits/liens-courts.json
// (cf. scripts/generate-circuit-links.mjs, qui génère les pages /c/<nom>/ au
// déploiement). Le partage d'un circuit qui en a un donne
// https://heripia.com/c/<nom>/ au lieu du ?import= de ~300 caractères.
//
// Le fichier est lu au moment du partage (pas au démarrage) ; il passe par le
// cache 'app-data' du service worker comme les autres circuits/*.json. S'il
// est injoignable (hors-ligne, jamais lu), on retombe sur le lien long : le
// partage marche toujours.
// ============================================================

import { fetchWithTimeout } from './net.js';

const LINKS_URL = `${import.meta.env?.BASE_URL || './'}circuits/liens-courts.json`;

/** Nom court du circuit `circuitId` de la destination `mapId`, sinon null. */
export function findShortLinkName(links, mapId, circuitId) {
    if (!Array.isArray(links) || !circuitId) return null;
    const hit = links.find(l => l && l.destination === mapId && String(l.circuit) === String(circuitId)
        && typeof l.nom === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(l.nom));
    return hit ? hit.nom : null;
}

/** Adresse complète du lien court, ou null si le circuit n'en a pas. */
export async function getCircuitShortLinkUrl(mapId, circuitId, origin = window.location.origin) {
    try {
        const response = await fetchWithTimeout(LINKS_URL);
        if (!response.ok) return null;
        const data = await response.json();
        const nom = findShortLinkName(data?.liens, mapId, circuitId);
        return nom ? `${origin}/c/${nom}/` : null;
    } catch {
        return null;
    }
}
