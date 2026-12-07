// @vitest-environment jsdom
//
// La fenêtre des filtres des circuits (circuit-filters.js), sortie de « Mes
// Circuits » à la PR 3 du chantier « carte du téléphone » (plan validé par
// Stefan le 07/12/2026). La page la ferme elle-même ; le tiroir de la carte la
// ferme par son entrée d'historique (onRequestClose), comme son Back. Mêmes
// mocks que mobile_filter_strip.test.js.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createIcons } from '../src/lucide-icons.js';

vi.mock('../src/state.js', () => {
    const state = {
        homeLocation: null,
        filterCompleted: false,
        activeFilters: { zone: null },
        currentFeatureId: null,
        loadedFeatures: [],
        officialCircuits: [],
        myCircuits: [],
        activeCircuitId: null,
    };
    return {
        state,
        setActiveFilter: vi.fn((k, v) => { state.activeFilters[k] = v; }),
        setFilterCompleted: vi.fn(v => { state.filterCompleted = v; }),
    };
});

vi.mock('../src/data.js', () => ({
    getPoiId: vi.fn(f => f?.properties?.HW_ID),
    getPatrimonialName: vi.fn(() => ''),
    getSearchableNames: vi.fn(() => []),
}));

vi.mock('../src/text-search.js', () => ({
    foldForSearch: vi.fn(s => String(s ?? '').toLowerCase()),
}));

vi.mock('../src/lucide-icons.js', () => ({
    createIcons: vi.fn(),
    appIcons: {},
}));

vi.mock('../src/utils.js', () => ({
    escapeHtml: vi.fn(s => String(s ?? '')),
    sanitizeHTML: vi.fn(s => String(s ?? '')),
    getZoneFromCoords: vi.fn(() => null),
}));

vi.mock('../src/circuit.js', () => ({
    isCircuitTested: vi.fn(() => false),
    loadCircuitById: vi.fn(),
}));

vi.mock('../src/circuit-list-service.js', () => ({
    getProcessedCircuits: vi.fn(() => []),
    formatUnseenLabel: vi.fn(() => ''),
}));

vi.mock('../src/start-point.js', () => ({
    openStartPointModal: vi.fn(async () => null),
}));

let cf;

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    document.body.innerHTML = '';
    cf = await import('../src/circuit-filters.js');
});

afterEach(() => {
    vi.useRealTimers();
});

const scrim = () => document.getElementById('filter-sheet-scrim');
const applyCount = () => scrim().querySelector('#filter-sheet-apply-count').textContent;
const escape = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

describe('la fenêtre des filtres des circuits', () => {
    it('« Mes Circuits » (sans onRequestClose) : la croix la ferme', () => {
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 3 });
        expect(applyCount()).toBe('3');
        scrim().querySelector('#filter-sheet-close').click();
        vi.advanceTimersByTime(300);
        expect(scrim()).toBeNull();
    });

    it('la carte (onRequestClose) : la croix, le fond, « Voir N circuits » et Échap le lui demandent ; elle reste ouverte jusqu\'à ce qu\'elle la ferme', () => {
        const onRequestClose = vi.fn();
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 2, onRequestClose });
        scrim().querySelector('#filter-sheet-close').click();
        scrim().click();
        scrim().querySelector('#filter-sheet-apply').click();
        escape();
        expect(onRequestClose).toHaveBeenCalledTimes(4);
        vi.advanceTimersByTime(300);
        expect(scrim()).not.toBeNull();
        cf.closeCircuitFiltersSheet();
        vi.advanceTimersByTime(300);
        expect(scrim()).toBeNull();
        escape(); // fermée : Échap ne demande plus rien
        expect(onRequestClose).toHaveBeenCalledTimes(4);
    });

    it('un filtre touché : celui qui l\'a ouverte redessine sa liste, puis « Voir N circuits » suit', () => {
        let n = 5;
        const onChange = vi.fn(() => { n = 2; });
        cf.openCircuitFiltersSheet({ onChange, count: () => n });
        scrim().querySelector('.fchk[data-fchk="official"]').click();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(applyCount()).toBe('2');
        expect(cf.getActiveCircuitFilters()).toEqual([{ id: 'official', label: 'Officiels' }]);
    });

    it('la croix, le titre et « Tout réinitialiser » ont leur icône', () => {
        createIcons.mockClear();
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 1 });
        expect(createIcons).toHaveBeenCalledWith({ icons: {}, root: scrim() });
    });

    it('une seule fenêtre à la fois', () => {
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 1 });
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 1 });
        expect(document.querySelectorAll('#filter-sheet-scrim')).toHaveLength(1);
    });
});

describe('le contenu monté seul (la fenêtre « Filtres » de la carte, PR 7)', () => {
    it('les mêmes filtres, dans le cadre donné ; un toucher appelle onChange', () => {
        const host = document.createElement('div');
        document.body.appendChild(host);
        const onChange = vi.fn();
        cf.mountCircuitFilters(host, { onChange });
        expect(scrim()).toBeNull(); // pas de fenêtre à elle
        const labels = [...host.querySelectorAll('.filter-section > .lbl')].map((l) => l.firstChild.textContent.trim());
        expect(labels).toEqual(['Type de circuit', 'Distance', 'Tri', 'Zone', 'Mon parcours', 'Visibilité']);
        host.querySelector('.fchk[data-fchk="official"]').click();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(host.querySelector('.fchk[data-fchk="official"]').classList.contains('is-on')).toBe(true);
        expect(cf.getActiveCircuitFilters().map((f) => f.id)).toEqual(['official']);
    });

    it('redessiné quand les filtres changent ailleurs ; démonté, plus rien', () => {
        const host = document.createElement('div');
        cf.mountCircuitFilters(host, { onChange: vi.fn() });
        cf.removeCircuitFilter('official');
        cf.refreshCircuitFiltersSheet();
        expect(host.querySelector('.fchk[data-fchk="official"]').classList.contains('is-on')).toBe(false);
        cf.unmountCircuitFilters();
        host.innerHTML = '';
        cf.refreshCircuitFiltersSheet();
        expect(host.innerHTML).toBe('');
    });
});

describe('retirer un filtre', () => {
    it('un filtre connu repasse à son défaut ; un id inconnu ne change rien', () => {
        cf.openCircuitFiltersSheet({ onChange: vi.fn(), count: () => 1 });
        scrim().querySelector('.fchk[data-fchk="resto"]').click();
        expect(cf.removeCircuitFilter('inconnu')).toBe(false);
        expect(cf.getActiveCircuitFilters()).toEqual([{ id: 'resto', label: 'Avec resto' }]);
        expect(cf.removeCircuitFilter('resto')).toBe(true);
        expect(cf.getActiveCircuitFilters()).toEqual([]);
    });
});
