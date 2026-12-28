// walk-progress.js — Tableau de marche du suivi mobile (17/11/2026).
//
// Pendant le suivi d'un circuit, la carte du titre dit où l'on en est : la
// distance faite et celle qui reste, le prochain lieu et la distance pour y
// arriver — ou, si l'on s'est écarté, « Hors du tracé · à 120 m, vers l'est ».
// Idée de Stefan après Saint-Benoît, inspirée (pas copiée) de l'écran
// d'enregistrement Wikiloc ; maquette « Tableau de marche », variante A validée.
//
// Heripia n'enregistre pas la marche (une PWA ne suit pas la position écran
// éteint) : tout se calcule depuis la POSITION PROJETÉE SUR LE TRACÉ. D'où :
//  - pas de vitesse, de temps en mouvement ni de D+ réel ;
//  - une progression qui n'avance que dans le sens de la marche : une boucle
//    repasse par son départ, un aller-retour par les mêmes chemins — la
//    position la plus proche du tracé pourrait sauter à la fin, on retient
//    celle qui prolonge la précédente.
//
// Module pur : coordonnées [lat, lon], aucune dépendance (tests compris).
//
// Le suivi de la nouvelle carte du téléphone (PR 5 du chantier « carte du
// téléphone », plan validé par Stefan le 07/12/2026 : « Oui, on part ») passe
// guideToStart : tant qu'on n'a pas rejoint le tracé, le tableau vise le départ
// (« Départ à 2,1 km, vers l'est », décidé le 06/12).
//
// Rejoint loin du départ (essai de Stefan à la Belle-Motte, décidé le
// 18/12/2026) : le tableau vise toujours le départ, et « Commencer ici » le
// fait partir de là. Une boucle se fait alors en entier et finit où l'on a
// commencé (« ça aide pour reprendre la voiture ») ; un aller simple compte
// depuis ce point jusqu'à l'arrivée. Avant, le tracé rejoint n'importe où
// faisait commencer là, et une boucle finissait à son départ officiel.
//
// Le départ et l'arrivée d'une boucle se touchent (essai de Stefan à Monceau,
// 20/12/2026) : à 13h22, juste après le départ, « 4,1 km faits · Tous les lieux
// sont passés » ; à 14h28, à l'arrivée, « 70 m faits · reste 4,2 km ». Arrivé
// au départ par le tracé, la marche commençait 100 m avant lui ; en revenant
// vers le château, on reculait de plus de 60 m, et la règle ne gardait que les
// passages devant soi : la fin de la boucle. À l'arrivée, l'inverse : la fin du
// tracé n'était plus assez proche pour compter, il ne restait que le début.
// Maintenant : le passage le plus proche de la marche, un grand recul n'est pas
// suivi (la progression attend qu'on revienne), et la marche commence à 30 m
// du départ.
//
// Parti à l'envers (28/12/2026) : sur les 8 boucles publiées de Charleroi,
// le tableau croyait la boucle finie après 30 à 200 m. Au début de la marche, on
// compare ce qu'il aurait fallu marcher dans chaque sens ; à l'envers, la
// progression attend et le tableau propose de faire le circuit dans ce sens
// (idée de Stefan, d'après Wikiloc). Rien ne bascule sans son accord.
//
// Le demi-tour au bout d'une impasse (28/12/2026) : au retour, l'aller et le
// retour sont aussi proches, et la position seule ne dit pas lequel. La
// progression suivait l'aller à reculons (111 marches simulées sur 234 avec, à
// un moment, plus de 120 m d'erreur). Maintenant on garde toutes les places
// possibles le long du tracé, chacune avec ce qu'elle suppose d'invraisemblable :
// des mètres marchés à reculons, ou un saut (createMatcher).

