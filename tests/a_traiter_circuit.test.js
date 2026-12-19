// a_traiter_circuit.test.js — « Ajouter ici » et « Ne pas ajouter » (« Saisie
// sur le terrain », PR C2, 19/12/2026) : la place dans le circuit, l'écriture du
// circuit et l'oubli du circuit par le lieu.

import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    state: { loadedFeatures: [], activeCircuitId: null, editingMode: false },
    circuits: {},
    persisted: [],
    updates: [],
    loaded: [],
}));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/circuit-lookup.js', () => ({ findCircuitById: (id) => h.circuits[id] || null }));
vi.mock('../src/circuit.js', () => ({
    ensureCircuitTrace: async (c) => c.realTrack || null,
    loadCircuitById: async (id) => { h.loaded.push(id); },
}));
vi.mock('../src/circuit-store.js', () => ({ persistCircuit: async (c) => { h.persisted.push(c); return c; } }));
vi.mock('../src/data.js', () => ({ updatePoiData: async (...a) => { h.updates.push(a); } }));

const { planJoin, joinCircuit, forgetJoin } = await import('../src/a-traiter-circuit.js');

// Le long de l'équateur, vers l'est : 0,001° ≈ 111 m.
const lon = (m) => m / 111320;
const poi = (id, m, name = `Lieu ${id}`) => ({
    properties: { HW_ID: id, 'Nom du site FR': name },
    geometry: { type: 'Point', coordinates: [lon(m), 0] },
});
const nouveau = poi('N', 450, 'Ferme');
const place = (mark) => ({ id: 'N', feature: nouveau, mark: { circuitId: 'c1', circuit: 'Boucle', nextStep: null, ...mark } });

beforeEach(() => {
    h.state.loadedFeatures = [poi('A', 0), poi('B', 300, 'Chapelle'), poi('C', 600, 'Château'), poi('D', 1000), nouveau];
    h.state.activeCircuitId = null;
    h.circuits = { c1: { id: 'c1', name: 'Boucle', poiIds: ['A', 'B', 'C', 'D'], realTrack: [[0, 0], [0, lon(1000)]] } };
    h.persisted = [];
    h.updates = [];
    h.loaded = [];
});

describe('planJoin', () => {
    it('entre les deux étapes qui l\'entourent, nommées et numérotées', async () => {
        const plan = await planJoin(place());
        expect(plan).toMatchObject({
            status: 'ok', index: 2, far: false, how: 'track',
            before: { n: 2, name: 'Chapelle' }, after: { n: 3, name: 'Château' },
        });
    });

    it('le circuit disparu ; le lieu déjà dedans', async () => {
        expect(await planJoin(place({ circuitId: 'zz' }))).toEqual({ status: 'missing' });
        h.circuits.c1.poiIds = ['A', 'N', 'B'];
        expect((await planJoin(place())).status).toBe('already');
    });
});

describe('joinCircuit', () => {
    it('le circuit enregistré avec la nouvelle étape ; le lieu oublie son circuit', async () => {
        const plan = await planJoin(place());
        await joinCircuit(place(), plan);
        expect(h.persisted).toHaveLength(1);
        expect(h.persisted[0].poiIds).toEqual(['A', 'B', 'N', 'C', 'D']);
        expect(h.persisted[0].realTrack).toEqual(h.circuits.c1.realTrack); // le tracé gardé
        expect(h.updates).toEqual([
            ['N', 'terrainCircuitId', null], ['N', 'terrainCircuit', null], ['N', 'terrainNextStep', null],
        ]);
        expect(h.loaded).toEqual([]);
    });

    it('le circuit affiché sur la carte se redessine', async () => {
        h.state.activeCircuitId = 'c1';
        await joinCircuit(place(), await planJoin(place()));
        expect(h.loaded).toEqual(['c1']);
    });
});

describe('forgetJoin', () => {
    it('seules les clés du circuit, à null', async () => {
        await forgetJoin(place());
        expect(h.updates.map(u => u[1])).toEqual(['terrainCircuitId', 'terrainCircuit', 'terrainNextStep']);
        expect(h.persisted).toEqual([]);
    });
});
