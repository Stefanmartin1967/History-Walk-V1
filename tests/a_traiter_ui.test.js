// @vitest-environment jsdom
// a_traiter_ui.test.js — l'écran « À traiter » du Centre de contrôle (PR C1,
// 19/12/2026) : balade par balade, « Traitée », « Ouvrir la fiche », « Voir
// sur la carte », l'état vide et les notes illisibles.

import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    state: { loadedFeatures: [], hiddenPoiIds: [], currentMapId: 'djerba' },
    token: 'jeton',
    files: [],
    notes: {},
    listFails: false,
    removeFails: false,
    emit: null,
    popup: null,
    setView: null,
    toast: null,
    plan: null,
    joined: [],
    forgotten: [],
    opened: [],
}));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/events.js', () => ({ eventBus: { emit: (...a) => h.emit(...a) } }));
vi.mock('../src/toast.js', () => ({ showToast: (...a) => h.toast(...a) }));
vi.mock('../src/github-sync.js', () => ({ getStoredToken: () => h.token }));
vi.mock('../src/map.js', () => ({
    map: { setView: (...a) => h.setView(...a), getZoom: () => 14 },
}));
vi.mock('leaflet', () => ({
    default: {
        popup: (opts) => {
            const p = { opts, setLatLng(ll) { p.ll = ll; return p; }, setContent(c) { p.content = c; return p; }, openOn() { h.popup = p; return p; } };
            return p;
        },
    },
}));
vi.mock('../src/private-notes.js', () => ({
    listWalkNoteFiles: async () => {
        if (h.listFails) throw new Error('réseau');
        return h.files;
    },
    readWalkNoteFile: async (mapId, id) => h.notes[id] ?? null,
    removeWalkNoteFile: vi.fn(async () => {
        if (h.removeFails) throw new Error('HTTP 409');
    }),
}));

// « Ajouter ici » (PR C2) : la place calculée et les écritures, simulées.
vi.mock('../src/a-traiter-circuit.js', () => ({
    planJoin: async () => h.plan,
    joinCircuit: async (place, plan) => { h.joined.push([place.id, plan.index]); },
    forgetJoin: async (place) => { h.forgotten.push(place.id); },
    openCircuit: async (id) => { h.opened.push(id); },
}));

const ui = await import('../src/a-traiter-ui.js');

const ERRIADH_NOTE = {
    id: 'bn_1', text: 'Passage barré par une nouvelle construction', at: '2026-12-14T10:42:00',
    lat: 33.8, lng: 10.9, circuitId: 'c1', circuit: 'Les mosquées d\'Erriadh',
};
const LOOSE_NOTE = { id: 'bn_2', text: 'Panneau à rephotographier', at: '2026-12-15T16:05:00' };
const puits = {
    properties: {
        HW_ID: 'p1', 'Nom du site FR': 'Puits (provisoire)', introuvableCarte: true,
        terrainDate: '2026-12-14', terrainCircuitId: 'c1', terrainCircuit: 'Les mosquées d\'Erriadh',
    },
    geometry: { type: 'Point', coordinates: [10.9, 33.8] },
};
const other = { properties: { HW_ID: 'x', 'Nom du site FR': 'Autre' }, geometry: { type: 'Point', coordinates: [10.9, 33.8] } };

let container, onBack, close;
const $ = (sel) => container.querySelector(sel);
const $$ = (sel) => [...container.querySelectorAll(sel)];
const settle = () => new Promise((r) => { setTimeout(r, 0); });

async function open() {
    await ui.renderATraiterPanel(container, { backLabel: 'Outils', onBack, close });
}

beforeEach(() => {
    document.body.innerHTML = '<div id="cc"></div>';
    container = document.getElementById('cc');
    onBack = vi.fn();
    close = vi.fn();
    h.state.loadedFeatures = [other, puits];
    h.state.hiddenPoiIds = [];
    h.token = 'jeton';
    h.files = [{ id: 'bn_1', sha: 's1' }, { id: 'bn_2', sha: 's2' }];
    h.notes = { bn_1: ERRIADH_NOTE, bn_2: LOOSE_NOTE };
    h.listFails = false;
    h.removeFails = false;
    h.emit = vi.fn();
    h.popup = null;
    h.setView = vi.fn();
    h.toast = vi.fn();
    h.plan = null;
    h.joined = [];
    h.forgotten = [];
    h.opened = [];
});

