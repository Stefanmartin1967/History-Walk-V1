// walk-odometer.js — les mètres vraiment marchés pendant le suivi (note de balade
// de Stefan, 29/12/2026 : « La distance de kilomètres fait ne monte pas lorsque
// l'on prend un détour »). Le tableau montrait la place sur le circuit : figée
// pendant un détour, elle sautait ensuite par-dessus la partie pas marchée.
//
// Le GPS flotte de quelques mètres, même à l'arrêt : un pas ne compte qu'une fois
// assez loin du dernier point compté. Essayé sur les circuits publiés, avec un GPS
// simulé à 4 et 8 m près et des arrêts de 5 minutes : 1 % d'écart environ. Sur le tracé, on compte le long de lui (les
// zigzags du GPS s'effacent) ; ailleurs, en ligne droite d'un point à l'autre.
// Calcul pur ; « reste » et la barre viennent toujours de walk-progress.js.

import { metersBetween } from './walk-progress.js';

const STEP_M = 12;          // un pas compte à partir de là...
const ACCURACY_X = 2.5;     // ... ou de tant de fois l'imprécision annoncée
const STEP_MAX_M = 40;
const TOO_FAST_MS = 7;      // m/s : une voiture, ou une position qui saute
const GAP_MS = 20000;       // sans position depuis tant : écran éteint, fiche ouverte
const WALK_MS = 2;          // m/s : ce qu'on a pu marcher pendant ce temps
const STANDING_M = 25;      // l'écart admis entre le tracé et la ligne droite

export function createOdometer() {
    let total = 0;
    let from = null;    // le dernier point compté : { ll, at, along }
    let lastLl = null;
    let lastAt = 0;
    let gap = 0;        // le plus long silence depuis `from`

    // Le long du tracé, si l'on y est aux deux bouts et que c'est vraisemblable.
    function between(ll, along, straight) {
        if (along == null || from.along == null) return straight;
        const way = Math.abs(along - from.along);
        const most = Math.max(1.5 * straight + STANDING_M, gap / 1000 * WALK_MS);
        return way >= straight / 2 && way <= most ? way : straight;
    }

    return {
        /** Les mètres marchés. */
        get total() { return total; },
        /**
         * Une position arrive, la marche commencée.
         * @param {number[]} ll
         * @param {number} now ms
         * @param {{accuracy?: number|null, along?: number|null}} [opts]
         *   along : la place le long du tracé, si l'on est dessus
         * @returns {number} les mètres marchés
         */
        update(ll, now, { accuracy = null, along = null } = {}) {
            // La même position, relue après un bouton touché.
            if (lastLl && ll[0] === lastLl[0] && ll[1] === lastLl[1]) return total;
            const silence = lastLl ? now - lastAt : 0;
            lastLl = ll;
            lastAt = now;
            if (!from) { from = { ll, at: now, along }; return total; }
            if (silence >= GAP_MS) gap = Math.max(gap, silence);
            const straight = metersBetween(from.ll, ll);
            if (straight < Math.min(STEP_MAX_M, Math.max(STEP_M, (accuracy || 0) * ACCURACY_X))) return total;
            const fast = straight / Math.max(1, (now - from.at) / 1000) > TOO_FAST_MS;
            if (!fast) total += between(ll, along, straight);
            from = { ll, at: now, along };
            gap = 0;
            return total;
        },
    };
}
