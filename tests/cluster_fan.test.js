// @vitest-environment jsdom

// Les petits ronds s'ouvrent sur place pendant la création d'un circuit, sur
// PC (cluster-fan.js, 26/12/2026) ; ailleurs, ils zooment comme avant.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import L from 'leaflet';
import 'leaflet.markercluster';

const h = vi.hoisted(() => ({ state: {} }));
vi.mock('../src/state.js', () => ({ state: h.state }));

import { bindClusterFan, fansOut, isPickingPlaces } from '../src/cluster-fan.js';

const rond = (n, metres) => ({
    getChildCount: () => n,
    getBounds: () => L.latLngBounds([50.4, 4.4], [50.4 + metres / 111195, 4.4]),
    spiderfy: vi.fn(),
    zoomToBounds: vi.fn(),
    _childClusters: [], _childCount: n, _zoom: 12,
});

beforeEach(() => {
    Object.assign(h.state, { isCircuitCreationMode: true, activeCircuitId: null, editingMode: false, routePanelOpen: false, routeAddPlace: false });
});

describe('fansOut', () => {
    it('en création, peu de lieux proches : sur place', () => {
        expect(fansOut(rond(8, 900))).toBe(true);
    });
    it('trop de lieux, ou trop étalés : le zoom', () => {
        expect(fansOut(rond(9, 100))).toBe(false);
        expect(fansOut(rond(3, 1500))).toBe(false);
    });
    it('en consultation, sur un circuit ouvert, ou dans Itinéraire : le zoom', () => {
        h.state.isCircuitCreationMode = false;
        expect(fansOut(rond(3, 100))).toBe(false);
        Object.assign(h.state, { isCircuitCreationMode: true, activeCircuitId: 'c1' });
        expect(isPickingPlaces()).toBe(false);
        h.state.editingMode = true;
        expect(fansOut(rond(3, 100))).toBe(true);
        h.state.routePanelOpen = true;
        expect(fansOut(rond(3, 100))).toBe(false);
        h.state.routeAddPlace = true; // « Ajouter un lieu »
        expect(fansOut(rond(3, 100))).toBe(true);
    });
});

describe('le clic, avec le vrai markercluster', () => {
    let map;
    let group;
    beforeEach(() => {
        const div = document.createElement('div');
        document.body.appendChild(div);
        map = L.map(div, { center: [50.4, 4.4], zoom: 12, maxZoom: 18 });
        group = bindClusterFan(L.markerClusterGroup({ spiderfyOnMaxZoom: true })).addTo(map);
    });
    afterEach(() => { map.remove(); document.body.innerHTML = ''; });
    const click = (r, type = 'clusterclick', keyCode) => group.fire(type, { layer: r, originalEvent: { keyCode } });

    it('petit rond : l\'éventail, sans zoom ; gros rond ensuite : le zoom', () => {
        const petit = rond(4, 200);
        click(petit);
        expect(petit.spiderfy).toHaveBeenCalledTimes(1);
        expect(petit.zoomToBounds).not.toHaveBeenCalled();
        const gros = rond(20, 200);
        click(gros);
        expect(gros.spiderfy).not.toHaveBeenCalled();
        expect(gros.zoomToBounds).toHaveBeenCalledTimes(1);
    });

    it('au clavier, Entrée seulement', () => {
        const petit = rond(4, 200);
        click(petit, 'clusterkeypress', 9);
        expect(petit.spiderfy).not.toHaveBeenCalled();
        click(petit, 'clusterkeypress', 13);
        expect(petit.spiderfy).toHaveBeenCalledTimes(1);
    });
});
