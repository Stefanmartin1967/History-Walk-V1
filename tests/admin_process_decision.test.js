// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach } from 'vitest';

// « À traiter » (PR C1) : son compte lirait le dépôt privé ; ici, rien à traiter.
vi.mock('../src/a-traiter.js', () => ({
    countATraiter: async () => ({ places: 0, toJoin: 0, notes: 0 }),
    summaryText: () => '',
}));

// ============================================================================
// admin-control-center.processDecision (PR B2)
//
// Le sub-router de l'onglet Modifications expose 2 scopes pour le refus :
//  - scope='poi'    : revert userData + geometry, GARDE les photos pending
//                     (changement B2 vs comportement legacy qui purgait tout)
//  - scope='photos' : supprime UNIQUEMENT les photos pending pour ce POI,
//                     ne touche pas au reste
// ============================================================================

// vi.hoisted permet de partager des variables entre la factory de mock
// (hoistée en haut du fichier) et le reste des tests.
const h = vi.hoisted(() => {
    const mockState = {
        currentMapId: 'djerba',
        userData: {},
        loadedFeatures: []
    };
    return {
        mockState,
        setUserDataSpy: vi.fn(d => { mockState.userData = d; }),
        setOfficialCircuitsStatusSpy: vi.fn(),
        setHiddenPoiIdsSpy: vi.fn(),
        clearPendingAdminPhotosSpy: vi.fn(() => Promise.resolve()),
        deletePoiDataSpy: vi.fn(() => Promise.resolve()),
        savePoiDataSpy: vi.fn(() => Promise.resolve()),
        removePoiDataKeysSpy: vi.fn(() => Promise.resolve(0)),
        saveAppStateSpy: vi.fn(() => Promise.resolve()),
        prepareDiffDataSpy: vi.fn(() => Promise.resolve()),
        renderTabSpy: vi.fn(),
        closeModalSpy: vi.fn(),
        showConfirmSpy: vi.fn(() => Promise.resolve(true)),
        fetchWithTimeoutSpy: vi.fn(),
        revertCircuitToPublishedSpy: vi.fn(() => Promise.resolve()),
        removeUnpublishedPoiSpy: vi.fn(() => Promise.resolve()),
        restoreDeletedPoiSpy: vi.fn(() => Promise.resolve()),
        performCircuitDeletionSpy: vi.fn(() => Promise.resolve({ success: true })),
    };
});

const mockState = h.mockState;
const setUserDataSpy = h.setUserDataSpy;
const clearPendingAdminPhotosSpy = h.clearPendingAdminPhotosSpy;
const deletePoiDataSpy = h.deletePoiDataSpy;
const saveAppStateSpy = h.saveAppStateSpy;
const prepareDiffDataSpy = h.prepareDiffDataSpy;
const renderTabSpy = h.renderTabSpy;

vi.mock('../src/state.js', () => {
    const mod = ({
    state: h.mockState,
    setUserData: (d) => h.setUserDataSpy(d),
    setOfficialCircuitsStatus: (d) => h.setOfficialCircuitsStatusSpy(d),
    setHiddenPoiIds: (d) => h.setHiddenPoiIdsSpy(d),
});
    // Ajout 07/09/2026 : getActiveMapId lit le MEME etat mocke que le module,
    // pour qu'un test qui change currentMapId change aussi la cle resolue.
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || mod.state.destinations?.activeMapId || 'djerba';
    return mod;
});

vi.mock('../src/utils.js', async (importOriginal) => ({
    escapeXml: (await importOriginal()).escapeXml,
    getPoiId: (f) => f?.properties?.HW_ID,
    // Overlay prioritaire, comme le vrai.
    getPoiProp: (f, k) => f?.properties?.userData?.[k] ?? f?.properties?.[k]
}));

vi.mock('../src/events.js', () => ({
    eventBus: { on: vi.fn(), emit: vi.fn(), off: vi.fn() }
}));

vi.mock('../src/lucide-icons.js', () => ({
    createIcons: vi.fn(),
    appIcons: {}
}));

