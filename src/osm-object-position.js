// osm-object-position.js — où se trouve l'objet OpenStreetMap d'une fiche, pour
// y placer le lieu en un clic (Stefan, 20/09/2026 puis 26/12/2026 : glisser le
// marqueur est « facile en campagne, moins en ville »).
//
// Par Overpass, pas par l'API d'openstreetmap.org : celle-ci est réservée à la
// modification de la carte, « not for read-only purposes » (règles relues le
// 01/01/2027, operations.osmfoundation.org/policies/api). Pour l'admin seulement,
// comme le reste d'Overpass dans Heripia.

import { fetchOverpassJson } from './osm-overpass.js';
import { normalizeOsmRef } from './osm-ref.mjs';

const isPoint = (p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lon);
// 7 décimales, comme OSM (environ 1 cm).
const at = (lat, lon) => ({ lat: Number(lat.toFixed(7)), lng: Number(lon.toFixed(7)) });

function isClosed(points) {
    const a = points[0];
    const b = points[points.length - 1];
    return points.length >= 4 && a.lat === b.lat && a.lon === b.lon;
}

// Centre et surface d'un contour fermé. Calcul depuis le premier point, pour ne
// pas perdre en précision sur un petit bâtiment.
function ringCenter(points) {
    const o = points[0];
    let area = 0;
    let x = 0;
    let y = 0;
    for (let i = 0; i < points.length - 1; i++) {
        const ax = points[i].lon - o.lon;
        const ay = points[i].lat - o.lat;
        const bx = points[i + 1].lon - o.lon;
        const by = points[i + 1].lat - o.lat;
        const cross = ax * by - bx * ay;
        area += cross;
        x += (ax + bx) * cross;
        y += (ay + by) * cross;
    }
    if (!area) return null;
    return { lat: o.lat + y / (3 * area), lon: o.lon + x / (3 * area), area: Math.abs(area) };
}

function boxCenter(points) {
    const lats = points.map(p => p.lat);
    const lons = points.map(p => p.lon);
    return {
        lat: (Math.min(...lats) + Math.max(...lats)) / 2,
        lon: (Math.min(...lons) + Math.max(...lons)) / 2,
    };
}

/**
 * Le centre d'un élément Overpass (`out geom`) : le point lui-même, le centre
 * du contour d'un bâtiment, ou le milieu du cadre d'un objet sans contour fermé.
 * @param {object} element
 * @returns {{lat: number, lng: number} | null}
 */
export function elementCenter(element) {
    if (element?.type === 'node') return isPoint(element) ? at(element.lat, element.lon) : null;
    const lines = element?.type === 'way'
        ? [element.geometry]
        : (element?.members || []).filter(m => m.type === 'way' && m.role !== 'inner').map(m => m.geometry);
    const clean = lines.map(l => (l || []).filter(isPoint)).filter(l => l.length);
    if (!clean.length) return null;
    const rings = clean.every(isClosed) ? clean.map(ringCenter).filter(Boolean) : [];
    if (!rings.length) {
        const c = boxCenter(clean.flat());
        return at(c.lat, c.lon);
    }
    const total = rings.reduce((sum, r) => sum + r.area, 0);
    return at(
        rings.reduce((sum, r) => sum + r.lat * r.area, 0) / total,
        rings.reduce((sum, r) => sum + r.lon * r.area, 0) / total,
    );
}

/**
 * Position de l'objet OSM d'une fiche.
 * @param {string} osmRef « way/123 » ou l'adresse de la page OSM
 * @returns {Promise<{lat: number, lng: number} | null>} null : objet absent d'OSM
 * @throws {Error} si aucun serveur ne répond
 */
export async function osmObjectPosition(osmRef) {
    const [type, id] = normalizeOsmRef(osmRef).split('/');
    if (!id) return null;
    const json = await fetchOverpassJson(`[out:json][timeout:10];${type}(${id});out geom;`, { retries: 0 });
    // Overpass répond 200 avec une remarque quand il abandonne en cours de route.
    if (!json.elements?.length && json.remark) throw new Error(json.remark);
    const found = (json.elements || []).find(e => e.type === type && String(e.id) === id);
    return found ? elementCenter(found) : null;
}
