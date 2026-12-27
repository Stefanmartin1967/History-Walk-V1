// walk-course.js — le sens de la marche, pour la carte qui tourne pendant le
// suivi (demande de Stefan, 27/12/2026). Calcul pur, sans boussole : elle est
// imprécise en ville. Sur le tracé, c'est le sens du tracé, ou l'inverse si l'on
// revient sur ses pas ; ailleurs, celui des derniers mètres marchés. (Essayé avec
// une position imprécise à 4 m : lire partout les derniers mètres faisait tourner
// la carte 31 fois en 500 m.) À l'arrêt, il ne change pas.

import { metersBetween } from './walk-progress.js';

const STEP_M = 3;          // un nouveau point de la trace
const LOOK_BACK_M = 20;    // le sens marché se lit sur au moins tant
const TRAIL_M = 60;
const JUMP_M = 100;        // une position qui saute : on repart de là
const AHEAD_M = 25;        // le sens du tracé, un peu devant soi : un petit zigzag s'efface
const BACK_DEG = 120;      // à contresens du tracé
const BACK_FIXES = 4;      // et cela plusieurs positions de suite
const MIN_TURN_TRACK = 15; // la carte ne tourne pas pour moins
const MIN_TURN_WALK = 25;

/** Cap de a vers b : 0 = nord, 90 = est. */
export function bearing(a, b) {
    const k = Math.cos((a[0] + b[0]) / 2 * Math.PI / 180);
    return (Math.atan2((b[1] - a[1]) * k, b[0] - a[0]) * 180 / Math.PI + 360) % 360;
}

/** Écart de a à b par le plus court, entre -180 et 180. */
export function turnBetween(a, b) {
    return ((b - a) % 360 + 540) % 360 - 180;
}

function pointAt(prep, along) {
    const { pts, cum, total } = prep;
    const a = Math.max(0, Math.min(total, along));
    let i = cum.findIndex((c) => c > a) - 1;
    if (i < 0) i = pts.length - 2;
    const len = cum[i + 1] - cum[i];
    const t = len > 0 ? (a - cum[i]) / len : 0;
    return [pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t];
}

/** Le sens du tracé à cet endroit. */
export function trackBearing(prep, along) {
    const from = Math.min(along, prep.total - AHEAD_M);
    return bearing(pointAt(prep, from), pointAt(prep, from + AHEAD_M));
}

export function createWalkCourse() {
    const trail = [];
    let deg = null;
    let back = false;  // on marche à contresens du tracé
    let doubt = 0;

    function walked(ll) {
        const last = trail.at(-1);
        if (last && metersBetween(last, ll) > JUMP_M) trail.length = 0;
        if (!trail.length || metersBetween(trail.at(-1), ll) >= STEP_M) trail.push(ll);
        while (trail.length > 2 && metersBetween(trail[0], ll) > TRAIL_M) trail.shift();
        const from = trail.findLast((p) => metersBetween(p, ll) >= LOOK_BACK_M);
        return from ? bearing(from, ll) : null;
    }

    return {
        /** Le sens retenu, en degrés ; null tant qu'on ne le connaît pas. */
        get deg() { return deg; },
        /**
         * Une position arrive.
         * @param {number[]} ll
         * @param {{prep: object, along: number}|null} on le tracé, si l'on est dessus
         * @returns {number|null}
         */
        update(ll, on = null) {
            const mine = walked(ll);
            let next = mine;
            if (on) {
                const way = trackBearing(on.prep, on.along);
                const facing = (b) => (b ? way + 180 : way) % 360;
                doubt = mine != null && Math.abs(turnBetween(facing(back), mine)) >= BACK_DEG ? doubt + 1 : 0;
                if (doubt >= BACK_FIXES) { back = !back; doubt = 0; }
                next = facing(back);
            } else {
                back = false;
                doubt = 0;
            }
            if (next == null) return deg;
            const min = on ? MIN_TURN_TRACK : MIN_TURN_WALK;
            if (deg == null || Math.abs(turnBetween(deg, next)) >= min) deg = next;
            return deg;
        },
    };
}
