import { describe, it, expect, vi, beforeEach } from 'vitest';

// ============================================================================
// Mocks — on isole admin-diff-engine de ses dépendances lourdes :
//   - state.js : objet global mutable par test
//   - data.js  : helpers purs (getPoiId / getPoiName) — note : le module réel
//                les importe depuis utils.js, mais on mock quand même data.js
//                (dépendance transitive potentielle côté admin-*)
//   - database.js : getAllPendingAdminPhotos déclenche initDB (IndexedDB
//                   indisponible sous jsdom) → stub minimal
//   - fetch global : URLs GitHub raw (geojson, circuits.json, tested_*.json)
// ============================================================================

global.fetch = vi.fn();

// Liste des fichiers GPX publiés (12/11/2026) : null par défaut = inconnue, donc
// aucun « fichier manquant » signalé. Un test la remplit pour simuler un GPX absent.
const repoDir = vi.hoisted(() => ({ files: null }));
vi.mock('../src/repo-read.js', async (importOriginal) => ({
    ...(await importOriginal()),
    listRepoDir: vi.fn(async () => repoDir.files),
}));

vi.mock('../src/state.js', () => {
    const mod = ({
    state: {
        currentMapId: 'djerba',
        loadedFeatures: [],
        customFeatures: [],
        userData: {},
        officialCircuits: [],
        myCircuits: [],
        testedCircuits: {}
    }
});
    // Ajout 07/09/2026 : getActiveMapId lit le MEME etat mocke que le module,
    // pour qu'un test qui change currentMapId change aussi la cle resolue.
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || mod.state.destinations?.activeMapId || 'djerba';
    return mod;
});

vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f.properties.HW_ID || f.id,
    getPoiName: (f) => f.properties.Nom || 'Sans nom'
}));

vi.mock('../src/database.js', () => ({
    getAllPendingAdminPhotos: vi.fn(() => Promise.resolve({})),
    removePoiDataKeys: vi.fn(() => Promise.resolve(0))
}));

import { state } from '../src/state.js';
import { getAllPendingAdminPhotos, removePoiDataKeys } from '../src/database.js';
import {
    prepareDiffData,
    reconcileLocalChanges,
    purgeOrphanPendingPois,
    purgeOrphanPendingCircuits,
    diffData
} from '../src/admin-diff-engine.js';
import { trackFingerprint, rememberPublishedTrack } from '../src/track-fingerprint.js';
import { gpxStepsOf, stepsFingerprint } from '../src/gpx-steps.js';

// ----------------------------------------------------------------------------
// Helper : mock fetch par défaut (geojson vide, circuits vides, tested vide).
// Les tests spécifiques surchargent via mockImplementation pour injecter
// des données remote particulières.
// ----------------------------------------------------------------------------
function defaultFetchImpl(url) {
    if (url.includes('.geojson')) {
        return Promise.resolve({ ok: true, json: async () => ({ type: 'FeatureCollection', features: [] }) });
    }
    if (url.includes('tested_')) {
        return Promise.resolve({ ok: true, json: async () => ({}) });
    }
    if (url.includes('.json')) {
        return Promise.resolve({ ok: true, json: async () => ([]) });
    }
    return Promise.reject(new Error('URL non gérée: ' + url));
}

