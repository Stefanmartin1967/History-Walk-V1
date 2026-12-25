// @vitest-environment jsdom
// Le bouton sous les étapes d'un circuit, sur PC (« Ne plus créer de circuit »,
// « Supprimer ce brouillon », « Fermer ce circuit »…).

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ clearCircuit: vi.fn(), tab: vi.fn() }));
vi.mock('../src/circuit.js', () => ({ clearCircuit: h.clearCircuit }));
vi.mock('../src/state.js', () => ({ state: { currentCircuit: [] } }));
vi.mock('../src/ui-circuit-editor.js', () => ({ toggleCircuitCreationMode: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: vi.fn() }));
vi.mock('../src/ui-sidebar.js', () => ({ switchSidebarTab: h.tab }));

import { setupGlobalEventListeners } from '../src/events-global.js';

beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '<button id="btn-clear-circuit"></button>';
    setupGlobalEventListeners();
});

const click = async () => {
    document.getElementById('btn-clear-circuit').click();
    await Promise.resolve();
    await Promise.resolve();
};

describe('fermer un circuit', () => {
    it('ramène à « Mes Circuits »', async () => {
        h.clearCircuit.mockResolvedValue(true);
        await click();
        expect(h.clearCircuit).toHaveBeenCalledWith(true);
        expect(h.tab).toHaveBeenCalledWith('explorer');
    });

    it('« Garder » ou « Continuer » : on reste où on est', async () => {
        h.clearCircuit.mockResolvedValue(false);
        await click();
        expect(h.tab).not.toHaveBeenCalled();
    });
});
