// Mesure d'audience anonyme (GoatCounter), décidée par Stefan le 29/11/2026.
//
// Une seule visite comptée par ouverture de l'application, avec la destination
// comme « page » (ex. /djerba). Pas de script tiers : on appelle directement le
// point d'entrée /count de GoatCounter (paramètres documentés sur
// goatcounter.com/help/pixel), par navigator.sendBeacon. Rien n'est écrit sur
// l'appareil du visiteur ; GoatCounter ne garde ni l'adresse IP ni d'identifiant.
//
// On ne compte JAMAIS : l'admin (Stefan), une page hors ligne, un poste de
// développement (localhost), un navigateur piloté par un robot (webdriver),
// une page pré-rendue. On n'envoie pas l'adresse complète (?import=… peut
// contenir le nom d'un circuit perso) : seulement la destination.

import { state, getActiveMapId } from './state.js';

export const GOATCOUNTER_ENDPOINT = 'https://heripia.goatcounter.com/count';

let counted = false;

function isLocalHost(hostname) {
    return hostname === 'localhost'
        || hostname === '127.0.0.1'
        || hostname === '[::1]'
        || hostname.endsWith('.localhost')
        || hostname.endsWith('.test');
}

/** Raison pour laquelle on ne compte pas, ou null si on peut compter. */
export function skipReason(env = globalThis) {
    if (state.isAdmin) return 'admin';
    const nav = env.navigator;
    if (!nav || typeof nav.sendBeacon !== 'function') return 'no-beacon';
    if (nav.onLine === false) return 'offline';
    if (nav.webdriver) return 'robot';
    if (env.document?.visibilityState === 'prerender') return 'prerender';
    if (isLocalHost(env.location?.hostname || '')) return 'local';
    return null;
}

/** Adresse de la visite à envoyer (sans l'adresse complète de la page). */
export function buildCountUrl(env = globalThis) {
    const params = new URLSearchParams();
    params.set('p', '/' + (getActiveMapId() || ''));
    params.set('t', 'Heripia');
    const ref = env.document?.referrer || '';
    // Le site lui-même n'est pas une provenance utile (rechargement, retour).
    if (ref && !ref.startsWith(env.location?.origin || '\u0000')) params.set('r', ref);
    const width = env.screen?.width;
    if (Number.isFinite(width)) params.set('s', String(width));
    params.set('rnd', Math.random().toString(36).slice(2, 7));
    return GOATCOUNTER_ENDPOINT + '?' + params.toString();
}

/** Compte l'ouverture de l'application (une fois par chargement de page). */
export function countVisit(env = globalThis) {
    if (counted) return false;
    if (skipReason(env)) return false;
    counted = true;
    try {
        env.navigator.sendBeacon(buildCountUrl(env));
    } catch {
        // Bloqueur de publicité, réseau coupé : on ne compte pas, sans bruit.
    }
    return true;
}

/** Tests seulement. */
export function _resetCounted() {
    counted = false;
}
