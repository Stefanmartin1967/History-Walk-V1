// tile-cache-plugin.mjs — l'âge des tuiles CARTO gardées par le service worker
// (vite.config.js, cache `map-tiles-voyager`). CARTO les laisse garder 30 jours
// au plus sur l'appareil (carto.com/legal/basemap-terms, art. 9, lu le 27/12/2026).
//
// Ni Workbox ni la réponse ne donnent cet âge : l'expiration de Workbox compte
// depuis le dernier affichage, et l'en-tête `Date` est illisible en CORS. Chaque
// tuile gardée porte donc la date où le serveur l'a donnée ou confirmée
// (x-hw-kept). Plus vieille que 7 jours, elle est redemandée au serveur (et pas
// au cache HTTP, qui la rendrait telle quelle pendant 30 jours) : revoir un
// circuit avec du réseau relance ses 30 jours. Effacées par src/tile-retention.js.
//
// Workbox recopie ces fonctions dans sw.js : fléchées, et sans rien d'extérieur.

export const tileAgePlugin = {
    requestWillFetch: async ({ request, state }) => {
        const cache = await caches.open('map-tiles-voyager');
        const kept = await cache.match(request.url);
        const at = Number(kept && kept.headers.get('x-hw-kept')) || 0;
        if (Date.now() - at < 7 * 86400000) {
            state.keptAt = at;
            return request;
        }
        state.keptAt = Date.now();
        return new Request(request, { cache: 'no-cache' });
    },
    cacheWillUpdate: async ({ response, state }) => {
        if (response.status !== 200) return null;
        const headers = new Headers(response.headers);
        headers.set('x-hw-kept', String(state.keptAt || Date.now()));
        return new Response(response.body, { status: 200, headers });
    },
    cachedResponseWillBeUsed: async ({ cachedResponse }) => {
        const at = Number(cachedResponse && cachedResponse.headers.get('x-hw-kept')) || 0;
        return Date.now() - at < 30 * 86400000 ? cachedResponse : null;
    },
};
