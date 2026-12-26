// @vitest-environment jsdom
//
// Bande « Filtres actifs » (PC, 11/10/2026) : une puce par filtre actif, chacune
// retirable, plus « Tout réinitialiser » ; cachée sans filtre. Re-rendue à chaque
// data:filtered. La logique des filtres (source unique) est testée dans
// active_filters.test.js : ici, le rendu et le câblage des clics.
import { describe, it, expect, vi, beforeEach } from 'vitest';

let active = [];
vi.mock('../src/filter-panel.js', () => ({
    getActiveFilters: vi.fn(() => active),
    removeActiveFilter: vi.fn(),
    resetAll: vi.fn(),
    selectZone: vi.fn(),
}));
const data = vi.hoisted(() => ({ applyFilters: vi.fn(), getFilteredFeatures: vi.fn(() => Array(48).fill({})) }));
vi.mock('../src/data.js', () => data);
const zones = vi.hoisted(() => ({ list: ['Farciennes', 'Midoun', 'Écaussinnes'] }));
vi.mock('../src/circuit-actions.js', () => ({
    getZonesData: () => ({ totalVisible: 99, sortedZones: zones.list, zoneCounts: Object.fromEntries(zones.list.map((z, i) => [z, i + 1])) }),
}));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));

import { setupActiveFiltersBand } from '../src/active-filters-band.js';
import { removeActiveFilter, resetAll, selectZone } from '../src/filter-panel.js';
import { eventBus } from '../src/events.js';
import { state } from '../src/state.js';
import { setZonesData } from '../src/zones.js';

const band = () => document.getElementById('hw-active-filters');

beforeEach(() => {
    active = [];
    eventBus.listeners = {};
    vi.clearAllMocks();
    document.body.innerHTML = '<div id="hw-active-filters" hidden></div><button id="hw-topbar-filters-btn"></button>';
});

describe('bande « Filtres actifs »', () => {
    it('sans filtre : cachée et vide', () => {
        setupActiveFiltersBand();
        expect(band().hidden).toBe(true);
        expect(band().children).toHaveLength(0);
    });

    it('une puce par filtre, avec sa croix nommée, et « Tout réinitialiser »', () => {
        active = [{ id: 'zone', label: 'Zone : Midoun' }, { id: 'categorie:Mosquée', label: 'Mosquée' }];
        setupActiveFiltersBand();
        expect(band().hidden).toBe(false);
        const chips = [...band().querySelectorAll('.hw-filter-chip')];
        expect(chips.map(c => c.textContent.trim())).toEqual(['Zone : Midoun', 'Mosquée']);
        expect(chips[1].querySelector('button').getAttribute('aria-label')).toBe('Retirer le filtre Mosquée');
        expect(band().querySelector('.hw-active-filters__clear').textContent).toBe('Tout réinitialiser');
    });

    it('la croix retire CE filtre ; « Tout réinitialiser » réinitialise tout', () => {
        active = [{ id: 'zone', label: 'Zone : Midoun' }, { id: 'vus', label: 'Lieux visités : masqués' }];
        setupActiveFiltersBand();
        band().querySelector('[data-remove="vus"]').click();
        expect(removeActiveFilter).toHaveBeenCalledWith('vus');
        band().querySelector('[data-clear]').click();
        expect(resetAll).toHaveBeenCalledTimes(1);
    });

    it('le nom de la zone ouvre la liste ; un choix, Échap ou un clic ailleurs la ferme', () => {
        active = [{ id: 'zone', label: 'Zone : Midoun' }];
        setupActiveFiltersBand();
        const menu = () => band().querySelector('#hw-zone-menu');
        const open = () => band().querySelector('[data-zone-switch]').click();
        open();
        expect(menu().hidden).toBe(false);
        expect([...menu().querySelectorAll('.hw-fp-zone-btn')].map((b) => b.textContent)).toEqual(['Toutes les zones99', 'Écaussinnes3', 'Farciennes1', 'Midoun2']);
        menu().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        expect(menu().hidden).toBe(true);
        open();
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(menu().hidden).toBe(true);
        open();
        menu().querySelector('[data-zone="Farciennes"]').click();
        expect(selectZone).toHaveBeenCalledWith('Farciennes');
        menu().querySelector('[data-all]').click();
        expect(selectZone).toHaveBeenLastCalledWith(null);
    });

    it('longue liste : on tape, sans accents, et Entrée choisit', () => {
        zones.list = ['Farciennes', 'Écaussinnes', 'Le Roeulx', 'Nivelles', 'Mettet', 'Namur', 'Dinant', 'Binche', 'Yvoir', 'Saint-Farcien', 'Anhée'];
        active = [{ id: 'zone', label: 'Zone : Namur' }];
        setupActiveFiltersBand();
        band().querySelector('[data-zone-switch]').click();
        const field = band().querySelector('.hw-fp-zone-field');
        const type = (v) => { field.value = v; field.dispatchEvent(new Event('input')); return [...band().querySelectorAll('[data-zone]')].map((b) => b.dataset.zone); };
        expect(document.activeElement).toBe(field);
        expect(type('ecau')).toEqual(['Écaussinnes']);
        expect(type('xyz')).toEqual([]);
        expect(type('farc')).toEqual(['Farciennes', 'Saint-Farcien']); // ce qui commence ainsi d'abord
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(selectZone).toHaveBeenCalledWith('Farciennes');
    });

    it('« et autour » : le compte suit la jauge, la carte quand on lâche', () => {
        setZonesData({ features: [{ properties: { name: 'Midoun' }, geometry: { type: 'Polygon', coordinates: [[[10, 33], [11, 33], [11, 34], [10, 33]]] } }] });
        state.activeFilters = { zone: 'Midoun' };
        active = [{ id: 'zone', label: 'Zone : Midoun' }];
        setupActiveFiltersBand();
        eventBus.emit('data:filtered', [{}]);
        const gauge = () => band().querySelector('[data-around]');
        const text = () => band().querySelector('output').textContent;
        expect(text()).toBe('0 km · 1 lieu');
        gauge().focus();
        gauge().value = '2.5';
        gauge().dispatchEvent(new Event('input', { bubbles: true }));
        expect(text()).toBe('2,5 km · 48 lieux');
        expect(data.applyFilters).not.toHaveBeenCalled();
        gauge().dispatchEvent(new Event('change', { bubbles: true }));
        expect(data.applyFilters).toHaveBeenCalledTimes(1);
        expect(state.activeFilters.zoneAround).toEqual({ zone: 'Midoun', km: 2.5 });
        eventBus.emit('data:filtered', [{}, {}]);
        expect(document.activeElement).toBe(gauge()); // les flèches du clavier y restent
        setZonesData(null);
        state.activeFilters = {};
    });

    it('se met à jour à chaque data:filtered', () => {
        setupActiveFiltersBand();
        active = [{ id: 'zone', label: 'Zone : Midoun' }];
        eventBus.emit('data:filtered', []);
        expect(band().hidden).toBe(false);
        active = [];
        eventBus.emit('data:filtered', []);
        expect(band().hidden).toBe(true);
    });

    it('un libellé ne peut pas injecter de HTML', () => {
        active = [{ id: 'zone', label: 'Zone : <img src=x onerror=alert(1)>' }];
        setupActiveFiltersBand();
        expect(band().querySelector('img')).toBeNull();
        expect(band().textContent).toContain('<img src=x');
    });
});