describe('l\'écran « À traiter »', () => {
    it('balade par balade : le résumé, le circuit et son jour, ses notes et ses lieux', async () => {
        await open();
        expect($('.cc-at-summary').textContent).toBe('1 lieu à valider, 2 notes de balade. Rien de tout ça n\'est visible des visiteurs.');
        const titles = $$('.cc-at-walk-title').map((t) => t.textContent);
        expect(titles).toEqual(['Sans circuit', 'Les mosquées d\'Erriadh']); // le 15/12, puis le 14/12
        const erriadh = $$('.cc-at-walk')[1];
        expect(erriadh.querySelector('.cc-at-walk-sub').textContent).toContain('1 lieu créé · 1 note');
        expect(erriadh.querySelector('.cc-at-text').textContent).toBe('Passage barré par une nouvelle construction');
        expect(erriadh.querySelector('.cc-at-name').textContent).toBe('Puits (provisoire)');
        expect(erriadh.querySelector('.cc-at-chip').textContent).toContain('Caché aux visiteurs');
        expect(erriadh.querySelector('.cc-at-hint').textContent).toBe('Caché aux visiteurs : à valider avant de l\'ajouter au circuit.');
        // Une note sans endroit n'a pas « Voir sur la carte ».
        const loose = $$('.cc-at-walk')[0];
        expect(loose.querySelector('[data-see]')).toBeNull();
        expect(loose.querySelector('[data-done]')).not.toBeNull();
        expect($('.cc-at-foot').textContent).toBe('Rien n\'est publié depuis cet écran.');
    });

    it('« Traitée » : la note quitte le dépôt et l\'écran', async () => {
        await open();
        $('[data-done="bn_2"]').click();
        await settle();
        expect($('[data-done="bn_2"]')).toBeNull();
        expect($('.cc-at-summary').textContent).toContain('1 lieu à valider, 1 note de balade');
    });

    it('« Traitée » refusée : la note reste, un message le dit', async () => {
        h.removeFails = true;
        await open();
        $('[data-done="bn_1"]').click();
        await settle();
        expect($('[data-done="bn_1"]')).not.toBeNull();
        expect($('[data-done="bn_1"]').disabled).toBe(false);
        expect(h.toast).toHaveBeenCalledWith('Note non retirée : HTTP 409', 'error');
    });

    it('« Ouvrir la fiche » : le Centre de contrôle se ferme, la fiche du lieu s\'ouvre', async () => {
        await open();
        $('[data-open]').click();
        expect(close).toHaveBeenCalled();
        expect(h.emit).toHaveBeenCalledWith('poi:open-details', { featureId: 1 });
    });

    it('« Voir sur la carte » : la carte va à l\'endroit noté, la note dans une bulle', async () => {
        await open();
        $('[data-see="bn_1"]').click();
        expect(close).toHaveBeenCalled();
        expect(h.setView).toHaveBeenCalledWith([33.8, 10.9], 18);
        expect(h.popup.ll).toEqual([33.8, 10.9]);
        expect(h.popup.content).toContain('Passage barré par une nouvelle construction');
        expect(h.popup.content).toContain('Les mosquées d');
        expect(h.popup.content).toContain('Erriadh');
    });

    it('le retour : vers l\'onglet d\'où l\'on vient', async () => {
        await open();
        expect($('[data-back]').textContent).toContain('Outils');
        $('[data-back]').click();
        expect(onBack).toHaveBeenCalled();
    });

    it('rien à traiter : l\'écran vide', async () => {
        h.files = [];
        h.state.loadedFeatures = [other];
        await open();
        expect($('.cc-empty-title').textContent).toBe('Rien à traiter');
        expect($('.cc-at-walk')).toBeNull();
    });

    it('notes illisibles : le message et « Réessayer » ; les lieux restent', async () => {
        h.listFails = true;
        await open();
        expect($('.cc-conflict-banner').textContent).toContain('n\'ont pas pu être lues');
        expect($('.cc-at-name').textContent).toBe('Puits (provisoire)');
        h.listFails = false;
        $('[data-retry]').click();
        await vi.waitFor(() => expect($$('.cc-at-note')).toHaveLength(2));
        expect($('.cc-conflict-banner')).toBeNull();
    });

    it('sans jeton : les notes ne sont pas lues, et il le dit', async () => {
        h.token = null;
        await open();
        expect($('.cc-conflict-banner').textContent).toContain('Jeton GitHub manquant');
        expect($$('.cc-at-note')).toHaveLength(0);
        expect($('.cc-at-name')).not.toBeNull();
    });

    it('sans jeton ni lieu : pas de « Rien à traiter » (des notes peuvent attendre), pas de « Réessayer »', async () => {
        h.token = null;
        h.state.loadedFeatures = [other];
        await open();
        expect($('.cc-empty')).toBeNull();
        expect($('.cc-at-summary').textContent).toBe('Aucun lieu créé sur le terrain à valider.');
        expect($('[data-retry]')).toBeNull();
    });
});

