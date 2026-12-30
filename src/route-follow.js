// route-follow.js — Le tracé suit les étapes d'un circuit qu'on crée ou modifie (PC).
//
// Demande de Stefan (30/12/2026) : ajouter ou retirer une étape remettait tout le
// circuit à vol d'oiseau, jusqu'à « Retracer ». Les passages inchangés restent
// maintenant en place, les autres se calculent tout seuls. Le résultat est
// PROVISOIRE (state.routePreview) : rien n'est enregistré avant « Enregistrer »
// (ui-circuit-routing.js), et abandonner les changements rend le tracé d'avant.
//
// On repart toujours du tracé enregistré, plus les passages déjà calculés depuis :
// retirer un lieu qu'on vient d'ajouter rend le passage d'origine, sans demande.
// Circuit neuf : pas de tracé enregistré, tout vient des passages calculés.
import { state } from './state.js';
import { routeFor, routeChangedSegments, planChangedSegments, rememberSegments, ascendAlong, resolveEngine, forgetEngine, LOCAL_BROUTER_URL } from './circuit-routing.js';

// brouter.de refuse les rafales : on attend que les clics s'arrêtent.
export const FOLLOW_DELAY_MS = 1000;

let job = null;           // { ask, id, timer, abort }
let routed = new Map();   // passages calculés depuis le début de la modification
let routedFor = '';       // … avec cette variante

const idOf = (ask) => JSON.stringify([ask.circuitId, ask.key, ask.anchors]);

function show(ask, preview) {
    state.routePreview = { key: ask.key, routing: ask.routing, ...preview };
    ask.onChange();
}

function cancelJob() {
    if (!job) return;
    clearTimeout(job.timer);
    job.abort.abort();
    job = null;
}

/** Le tracé provisoire s'efface ; les passages calculés restent, pour la reprise. */
export function pauseFollowing() {
    cancelJob();
    state.routePreview = null;
}

/** Plus rien à suivre : circuit enregistré, fermé, ou étapes d'origine. */
export function stopFollowing() {
    pauseFollowing();
    routed = new Map();
}

/**
 * Les étapes ne sont plus celles du tracé enregistré : calcule les passages qui
 * manquent. Sans effet si ce calcul est déjà fait ou en cours.
 * @param {{circuitId: string, key: string, anchors: number[][], features: Object[], ids: string[],
 *   prev: Object|null, routing: Object, waypointsBySeg: Object, local: boolean,
 *   onChange: () => void}} ask
 *   prev : le tracé enregistré (cf. routeChangedSegments) ; null pour un circuit neuf.
 */
export function followSteps(ask) {
    if (job && job.id === idOf(ask)) return;
    start(ask, FOLLOW_DELAY_MS);
}

/** « Réessayer », et retour du réseau : reprend un calcul qui a échoué. */
export function retryFollowing() {
    if (job && state.routePreview?.status === 'error') start(job.ask, 0);
}

function start(ask, delay) {
    cancelJob();
    const variant = JSON.stringify(ask.routing);
    if (variant !== routedFor) { routed = new Map(); routedFor = variant; }
    const me = { ask, id: idOf(ask), abort: new AbortController(), timer: null };
    job = me;
    const plan = planChangedSegments(ask.features, ask.ids, ask.prev, { waypointsBySeg: ask.waypointsBySeg, routed });
    const segments = plan.map((seg, i) => seg || straight(ask.anchors[i], ask.anchors[i + 1]));
    me.timer = setTimeout(() => compute(me, segments), plan.every(Boolean) ? 0 : delay);
    show(ask, { status: 'busy', segments });
}

function straight([lon1, lat1], [lon2, lat2]) {
    return { ok: false, coords: [[lat1, lon1], [lat2, lon2]], distanceKm: 0, durationMin: 0, ascend: null };
}

async function compute(me, segments) {
    const { ask } = me;
    let engine = null;
    try {
        engine = await resolveEngine({ local: ask.local });
        if (job !== me) return;
        const opts = {
            routing: ask.routing, base: engine.base, waypointsBySeg: ask.waypointsBySeg,
            signal: me.abort.signal, routed,
        };
        // Tout à calculer par brouter.de (brouillon rouvert) : une seule demande, il
        // refuse les rafales. Sinon, les passages qui manquent.
        const whole = segments.length > 1 && segments.every(s => !s.ok) && engine.base !== LOCAL_BROUTER_URL;
        const result = whole
            ? await routeFor(ask.features, ask.waypointsBySeg, opts)
            : await routeChangedSegments(ask.features, ask.ids, ask.prev, opts);
        if (job !== me) return;
        if (whole) rememberSegments(routed, ask.features, ask.waypointsBySeg, result.segments);
        // Un passage gardé n'a pas d'altitude : le D+ se relit le long du tracé.
        if (result.ascend == null && !result.failedSegments.length) {
            result.ascend = await ascendAlong(result, { base: engine.base, signal: me.abort.signal });
            if (job !== me) return;
        }
        show(ask, { status: 'ready', segments: result.segments, result, engine });
    } catch (e) {
        if (job !== me) return; // d'autres étapes entre-temps, ou circuit fermé
        console.warn('[routing] tracé provisoire :', e);
        if (engine?.base === LOCAL_BROUTER_URL) forgetEngine(); // « Réessayer » le cherche à nouveau
        // Les passages calculés avant l'échec restent acquis.
        const plan = planChangedSegments(ask.features, ask.ids, ask.prev, { waypointsBySeg: ask.waypointsBySeg, routed });
        show(ask, { status: 'error', segments: segments.map((s, i) => plan[i] || s), message: e?.message || '' });
    }
}
