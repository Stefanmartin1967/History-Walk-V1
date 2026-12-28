// @vitest-environment jsdom
// Recherche de lieux du PC (Stefan, 28/12/2026) : « eglise trazegnies ».
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ focusPlace: vi.fn(), openDetailsPanel: vi.fn(), circuits: [], dom: {}, addPoiToCircuit: vi.fn() }));
vi.mock('../src/map.js', () => ({ map: { flyTo: vi.fn(), getCenter: () => ({ lat: 50.5, lng: 4.5 }) }, focusPlace: h.focusPlace }));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: h.openDetailsPanel }));
vi.mock('../src/place-twins-ui.js', () => ({ askNearbyBeforeCreate: vi.fn() }));
vi.mock('../src/circuit.js', () => ({ addPoiToCircuit: h.addPoiToCircuit }));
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

describe('pendant la création d\'un circuit', () => {
    const $ = (sel) => h.dom.searchResults.querySelector(sel);
    const type = (v) => { h.dom.searchInput.value = v; setupSearch(); };
    const enter = () => h.dom.searchInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const rows = () => [...h.dom.searchResults.querySelectorAll('.sr-row')].map((r) => [
        r.querySelector('.sr-name').textContent, r.querySelector('.sr-dist')?.textContent.replace(/\u00A0/g, ' '), r.lastElementChild.textContent.replace(/\u00A0/g, ' ')]);
    const A = place('a', 'Chapelle A', 'Chapelle', 4.6);
    const B = place('b', 'Chapelle B', 'Chapelle', 4.51);
    const C = place('c', 'Chapelle C', 'Chapelle', 4.5);

    beforeEach(() => {
        vi.clearAllMocks();
        document.body.innerHTML = '<div class="search-container"><input id="i"><div id="r" class="is-hidden"></div></div>';
        h.dom.searchInput = document.getElementById('i');
        h.dom.searchResults = document.getElementById('r');
        h.circuits = [];
        h.addPoiToCircuit.mockImplementation((f) => { state.currentCircuit = [...state.currentCircuit, f]; return true; });
        state.loadedFeatures = [A, B, C];
        state.isCircuitCreationMode = true;
        state.activeCircuitId = null;
        state.routePanelOpen = false;
        state.currentCircuit = [C];
        setupSmartSearch();
    });
    afterEach(() => { state.isCircuitCreationMode = false; state.currentCircuit = []; state.routePanelOpen = false; });

    it('les plus proches d\'abord, les lointains en orange, les étapes à la fin', () => {
        type('chapelle');
        expect(rows()).toEqual([
            ['Chapelle B', 'à 710 m', '+ Ajouter'],
            ['Chapelle A', 'à 7,1 km', '+ Ajouter'],
            ['Chapelle C', undefined, 'Étape 1'],
        ]);
        expect([...h.dom.searchResults.querySelectorAll('.is-far')]).toHaveLength(1);
    });

    it('sans étape : l\'ordre habituel, sans distance', () => {
        state.currentCircuit = [];
        type('chapelle');
        expect(rows().map((r) => r[0])).toEqual(['Chapelle A', 'Chapelle B', 'Chapelle C']);
        expect($('.sr-dist')).toBeNull();
        expect($('.sr-add')).not.toBeNull();
    });

    it('« + Ajouter » ajoute, la liste reste ouverte dans le même ordre', () => {
        const outside = vi.fn();
        document.addEventListener('click', outside, { once: true });
        type('chapelle');
        $('.sr-add').click();
        expect(outside).not.toHaveBeenCalled();
        expect(h.addPoiToCircuit).toHaveBeenCalledWith(B);
        expect(h.openDetailsPanel).not.toHaveBeenCalled();
        expect(rows().map((r) => [r[0], r[2]])).toEqual([['Chapelle B', 'Étape 2'], ['Chapelle A', '+ Ajouter'], ['Chapelle C', 'Étape 1']]);
        enter(); // la première qui n'est pas une étape
        expect(h.addPoiToCircuit).toHaveBeenLastCalledWith(A);
    });

    it('un ajout refusé (30 étapes) ne change rien', () => {
        h.addPoiToCircuit.mockReturnValue(false);
        type('chapelle');
        $('.sr-add').click();
        expect(rows()[0][2]).toBe('+ Ajouter');
    });

    it('le nom montre le lieu sans quitter le circuit ; un clic dans le champ rouvre la liste', () => {
        type('chapelle');
        $('.sr-name').click();
        expect(h.focusPlace).toHaveBeenCalledWith('b');
        expect(h.openDetailsPanel).not.toHaveBeenCalled();
        expect(h.addPoiToCircuit).not.toHaveBeenCalled();
        expect(h.dom.searchResults.classList.contains('is-hidden')).toBe(true);
        h.dom.searchInput.click();
        expect(rows()).toHaveLength(3);
    });

    it('panneau « Itinéraire » ouvert : on montre, on n\'ajoute pas', () => {
        state.routePanelOpen = true;
        type('chapelle');
        expect($('.sr-add')).toBeNull();
        enter();
        expect(h.addPoiToCircuit).not.toHaveBeenCalled();
        expect(h.openDetailsPanel).not.toHaveBeenCalled();
    });
});