// PR C2 (19/12/2026) : un lieu validé né pendant un circuit.
describe('un lieu à ajouter à son circuit', () => {
    const ferme = {
        properties: {
            HW_ID: 'p2', 'Nom du site FR': 'Ferme de la Tour', introuvableCarte: false,
            terrainCircuitId: 'c1', terrainCircuit: 'Boucle de la Belle-Motte', terrainNextStep: 'B',
        },
        geometry: { type: 'Point', coordinates: [4.45, 50.41] },
    };
    const okPlan = (extra = {}) => ({
        status: 'ok', circuit: { id: 'c1', name: 'Boucle de la Belle-Motte' }, index: 4, far: false, distM: 8, how: 'step',
        before: { n: 4, name: 'Chapelle Saint-Roch' }, after: { n: 5, name: 'Château' }, ...extra,
    });

    beforeEach(() => {
        h.files = [];
        h.state.loadedFeatures = [other, ferme];
    });

    it('où il irait, et « Ajouter ici » / « Ne pas ajouter »', async () => {
        h.plan = okPlan();
        await open();
        expect($('.cc-at-summary').textContent).toContain('1 lieu à ajouter à son circuit');
        expect($('.cc-at-walk-title').textContent).toBe('Boucle de la Belle-Motte');
        expect($('.cc-at-walk-sub').textContent).toBe('1 lieu à ajouter');
        expect($('.cc-at-hint').textContent).toBe('À ajouter entre l\'étape 4 · Chapelle Saint-Roch et l\'étape 5 · Château.');
        expect($('[data-join]')).not.toBeNull();
        expect($('[data-forget]').textContent).toBe('Ne pas ajouter');
    });

    it('« Ajouter ici » : ajouté à cette place, le lieu quitte la liste, le retour le sait', async () => {
        h.plan = okPlan();
        await open();
        $('[data-join]').click();
        await vi.waitFor(() => expect($('.cc-at-done')).not.toBeNull());
        expect(h.joined).toEqual([['p2', 4]]);
        expect($('.cc-at-done').textContent).toContain('« Ferme de la Tour » ajouté à « Boucle de la Belle-Motte » : il partira avec « Tout publier ».');
        expect($('[data-join]')).toBeNull();
        $('[data-back]').click();
        expect(onBack).toHaveBeenCalledWith(true);
    });

    it('« Ne pas ajouter » : le lieu oublie son circuit', async () => {
        h.plan = okPlan();
        await open();
        $('[data-forget]').click();
        await vi.waitFor(() => expect(h.forgotten).toEqual(['p2']));
        expect(h.joined).toEqual([]);
        await vi.waitFor(() => expect($('.cc-at-done').textContent).toContain('ne sera pas ajouté'));
    });

    it('loin du tracé : il le dit, « Ouvrir le circuit » au lieu d\'« Ajouter ici »', async () => {
        h.plan = okPlan({ far: true, distM: 123.4 });
        await open();
        expect($('.cc-at-hint').textContent).toBe('À 123 m du tracé : il faudra le retracer (place prévue : entre l\'étape 4 · Chapelle Saint-Roch et l\'étape 5 · Château).');
        expect($('[data-join]')).toBeNull();
        $('[data-circuit]').click();
        await vi.waitFor(() => expect(h.opened).toEqual(['c1']));
        expect(close).toHaveBeenCalled();
    });

    it('le circuit n\'existe plus, ou le lieu y est déjà', async () => {
        h.plan = { status: 'missing' };
        await open();
        expect($('.cc-at-hint').textContent).toBe('Le circuit « Boucle de la Belle-Motte » n\'existe plus sur ce poste.');
        expect($('[data-forget]').textContent).toBe('Ne pas ajouter');
        h.plan = { status: 'already', circuit: { id: 'c1' } };
        await open();
        expect($('.cc-at-hint').textContent).toBe('Déjà dans le circuit.');
        expect($('[data-forget]').textContent).toBe('C\'est fait');
    });

    it('caché de nouveau : à rendre visible d\'abord, « Ouvrir la fiche » seul', async () => {
        h.state.loadedFeatures = [other, { ...ferme, properties: { ...ferme.properties, introuvableCarte: true } }];
        await open();
        expect($('.cc-at-hint').textContent).toBe('Caché aux visiteurs : à rendre visible avant de l\'ajouter au circuit.');
        expect($('[data-open]')).not.toBeNull();
        expect($('[data-join]')).toBeNull();
    });

    it('le retour sans rien changer : « changed » à false', async () => {
        h.plan = okPlan();
        await open();
        $('[data-back]').click();
        expect(onBack).toHaveBeenCalledWith(false);
    });
});
