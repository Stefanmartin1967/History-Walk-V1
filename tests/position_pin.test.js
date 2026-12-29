// @vitest-environment jsdom

// Des coordonnées collées dans la recherche, panneau « Itinéraire » ouvert ou
// non, et le passage qui reçoit un point (Saint-Benoît, 29/12/2026).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, near: null, create: null, toast: null }));

vi.mock('../src/map.js', async () => {
    const L = (await import('leaflet')).default;
    const div = document.createElement('div');
    document.body.appendChild(div);
    h.map = L.map(div, { center: [33.8, 10.85], zoom: 13 });
    h.map.flyTo = vi.fn();
    return { map: h.map, trackRenderer: () => undefined };
});
vi.mock('../src/toast.js', () => ({ showToast: (...a) => h.toast(...a) }));
vi.mock('../src/modal.js', () => ({ showConfirm: async () => true }));
vi.mock('../src/place-twins-ui.js', () => ({ askNearbyBeforeCreate: (...a) => h.near(...a) }));
vi.mock('../src/richEditor.js', () => ({ RichEditor: { openForCreate: (...a) => h.create(...a) } }));
vi.mock('../src/circuit-flags.js', () => ({ getDraggedAnchors: () => ({}) }));
vi.mock('../src/circuit-way-types.js', () => ({ paintZoneWaysLoading: vi.fn() }));
vi.mock('../src/circuit-reference-layer.js', () => ({ importReferenceGpx: vi.fn(), referenceLayers: () => [] }));

// Une boucle A → B → C → A : l'aller A → B passe au nord, le retour C → A au sud.
const AT = { A: [33.80, 10.80], B: [33.82, 10.82], C: [33.79, 10.82] };
const place = (id) => ({ type: 'Feature', properties: { HW_ID: id, 'Nom du site FR': `Lieu ${id}` }, geometry: { type: 'Point', coordinates: [AT[id][1], AT[id][0]] } });
const line = (a, b) => ({ ok: true, coords: [AT[a.properties.HW_ID], AT[b.properties.HW_ID]], distanceKm: 1, ascend: 2, ways: { rue: 1000 }, durationMin: 10 });
vi.mock('../src/circuit-routing.js', async (original) => {
    const real = await original();
    return {
        ...real,
        resolveEngine: async () => ({ key: 'local', base: 'local' }),
        routeFor: async (features) => real.assembleRoute(features.slice(1).map((f, i) => line(features[i], f))),
        routeOneSegment: async (features, seg) => line(features[seg], features[seg + 1]),
    };
});

import { openRouteCompare, updateCompareSteps, cancelRouteCompare } from '../src/circuit-compare.js';
import { showPositionPin, removePositionPin } from '../src/position-pin.js';
import { state } from '../src/state.js';

const tick = (ms = 0) => new Promise(r => setTimeout(r, ms));
const $ = (sel) => document.querySelector(sel);
const loop = () => ['A', 'B', 'C', 'A'].map(place);
const SOUTH = [33.7955, 10.81]; // tout près du retour, loin de l'aller
const rows = () => [...document.querySelectorAll('.pp-pts')].map(e => e.textContent);
let applied;
const open = async () => {
    applied = vi.fn(async () => {});
    await openRouteCompare({ features: loop(), initial: { variant: 'chemins' }, onApply: applied, onCancel: vi.fn() });
    await tick();
};

beforeEach(() => {
    h.toast = vi.fn();
    h.create = vi.fn();
    h.near = vi.fn(async () => 'create');
});
afterEach(() => { removePositionPin(); cancelRouteCompare(); });

