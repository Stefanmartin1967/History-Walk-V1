// compose-trace.js — le tracé du circuit qu'on prépare sur le téléphone (« Mon
// circuit », mobile-map.js).
//
// Chantier « Créer un circuit sur le téléphone », PR 2 (24/12/2026).
//
// brouter.de, tout le circuit en une demande (routeWholeCircuit). « Chemins »
// d'abord ; « Direct » ne se calcule que si on le demande, puis on passe de l'un
// à l'autre sans attendre. Les deux restent en mémoire tant que les étapes ne
// changent pas ; elles ne sont pas gardées une fois Heripia fermée.
//
// Un circuit enregistré qu'on modifie (PR 3) apporte son tracé (seedTrace) : tant
// que ses étapes ne changent pas, il n'y a rien à recalculer.
//
// Un seul calcul à la fois. Il continue si la carte se ferme (une fiche, le
// Menu) ; « Annuler » l'arrête.

import { state } from './state.js';
import { getPoiId, getRealDistance } from './utils.js';
import { routeWholeCircuit, resolveEngine, normalizeRouting } from './circuit-routing.js';

const LONG_MS = 10000; // au-delà, l'attente change de mots

let _key = '';          // les étapes de ces tracés
let _routes = {};       // { chemins?, direct?, saved? }
let _variant = 'chemins'; // celui qu'on regarde
let _failed = {};       // { [variante]: motif de l'échec }
let _pending = null;    // { variant, controller, long }

/** Les lieux à parcourir : une boucle finit par son départ, comme sur PC. */
export function walkedSteps(steps, loop) {
    return loop && steps.length > 1 ? [...steps, steps[0]] : steps;
}

const keyOf = (walked) => [state.currentMapId, ...walked.map(getPoiId)].join('|');

// Le motif d'un échec, tel que l'écran le dit.
function failureOf(e) {
    if (e?.kind === 'busy' || e?.kind === 'refused') return e.kind;
    return navigator.onLine === false ? 'offline' : 'silent';
}

/**
 * Où en est le tracé de ces étapes.
 * @param {object[]} walked walkedSteps
 * @returns {{
 *   status: 'none'|'stale'|'wait'|'error'|'done',
 *   variant: 'chemins'|'direct'|'rues'|'saved',
 *   route: object|null,
 *   km: {chemins?: number, direct?: number, rues?: number},
 *   pending: string|null, long: boolean,
 *   failed: {chemins?: string, direct?: string, rues?: string},
 * }} status 'stale' : les étapes ont changé depuis le tracé ; km en mètres
 */
export function traceStatus(walked) {
    const base = { variant: _variant, route: null, km: {}, pending: null, long: false, failed: {} };
    const traced = Object.keys(_routes).length > 0;
    if (walked.length < 2 || keyOf(walked) !== _key) return { ...base, status: traced ? 'stale' : 'none' };
    const km = Object.fromEntries(Object.entries(_routes).map(([v, r]) => [v, getRealDistance(r)]));
    const status = traced ? 'done' : _pending ? 'wait' : _failed[_variant] ? 'error' : 'none';
    return {
        ...base, status, km,
        route: _routes[_variant] || null,
        pending: _pending?.variant || null,
        long: !!_pending?.long,
        failed: _failed,
    };
}

/**
 * Montre une variante, en la calculant si besoin. En attendant, l'autre reste.
 * @param {object[]} walked
 * @param {'chemins'|'direct'|'rues'} variant
 * @param {() => void} onChange l'attente dure, le tracé est là, ou il a échoué
 * @param {{routing?: object, waypoints?: object}} [from] réglages et points de
 *   passage du circuit qu'on modifie
 */
export async function showTrace(walked, variant, onChange, { routing: base, waypoints = {} } = {}) {
    const key = keyOf(walked);
    if (key !== _key) {
        clearTrace();
        _key = key;
    }
    if (_routes[variant] || !Object.keys(_routes).length) _variant = variant;
    if (_routes[variant]) {
        if (_pending) _pending.show = false; // on a changé d'avis : il se calcule sans s'imposer
        onChange();
        return;
    }
    if (_pending?.variant === variant) {
        _pending.show = true;
        return;
    }
    cancelTrace();
    const run = { variant, controller: new AbortController(), long: false, show: true };
    _pending = run;
    delete _failed[variant];
    onChange();
    const slow = setTimeout(() => {
        if (_pending !== run) return;
        run.long = true;
        onChange();
    }, LONG_MS);
    try {
        // Jamais le BRouter de ce PC : on est sur un téléphone.
        const engine = await resolveEngine({ local: false });
        const routing = normalizeRouting({ ...base, variant });
        const result = await routeWholeCircuit(walked, waypoints, {
            routing, base: engine.base, signal: run.controller.signal,
        });
        if (_pending !== run) return;
        _routes[variant] = { ...result, routing: { ...routing, engine: engine.key } };
        if (run.show) _variant = variant;
    } catch (e) {
        if (_pending !== run) return;
        console.warn('[MonCircuit] tracé impossible :', e);
        _failed[variant] = failureOf(e);
    } finally {
        clearTimeout(slow);
    }
    _pending = null;
    onChange();
}

/**
 * Le tracé d'un circuit enregistré, pour ses étapes telles qu'enregistrées.
 * 'saved' : fait on ne sait comment (importé, ou d'avant Chemins et Direct).
 * @param {object} circuit
 */
export function seedTrace(circuit) {
    clearTrace();
    if (!(circuit?.realTrack?.length > 1)) return;
    _key = [state.currentMapId, ...circuit.poiIds].join('|');
    _variant = circuit.routing?.variant ? normalizeRouting(circuit.routing).variant : 'saved';
    _routes = {
        [_variant]: {
            realTrack: circuit.realTrack, ascend: circuit.ascend, routing: circuit.routing, failedSegments: [],
        },
    };
}

/** « Annuler », ou les étapes ont changé pendant le calcul. */
export function cancelTrace() {
    const run = _pending;
    _pending = null;
    run?.controller.abort();
}

/** Arrête un calcul dont les étapes ne sont plus celles-ci. */
export function dropOutdatedTrace(walked) {
    if (_pending && keyOf(walked) !== _key) cancelTrace();
}

/** Circuit enregistré ou abandonné. */
export function clearTrace() {
    cancelTrace();
    _key = '';
    _routes = {};
    _failed = {};
    _variant = 'chemins';
}
