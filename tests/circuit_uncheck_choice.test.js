// @vitest-environment jsdom
// Décocher « Fait » : garder les lieux vus, tout décocher, ou annuler (30/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ setDone: vi.fn(() => Promise.resolve()) }));

vi.mock('../src/circuit.js', () => ({
    clearCircuit: vi.fn(), setCircuitVisitedState: h.setDone, getCircuitTitle: vi.fn(), saveCircuitDraft: vi.fn(),
}));
vi.mock('../src/data.js', () => ({
    applyFilters: vi.fn(), getPoiId: vi.fn(), passesUserFilters: vi.fn(), passesStructuralFilters: vi.fn(), buildPlannedPoiSet: vi.fn(),
}));
vi.mock('../src/database.js', async () => (await import('./helpers/mocks.js')).createDatabaseMock());
vi.mock('../src/backup-auto-local.js', async () => (await import('./helpers/mocks.js')).createBackupAutoLocalMock());
vi.mock('../src/gist-sync.js', () => ({ schedulePush: vi.fn() }));
vi.mock('../src/circuit-store.js', () => ({ persistCircuit: vi.fn() }));
vi.mock('../src/circuit-draft.js', () => ({ writeCircuitDraft: vi.fn() }));

import { handleCircuitVisitedToggle } from '../src/circuit-actions.js';

const click = async (label) => {
    const btn = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === label);
    expect(btn, label).toBeTruthy();
    btn.click();
};

beforeEach(() => { h.setDone.mockClear(); });

describe('handleCircuitVisitedToggle — décocher', () => {
    it('« Garder les lieux vus » : le circuit seul est décoché', async () => {
        const p = handleCircuitVisitedToggle('c1', true);
        await click('Garder les lieux vus');
        expect(await p).toEqual({ success: true, newState: false });
        expect(h.setDone).toHaveBeenCalledWith('c1', false, { keepPlaces: true });
    });

    it('« Tout décocher » : les lieux aussi, comme avant', async () => {
        const p = handleCircuitVisitedToggle('c1', true);
        await click('Tout décocher');
        expect(await p).toEqual({ success: true, newState: false });
        expect(h.setDone).toHaveBeenCalledWith('c1', false, { keepPlaces: false });
    });

    it('« Annuler » : rien ne bouge', async () => {
        const p = handleCircuitVisitedToggle('c1', true);
        await click('Annuler');
        expect(await p).toEqual({ success: false });
        expect(h.setDone).not.toHaveBeenCalled();
    });
});
