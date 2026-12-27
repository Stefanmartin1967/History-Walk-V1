// tile-retention.js — efface les tuiles CARTO gardées depuis 30 jours, la durée
// que ses conditions permettent (scripts/tile-cache-plugin.mjs, 27/12/2026).
// À l'ouverture de l'app, une fois par jour. Le service worker ne montre déjà
// plus une tuile trop vieille ; ici, elle quitte aussi l'appareil.

const CACHE = 'map-tiles-voyager';
const DAY_MS = 86400000;
const KEEP_MS = 30 * DAY_MS;
const DONE_KEY = 'hw_tiles_swept';

export async function dropOldTiles(now = Date.now()) {
    try {
        if (!('caches' in window) || now - Number(localStorage.getItem(DONE_KEY)) < DAY_MS) return;
        if (!await caches.has(CACHE)) return;
        const cache = await caches.open(CACHE);
        for (const request of await cache.keys()) {
            const kept = await cache.match(request);
            const at = Number(kept?.headers.get('x-hw-kept')) || 0;
            if (now - at >= KEEP_MS) await cache.delete(request);
        }
        localStorage.setItem(DONE_KEY, String(now));
    } catch { /* stockage fermé : nouvel essai à la prochaine ouverture */ }
}
