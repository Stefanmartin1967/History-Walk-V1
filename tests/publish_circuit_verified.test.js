// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// « À traiter » (PR C1) : son compte lirait le dépôt privé ; ici, rien à traiter.
vi.mock('../src/a-traiter.js', () => ({
    countATraiter: async () => ({ places: 0, toJoin: 0, notes: 0 }),
    summaryText: () => '',
}));

// ============================================================================
// Publication d'une MODIFICATION de circuit — sort du badge « Vérifié ».
//
// Règle (Stefan, 18/09/2026) : le badge atteste que le circuit publié a été
// marché. Il tombe à la publication si des étapes ont été AJOUTÉES ou
// RÉORDONNÉES par rapport au circuit marché ; un retrait le laisse. Le retrait
// est poussé en ligne aussitôt, APRÈS l'écriture de l'index.
// 30/12/2026 : si le nouveau tracé reste sur le chemin marché, rien ne tombe ;
// sinon « Fait » tombe avec le badge, et les lieux vus restent vus.
// Avant : retiré en mémoire seule à l'ouverture de « Modifier », il revenait au
// rechargement — ou partait via « Tout publier » selon l'ordre des gestes.
// ============================================================================

const h = vi.hoisted(() => ({
    mockState: {
        isAdmin: true,
        testedCircuits: {},
        currentMapId: 'djerba',
        userData: {},
        loadedFeatures: [],
        customFeatures: [],
        officialCircuits: [],
        myCircuits: [],
    },
    uploadFileToGitHub: vi.fn(() => Promise.resolve()),
    deleteFileFromGitHub: vi.fn(() => Promise.resolve()),
    fetchWithTimeout: vi.fn(),
    forgetDeletedCircuit: vi.fn(() => Promise.resolve()),
    setOfficialCircuitDeleted: vi.fn(() => Promise.resolve()),
    store: {},
    publishedTrack: vi.fn(),
    setDone: vi.fn(() => Promise.resolve()),
    markSeen: vi.fn(() => Promise.resolve()),
}));

