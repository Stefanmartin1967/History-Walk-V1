// @vitest-environment jsdom
// Catégories dans l'ordre alphabétique français (29/12/2026, Stefan) : le tri
// par défaut de JavaScript range É après Z, « Édifice civil » et « Église »
// finissaient donc sous « Vestige industriel » dans l'éditeur et les filtres.
import { describe, it, expect, afterEach } from 'vitest';
import { state, POI_CATEGORIES, setPoiCategories } from '../src/state.js';
import { getCategoryGroups } from '../src/filter-panel.js';

const poi = cat => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [4, 50] }, properties: { 'Catégorie': cat } });

describe('ordre alphabétique des catégories', () => {
    const before = state.loadedFeatures;
    afterEach(() => { state.loadedFeatures = before; });

    it('éditeur : É se range avec E, pas après Z', () => {
        setPoiCategories(['Vestige industriel', 'Église', 'Potale', 'Fortification', 'Pâtisserie', 'Édifice civil', 'Curiosité']);
        expect(POI_CATEGORIES).toEqual(['Curiosité', 'Édifice civil', 'Église', 'Fortification', 'Pâtisserie', 'Potale', 'Vestige industriel']);
    });

    it('filtres : alphabétique dans chaque groupe', () => {
        state.loadedFeatures = ['Vestige industriel', 'Église', 'Potale', 'Monument', 'Édifice civil', 'Chapelle'].map(poi);
        expect(getCategoryGroups()).toEqual([
            { group: 'Lieux de culte', cats: ['Chapelle', 'Église', 'Potale'] },
            { group: 'Site historique', cats: ['Édifice civil', 'Monument', 'Vestige industriel'] },
        ]);
    });
});
