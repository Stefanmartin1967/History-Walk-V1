// network-status.js
// Source unique de « réseau revenu » : bandeau « Hors-ligne », tracé et carte
// complétés (circuit.js, map.js), synchronisation Gist rejouée (gist-sync.js).
//
// Pourquoi pas les seuls événements online/offline du navigateur : sur Android,
// quand le réseau revient pendant que Heripia est en arrière-plan (téléphone en
// poche), Chrome met la page en pause et le signal « online » est PERDU.
// Constaté par Stefan sur son S25 le 20/10/2026 (v3.7.444) : de retour dans
// Heripia, bandeau resté plus de 3 minutes, tracé en vol d'oiseau, carte grise.
// Reproduit en local : réseau rétabli sans signal → rien ne bougeait, même
// avec navigator.onLine revenu à vrai.
//
// Principe : on passe « hors-ligne » quand le navigateur l'annonce, ou au
// démarrage sans réseau. Tant qu'on y est, on VÉRIFIE la connexion en demandant
// un petit fichier du site : au signal « online », au retour de Heripia au
// premier plan, et toutes les 15 s. Sans réseau, la demande échoue tout de
// suite, sans données consommées. Dès qu'elle aboutit : bandeau retiré, abonnés
// prévenus. En ligne, aucune vérification.
//
// Le bandeau, lui, attend une CONFIRMATION (25/12/2026) : vu par Stefan chez lui,
// sans savoir si le réseau avait vraiment coupé. Une seule demande lente ou
// ratée au démarrage, ou une coupure d'une seconde (passage Wi-Fi/4G, réveil du
// téléphone), suffisait à l'afficher, et il restait jusqu'à 15 s. Maintenant :
// deux demandes ratées, à 3 s d'écart, Heripia à l'écran. Les synchronisations,
// elles, attendent dès le premier doute (isOffline).

import { fetchWithTimeout } from './net.js';

const CHECK_INTERVAL_MS = 15000;
const CHECK_TIMEOUT_MS = 5000;
const CONFIRM_DELAY_MS = 3000;
const CONFIRM_TIMEOUT_MS = 10000; // un réseau lent n'est pas une coupure
const FAILURES_TO_SHOW = 2;

// Fichier de vérification : petit, et servi par le RÉSEAU seulement — ni
// précaché ni pris par une route du service worker, sinon on se croirait en
// ligne en lisant le cache. tests/network_status.test.js le garde.
export const CHECK_PATH = 'robots.txt';

let offline = false;
let checkTimer = null;
let checking = null;
let confirmTimer = null;
let failures = 0; // demandes ratées depuis le passage hors-ligne, Heripia à l'écran
const listeners = [];

export function isOffline() {
    return offline;
}

/** Abonne `fn` au retour du réseau (à chaque passage hors-ligne → en ligne). */
export function onNetworkBack(fn) {
    listeners.push(fn);
}

/** Vérifie la connexion, une demande à la fois. Ne fait rien en ligne. */
function checkNetwork() {
    if (!offline) return Promise.resolve();
    if (!checking) {
        checking = askSite(failures ? CONFIRM_TIMEOUT_MS : CHECK_TIMEOUT_MS)
            .then(goOnline, noteFailure)
            .finally(() => { checking = null; });
    }
    return checking;
}

/** Demande le fichier de vérification. Toute réponse, même une erreur, = en ligne. */
function askSite(timeoutMs) {
    const base = import.meta.env?.BASE_URL || '/';
    return fetchWithTimeout(`${base}${CHECK_PATH}?verif=${Date.now()}`,
        { method: 'HEAD', cache: 'no-store' }, timeoutMs);
}

/** Une demande ratée : la première en appelle une autre, la deuxième affiche le bandeau. */
function noteFailure() {
    // En arrière-plan, le téléphone peut couper le réseau de la page : ne prouve rien.
    if (!offline || document.visibilityState === 'hidden') return;
    failures += 1;
    if (failures >= FAILURES_TO_SHOW) {
        updateBanner();
    } else {
        clearTimeout(confirmTimer);
        confirmTimer = setTimeout(checkNetwork, CONFIRM_DELAY_MS);
    }
}

function goOffline() {
    if (offline) return;
    offline = true;
    failures = 0;
    checkTimer = setInterval(checkNetwork, CHECK_INTERVAL_MS);
}

function goOnline() {
    if (!offline) return;
    offline = false;
    failures = 0;
    clearInterval(checkTimer);
    checkTimer = null;
    clearTimeout(confirmTimer);
    updateBanner();
    for (const fn of listeners) {
        Promise.resolve().then(fn).catch((e) => console.error('[Réseau] abonné en échec :', e));
    }
}

function updateBanner() {
    const banner = document.getElementById('offline-banner');
    if (!banner) return;
    banner.classList.toggle('visible', offline && failures >= FAILURES_TO_SHOW);
    placeUnderBanner();
}

/** L'écran commence sous le bandeau (--offline-h, style/base.css). */
function placeUnderBanner() {
    const height = document.getElementById('offline-banner')?.offsetHeight || 0;
    document.documentElement.style.setProperty('--offline-h', `${height}px`);
}

/** À appeler une fois au chargement (main.js). */
export function initNetworkStatus() {
    window.addEventListener('offline', () => { goOffline(); checkNetwork(); });
    window.addEventListener('resize', placeUnderBanner); // une ou deux lignes de texte
    window.addEventListener('online', checkNetwork);
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkNetwork();
    });
    if (navigator.onLine === false) {
        goOffline();
        checkNetwork(); // un navigator.onLine faux à tort se corrige tout de suite
    } else {
        // navigator.onLine VRAI à tort : sur le S25 de Stefan, en mode avion
        // (Chrome le 20/10/2026, Brave le 24/11/2026), le téléphone se dit en
        // ligne → pas de bandeau, et le visiteur voyait photos manquantes et
        // tracé indisponible sans savoir pourquoi. On essaie donc pour de vrai,
        // une fois au démarrage : une demande qui ÉCHOUE (pas de réponse du
        // tout) = hors-ligne. Toute réponse du serveur, même une erreur, = en ligne.
        askSite(CHECK_TIMEOUT_MS).catch(() => { goOffline(); noteFailure(); });
    }
}
