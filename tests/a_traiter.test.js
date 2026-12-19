// a_traiter.test.js — « À traiter » (« Saisie sur le terrain », PR C1,
// 19/12/2026) : les lieux de terrain, les notes du dépôt privé, et leur
// rangement balade par balade (Design 3B).

import { describe, it, expect, beforeEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ files: [], notes: {}, removed: [], listFails: false, token: 'jeton', state: { loadedFeatures: [], hiddenPoiIds: [], currentMapId: 'djerba' } }));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/github-sync.js', () => ({ getStoredToken: () => h.token }));

vi.mock('../src/private-notes.js', () => ({
    listWalkNoteFiles: vi.fn(async () => {
        if (h.listFails) throw new Error('réseau');
        return h.files;
    }),
    readWalkNoteFile: vi.fn(async (mapId, id) => {
        if (h.notes[id] instanceof Error) throw h.notes[id];
        return h.notes[id] ?? null;
    }),
    removeWalkNoteFile: vi.fn(async (...a) => { h.removed.push(a); }),
}));

const at = await import('../src/a-traiter.js');

const place = (id, props = {}) => ({
    properties: { HW_ID: id, 'Nom du site FR': `Lieu ${id}`, ...props },
    geometry: { type: 'Point', coordinates: [10.9, 33.8] },
});

beforeEach(() => {
    h.files = [];
    h.notes = {};
    h.removed = [];
    h.listFails = false;
});

describe('terrainPlaces', () => {
    it('les lieux qui portent la marque, sans les supprimés ; caché ou non', () => {
        const features = [
            place('a', { terrainDate: '2026-12-19', terrainCircuitId: 'c1', terrainCircuit: 'Erriadh', introuvableCarte: true }),
            place('b'),
            place('c', { introuvableCarte: true }), // disparu : caché, pas de terrain
            place('d', { terrainDate: '2026-12-18' }),
            place('e', { terrainDate: '2026-12-18' }),
        ];
        const out = at.terrainPlaces(features, ['e']);
        expect(out.map((p) => p.id)).toEqual(['a', 'd']);
        expect(out[0]).toMatchObject({ index: 0, name: 'Lieu a', hidden: true, kind: 'valider', mark: { circuitId: 'c1', circuit: 'Erriadh' } });
        expect(out[1]).toMatchObject({ index: 3, hidden: false });
    });

    it('validé (la date retirée par l\'overlay) : plus à valider ; sans circuit, plus rien', () => {
        const f = place('a', { terrainDate: '2026-12-19', userData: { terrainDate: null } });
        expect(at.terrainPlaces([f])).toEqual([]);
    });

    it('validé, son circuit retenu : à ajouter, sans jour (PR C2)', () => {
        const f = place('a', { terrainDate: '2026-12-19', terrainCircuitId: 'c1', terrainCircuit: 'Erriadh', terrainNextStep: 'b', userData: { terrainDate: null } });
        const [p] = at.terrainPlaces([f]);
        expect(p).toMatchObject({ kind: 'ajouter', mark: { date: '', circuitId: 'c1', circuit: 'Erriadh', nextStep: 'b' } });
        // Rangé sous son circuit, après les balades datées.
        const blocks = at.groupByWalk([{ id: 'n', at: '2026-12-14T10:00:00', text: 'x' }], [p]);
        expect(blocks.map(b => b.key)).toEqual(['d:2026-12-14', 'c:c1:']);
    });
});