vi.mock('../src/admin-geojson.js', () => ({
    generateMasterGeoJSONData: vi.fn(() => ({ features: [] }))
}));

vi.mock('../src/github-sync.js', () => ({
    uploadFileToGitHub: vi.fn(),
    deleteFileFromGitHub: vi.fn(),
    getStoredToken: vi.fn(() => 'fake_token')
}));

vi.mock('../src/config.js', () => ({
    GITHUB_OWNER: 'owner',
    GITHUB_REPO: 'repo',
    RAW_BASE: 'https://example.com',
    GITHUB_PATHS: {
        geojson: () => 'geojson',
        circuits: () => 'circuits',
        circuitFile: () => 'cf',
        photo: () => 'photo',
        tested: () => 'tested',
    },
    // Sous-ensemble fidèle du vrai config.js (workPhotos compris : c'est une clé perso).
    PERSONAL_KEYS: ['vu', 'notes', 'workPhotos']
}));

vi.mock('../src/toast.js', () => ({
    showToast: vi.fn()
}));

vi.mock('../src/modal.js', () => ({
    showConfirm: (...a) => h.showConfirmSpy(...a),
    closeModal: () => h.closeModalSpy()
}));

// Scope 'circuit' : relecture de l'index publié + point d'écriture circuit-store.
vi.mock('../src/net.js', () => ({
    fetchWithTimeout: (...a) => h.fetchWithTimeoutSpy(...a)
}));

vi.mock('../src/circuit-store.js', () => ({
    forgetDeletedCircuit: vi.fn(() => Promise.resolve()),
    revertCircuitToPublished: (...a) => h.revertCircuitToPublishedSpy(...a)
}));

vi.mock('../src/circuit-deletion-state.js', () => ({
    setOfficialCircuitDeleted: vi.fn(() => Promise.resolve()),
    isOfficialCircuitDeleted: () => false,
    withoutServerDeletedCircuits: (l) => l
}));

vi.mock('../src/database.js', () => ({
    saveAppState: (k, v) => h.saveAppStateSpy(k, v),
    getAppState: vi.fn(() => Promise.resolve(null)),
    getPendingAdminPhotos: vi.fn(() => Promise.resolve([])),
    setPendingAdminPhotos: vi.fn(() => Promise.resolve()),
    clearPendingAdminPhotos: (m, id) => h.clearPendingAdminPhotosSpy(m, id),
    deletePoiData: (m, id) => h.deletePoiDataSpy(m, id),
    savePoiData: (m, id, d) => h.savePoiDataSpy(m, id, d),
    removePoiDataKeys: (m, id, k) => h.removePoiDataKeysSpy(m, id, k),
}));

vi.mock('../src/photo-service.js', () => ({
    uploadPhotoForPoi: vi.fn()
}));

vi.mock('../src/admin-diff-engine.js', () => ({
    reconcileLocalChanges: vi.fn(),
    prepareDiffData: () => h.prepareDiffDataSpy(),
    // Stub inerte du purge — pas de logique testée ici, juste ne pas crasher.
    purgeOrphanPendingPois: vi.fn(() => Promise.resolve([])),
    purgeOrphanPendingCircuits: vi.fn(() => []),
    diffData: { pois: [], circuits: [], stats: {}, pendingPhotos: {}, originalFeatures: [] }
}));

vi.mock('../src/admin-control-ui.js', () => ({
    openControlCenterModal: vi.fn(),
    renderTab: (tab, diff, cbs) => h.renderTabSpy(tab, diff, cbs)
}));

// Import dynamique depuis admin-control-center (création annulée).
vi.mock('../src/data.js', () => ({
    removeUnpublishedPoi: (id) => h.removeUnpublishedPoiSpy(id),
    restoreDeletedPoi: (id, o) => h.restoreDeletedPoiSpy(id, o)
}));

// Import dynamique depuis admin-control-center (circuit NOUVEAU annulé → corbeille).
vi.mock('../src/circuit-actions.js', () => ({
    performCircuitDeletion: (id) => h.performCircuitDeletionSpy(id)
}));

