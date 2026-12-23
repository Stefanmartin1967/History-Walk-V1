// @vitest-environment jsdom

import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';

// 23/12/2026 — la description d'un circuit enregistré se modifie seule. Avant,
// elle n'entrait dans le circuit qu'en enregistrant un tracé.

const { sharedState } = vi.hoisted(() => ({
    sharedState: { isAdmin: true, activeCircuitId: null, officialCircuits: [], myCircuits: [] },
}));

const saveCircuitDraft = vi.fn();
const persistCircuit = vi.fn(async () => {});
const showToast = vi.fn();
const emit = vi.fn();

vi.mock('../src/state.js', () => ({ state: sharedState, setCustomDraftName: vi.fn() }));
vi.mock('../src/ui-dom.js', () => ({ DOM: {} }));
vi.mock('../src/circuit.js', () => ({
    saveCircuitDraft: (...a) => saveCircuitDraft(...a),
    isCircuitCompleted: vi.fn(() => false),
}));
vi.mock('../src/circuit-view.js', () => ({ updateTransportSummary: vi.fn() }));
vi.mock('../src/circuit-actions.js', () => ({
    handleCircuitVisitedToggle: vi.fn(),
    setCircuitHidden: vi.fn(),
    warnIfNameTaken: vi.fn(() => false),
}));
vi.mock('../src/circuit-store.js', () => ({ persistCircuit: (...a) => persistCircuit(...a) }));
vi.mock('../src/data.js', () => ({ getPoiId: vi.fn() }));
vi.mock('../src/gpx.js', () => ({ generateAndDownloadGPX: vi.fn() }));
vi.mock('../src/toast.js', () => ({ showToast: (...a) => showToast(...a) }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/events.js', () => ({ eventBus: { on: vi.fn(), emit: (...a) => emit(...a), off: vi.fn() } }));

import { initCircuitPageEvents } from '../src/ui-circuit-page-events.js';

const $ = (id) => document.getElementById(id);
const display = () => $('circuit-description-display');
const area = () => $('circuit-description');
const flush = () => new Promise(r => setTimeout(r, 0));

const official = () => ({
    id: 'HW-OFF', name: 'Circuit de A à B', description: 'Ancien texte',
    poiIds: ['a', 'b'], realTrack: [[33.8, 10.8], [33.9, 10.9]], ascend: 12,
    routing: { variant: 'direct' }, waypoints: [{ seg: 0 }], isOfficial: true,
});

function show(circuit, mode = 'consult') {
    $('circuit-panel').setAttribute('data-mode', mode);
    sharedState.activeCircuitId = circuit ? circuit.id : null;
    const text = circuit?.description || '';
    display().textContent = text;
    display().hidden = !text;
    area().value = text;
    area().hidden = true;
}

beforeAll(() => {
    document.body.innerHTML = `
        <div id="circuit-panel" data-mode="consult">
            <p id="circuit-description-display"></p>
            <span id="circuit-desc-placeholder" hidden></span>
            <textarea id="circuit-description" hidden></textarea>
        </div>`;
    initCircuitPageEvents();
});

beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    sharedState.isAdmin = true;
    sharedState.officialCircuits = [official()];
    sharedState.myCircuits = [];
});

describe('description d\'un circuit enregistré', () => {
    it('consultation admin : seule la description change, le reste est intact', async () => {
        show(official());
        display().click();
        expect(area().hidden).toBe(false);
        area().value = '  Nouveau texte ';
        area().blur();
        await flush();

        expect(persistCircuit).toHaveBeenCalledTimes(1);
        expect(persistCircuit).toHaveBeenCalledWith({ ...official(), description: 'Nouveau texte' });
        expect(display().textContent).toBe('Nouveau texte');
        expect(emit).toHaveBeenCalledWith('circuit:list-updated');
    });

    it('pendant l\'édition aussi, sans attendre un tracé', async () => {
        show(official(), 'create');
        display().click();
        area().value = 'Nouveau texte';
        area().blur();
        await flush();
        expect(persistCircuit).toHaveBeenCalledWith({ ...official(), description: 'Nouveau texte' });
        expect(saveCircuitDraft).toHaveBeenCalled();
    });

    it('texte inchangé ou Échap : rien n\'est enregistré', async () => {
        show(official());
        display().click();
        area().blur();
        display().click();
        area().value = 'Saisie abandonnée';
        area().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await flush();
        expect(persistCircuit).not.toHaveBeenCalled();
        expect(display().textContent).toBe('Ancien texte');
    });

    it('officiel chez un non-admin : le champ ne s\'ouvre pas', () => {
        sharedState.isAdmin = false;
        show(official());
        display().click();
        expect(area().hidden).toBe(true);
    });

    it('son propre circuit, non-admin : modifiable', async () => {
        sharedState.isAdmin = false;
        const mine = { ...official(), id: 'HW-MIEN', isOfficial: false };
        sharedState.myCircuits = [mine];
        show(mine);
        display().click();
        area().value = 'À moi';
        area().blur();
        await flush();
        expect(persistCircuit).toHaveBeenCalledWith({ ...mine, description: 'À moi' });
    });

    it('nouveau circuit : brouillon seulement', async () => {
        show(null, 'create');
        $('circuit-desc-placeholder').click();
        area().value = 'Brouillon';
        area().blur();
        await flush();
        expect(saveCircuitDraft).toHaveBeenCalled();
        expect(persistCircuit).not.toHaveBeenCalled();
    });

    it('échec d\'écriture : signalé, pas de confirmation', async () => {
        persistCircuit.mockRejectedValueOnce(new Error('disque plein'));
        show(official());
        display().click();
        area().value = 'Nouveau texte';
        area().blur();
        await flush();
        expect(showToast).toHaveBeenCalledTimes(1);
        expect(showToast.mock.calls[0][1]).toBe('error');
        expect(emit).not.toHaveBeenCalled();
    });
});