/** Au-delà, on est « hors du tracé » ; on y revient sous OFF_TRACK_BACK_M. */
export const OFF_TRACK_M = 50;
export const OFF_TRACK_BACK_M = 35;
// Une position peut reculer d'autant sur le tracé (GPS qui flotte, demi-tour
// court) ; au-delà, la progression ne recule pas : elle attend qu'on revienne.
const BACKTRACK_M = 60;
// Écart toléré entre la projection la plus proche et une projection qui
// prolonge la marche (chemins parallèles d'un aller-retour).
const AMBIGUITY_M = 25;
// Un lieu est « passé » quand on l'a dépassé d'autant le long du tracé.
const PASSED_M = 15;
// Le tracé rejoint à moins de tant de son départ : la marche commence. 100 m
// jusqu'au 20/12/2026 : à Monceau, « ça s'est lancé trop tôt » (Stefan).
const START_NEAR_M = 30;
// Une boucle : l'arrivée du tracé à moins de tant de son départ.
const LOOP_M = 100;
// À l'envers : un sens est retenu quand l'autre demanderait SURE_M de plus. Un
// bout de chemin pris à l'aller et au retour ne dit donc rien : on attend que
// les deux se séparent.
const SURE_M = 100;
const ASK_REVERSE_M = 50;   // la question, après tant à l'envers
const STARTED_M = 150;      // le bon sens pris sur tant : la question ne vient plus
const SAME_WAY_M = 15;      // l'aller et le retour par la même rue
const JUMP_M = 150;         // une position qui saute (écran éteint) : attendre de voir
// Les places possibles : un nouveau pas du calcul tous les tant de mètres
// marchés, l'imprécision du GPS ne compte pas comme de la marche.
const MATCH_STEP_M = 5;
const TREND_M = 20;         // ... dans quel sens on marche, sur tant

const M_PER_DEG_LAT = 110540;
const mPerDegLon = (lat) => 111320 * Math.cos(lat * Math.PI / 180);

/** Distance approchée (m) entre deux points [lat, lon]. */
export function metersBetween(a, b) {
    return Math.hypot((a[1] - b[1]) * mPerDegLon((a[0] + b[0]) / 2), (a[0] - b[0]) * M_PER_DEG_LAT);
}

/**
 * Prépare un tracé : distances cumulées le long du tracé.
 * @param {number[][]} track [[lat, lon], …]
 * @returns {{pts: number[][], cum: number[], total: number}|null}
 */
export function prepareTrack(track) {
    if (!Array.isArray(track) || track.length < 2) return null;
    const pts = track.filter(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length < 2) return null;
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + metersBetween(pts[i - 1], pts[i]));
    return { pts, cum, total: cum[cum.length - 1] };
}

// Les passages du tracé près d'un point, dans l'ordre du parcours, chacun par
// son point le plus proche. Un passage = des segments qui se suivent, tous assez
// proches (à AMBIGUITY_M près du plus proche de tout le tracé) : la boucle qui
// revient à son départ, ou l'aller-retour par le même chemin, passent deux fois.
// Avant le 18/12/2026, on choisissait parmi TOUS les segments assez proches ; or
// en approchant d'un point, le tracé est déjà « assez proche » 25 m avant lui :
// un lieu était posé trop tôt (la chapelle Saint-Roch d'Aiseau, 40 m ; 90 lieux
// sur 258 dans les circuits publiés) et la marche restait jusqu'à 25 m derrière
// la position (essai de Stefan à la Belle-Motte).
// @param {Array<{i: number, along: number, distM: number}>} cands dans l'ordre des segments
function passages(cands) {
    const minD = Math.min(...cands.map(c => c.distM));
    const out = [];
    let run = null;
    for (const c of cands) {
        if (c.distM > minD + AMBIGUITY_M) { run = null; continue; }
        if (run && c.i === run.last + 1) {
            run.last = c.i;
            if (c.distM < run.hit.distM) { run.hit = c; out[out.length - 1] = c; }
        } else {
            run = { hit: c, last: c.i };
            out.push(c);
        }
    }
    return out;
}

// Projection d'un point sur le segment i : { i, t, along, distM, point }, `t` étant
// sa place sur le segment, de 0 à 1.
function projectOn(prep, i, p) {
    const a = prep.pts[i], b = prep.pts[i + 1];
    const kx = mPerDegLon(p[0]);
    const ax = (a[1] - p[1]) * kx, ay = (a[0] - p[0]) * M_PER_DEG_LAT;
    const dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * M_PER_DEG_LAT;
    const len2 = dx * dx + dy * dy;
    const t = len2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    return { i, t, along: prep.cum[i] + (prep.cum[i + 1] - prep.cum[i]) * t, distM: Math.hypot(ax + t * dx, ay + t * dy), point };
}

