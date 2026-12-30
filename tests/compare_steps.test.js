// @vitest-environment jsdom

// La liste des lieux change, panneau « Itinéraire » ouvert (28/12/2026) : les
// points de passage suivent, et seuls les passages touchés sont recalculés.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ base: 'local', one: null, all: null, toast: null, confirm: null, map: null }));

vi.mock('../src/map.js', async () => {
    const L = (await import('leaflet')).default;
    const div = document.createElement('div');
    document.body.appendChild(div);
    h.map = L.map(div, { center: [33.8, 10.85], zoom: 13 });
    return { map: h.map, trackRenderer: () => undefined };
});
vi.mock('../src/toast.js', () => ({ showToast: (...a) => h.toast(...a) }));
vi.mock('../src/modal.js', () => ({ showConfirm: (...a) => h.confirm(...a) }));
vi.mock('../src/circuit-flags.js', () => ({ getDraggedAnchors: () => ({}) }));
vi.mock('../src/circuit-way-types.js', () => ({ paintZoneWaysLoading: vi.fn() }));
vi.mock('../src/circuit-reference-layer.js', () => ({ importReferenceGpx: vi.fn(), referenceLayers: () => [] }));
vi.mock('../src/circuit-routing.js', async (original) => ({
    ...(await original()),
    resolveEngine: async () => ({ key: h.base, base: h.base }),
    routeFor: (...a) => h.all(...a),
    routeOneSegment: (...a) => h.one(...a),
}));

import { carryPoints, keptPassages } from '../src/compare-steps.js';
import { openRouteCompare, updateCompareSteps, cancelRouteCompare, isComparing } from '../src/circuit-compare.js';
import { assembleRoute } from '../src/circuit-routing.js';
import { state } from '../src/state.js';

// Des lieux sur une ligne ouest-est, à 0,01° l'un de l'autre.
const X = { A: 0, N: 1.5, B: 1, C: 2, D: 3 };
const lngOf = (id) => 10.8 + X[id] / 100;
const place = (id) => ({ type: 'Feature', properties: { HW_ID: id, name: id }, geometry: { type: 'Point', coordinates: [lngOf(id), 33.8] } });
const steps = (ids) => [...ids].map(place);
const pt = (seg, x) => ({ seg, lat: 33.801, lng: 10.8 + x / 100 });
const line = (a, b) => ({ ok: true, coords: [[33.8, lngOf(a)], [33.8, (lngOf(a) + lngOf(b)) / 2], [33.8, lngOf(b)]], distanceKm: 1, ascend: 2, ways: { rue: 1000 }, durationMin: 10 });
const list = (ids, points) => ({ ids: [...ids], points, segments: [...ids].slice(1).map((id, i) => line(ids[i], id)) });
const next = (ids) => ({ ids: [...ids], anchors: steps(ids).map(f => f.geometry.coordinates) });
const at = (points) => points.map(p => [p.seg, Number(((p.lng - 10.8) * 100).toFixed(2))]);

describe('carryPoints', () => {
    const cur = list('ABC', [pt(0, 0.5), pt(1, 1.2), pt(1, 1.8)]);
    it('un lieu ajouté : ses points se partagent avant et après lui', () => {
        expect(at(carryPoints(cur, cur, next('ABNC')))).toEqual([[0, 0.5], [1, 1.2], [2, 1.8]]);
    });
    it('un lieu retiré : le nouveau passage reprend les points des deux', () => {
        expect(at(carryPoints(cur, cur, next('AC')))).toEqual([[0, 0.5], [0, 1.2], [0, 1.8]]);
    });
    it('ajouté puis mis à la fin : sans la liste d\'avant, ses points se perdraient', () => {
        const mid = { ids: [...'ABNC'], points: carryPoints(cur, cur, next('ABNC')) };
        expect(carryPoints(mid, mid, next('ABCN'))).toHaveLength(1);
        expect(at(carryPoints(mid, cur, next('ABCN')))).toEqual([[0, 0.5], [1, 1.2], [1, 1.8]]);
    });
});

