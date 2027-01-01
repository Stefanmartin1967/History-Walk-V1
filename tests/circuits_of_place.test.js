// @vitest-environment jsdom
//
// « Mes Circuits » filtré par un lieu (01/01/2027) : seulement quand on le
// demande sur la fiche (« Dans 2 circuits »), plus jamais après une recherche.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const place = (id) => ({ properties: { HW_ID: id, name: id } });
const h = vi.hoisted(() => ({
    state: { activeFilters: { zone: null }, currentFeatureId: null, loadedFeatures: [], isAdmin: false },
    getProcessedCircuits: vi.fn(() => []),
    switchSidebarTab: vi.fn(),
}));

vi.mock('../src/state.js', () => ({ state: h.state, setActiveFilters: (f) => { h.state.activeFilters = f; } }));
vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f?.properties?.HW_ID,
    getPatrimonialName: (f) => f.properties.name,
    getSearchableNames: (f) => [f.properties.name],
    applyFilters: vi.fn(),
}));
vi.mock('../src/circuit-list-service.js', () => ({ getProcessedCircuits: h.getProcessedCircuits, formatUnseenLabel: () => '' }));
vi.mock('../src/ui-sidebar.js', () => ({ switchSidebarTab: h.switchSidebarTab }));
vi.mock('../src/circuit.js', () => ({ isCircuitTested: () => false, loadCircuitById: vi.fn() }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/mobile-state.js', () => ({ isMobileView: () => false }));
vi.mock('../src/help-popover.js', () => ({ configureHelp: vi.fn(), helpButton: () => document.createElement('button') }));
vi.mock('../src/help-content.js', () => ({ GUIDE_CIRCUIT: {}, GUIDE_MES_CIRCUITS: {} }));
vi.mock('../src/filter-panel.js', () => ({ selectZone: vi.fn() }));
vi.mock('../src/circuit-draft.js', () => ({ getPendingDraft: () => null }));
vi.mock('../src/circuit-trash-ui.js', () => ({ openCircuitTrash: vi.fn(), getTrashedCount: () => 0 }));
vi.mock('../src/zone-around.js', () => ({ getZoneAroundKm: () => 0 }));

import { eventBus } from '../src/events.js';
import { initCircuitListUI } from '../src/ui-circuit-list.js';

const lastCall = () => h.getProcessedCircuits.mock.lastCall;
let started = false;

beforeEach(() => {
    document.body.innerHTML = '<div id="mc-toolbar"></div><div id="mc-filter-panel"></div><div id="explorer-list"></div>';
    h.state.loadedFeatures = [place('HW-A'), place('HW-B')];
    h.state.activeFilters = { zone: null };
    h.state.currentFeatureId = null;
    if (!started) { initCircuitListUI(); started = true; }
    h.getProcessedCircuits.mockClear();
    h.switchSidebarTab.mockClear();
});

describe('les circuits d\'un lieu', () => {
    it('ouvrir une fiche ne filtre rien', () => {
        h.state.currentFeatureId = 0;
        eventBus.emit('ui:render-explorer-list');
        expect(lastCall()[3]).toBeNull();
        expect(document.querySelector('.mc-poi-chip')).toBeNull();
    });

    it('demandé : la liste s\'ouvre, filtrée, avec son bandeau, sans la zone de la carte', () => {
        h.state.activeFilters = { zone: 'Midoun' };
        eventBus.emit('circuits:show-place', { poiId: 'HW-B' });
        expect(h.switchSidebarTab).toHaveBeenCalledWith('explorer');
        expect(lastCall().slice(2, 4)).toEqual([null, 'HW-B']);
        expect(document.querySelector('.mc-poi-chip').textContent).toContain('HW-B');
    });

    it('le filtre tient quand on regarde un autre lieu, et la croix le retire', () => {
        eventBus.emit('circuits:show-place', { poiId: 'HW-B' });
        h.state.currentFeatureId = 0;
        eventBus.emit('ui:render-explorer-list');
        expect(lastCall()[3]).toBe('HW-B');
        document.querySelector('.mc-poi-chip .clear').click();
        expect(lastCall()[3]).toBeNull();
        expect(document.querySelector('.mc-poi-chip')).toBeNull();
    });

    it('un lieu qui n\'est plus là ne filtre pas', () => {
        eventBus.emit('circuits:show-place', { poiId: 'HW-DISPARU' });
        expect(lastCall()[3]).toBeNull();
    });
});
