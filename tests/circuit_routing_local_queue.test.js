// @vitest-environment jsdom
// BRouter de ce PC : trois demandes à la fois, et une demande abandonnée est
// refaite — src/circuit-routing.js, 28/12/2026. fetch mocké : aucun appel réseau.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { routeCircuit, LOCAL_BROUTER_URL, PUBLIC_BROUTER_URL } from '../src/circuit-routing.js';

const poi = (i) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [10 + i / 10, 33.8] } });
const FEATURES = Array.from({ length: 9 }, (_, i) => poi(i));
const route = (url) => ({
    ok: true,
    json: async () => ({ features: [{
        properties: { 'track-length': '1000' },
        geometry: { coordinates: new URL(url).searchParams.get('lonlats').split('|').map(p => p.split(',').map(Number)) },
    }] }),
});
const KILLED = { ok: false, status: 400, text: async () => 'operation killed by thread-priority-watchdog after 0 seconds' };

// fetch lent qui note le nombre de demandes en cours.
function slowFetch(answer) {
    const seen = { now: 0, max: 0 };
    globalThis.fetch = vi.fn(async (url) => {
        seen.max = Math.max(seen.max, ++seen.now);
        await new Promise(r => setTimeout(r, 5));
        seen.now--;
        return answer(url);
    });
    return seen;
}

describe('BRouter de ce PC : file d’attente', () => {
    afterEach(() => { vi.restoreAllMocks(); });

    it('deux variantes ensemble : jamais plus de trois demandes à la fois, tout aboutit', async () => {
        const seen = slowFetch(route);
        const [a, b] = await Promise.all([
            routeCircuit(FEATURES, {}, { base: LOCAL_BROUTER_URL }),
            routeCircuit(FEATURES, {}, { base: LOCAL_BROUTER_URL, routing: { variant: 'chemins', force: 1 } }),
        ]);
        expect(seen.max).toBe(3);
        expect(fetch).toHaveBeenCalledTimes(16);
        expect([...a.failedSegments, ...b.failedSegments]).toEqual([]);
    });

    it('une demande abandonnée par BRouter est refaite', async () => {
        let first = true;
        slowFetch((url) => { if (first) { first = false; return KILLED; } return route(url); });
        const r = await routeCircuit(FEATURES.slice(0, 3), {}, { base: LOCAL_BROUTER_URL });
        expect(r.failedSegments).toEqual([]);
        expect(fetch).toHaveBeenCalledTimes(3);
    });

    it('annulé : les demandes en attente ne partent pas, et la file se libère', async () => {
        slowFetch(route);
        const ctl = new AbortController();
        const p = routeCircuit(FEATURES, {}, { base: LOCAL_BROUTER_URL, signal: ctl.signal });
        ctl.abort();
        const r = await p;
        expect(r.failedSegments).toEqual([3, 4, 5, 6, 7]); // les trois déjà parties aboutissent
        expect(fetch.mock.calls.length).toBeLessThanOrEqual(3);
        const again = await routeCircuit(FEATURES, {}, { base: LOCAL_BROUTER_URL });
        expect(again.failedSegments).toEqual([]);
    });

    it('brouter.de garde son propre rythme', async () => {
        const seen = slowFetch(route);
        await routeCircuit(FEATURES, {}, { base: PUBLIC_BROUTER_URL });
        expect(seen.max).toBe(8);
    });
});
