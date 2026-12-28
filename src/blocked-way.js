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

import {
    metersBetween, prepareTrack, locateOnTrack, directionWord, OFF_TRACK_M, OFF_TRACK_BACK_M,
} from './walk-progress.js';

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
// Le circuit est rejoint quand on avance de REJOIN_M le long de lui sans s'en
// écarter de plus de ON_CIRCUIT_M : le traverser ne suffit pas.
const ON_CIRCUIT_M = 25;
const REJOIN_M = 30;
// Le lieu visé manqué de peu : on cherche encore le circuit un peu après lui.
const PAST_TARGET_M = 100;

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

/** Les points d'un tracé préparé entre deux distances (null si c'est vide). */
export function pointsBetween(prep, from, to) {
    if (to - from < 1) return null;
    const inside = prep.pts.filter((_, i) => prep.cum[i] > from && prep.cum[i] < to);
    return [pointAt(prep, from), ...inside, pointAt(prep, to)];
}

/**
 * La marche sur un détour (27/12/2026) : où l'on en est, si on l'a quitté, et
 * quand le circuit est rejoint. Seul compte le circuit d'après l'endroit bloqué
 * et jusqu'au lieu visé : le croiser ailleurs ne termine pas le détour.
 * @param {number[][]} track le détour
 * @param {object} prep le circuit (tracker.course().prep)
 * @param {number} after l'endroit bloqué, le long du circuit (m)
 * @param {{along: number, point: number[]}} target le lieu visé
 */
export function createDetourWalk(track, prep, after, target) {
    const detour = prepareTrack(track);
    if (!detour) return null;
    const from = after + BLOCK_RADIUS_M;
    const rest = prepareTrack(pointsBetween(prep, from, Math.min(prep.total, target.along + PAST_TARGET_M)));
    let along = null;
    let off = false;
    let joined = null; // où l'on a retrouvé le circuit : { from, along }
    return {
        prep: detour,
        /**
         * @returns {{along: number, left: number, off: boolean, offM: number,
         *   nearest: number[], direction: string, back: number|null}}
         *   `back` : le circuit est rejoint, à cette distance de son début
         */
        update(p) {
            const hit = locateOnTrack(p, detour, along);
            along = hit.along;
            let back = null;
            let nearCircuit = false;
            const c = rest && locateOnTrack(p, rest, joined?.along ?? null);
            if (c) {
                nearCircuit = c.distM <= OFF_TRACK_BACK_M;
                if (c.distM <= ON_CIRCUIT_M) {
                    joined = { from: joined?.from ?? c.along, along: c.along };
                    if (c.along - joined.from >= REJOIN_M) back = from + c.along;
                } else {
                    joined = null;
                }
            }
            if (back == null && metersBetween(p, target.point) <= ON_CIRCUIT_M) back = target.along;
            off = !nearCircuit && hit.distM > (off ? OFF_TRACK_BACK_M : OFF_TRACK_M);
            return {
                along, left: detour.total - along, off, offM: hit.distM,
                nearest: hit.point, direction: directionWord(p, hit.point), back,
            };
        },
    };
}
