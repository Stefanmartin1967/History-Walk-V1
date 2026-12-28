// @vitest-environment jsdom
//
// Les filtres des circuits (circuit-filters.js), sortis de « Mes Circuits » à
// la PR 3 du chantier « carte du téléphone » (07/12/2026). Leur contenu se
// monte dans la fenêtre « Filtres » de la carte (PR 7) ; la fenêtre à eux est
// partie avec la page (PR 8b, 08/12/2026).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/state.js', () => {
    const state = {
        homeLocation: null,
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

Element.prototype.scrollIntoView = vi.fn(); // absent de jsdom

beforeEach(async () => {
    vi.resetModules();
    vi.useFakeTimers();
    document.body.innerHTML = '';
    cf = await import('../src/circuit-filters.js');
});

afterEach(() => {
    vi.useRealTimers();
});

let host;
const mount = (onChange = vi.fn()) => {
    host = document.createElement('div');
    document.body.appendChild(host);
    cf.mountCircuitFilters(host, { onChange });
};

describe('le contenu monté seul (la fenêtre « Filtres » de la carte, PR 7)', () => {
    it('les mêmes filtres, dans le cadre donné ; un toucher appelle onChange', () => {
        const onChange = vi.fn();
        mount(onChange);
        const labels = [...host.querySelectorAll('.filter-section > .lbl')].map((l) => l.firstChild.textContent.trim());
        expect(labels).toEqual(['Type de circuit', 'Distance', 'Tri', 'Zone', 'Mon parcours', 'Visibilité']);
        host.querySelector('.fchk[data-fchk="official"]').click();
        expect(onChange).toHaveBeenCalledTimes(1);
        expect(host.querySelector('.fchk[data-fchk="official"]').classList.contains('is-on')).toBe(true);
        expect(cf.getActiveCircuitFilters().map((f) => f.id)).toEqual(['official']);
    });

    it('redessiné quand les filtres changent ailleurs ; démonté, plus rien', () => {
        mount();
        host.querySelector('.fchk[data-fchk="official"]').click();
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
        mount();
        host.querySelector('.fchk[data-fchk="resto"]').click();
        expect(cf.removeCircuitFilter('inconnu')).toBe(false);
        expect(cf.getActiveCircuitFilters()).toEqual([{ id: 'resto', label: 'Avec resto' }]);
        expect(cf.removeCircuitFilter('resto')).toBe(true);
        expect(cf.getActiveCircuitFilters()).toEqual([]);
    });
});

// Venu de mobile_circuits_filter_badge.test.js (« Mes Circuits », retirée à la
// PR 8b) : régression du 20/10/2026 (S25, v3.7.446), un filtre compté à chaque
// démarrage sans aucun filtre. Le tri ne compte que s'il diverge du défaut,
// comparés tels qu'appliqués.
describe('le tri par défaut ne compte pas comme un filtre', () => {
    const sortBtn = (s) => host.querySelector(`.ms-sort-btn[data-sort="${s}"]`);

    it('sans point de départ : « Court » revient au tri appliqué par défaut', async () => {
        const { state } = await import('../src/state.js');
        state.homeLocation = null;
        mount();
        expect(cf.getActiveCircuitFilters()).toEqual([]);
        sortBtn('dist_asc').click();
        expect(cf.getActiveCircuitFilters()).toEqual([]);
    });

    it('avec un point de départ : « Court » compte ; tout réinitialiser le retire', async () => {
        const { state } = await import('../src/state.js');
        state.homeLocation = { lat: 33.8, lng: 10.9 };
        mount();
        expect(cf.getActiveCircuitFilters()).toEqual([]);
        sortBtn('dist_asc').click();
        expect(cf.getActiveCircuitFilters()).toEqual([{ id: 'sort', label: 'Tri : Court' }]);
        cf.resetCircuitFilters();
        expect(cf.getActiveCircuitFilters()).toEqual([]);
        state.homeLocation = null;
    });
});

describe('la zone des circuits', () => {
    it('repliée ; ses nombres suivent les autres filtres, pas la zone ; le choix la referme et remet « Et autour » à 0', async () => {
        const { state } = await import('../src/state.js');
        const { getProcessedCircuits } = await import('../src/circuit-list-service.js');
        state.activeFilters = { zone: 'Midoun', zoneAround: { zone: 'Midoun', km: 3 } };
        getProcessedCircuits.mockImplementation(() => [
            { id: 'a', isOfficial: true, _zoneName: 'Midoun' }, { id: 'b', isOfficial: true, _zoneName: 'Ajim' }, { id: 'c', _zoneName: 'Ajim' },
        ]);
        mount();
        expect(host.querySelectorAll('[data-zone]')).toHaveLength(0);
        expect(host.querySelector('.mf-zone-value').textContent).toBe('Midoun et 3 km autour');
        expect(cf.getActiveCircuitFilters().find((f) => f.id === 'zone').label).toBe('Midoun et 3 km autour');
        cf.filterCircuits();
        expect(getProcessedCircuits.mock.lastCall[2]).toBe('Midoun');
        expect(getProcessedCircuits.mock.lastCall[5]).toBe(3);
        host.querySelector('[data-zones]').click();
        expect(getProcessedCircuits.mock.lastCall[2]).toBeNull();
        expect([...host.querySelectorAll('[data-zone]')].map((el) => [el.dataset.zone, el.querySelector('.ms-zone-count').textContent]))
            .toEqual([['', '3'], ['Ajim', '2'], ['Midoun', '1']]);
        host.querySelector('[data-zone="Ajim"]').click();
        expect(state.activeFilters).toMatchObject({ zone: 'Ajim', zoneAround: null });
        expect(host.querySelectorAll('[data-zone]')).toHaveLength(0);
    });
});
