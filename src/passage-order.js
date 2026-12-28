// Ordre des points de passage le long du parcours (édition du tracé).
//
// Jusqu'au 13/11/2026, les points d'un passage étaient TRIÉS par leur projection
// sur la ligne droite entre ses deux lieux. Sur une boucle ou un aller-retour
// (tour d'un terril, d'un parc), l'aller et le retour tombent au même niveau de
// cette ligne : les points se mélangeaient et BRouter sautait un morceau.
// Désormais l'ordre est celui du parcours : un point posé s'insère selon sa
// position le long du tracé ACTUEL du passage, et l'ordre est ensuite gardé.
//
// Tracés en [[lat, lon], …] ; points en { lat, lng }.

// Mètres par degré (projection équirectangulaire locale : largement assez
// précise à l'échelle d'un passage).
function frame(lat) {
    return { kx: 111320 * Math.cos(lat * Math.PI / 180), ky: 110540 };
}

/**
 * Point du tracé le plus proche de p, en ne cherchant qu'à partir du tronçon
 * `fromIdx`. Renvoie la distance (m) à ce point et sa position le long du tracé
 * (`along`, en mètres depuis le début), plus le tronçon trouvé (`idx`).
 * @param {number[][]} coords
 * @param {{lat:number, lng:number}} p
 * @param {number} [fromIdx=0]
 * @returns {{dist:number, along:number, idx:number}|null}
 */
export function locateOnTrack(coords, p, fromIdx = 0) {
    if (!Array.isArray(coords) || coords.length < 1 || !p) return null;
    const { kx, ky } = frame(p.lat);
    const P = [p.lng * kx, p.lat * ky];
    if (coords.length === 1) {
        const q = [coords[0][1] * kx, coords[0][0] * ky];
        return { dist: Math.hypot(P[0] - q[0], P[1] - q[1]), along: 0, idx: 0 };
    }
    let cum = 0, best = null;
    for (let i = 1; i < coords.length; i++) {
        const a = [coords[i - 1][1] * kx, coords[i - 1][0] * ky];
        const b = [coords[i][1] * kx, coords[i][0] * ky];
        const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy, L = Math.sqrt(L2);
        if (i - 1 >= fromIdx) {
            const u = L2 ? Math.max(0, Math.min(1, ((P[0] - a[0]) * dx + (P[1] - a[1]) * dy) / L2)) : 0;
            const d = Math.hypot(P[0] - a[0] - u * dx, P[1] - a[1] - u * dy);
            if (!best || d < best.dist) best = { dist: d, along: cum + u * L, idx: i - 1 };
        }
        cum += L;
    }
    return best;
}

/**
 * Passage dont le tracé passe au plus près de p (distance au tracé, pas à ses
 * seuls sommets : un long tronçon droit compte sur toute sa longueur).
 * @param {{coords:number[][]}[]} segments
 * @param {{lat:number, lng:number}} p
 * @returns {number} index du passage (0 si aucun)
 */
export function nearestPassage(segments, p) {
    let best = 0, bestD = Infinity;
    (segments || []).forEach((s, i) => {
        const hit = locateOnTrack(s && s.coords, p);
        if (hit && hit.dist < bestD) { bestD = hit.dist; best = i; }
    });
    return best;
}

// Tous les endroits du tracé aussi proches de p que le plus proche (à peu près) :
// un seul le plus souvent, deux quand le tracé revient sur ses pas.
function nearSpots(coords, p, dist) {
    const tol = SPOT_TOL_M + dist * 0.05;
    const out = [];
    let cum = 0;
    for (let i = 1; i < coords.length; i++) {
        const pair = [coords[i - 1], coords[i]];
        const hit = locateOnTrack(pair, p);
        if (hit.dist <= dist + tol) out.push(cum + hit.along);
        cum += metersBetween(coords[i - 1], coords[i]);
    }
    return out;
}
const SPOT_TOL_M = 5;

function metersBetween(a, b) {
    const { kx, ky } = frame(a[0]);
    return Math.hypot((b[1] - a[1]) * kx, (b[0] - a[0]) * ky);
}

/**
 * Où insérer, dans la liste de TOUS les points de passage, un nouveau point p
 * du passage `seg` dont le tracé actuel est `coords`.
 *
 * Les points déjà posés sur ce passage sont repérés le long du tracé dans leur
 * ordre (chacun cherché après le précédent : sur une boucle qui repasse près
 * d'un point, on ne le confond pas avec l'autre passage). Le nouveau point
 * prend place avant le premier qui se trouve plus loin que lui sur le parcours.
 *
 * Au bout d'un cul-de-sac (le tracé va jusqu'à un point puis revient), l'aller et
 * le retour sont au même endroit : avant ou après ce point, le tracé ne le dit pas.
 * On prend alors la place qui allonge le moins, à vol d'oiseau (Farciennes,
 * 28/12/2026 : un tracé prolongé point par point revenait en arrière).
 *
 * @param {{seg:number, lat:number, lng:number}[]} list  Tous les points, dans l'ordre.
 * @param {number} seg
 * @param {number[][]} coords  Tracé actuel du passage.
 * @param {{lat:number, lng:number}} p
 * @returns {number} index pour list.splice(index, 0, nouveauPoint)
 */