// L'import doit venir après les mocks
import { processDecision, addToDraft, getAdminDraft, resolveConflicts, conflictHold, confirmHtml } from '../src/admin-control-center.js';
import { diffData } from '../src/admin-diff-engine.js';

function setupPoi(id, props = {}, userData = null, geom = [10, 33]) {
    const f = {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: geom },
        properties: { HW_ID: id, ...props, userData: userData || {} }
    };
    mockState.loadedFeatures = [f];
    if (userData) mockState.userData[id] = userData;
    return f;
}

describe('processDecision — scope handling (PR B2)', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.userData = {};
        mockState.loadedFeatures = [];
        // Stub minimal du DOM pour que le `card.remove()` ne plante pas
        document.body.innerHTML = '<div id="cc-diff-item-poi_1"></div>';
    });

    // ─────────────── scope='photos' ───────────────

    it('scope="photos" : appelle clearPendingAdminPhotos UNIQUEMENT', async () => {
        setupPoi('poi_1', { Description: 'X' }, { Description: 'X' });
        await processDecision('poi_1', 'refuse', 'photos');

        expect(clearPendingAdminPhotosSpy).toHaveBeenCalledWith('djerba', 'poi_1');
        // Ne touche PAS au reste
        expect(setUserDataSpy).not.toHaveBeenCalled();
        expect(deletePoiDataSpy).not.toHaveBeenCalled();
        expect(saveAppStateSpy).not.toHaveBeenCalled();
    });

    it('scope="photos" : déclenche un re-render après suppression', async () => {
        setupPoi('poi_1');
        await processDecision('poi_1', 'refuse', 'photos');
        expect(prepareDiffDataSpy).toHaveBeenCalled();
        expect(renderTabSpy).toHaveBeenCalledWith('changes', expect.anything(), expect.anything());
    });

    it('scope="photos" : userData reste inchangé même s\'il existe', async () => {
        setupPoi('poi_1', {}, { Description: 'gardé', notes: 'priv' });
        const before = { ...mockState.userData['poi_1'] };
        await processDecision('poi_1', 'refuse', 'photos');
        expect(mockState.userData['poi_1']).toEqual(before);
    });

    // ─────────────── scope='poi' (default) ───────────────

    it('scope="poi" : revert userData + persiste, MAIS NE PURGE PAS les photos (changement B2)', async () => {
        setupPoi('poi_1', {}, { Description: 'à supprimer' });
        await processDecision('poi_1', 'refuse', 'poi');

        // Revert
        expect(setUserDataSpy).toHaveBeenCalled();
        // Plus d'écriture dans la copie globale appState `userData` (14/09/2026) :
        // le store par destination est le seul domicile.
        expect(saveAppStateSpy).not.toHaveBeenCalledWith('userData', expect.anything());
        expect(deletePoiDataSpy).toHaveBeenCalledWith('djerba', 'poi_1');
        // PAS de purge des photos pending (B2)
        expect(clearPendingAdminPhotosSpy).not.toHaveBeenCalled();
    });

    it('scope="poi" sans param : default = "poi"', async () => {
        setupPoi('poi_1', {}, { Description: 'x' });
        await processDecision('poi_1', 'refuse'); // pas de scope explicite
        expect(setUserDataSpy).toHaveBeenCalled();
        expect(clearPendingAdminPhotosSpy).not.toHaveBeenCalled();
    });

    // Régression du 14/09/2026 : « Annuler » effaçait tout l'overlay, notes
    // comprises (9 notes retrouvées sur le dépôt privé, absentes du poste).
    it('scope="poi" : GARDE les clés personnelles (note, vu, photos de travail)', async () => {
        const f = setupPoi('poi_1', {}, {
            Description: 'modif à annuler',
            notes: 'ma note',
            vu: true,
            workPhotos: ['djerba/work_poi_1_1.jpg'],
        });

        await processDecision('poi_1', 'refuse', 'poi');

        const kept = { notes: 'ma note', vu: true, workPhotos: ['djerba/work_poi_1_1.jpg'] };
        expect(mockState.userData['poi_1']).toEqual(kept);
        expect(f.properties.userData).toEqual(kept);
        // Entrée REMPLACÉE en base : suppression puis réécriture des seules clés perso
        expect(deletePoiDataSpy).toHaveBeenCalledWith('djerba', 'poi_1');
        expect(h.savePoiDataSpy).toHaveBeenCalledWith('djerba', 'poi_1', kept);
        expect(deletePoiDataSpy.mock.invocationCallOrder[0]).toBeLessThan(h.savePoiDataSpy.mock.invocationCallOrder[0]);
    });

    it('scope="poi" sans clé personnelle : entrée supprimée, rien de réécrit', async () => {
        setupPoi('poi_1', {}, { Description: 'modif à annuler' });

        await processDecision('poi_1', 'refuse', 'poi');

        expect(mockState.userData['poi_1']).toBeUndefined();
        expect(deletePoiDataSpy).toHaveBeenCalledWith('djerba', 'poi_1');
        expect(h.savePoiDataSpy).not.toHaveBeenCalled();
    });

    it('scope="poi" : feature.properties.userData rebind après revert', async () => {
        const userData = { Description: 'à clean' };
        const f = setupPoi('poi_1', {}, userData);
        await processDecision('poi_1', 'refuse', 'poi');
        // Le bind doit cibler state.userData[id] || {} — aprés revert,
        // state.userData[id] est undefined → feature.properties.userData = {}
        expect(f.properties.userData).toEqual({});
    });

    // ─────────────── decision !== 'refuse' (accept) ───────────────

    it('decision !== "refuse" : pas de revert, juste UI grisée', async () => {
        setupPoi('poi_1', {}, { Description: 'x' });
        await processDecision('poi_1', 'accept');
        expect(setUserDataSpy).not.toHaveBeenCalled();
        expect(clearPendingAdminPhotosSpy).not.toHaveBeenCalled();
        expect(deletePoiDataSpy).not.toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// scope='circuit' — « Annuler » une MODIFICATION non publiée (13/09/2026).
// Avant, seule une suppression en attente était défaite : sur une carte
// « MODIFIÉ », le diff était recalculé et la carte revenait, édition intacte.
// « Restaurer » une SUPPRESSION de fiche publiée (01/12/2026, Mosquée Wersighen).
describe("processDecision — scope='poi' : restaurer une fiche supprimée", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockState.userData = {};
        mockState.loadedFeatures = [];
        document.body.innerHTML = '';
    });

    it('suppression : rend la fiche visible et retire le rejet de son osm_ref', async () => {
        setupPoi('HW-mosquee', { osm_ref: 'way/1163763376' }, { _deleted: true });
        addToDraft('poi', 'HW-mosquee', { type: 'delete' });

        await processDecision('HW-mosquee', 'refuse', 'poi');

        expect(h.restoreDeletedPoiSpy).toHaveBeenCalledWith('HW-mosquee', { osmRef: 'way/1163763376' });
        expect(getAdminDraft().pendingPois['HW-mosquee']).toBeUndefined();
        expect(mockState.userData['HW-mosquee']).toBeUndefined();
    });

    it("osm_ref saisi et non publié : lu dans l'overlay AVANT son nettoyage", async () => {
        setupPoi('HW-x', {}, { _deleted: true, osm_ref: 'node/42' });
        addToDraft('poi', 'HW-x', { type: 'delete' });

        await processDecision('HW-x', 'refuse', 'poi');

        expect(h.restoreDeletedPoiSpy).toHaveBeenCalledWith('HW-x', { osmRef: 'node/42' });
    });

    it("simple modification : la fiche n'est pas « restaurée »", async () => {
        setupPoi('HW-y', { osm_ref: 'way/1' }, { Description: 'X' });

        await processDecision('HW-y', 'refuse', 'poi');

        expect(h.restoreDeletedPoiSpy).not.toHaveBeenCalled();
    });
});

