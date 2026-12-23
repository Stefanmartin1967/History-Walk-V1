// circuit-insert.js — Où ajouter, dans un circuit, un lieu créé sur le terrain
// pendant son suivi (« Saisie sur le terrain », PR C2, validée par Stefan le
// 19/12/2026). « À traiter » propose « entre l'étape 4 et l'étape 5 » ; un clic
// sur « Ajouter ici » l'y met, sans retracer : le lieu est sur le tracé.
//
// Dans l'ordre :
//  1. l'étape retenue par le téléphone (la prochaine du suivi à la création) :
//     le lieu va juste avant elle ; END, après la dernière ;
//  2. sinon, sa place le long du tracé, entre les deux étapes qui l'entourent ;
//  3. sans tracé, là où il allonge le moins le chemin d'une étape à l'autre.
// À plus de OFF_TRACK_M du tracé, il faudra retracer : « À traiter » le dit et
// ouvre le circuit au lieu de l'ajouter d'un clic.
//
// Module pur : coordonnées [lat, lon].

import { prepareTrack, locateOnTrack, placesAlong, OFF_TRACK_M } from './walk-progress.js';
import { END } from './terrain-mark.js';

const M_PER_DEG_LAT = 110540;
function dist(a, b) {
    const kx = 111320 * Math.cos(((a[0] + b[0]) / 2) * Math.PI / 180);
    return Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * M_PER_DEG_LAT);
}

/**
 * @param {object} args
 * @param {string[]} args.poiIds les étapes du circuit (une boucle répète son départ à la fin)
 * @param {(id: string) => number[]|null} args.coordsOf le point d'une étape sur le
 *   tracé (son point d'accès, sinon le lieu), [lat, lon]
 * @param {number[]} args.place le lieu à ajouter, [lat, lon]
 * @param {number[][]|null} [args.track] le tracé du circuit
 * @param {string|null} [args.nextStep] l'étape retenue par le téléphone, ou END
 * @returns {{index: number, distM: number|null, far: boolean, how: 'step'|'track'|'detour'}}
 *   index : la position du lieu dans poiIds (il passe avant l'étape qui y était)
 */
export function insertionPoint({ poiIds, coordsOf, place, track = null, nextStep = null }) {
    const ids = (poiIds || []).map(String);
    const n = ids.length;
    const loop = n > 1 && ids[0] === ids[n - 1];
    const last = loop ? n - 1 : n; // la place après la dernière étape (avant l'arrivée d'une boucle)
    const clamp = (i) => Math.max(Math.min(1, n), Math.min(i, last));

    const prep = prepareTrack(track);
    const hit = prep ? locateOnTrack(place, prep) : null;
    const distM = hit ? hit.distM : null;
    const result = (index, how) => ({ index, distM, far: distM != null && distM > OFF_TRACK_M, how });

    // 1. L'étape retenue sur le terrain.
    if (nextStep === END) return result(last, 'step');
    if (nextStep) {
        const i = ids.indexOf(String(nextStep));
        // Le départ d'une boucle comme prochaine étape : on y revenait, le lieu
        // va avant l'arrivée.
        if (i > 0) return result(i, 'step');
        if (i === 0 && loop) return result(last, 'step');
    }

    // 2. Le long du tracé : avant la première étape qui vient après lui.
    const points = ids.map(id => coordsOf(id));
    if (prep && points.every(Boolean)) {
        const alongs = placesAlong(points, prep);
        const i = alongs.findIndex(a => a > hit.along);
        return result(clamp(i < 0 ? last : i), 'track');
    }

    // 3. Sans tracé : le moindre détour entre deux étapes qui se suivent.
    let best = { index: last, cost: Infinity };
    for (let i = 0; i + 1 < n; i++) {
        const a = points[i], b = points[i + 1];
        if (!a || !b) continue;
        const cost = dist(a, place) + dist(place, b) - dist(a, b);
        if (cost < best.cost) best = { index: i + 1, cost };
    }
    return result(clamp(best.index), 'detour');
}

/**
 * Les étapes après l'ajout.
 * @param {string[]} poiIds
 * @param {string} id
 * @param {number} index insertionPoint().index
 * @returns {string[]}
 */
export function withStep(poiIds, id, index) {
    return [...poiIds.slice(0, index), id, ...poiIds.slice(index)];
}
