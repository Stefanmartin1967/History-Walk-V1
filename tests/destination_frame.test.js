import { describe, it, expect, vi, beforeEach } from 'vitest';

// Cadre d'une destination calculé à partir de ses lieux (décision de Stefan du
// 06/12/2026, « Oui, calculé ») : vue de départ du PC et « Recentrer la vue ».

vi.mock('../src/state.js', () => ({ state: { loadedFeatures: [], customFeatures: [] } }));

import { state } from '../src/state.js';
import {
    computeDestinationFrame, currentDestinationFrame, currentDestinationPlaces,
    distanceToFrame, nearestPlaceDistance,
} from '../src/destination-frame.js';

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

// Nouvelle carte du téléphone (PR 1, 06/12/2026) : le message « loin » vient
// quand la position est à plus de 10 km du cadre ; il donne la distance au lieu
// le plus proche.
describe('currentDestinationPlaces', () => {
    it('les lieux du cadre : sans ceux de l’appareil, ni « Existence à confirmer », ni lieux du Scout à valider', () => {
        const perso = place('PERSO', 34.50, 11.50);
        state.loadedFeatures = [
            place('A', 33.80, 10.90),
            place('DOUTE', 33.81, 10.91, { introuvableCarte: true }),
            place('SCOUT', 33.82, 10.92, { candidate: true }),
            perso,
        ];
        state.customFeatures = [perso];
        expect(currentDestinationPlaces().map(f => f.properties.HW_ID)).toEqual(['A']);
    });
});

describe('distanceToFrame', () => {
    const frame = [[33.60, 10.70], [33.95, 11.10]]; // Djerba, à peu près

    it('0 dans le cadre', () => {
        expect(distanceToFrame([33.80, 10.90], frame)).toBe(0);
    });

    it('se mesure jusqu’au bord le plus proche, pas jusqu’au centre', () => {
        // 0,1° de latitude au nord du bord : environ 11,1 km
        const d = distanceToFrame([34.05, 10.90], frame);
        expect(d).toBeGreaterThan(11000);
        expect(d).toBeLessThan(11300);
    });

    it('sans cadre (destination encore vide), rien n’est loin', () => {
        expect(distanceToFrame([50.85, 4.35], null)).toBe(0);
    });
});

describe('nearestPlaceDistance', () => {
    it('la distance au lieu le plus proche', () => {
        const places = [place('A', 33.80, 10.90), place('B', 33.70, 10.80)];
        // 0,01° de longitude à 33,8° de latitude : environ 925 m
        const d = nearestPlaceDistance([33.80, 10.91], places);
        expect(d).toBeGreaterThan(900);
        expect(d).toBeLessThan(950);
    });

    it('sans lieu : Infinity', () => {
        expect(nearestPlaceDistance([33.8, 10.9], [])).toBe(Infinity);
    });
});
