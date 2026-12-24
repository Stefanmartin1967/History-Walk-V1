// @vitest-environment jsdom
// Tout le circuit en une seule demande à BRouter (routeWholeCircuit) —
// src/circuit-routing.js, 23/12/2026. fetch mocké : aucun appel réseau.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { routeWholeCircuit, routeFor, routeChangedSegments, LOCAL_BROUTER_URL, PUBLIC_BROUTER_URL } from '../src/circuit-routing.js';

const poi = (lon, lat) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [lon, lat] } });
const FEATURES = [poi(10.1, 33.8), poi(10.2, 33.8), poi(10.3, 33.8), poi(10.4, 33.8)];

const lonlatsOf = (url) => new URL(url).searchParams.get('lonlats').split('|').map(p => p.split(',').map(Number));
// Tracé qui passe par les points demandés.
const route = (url) => ({
    ok: true,
    json: async () => ({
        features: [{
            properties: { 'track-length': '30000', 'total-time': '3600', 'filtered ascend': '42' },
            geometry: { coordinates: lonlatsOf(url) },
        }],
    }),
});
const refusal = (status, body) => ({ ok: false, status, text: async () => body });
const NO_WAY = refusal(400, 'target island detected for section 1');

/** Lance le calcul et fait passer toutes les attentes. */
async function run(promise) {
    const settled = promise.then(value => ({ value }), error => ({ error }));
    await vi.runAllTimersAsync();
    return settled;
}

