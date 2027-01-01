// trial-access.js — le lien d'essai : voir ce qui n'est pas encore public sans
// être admin. Les destinations pas encore publiées (Stefan, 28/12/2026 : essayer
// la Wallonie sur un iPhone sans s'y connecter en admin) et, depuis le
// 01/01/2027, les circuits pas encore testés (circuit-visibility.js).
//
// ?essai=<mot> ouvert une fois : l'appareil s'en souvient. ?essai=fin : il
// l'oublie. Seule l'empreinte du mot est ici, le dépôt étant public. Ce n'est
// pas une protection : les données d'un brouillon se lisent déjà en ligne. Et
// aucun droit d'admin : pas d'outils, pas de notes privées, pas de publication.

import { state } from './state.js';
import { sha256Hex } from './sha256.js';
import { isDestinationPublished } from './utils.js';
import { detectInAppBrowser } from './in-app-browser.js';

// Pour changer le mot (l'ancien lien ne marche plus, les appareils déjà ouverts
// le sont encore) : node -e "crypto.createHash('sha256').update('NOUVEAU').digest('hex')"
const TRIAL_HASH = 'ddcae184311c51eca61d37c7db0c6ebfb8c84b80ee897fea26c2080c5df0d521';
const KEY = 'hw_essai';

/** Le lien d'essai a été ouvert sur cet appareil. */
export function hasTrialAccess() {
    try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** Cette destination se montre-t-elle ici ? Publiée, ou admin, ou lien d'essai. */
export function canSeeDestination(dest) {
    return isDestinationPublished(dest) || state.isAdmin || hasTrialAccess();
}

/**
 * Lit ?essai= au démarrage, avant le choix de la destination, et le retire de
 * l'adresse (sauf dans le navigateur d'une appli, d'où l'on doit pouvoir
 * emporter le lien : même règle que clearArrivalLink).
 * @param {string} [expected] l'empreinte attendue (tests)
 */
export async function readTrialLink(expected = TRIAL_HASH) {
    const url = new URL(window.location.href);
    const word = url.searchParams.get('essai');
    if (!word) return;
    try {
        if (word === 'fin') localStorage.removeItem(KEY);
        else if (await sha256Hex(word) === expected) localStorage.setItem(KEY, '1');
    } catch { /* stockage ou crypto indisponible : visiteur normal */ }
    if (detectInAppBrowser()) return;
    url.searchParams.delete('essai');
    history.replaceState(history.state, '', url);
}