describe('Admin Diff Engine', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        state.loadedFeatures = [];
        state.customFeatures = [];
        state.userData = {};
        state.officialCircuits = [];
        state.myCircuits = [];
        state.testedCircuits = {};
        // diffData est un export mutable (module-level) — on le remet à plat
        diffData.pois = [];
        diffData.circuits = [];
        diffData.testedChanges = { additions: [], removals: [], hasChanges: false, snapshot: {} };
        diffData.pendingPhotos = {};
        diffData.stats = { poisModified: 0, photosAdded: 0, circuitsModified: 0, testedChanged: 0, pendingPhotoCount: 0 };
        diffData.originalFeatures = [];

        global.fetch.mockImplementation(defaultFetchImpl);
        getAllPendingAdminPhotos.mockResolvedValue({});
    });

    // ========================================================================
    // 1. reconcileLocalChanges — pistage du brouillon admin
    // ========================================================================
    describe('reconcileLocalChanges', () => {
        it('ajoute les customFeatures manquants au draft comme creation', () => {
            state.customFeatures = [
                { properties: { HW_ID: 'custom_1', Nom: 'Mon lieu' } }
            ];
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const changed = reconcileLocalChanges(draft, null, null);

            expect(changed).toBe(true);
            expect(draft.pendingPois['custom_1']).toMatchObject({ type: 'creation' });
            expect(typeof draft.pendingPois['custom_1'].timestamp).toBe('number');
        });

        it('ignore userData si seulement des clés "personnelles" (vu, notes, planifie)', () => {
            // Ces clés vivent dans Gist sync (privées) — elles NE DOIVENT PAS
            // déclencher une entrée dans le brouillon admin (sinon publication
            // de données perso sur le repo public).
            state.userData = {
                'poi_1': { vu: true, notes: 'Super endroit', planifieCounter: 3, hidden: true }
            };
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const changed = reconcileLocalChanges(draft, null, null);

            expect(changed).toBe(false);
            expect(draft.pendingPois).toEqual({});
        });

        it('régression A1 : `incontournable` (perso) seule ne crée pas d\'entrée draft', () => {
            // Avant le fix A1, `incontournable` n'était dans aucune des listes
            // ignoredKeys (admin-diff-engine + data.js) — le marquer comme
            // favori côté admin créait un draft puis fuit dans le geojson public.
            state.userData = {
                'poi_1': { incontournable: true }
            };
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const changed = reconcileLocalChanges(draft, null, null);

            expect(changed).toBe(false);
            expect(draft.pendingPois).toEqual({});
        });

        it('régression A1 : mix incontournable (perso) + Description (métier) → tracé update', () => {
            // La présence de `incontournable` ne doit pas masquer une vraie
            // modif métier qui, elle, doit être tracée normalement.
            state.userData = {
                'poi_1': { incontournable: true, Description: 'Nouveau texte' }
            };
            const draft = { pendingPois: {}, pendingCircuits: {} };

            reconcileLocalChanges(draft, null, null);

            expect(draft.pendingPois['poi_1']).toMatchObject({ type: 'update' });
        });

        it('tracke une modification structurelle userData comme update', () => {
            state.userData = {
                'poi_1': { description: 'Nouveau texte', vu: true } // vu ignoré, description meaningful
            };
            const draft = { pendingPois: {}, pendingCircuits: {} };

            reconcileLocalChanges(draft, null, null);

            expect(draft.pendingPois['poi_1']).toMatchObject({ type: 'update' });
        });

        it('tracke une soft-suppression (_deleted) comme delete', () => {
            state.userData = {
                'poi_1': { _deleted: true }
            };
            const draft = { pendingPois: {}, pendingCircuits: {} };

            reconcileLocalChanges(draft, null, null);

            expect(draft.pendingPois['poi_1']).toMatchObject({ type: 'delete' });
        });

        it('retire du draft les circuits fantômes (absents / sans realTrack / supprimés)', () => {
            // c1 valide, c2 brouillon, c3 corbeille, c4 inexistant
            state.myCircuits = [
                { id: 'c1', realTrack: [[10, 11]] },
                { id: 'c2', realTrack: [] },
                { id: 'c3', realTrack: [[10, 11]], isDeleted: true }
            ];
            const draft = {
                pendingPois: {},
                pendingCircuits: { c1: true, c2: true, c3: true, c4: true }
            };

            const changed = reconcileLocalChanges(draft, null, null);

            expect(changed).toBe(true);
            expect(draft.pendingCircuits).toEqual({ c1: true });
        });

        it('appelle saveDraftCallback + updateBadgeCallback uniquement si changement', () => {
            state.customFeatures = [{ properties: { HW_ID: 'custom_1' } }];
            const draft = { pendingPois: {}, pendingCircuits: {} };
            const saveDraft = vi.fn();
            const updateBadge = vi.fn();

            reconcileLocalChanges(draft, saveDraft, updateBadge);

            expect(saveDraft).toHaveBeenCalledWith(draft);
            expect(updateBadge).toHaveBeenCalledTimes(1);
        });
    });

    // ========================================================================
    // 2. prepareDiffData — Circuits : sécurité des publications (historique)
    // ========================================================================
    describe('prepareDiffData — circuits : sécurité des publications', () => {
        it('NE DOIT PAS proposer un circuit sans trace réelle (Brouillon)', async () => {
            state.myCircuits = [{
                id: 'circuit_brouillon_123',
                name: 'Mon Beau Circuit en cours',
                poiIds: ['poi1', 'poi2'],
                realTrack: [] // TRACE VIDE = BROUILLON
            }];
            const adminDraft = { pendingPois: {}, pendingCircuits: {} };

            const result = await prepareDiffData(adminDraft);

            expect(result.circuits.length).toBe(0);
        });

        it('DOIT proposer un circuit avec une trace valide', async () => {
            state.myCircuits = [{
                id: 'circuit_valide_456',
                name: 'Circuit Fini',
                poiIds: ['poi1', 'poi2'],
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];
            const adminDraft = { pendingPois: {}, pendingCircuits: {} };

            const result = await prepareDiffData(adminDraft);

            expect(result.circuits.length).toBe(1);
            expect(result.circuits[0].id).toBe('circuit_valide_456');
            expect(result.circuits[0].isCreation).toBe(true);
        });

        // Régression du 13/09/2026 : la copie locale d'un officiel supprimé du
        // serveur réapparaissait en « NOUVEAU » (et aurait été republiée).
        it('NE propose PAS en « NOUVEAU » une copie officielle absente de l\'index (orpheline)', async () => {
            state.officialCircuits = [];
            state.myCircuits = [{
                id: 'HW-SUPPRIME', name: 'Officiel supprimé du serveur',
                poiIds: ['poi1', 'poi2'], realTrack: [[10.1, 11.2], [10.2, 11.3]],
                isOfficial: true, mapId: 'djerba',
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.some(c => c.id === 'HW-SUPPRIME')).toBe(false);
        });

        it('propose toujours en « NOUVEAU » un vrai circuit neuf à côté d\'une copie orpheline', async () => {
            state.myCircuits = [
                { id: 'HW-SUPPRIME', name: 'Orphelin', poiIds: ['a', 'b'], realTrack: [[1, 1], [2, 2]], isOfficial: true },
                { id: 'HW-NEUF', name: 'Neuf', poiIds: ['a', 'b'], realTrack: [[1, 1], [2, 2]] },
            ];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.map(c => c.id)).toEqual(['HW-NEUF']);
            expect(result.circuits[0].isCreation).toBe(true);
        });

        // 12/11/2026 : l'index garde le retour d'une boucle (plus de Set, cf. #624).
        it('NE signale PAS une boucle publiée avec son retour (séquences identiques)', async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'loop1', name: 'Boucle', poiIds: ['A', 'B', 'C', 'A'] }
                ]) });
            });
            state.officialCircuits = [{
                id: 'loop1', name: 'Boucle', poiIds: ['A', 'B', 'C', 'A'], // étape 1 = étape 4 (retour)
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.length).toBe(0);
        });

        // Boucle publiée avant le correctif : l'index avait perdu le retour. La
        // différence doit ressortir, pour que la republication le rétablisse.
        it('signale une boucle publiée SANS son retour (avant le 12/11/2026)', async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'loop1', name: 'Boucle', poiIds: ['A', 'B', 'C'] }
                ]) });
            });
            state.officialCircuits = [{
                id: 'loop1', name: 'Boucle', poiIds: ['A', 'B', 'C', 'A'], // étape 1 = étape 4 (retour)
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.length).toBe(1);
            const ch = result.circuits[0].changes.find(c => c.key === 'Étapes');
            expect(ch).toEqual({ key: 'Étapes', old: '3 étapes', new: '4 étapes' });
        });

        it("signale un circuit dont le GPX publié a disparu du dépôt", async () => {
            // 12/11/2026 : le renommage d'une boucle homonyme a supprimé ce fichier.
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'tag', name: 'Boucle autour de Rym Beach', poiIds: ['A', 'B', 'A'], file: 'djerba/Boucle autour de Rym Beach.gpx' }
                ]) });
            });
            state.officialCircuits = [{ id: 'tag', name: 'Boucle autour de Rym Beach', poiIds: ['A', 'B', 'A'], realTrack: [[10.1, 11.2], [10.2, 11.3]] }];
            repoDir.files = new Set(['Boucle autour de Rym Beach via Lella Hadhria.gpx']);

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });
            repoDir.files = null;

            expect(result.circuits.length).toBe(1);
            expect(result.circuits[0].changes).toContainEqual({ key: 'Fichier GPX', old: 'absent du dépôt', new: 'republié' });
        });

        it("ne signale rien quand le GPX est bien là", async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'tag', name: 'Boucle', poiIds: ['A', 'B', 'A'], file: 'djerba/Boucle.gpx' }
                ]) });
            });
            state.officialCircuits = [{ id: 'tag', name: 'Boucle', poiIds: ['A', 'B', 'A'], realTrack: [[10.1, 11.2], [10.2, 11.3]] }];
            repoDir.files = new Set(['Boucle.gpx']);

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });
            repoDir.files = null;

            expect(result.circuits.length).toBe(0);
        });

        it("prévient d'un nom en double sur un NOUVEAU circuit", async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'pub', name: 'Boucle autour de Rym Beach', poiIds: ['A', 'B', 'A'] }
                ]) });
            });
            state.officialCircuits = [{ id: 'pub', name: 'Boucle autour de Rym Beach', poiIds: ['A', 'B', 'A'], realTrack: [[10.1, 11.2], [10.2, 11.3]] }];
            state.myCircuits = [{ id: 'neuf', name: 'boucle autour de RYM beach', poiIds: ['A', 'C', 'A'], realTrack: [[1, 1], [2, 2]] }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            const neuf = result.circuits.find(c => c.id === 'neuf');
            expect(neuf.changes.some(ch => ch.key === 'Nom en double' && ch.old.includes('Boucle autour de Rym Beach'))).toBe(true);
        });

        it('signale BIEN un vrai changement d\'étapes (POI ajouté)', async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([
                    { id: 'c5', name: 'C', poiIds: ['A', 'B', 'C'] }
                ]) });
            });
            state.officialCircuits = [{
                id: 'c5', name: 'C', poiIds: ['A', 'B', 'C', 'D'], // vrai ajout de D
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.length).toBe(1);
            expect(result.circuits[0].changes.some(ch => ch.key === 'Étapes')).toBe(true);
        });

        // Description (réactivée le 14/09/2026) : comparée signatures retirées des
        // deux côtés. Désactivée du 21/05 au 14/09 car l'index portait une constante
        // et la copie locale une signature collée → faux « modifié » permanent.
        const withRemoteCircuit = (remote) => global.fetch.mockImplementation((url) => {
            if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
            if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
            if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([remote]) });
        });

        it('NE signale PAS de modification quand les deux côtés ne portent qu\'une signature', async () => {
            withRemoteCircuit({ id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'], description: 'Circuit généré par Heripia — heripia.com' });
            state.officialCircuits = [{
                id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'],
                description: '(Créé par History Walk)', // ancienne signature seule
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.length).toBe(0);
        });

        it('NE signale PAS de modification pour un même texte, signature en plus ou en moins', async () => {
            withRemoteCircuit({ id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'], description: 'Une jolie balade le long de la côte.' });
            state.officialCircuits = [{
                id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'],
                description: 'Une jolie balade le long de la côte.\n\nCircuit généré par Heripia — heripia.com',
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits.length).toBe(0);
        });

        it('signale une vraie description face à un index qui ne porte que la constante', async () => {
            withRemoteCircuit({ id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'], description: 'Circuit généré par Heripia — heripia.com' });
            state.officialCircuits = [{
                id: 'desc1', name: 'Circuit Desc', poiIds: ['A', 'B'],
                description: 'Une jolie balade le long de la côte.',
                realTrack: [[10.1, 11.2], [10.2, 11.3]]
            }];

            const result = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(result.circuits).toHaveLength(1);
            expect(result.circuits[0].changes).toEqual([
                { key: 'Description', old: '—', new: 'Une jolie balade le long de la côte.' }
            ]);
        });

        it('DOIT proposer la suppression d\'un circuit effacé localement (Ghost Prevention)', async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({
                    ok: true,
                    json: async () => ([{ id: 'circuit_serveur_789', name: 'Vieux Circuit' }])
                });
            });
            state.myCircuits = [{
                id: 'circuit_serveur_789',
                name: 'Vieux Circuit',
                isDeleted: true
            }];
            const adminDraft = { pendingPois: {}, pendingCircuits: {} };

            const result = await prepareDiffData(adminDraft);

            expect(result.circuits.length).toBe(1);
            expect(result.circuits[0].isDeletion).toBe(true);
            expect(result.circuits[0].changes[0].new).toBe('SUPPRESSION');
        });

        it('DOIT ignorer les modifications personnelles "invisibles" sur un POI', async () => {
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'poi_1', Nom: 'Phare' },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            state.loadedFeatures = [remotePoi];
            state.userData = {
                'poi_1': { visited: true, notes: 'Super endroit, je reviendrai.' }
            };
            const adminDraft = { pendingPois: { 'poi_1': { type: 'update' } }, pendingCircuits: {} };

            const result = await prepareDiffData(adminDraft);

            expect(result.pois.length).toBe(0);
            expect(result.stats.poisModified).toBe(0);
        });
    });

    // ========================================================================
    // 3. prepareDiffData — Changes sur POIs
    // ========================================================================
    describe('prepareDiffData — POIs', () => {
        // Cadrage des photos d'en-tête (photo-focus.js, v3.7.488) : un objet.
        // Le test générique String() verrait « [object Object] » des deux côtés.
        const withPublishedPoi = (props) => {
            const remotePoi = { type: 'Feature', properties: { HW_ID: 'pf_1', Nom: 'Église', ...props }, geometry: { type: 'Point', coordinates: [4, 50] } };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                return defaultFetchImpl(url);
            });
            return remotePoi;
        };

        it('voit un cadrage de photo ajouté (« Cadrage photo »)', async () => {
            const remote = withPublishedPoi({ photos: ['photos/a.jpg'] });
            state.loadedFeatures = [{ ...remote, properties: { ...remote.properties, userData: { photoFocus: { 'a.jpg': 20 } } } }];
            state.userData = { pf_1: { photoFocus: { 'a.jpg': 20 } } };

            const r = await prepareDiffData({ pendingPois: { pf_1: { type: 'update' } }, pendingCircuits: {} });

            const change = r.pois.find(p => p.id === 'pf_1')?.changes.find(c => c.key === 'Cadrage photo');
            expect(change).toEqual(expect.objectContaining({ old: '—', new: '1 photo(s) cadrée(s)' }));
        });

        it('voit un cadrage modifié à nombre égal', async () => {
            const remote = withPublishedPoi({ photos: ['photos/a.jpg'], photoFocus: { 'a.jpg': 20 } });
            state.loadedFeatures = [{ ...remote, properties: { ...remote.properties, userData: { photoFocus: { 'a.jpg': 70 } } } }];
            state.userData = { pf_1: { photoFocus: { 'a.jpg': 70 } } };

            const r = await prepareDiffData({ pendingPois: { pf_1: { type: 'update' } }, pendingCircuits: {} });

            expect(r.pois.find(p => p.id === 'pf_1')?.changes.some(c => c.key === 'Cadrage photo')).toBe(true);
        });

        it('cadrage identique au publié (ordre des clés différent) : aucun changement', async () => {
            const remote = withPublishedPoi({ photos: ['photos/a.jpg', 'photos/b.jpg'], photoFocus: { 'b.jpg': 30, 'a.jpg': 20 } });
            state.loadedFeatures = [{ ...remote, properties: { ...remote.properties, userData: { photoFocus: { 'a.jpg': 20, 'b.jpg': 30 } } } }];
            state.userData = { pf_1: { photoFocus: { 'a.jpg': 20, 'b.jpg': 30 } } };

            const r = await prepareDiffData({ pendingPois: { pf_1: { type: 'update' } }, pendingCircuits: {} });

            expect(r.pois.find(p => p.id === 'pf_1')).toBeUndefined();
        });

        it('cadrage remis au centre (null) sur une photo cadrée publiée : changement vu', async () => {
            const remote = withPublishedPoi({ photos: ['photos/a.jpg'], photoFocus: { 'a.jpg': 20 } });
            state.loadedFeatures = [{ ...remote, properties: { ...remote.properties, userData: { photoFocus: null } } }];
            state.userData = { pf_1: { photoFocus: null } };

            const r = await prepareDiffData({ pendingPois: { pf_1: { type: 'update' } }, pendingCircuits: {} });

            const change = r.pois.find(p => p.id === 'pf_1')?.changes.find(c => c.key === 'Cadrage photo');
            expect(change).toEqual(expect.objectContaining({ old: '1 photo(s) cadrée(s)', new: '—' }));
        });

        it('ignore une suppression sans original GitHub (POI jamais publié → pas de « SUPPRESSION / Inconnu »)', async () => {
            const draft = { pendingPois: { 'ghost_1': { type: 'delete', timestamp: 1 } }, pendingCircuits: {} };
            global.fetch.mockImplementation(defaultFetchImpl); // geojson vide → pas d'original

            const r = await prepareDiffData(draft);

            expect(r.pois.find(p => p.id === 'ghost_1')).toBeUndefined();
            expect(r.stats.poisModified).toBe(0);
        });

        it('surface une suppression d\'un POI réellement publié sur GitHub (non-régression)', async () => {
            const draft = { pendingPois: { 'real_1': { type: 'delete', timestamp: 1 } }, pendingCircuits: {} };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [{ properties: { HW_ID: 'real_1', Nom: 'Publié' } }] }) });
                }
                return defaultFetchImpl(url);
            });

            const r = await prepareDiffData(draft);

            const d = r.pois.find(p => p.id === 'real_1');
            expect(d).toBeDefined();
            expect(d.isDeletion).toBe(true);
            expect(r.stats.poisModified).toBe(1);
        });

        it('détecte un changement de Position (coordonnées différentes)', async () => {
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare' },
                geometry: { type: 'Point', coordinates: [10.0, 20.0] }
            };
            const localPoi = {
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare', userData: {} },
                geometry: { type: 'Point', coordinates: [10.001, 20.001] }
            };
            state.loadedFeatures = [localPoi];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: { p1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.pois.length).toBe(1);
            const posChange = r.pois[0].changes.find(c => c.key === 'Position');
            expect(posChange).toBeDefined();
            // Format "lat, lng" (ordre inversé par rapport à GeoJSON [lng, lat])
            expect(posChange.old).toBe('20.00000, 10.00000');
            expect(posChange.new).toBe('20.00100, 10.00100');
        });

        it('régression A1 : `incontournable` (perso) n\'apparaît jamais dans les changes', async () => {
            // Avant le fix A1, la liste display ignoredKeys ne contenait pas
            // `incontournable, notes, planifie` — un POI déjà tracé pour une
            // autre raison (ex: changement de description) affichait aussi
            // ces clés perso dans le diff CC, suggérant à l'admin de les
            // publier alors qu'elles devaient rester locales (Gist privé).
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare', description: 'Original' },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            state.loadedFeatures = [{
                type: 'Feature',
                properties: {
                    HW_ID: 'p1',
                    Nom: 'Phare',
                    description: 'Modifié',
                    userData: { incontournable: true, notes: 'priv', planifie: true, hidden: true }
                },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: { p1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            const changeKeys = r.pois[0].changes.map(c => c.rawKey || c.key);
            // Aucune clé personnelle ne doit apparaître dans les changes affichés
            ['incontournable', 'notes', 'planifie', 'hidden', 'vu', 'vuManual', 'visitedByCircuits'].forEach(k => {
                expect(changeKeys).not.toContain(k);
            });
            // Mais le vrai changement métier (description) reste détecté
            const descChange = r.pois[0].changes.find(c => c.rawKey === 'description');
            expect(descChange).toBeDefined();
        });

        it('détecte une modification de description', async () => {
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare', description: 'Texte original' },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare', description: 'Texte modifié', userData: {} },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: { p1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            const descChange = r.pois[0].changes.find(c => c.rawKey === 'description');
            expect(descChange).toBeDefined();
            expect(descChange.key).toBe('Description'); // libellé utilisateur
            expect(descChange.old).toBe('Texte original');
            expect(descChange.new).toBe('Texte modifié');
        });

        it('incrémente stats.photosAdded quand le nombre de photos augmente', async () => {
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'p1', Nom: 'Phare', photos: [{ url: 'a.jpg' }] },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            state.loadedFeatures = [{
                type: 'Feature',
                properties: {
                    HW_ID: 'p1',
                    Nom: 'Phare',
                    photos: [{ url: 'a.jpg' }, { url: 'b.jpg' }, { url: 'c.jpg' }],
                    userData: {}
                },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: { p1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.stats.photosAdded).toBe(2); // 1 → 3
            const photoChange = r.pois[0].changes.find(c => c.key === 'Photos');
            expect(photoChange.old).toBe('1 photo(s)');
            expect(photoChange.new).toBe('3 photo(s)');
        });

        // Chantier dépôt de photos (02/11/2026) : déménager une photo change son
        // adresse sans changer leur nombre. Avant, rien n'était signalé et le lieu
        // sortait des modifications en attente.
        describe('photos de même nombre', () => {
            const diffPhotos = async (published, local) => {
                const remotePoi = {
                    type: 'Feature',
                    properties: { HW_ID: 'p1', Nom: 'Chapelle', photos: published },
                    geometry: { type: 'Point', coordinates: [10, 20] }
                };
                state.loadedFeatures = [{
                    type: 'Feature',
                    properties: { HW_ID: 'p1', Nom: 'Chapelle', photos: published, userData: { photos: local } },
                    geometry: { type: 'Point', coordinates: [10, 20] }
                }];
                global.fetch.mockImplementation((url) => {
                    if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                    if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                    if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
                });
                const r = await prepareDiffData({ pendingPois: { p1: { type: 'update' } }, pendingCircuits: {} });
                return { r, change: r.pois[0]?.changes.find(c => c.key === 'Photos') };
            };
            const depot = 'https://stefanmartin1967.github.io/heripia-photos-charleroi/photos/a.jpg';

            it('adresse déménagée : signalée, sans compter de photo ajoutée', async () => {
                const { r, change } = await diffPhotos(['photos/a.jpg', 'photos/b.jpg'], [depot, 'photos/b.jpg']);
                expect(change).toEqual({ key: 'Photos', old: '2 photo(s)', new: '2 photo(s), 1 adresse(s) changée(s)' });
                expect(r.stats.poisModified).toBe(1);
                expect(r.stats.photosAdded).toBe(0);
            });

            it('ordre changé : signalé', async () => {
                const { change } = await diffPhotos(['photos/a.jpg', 'photos/b.jpg'], ['photos/b.jpg', 'photos/a.jpg']);
                expect(change.new).toBe('2 photo(s), ordre changé');
            });

            it('listes identiques : rien', async () => {
                const { change } = await diffPhotos(['photos/a.jpg'], ['photos/a.jpg']);
                expect(change).toBeUndefined();
            });
        });

        it('gère la migration d\'ID (type=migration, oldId → newId)', async () => {
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'new_id', Nom: 'Après migration', userData: {} },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            const draft = {
                pendingPois: { new_id: { type: 'migration', oldId: 'legacy_id' } },
                pendingCircuits: {}
            };

            const r = await prepareDiffData(draft);

            expect(r.pois.length).toBe(1);
            expect(r.pois[0].isMigration).toBe(true);
            const idChange = r.pois[0].changes[0];
            expect(idChange.key).toBe('IDENTIFIANT');
            expect(idChange.old).toBe('legacy_id');
            expect(idChange.new).toBe('new_id');
        });

        it('réunif PR1 : curation d\'un candidat de base → change « Curation » (pas skippé)', async () => {
            // Brouillon GitHub : le candidat est publié avec candidate:true (remote).
            // La curation pose userData.candidate=false → isCandidate(current)=false donc
            // la garde ne le saute plus, et le diff affiche « Candidat à curer → Validé ».
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'cand_1', 'Nom du site FR': 'Mosquée X', candidate: true },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'cand_1', 'Nom du site FR': 'Mosquée X', candidate: true, userData: { candidate: false } },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            state.userData = { cand_1: { candidate: false } };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: { cand_1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.pois.length).toBe(1);
            const cur = r.pois[0].changes.find(c => c.key === 'Curation');
            expect(cur).toBeDefined();
            expect(cur.old).toBe('À valider');
            expect(cur.new).toBe('Validé');
        });

        it('réunif : un candidat NON curé reste exclu du diff (ceinture+bretelles)', async () => {
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'cand_2', 'Nom du site FR': 'Y', candidate: true, userData: {} },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            const draft = { pendingPois: { cand_2: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.pois.find(p => p.id === 'cand_2')).toBeUndefined();
        });
    });

    // ========================================================================
    // 4. prepareDiffData — Modifications sur circuits existants
    // ========================================================================
    describe('prepareDiffData — circuits modifiés', () => {
        it('détecte un changement de nom sur un circuit existant', async () => {
            state.myCircuits = [{
                id: 'c1',
                name: 'Nouveau nom',
                realTrack: [[10, 11], [10, 12]],
                poiIds: ['p1']
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({
                    ok: true,
                    json: async () => ([{
                        id: 'c1',
                        name: 'Ancien nom',
                        realTrack: [[10, 11], [10, 12]],
                        poiIds: ['p1']
                    }])
                });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.circuits.length).toBe(1);
            expect(r.circuits[0].isCreation).toBeUndefined();
            const nomChange = r.circuits[0].changes.find(c => c.key === 'Nom');
            expect(nomChange.old).toBe('Ancien nom');
            expect(nomChange.new).toBe('Nouveau nom');
        });

        it('détecte un réordonnancement des poiIds', async () => {
            state.myCircuits = [{
                id: 'c1', name: 'Circuit',
                realTrack: [[10, 11]],
                poiIds: ['p1', 'p2', 'p3']
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({
                    ok: true,
                    json: async () => ([{
                        id: 'c1', name: 'Circuit',
                        realTrack: [[10, 11]],
                        poiIds: ['p3', 'p1', 'p2']
                    }])
                });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            const etapesChange = r.circuits[0].changes.find(c => c.key === 'Étapes');
            expect(etapesChange).toBeDefined();
        });

        // Tracé comparé par EMPREINTE au tracé publié (30/10/2026) : l'index
        // ne contient aucun tracé, une retouche du seul tracé (points de
        // passage) n'était ni publiable ni annulable.
        const makeTrack = (n, shift = 0) => Array.from({ length: n }, (_, i) => [10 + i * 0.01 + shift, 11 + i * 0.01]);
        const withRemote = (remote, gpx = null) => global.fetch.mockImplementation((url) => {
            if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
            if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
            if (url.includes('.gpx')) return Promise.resolve(gpx == null
                ? { ok: false, status: 404, text: async () => '' }
                : { ok: true, text: async () => gpx });
            if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([remote]) });
        });
        const toGpx = (track) => `<gpx><trk><trkseg>${track.map(([la, lo]) => `<trkpt lat="${la}" lon="${lo}"><ele>0</ele></trkpt>`).join('')}</trkseg></trk></gpx>`;

        it("signale un tracé différent de l'empreinte publiée (trackHash)", async () => {
            state.myCircuits = [{ id: 'tr1', name: 'Circuit', realTrack: makeTrack(20), poiIds: ['p1'] }];
            withRemote({ id: 'tr1', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)) });

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            const traceChange = r.circuits[0].changes.find(c => c.key === 'Tracé');
            expect(traceChange).toEqual({ key: 'Tracé', old: '10 pts', new: '20 pts' });
        });

        it('un tracé retouché au même nombre de points est bien signalé', async () => {
            state.myCircuits = [{ id: 'tr2', name: 'Circuit', realTrack: makeTrack(10, 0.001), poiIds: ['p1'] }];
            withRemote({ id: 'tr2', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)) });

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits[0].changes.map(c => c.key)).toEqual(['Tracé']);
        });

        it("même tracé que l'empreinte publiée : rien à publier", async () => {
            state.myCircuits = [{ id: 'tr3', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'] }];
            withRemote({ id: 'tr3', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)) });

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits.find(c => c.id === 'tr3')).toBeUndefined();
        });

        // D+ publié dans l'index depuis le 13/11/2026.
        it("signale un D+ local absent de l'index (circuit publié avant)", async () => {
            state.myCircuits = [{ id: 'as1', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'], ascend: 84 }];
            withRemote({ id: 'as1', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)) });

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits[0].changes).toEqual([{ key: 'Dénivelé', old: '—', new: 'D+ 84 m' }]);
        });

        it("même D+ que l'index, ou copie locale sans D+ : rien à publier", async () => {
            state.myCircuits = [
                { id: 'as2', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'], ascend: 84 },
            ];
            withRemote({ id: 'as2', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)), ascend: 84 });
            expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);

            state.myCircuits = [{ id: 'as2', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'], ascend: null }];
            expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);
        });

        // Variante et points de passage publiés dans l'index depuis le 13/11/2026.
        describe('variante et points de passage', () => {
            const base = (extra) => ({ id: 'vp1', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1', 'p2'], ...extra });
            const remote = (extra) => ({ id: 'vp1', name: 'Circuit', poiIds: ['p1', 'p2'], trackHash: trackFingerprint(makeTrack(10)), ...extra });
            const WP = { ids: ['p1', 'p2'], passages: { 'p1>p2#0': [[50.1, 4.1], [50.2, 4.2]] } };
            const run = async () => (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits;

            it("signale une variante et des points absents de l'index (circuit publié avant)", async () => {
                state.myCircuits = [base({ routing: { variant: 'chemins', force: 1, engine: 'local' }, waypoints: WP })];
                withRemote(remote({}));
                expect((await run())[0].changes).toEqual([
                    { key: 'Variante', old: '—', new: 'Chemins · force 1' },
                    { key: 'Points de passage', old: 'aucun', new: '2 points' },
                ]);
            });

            it("identiques à l'index (le moteur ne compte pas) : rien à publier", async () => {
                state.myCircuits = [base({ routing: { variant: 'chemins', force: 1, engine: 'local' }, waypoints: WP })];
                withRemote(remote({ routing: { variant: 'chemins', force: 1 }, waypoints: WP }));
                expect(await run()).toEqual([]);
            });

            it('copie locale sans ces champs : rien à publier', async () => {
                state.myCircuits = [base({})];
                withRemote(remote({ routing: { variant: 'direct' }, waypoints: WP }));
                expect(await run()).toEqual([]);
            });

            it('points déplacés, puis tous retirés (null)', async () => {
                withRemote(remote({ waypoints: WP }));
                state.myCircuits = [base({ waypoints: { ids: ['p1', 'p2'], passages: { 'p1>p2#0': [[50.1, 4.1], [50.3, 4.3]] } } })];
                expect((await run())[0].changes).toEqual([{ key: 'Points de passage', old: '2 points', new: '2 points (déplacés)' }]);
                state.myCircuits = [base({ waypoints: null })];
                expect((await run())[0].changes).toEqual([{ key: 'Points de passage', old: '2 points', new: 'aucun' }]);
            });

            it('force changée', async () => {
                state.myCircuits = [base({ routing: { variant: 'chemins', force: 3, avoid: true, weight: 1000 } })];
                withRemote(remote({ routing: { variant: 'chemins', force: 1 } }));
                expect((await run())[0].changes).toEqual([
                    { key: 'Variante', old: 'Chemins · force 1', new: 'Chemins · force 3 · éviter de repasser (poids 1000)' },
                ]);
            });
        });

        // Étapes du GPX publié (17/11/2026) : une fiche corrigée ne changeait ni
        // le nom, ni la liste des lieux, ni le tracé — le GPX restait périmé.
        describe('étapes du GPX publié', () => {
            const feat = (id, nom, lon = 10, lat = 33) => ({ properties: { HW_ID: id, 'Nom du site FR': nom }, geometry: { coordinates: [lon, lat] } });
            const wpts = (names) => names.map(([n, lon = 10, lat = 33]) => `<wpt lat="${lat}" lon="${lon}"><name>${n}</name><desc></desc></wpt>`).join('');
            const gpxWith = (names) => `<gpx>${wpts(names)}<trk><trkseg>${makeTrack(5).map(([la, lo]) => `<trkpt lat="${la}" lon="${lo}"/>`).join('')}</trkseg></trk></gpx>`;

            it('officiel jamais ouvert : renommage d’une étape et du nom automatique', async () => {
                state.loadedFeatures = [feat('k1', 'Mosquée Kharroubi'), feat('k2', 'Mosquée Om Turkiya', 10.1)];
                const entry = { id: 'st1', name: 'Circuit de Mosquée Kharoubi à Mosquée Turkiya', file: 'djerba/st1.gpx', poiIds: ['k1', 'k2'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['Mosquée Kharoubi'], ['Mosquée Turkiya', 10.1]]));

                const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

                const c = r.circuits.find(x => x.id === 'st1');
                expect(c.changes).toEqual([
                    { key: 'Étape renommée', old: 'Mosquée Kharoubi', new: 'Mosquée Kharroubi' },
                    { key: 'Étape renommée', old: 'Mosquée Turkiya', new: 'Mosquée Om Turkiya' },
                    { key: 'Nom', old: entry.name, new: 'Circuit de Mosquée Kharroubi à Mosquée Om Turkiya' },
                ]);
                expect(c.renameTo).toBe('Circuit de Mosquée Kharroubi à Mosquée Om Turkiya');
            });

            it('étape du milieu renommée : le nom du circuit ne bouge pas', async () => {
                state.loadedFeatures = [feat('m1', 'A'), feat('m2', 'Mosquée Takwa (Bardaoui)', 10.05), feat('m3', 'B', 10.1)];
                const entry = { id: 'st2', name: 'Circuit de A à B', file: 'djerba/st2.gpx', poiIds: ['m1', 'm2', 'm3'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['Mosquée Taqwa', 10.05], ['B', 10.1]]));

                const c = (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits.find(x => x.id === 'st2');
                expect(c.changes).toEqual([{ key: 'Étape renommée', old: 'Mosquée Taqwa', new: 'Mosquée Takwa (Bardaoui)' }]);
                expect(c.renameTo).toBeUndefined();
            });

            it('nom tapé à la main : jamais renommé', async () => {
                state.loadedFeatures = [feat('h1', 'A2'), feat('h2', 'B', 10.1)];
                const entry = { id: 'st3', name: 'Les mosquées du nord', file: 'djerba/st3.gpx', poiIds: ['h1', 'h2'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['B', 10.1]]));

                const c = (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits.find(x => x.id === 'st3');
                expect(c.changes.map(x => x.key)).toEqual(['Étape renommée']);
                expect(c.renameTo).toBeUndefined();
            });

            it('fiche déplacée : position signalée', async () => {
                state.loadedFeatures = [feat('p1x', 'A', 10.2), feat('p2x', 'B', 10.1)];
                const entry = { id: 'st4', name: 'Circuit de A à B', file: 'djerba/st4.gpx', poiIds: ['p1x', 'p2x'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['B', 10.1]]));

                const c = (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits.find(x => x.id === 'st4');
                expect(c.changes).toEqual([{ key: 'Étapes du GPX', old: 'GPX publié', new: '1 étape : position, description ou lien' }]);
            });

            it('GPX à jour, ou empreinte de l’index identique : rien à publier', async () => {
                state.loadedFeatures = [feat('o1', 'A'), feat('o2', 'B', 10.1)];
                const entry = { id: 'st5', name: 'Circuit de A à B', file: 'djerba/st5.gpx', poiIds: ['o1', 'o2'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['B', 10.1]]));
                expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);

                // L'index porte l'empreinte : le GPX n'est même pas lu.
                const steps = gpxStepsOf(state.loadedFeatures);
                const indexed = { ...entry, id: 'st6', file: 'djerba/st6.gpx', stepsHash: stepsFingerprint(steps) };
                state.officialCircuits = [{ ...indexed, isOfficial: true }];
                withRemote(indexed, null);
                expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);
            });

            // 19/12/2026 : le départ renommé dans la même publication que le
            // circuit retracé — le GPX publié porte déjà le nouveau nom, le nom
            // du circuit garde l'ancien (« belle motte »).
            it('GPX à jour mais nom resté sur l’ancienne écriture : nouveau nom proposé', async () => {
                state.loadedFeatures = [feat('bm1', 'Cimetière français de Belle-Motte'), feat('bm2', 'Chapelle', 10.1)];
                const entry = { id: 'bm', name: 'Boucle autour de Cimetière français de belle motte', file: 'charleroi/bm.gpx', poiIds: ['bm1', 'bm2', 'bm1'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['Cimetière français de Belle-Motte'], ['Chapelle', 10.1], ['Cimetière français de Belle-Motte']]));

                const c = (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits.find(x => x.id === 'bm');
                expect(c.changes).toEqual([{ key: 'Nom', old: entry.name, new: 'Boucle autour de Cimetière français de Belle-Motte' }]);
                expect(c.renameTo).toBe('Boucle autour de Cimetière français de Belle-Motte');
                expect(c.renameFrom).toBe(entry.name);
                expect(c.fromSteps).toBe(true);
            });

            // 31/12/2026 : les lieux ont perdu la zone entre parenthèses, dans le
            // GPX publié aussi ; le nom du circuit l'avait gardée.
            it('zone entre parenthèses restée dans le nom du circuit : nom sans zone proposé', async () => {
                const zoned = (id, nom, zone, lon) => { const f = feat(id, nom, lon); f.properties.Zone = zone; return f; };
                state.loadedFeatures = [zoned('z1', 'Église Saint-Pierre', 'Montignies-sur-Sambre'), zoned('z2', 'Mosquée Al Hidaya', 'Midoun', 10.1), zoned('z3', 'Église Saint-François-Xavier (Wainage)', 'Farciennes', 10.2)];
                const names = async (name, poiIds, id) => {
                    const entry = { id, name, file: `djerba/${id}.gpx`, poiIds };
                    state.officialCircuits = [{ ...entry, isOfficial: true }];
                    withRemote(entry, gpxWith(poiIds.map((p) => { const f = state.loadedFeatures.find((x) => x.properties.HW_ID === p); return [f.properties['Nom du site FR'], f.geometry.coordinates[0]]; })));
                    return (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits[0]?.renameTo;
                };
                expect(await names("Boucle autour d'Église Saint-Pierre (Montignies-sur-Sambre)", ['z1', 'z2', 'z1'], 'zo1')).toBe("Boucle autour d'Église Saint-Pierre");
                expect(await names("Circuit d'Église Saint-Pierre à Mosquée Al Hidaya (Midoun)", ['z1', 'z2'], 'zo2')).toBe("Circuit d'Église Saint-Pierre à Mosquée Al Hidaya");
                // Une parenthèse qui dit autre chose que la zone reste ; un nom à la main aussi.
                expect(await names("Boucle autour d'Église Saint-François-Xavier (Wainage)", ['z3', 'z1', 'z3'], 'zo3')).toBeUndefined();
                expect(await names('Balade de Montignies (Montignies-sur-Sambre)', ['z1', 'z2', 'z1'], 'zo4')).toBeUndefined();
            });

            it('nom automatique rendu unique (« (2) ») et à jour : rien à publier', async () => {
                state.loadedFeatures = [feat('u1', 'A'), feat('u2', 'B', 10.1)];
                const entry = { id: 'u', name: 'Circuit de A à B (2)', file: 'djerba/u.gpx', poiIds: ['u1', 'u2'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['B', 10.1]]));
                expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);
            });

            it('nom tapé à la main, étapes à jour : rien à publier', async () => {
                state.loadedFeatures = [feat('t1', 'A'), feat('t2', 'B', 10.1)];
                const entry = { id: 't', name: 'Les chapelles d’Aiseau', file: 'djerba/t.gpx', poiIds: ['t1', 't2'] };
                state.officialCircuits = [{ ...entry, isOfficial: true }];
                withRemote(entry, gpxWith([['A'], ['B', 10.1]]));
                expect((await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits).toEqual([]);
            });

            it('circuit retracé et départ renommé sur ce poste, pas encore publiés : nom à jour proposé', async () => {
                const published = [feat('r1', 'Château de la Belle-Motte'), feat('r2', 'Chapelle', 10.1)];
                state.loadedFeatures = [feat('r1', 'Ferme de la Belle-Motte'), feat('r2', 'Chapelle', 10.1), feat('r3', 'Église', 10.2)];
                const entry = { id: 'rt', name: 'Boucle autour de Château de la Belle-Motte', file: 'charleroi/rt.gpx', poiIds: ['r1', 'r2', 'r1'], trackHash: trackFingerprint(makeTrack(10)) };
                state.myCircuits = [{ ...entry, poiIds: ['r1', 'r2', 'r3', 'r1'], realTrack: makeTrack(10) }];
                global.fetch.mockImplementation((url) => {
                    if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: published }) });
                    if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                    if (url.includes('.gpx')) return Promise.resolve({ ok: false, status: 404, text: async () => '' });
                    if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([entry]) });
                });

                const c = (await prepareDiffData({ pendingPois: {}, pendingCircuits: {} })).circuits.find(x => x.id === 'rt');
                expect(c.changes).toContainEqual({ key: 'Nom', old: entry.name, new: 'Boucle autour de Ferme de la Belle-Motte' });
                expect(c.renameTo).toBe('Boucle autour de Ferme de la Belle-Motte');
                expect(c.renameFrom).toBe(entry.name);
            });
        });

        it('circuit publié sans empreinte : compare au GPX publié relu sur le serveur', async () => {
            state.myCircuits = [{ id: 'tr4', name: 'Circuit', realTrack: makeTrack(12), poiIds: ['p1'] }];
            withRemote({ id: 'tr4', name: 'Circuit', poiIds: ['p1'], file: 'djerba/Circuit.gpx' }, toGpx(makeTrack(10)));

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits[0].changes).toEqual([{ key: 'Tracé', old: '10 pts', new: '12 pts' }]);
            expect(global.fetch.mock.calls.some(([u]) => u.includes('public/circuits/djerba/Circuit.gpx'))).toBe(true);
        });

        it('GPX publié identique au tracé local : rien à publier', async () => {
            state.myCircuits = [{ id: 'tr5', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'] }];
            withRemote({ id: 'tr5', name: 'Circuit', poiIds: ['p1'], file: 'djerba/Circuit.gpx' }, toGpx(makeTrack(10)));

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits.find(c => c.id === 'tr5')).toBeUndefined();
        });

        it('GPX publié introuvable : pas de faux « Tracé »', async () => {
            state.myCircuits = [{ id: 'tr6', name: 'Circuit', realTrack: makeTrack(10), poiIds: ['p1'] }];
            withRemote({ id: 'tr6', name: 'Circuit', poiIds: ['p1'], file: 'djerba/Circuit.gpx' }, null);

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits.find(c => c.id === 'tr6')).toBeUndefined();
        });

        it('le tracé publié connu de la session prime sur un index relu en retard', async () => {
            // Juste après notre publication, l'index relu peut porter l'ANCIENNE
            // empreinte : se fier à sa propre écriture évite un « Tracé » fantôme.
            state.myCircuits = [{ id: 'tr7', name: 'Circuit', realTrack: makeTrack(15), poiIds: ['p1'] }];
            rememberPublishedTrack('tr7', makeTrack(15));
            withRemote({ id: 'tr7', name: 'Circuit', poiIds: ['p1'], trackHash: trackFingerprint(makeTrack(10)) });

            const r = await prepareDiffData({ pendingPois: {}, pendingCircuits: {} });

            expect(r.circuits.find(c => c.id === 'tr7')).toBeUndefined();
        });

        // Bug pré-existant fixé 15/05/2026 : circuits/<map>.json publié sur
        // GitHub ne contient pas realTrack (chargé lazy via GPX séparé côté
        // admin). Avant le fix, le diff comparait local.realTrack (rempli après
        // ouverture de la fiche) à remote.realTrack=undefined (=0 pts) et
        // générait "0 pts → N pts" comme fausse modification.
        it("n'émet pas de « Tracé » sans référence publiée (ni empreinte ni GPX)", async () => {
            const makeTrack = (n) => Array.from({ length: n }, (_, i) => [10 + i * 0.01, 11 + i * 0.01]);
            state.myCircuits = [{
                id: 'c1', name: 'Circuit',
                realTrack: makeTrack(343), // chargé localement après ouverture admin
                poiIds: ['p1']
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({
                    ok: true,
                    json: async () => ([{
                        id: 'c1', name: 'Circuit',
                        // pas de realTrack — comportement du JSON publié réel
                        poiIds: ['p1']
                    }])
                });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            // Aucun « Tracé », et donc aucun circuit modifié remonté
            // (puisque les autres champs sont identiques : name, poiIds).
            const entry = r.circuits.find(c => c.id === 'c1');
            expect(entry).toBeUndefined();
        });
    });

    // ========================================================================
    // 5. prepareDiffData — testedChanges (admin coche "fait")
    // ========================================================================
    describe('prepareDiffData — testedChanges', () => {
        it('détecte un circuit nouvellement marqué "fait" (addition)', async () => {
            state.officialCircuits = [{ id: 'c1', name: 'Circuit Alpha' }];
            state.testedCircuits = { c1: true };
            // tested.json remote vide → addition détectée
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.testedChanges.additions).toEqual([{ id: 'c1', name: 'Circuit Alpha' }]);
            expect(r.testedChanges.removals).toEqual([]);
            expect(r.testedChanges.hasChanges).toBe(true);
            expect(r.stats.testedChanged).toBe(1);
            expect(r.testedChanges.snapshot).toEqual({ c1: true });
        });

        it('détecte un circuit décoché localement (removal)', async () => {
            state.officialCircuits = [{ id: 'c2', name: 'Circuit Beta' }];
            state.testedCircuits = {}; // rien côté local
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({ c2: true }) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.testedChanges.additions).toEqual([]);
            expect(r.testedChanges.removals).toEqual([{ id: 'c2', name: 'Circuit Beta' }]);
            expect(r.testedChanges.hasChanges).toBe(true);
            expect(r.stats.testedChanged).toBe(1);
        });

        it('hasChanges=false quand local et remote sont identiques', async () => {
            state.testedCircuits = { c1: true };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({ c1: true }) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            expect(r.testedChanges.hasChanges).toBe(false);
            expect(r.testedChanges.additions).toEqual([]);
            expect(r.testedChanges.removals).toEqual([]);
            expect(r.stats.testedChanged).toBe(0);
        });
    });

    // ========================================================================
    // 6. prepareDiffData — pendingPhotos (Chantier 2 CC : grille cochable)
    // ========================================================================
    describe('prepareDiffData — pendingPhotos', () => {
        it('attache les photos à un POI déjà présent dans diffData', async () => {
            const remotePoi = {
                type: 'Feature',
                properties: { HW_ID: 'poi_1', Nom: 'Phare', description: 'Old' },
                geometry: { type: 'Point', coordinates: [10, 20] }
            };
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'poi_1', Nom: 'Phare', description: 'New', userData: {} },
                geometry: { type: 'Point', coordinates: [10, 20] }
            }];
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [remotePoi] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: true, json: async () => ({}) });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            getAllPendingAdminPhotos.mockResolvedValueOnce({
                poi_1: [{ id: 'ph1', blob: 'blob_a', skipPublish: false }]
            });
            const draft = { pendingPois: { poi_1: { type: 'update' } }, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            // Pas de doublon : un seul item POI
            const items = r.pois.filter(p => p.id === 'poi_1');
            expect(items.length).toBe(1);
            expect(items[0].hasPendingPhotos).toBe(true);
            expect(items[0].pendingPhotos).toHaveLength(1);
            expect(items[0].pendingPhotos[0].id).toBe('ph1');
            expect(items[0].pendingPhotos[0].skipPublish).toBe(false);
        });

        it('crée un item POI minimal si photos sur un POI pas encore dans diffData', async () => {
            // Note : admin-diff-engine importe getPoiName de utils.js (pas data.js),
            // et le vrai getPoiName lit 'Nom du site FR' / 'Nom du site AR' / name.
            // On reflète ici le schéma réel du geojson djerba.
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'poi_2', 'Nom du site FR': 'Plage' },
                geometry: { type: 'Point', coordinates: [9, 19] }
            }];
            getAllPendingAdminPhotos.mockResolvedValueOnce({
                poi_2: [{ id: 'ph1', blob: 'blob_a', skipPublish: false }]
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            const poi2 = r.pois.find(p => p.id === 'poi_2');
            expect(poi2).toBeDefined();
            expect(poi2.hasPendingPhotos).toBe(true);
            expect(poi2.name).toBe('Plage'); // résolu via getPoiName (utils.js)
            expect(poi2.changes).toEqual([]);
            expect(r.stats.poisModified).toBe(1);
        });

        it('exclut les photos skipPublish=true du compteur pendingPhotoCount', async () => {
            state.loadedFeatures = [{
                type: 'Feature',
                properties: { HW_ID: 'poi_3', Nom: 'Souk' },
                geometry: { type: 'Point', coordinates: [8, 18] }
            }];
            getAllPendingAdminPhotos.mockResolvedValueOnce({
                poi_3: [
                    { id: 'ph1', blob: 'a', skipPublish: false },
                    { id: 'ph2', blob: 'b', skipPublish: true },  // gardée locale
                    { id: 'ph3', blob: 'c', skipPublish: false }
                ]
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            // Toutes les entrées sont exposées à l'UI (grille)...
            expect(r.pendingPhotos['poi_3']).toHaveLength(3);
            // ...mais seules les publishables comptent dans stats.
            expect(r.stats.pendingPhotoCount).toBe(2);
        });
    });

    // ========================================================================
    // 7. prepareDiffData — Gestion d'erreur fetch
    // ========================================================================
    describe('prepareDiffData — gestion d\'erreur', () => {
        it('continue sans crasher si tested.json renvoie 404 (1re publication)', async () => {
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) return Promise.resolve({ ok: true, json: async () => ({ features: [] }) });
                if (url.includes('tested_')) return Promise.resolve({ ok: false, status: 404 });
                if (url.includes('.json')) return Promise.resolve({ ok: true, json: async () => ([]) });
            });
            const draft = { pendingPois: {}, pendingCircuits: {} };

            const r = await prepareDiffData(draft);

            // Fallback {} : pas d'additions/removals, pas de crash
            expect(r.testedChanges.hasChanges).toBe(false);
            expect(r.testedChanges.additions).toEqual([]);
            expect(r.testedChanges.removals).toEqual([]);
            expect(r.testedChanges.snapshot).toEqual({});
        });

        it('continue sans crasher si les fetch tombent en network error', async () => {
            global.fetch.mockImplementation(() => Promise.reject(new Error('Network error')));
            const draft = { pendingPois: {}, pendingCircuits: {} };

            // Ne doit pas throw — le catch interne log et poursuit avec arrays vides
            const r = await prepareDiffData(draft);

            expect(r.pois).toEqual([]);
            expect(r.circuits).toEqual([]);
            expect(r.stats.poisModified).toBe(0);
            expect(r.stats.circuitsModified).toBe(0);
        });
    });

    // ========================================================================
    // purgeOrphanPendingPois — auto-heal des entries pendingPois sans diff réel
    // (bug observé 20/05/2026 par Stefan : badge=1 vs dashboard=0 ; DM bloqué).
    // ========================================================================
    describe('purgeOrphanPendingPois', () => {
        beforeEach(() => {
            // Le purge nettoie via removePoiDataKeys (retrait ciblé en base).
            removePoiDataKeys.mockClear();
        });

        /** Pose un original publié + une feature locale portant `userData`, puis diff + purge. */
        async function runPurge(originalProps, userData, geometry = [10, 33]) {
            const original = { properties: { HW_ID: 'poi_1', ...originalProps }, geometry: { coordinates: geometry } };
            state.userData = { 'poi_1': userData };
            state.loadedFeatures = [{ properties: { ...original.properties, userData }, geometry: { coordinates: geometry } }];
            const draft = { pendingPois: { 'poi_1': { type: 'update', timestamp: 1 } }, pendingCircuits: {} };
            global.fetch.mockImplementation((url) => url.includes('.geojson')
                ? Promise.resolve({ ok: true, json: async () => ({ features: [original] }) })
                : defaultFetchImpl(url));
            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);
            return { purged, draft };
        }

        // Régression du 14/09/2026 : 416 lieux remis « en attente » à chaque
        // ouverture du CC. Le retrait passait par savePoiData (fusion) → rien
        // n'était retiré en base. accessPoint identique + accessPointStatus perso.
        it("retire en base les clés identiques au publié (drapeau), garde la clé perso", async () => {
            const { purged } = await runPurge(
                { accessPoint: [10.1, 33.1] },
                { accessPoint: [10.1, 33.1], accessPointStatus: 'osm' }
            );

            expect(purged).toEqual(['poi_1']);
            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['accessPoint']);
            expect(state.userData['poi_1']).toEqual({ accessPointStatus: 'osm' });
        });

        it('GARDE une liste de photos différente mais de même longueur', async () => {
            await runPurge(
                { photos: ['publiee_a.jpg', 'publiee_b.jpg'] },
                { photos: ['locale_x.jpg', 'locale_y.jpg'], vu: true }
            );

            expect(removePoiDataKeys).not.toHaveBeenCalled();
            expect(state.userData['poi_1'].photos).toEqual(['locale_x.jpg', 'locale_y.jpg']);
        });

        it('ne touche JAMAIS aux photos de travail (workPhotos)', async () => {
            await runPurge(
                { 'Catégorie': 'Mosquée' },
                { 'Catégorie': 'Mosquée', workPhotos: ['djerba/work_poi_1_1.jpg'] }
            );

            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['Catégorie']);
            expect(state.userData['poi_1']).toEqual({ workPhotos: ['djerba/work_poi_1_1.jpg'] });
        });

        it('garde un drapeau qui diffère du publié (comparaison stricte des listes)', async () => {
            await runPurge(
                { accessPoint: [10.1, 33.1], 'Catégorie': 'Mosquée' },
                { accessPoint: [10.2, 33.1], accessPointStatus: 'moved' }
            );

            // Le diff voit la différence → pas un orphelin, rien n'est retiré.
            expect(removePoiDataKeys).not.toHaveBeenCalled();
        });

        it('retire lat/lng identiques à la géométrie publiée (5 décimales)', async () => {
            await runPurge(
                { 'Catégorie': 'Mosquée' },
                { lat: 33.000001, lng: 10.000001, vu: true },
                [10, 33]
            );

            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['lat', 'lng']);
            expect(state.userData['poi_1']).toEqual({ vu: true });
        });

        it('purge une entry pendingPois sans diff réel + nettoie userData (match patrimoine)', async () => {
            // Patrimoine : POI avec Catégorie=Mosquée
            const original = { properties: { HW_ID: 'poi_1', Nom: 'Test', 'Catégorie': 'Mosquée' }, geometry: { coordinates: [10, 33] } };
            state.loadedFeatures = [{ ...original, properties: { ...original.properties, userData: { 'Catégorie': 'Mosquée' } } }];
            // userData : admin a "ré-écrit" Catégorie=Mosquée (valeur identique au patrimoine)
            state.userData = { 'poi_1': { 'Catégorie': 'Mosquée' } };
            const draft = {
                pendingPois: { 'poi_1': { type: 'update', timestamp: 1 } },
                pendingCircuits: {}
            };

            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [original] }) });
                }
                return defaultFetchImpl(url);
            });

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            expect(purged).toEqual(['poi_1']);
            expect(draft.pendingPois).toEqual({});
            // Retrait ciblé en base ; plus rien en mémoire → entrée retirée
            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['Catégorie']);
            expect(state.userData['poi_1']).toBeUndefined();
        });

        it('garde une entry pendingPois qui a un vrai diff', async () => {
            const original = { properties: { HW_ID: 'poi_1', Nom: 'Old', 'Catégorie': 'Mosquée' }, geometry: { coordinates: [10, 33] } };
            state.loadedFeatures = [{ properties: { ...original.properties, userData: { 'Catégorie': 'Marabout' } }, geometry: { coordinates: [10, 33] } }];
            state.userData = { 'poi_1': { 'Catégorie': 'Marabout' } };
            const draft = {
                pendingPois: { 'poi_1': { type: 'update', timestamp: 1 } },
                pendingCircuits: {}
            };

            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [original] }) });
                }
                return defaultFetchImpl(url);
            });

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            expect(purged).toEqual([]);
            expect(draft.pendingPois['poi_1']).toBeDefined();
        });

        it('ignore les entries `creation` / `migration` + `delete` LÉGITIME (POI sur GitHub)', async () => {
            state.customFeatures = [{ properties: { HW_ID: 'new_1', Nom: 'New POI' } }];
            state.loadedFeatures = [{ properties: { HW_ID: 'new_1', Nom: 'New POI' } }];
            const draft = {
                pendingPois: {
                    'new_1': { type: 'creation', timestamp: 1 },
                    'del_1': { type: 'delete', timestamp: 2 },
                    'mig_1': { type: 'migration', oldId: 'legacy_x', timestamp: 3 }
                },
                pendingCircuits: {}
            };
            // del_1 existe SUR GITHUB → suppression légitime, préservée par la purge.
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [{ properties: { HW_ID: 'del_1', Nom: 'Old POI' } }] }) });
                }
                return defaultFetchImpl(url);
            });

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            expect(purged).toEqual([]);
            expect(draft.pendingPois['new_1']).toBeDefined();
            expect(draft.pendingPois['del_1']).toBeDefined();
            expect(draft.pendingPois['mig_1']).toBeDefined();
        });

        it('purge une suppression FANTÔME (delete sans original GitHub — candidat supprimé au tri)', async () => {
            const draft = {
                pendingPois: { 'ghost_1': { type: 'delete', timestamp: 1 } },
                pendingCircuits: {}
            };
            global.fetch.mockImplementation(defaultFetchImpl); // geojson vide → ghost_1 absent de GitHub

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            expect(purged).toEqual(['ghost_1']);
            expect(draft.pendingPois['ghost_1']).toBeUndefined();
        });

        it('purge même quand userData contient des champs vides absents du patrimoine (régression 21/05/2026)', async () => {
            // Bug réel observé : richEditor sauvegarde Téléphone='', Horaires=''
            // pour un POI dont le patrimoine n'a pas ces champs. prepareDiffData
            // dit « 0 diff » via le shortcut isDefaultEmpty. L'ancien purge
            // disait « suspect » et refusait → bug persistait.
            const original = { properties: { HW_ID: 'poi_1', 'Catégorie': 'Mosquée' }, geometry: { coordinates: [10, 33] } };
            state.loadedFeatures = [{ ...original, properties: { ...original.properties, userData: { Téléphone: '', Horaires: '', photos: [] } } }];
            state.userData = { 'poi_1': { Téléphone: '', Horaires: '', photos: [] } };
            const draft = {
                pendingPois: { 'poi_1': { type: 'update', timestamp: 1 } },
                pendingCircuits: {}
            };
            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [original] }) });
                }
                return defaultFetchImpl(url);
            });

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            // L'orphelin DOIT être purgé (auparavant ce test cassait → "suspect")
            expect(purged).toEqual(['poi_1']);
            expect(draft.pendingPois).toEqual({});
            expect(state.userData['poi_1']).toBeUndefined();
            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['Téléphone', 'Horaires', 'photos']);
        });

        it('préserve les clés personnelles de userData après purge', async () => {
            const original = { properties: { HW_ID: 'poi_1', 'Catégorie': 'Mosquée' }, geometry: { coordinates: [10, 33] } };
            state.loadedFeatures = [{ ...original, properties: { ...original.properties, userData: { 'Catégorie': 'Mosquée', vu: true } } }];
            // userData : Catégorie matche patrimoine (à purger) + vu personnel (à garder)
            state.userData = { 'poi_1': { 'Catégorie': 'Mosquée', vu: true } };
            const draft = {
                pendingPois: { 'poi_1': { type: 'update', timestamp: 1 } },
                pendingCircuits: {}
            };

            global.fetch.mockImplementation((url) => {
                if (url.includes('.geojson')) {
                    return Promise.resolve({ ok: true, json: async () => ({ features: [original] }) });
                }
                return defaultFetchImpl(url);
            });

            await prepareDiffData(draft);
            const purged = await purgeOrphanPendingPois(draft);

            expect(purged).toEqual(['poi_1']);
            // userData ne contient plus que la clé personnelle
            expect(state.userData['poi_1']).toEqual({ vu: true });
            // Retrait CIBLÉ : seule la clé identifiée, jamais une réécriture complète
            expect(removePoiDataKeys).toHaveBeenCalledWith('djerba', 'poi_1', ['Catégorie']);
        });
    });

    // ========================================================================
    // purgeOrphanPendingCircuits — auto-heal des pendingCircuits sans diff réel
    // (bug observé 03/06/2026 : badge=1 / CC vide après publication d'un circuit).
    // La fonction ne lit que diffData.circuits → testable en isolation.
    // ========================================================================
    describe('purgeOrphanPendingCircuits', () => {
        it('purge un pendingCircuit sans diff réel (circuit déjà publié)', () => {
            diffData.circuits = []; // prepareDiffData n'a vu aucune différence
            const draft = { pendingPois: {}, pendingCircuits: { 'c1': { timestamp: 1 } } };
            const purged = purgeOrphanPendingCircuits(draft);
            expect(purged).toEqual(['c1']);
            expect(draft.pendingCircuits).toEqual({});
        });

        it('garde un pendingCircuit qui a un vrai diff', () => {
            diffData.circuits = [{ id: 'c1', name: 'X', changes: [{ key: 'Nom', old: 'A', new: 'B' }] }];
            const draft = { pendingPois: {}, pendingCircuits: { 'c1': { timestamp: 1 }, 'c2': { timestamp: 2 } } };
            const purged = purgeOrphanPendingCircuits(draft);
            expect(purged).toEqual(['c2']);          // c2 orphelin → purgé
            expect(draft.pendingCircuits['c1']).toBeDefined(); // c1 a un diff → gardé
            expect(draft.pendingCircuits['c2']).toBeUndefined();
        });

        it('normalise les ids string/number (match via String)', () => {
            diffData.circuits = [{ id: 123, name: 'X', changes: [{ key: 'Nom' }] }];
            const draft = { pendingPois: {}, pendingCircuits: { '123': { timestamp: 1 } } };
            const purged = purgeOrphanPendingCircuits(draft);
            expect(purged).toEqual([]);
            expect(draft.pendingCircuits['123']).toBeDefined();
        });

        it('tolère un brouillon vide / sans pendingCircuits', () => {
            diffData.circuits = [];
            expect(purgeOrphanPendingCircuits({ pendingPois: {}, pendingCircuits: {} })).toEqual([]);
            expect(purgeOrphanPendingCircuits({})).toEqual([]);
            expect(purgeOrphanPendingCircuits(null)).toEqual([]);
        });
    });
});
