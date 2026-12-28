// @vitest-environment jsdom
// Recherche de lieux du PC (Stefan, 28/12/2026) : « eglise trazegnies ».
import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ focusPlace: vi.fn(), openDetailsPanel: vi.fn(), circuits: [], dom: {} }));
vi.mock('../src/map.js', () => ({ map: { flyTo: vi.fn(), getCenter: () => ({ lat: 50.5, lng: 4.5 }) }, focusPlace: h.focusPlace }));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: h.openDetailsPanel }));
vi.mock('../src/place-twins-ui.js', () => ({ askNearbyBeforeCreate: vi.fn() }));
vi.mock('../src/ui-dom.js', () => ({ DOM: h.dom }));
vi.mock('../src/circuit-list-service.js', () => ({ getProcessedCircuits: () => h.circuits }));

import { state } from '../src/state.js';
import { setZonesData } from '../src/zones.js';
import { highlightQuery, searchPlaces } from '../src/place-search.js';
import { setupSearch, setupSmartSearch } from '../src/searchManager.js';

const zone = (name, west, commune) => ({
    properties: { name, commune },
    geometry: { type: 'Polygon', coordinates: [[[west, 50], [west + 1, 50], [west + 1, 51], [west, 51], [west, 50]]] },
});
const place = (id, name, cat, lng) => ({ type: 'Feature', properties: { HW_ID: id, 'Nom du site FR': name, 'Catégorie': cat }, geometry: { type: 'Point', coordinates: [lng, 50.5] } });

beforeEach(() => {
    setZonesData({ features: [zone('Trazegnies', 4, 'Courcelles'), zone('Souvret', 5, 'Courcelles'), zone('Gouy-lez-Piéton', 6, 'Courcelles')] });
    state.loadedFeatures = [
        place('martin', 'Église Saint-Martin', 'Église', 4.5),
        place('barbe', 'Église Sainte-Barbe', 'Église', 5.5),
        place('chateau', 'Château de Trazegnies', 'Château', 4.5),
        place('lourdes', 'Grotte Notre-Dame de Lourdes', 'Église', 4.5),
        place('gouy', 'Chapelle de l\'Arbre', 'Chapelle', 6.5),
    ];
    state.activeFilters = {};
});
const ids = (q) => searchPlaces(q).map((f) => f.properties.HW_ID);

describe('searchPlaces', () => {
    it('les mots viennent du nom, de la localité ou de la catégorie, dans n\'importe quel ordre', () => {
        expect(ids('eglise trazegnies')).toEqual(['martin', 'lourdes']);
        expect(ids('trazegnies église')).toEqual(['martin', 'lourdes']);
        expect(ids('l\'église de Trazegnies')).toEqual(['martin', 'lourdes']);
        expect(ids('eglise tr')).toEqual(['martin', 'lourdes']); // pendant qu'on tape
        expect(ids('grotte tr')).toEqual(['lourdes']);
        expect(ids('grotte ar')).toEqual([]); // ni nom, ni zone, ni catégorie en « ar »
        expect(ids('barbe trazegnies')).toEqual([]);
    });

    it('la commune trouve ses localités ; le nom passe avant la zone', () => {
        expect(ids('courcelles eglise')).toEqual(['martin', 'barbe', 'lourdes']);
        expect(ids('trazegnies')).toEqual(['chateau', 'martin', 'lourdes']);
        expect(ids('gouy lez pieton')).toEqual(['gouy']);
        expect(ids('piéton')).toEqual(['gouy']);
    });

    it('deux lettres seules ne cherchent que dans les noms ; rien d\'utile, rien', () => {
        expect(ids('co')).toEqual([]);
        expect(ids('  ')).toEqual([]);
        expect(ids('-')).toEqual([]);
    });
});