function projectAll(p, prep) {
    const cands = [];
    for (let i = 0; i < prep.pts.length - 1; i++) cands.push(projectOn(prep, i, p));
    return cands;
}

/**
 * Où en est-on sur le tracé ?
 * @param {number[]} p position [lat, lon]
 * @param {object} prep prepareTrack
 * @param {number|null} [prevAlong] progression précédente (null au 1er fix)
 * @returns {{along: number, distM: number, point: number[]}}
 */
export function locateOnTrack(p, prep, prevAlong = null) {
    const ps = passages(projectAll(p, prep));
    // 1er fix : le premier passage (le départ d'une boucle, pas sa fin).
    if (prevAlong == null) return ps[0];
    // Ensuite : le passage le plus proche de la marche. Avant le 20/12/2026, on
    // ne gardait que ceux devant soi : au départ d'une boucle, un recul de plus
    // de 60 m ne laissait que sa fin (Monceau, « 4,1 km faits » au départ).
    const best = ps.reduce((m, c) => (Math.abs(c.along - prevAlong) < Math.abs(m.along - prevAlong) ? c : m));
    if (best.along >= prevAlong - BACKTRACK_M) return best;
    // Un grand recul n'est pas suivi : la progression reste où elle était.
    // Avant, on repartait du passage le plus proche : à l'arrivée d'une boucle,
    // en continuant sur le début du tracé, la marche recommençait à zéro.
    return { i: best.i, along: prevAlong, distM: best.distM, point: best.point };
}

// Les places possibles pour un point : chaque creux de la distance au tracé. Au
// bout d'une impasse, l'aller et le retour en font deux.
function placesNear(p, prep) {
    const all = projectAll(p, prep);
    const max = Math.min(...all.map((c) => c.distM)) + AMBIGUITY_M;
    // Un creux est au milieu d'un segment, ou à un sommet dont les deux segments
    // s'éloignent, ou à un bout du tracé.
    return all.filter(({ i, t, distM }) => distM <= max && (t === 0
        ? i === 0
        : t < 1 || i === all.length - 1 || all[i + 1].t === 0));
}

/**
 * La place le long du tracé, d'une position à l'autre. Chaque place possible
 * garde son coût : l'écart entre ce qu'on a marché et ce que le tracé fait
 * avancer, plus les mètres faits à reculons. La moins chère est la bonne. Un
 * vrai retour sur ses pas est donc suivi, tant qu'il ne ressemble pas plus à la
 * suite du circuit (une impasse qu'on n'a pas faite jusqu'au bout).
 */
function createMatcher(prep, along, pos) {
    let from = { pos, list: [{ along, cost: 0 }] };
    function look(p) {
        const walked = from.pos ? metersBetween(from.pos, p) : 0;
        const list = placesNear(p, prep).map((c) => ({
            ...c,
            cost: Math.min(...from.list.map((h) => {
                const d = c.along - h.along;
                return h.cost + Math.abs(Math.abs(d) - walked) + Math.max(0, -d);
            })),
        }));
        return { walked, list, best: list.reduce((m, c) => (c.cost < m.cost ? c : m)) };
    }
    return {
        /** La place de `p`, sans rien retenir. */
        look: (p) => look(p).best,
        /** On est passé par `p`. */
        step(p) {
            const { walked, list, best } = look(p);
            if (from.pos && walked < MATCH_STEP_M) return;
            from = { pos: p, list: list.map((c) => ({ along: c.along, cost: c.cost - best.cost })) };
        },
    };
}

/**
 * Position de chaque lieu le long du tracé, dans l'ordre du circuit (un lieu
 * qui revient — le départ d'une boucle — est cherché après le précédent).
 * @param {number[][]} places [[lat, lon], …] (point d'accès au tracé, sinon le lieu)
 * @returns {number[]} distance le long du tracé, par lieu
 */
