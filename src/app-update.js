// app-update.js
// =============================================================================
// Les mises à jour d'Heripia, une fois l'application ouverte (25/12/2026).
// Le navigateur ne cherche une nouvelle version qu'au chargement de la page. Sur
// le téléphone, Heripia reste ouverte en arrière-plan, et la carte prend le
// geste « tirer pour rafraîchir » : on gardait l'ancienne version sans le savoir.
//   - à chaque retour sur Heripia, on regarde s'il y en a une nouvelle ; sur PC,
//     aussi en cliquant dans sa fenêtre, restée visible à côté d'une autre ;
//   - prête, elle s'annonce, avec « Recharger » ; pendant un suivi, l'annonce
//     attend la fin ;
//   - l'annonce passée, le Menu (sur PC, le menu Outils) garde « Mettre à jour ».
// Le démarrage (une version prête s'applique toute seule) reste dans main.js.
// =============================================================================

import { showToast } from './toast.js';
import { isFollowActive } from './mobile-state.js';

const FOCUS_CHECK_MS = 60 * 1000;

let _apply = null;       // une version attend : ce qui l'applique et recharge
let _announced = false;
let _version = null;     // le service worker en attente, déjà signalé

/** @param {ServiceWorkerRegistration|undefined} registration */
export function checkUpdatesOnReturn(registration) {
    if (!registration) return;
    let last = Date.now(); // le chargement vient de chercher
    const check = () => {
        last = Date.now();
        // Hors ligne, ou serveur injoignable : on verra au prochain retour.
        registration.update().catch(() => {});
    };
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') check();
    });
    window.addEventListener('focus', () => {
        if (Date.now() - last >= FOCUS_CHECK_MS) check();
    });
}

/**
 * Une nouvelle version est prête. Trouvée plus d'une minute après l'ouverture,
 * elle est signalée DEUX fois par workbox-window (« installed », puis
 * « waiting ») : on ne l'annonce qu'une (deux bandeaux vus le 25/12/2026).
 * @param {() => void} apply l'applique et recharge
 * @param {ServiceWorker|null} [version] le service worker en attente
 */
export function offerUpdate(apply, version = null) {
    _apply = apply;
    const entry = document.getElementById('btn-app-update'); // menu Outils du PC
    if (entry) {
        entry.classList.remove('is-hidden');
        entry.onclick = applyUpdate;
    }
    if (version && version === _version) return;
    _version = version;
    _announced = false;
    announceUpdate();
}

/** L'annonce, une fois par version ; rappelée à la fin d'un suivi. */
export function announceUpdate() {
    if (!_apply || _announced || isFollowActive()) return;
    _announced = true;
    showToast('Mise à jour disponible — rechargez pour l\'appliquer.', 'info', 10000,
        { label: 'Recharger', onClick: applyUpdate });
}

export const isUpdateReady = () => !!_apply;

export function applyUpdate() {
    _apply?.();
}