describe("processDecision — scope='circuit' : annuler une modification", () => {
    const PUBLISHED = { id: 'HW-off', name: 'Nom publié', poiIds: ['a', 'b'] };
    const okIndex = (list) => ({ ok: true, json: async () => JSON.parse(JSON.stringify(list)) });

    beforeEach(() => {
        vi.clearAllMocks();
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(true));
        h.revertCircuitToPublishedSpy.mockImplementation(() => Promise.resolve());
        document.body.innerHTML = '<div id="cc-diff-item-HW-off"></div>';
    });

    it("après confirmation, rétablit la version publiée", async () => {
        h.fetchWithTimeoutSpy.mockResolvedValue(okIndex([PUBLISHED, { id: 'HW-autre', name: 'Autre' }]));

        await processDecision('HW-off', 'refuse', 'circuit');

        expect(h.showConfirmSpy).toHaveBeenCalledTimes(1);
        expect(h.revertCircuitToPublishedSpy).toHaveBeenCalledWith(PUBLISHED);
        expect(prepareDiffDataSpy).toHaveBeenCalled(); // re-diff + re-render ensuite
    });

    it("ne touche à rien si l'admin garde sa modification", async () => {
        h.fetchWithTimeoutSpy.mockResolvedValue(okIndex([PUBLISHED]));
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(false));

        await processDecision('HW-off', 'refuse', 'circuit');

        expect(h.revertCircuitToPublishedSpy).not.toHaveBeenCalled();
    });

    it("n'efface JAMAIS une création non publiée (absente de l'index)", async () => {
        h.fetchWithTimeoutSpy.mockResolvedValue(okIndex([{ id: 'HW-autre', name: 'Autre' }]));

        await processDecision('HW-neuf', 'refuse', 'circuit');

        expect(h.showConfirmSpy).not.toHaveBeenCalled();
        expect(h.revertCircuitToPublishedSpy).not.toHaveBeenCalled();
    });

    it("ne touche à rien si l'index publié est illisible", async () => {
        h.fetchWithTimeoutSpy.mockResolvedValue({ ok: false, status: 500 });

        await processDecision('HW-off', 'refuse', 'circuit');

        expect(h.showConfirmSpy).not.toHaveBeenCalled();
        expect(h.revertCircuitToPublishedSpy).not.toHaveBeenCalled();
    });
});