describe('keptPassages', () => {
    it('mêmes lieux et mêmes points : gardé ; le reste à calculer', () => {
        const prev = list('ABCD', [pt(1, 1.2)]);
        expect(keptPassages(prev, { ids: [...'ABNCD'], points: [pt(1, 1.2)] })).toEqual([0, -1, -1, 2]);
        expect(keptPassages(prev, { ids: [...'ABCD'], points: [] })).toEqual([0, -1, 2]);
    });
});

describe('le panneau ouvert', () => {
    const tick = () => new Promise(r => setTimeout(r, 0));
    const $ = (sel) => document.querySelector(sel);
    const numbers = () => document.querySelectorAll('.wp-ring--num').length;
    let applied;
    let cancelled;
    const open = async (ids, waypointsBySeg = {}) => {
        applied = vi.fn(async () => {});
        cancelled = vi.fn();
        await openRouteCompare({ features: steps(ids), initial: { variant: 'chemins' }, waypointsBySeg, onApply: applied, onCancel: cancelled });
        await tick();
    };
    const route = (features) => {
        const ids = features.map(f => f.properties.HW_ID);
        return { ...assembleRoute(ids.slice(1).map((id, i) => line(ids[i], id))), whole: h.base !== 'local' };
    };

    beforeEach(() => {
        h.base = 'local';
        h.toast = vi.fn();
        h.confirm = vi.fn(async () => true);
        h.all = vi.fn(async (features) => route(features));
        h.one = vi.fn(async (features, seg) => line(features[seg].properties.HW_ID, features[seg + 1].properties.HW_ID));
    });
    afterEach(() => cancelRouteCompare());

    it('BRouter de ce PC : seuls les passages touchés, pour les deux variantes', async () => {
        await open('ABC', { 0: [{ lat: 33.801, lng: 10.805 }] });
        expect(h.all).toHaveBeenCalledTimes(2);
        updateCompareSteps(steps('ABNC'));
        expect($('[data-act="apply"]').disabled).toBe(true); // pas avant la fin du calcul
        await tick();
        expect(h.all).toHaveBeenCalledTimes(2);
        expect(h.one.mock.calls.map(c => c[1])).toEqual([1, 2, 1, 2]);
        expect(numbers()).toBe(1);
        expect($('.cv-head-sub').textContent).toContain('4 lieux · 3 passages · 1 point');
        $('[data-act="apply"]').click();
        await tick();
        const { result, points } = applied.mock.calls[0][0];
        expect(result.segments).toHaveLength(3);
        expect(result.failedSegments).toEqual([]);
        expect(points.map(p => p.seg)).toEqual([0]);
    });

    it('deux ajouts de suite : le premier calcul, en retard, n\'ouvre pas l\'enregistrement', async () => {
        await open('ABD');
        const late = [];
        h.one = vi.fn((features, seg) => new Promise(r => late.push(() => r(line(features[seg].properties.HW_ID, features[seg + 1].properties.HW_ID)))));
        updateCompareSteps(steps('ABCD'));
        const full = [];
        h.all = vi.fn((features) => new Promise(r => full.push(() => r(route(features)))));
        updateCompareSteps(steps('ABNCD')); // des passages encore en calcul : tout est repris
        late.forEach(done => done());
        await tick();
        expect($('[data-act="apply"]').disabled).toBe(true);
        full.forEach(done => done());
        await tick();
        $('[data-act="apply"]').click();
        await tick();
        expect(applied.mock.calls[0][0].result.segments).toHaveLength(4);
    });

    it('brouter.de : une seule demande, l\'autre variante attend ; pas de point posé sur l\'ancien tracé', async () => {
        h.base = 'https://brouter.de';
        await open('ABC');
        h.all.mockClear();
        updateCompareSteps(steps('ABNC'));
        h.map.fire('click', { latlng: { lat: 33.801, lng: 10.812 } });
        expect(numbers()).toBe(0);
        await tick();
        expect(h.all).toHaveBeenCalledTimes(1);
        expect(h.one).not.toHaveBeenCalled();
        expect($('[data-variant="direct"]').textContent).toContain('Pas à jour');
        h.map.fire('click', { latlng: { lat: 33.801, lng: 10.812 } });
        expect(numbers()).toBe(1);
    });

    it('étape déplacée : un point sans passage est retiré et dit ; remise en place, il revient', async () => {
        await open('ABCD', { 0: [{ lat: 33.801, lng: 10.805 }] });
        updateCompareSteps(steps('ACBD'));
        expect(numbers()).toBe(0);
        expect(h.toast.mock.calls[0][0]).toBe("1 point de passage retiré : son passage n'existe plus.");
        updateCompareSteps(steps('ABCD'));
        expect(numbers()).toBe(1);
    });

    it('fermer : pas de question pour une étape seule, une question pour un point posé', async () => {
        await open('ABC', { 1: [{ lat: 33.801, lng: 10.812 }] });
        updateCompareSteps(steps('BC'));
        $('.cv-foot [data-act="cancel"]').click();
        await tick();
        expect(h.confirm).not.toHaveBeenCalled();
        expect(cancelled).toHaveBeenCalled();
        await open('ABC');
        h.map.fire('click', { latlng: { lat: 33.801, lng: 10.805 } });
        await tick();
        updateCompareSteps(steps('ABNC'));
        $('.cv-foot [data-act="cancel"]').click();
        await tick();
        expect(h.confirm).toHaveBeenCalled();
        expect(isComparing()).toBe(false);
    });

    it('« Ajouter un lieu » : la carte ne pose plus de point, et le dit', async () => {
        await open('ABC');
        $('[data-act="place"]').click();
        expect(state.routeAddPlace).toBe(true);
        expect($('[data-act="add"]').getAttribute('aria-pressed')).toBe('false');
        expect($('.pp-hint').textContent).toContain('rejoint le circuit');
        h.map.fire('click', { latlng: { lat: 33.801, lng: 10.805 } });
        expect(numbers()).toBe(0);
        cancelRouteCompare();
        expect(state.routeAddPlace).toBe(false);
    });

    // Rouvert sans rien toucher (Farciennes, 28/12/2026).
    const reopen = async (realTrack, ascend = 4) => {
        const features = steps('ABC');
        await openRouteCompare({
            features, initial: { variant: 'chemins', force: 1 }, waypointsBySeg: {},
            saved: { routing: { variant: 'chemins', force: 1 }, distanceKm: 1, ascend, realTrack },
            onApply: applied, onCancel: cancelled,
        });
        await tick();
    };

    it('rouvert, même tracé : rien à enregistrer', async () => {
        await reopen(route(steps('ABC')).realTrack);
        expect($('[data-act="apply"]').disabled).toBe(true);
        expect($('[data-act="apply"]').textContent).toContain('Rien à enregistrer');
        expect($('.cv-retraced').hidden).toBe(true);
    });

    it('rouvert, dénivelé absent ou faux : c\'est dit, et on peut enregistrer', async () => {
        await reopen(route(steps('ABC')).realTrack, null);
        expect($('.cv-ascend-off').hidden).toBe(false);
        expect($('[data-act="apply"]').disabled).toBe(false);
    });

    it('rouvert, les voies ont changé : c\'est dit, et on peut enregistrer', async () => {
        const [a, ...rest] = route(steps('ABC')).realTrack;
        await reopen([a, [a[0] + 0.005, a[1] + 0.002], ...rest]);
        expect($('.cv-retraced').hidden).toBe(false);
        expect($('[data-act="apply"]').disabled).toBe(false);
        $('[data-act="apply"]').click();
        await tick();
        expect(applied).toHaveBeenCalledTimes(1);
    });
});
