// sw-cleanup.js — chargé par le service worker (workbox.importScripts, vite.config.js).
//
// Supprime, à l'activation d'un nouveau service worker, les caches que plus
// aucune route Workbox n'utilise. Workbox ne le fait que pour son précache
// (`cleanupOutdatedCaches`), pas pour un cache d'exécution renommé.
//
// - `map-tiles` (jusqu'à v3.7.439) : tuiles chargées sans CORS, réponses
//   opaques que Chrome compte ~7,8 Mo chacune. Remplacé par `map-tiles-cors`.
//   À garder dans la liste : un appareil resté longtemps sans mise à jour peut
//   encore l'avoir.
//
// Retire aussi, dans `map-tiles-cors`, les tuiles Google du fond « Satellite »
// (jusqu'à v3.7.598) : plus jamais demandées (Satellite d'Esri depuis
// v3.7.599, qui n'est pas gardé), et les règles de Google interdisent de
// stocker son contenu. Retirées une à une : le reste du cache (le pack
// terrain) ne bouge pas.
//
// L'activation a lieu une fois l'ancien service worker parti : plus rien ne
// remplira ces caches ensuite. Les métadonnées d'expiration de Workbox
// (IndexedDB `workbox-expiration`, quelques Ko) restent, exprès : les retirer
// obligerait à dépendre du format interne de Workbox.
const OBSOLETE_CACHES = ['map-tiles'];
const OBSOLETE_TILES = /^https:\/\/mt[0-3]\.google\.com\//;

async function dropObsoleteTiles() {
    const cache = await caches.open('map-tiles-cors');
    const requests = await cache.keys();
    await Promise.all(requests
        .filter((request) => OBSOLETE_TILES.test(request.url))
        .map((request) => cache.delete(request)));
}

self.addEventListener('activate', (event) => {
    event.waitUntil(
        Promise.all([...OBSOLETE_CACHES.map((name) => caches.delete(name)), dropObsoleteTiles()])
            // Nettoyage au mieux : un échec ne doit jamais gêner l'activation.
            .catch(() => {})
    );
});
