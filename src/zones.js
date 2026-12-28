// src/zones.js
// Zones administratives (quartiers) de la destination ACTIVE — origine OSM
// admin_level 6. Chargées DYNAMIQUEMENT par destination au boot (réunif) via
// app-startup → loadZonesForActive :
//   - destination publiée : fetch public/{dest}-zones.geojson (djerba-zones.geojson,
//     hammamet-zones.geojson…). Source unique — plus de copie codée en dur ici.
//   - brouillon local : depuis l'IndexedDB (clé draftZones_{id}).
// Compléter une destination : admin, Outils, « Compléter les quartiers »
// (la Wallonie en localités et communes). Ou : node scripts/fetch-zones-from-osm.mjs <dest> 6.
// Consommé (lazy) par getZoneFromCoords/detectZone (utils.js, mobile-nav.js) — le
// `let` + setZonesData fait que ces lectures voient toujours les zones courantes
// (live binding ES module).
export let zonesData = { type: 'FeatureCollection', features: [] };

// Cache de la Zone DÉRIVÉE par POI (dégel de Zone, 17/06/2026). getDerivedZone
// (utils.js) calcule le quartier d'un POI à la volée (point-dans-polygone) au lieu
// de lire une valeur figée ; le filtre topbar l'appelle par POI à CHAQUE applyFilters
// → on mémoïse par id pour ne pas refaire le calcul à chaque passe. Clé = HW_ID.
// Le cache vit ICI (à côté du binding live) pour que setZonesData le vide sans
// créer de cycle d'import (zones.js reste une feuille : utils.js importe zones.js,
// jamais l'inverse).
const _zoneCache = new Map();
export function zoneCacheGet(id) { return _zoneCache.get(id); }
export function zoneCacheSet(id, zone) { _zoneCache.set(id, zone); }
export function deleteZoneCacheEntry(id) { _zoneCache.delete(id); }
// Interne : seul setZonesData vide tout le cache (changement de jeu de quartiers).
function clearZoneCache() { _zoneCache.clear(); }

// Réassigne les zones de la destination active. Données invalides → collection
// vide → getZoneFromCoords renvoie « A définir » (comportement sûr, pas de crash).
// Le jeu de zones change → toutes les Zones dérivées sont périmées → on vide le
// cache (invalidation maîtresse : Scout étend les zones, recalcul, boot passent
// tous par setZonesData).
export function setZonesData(data) {
    zonesData = (data && Array.isArray(data.features))
        ? data
        : { type: 'FeatureCollection', features: [] };
    clearZoneCache();
    _boxes = new WeakMap();
    _communes = new Map(zonesData.features
        .filter((f) => f.properties?.commune)
        .map((f) => [f.properties.name, f.properties.commune]));
}

// ─── Localité et commune (28/12/2026, zones-localities.mjs) ───────────────────
// Une zone de Wallonie est une ancienne commune (Trazegnies) ; `commune` dit
// celle d'aujourd'hui (Courcelles). Djerba et Hammamet n'en ont pas.
let _communes = new Map(); // zone → commune

/** La commune d'une zone, ou '' (Djerba, commune sans localités). */
export function communeOfZone(zone) { return _communes.get(zone) || ''; }

/** Le filtre Zone « toute la commune » : jamais le nom d'une localité. */
export function wholeCommune(commune) { return `${commune} (commune)`; }

/** La zone passe-t-elle le filtre : elle-même, ou sa commune entière ? */
export function isInZone(zone, filter) {
    return zone === filter || (!!zone && wholeCommune(communeOfZone(zone)) === filter);
}

/** « Trazegnies (Courcelles) », pour la fiche ; « Farciennes » reste seul. */
export function fullZoneName(zone) {
    const commune = communeOfZone(zone);
    return !commune || commune === zone || zone.endsWith(`(${commune})`) ? zone : `${zone} (${commune})`;
}

// Cadre [ouest, sud, est, nord] d'une zone : 1 500 localités en Wallonie, on ne
// suit le contour que de celles dont le cadre contient le point.
let _boxes = new WeakMap();
export function zoneBox(feature) {
    let box = _boxes.get(feature);
    if (!box) {
        box = [Infinity, Infinity, -Infinity, -Infinity];
        const visit = (c) => {
            if (typeof c?.[0] !== 'number') { (c || []).forEach(visit); return; }
            box[0] = Math.min(box[0], c[0]); box[1] = Math.min(box[1], c[1]);
            box[2] = Math.max(box[2], c[0]); box[3] = Math.max(box[3], c[1]);
        };
        visit(feature.geometry.coordinates);
        _boxes.set(feature, box);
    }
    return box;
}
