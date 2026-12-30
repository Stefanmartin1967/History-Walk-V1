// @vitest-environment jsdom
// Le tracé suit les étapes d'un circuit qu'on modifie (src/route-follow.js),
// demande de Stefan (30/12/2026). Provisoire : rien n'est enregistré ici.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { state } from '../src/state.js';
import { buildRealTrack } from '../src/circuit-routing.js';
import { followSteps, pauseFollowing, stopFollowing, retryFollowing, FOLLOW_DELAY_MS } from '../src/route-follow.js';
import { routePreview } from '../src/route-preview.js';

const poi = (id, lon) => ({ geometry: { coordinates: [lon, 33.8] }, properties: { HW_ID: id } });
const P = { a: poi('a', 10.00), b: poi('b', 10.01), c: poi('c', 10.02), x: poi('x', 10.015), y: poi('y', 10.017) };
const saved = (l1, l2) => ({ coords: [[33.8, l1], [33.803, (l1 + l2) / 2], [33.8, l2]], ok: true, distanceKm: 1.2, ascend: 3 });
const segments = [saved(10.00, 10.01), saved(10.01, 10.02)];
const prev = { ids: ['a', 'b', 'c'], features: [P.a, P.b, P.c], segments, realTrack: buildRealTrack(segments) };

let calls, offline, onChange, stretch;
const meters = (pts) => pts.slice(1).reduce((m, [lon, lat], i) => m + Math.hypot((lon - pts[i][0]) * 111195 * Math.cos(33.8 * Math.PI / 180), (lat - pts[i][1]) * 111195), 0);
function ask(ids, from = prev) {
    const features = [...ids].map(k => P[k]);
    state.currentCircuit = features;
    followSteps({
        circuitId: 'C1', key: [...ids].join('|'), features, ids: [...ids], anchors: features.map(f => f.geometry.coordinates),
        prev: from, routing: { variant: 'direct' }, waypointsBySeg: {}, local: false, onChange,
    });
}
const settle = (ms = FOLLOW_DELAY_MS) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    calls = []; offline = false; stretch = 0; onChange = vi.fn();
    stopFollowing();
    globalThis.fetch = vi.fn().mockImplementation((url) => {
        calls.push(url);
        if (offline) return Promise.reject(new TypeError('Failed to fetch'));
        const coordinates = decodeURIComponent(new URL(url).searchParams.get('lonlats')).split('|').map(s => s.split(',').map(Number));
        return Promise.resolve({ ok: true, json: async () => ({ features: [{
            properties: { 'track-length': String(stretch ? meters(coordinates) * stretch : 900), 'total-time': '600', 'filtered ascend': '1' },
            geometry: { type: 'LineString', coordinates },
        }] }) });
    });
});
afterEach(() => { stopFollowing(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe('route-follow', () => {
    it('lieu ajouté : le passage inchangé reste tout de suite, les deux autres arrivent ensuite', async () => {
        ask('abxc');
        expect(routePreview().status).toBe('busy');
        expect(routePreview().segments.map(s => s.ok)).toEqual([true, false, false]);
        expect(routePreview().segments[0].coords).toEqual(segments[0].coords);
        expect(calls).toHaveLength(0);
        await settle();
        expect(calls).toHaveLength(2);
        expect(routePreview().status).toBe('ready');
        expect(routePreview().result.realTrack.length).toBeGreaterThan(3);
        expect(onChange).toHaveBeenCalledTimes(2);
    });

    it('clics rapprochés : seule la dernière liste est demandée', async () => {
        ask('abxc');
        await settle(FOLLOW_DELAY_MS / 2);
        ask('abxyc');
        await settle();
        expect(calls).toHaveLength(3); // b→x, x→y, y→c
        expect(routePreview().key).toBe('a|b|x|y|c');
    });

    it('un passage déjà calculé ne se redemande pas', async () => {
        ask('abxc');
        await settle();
        ask('abxyc');
        expect(routePreview().segments.map(s => s.ok)).toEqual([true, true, false, false]);
        await settle();
        expect(calls).toHaveLength(4); // + x→y et y→c
        ask('abxc');
        await settle(0);
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(4);
    });

    it('même liste annoncée deux fois : pas de nouveau calcul', async () => {
        ask('abxc'); await settle();
        ask('abxc'); await settle();
        expect(calls).toHaveLength(2);
    });

    it('pas de réseau : une erreur, le passage gardé reste ; « Réessayer » reprend', async () => {
        offline = true;
        ask('abxc');
        await settle(120000);
        expect(routePreview().status).toBe('error');
        expect(routePreview().segments.map(s => s.ok)).toEqual([true, false, false]);
        offline = false;
        retryFollowing();
        await settle(0);
        expect(routePreview().status).toBe('ready');
    });

    it('arrêté pendant le calcul : son résultat ne revient pas', async () => {
        ask('abxc');
        await settle(FOLLOW_DELAY_MS - 1);
        stopFollowing();
        await settle(5000);
        expect(state.routePreview).toBeNull();
        expect(calls).toHaveLength(0);
    });

    it('panneau « Itinéraire » ouvert puis fermé : rien à redemander', async () => {
        ask('abxc'); await settle();
        pauseFollowing();
        expect(state.routePreview).toBeNull();
        ask('abxc'); await settle(0);
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(2);
    });

    it("passage gardé sans altitude : le D+ se relit sur le tracé, vide si BRouter s'en écarte", async () => {
        const from = { ...prev, segments: segments.map(s => ({ ...s, ascend: null })) };
        stretch = 1;
        ask('abxc', from); await settle(5000);
        expect(calls).toHaveLength(3); // b→x, x→c, puis le tracé entier
        expect(routePreview().status).toBe('ready');
        expect(routePreview().result.ascend).toBe(1);

        stopFollowing();
        stretch = 1.2;
        ask('abxc', from); await settle(5000);
        expect(routePreview().status).toBe('ready');
        expect(routePreview().result.ascend).toBeNull();
    });

    it('circuit neuf : chaque lieu ajouté ne demande que son passage', async () => {
        ask('ab', null); await settle();
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(1);
        ask('abc', null);
        expect(routePreview().segments.map(s => s.ok)).toEqual([true, false]);
        await settle();
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(2);
    });

    it('brouillon rouvert : une seule demande à brouter.de, et ses passages resservent', async () => {
        ask('abxc', null); await settle();
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(1);
        ask('abx', null); await settle(5000);
        expect(routePreview().status).toBe('ready');
        expect(calls).toHaveLength(2); // seulement le D+ du tracé raccourci
    });

    it("le tracé provisoire ne vaut que pour sa liste d'étapes", async () => {
        ask('abxc');
        await settle();
        state.currentCircuit = [P.a, P.b];
        expect(routePreview()).toBeNull();
    });
});
