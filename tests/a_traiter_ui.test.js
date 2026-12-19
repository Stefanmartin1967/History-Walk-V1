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
