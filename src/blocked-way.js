// blocked-way.js — « Passage bloqué », pendant le suivi (27/12/2026).
//
// À Farciennes (26/12/2026), des travaux coupaient le circuit de Stefan : ni
// moyen de noter l'endroit exact d'un geste, ni itinéraire pour continuer.
// Ici, le calcul : où poser la zone à éviter, quel lieu viser. Le bouton et
// l'affichage : mobile-map.js et follow-screen.js.
//
// La zone est DEVANT la position, jamais sur elle : essayé sur brouter.de le
// 27/12/2026, une zone qui contient le départ du calcul est refusée ou sans
// effet. Le détour vise un lieu, pas le point du tracé le plus proche, qui
// ramènerait à l'endroit bloqué.
//
// Module pur : coordonnées [lat, lon].

import { metersBetween, prepareTrack, locateOnTrack } from './walk-progress.js';

/** Rayon de la zone à éviter. */
export const BLOCK_RADIUS_M = 25;
// Du centre de la zone à la position, ou au lieu visé : au moins le rayon, plus
// de quoi absorber l'écart entre la position et le chemin.
const CLEAR_M = BLOCK_RADIUS_M + 10;
const AHEAD_FROM_M = 40;
const AHEAD_TO_M = 120;
const AHEAD_STEP_M = 5;
// Deux signalements au même endroit : un seul passage bloqué.
const SAME_BLOCK_M = 20;

/** Le point d'un tracé préparé à `along` mètres de son début. */
export function pointAt(prep, along) {
    const a = Math.max(0, Math.min(prep.total, along));
    let i = prep.cum.findIndex((c, k) => k > 0 && c >= a);
    if (i < 1) i = prep.cum.length - 1;
    const len = prep.cum[i] - prep.cum[i - 1];
    const t = len > 0 ? (a - prep.cum[i - 1]) / len : 0;
    const p = prep.pts[i - 1], q = prep.pts[i];
    return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
}

/**
 * Le centre de la zone à éviter : le premier point du chemin devant soi assez
 * loin de la position.
 * @param {number[]} here position
 * @param {object} prep le chemin suivi (prepareTrack) : le circuit, ou un détour
 * @param {number} from où l'on est sur ce chemin (m)
 * @returns {{point: number[], along: number}|null} null au bout du chemin
 */
export function blockAhead(here, prep, from) {
    for (let m = AHEAD_FROM_M; m <= AHEAD_TO_M && from + m <= prep.total; m += AHEAD_STEP_M) {
        const point = pointAt(prep, from + m);
        if (metersBetween(here, point) >= CLEAR_M) return { point, along: from + m };
    }
    return null;
}

/** Le même endroit, déjà signalé ? */
export function isKnownBlock(blocks, point) {
    return blocks.some((b) => metersBetween(b, point) < SAME_BLOCK_M);
}

/**
 * Les lieux que le détour peut viser, dans l'ordre du circuit : après l'endroit
 * bloqué, et pas dans une zone à éviter. Puis l'arrivée, s'il n'y a pas de lieu
 * au bout du tracé.
 * @param {{prep: object, stops: Array<{index: number, along: number}>}} course
 * @param {number} after l'endroit bloqué, le long du circuit (m)
 * @param {number[][]} blocks centres des zones à éviter
 * @returns {Array<{index: number|null, along: number, point: number[]}>}
 */
export function detourTargets({ prep, stops }, after, blocks) {
    const free = (t) => t.along >= after + CLEAR_M && blocks.every((b) => metersBetween(b, t.point) >= CLEAR_M);
    const list = stops.map((s) => ({ index: s.index, along: s.along, point: pointAt(prep, s.along) }));
    const last = list[list.length - 1];
    if (!last || prep.total - last.along > CLEAR_M) {
        list.push({ index: null, along: prep.total, point: pointAt(prep, prep.total) });
    }
    return list.filter(free);
}

/** Les zones à envoyer : celles qui ne contiennent pas le départ du calcul. */
export function zonesToAvoid(here, blocks) {
    return blocks
        .filter((b) => metersBetween(here, b) > BLOCK_RADIUS_M + 5)
        .map((b) => ({ lat: b[0], lng: b[1], radius: BLOCK_RADIUS_M }));
}

/** Où l'on est sur un détour ({ prep, along, distM }), ou null sans tracé. */
export function locateOnDetour(here, track) {
    const prep = prepareTrack(track);
    if (!prep) return null;
    const hit = locateOnTrack(here, prep);
    return { prep, along: hit.along, distM: hit.distM };
}
