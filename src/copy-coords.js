// copy-coords.js — copier la position d'un lieu, « lat, lng » (le format que
// Google Maps accepte tel quel dans sa recherche).
//
// Ouvrir « Maps » ou « OSM » depuis une fiche ou l'éditeur la copie d'office,
// pour tout le monde (idée de Stefan, 26/12/2026 : « C'est le seul moment où
// j'en ai besoin ») : il n'y a rien à afficher de plus sur la fiche.

import { showToast } from './toast.js';

// Copie immédiate. L'onglet qui s'ouvre juste après prend la main, et
// navigator.clipboard, qui répond plus tard, peut alors refuser.
function copyNow(text) {
    let done = false;
    const onCopy = (e) => {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.clipboardData?.setData('text/plain', text);
        done = !!e.clipboardData;
    };
    document.addEventListener('copy', onCopy, true);
    try {
        return !!document.execCommand?.('copy') && done;
    } catch {
        return false;
    } finally {
        document.removeEventListener('copy', onCopy, true);
    }
}

/** Copie un texte. Rend vrai si le navigateur l'a fait. */
export async function copyText(text) {
    if (copyNow(text)) return true;
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

/**
 * À appeler AVANT d'ouvrir la carte. Un refus du navigateur ne dit rien : la
 * carte s'ouvre, c'est ce qu'on a demandé.
 */
export function copyCoordsForMap(lat, lng) {
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    const text = `${lat.toFixed(6)}, ${lng.toFixed(6)}`;
    const say = () => showToast(`Coordonnées copiées : ${text}`, 'success', 4000);
    if (copyNow(text)) say();
    else navigator.clipboard?.writeText?.(text).then(say, () => {});
}