vi.mock('../src/state.js', () => {
    const mod = ({
        state: h.mockState,
        setUserData: (ud) => { h.mockState.userData = ud || {}; },
        setCustomFeatures: (f) => { h.mockState.customFeatures = f || []; },
        setOfficialCircuits: (l) => { h.mockState.officialCircuits = l || []; },
        setTestedCircuit: (id, v) => {
            if (v) h.mockState.testedCircuits[id] = true; else delete h.mockState.testedCircuits[id];
        },
    });
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || 'djerba';
    return mod;
});
vi.mock('../src/events.js', () => ({ eventBus: { on: vi.fn(), emit: vi.fn(), off: vi.fn() } }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
// Garde-fou « carte à jour » (publish-base.js) : testé à part dans publish_base.test.js.
vi.mock('../src/publish-base.js', async (importOriginal) => ({
    ...(await importOriginal()),
    assertGeojsonBaseCurrent: vi.fn(async () => 'sha-en-ligne'),
}));

vi.mock('../src/github-sync.js', () => ({
    uploadFileToGitHub: h.uploadFileToGitHub,
    deleteFileFromGitHub: h.deleteFileFromGitHub,
    getStoredToken: vi.fn(() => 'tok'),
}));
vi.mock('../src/config.js', () => ({
    GITHUB_OWNER: 'o', GITHUB_REPO: 'r', RAW_BASE: 'https://example.com', GITHUB_BRANCH: 'main',
    GITHUB_PATHS: {
        geojson: (m) => `public/${m}.geojson`,
        circuits: (m) => `public/circuits/${m}.json`,
        circuitFile: () => '', photo: () => '', tested: (m) => `public/circuits/tested_${m}.json`,
    },
    PERSONAL_KEYS: ['vu', 'vuManual', 'notes', 'incontournable'],
}));
vi.mock('../src/net.js', () => ({ fetchWithTimeout: h.fetchWithTimeout }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: vi.fn(() => Promise.resolve(true)), closeModal: vi.fn() }));
vi.mock('../src/database.js', () => ({
    saveAppState: vi.fn(async (k, v) => { h.store[k] = JSON.parse(JSON.stringify(v)); }),
    getAppState: vi.fn(async (k) => h.store[k] ?? null),
    getPendingAdminPhotos: vi.fn(() => Promise.resolve([])),
    setPendingAdminPhotos: vi.fn(() => Promise.resolve()),
    clearPendingAdminPhotos: vi.fn(() => Promise.resolve()),
    deletePoiData: vi.fn(() => Promise.resolve()),
}));
vi.mock('../src/circuit-store.js', () => ({ forgetDeletedCircuit: h.forgetDeletedCircuit }));
vi.mock('../src/circuit-deletion-state.js', () => ({
    setOfficialCircuitDeleted: h.setOfficialCircuitDeleted,
    isOfficialCircuitDeleted: vi.fn(() => false),
    withoutServerDeletedCircuits: (l) => l,
}));
vi.mock('../src/photo-service.js', () => ({ uploadPhotoForPoi: vi.fn() }));
vi.mock('../src/admin-geojson.js', () => ({ generateMasterGeoJSONData: vi.fn(() => ({ features: [] })) }));
vi.mock('../src/admin-control-ui.js', () => ({ openControlCenterModal: vi.fn(), renderTab: vi.fn(), closeCCModal: vi.fn() }));
vi.mock('../src/gpx.js', () => ({ generateGPXString: vi.fn(() => '<gpx/>') }));
vi.mock('../src/circuit.js', () => ({ setCircuitVisitedState: h.setDone, markCircuitPlacesSeen: h.markSeen }));
vi.mock('../src/admin-diff-engine.js', () => ({
    publishedTrackFor: h.publishedTrack,
    reconcileLocalChanges: vi.fn(),
    prepareDiffData: vi.fn(() => Promise.resolve()),
    purgeOrphanPendingPois: vi.fn(() => []),
    purgeOrphanPendingCircuits: vi.fn(() => []),
    diffData: { pois: [], circuits: [], stats: {}, pendingPhotos: {}, testedChanges: null },
}));


import { publishChanges } from '../src/admin-control-center.js';
import { diffData } from '../src/admin-diff-engine.js';
import { eventBus } from '../src/events.js';
import { showConfirm } from '../src/modal.js';

const INDEX_PATH = 'public/circuits/djerba.json';
const TESTED_PATH = 'public/circuits/tested_djerba.json';

const feat = (id, lng) => ({
    type: 'Feature',
    properties: { HW_ID: id, 'Nom du site FR': id },
    geometry: { type: 'Point', coordinates: [lng, 33.8] },
});

// Le tracé publié est toujours [[33.8, 10.8], [33.81, 10.81]].
const SAME_PATH = [[33.8, 10.8], [33.805, 10.805], [33.81, 10.81]];
const ELSEWHERE = [[33.8, 10.8], [33.8, 10.81], [33.81, 10.81]];

/** Circuit « C1 » publié avec les étapes `published`, modifié localement en `edited`. */
function setup({ published, edited, walked, tested = true, done = false, oldTrack = ELSEWHERE }) {
    h.publishedTrack.mockResolvedValue(oldTrack);
    h.mockState.officialCircuitsStatus = done ? { C1: true } : {};
    h.mockState.loadedFeatures = ['A', 'B', 'C', 'X'].map((id, i) => feat(id, 10.8 + i / 100));
    h.mockState.officialCircuits = [{
        id: 'C1', name: 'Circuit test', poiIds: edited,
        realTrack: [[33.8, 10.8], [33.81, 10.81]],
    }];
    h.mockState.myCircuits = [];
    h.mockState.testedCircuits = tested ? { C1: true, AUTRE: true } : { AUTRE: true };
    h.store = walked ? { tested_steps_djerba: { C1: walked } } : {};
    diffData.circuits = [{ id: 'C1', name: 'Circuit test', changes: [] }];
    const index = [{ id: 'C1', name: 'Circuit test', file: 'djerba/Circuit test.gpx', poiIds: published }];
    h.fetchWithTimeout.mockResolvedValue({ ok: true, json: async () => JSON.parse(JSON.stringify(index)) });
}

const testedUpload = () => h.uploadFileToGitHub.mock.calls.find(c => c[4] === TESTED_PATH);
const callOrder = (path) => {
    const i = h.uploadFileToGitHub.mock.calls.findIndex(c => c[4] === path);
    return i > -1 ? h.uploadFileToGitHub.mock.invocationCallOrder[i] : null;
};

beforeEach(() => {
    vi.clearAllMocks();
    diffData.pois = [];
    diffData.stats = {};
    diffData.pendingPhotos = {};
    diffData.testedChanges = null;
    h.uploadFileToGitHub.mockImplementation(() => Promise.resolve());
});

describe("publishChanges — badge « Vérifié » d'un circuit modifié", () => {
    it("étape AJOUTÉE : le badge tombe et le retrait est publié après l'index", async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'B', 'X', 'C'] });

        await publishChanges();

        expect(h.mockState.testedCircuits).toEqual({ AUTRE: true });
        expect(testedUpload()).toBeTruthy();
        expect(JSON.parse(await testedUpload()[0].text())).toEqual({ AUTRE: true });
        expect(callOrder(TESTED_PATH)).toBeGreaterThan(callOrder(INDEX_PATH));
        expect(h.store.tested_circuits_djerba).toEqual({ AUTRE: true });
    });

    it('étapes RÉORDONNÉES : le badge tombe', async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'C', 'B'] });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBeUndefined();
        expect(testedUpload()).toBeTruthy();
    });

    it("étape RETIRÉE seulement : le badge reste, rien n'est publié pour lui", async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'C'] });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBe(true);
        expect(testedUpload()).toBeUndefined();
    });

    it('modifié, marché et coché AVANT publication : les étapes marchées font foi, le badge reste', async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], walked: ['A', 'X', 'B'] });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBe(true);
        expect(testedUpload()).toBeUndefined();
    });

    it('circuit non vérifié : rien à retirer', async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], tested: false });

        await publishChanges();

        expect(testedUpload()).toBeUndefined();
    });

    it("l'écriture de l'index échoue : le badge reste (le circuit en ligne est celui marché)", async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'B', 'X', 'C'] });
        h.uploadFileToGitHub.mockImplementation((file, tok, o, r, path) =>
            path === INDEX_PATH ? Promise.reject(new Error('409')) : Promise.resolve());

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBe(true);
        expect(testedUpload()).toBeUndefined();
    });
});

