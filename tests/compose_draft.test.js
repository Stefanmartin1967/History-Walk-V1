// Le circuit qu'on prépare sur le téléphone (compose-draft.js, 24/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    state: { currentMapId: 'djerba', loadedFeatures: [] },
    store: {},
    save: vi.fn(async (k, v) => { h.store[k] = v; }),
}));
vi.mock('../src/state.js', () => ({ state: h.state, MAX_CIRCUIT_POINTS: 4 }));
vi.mock('../src/utils.js', () => ({ getPoiId: (f) => f.id }));
vi.mock('../src/database.js', () => ({
    getAppState: async (k) => h.store[k] ?? null,
    saveAppState: h.save,
}));

const KEY = 'monCircuit_djerba';
let d;
const ids = () => d.draftSteps().map((f) => f.id);

beforeEach(async () => {
    vi.resetModules();
    h.store = {};
    h.save.mockClear();
    h.state.currentMapId = 'djerba';
    h.state.loadedFeatures = ['a', 'b', 'c', 'e', 'f'].map((id) => ({ id }));
    d = await import('../src/compose-draft.js');
});

describe('lecture', () => {
    it('sans brouillon : prêt, rien à reprendre', async () => {
        expect(d.isDraftReady()).toBe(false);
        await d.loadDraft();
        expect(d.isDraftReady()).toBe(true);
        expect([d.isComposing(), d.isPaused()]).toEqual([false, false]);
    });

    it('rouvert : en pause, avec ses lieux et sa boucle ; un lieu disparu quitte la liste', async () => {
        h.store[KEY] = { ids: ['a', 'parti', 'b'], loop: true };
        await d.loadDraft();
        expect([d.isComposing(), d.isPaused()]).toEqual([false, true]);
        expect(ids()).toEqual(['a', 'b']);
        expect(d.isLoop()).toBe(true);
        d.startDraft();
        expect([d.isComposing(), d.isPaused()]).toEqual([true, false]);
        expect(ids()).toEqual(['a', 'b']);
    });

    it('lieux pas encore chargés : rien n\'est lu, donc rien n\'est perdu', async () => {
        h.store[KEY] = { ids: ['a'], loop: false };
        h.state.loadedFeatures = [];
        await d.loadDraft();
        expect(d.isDraftReady()).toBe(false);
        expect(h.save).not.toHaveBeenCalled();
    });

    it('un brouillon par destination', async () => {
        await d.loadDraft();
        d.addToDraft('a');
        h.state.currentMapId = 'charleroi';
        expect(d.isDraftReady()).toBe(false);
        await d.loadDraft();
        expect(d.isComposing()).toBe(false);
        expect(h.store[KEY].ids).toEqual(['a']);
    });
});

describe('composer', () => {
    beforeEach(() => d.loadDraft());

    it('ajoute dans l\'ordre, une seule fois chaque lieu', () => {
        expect(d.addToDraft('a')).toBe(true);
        expect(d.addToDraft('b')).toBe(true);
        expect(d.addToDraft('a')).toBe(false);
        expect(ids()).toEqual(['a', 'b']);
        expect(d.indexInDraft('b')).toBe(1);
        expect(h.store[KEY]).toMatchObject({ ids: ['a', 'b'], loop: false });
    });

    it('déplace une étape ; un rang hors de la liste ne fait rien', () => {
        ['a', 'b', 'c'].forEach(d.addToDraft);
        d.moveInDraft(2, 0);
        expect(ids()).toEqual(['c', 'a', 'b']);
        d.moveInDraft(0, -1);
        d.moveInDraft(2, 3);
        expect(ids()).toEqual(['c', 'a', 'b']);
    });

    it('la boucle compte dans le maximum, et tombe sous deux lieux', () => {
        d.addToDraft('a');
        d.setLoop(true);
        expect(d.isLoop()).toBe(false);
        d.addToDraft('b');
        d.addToDraft('c');
        d.setLoop(true);
        expect(d.isDraftFull()).toBe(true); // 3 lieux + le retour = 4
        expect(d.addToDraft('e')).toBe(false);
        d.removeFromDraft('a');
        d.removeFromDraft('b');
        expect(d.isLoop()).toBe(false);
    });

    it('au maximum sans boucle : plus de boucle possible', () => {
        ['a', 'b', 'c', 'e'].forEach(d.addToDraft);
        d.setLoop(true);
        expect(d.isLoop()).toBe(false);
    });

    it('dernier lieu retiré : on compose encore, mais rien n\'est gardé pour demain', () => {
        d.addToDraft('a');
        d.removeFromDraft('a');
        expect(d.isComposing()).toBe(true);
        expect(h.store[KEY]).toBeNull();
    });

    it('un lieu supprimé pendant la préparation quitte la liste', () => {
        ['a', 'b', 'c'].forEach(d.addToDraft);
        h.state.loadedFeatures = h.state.loadedFeatures.filter((f) => f.id !== 'b');
        expect(ids()).toEqual(['a', 'c']);
        expect(h.store[KEY].ids).toEqual(['a', 'c']);
    });

    it('la croix garde les lieux ; sans lieu, rien ne reste en pause', () => {
        d.startDraft();
        d.pauseDraft();
        expect([d.isComposing(), d.isPaused()]).toEqual([false, false]);
        d.addToDraft('a');
        d.pauseDraft();
        expect([d.isComposing(), d.isPaused()]).toEqual([false, true]);
        expect(h.store[KEY].ids).toEqual(['a']);
    });

    it('« Annuler » remet le lieu à son rang, et la boucle', () => {
        ['a', 'b'].forEach(d.addToDraft);
        d.setLoop(true);
        const undo = d.removeFromDraft('a');
        expect(d.isLoop()).toBe(false);
        undo();
        expect(ids()).toEqual(['a', 'b']);
        expect(d.isLoop()).toBe(true);
        undo(); // une seule fois
        expect(ids()).toEqual(['a', 'b']);
    });

    it('« Annuler », le brouillon supprimé entre-temps : rien ne revient', () => {
        ['a', 'b'].forEach(d.addToDraft);
        const undo = d.removeFromDraft('a');
        d.clearDraft();
        undo();
        expect(ids()).toEqual([]);
    });

    it('supprimer efface tout', () => {
        d.addToDraft('a');
        d.clearDraft();
        expect(d.isComposing()).toBe(false);
        expect(h.store[KEY]).toBeNull();
    });
});
