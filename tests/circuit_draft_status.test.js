// L'étiquette du circuit qu'on crée ou modifie (circuit-draft.js, 29/12/2026) :
// le brouillon est sauvegardé, le circuit ne l'est qu'avec « Itinéraire ».
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/database.js', () => ({ saveAppState: vi.fn(), saveCircuit: vi.fn(), deleteCircuitById: vi.fn(), getAppState: vi.fn(), getAllCircuitsForMap: vi.fn() }));

import { state } from '../src/state.js';
import { draftStatusText, noteCircuitDraft, noteEditingStarted } from '../src/circuit-draft.js';
import { persistCircuit } from '../src/circuit-store.js';

const poi = (id) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [4, 50] }, properties: { HW_ID: id } });
const draft = (ids, more = {}) => ({ circuitId: 'c1', poiIds: ids, description: '', transport: {}, ...more });
const UNSAVED = 'Brouillon sauvegardé · circuit à enregistrer';

beforeEach(() => {
    state.currentMapId = 'charleroi';
    state.myCircuits = [];
    state.officialCircuits = [{ id: 'c1', name: 'Boucle', poiIds: ['a', 'b'], description: '' }];
    state.activeCircuitId = 'c1';
    state.editingMode = true;
    state.currentCircuit = [poi('a'), poi('b')];
    noteEditingStarted();
    noteCircuitDraft(null);
});

describe('draftStatusText', () => {
    it('nouveau circuit : vide, puis avec un lieu', () => {
        state.activeCircuitId = null;
        state.currentCircuit = [];
        expect(draftStatusText()).toBe('Nouveau circuit');
        state.currentCircuit = [poi('a')];
        expect(draftStatusText()).toBe(UNSAVED);
    });

    it('ouvert en modification, rien de changé', () => {
        noteCircuitDraft(draft(['a', 'b']));
        expect(draftStatusText()).toBe('Modification');
    });

    it('un lieu ajouté, puis le circuit enregistré, puis rouvert', async () => {
        state.currentCircuit = [poi('a'), poi('x'), poi('b')];
        noteCircuitDraft(draft(['a', 'x', 'b']));
        expect(draftStatusText()).toBe(UNSAVED);

        await persistCircuit({ id: 'c1', name: 'Boucle', poiIds: ['a', 'x', 'b'], description: '' });
        noteCircuitDraft(draft(['a', 'x', 'b']));
        expect(draftStatusText()).toBe('Circuit enregistré');

        noteEditingStarted();
        expect(draftStatusText()).toBe('Modification');
    });

    it('enregistré puis changé de nouveau : à enregistrer', async () => {
        await persistCircuit({ id: 'c1', name: 'Boucle', poiIds: ['a', 'b'], description: '' });
        state.currentCircuit = [poi('b'), poi('a')];
        expect(draftStatusText()).toBe(UNSAVED);
    });

    it('le transport seul a changé : à enregistrer', () => {
        noteCircuitDraft(draft(['a', 'b'], { transport: { allerTemps: '10' } }));
        expect(draftStatusText()).toBe(UNSAVED);
    });

    it('le brouillon d\'un autre circuit ne compte pas', () => {
        state.officialCircuits.push({ id: 'c2', name: 'Autre', poiIds: ['z'] });
        noteCircuitDraft({ ...draft(['z', 'y']), circuitId: 'c2' });
        expect(draftStatusText()).toBe('Modification');
    });
});