export function placesAlong(places, prep) {
    let from = 0;
    return (places || []).map(pl => {
        const cands = [];
        for (let i = 0; i < prep.pts.length - 1; i++) {
            const c = projectOn(prep, i, pl);
            if (c.along + 1e-6 >= from) cands.push(c);
        }
        if (cands.length === 0) return from;
        // Le premier passage près du lieu : le départ d'une boucle est au début
        // ET à la fin du tracé — au début ici, à la fin quand il revient comme
        // dernière étape (cherché après les autres).
        const along = passages(cands)[0].along;
        from = along;
        return along;
    });
}

/**
 * Le prochain lieu, ou null quand tous sont passés. Un lieu reste le prochain
 * jusqu'à ce qu'on l'ait dépassé de PASSED_M (« dans 0 m » devant lui). Avant le
 * 18/12/2026, le test était à l'envers : le lieu était compté passé 15 m AVANT
 * d'y arriver (essai de Stefan à la chapelle Saint-Roch d'Aiseau). Un lieu au
 * bout du tracé (l'arrivée d'une boucle) ne peut pas être dépassé : il est
 * passé à PASSED_M de la fin.
 * @param {number[]} alongs
 * @param {number} along
 * @param {number} [total] la longueur du tracé
 */
export function nextPlace(alongs, along, total = Infinity) {
    const i = (alongs || []).findIndex(a => along <= Math.min(a + PASSED_M, total - PASSED_M));
    return i < 0 ? null : { index: i, inM: Math.max(0, alongs[i] - along) };
}

const DIRECTIONS = ['le nord', 'le nord-est', "l'est", 'le sud-est', 'le sud', 'le sud-ouest', "l'ouest", 'le nord-ouest'];

/** Direction de `from` vers `to`, en mots (« l'est », « le nord-ouest »). */
export function directionWord(from, to) {
    const dx = (to[1] - from[1]) * mPerDegLon(from[0]);
    const dy = (to[0] - from[0]) * M_PER_DEG_LAT;
    const deg = (Math.atan2(dx, dy) * 180 / Math.PI + 360) % 360; // 0 = nord, 90 = est
    return DIRECTIONS[Math.round(deg / 45) % 8];
}

/** Distance lisible : « 650 m » (à 10 m près), « 11,6 km », « 125 km ». */
export function formatDistance(m) {
    if (!Number.isFinite(m) || m < 0) m = 0;
    if (m < 1000) return `${Math.round(m / 10) * 10} m`;
    const km = m / 1000;
    return `${(km < 100 ? km.toFixed(1) : String(Math.round(km))).replace('.', ',')} km`;
}

/**
 * Suivi d'une marche sur un tracé : état gardé d'une position à l'autre.
 * @param {number[][]} track
 * @param {number[][]} places points des lieux, dans l'ordre du circuit
 * @param {object} [opts]
 * @param {boolean} [opts.guideToStart] avant le départ, le viser ; rejoint
 *   loin de lui, « Commencer ici » (startHere) fait partir de là
 */
