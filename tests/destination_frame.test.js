import { describe, it, expect, vi, beforeEach } from 'vitest';

// Cadre d'une destination calculé à partir de ses lieux (décision de Stefan du
// 06/12/2026, « Oui, calculé ») : vue de départ du PC et « Recentrer la vue ».

vi.mock('../src/state.js', () => ({ state: { loadedFeatures: [], customFeatures: [] } }));

import { state } from '../src/state.js';
import { computeDestinationFrame, currentDestinationFrame } from '../src/destination-frame.js';

const place = (id, lat, lng, props = {}) => ({
    type: 'Feature',
    properties: { HW_ID: id, ...props },
    geometry: { type: 'Point', coordinates: [lng, lat] },
});

beforeEach(() => {
    state.loadedFeatures = [];
    state.customFeatures = [];
});

describe('computeDestinationFrame', () => {
    it('le cadre va du lieu le plus au sud-ouest au plus au nord-est', () => {
        const frame = computeDestinationFrame([
            place('A', 33.80, 10.90),
            place('B', 33.63, 11.05),
            place('C', 33.89, 10.74),
        ]);
        expect(frame).toEqual([[33.63, 10.74], [33.89, 11.05]]);
    });

    it('sans lieu, pas de cadre (destination encore vide)', () => {
        expect(computeDestinationFrame([])).toBeNull();
        expect(computeDestinationFrame(undefined)).toBeNull();
    });

    it("un lieu « Existence à confirmer » ne compte pas : un visiteur ne le voit pas", () => {
        const frame = computeDestinationFrame([
            place('A', 33.80, 10.90),
            place('B', 33.85, 10.95),
            place('LOIN', 35.00, 12.00, { introuvableCarte: true }),
        ]);
        expect(frame).toEqual([[33.80, 10.90], [33.85, 10.95]]);
    });

    it('un lieu du Scout à valider ne compte pas : un visiteur ne le voit jamais', () => {
        const frame = computeDestinationFrame([
            place('A', 50.42, 4.43),
            place('B', 50.31, 5.05),
            place('SCOUT', 49.90, 4.01, { candidate: true }),
        ]);
        expect(frame).toEqual([[50.31, 4.43], [50.42, 5.05]]);
    });

    it('un lieu isolé élargit le cadre (aucun tri : il se voit, on le corrige)', () => {
        const frame = computeDestinationFrame([
            place('A', 33.80, 10.90),
            place('MAL-PLACE', 36.80, 10.18),
        ]);
        expect(frame).toEqual([[33.80, 10.18], [36.80, 10.90]]);
    });

    it('ignore ce qui n’est pas un point ou n’a pas de coordonnées valables', () => {
        const frame = computeDestinationFrame([
            place('A', 33.80, 10.90),
            { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[0, 0], [1, 1]] } },
            { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [] } },
            { type: 'Feature', properties: {}, geometry: null },
            null,
        ]);
        expect(frame).toEqual([[33.80, 10.90], [33.80, 10.90]]);
    });
});

describe('currentDestinationFrame', () => {
    it('les lieux créés sur l’appareil ne comptent pas : le cadre est le même pour tous', () => {
        const perso = place('PERSO', 34.50, 11.50);
        state.loadedFeatures = [place('A', 33.80, 10.90), place('B', 33.70, 10.80), perso];
        state.customFeatures = [perso];
        expect(currentDestinationFrame()).toEqual([[33.70, 10.80], [33.80, 10.90]]);
    });

    it('rien de chargé : pas de cadre', () => {
        expect(currentDestinationFrame()).toBeNull();
    });
});