describe('publishChanges — destination qui ne montre que ses circuits testés', () => {
    const warned = () => showConfirm.mock.calls.some(c => c[0] === 'Circuit à remarcher');
    const only = () => { h.mockState.destinations = { maps: { djerba: { testedCircuitsOnly: true } } }; };
    afterEach(() => { delete h.mockState.destinations; });

    it('badge qui va tomber : prévenu ; accepté, le circuit part', async () => {
        only();
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'] });

        await publishChanges();

        expect(warned()).toBe(true);
        expect(testedUpload()).toBeTruthy();
    });

    it('refusé : rien du circuit ne part, le badge et « Fait » restent', async () => {
        only();
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], done: true });
        showConfirm.mockImplementation(async (titre) => titre !== 'Circuit à remarcher');

        await publishChanges();
        showConfirm.mockImplementation(async () => true);

        expect(h.uploadFileToGitHub.mock.calls.some(c => String(c[4]).startsWith('public/circuits/'))).toBe(false);
        expect(h.mockState.testedCircuits.C1).toBe(true);
        expect(h.setDone).not.toHaveBeenCalled();
    });

    it('ailleurs, ou même chemin : pas de question', async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'] });
        await publishChanges();
        only();
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], oldTrack: SAME_PATH });
        await publishChanges();

        expect(warned()).toBe(false);
    });
});