describe('highlightQuery', () => {
    it('surligne sans regarder les accents, d\'un bloc ou mot par mot', () => {
        expect(highlightQuery('Église Saint-Martin', 'eglise saint m')).toBe('<mark>Église Saint-M</mark>artin');
        expect(highlightQuery('Église Saint-Martin', 'martin eglise')).toBe('<mark>Église</mark> Saint-<mark>Martin</mark>');
        expect(highlightQuery('<b>A & B</b>', 'zzz')).toBe('&lt;b&gt;A &amp; B&lt;/b&gt;');
    });
});

describe('la liste sous le champ', () => {
    const input = () => h.dom.searchInput;
    const list = () => h.dom.searchResults;
    const type = (v) => { input().value = v; setupSearch(); };
    const key = (k) => input().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
    const lines = () => [...list().querySelectorAll('.sr-row')].map((r) => [r.querySelector('.sr-name').textContent, r.querySelector('.sr-line').textContent.replace(/\u00A0/g, ' ')]);

    beforeEach(() => {
        vi.clearAllMocks();
        Element.prototype.scrollIntoView = vi.fn();
        document.body.innerHTML = '<input id="i"><div id="r" class="is-hidden"></div>';
        h.dom.searchInput = document.getElementById('i');
        h.dom.searchResults = document.getElementById('r');
        h.circuits = [{ id: 'c', poiIds: ['martin'] }, { id: 'd', poiIds: ['martin', 'lourdes'] }];
        setupSmartSearch();
    });

    it('le nom, la localité, la catégorie, les circuits ; un lieu caché par les filtres', () => {
        state.activeFilters = { categories: ['Château'] };
        type('trazegnies');
        expect(lines()).toEqual([
            ['Château de Trazegnies', 'Trazegnies · Château'],
            ['Église Saint-Martin', 'Trazegnies · Église · dans 2 circuits · caché par vos filtres'],
            ['Grotte Notre-Dame de Lourdes', 'Trazegnies · Église · dans 1 circuit · caché par vos filtres'],
        ]);
    });

    it('rien trouvé, plus de 50, des coordonnées : la liste le dit', () => {
        type('zzz');
        expect(list().textContent).toContain('Aucun lieu trouvé');
        type('50.45, 4.33');
        expect(list().textContent).toContain('Appuyez sur Entrée');
        type('F86H+JW Souvret');
        expect(list().textContent).toBe('Appuyez sur Entrée pour aller à ce code de Google Maps.');
        type('F86H+JW Ailleurs');
        expect(list().textContent).toContain('« Ailleurs » n\'est pas connue ici');
        state.loadedFeatures = Array.from({ length: 60 }, (_, i) => place(`c${i}`, `Chapelle ${i}`, 'Chapelle', 4.5));
        type('chapelle');
        expect(list().querySelectorAll('.sr-row')).toHaveLength(50);
        expect(list().textContent).toContain('Les 50 premiers lieux sur 60');
        type('');
        expect(list().classList.contains('is-hidden')).toBe(true);
    });

    it('Entrée prend le premier ; les flèches en choisissent un autre ; Échap ferme', () => {
        type('trazegnies');
        key('Enter');
        expect(h.focusPlace).toHaveBeenLastCalledWith('chateau');
        expect(h.openDetailsPanel).toHaveBeenLastCalledWith(2, null, true);
        expect(input().value).toBe('');
        type('trazegnies');
        key('ArrowDown'); key('ArrowDown');
        expect(input().getAttribute('aria-activedescendant')).toBe('sr-1');
        key('Enter');
        expect(h.focusPlace).toHaveBeenLastCalledWith('martin');
        type('trazegnies');
        key('ArrowUp');
        expect(input().getAttribute('aria-activedescendant')).toBe('sr-2');
        key('Escape');
        expect(list().classList.contains('is-hidden')).toBe(true);
    });

    it('un clic choisit', () => {
        type('barbe');
        list().querySelector('.sr-name').click();
        expect(h.focusPlace).toHaveBeenCalledWith('barbe');
    });
});