// Régression du 06/11/2026 (Charleroi) : « Annuler » sur deux lieux CRÉÉS sur le
// téléphone retirait la ligne du brouillon mais laissait le lieu sur l'appareil ;
// « Tout publier » (geojson régénéré depuis tous les lieux de l'appareil) les a
// publiés quand même (Chapelle Saint-Fiacre et le mémorial, en double).
describe("processDecision — scope='poi' : annuler une CRÉATION non publiée", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(true));
        mockState.userData = {};
        diffData.pois = [{ id: 'HW-neuf', name: 'Chapelle Saint-Fiacre', isCreation: true }];
        addToDraft('poi', 'HW-neuf', { type: 'creation' });
        document.body.innerHTML = '<div id="cc-diff-item-HW-neuf"></div>';
    });

    it("après confirmation : retire le lieu de l'appareil, la ligne du brouillon et ses photos en attente", async () => {
        await processDecision('HW-neuf', 'refuse', 'poi');

        expect(h.showConfirmSpy).toHaveBeenCalledTimes(1);
        expect(h.showConfirmSpy.mock.calls[0][1]).toContain('Chapelle Saint-Fiacre');
        expect(h.removeUnpublishedPoiSpy).toHaveBeenCalledWith('HW-neuf');
        expect(getAdminDraft().pendingPois['HW-neuf']).toBeUndefined();
        expect(clearPendingAdminPhotosSpy).toHaveBeenCalledWith('djerba', 'HW-neuf');
        expect(document.getElementById('cc-diff-item-HW-neuf')).toBeNull();
        expect(prepareDiffDataSpy).toHaveBeenCalled();
    });

    it('« Garder » : rien ne bouge (lieu, brouillon, ligne affichée)', async () => {
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(false));

        await processDecision('HW-neuf', 'refuse', 'poi');

        expect(h.removeUnpublishedPoiSpy).not.toHaveBeenCalled();
        expect(getAdminDraft().pendingPois['HW-neuf']).toMatchObject({ type: 'creation' });
        expect(document.getElementById('cc-diff-item-HW-neuf')).not.toBeNull();
    });

    it("une MODIFICATION d'un lieu publié garde le chemin habituel (pas de suppression)", async () => {
        diffData.pois = [{ id: 'HW-neuf', name: 'Publié', changes: [] }];
        setupPoi('HW-neuf', {}, { description: 'modif' });

        await processDecision('HW-neuf', 'refuse', 'poi');

        expect(h.showConfirmSpy).not.toHaveBeenCalled();
        expect(h.removeUnpublishedPoiSpy).not.toHaveBeenCalled();
        expect(setUserDataSpy).toHaveBeenCalled();
    });
});

