// zone-around.js — « et autour » : le filtre Zone élargi de quelques km (PC,
// idée de Stefan, 26/12/2026). À force de glisser la carte, on se retrouve à des
// dizaines de km du circuit qu'on prépare ; la zone seule, elle, cache le lieu
// isolé juste derrière sa limite.
//
// La distance part de la LIMITE de la zone (zones.js), pas de son centre : à 0,
// c'est le filtre Zone d'avant.

import { state, setActiveFilter } from './state.js';
import { isInZone, zonesData } from './zones.js';
import { getDerivedZone } from './utils.js';

export const AROUND_MAX_KM = 10; // à 5, Vresse-sur-Semois ne montre que 15 lieux
const KM_PER_DEG = 111.2;

// Limite de la dernière zone demandée : ses anneaux, et le cadre qui les tient.
let _outline = { data: null, zone: null, rings: [], box: null };

function outlineOf(zone) {
    if (_outline.data === zonesData && _outline.zone === zone) return _outline;
    const rings = [];
    (zonesData?.features || []).forEach((f) => {
        const g = f.geometry;
        if (!isInZone(f.properties?.name, zone) || !g?.coordinates) return;
        (g.type === 'MultiPolygon' ? g.coordinates : [g.coordinates]).forEach((poly) => {
            if (poly?.[0]?.length > 1) rings.push(poly[0]);
        });
    });
    const box = [Infinity, Infinity, -Infinity, -Infinity]; // ouest, sud, est, nord
    rings.forEach((ring) => ring.forEach(([lng, lat]) => {
        box[0] = Math.min(box[0], lng); box[1] = Math.min(box[1], lat);
        box[2] = Math.max(box[2], lng); box[3] = Math.max(box[3], lat);
    }));
    _outline = { data: zonesData, zone, rings, box };
    return _outline;
}

/** Connaît-on la limite de cette zone ? Sans elle, pas de « et autour ». */
export function hasZoneOutline(zone) {
    return !!zone && outlineOf(zone).rings.length > 0;
}

/** Le point ([lng, lat]) est-il à moins de `km` de la limite de la zone ? */
export function isNearZone([lng, lat], zone, km) {
    const { rings, box } = outlineOf(zone);
    if (!rings.length) return false;
    const kx = KM_PER_DEG * Math.cos(lat * Math.PI / 180);
    // Hors du cadre élargi : trop loin, sans regarder la limite point par point.
    if ((box[0] - lng) * kx > km || (lng - box[2]) * kx > km
        || (box[1] - lat) * KM_PER_DEG > km || (lat - box[3]) * KM_PER_DEG > km) return false;
    return rings.some((ring) => {
        for (let i = 1; i < ring.length; i++) {
            const ax = (ring[i - 1][0] - lng) * kx, ay = (ring[i - 1][1] - lat) * KM_PER_DEG;
            const dx = (ring[i][0] - lng) * kx - ax, dy = (ring[i][1] - lat) * KM_PER_DEG - ay;
            const len2 = dx * dx + dy * dy;
            const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
            if (Math.hypot(ax + t * dx, ay + t * dy) <= km) return true;
        }
        return false;
    });
}

/** Km autour de la zone filtrée. Notés AVEC leur zone : d'où qu'on en change, on repart de 0. */
export function getZoneAroundKm() {
    const { zone, zoneAround } = state.activeFilters || {};
    return zone && zoneAround?.zone === zone ? zoneAround.km : 0;
}

/** « Farciennes et 3 km autour » : la zone, là où sa jauge ne se voit pas (téléphone). */
export function zoneWithAround(zone) {
    const km = getZoneAroundKm();
    return km > 0 ? `${zone} et ${String(km).replace('.', ',')} km autour` : zone;
}

export function setZoneAroundKm(km) {
    setActiveFilter('zoneAround', { zone: state.activeFilters.zone, km });
}

/** Le lieu passe-t-il le filtre Zone, élargi ou non ? */
export function passesZoneFilter(feature) {
    const zone = state.activeFilters.zone;
    if (!zone || isInZone(getDerivedZone(feature), zone)) return true;
    const km = getZoneAroundKm();
    const c = feature.geometry?.coordinates;
    return km > 0 && Number.isFinite(c?.[0]) && Number.isFinite(c?.[1]) && isNearZone(c, zone, km);
}