describe('le repère d\'une position cherchée', () => {
    it('sans le panneau : créer un lieu', async () => {
        showPositionPin(...SOUTH);
        expect($('.ghost-popup').textContent).toContain('Nouveau lieu ?');
        $('#btn-create-poi-ghost').click();
        await vi.waitFor(() => expect(h.create).toHaveBeenCalledWith(...SOUTH));
        expect(state.ghostMarker).toBe(null);
    });

    it('fermer la bulle, ou cliquer ailleurs, retire le repère', async () => {
        showPositionPin(...SOUTH);
        const pin = state.ghostMarker;
        pin.closePopup();
        await tick(5);
        expect(state.ghostMarker).toBe(null);
        expect(h.map.hasLayer(pin)).toBe(false);

        showPositionPin(...SOUTH);
        await tick(120);
        h.map.fire('click', { latlng: { lat: 33.7, lng: 10.7 } });
        expect(state.ghostMarker).toBe(null);
    });

    it('glissé, le repère reste et la bulle revient, avec le passage choisi', async () => {
        await open();
        showPositionPin(...SOUTH);
        const pin = state.ghostMarker;
        $('#ghost-passage').value = '0';
        $('#ghost-passage').dispatchEvent(new Event('change'));
        pin.closePopup(); // l'ordre de Leaflet : la bulle, puis « dragstart »
        pin.fire('dragstart');
        await tick(5);
        expect(state.ghostMarker).toBe(pin);
        pin.fire('dragend');
        await tick(120);
        expect(pin.isPopupOpen()).toBe(true);
        expect($('#ghost-passage').value).toBe('0');
    });

    it('panneau ouvert : le point va entre les étapes choisies, pas sur le retour', async () => {
        await open();
        showPositionPin(...SOUTH);
        const select = $('#ghost-passage');
        expect(select.value).toBe('2');
        expect([...select.options].map(o => o.textContent)).toEqual([
            '1 → 2', '2 → 3', '3 → 4 (le plus proche)',
        ]);
        expect($('.ghost-popup-steps').textContent).toBe('Lieu C → Lieu A');
        expect($('.ghost-popup-link')).toBe(null);
        select.value = '0';
        select.dispatchEvent(new Event('change'));
        expect($('.ghost-popup-steps').textContent).toBe('Lieu A → Lieu B');
        $('#btn-ghost-passage').click();
        await tick();
        expect(state.ghostMarker).toBe(null);
        expect(rows()).toEqual(['point 1', 'aucun', 'aucun']);
        $('[data-act="apply"]').click();
        await tick();
        expect(applied.mock.calls[0][0].points).toEqual([{ seg: 0, lat: SOUTH[0], lng: SOUTH[1] }]);
    });

    it('le panneau s\'ouvre ou se ferme : la bulle change de question', async () => {
        showPositionPin(...SOUTH);
        await open();
        expect($('.ghost-popup-title').textContent).toBe('Passer par ici ?');
        cancelRouteCompare();
        expect($('.ghost-popup-title').textContent).toBe('Nouveau lieu ?');
    });
});

describe('le passage choisi dans la liste', () => {
    const pick = (seg) => $(`.pp-target[data-seg="${seg}"]`);
    const click = () => h.map.fire('click', { latlng: { lat: SOUTH[0], lng: SOUTH[1] } });

    it('reçoit les points suivants ; un second clic revient au plus proche', async () => {
        await open();
        click();
        await tick();
        expect(rows()).toEqual(['aucun', 'aucun', 'point 1']);
        pick(0).click();
        expect(pick(0).getAttribute('aria-pressed')).toBe('true');
        expect($('.pp-hint').textContent).toContain('entre les étapes 1 et 2');
        click();
        await tick();
        expect(rows()).toEqual(['point 1', 'aucun', 'point 2']);
        pick(0).click();
        expect(pick(0).getAttribute('aria-pressed')).toBe('false');
        click();
        await tick();
        expect(rows()).toEqual(['point 1', 'aucun', 'points 2 à 3']);
    });

    it('est oublié quand les étapes changent', async () => {
        await open();
        pick(0).click();
        updateCompareSteps(['A', 'C', 'A'].map(place));
        await tick();
        expect(document.querySelector('.pp-target[aria-pressed="true"]')).toBe(null);
    });
});
