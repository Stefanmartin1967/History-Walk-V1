// share-place.js — « Partager le lieu », dans le menu ⋮ de la fiche (Stefan,
// 27/12/2026). Partage la page web du lieu (/lieux/<destination>/<nom>/) : elle
// se lit sans l'appli, et Facebook ou WhatsApp en montrent un aperçu.
//
// L'identifiant suit l'adresse (#HW-…) : si le lieu change de nom, sa page change
// d'adresse, et la page « introuvable » s'en sert pour ouvrir le bon lieu dans
// l'appli (render404, scripts/generate-poi-pages.mjs).

import { state, getActiveMapId } from './state.js';
import { getPoiId, isDestinationPublished } from './utils.js';
import { isMobileView } from './mobile-state.js';
import { assignSlugs, isEligible } from './poi-page.mjs';
import { copyText } from './copy-coords.js';
import { showToast } from './toast.js';

/** Le lien vers la page d'un lieu, ou null s'il n'en a pas. */
export function placePageUrl(feature) {
    const mapId = getActiveMapId();
    if (!isDestinationPublished(state.destinations?.maps?.[mapId]) || !isEligible(feature)) return null;
    const custom = new Set((state.customFeatures || []).map(getPoiId));
    const withPage = (state.loadedFeatures || []).filter((f) => isEligible(f) && !custom.has(getPoiId(f)));
    const id = getPoiId(feature);
    const slug = assignSlugs(withPage).get(id);
    return slug ? `${window.location.origin}/lieux/${mapId}/${slug}/#${id}` : null;
}

/** Téléphone : le menu de partage. PC, ou sans ce menu : le lien est copié. */
export async function sharePlace(feature) {
    const url = placePageUrl(feature);
    if (!url) return;
    if (isMobileView() && navigator.share) {
        try {
            await navigator.share({ title: feature.properties['Nom du site FR'] || 'Heripia', url });
            return;
        } catch (e) {
            if (e?.name === 'AbortError') return; // menu refermé sans rien choisir
        }
    }
    const copied = await copyText(url);
    showToast(copied ? 'Lien copié : collez-le dans votre message.' : 'Le navigateur a refusé de copier le lien.',
        copied ? 'success' : 'error', 4000);
}
