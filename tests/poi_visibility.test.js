import { describe, it, expect, vi, beforeEach } from 'vitest';

// Règle « lieu montré à l'utilisateur » (18/10/2026) : source unique pour la
// carte, la recherche, les catégories mobiles, le menu mobile et le Carnet.

vi.mock('../src/state.js', () => ({ state: { hiddenPoiIds: [], activeFilters: {} } }));

import { state } from '../src/state.js';
import { isDeletedPoi, isHiddenCandidate, isHiddenUnconfirmed, isShownToUser } from '../src/poi-visibility.js';

const place = (id, props = {}, userData) => ({
    type: 'Feature',
    properties: { HW_ID: id, ...props, ...(userData ? { userData } : {}) },
    geometry: { type: 'Point', coordinates: [10.9, 33.8] },
});

beforeEach(() => {
    state.isAdmin = false;
    state.hiddenPoiIds = [];
    state.activeFilters = { introuvableCarte: 'hide' };
});

describe('isDeletedPoi', () => {
    it('vrai pour un lieu inscrit dans hiddenPoiIds (supprimé), faux sinon', () => {
        state.hiddenPoiIds = ['HW-A'];
        expect(isDeletedPoi(place('HW-A'))).toBe(true);
        expect(isDeletedPoi(place('HW-B'))).toBe(false);
    });

    it('hiddenPoiIds absent : rien n\'est supprimé', () => {
        state.hiddenPoiIds = undefined;
        expect(isDeletedPoi(place('HW-A'))).toBe(false);
    });
});

describe('isHiddenUnconfirmed', () => {
    it('masqué quand le filtre est « Masquer » (défaut visiteur)', () => {
        expect(isHiddenUnconfirmed(place('HW-A', { introuvableCarte: true }))).toBe(true);
        expect(isHiddenUnconfirmed(place('HW-B'))).toBe(false);
    });

    it('lit l\'overlay : « Caché aux visiteurs » posé localement compte', () => {
        expect(isHiddenUnconfirmed(place('HW-A', {}, { introuvableCarte: true }))).toBe(true);
    });

    it('filtre « Tous » ou « Afficher seulement » (admin) : pas masqué', () => {
        state.activeFilters = { introuvableCarte: 'all' };
        expect(isHiddenUnconfirmed(place('HW-A', { introuvableCarte: true }))).toBe(false);
        state.activeFilters = { introuvableCarte: 'only' };
        expect(isHiddenUnconfirmed(place('HW-A', { introuvableCarte: true }))).toBe(false);
    });
});

describe('isHiddenCandidate', () => {
    it('candidat à valider : caché hors admin, montré à l\'admin', () => {
        const c = place('HW-A', { candidate: true });
        expect(isHiddenCandidate(c)).toBe(true);
        expect(isShownToUser(c)).toBe(false);
        state.isAdmin = true;
        expect(isHiddenCandidate(c)).toBe(false);
        expect(isShownToUser(c)).toBe(true);
    });

    it('candidat validé (overlay) ou lieu ordinaire : montré', () => {
        expect(isHiddenCandidate(place('HW-A', { candidate: true }, { candidate: false }))).toBe(false);
        expect(isHiddenCandidate(place('HW-B'))).toBe(false);
    });
});

describe('isShownToUser', () => {
    it('ni supprimé ni « Caché aux visiteurs » masqué → montré', () => {
        expect(isShownToUser(place('HW-A'))).toBe(true);
    });

    it('supprimé → pas montré', () => {
        state.hiddenPoiIds = ['HW-A'];
        expect(isShownToUser(place('HW-A'))).toBe(false);
    });

    it('« Caché aux visiteurs » masqué → pas montré', () => {
        expect(isShownToUser(place('HW-A', { introuvableCarte: true }))).toBe(false);
    });
});