export function createWalkTracker(track, places, { guideToStart = false } = {}) {
    let prep = prepareTrack(track);
    if (!prep) return null;
    let alongs = placesAlong(places, prep);
    let order = alongs.map((_, i) => i); // lieu du tableau → lieu du circuit
    const start = prep.pts[0];
    const loop = metersBetween(prep.pts[0], prep.pts[prep.pts.length - 1]) <= LOOP_M;
    let along = null;   // progression retenue (gelée hors du tracé)
    let joinedAt = 0;   // où la marche a commencé : on compte depuis là
    let off = false;
    let passed = 0;     // lieux déjà dépassés : on ne les « dé-passe » pas en tournant autour
    let here = null;    // sur le tracé loin du départ, pas encore commencé
    let early = guideToStart; // le sens de la marche n'est pas encore sûr
    let turn = null;    // on marche à l'envers : { m, from, jumped, ask }
    let refused = false; // « Non » : la question ne revient pas
    let reversed = false;
    let lastPos = null;
    let matcher = null; // la place le long du tracé, une fois parti

    // La marche est à `a` : on repart de là.
    function placeAt(a, pos = lastPos) {
        along = a;
        matcher = createMatcher(prep, a, pos);
    }

    // Où est `p` dans la suite de la marche. Un grand recul d'un coup n'est pas
    // suivi : la progression reste où elle était (l'arrivée d'une boucle dépassée,
    // sur le début du tracé).
    function locate(p) {
        const hit = matcher.look(p);
        return hit.along >= along - BACKTRACK_M ? hit : { ...hit, along };
    }

    // Ce qu'il aurait fallu marcher pour être en `p`, dans chaque sens. Tous les
    // segments proches comptent, pas les passages : au bout d'une impasse,
    // l'aller et le retour se suivent et n'en font qu'un.
    function bothWays(p) {
        let ahead = Infinity, back = Infinity;
        const cands = projectAll(p, prep);
        const near = Math.min(...cands.map((c) => c.distM)) + SAME_WAY_M;
        for (const { along: a, distM } of cands) {
            if (distM > near) continue;
            if (loop) {
                ahead = Math.min(ahead, a);
                back = Math.min(back, prep.total - a);
            } else if (a >= joinedAt) ahead = Math.min(ahead, a - joinedAt);
            else back = Math.min(back, joinedAt - a);
        }
        return { ahead, back };
    }

    // Au début de la marche, sur le tracé : va-t-on à l'envers ?
    function watchTurn(p) {
        const { ahead, back } = bothWays(p);
        if (back + SURE_M >= ahead) {
            turn = null;
            if (ahead >= STARTED_M && back > ahead + SURE_M) early = false;
            return;
        }
        turn ??= { from: back, jumped: !!lastPos && metersBetween(lastPos, p) > JUMP_M, ask: false };
        turn.m = back;
        if (turn.jumped && back <= turn.from - TREND_M) {
            // Retrouvé loin, et on se rapproche de l'arrivée : c'était le bon sens.
            turn = null;
            early = false;
        } else if (back >= ASK_REVERSE_M && (!turn.jumped || back >= turn.from + TREND_M)) {
            turn.ask = !refused;
        }
    }

    // La marche commence à `hit` : les lieux d'avant ne comptent pas comme
    // passés, le prochain est le premier après ce point.
    function begin(hit) {
        joinedAt = hit.along;
        placeAt(hit.along, hit.point);
        const first = nextPlace(alongs, hit.along, prep.total);
        passed = first ? first.index : alongs.length;
        here = null;
    }

    // Une boucle commencée ailleurs qu'à son départ : le tracé repart de ce
    // point, fait le tour et y revient ; les lieux suivent, le départ officiel
    // (premier et dernier lieu de la boucle) une seule fois.
    function rotate(hit) {
        const { pts, total } = prep;
        const gap = metersBetween(pts[pts.length - 1], pts[0]);
        const rotated = [hit.point, ...pts.slice(hit.i + 1), ...pts.slice(0, hit.i + 1), hit.point];
        const shift = (a) => (a >= hit.along ? a - hit.along : a + total - hit.along + gap);
        const n = places.length;
        const loopPlaces = n > 1 && metersBetween(places[0], places[n - 1]) <= LOOP_M;
        const kept = alongs
            .map((a, i) => ({ a: shift(a), i }))
            .filter(({ i }) => !(loopPlaces && i === n - 1))
            .sort((x, y) => x.a - y.a);
        prep = prepareTrack(rotated);
        alongs = kept.map(k => k.a);
        order = kept.map(k => k.i);
        joinedAt = 0;
        placeAt(0, hit.point);
        passed = 0;
        here = null;
    }

    return {
        get total() { return prep.total; },
        /** La progression le long du tracé (m), null avant le départ. */
        get along() { return along; },
        /**
         * Le parcours tel qu'on le fait (une boucle commencée ailleurs a tourné),
         * pour « Passage bloqué » (blocked-way.js).
         * @returns {{prep: object, stops: Array<{index: number, along: number}>}}
         */
        course() {
            return { prep, stops: alongs.map((a, i) => ({ index: order[i], along: a })) };
        },
        /** Où est `p` le long du tracé (m), dans la suite de la marche. */
        alongOf(p) { return along == null ? locateOnTrack(p, prep).along : locate(p).along; },
        /** Le circuit rejoint plus loin, au bout d'un détour : les lieux d'avant sont passés. */
        resumeAt(a) {
            placeAt(a);
            off = false;
            early = false;
            turn = null;
        },
        /** Le circuit se fait dans l'autre sens. */
        get reversed() { return reversed; },
        /**
         * « Oui, dans ce sens » : le tracé et ses lieux se retournent, ce qui est
         * déjà marché à l'envers compte.
         * @returns {boolean} faux si l'on ne marche pas à l'envers
         */
        reverse() {
            if (!turn) return false;
            const { total } = prep;
            const list = [...order].reverse();
            // Une boucle dont le départ n'est pas répété à la fin : il reste premier.
            const startsHere = loop && alongs[0] <= START_NEAR_M;
            const endsHere = alongs[alongs.length - 1] >= total - START_NEAR_M;
            if (startsHere && !endsHere) list.unshift(list.pop());
            prep = prepareTrack([...prep.pts].reverse());
            order = list;
            alongs = placesAlong(list.map((i) => places[i]), prep);
            joinedAt = loop ? 0 : total - joinedAt;
            placeAt(joinedAt + turn.m);
            const first = nextPlace(alongs, along, total);
            passed = first ? first.index : alongs.length;
            turn = null;
            reversed = !reversed;
            return true;
        },
        /** « Non » : la progression attend qu'on revienne, sans reposer la question. */
        keepWay() {
            refused = true;
            if (turn) turn.ask = false;
        },
        /**
         * « Commencer ici » : la marche part du dernier point du tracé où l'on
         * était, loin du départ.
         * @returns {boolean} faux s'il n'y a pas de tel point
         */
        startHere() {
            if (!here) return false;
            if (loop) rotate(here);
            else begin(here);
            return true;
        },
        /**
         * @returns {{done: number, left: number, share: number, off: boolean,
         *   offM: number, nearest: number[], direction: string,
         *   next: {index: number, inM: number}|null,
         *   toStart: {m: number, direction: string, point: number[]}|null,
         *   canStartHere: boolean, backwards: boolean, askReverse: boolean}}
         *   `backwards` : on marche à l'envers, la progression attend
         */
        update(p) {
            const hit = along == null ? locateOnTrack(p, prep) : locate(p);
            off = off ? hit.distM > OFF_TRACK_BACK_M : hit.distM > OFF_TRACK_M;
            if (!off) {
                if (along != null) {
                    if (early) watchTurn(p);
                    if (!turn) {
                        along = hit.along;
                        matcher.step(p);
                    }
                } else if (!guideToStart) placeAt(hit.along, p);
                else if (hit.along <= START_NEAR_M) begin(hit);
                else here = hit; // loin du départ : on le vise toujours
            } else if (along == null) {
                here = null;
            }
            lastPos = p;
            const done = along == null ? 0 : along - joinedAt;
            const length = prep.total - joinedAt;
            let next = along == null ? null : nextPlace(alongs, along, prep.total);
            if (next && next.index < passed) next = { index: passed, inM: Math.max(0, alongs[passed] - along) };
            if (next) passed = next.index;
            else if (along != null) passed = alongs.length;
            // Pas encore commencé : le départ, à vol d'oiseau (06/12/2026).
            const toStart = guideToStart && along == null
                ? { m: metersBetween(p, start), direction: directionWord(p, start), point: start }
                : null;
            return {
                done,
                left: Math.max(0, prep.total - (along ?? joinedAt)),
                share: length > 0 ? Math.max(0, done) / length : 0,
                off,
                offM: hit.distM,
                nearest: hit.point,
                direction: directionWord(p, hit.point),
                next: passed >= alongs.length || !next ? null : { index: order[next.index], inM: next.inM },
                toStart,
                canStartHere: !!here,
                backwards: !!turn,
                askReverse: !!turn?.ask,
            };
        },
    };
}