describe('publishChanges — « Fait » suit le tracé publié', () => {
    it('lieu ajouté, MÊME CHEMIN : « Fait » et badge restent, seul le lieu ajouté devient vu', async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'B', 'X', 'C'], done: true, oldTrack: SAME_PATH });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBe(true);
        expect(testedUpload()).toBeUndefined();
        expect(h.setDone).not.toHaveBeenCalled();
        expect(h.markSeen).toHaveBeenCalledWith('C1', ['X']);
        // Les étapes marchées sont désormais les nouvelles.
        expect(h.store.tested_steps_djerba.C1).toEqual(['A', 'B', 'X', 'C']);
    });

    it('lieu ajouté, AUTRE CHEMIN : « Fait » tombe avec le badge, les lieux vus sont gardés', async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'B', 'X', 'C'], done: true });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBeUndefined();
        expect(h.setDone).toHaveBeenCalledWith('C1', false, { keepPlaces: true, publishTested: false });
        expect(h.markSeen).not.toHaveBeenCalled();
        const envois = h.uploadFileToGitHub.mock.calls.filter(c => c[4] === TESTED_PATH);
        expect(envois).toHaveLength(1);
    });

    it('fait mais déjà plus vérifié, autre chemin : « Fait » tombe, rien à publier pour le badge', async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], tested: false, done: true });

        await publishChanges();

        expect(h.setDone).toHaveBeenCalledTimes(1);
        expect(testedUpload()).toBeUndefined();
    });

    it("tracé d'avant illisible : on ne peut pas affirmer que c'est le même chemin", async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], done: true, oldTrack: null });

        await publishChanges();

        expect(h.mockState.testedCircuits.C1).toBeUndefined();
        expect(h.setDone).toHaveBeenCalledTimes(1);
    });

    it("étape retirée seulement : « Fait » ne bouge pas", async () => {
        setup({ published: ['A', 'B', 'C'], edited: ['A', 'C'], done: true });

        await publishChanges();

        expect(h.setDone).not.toHaveBeenCalled();
        expect(h.markSeen).not.toHaveBeenCalled();
    });

    it("l'écriture de l'index échoue : « Fait » reste", async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'X', 'B'], done: true });
        h.uploadFileToGitHub.mockImplementation((file, tok, o, r, path) =>
            path === INDEX_PATH ? Promise.reject(new Error('409')) : Promise.resolve());

        await publishChanges();

        expect(h.setDone).not.toHaveBeenCalled();
    });
});

describe('publishChanges — calques GPX de comparaison du circuit ouvert', () => {
    const ended = () => eventBus.emit.mock.calls.some(c => c[0] === 'circuit:editing-ended');
    afterEach(() => { h.mockState.activeCircuitId = null; });

    it('circuit ouvert publié : ils partent', async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'B', 'C'] });
        h.mockState.activeCircuitId = 'C1';
        await publishChanges();
        expect(ended()).toBe(true);
    });

    it("un autre circuit est ouvert, ou l'index n'est pas écrit : ils restent", async () => {
        setup({ published: ['A', 'B'], edited: ['A', 'B', 'C'] });
        h.mockState.activeCircuitId = 'AUTRE';
        await publishChanges();
        h.mockState.activeCircuitId = 'C1';
        h.uploadFileToGitHub.mockImplementation((file, tok, o, r, path) =>
            path === INDEX_PATH ? Promise.reject(new Error('409')) : Promise.resolve());
        await publishChanges();
        expect(ended()).toBe(false);
    });
});
