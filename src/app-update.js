// app-update.js
// =============================================================================
// Les mises à jour d'Heripia, une fois l'application ouverte (25/12/2026).
// Le navigateur ne cherche une nouvelle version qu'au chargement de la page. Sur
// le téléphone, Heripia reste ouverte en arrière-plan, et la carte prend le
// geste « tirer pour rafraîchir » : on gardait l'ancienne version sans le savoir.
//   - à chaque retour sur Heripia, on regarde s'il y en a une nouvelle ;
//   - prête, elle s'annonce, avec « Recharger » ; pendant un suivi, l'annonce
//     attend la fin ;
//   - l'annonce passée, le Menu garde « Mettre à jour ».
// Le démarrage (une version prête s'applique toute seule) reste dans main.js.
// =============================================================================

import { showToast } from './toast.js';
import { isFollowActive } from './mobile-state.js';

let _apply = null;       // une version attend : ce qui l'applique et recharge
let _announced = false;
let _version = null;     // le service worker en attente, déjà signalé

/** @param {ServiceWorkerRegistration|undefined} registration */
export function checkUpdatesOnReturn(registration) {
    if (!registration) return;
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        // Hors ligne, ou serveur injoignable : on verra au prochain retour.
        registration.update().catch(() => {});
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