describe('routeWholeCircuit', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it('une seule demande pour tout le circuit, totaux de BRouter, un segment par passage', async () => {
        globalThis.fetch = vi.fn(async (url) => route(url));
        const { value } = await run(routeWholeCircuit(FEATURES));
        expect(fetch).toHaveBeenCalledTimes(1);
        expect(lonlatsOf(fetch.mock.calls[0][0])).toHaveLength(4);
        expect(value.distanceKm).toBe(30);
        expect(value.ascend).toBe(42);
        expect(value.failedSegments).toEqual([]);
        expect(value.segments).toHaveLength(3);
        expect(value.segments[1].coords).toEqual([[33.8, 10.2], [33.8, 10.3]]);
    });

    it('annulé pendant une attente : plus aucune demande', async () => {
        globalThis.fetch = vi.fn(async () => refusal(429, 'Please, retry later!'));
        const controller = new AbortController();
        const settled = routeWholeCircuit(FEATURES, {}, { signal: controller.signal }).catch((e) => e);
        await vi.advanceTimersByTimeAsync(1000);
        controller.abort();
        await vi.runAllTimersAsync();
        expect((await settled).kind).toBe('aborted');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('annulé pendant la demande : elle s\'arrête', async () => {
        globalThis.fetch = vi.fn((_url, { signal }) => new Promise((_r, reject) => {
            signal.addEventListener('abort', () => reject(Object.assign(new Error('x'), { name: 'AbortError' })));
        }));
        const controller = new AbortController();
        const settled = routeWholeCircuit(FEATURES, {}, { signal: controller.signal }).catch((e) => e);
        await vi.advanceTimersByTimeAsync(10);
        controller.abort();
        expect((await settled).kind).toBe('aborted');
    });

    it('un drapeau glissé, pas encore enregistré, prime sur le lieu', async () => {
        globalThis.fetch = vi.fn(async (url) => route(url));
        const { value } = await run(routeWholeCircuit(FEATURES, {}, { anchorOverrides: { 1: [10.21, 33.81] } }));
        expect(lonlatsOf(fetch.mock.calls[0][0])[1]).toEqual([10.21, 33.81]);
        expect(value.segments[0].coords.at(-1)).toEqual([33.81, 10.21]);
    });

    it('les points de passage sont à leur place dans la demande', async () => {
        globalThis.fetch = vi.fn(async (url) => route(url));
        await run(routeWholeCircuit(FEATURES, { 1: [{ lat: 33.9, lng: 10.25 }] }));
        expect(lonlatsOf(fetch.mock.calls[0][0]).map(p => p[0])).toEqual([10.1, 10.2, 10.25, 10.3, 10.4]);
    });

    it.each([
        ['retry later', refusal(403, 'Please, retry later!')],
        ['calcul arrêté', refusal(400, 'operation killed by thread-priority-watchdog after 0 seconds')],
        ['503', refusal(503, '')],
    ])('refus passager (%s) : redemande, sans ligne droite', async (_, refused) => {
        globalThis.fetch = vi.fn().mockResolvedValueOnce(refused).mockImplementation(async (url) => route(url));
        const { value } = await run(routeWholeCircuit(FEATURES));
        expect(fetch).toHaveBeenCalledTimes(2);
        expect(value.failedSegments).toEqual([]);
    });

    it('saturé pour de bon : erreur « busy », pas de reprise par passage', async () => {
        globalThis.fetch = vi.fn(async () => refusal(403, 'Please, retry later!'));
        const { error } = await run(routeWholeCircuit(FEATURES));
        expect(error.kind).toBe('busy');
        expect(fetch).toHaveBeenCalledTimes(4);
    });

    it('réseau coupé : erreur « network »', async () => {
        globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
        const { error } = await run(routeWholeCircuit(FEATURES));
        expect(error.kind).toBe('network');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    // Le passage 10.2 → 10.3 n'a pas de chemin.
    const blocked = (url) => {
        const lons = lonlatsOf(url).map(p => p[0]);
        return lons.includes(10.2) && lons.includes(10.3);
    };

    it('un passage impossible : repris un par un, lui seul en ligne droite', async () => {
        let inFlight = 0, most = 0;
        globalThis.fetch = vi.fn(async (url) => {
            most = Math.max(most, ++inFlight);
            await new Promise(r => setTimeout(r, 500));
            inFlight--;
            return blocked(url) ? NO_WAY : route(url);
        });
        const onProgress = vi.fn();
        const { value } = await run(routeWholeCircuit(FEATURES, {}, { onProgress }));
        expect(fetch).toHaveBeenCalledTimes(4); // le tout, puis 3 passages
        expect(most).toBe(1);
        expect(value.failedSegments).toEqual([1]);
        expect(onProgress).toHaveBeenLastCalledWith(3, 3);
    });

    it('réseau perdu pendant la reprise : erreur, pas de lignes droites', async () => {
        globalThis.fetch = vi.fn().mockResolvedValueOnce(NO_WAY).mockRejectedValue(new TypeError('Failed to fetch'));
        const { error } = await run(routeWholeCircuit(FEATURES, {}, { base: LOCAL_BROUTER_URL }));
        expect(error.kind).toBe('network');
    });

    it('aucun passage possible : erreur « refused »', async () => {
        globalThis.fetch = vi.fn(async () => NO_WAY);
        const { error } = await run(routeWholeCircuit(FEATURES));
        expect(error.kind).toBe('refused');
    });

    it('« éviter de repasser » : passage par passage, comme avant', async () => {
        globalThis.fetch = vi.fn(async (url) => route(url));
        await run(routeWholeCircuit(FEATURES, {}, { routing: { variant: 'chemins', avoid: true } }));
        expect(fetch).toHaveBeenCalledTimes(3);
    });
});

describe('selon le moteur', () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

    it('routeFor : brouter.de en une demande, BRouter de ce PC passage par passage', async () => {
        globalThis.fetch = vi.fn(async (url) => route(url));
        await run(routeFor(FEATURES, {}, { base: PUBLIC_BROUTER_URL }));
        expect(fetch).toHaveBeenCalledTimes(1);
        fetch.mockClear();
        await run(routeFor(FEATURES, {}, { base: LOCAL_BROUTER_URL }));
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    const IDS = ['a', 'b', 'c', 'd'];

    it('re-tracé partiel sur brouter.de : un passage après l’autre', async () => {
        let inFlight = 0, most = 0;
        globalThis.fetch = vi.fn(async (url) => {
            most = Math.max(most, ++inFlight);
            await new Promise(r => setTimeout(r, 500));
            inFlight--;
            return route(url);
        });
        const { value } = await run(routeChangedSegments(FEATURES, IDS, null, { base: PUBLIC_BROUTER_URL }));
        expect(value.reroutedCount).toBe(3);
        expect(most).toBe(1);
    });

    it('re-tracé partiel, brouter.de saturé : erreur, l’ancien tracé reste', async () => {
        globalThis.fetch = vi.fn(async () => refusal(403, 'Please, retry later!'));
        const { error } = await run(routeChangedSegments(FEATURES, IDS, null, { base: PUBLIC_BROUTER_URL }));
        expect(error.kind).toBe('busy');
    });
});
