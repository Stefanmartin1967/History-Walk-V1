// walk_notes.test.js — les notes de balade (« Saisie sur le terrain », PR B1,
// 19/12/2026) : la note neuve, l'enregistrement sur l'appareil, l'envoi au
// dépôt privé (admin avec jeton) et sa reprise au retour du réseau.

import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({
    store: {},
    state: { isAdmin: true, currentMapId: 'djerba' },
    token: 'jeton',
    offline: false,
    networkBack: [],
    write: null,
    emit: null,
}));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/database.js', () => ({
    getAppState: vi.fn(async (k) => (k in h.store ? structuredClone(h.store[k]) : undefined)),
    saveAppState: vi.fn(async (k, v) => { h.store[k] = structuredClone(v); }),
}));
vi.mock('../src/github-sync.js', () => ({ getStoredToken: () => h.token }));
vi.mock('../src/network-status.js', () => ({
    isOffline: () => h.offline,
    onNetworkBack: (fn) => { h.networkBack.push(fn); },
}));
vi.mock('../src/private-notes.js', () => ({ writeWalkNoteFile: (...a) => h.write(...a) }));
vi.mock('../src/events.js', () => ({ eventBus: { emit: (...a) => h.emit(...a) } }));

const wn = await import('../src/walk-notes.js');

const NOW = new Date('2026-12-19T10:42:00Z');
const note = (over = {}) => wn.newWalkNote({ text: 'Passage barré', mapId: 'djerba', now: NOW, ...over });

beforeEach(() => {
    h.store = {};
    h.state.isAdmin = true;
    h.token = 'jeton';
    h.offline = false;
    h.write = vi.fn(async () => {});
    h.emit = vi.fn();
});

describe('newWalkNote', () => {
    it('le texte, la destination, l\'heure ; l\'endroit et le circuit s\'ils sont connus', () => {
        const n = wn.newWalkNote({
            text: '  Passage barré  ', mapId: 'djerba', now: NOW,
            latLng: [33.79951234, 10.89951234], accuracy: 6.4,
            circuit: { id: 'c1', name: 'Les mosquées d\'Erriadh' },
        });
        expect(n).toMatchObject({
            mapId: 'djerba', text: 'Passage barré', at: '2026-12-19T10:42:00.000Z',
            lat: 33.799512, lng: 10.899512, acc: 6,
            circuitId: 'c1', circuit: 'Les mosquées d\'Erriadh',
        });
        expect(n.id).toMatch(/^bn_[a-z0-9]+_[a-z0-9]+$/);
    });

    it('sans position ni circuit : ni endroit ni circuit', () => {
        const n = note();
        expect(n).not.toHaveProperty('lat');
        expect(n).not.toHaveProperty('circuitId');
    });

    it('deux notes à la même heure ont deux identifiants', () => {
        expect(note().id).not.toBe(note().id);
    });
});

describe('addWalkNote', () => {
    it('admin avec jeton et réseau : gardée, envoyée, marquée envoyée', async () => {
        const n = note();
        expect(await wn.addWalkNote(n)).toBe('sent');
        expect(h.write).toHaveBeenCalledWith(n); // sans l'état local « sent »
        expect(await wn.listWalkNotes()).toEqual([{ ...n, sent: true }]);
        expect(h.emit).toHaveBeenCalledWith('walknotes:changed');
        expect(await wn.pendingWalkNotes()).toBe(0);
    });

    it('sans réseau : gardée, en attente', async () => {
        h.offline = true;
        expect(await wn.addWalkNote(note())).toBe('pending');
        expect(h.write).not.toHaveBeenCalled();
        expect(await wn.pendingWalkNotes()).toBe(1);
    });

    it('envoi raté : gardée, en attente', async () => {
        h.write = vi.fn(async () => { throw Object.assign(new Error('réseau'), { status: 0 }); });
        expect(await wn.addWalkNote(note())).toBe('pending');
        expect(await wn.pendingWalkNotes()).toBe(1);
    });

    it('le fichier existe déjà (envoi arrivé, réponse perdue) : compté envoyé', async () => {
        h.write = vi.fn(async () => { throw Object.assign(new Error('existe'), { status: 422 }); });
        expect(await wn.addWalkNote(note())).toBe('sent');
        expect(await wn.pendingWalkNotes()).toBe(0);
    });

    it('un visiteur : gardée sur le téléphone, rien n\'est envoyé', async () => {
        h.state.isAdmin = false;
        expect(await wn.addWalkNote(note())).toBe('local');
        expect(h.write).not.toHaveBeenCalled();
        expect(await wn.listWalkNotes()).toHaveLength(1);
        expect(await wn.pendingWalkNotes()).toBe(0);
    });

    it('l\'admin sans jeton : gardée sur le téléphone', async () => {
        h.token = null;
        expect(await wn.addWalkNote(note())).toBe('local');
        expect(h.write).not.toHaveBeenCalled();
    });

    it('deux notes enregistrées ensemble : aucune ne se perd', async () => {
        h.offline = true;
        await Promise.all([wn.addWalkNote(note()), wn.addWalkNote(note())]);
        expect(await wn.listWalkNotes()).toHaveLength(2);
    });
});

describe('listWalkNotes', () => {
    it('par destination', async () => {
        h.offline = true;
        await wn.addWalkNote(note());
        await wn.addWalkNote(note({ mapId: 'charleroi' }));
        expect(await wn.listWalkNotes('djerba')).toHaveLength(1);
        expect(await wn.listWalkNotes()).toHaveLength(2);
    });
});

describe('sendPendingWalkNotes', () => {
    it('au retour du réseau : les notes en attente partent, toutes destinations', async () => {
        h.offline = true;
        await wn.addWalkNote(note());
        await wn.addWalkNote(note({ mapId: 'charleroi' }));
        h.offline = false;
        wn.initWalkNoteSync();
        await vi.waitFor(() => expect(h.write).toHaveBeenCalledTimes(2));
        await vi.waitFor(async () => expect(await wn.pendingWalkNotes()).toBe(0));
        // Abonné au retour du réseau.
        expect(h.networkBack).toHaveLength(1);
    });

    it('un envoi raté arrête la passe : la suite attendra', async () => {
        h.offline = true;
        await wn.addWalkNote(note());
        await wn.addWalkNote(note());
        h.offline = false;
        h.write = vi.fn(async () => { throw Object.assign(new Error('réseau'), { status: 0 }); });
        expect(await wn.sendPendingWalkNotes()).toBe(0);
        expect(h.write).toHaveBeenCalledTimes(1);
        expect(await wn.pendingWalkNotes()).toBe(2);
    });

    it('une note déjà envoyée ne repart pas', async () => {
        await wn.addWalkNote(note());
        h.write.mockClear();
        expect(await wn.sendPendingWalkNotes()).toBe(0);
        expect(h.write).not.toHaveBeenCalled();
    });
});
