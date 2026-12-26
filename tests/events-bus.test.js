// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// On mocke tous les modules de handlers, mais on garde le VRAI eventBus
// (events.js) pour vérifier le routing réel event → handler.
const h = vi.hoisted(() => ({
    isMobileView: vi.fn(() => false),
    refreshMapMarkers: vi.fn(),
    populateCircuitsMenu: vi.fn(),
    loadCircuitById: vi.fn(() => Promise.resolve()),
    clearCircuit: vi.fn(),
    navigatePoiDetails: vi.fn(),
    applyFilters: vi.fn(),
    refreshVisitedFromCircuits: vi.fn(() => false),
    refreshStepsVisited: vi.fn(),
    refreshCircuitNames: vi.fn(),
}));

vi.mock('../src/mobile-state.js', () => ({ isMobileView: (...a) => h.isMobileView(...a) }));
vi.mock('../src/map.js', () => ({ refreshMapMarkers: (...a) => h.refreshMapMarkers(...a) }));
vi.mock('../src/ui-filters.js', () => ({ populateCircuitsMenu: (...a) => h.populateCircuitsMenu(...a) }));
vi.mock('../src/circuit.js', () => ({
    loadCircuitById: (...a) => h.loadCircuitById(...a),
    clearCircuit: (...a) => h.clearCircuit(...a),
    navigatePoiDetails: (...a) => h.navigatePoiDetails(...a),
    refreshCircuitNames: (...a) => h.refreshCircuitNames(...a),
}));
vi.mock('../src/state.js', () => ({ state: { currentCircuit: [{ properties: { vu: true } }, { properties: {} }] } }));
vi.mock('../src/step-number.js', () => ({ refreshStepsVisited: (...a) => h.refreshStepsVisited(...a) }));
vi.mock('../src/data.js', () => ({ applyFilters: (...a) => h.applyFilters(...a) }));
vi.mock('../src/visited-state.js', () => ({ refreshVisitedFromCircuits: (...a) => h.refreshVisitedFromCircuits(...a) }));

import { eventBus } from '../src/events.js';
import { setupEventBusListeners } from '../src/events-bus.js';

beforeEach(() => {
    vi.clearAllMocks();
    eventBus.listeners = {}; // reset le singleton entre tests
    setupEventBusListeners();
});

describe('events-bus — data:filtered', () => {
    // Mobile : la carte du téléphone écoute elle-même data:filtered
    // (mobile-map.js) ; l'ancien détail du circuit est parti à la PR 8b.
    it('mobile → rien ici (les marqueurs du PC ne sont pas peints)', () => {
        h.isMobileView.mockReturnValue(true);
        eventBus.emit('data:filtered', [{ id: 1 }]);
        expect(h.refreshMapMarkers).not.toHaveBeenCalled();
    });

    it('desktop → rafraîchit les markers carte', () => {
        h.isMobileView.mockReturnValue(false);
        const features = [{ id: 1 }, { id: 2 }];
        eventBus.emit('data:filtered', features);
        expect(h.refreshMapMarkers).toHaveBeenCalledWith(features);
    });

    it('desktop → les étapes du circuit suivent un lieu marqué « visité »', () => {
        h.isMobileView.mockReturnValue(false);
        eventBus.emit('data:filtered', []);
        const isVisited = h.refreshStepsVisited.mock.calls[0][1];
        expect([isVisited(0), !!isVisited(1), !!isVisited(9)]).toEqual([true, false, false]);
        expect(h.refreshCircuitNames).toHaveBeenCalledTimes(1); // et un lieu renommé
    });
});

describe('events-bus — circuits', () => {
    it('circuit:request-load → loadCircuitById avec l\'id', async () => {
        eventBus.emit('circuit:request-load', 'circ-42');
        await Promise.resolve();
        expect(h.loadCircuitById).toHaveBeenCalledWith('circ-42');
    });

    it('circuit:clear → clearCircuit avec le flag silent', () => {
        eventBus.emit('circuit:clear', true);
        expect(h.clearCircuit).toHaveBeenCalledWith(true);
    });

    it('circuit:navigate-poi → navigatePoiDetails avec la direction', () => {
        eventBus.emit('circuit:navigate-poi', 'next');
        expect(h.navigatePoiDetails).toHaveBeenCalledWith('next');
    });

    it('circuit:list-updated → populateCircuitsMenu', () => {
        eventBus.emit('circuit:list-updated');
        expect(h.populateCircuitsMenu).toHaveBeenCalledTimes(1);
    });

    // Fix 17/09/2026 : un circuit supprimé ou restauré change le statut visité
    // de ses lieux — la carte n'est rafraîchie que si un lieu a changé.
    it('circuit:list-updated → recalcul du statut visité ; carte rafraîchie si un lieu change', () => {
        h.refreshVisitedFromCircuits.mockReturnValueOnce(true);
        eventBus.emit('circuit:list-updated');
        expect(h.refreshVisitedFromCircuits).toHaveBeenCalledTimes(1);
        expect(h.applyFilters).toHaveBeenCalledTimes(1);
    });

    it('circuit:list-updated sans changement de statut → pas de rafraîchissement de carte', () => {
        h.refreshVisitedFromCircuits.mockReturnValueOnce(false);
        eventBus.emit('circuit:list-updated');
        expect(h.applyFilters).not.toHaveBeenCalled();
    });
});

describe('events-bus — data:apply-filters', () => {
    it('→ applyFilters', () => {
        eventBus.emit('data:apply-filters');
        expect(h.applyFilters).toHaveBeenCalledTimes(1);
    });
});