// Régression du 12/11/2026 (vidéo de Stefan) : « Annuler » sur un circuit
// NOUVEAU (jamais publié) ne faisait rien — la ligne disparaissait puis revenait
// au recalcul du diff, et « Tout publier » l'aurait publié. Désormais :
// confirmation, puis corbeille (récupérable), par le même point de suppression
// que la page du circuit.
describe("processDecision — scope='circuit' : annuler un circuit NOUVEAU", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(true));
        h.performCircuitDeletionSpy.mockImplementation(() => Promise.resolve({ success: true }));
        diffData.circuits = [{ id: 'HW-neuf', name: 'Boucle de test', isCreation: true, changes: [] }];
        document.body.innerHTML = '<div id="cc-diff-item-HW-neuf"></div>';
    });

    it("après confirmation : le circuit part à la corbeille, la ligne disparaît, le diff est recalculé", async () => {
        await processDecision('HW-neuf', 'refuse', 'circuit');

        expect(h.showConfirmSpy).toHaveBeenCalledTimes(1);
        expect(h.showConfirmSpy.mock.calls[0][1]).toContain('Boucle de test');
        expect(h.performCircuitDeletionSpy).toHaveBeenCalledWith('HW-neuf');
        expect(document.getElementById('cc-diff-item-HW-neuf')).toBeNull();
        expect(prepareDiffDataSpy).toHaveBeenCalled();
        expect(h.revertCircuitToPublishedSpy).not.toHaveBeenCalled();
    });

    it("« Garder » : rien ne bouge", async () => {
        h.showConfirmSpy.mockImplementation(() => Promise.resolve(false));

        await processDecision('HW-neuf', 'refuse', 'circuit');

        expect(h.performCircuitDeletionSpy).not.toHaveBeenCalled();
        expect(document.getElementById('cc-diff-item-HW-neuf')).not.toBeNull();
    });

    it("une MODIFICATION d'un circuit publié garde le chemin habituel (version publiée)", async () => {
        diffData.circuits = [{ id: 'HW-off', name: 'Nom publié', changes: [] }];
        h.fetchWithTimeoutSpy.mockResolvedValue({ ok: true, json: async () => ([{ id: 'HW-off', name: 'Nom publié', poiIds: ['a'] }]) });

        await processDecision('HW-off', 'refuse', 'circuit');

        expect(h.performCircuitDeletionSpy).not.toHaveBeenCalled();
        expect(h.revertCircuitToPublishedSpy).toHaveBeenCalled();
    });
});