describe('loadWalkNotes', () => {
    it('chaque note du dossier, avec sa version ; une note illisible est laissée de côté', async () => {
        h.files = [{ id: 'bn_1', sha: 's1' }, { id: 'bn_2', sha: 's2' }, { id: 'bn_3', sha: 's3' }];
        h.notes = {
            bn_1: { id: 'bn_1', text: 'Un', at: '2026-12-19T09:00:00Z' },
            bn_2: new Error('illisible'),
            bn_3: null, // partie entre la liste et la lecture
        };
        const notes = await at.loadWalkNotes('djerba');
        expect(notes).toEqual([{ id: 'bn_1', text: 'Un', at: '2026-12-19T09:00:00Z', mapId: 'djerba', sha: 's1' }]);
    });

    it('le dossier illisible : l\'erreur remonte', async () => {
        h.listFails = true;
        await expect(at.loadWalkNotes('djerba')).rejects.toThrow('réseau');
    });

    it('countATraiter : les lieux, et les notes d\'après la seule liste du dépôt', async () => {
        h.files = [{ id: 'a', sha: '1' }, { id: 'b', sha: '2' }];
        h.state.loadedFeatures = [place('p', { terrainDate: '2026-12-19' })];
        expect(await at.countATraiter()).toEqual({ places: 1, toJoin: 0, notes: 2 });
    });

    it('countATraiter : dépôt illisible ou pas de jeton, les notes à null', async () => {
        h.state.loadedFeatures = [];
        h.listFails = true;
        expect(await at.countATraiter()).toEqual({ places: 0, toJoin: 0, notes: null });
        h.listFails = false;
        h.token = null;
        expect(await at.countATraiter()).toEqual({ places: 0, toJoin: 0, notes: null });
        h.token = 'jeton';
    });

    it('summaryText', () => {
        expect(at.summaryText(2, 3)).toBe('2 lieux à valider, 3 notes de balade');
        expect(at.summaryText(0, 1)).toBe('1 note de balade');
        expect(at.summaryText(0, 0)).toBe('');
        expect(at.summaryText(1, 0, 2)).toBe('1 lieu à valider, 2 lieux à ajouter à leur circuit');
    });
});

describe('markWalkNoteDone', () => {
    it('la note quitte le dépôt, cette version-là', async () => {
        await at.markWalkNoteDone({ id: 'bn_1', mapId: 'djerba', sha: 's1' });
        expect(h.removed).toEqual([['djerba', 'bn_1', 's1']]);
    });
});

describe('groupByWalk', () => {
    const note = (id, atIso, circuit = null) => ({
        id, at: atIso, text: id,
        ...(circuit ? { circuitId: circuit.id, circuit: circuit.name } : {}),
    });
    const terrain = (id, date, circuit = null) => ({
        id, mark: { date, circuitId: circuit?.id || null, circuit: circuit?.name || null },
    });
    const ERRIADH = { id: 'c1', name: 'Les mosquées d\'Erriadh' };

    it('un bloc par circuit et par jour ; « Sans circuit » par jour ; les plus récents d\'abord', () => {
        const blocks = at.groupByWalk(
            [
                note('n2', '2026-12-14T11:15:00', ERRIADH),
                note('n1', '2026-12-14T10:42:00', ERRIADH),
                note('n3', '2026-12-15T16:05:00'),
                note('n4', '2026-12-16T09:00:00', ERRIADH),
            ],
            [terrain('p1', '2026-12-14', ERRIADH), terrain('p2', '2026-12-15')],
        );
        expect(blocks.map((b) => b.key)).toEqual(['c:c1:2026-12-16', 'd:2026-12-15', 'c:c1:2026-12-14']);
        const erriadh = blocks[2];
        expect(erriadh.circuit).toBe('Les mosquées d\'Erriadh');
        expect(erriadh.notes.map((n) => n.id)).toEqual(['n1', 'n2']); // dans l'ordre de la balade
        expect(erriadh.places.map((p) => p.id)).toEqual(['p1']);
        expect(blocks[1]).toMatchObject({ circuitId: null, notes: [{ id: 'n3' }], places: [{ id: 'p2' }] });
    });

    it('le même jour : le circuit avant « Sans circuit »', () => {
        const blocks = at.groupByWalk([note('a', '2026-12-14T08:00:00'), note('b', '2026-12-14T09:00:00', ERRIADH)], []);
        expect(blocks.map((b) => b.circuitId)).toEqual(['c1', null]);
    });

    it('rien : aucun bloc', () => {
        expect(at.groupByWalk([], [])).toEqual([]);
    });
});

describe('localDay', () => {
    it('le jour local d\'une heure ; vide si illisible', () => {
        expect(at.localDay('2026-12-14T10:42:00')).toBe('2026-12-14');
        expect(at.localDay('n\'importe quoi')).toBe('');
    });
});
