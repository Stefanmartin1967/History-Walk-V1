// place-approach.js — pendant le suivi, le lieu du circuit dont on approche :
// son aperçu s'ouvre tout seul (idée de Stefan, validée le 27/12/2026).
//
// Une fois par lieu : fermé, il ne revient pas quand on tourne autour. Il se
// referme en s'éloignant. Deux lieux qui se touchent : le second prend la place
// quand on en est plus près, ou quand le premier est fermé.
//
// Ce module dit quand ; mobile-map.js ouvre, ferme, et garde le silence quand il
// le faut (note en cours, hors du tracé, détour).

import { metersBetween, prepareTrack, locateOnTrack } from './walk-progress.js';

export const APPROACH_M = 30;
export const LEAVE_M = 60;
// Un lieu à l'écart du tracé se voit de loin : on l'annonce au plus près sur le
// tracé. Au-delà, il n'est pas sur ce chemin.
const ASIDE_MAX_M = 150;
const CLOSER_M = 5; // l'imprécision du GPS ne fait pas passer d'un lieu à l'autre

/**
 * @param {Array<{id: string, points: number[][]}>} places les lieux du circuit,
 *   chacun avec ses points [lat, lng] : son accès, et lui-même
 * @param {number[][]} track
 */
export function createApproach(places, track) {
    const prep = prepareTrack(track);
    const targets = new Map();
    places.forEach(({ id, points }) => {
        const near = prep ? points.map((p) => locateOnTrack(p, prep)).sort((a, b) => a.distM - b.distM)[0] : null;
        const aside = near && near.distM > APPROACH_M && near.distM <= ASIDE_MAX_M;
        targets.set(id, aside ? [...points, near.point] : points);
    });
    const seen = new Set();
    let current = null;
    const distance = (ll, id) => Math.min(...targets.get(id).map((p) => metersBetween(ll, p)));

    return {
        /**
         * Une position arrive.
         * @param {number[]} ll
         * @param {boolean} quiet rien ne doit s'ouvrir maintenant ; le lieu attend
         * @returns {{open: string}|{close: true}|null}
         */
        update(ll, quiet) {
            const from = current == null ? Infinity : distance(ll, current);
            if (!quiet) {
                let best = null;
                targets.forEach((_, id) => {
                    if (seen.has(id)) return;
                    const m = distance(ll, id);
                    if (m <= APPROACH_M && m + CLOSER_M < from && (!best || m < best.m)) best = { id, m };
                });
                if (best) {
                    seen.add(best.id);
                    current = best.id;
                    return { open: best.id };
                }
            }
            if (current == null || from <= LEAVE_M) return null;
            current = null;
            return { close: true };
        },
        /** Son aperçu a été ouvert à la main : il ne viendra plus tout seul. */
        see(id) { seen.add(id); },
        /** L'aperçu est fermé, ou gardé par le marcheur : il ne se ferme plus tout seul. */
        release() { current = null; },
    };
}

/** Une vibration brève : il y a quelque chose à voir. (Pas sur iPhone.) */
export function buzzApproach() {
    try { navigator.vibrate?.(60); } catch { /* refusée */ }
}