// Conflits à la publication (18/11/2026) : enregistrement des choix de l'écran
// « Résoudre ». En ligne = le champ quitte l'overlay ; ici / version finale = le
// champ reste et son départ devient la version en ligne.
describe('resolveConflicts', () => {
    const S1 = '1'.repeat(40), S2 = '2'.repeat(40);
    let feature;
    beforeEach(() => {
        vi.clearAllMocks();
        feature = { geometry: { coordinates: [4.45956, 50.36277] }, properties: { HW_ID: 'G', 'Accès': '' } };
        mockState.loadedFeatures = [feature];
        mockState.userData = { G: {
            lat: 50.36277, lng: 4.45956, 'Accès': 'Intérieur visitable', description: 'Ici.', notes: 'perso',
            _baseSha: { lat: S1, lng: S1, 'Accès': S1, description: S1 },
        } };
        diffData.onlineGeojsonSha = S2;
        diffData.originalFeatures = [{ geometry: { coordinates: [4.4594862, 50.3630564] }, properties: { HW_ID: 'G', 'Accès': 'Extérieur seulement', description: 'En ligne.' } }];
    });

    it('en ligne pour la position, ici pour l’accès, version finale pour le texte', async () => {
        await resolveConflicts('G', [
            { key: 'position', choice: 'online' },
            { key: 'Accès', choice: 'local' },
            { key: 'description', choice: 'final', value: 'Ici. En ligne.' },
        ]);
        const ud = mockState.userData.G;
        expect(ud.lat).toBeUndefined();
        expect(ud.lng).toBeUndefined();
        expect(feature.geometry.coordinates).toEqual([4.4594862, 50.3630564]);
        expect(ud['Accès']).toBe('Intérieur visitable');
        expect(ud.description).toBe('Ici. En ligne.');
        expect(ud.notes).toBe('perso');
        expect(ud._baseSha).toEqual({ 'Accès': S2, description: S2 });
        expect(h.removePoiDataKeysSpy).toHaveBeenCalledWith('djerba', 'G', ['lat', 'lng']);
        expect(h.savePoiDataSpy).toHaveBeenCalledWith('djerba', 'G', { description: 'Ici. En ligne.', _baseSha: { 'Accès': S2, description: S2 } });
        expect(prepareDiffDataSpy).toHaveBeenCalled();
    });

    it('sans version en ligne connue : rien n’est touché', async () => {
        diffData.onlineGeojsonSha = null;
        await resolveConflicts('G', [{ key: 'position', choice: 'online' }]);
        expect(mockState.userData.G.lat).toBe(50.36277);
        expect(h.removePoiDataKeysSpy).not.toHaveBeenCalled();
    });
});

// Publier malgré un conflit (18/11/2026) : ce que « Tout publier » laisse de côté.
describe('conflictHold', () => {
    it('champs retenus (position → lat + lng), circuits passant par une position en conflit', () => {
        mockState.officialCircuits = [];
        mockState.myCircuits = [{ id: 'C1', name: 'Boucle', poiIds: ['G', 'X'] }, { id: 'C2', name: 'Autre', poiIds: ['X'] }];
        const diff = {
            pois: [
                { id: 'G', name: 'Grotte', conflicts: [{ key: 'position' }, { key: 'description' }] },
                { id: 'B', name: 'Beffroi', changes: [{ key: 'Accès' }] },
            ],
            circuits: [{ id: 'C1', name: 'Boucle' }, { id: 'C2', name: 'Autre' }],
            originalFeatures: [{ properties: { HW_ID: 'G' } }],
        };
        const hold = conflictHold(diff);
        expect([...hold.fields.keys()]).toEqual(['G']);
        expect([...hold.fields.get('G').keys].sort()).toEqual(['description', 'lat', 'lng']);
        expect([...hold.circuits]).toEqual(['C1']);
    });

    it('sans conflit : rien de côté', () => {
        const hold = conflictHold({ pois: [{ id: 'B', changes: [] }], circuits: [{ id: 'C1' }], originalFeatures: [] });
        expect(hold.fields.size).toBe(0);
        expect(hold.circuits.size).toBe(0);
    });
});

// Confirmation de publication (18/11/2026) : retours à la ligne gardés, noms échappés.
describe('confirmHtml', () => {
    it('garde les retours à la ligne et échappe le HTML', () => {
        expect(confirmHtml('1 conflit :\n• Grotte <b>\n\nPublier ?')).toBe('1 conflit :<br>• Grotte &lt;b&gt;<br><br>Publier ?');
    });
});