export function insertionIndex(list, seg, coords, p) {
    const own = [];
    (list || []).forEach((w, k) => { if (w.seg === seg) own.push(k); });
    if (!own.length) return (list || []).length;
    const here = locateOnTrack(coords, p);
    if (!here) return own[own.length - 1] + 1;
    const alongs = [];
    let from = 0;
    for (const k of own) {
        const hit = locateOnTrack(coords, list[k], from);
        if (!hit) break;
        alongs.push(hit.along);
        from = hit.idx;
    }
    // Rang (parmi les points du passage) pour un endroit du tracé.
    const rankAt = (along) => {
        const r = alongs.findIndex(a => a > along);
        return r < 0 ? own.length : r;
    };
    const ranks = [rankAt(here.along)];
    nearSpots(coords, p, here.dist).forEach(along => {
        const r = rankAt(along);
        if (!ranks.includes(r)) ranks.push(r);
    });
    const at = (r) => (r < 0 ? coords[0] : r >= own.length ? coords[coords.length - 1] : [list[own[r]].lat, list[own[r]].lng]);
    const P = [p.lat, p.lng];
    const extra = (r) => metersBetween(at(r - 1), P) + metersBetween(P, at(r)) - metersBetween(at(r - 1), at(r));
    const rank = ranks.reduce((best, r) => (extra(r) < extra(best) - 1 ? r : best));
    return rank < own.length ? own[rank] : own[own.length - 1] + 1;
}

/**
 * Deux tracés suivent-ils d'autres voies ? Oui dès que l'un s'écarte de l'autre de
 * plus de `tolerance` mètres quelque part (dans les deux sens).
 * @param {number[][]} a
 * @param {number[][]} b
 */
export function tracksDiffer(a, b, tolerance = 25) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length < 2 || b.length < 2) return false;
    const strays = (from, to) => from.some(c => locateOnTrack(to, { lat: c[0], lng: c[1] }).dist > tolerance);
    return strays(a, b) || strays(b, a);
}

// --- Poignées le long du tracé (13/11/2026) ---------------------------------
// Comme GPX Studio : des poignées discrètes aux tournants du tracé de la
// variante choisie, qu'on glisse pour le reprendre à la main. Glisser une
// poignée la change en point de passage, elle seule (27/12/2026).

// Douglas-Peucker sur des points projetés en mètres : indices gardés.
function simplifyIdx(P, tol) {
    const keep = new Uint8Array(P.length);
    keep[0] = 1; keep[P.length - 1] = 1;
    const stack = [[0, P.length - 1]];
    while (stack.length) {
        const [a, b] = stack.pop();
        let best = -1, bestD = tol;
        const [ax, ay] = P[a], [bx, by] = P[b];
        const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
        for (let i = a + 1; i < b; i++) {
            const u = L2 ? Math.max(0, Math.min(1, ((P[i][0] - ax) * dx + (P[i][1] - ay) * dy) / L2)) : 0;
            const d = Math.hypot(P[i][0] - ax - u * dx, P[i][1] - ay - u * dy);
            if (d > bestD) { bestD = d; best = i; }
        }
        if (best > 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
    }
    const out = [];
    keep.forEach((k, i) => { if (k) out.push(i); });
    return out;
}

/**
 * Poignées d'un passage : ses tournants (simplification à `tolerance` m), au
 * moins `minGap` m d'écart, rien à moins de `endGap` m de ses bouts, et une
 * poignée au moins tous les `maxGap` m sur les longues lignes droites.
 * @param {number[][]} coords  Tracé du passage, [[lat, lon], …].
 * @returns {{lat:number, lng:number, along:number}[]}  dans l'ordre du parcours.
 */
export function turningPoints(coords, { tolerance = 25, minGap = 120, endGap = 80, maxGap = 450 } = {}) {
    if (!Array.isArray(coords) || coords.length < 3) return [];
    const { kx, ky } = frame(coords[0][0]);
    const P = coords.map(c => [c[1] * kx, c[0] * ky]);
    const cum = [0];
    for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    const total = cum[cum.length - 1];
    const at = (along) => { // point du tracé à cette distance
        let i = 1;
        while (i < cum.length - 1 && cum[i] < along) i++;
        const t = cum[i] > cum[i - 1] ? (along - cum[i - 1]) / (cum[i] - cum[i - 1]) : 0;
        return { lat: coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * t, lng: coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * t, along };
    };
    // Tournants, puis espacement minimal.
    const turns = simplifyIdx(P, tolerance).map(i => cum[i]).filter(a => a > endGap && a < total - endGap);
    const kept = [];
    turns.forEach(a => { if (!kept.length || a - kept[kept.length - 1] >= minGap) kept.push(a); });
    // Longues lignes droites : poignées intermédiaires régulières.
    const bounds = [0, ...kept, total];
    const out = [];
    for (let k = 0; k < bounds.length - 1; k++) {
        const a = bounds[k], b = bounds[k + 1];
        if (k > 0) out.push(a);
        const n = Math.floor((b - a) / maxGap);
        for (let j = 1; j <= n; j++) {
            const x = a + ((b - a) * j) / (n + 1);
            if (x > endGap && x < total - endGap) out.push(x);
        }
    }
    return out.sort((x, y) => x - y).map(at);
}

/**
 * Tracé tiré : ajoute le seul point `point` au passage `seg`, rangé là où le
 * tracé a été SAISI (`anchor`), pas là où il est lâché. Sur une boucle, le lâcher
 * peut tomber près d'un autre bout du même passage.
 * @param {{seg:number, lat:number, lng:number}[]} list  Tous les points, dans l'ordre.
 * @param {number} seg
 * @param {number[][]} coords  Tracé actuel du passage.
 * @param {{lat:number, lng:number}} anchor
 * @param {{id:*, lat:number, lng:number}} point
 * @returns {Object[]} nouvelle liste
 */
export function pullPoint(list, seg, coords, anchor, point) {
    const out = (list || []).slice();
    out.splice(insertionIndex(out, seg, coords, anchor), 0, { ...point, seg });
    return out;
}
