import { describe, it, expect, vi, beforeEach } from 'vitest';

// « À traiter » (PR C1) : son compte lirait le dépôt privé ; ici, rien à traiter.
vi.mock('../src/a-traiter.js', () => ({
    countATraiter: async () => ({ places: 0, toJoin: 0, notes: 0 }),
    summaryText: () => '',
}));

// Test du builder d'entrée d'index circuit (buildCircuitIndexEntry). Le format
// DOIT matcher scripts/generate-circuit-index.js (sinon drift entre l'index
// commité côté client et l'index régénéré par l'Action). On mocke toutes les
// dépendances de admin-control-center.js pour pouvoir l'importer ; getRealDistance
// est mocké à une valeur connue (le calcul Haversine réel est couvert ailleurs).
const h = vi.hoisted(() => ({ realDistance: 7200 }));

vi.mock('../src/state.js', () => {
    const mod = ({ state: {}, setUserData: vi.fn(), setCustomFeatures: vi.fn(), setOfficialCircuits: vi.fn(), setDeletedOfficialCircuitIds: vi.fn() });
    // Ajout 07/09/2026 : getActiveMapId lit le MEME etat mocke que le module,
    // pour qu'un test qui change currentMapId change aussi la cle resolue.
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || mod.state.destinations?.activeMapId || 'djerba';
    return mod;
});
vi.mock('../src/circuit-deletion-state.js', () => ({ setOfficialCircuitDeleted: vi.fn(), isOfficialCircuitDeleted: vi.fn(() => false) }));
vi.mock('../src/utils.js', () => ({
    getPoiProp: (f, k) => f?.properties?.userData?.[k] ?? f?.properties?.[k],
    getPoiId: (f) => f?.properties?.HW_ID,
    getPoiName: (f) => f?.properties?.Nom || '',
    getRealDistance: () => h.realDistance,
    // Dégel de Zone : buildCircuitIndexEntry lit la zone du 1er POI via getDerivedZone.
    // En test (zones non chargées) il retombe sur la valeur stockée (overlay-aware).
    getDerivedZone: (f) => {
        const p = f?.properties;
        const v = p?.userData?.Zone !== undefined ? p.userData.Zone : p?.Zone;
        return (v || '').toString();
    },
}));
vi.mock('../src/gpx.js', () => ({ generateGPXString: vi.fn(() => '<gpx/>') }));
vi.mock('../src/events.js', () => ({ eventBus: { on: vi.fn(), emit: vi.fn(), off: vi.fn() } }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/admin-geojson.js', () => ({ generateMasterGeoJSONData: vi.fn() }));
vi.mock('../src/github-sync.js', () => ({ uploadFileToGitHub: vi.fn(), deleteFileFromGitHub: vi.fn(), getStoredToken: vi.fn() }));
vi.mock('../src/config.js', () => ({
    GITHUB_OWNER: 'o', GITHUB_REPO: 'r', RAW_BASE: 'https://x',
    GITHUB_PATHS: { geojson: () => 'g', circuits: () => 'c', tested: () => 't' },
    PERSONAL_KEYS: [],
}));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: vi.fn(), closeModal: vi.fn() }));
vi.mock('../src/database.js', () => ({
    saveAppState: vi.fn(), getAppState: vi.fn(), getPendingAdminPhotos: vi.fn(),
    setPendingAdminPhotos: vi.fn(), clearPendingAdminPhotos: vi.fn(), deletePoiData: vi.fn(),
}));
vi.mock('../src/photo-service.js', () => ({ uploadPhotoForPoi: vi.fn() }));
vi.mock('../src/admin-diff-engine.js', () => ({
    reconcileLocalChanges: vi.fn(), prepareDiffData: vi.fn(), purgeOrphanPendingPois: vi.fn(), purgeOrphanPendingCircuits: vi.fn(() => []),
    diffData: { pois: [], circuits: [], stats: {}, pendingPhotos: {}, originalFeatures: [] },
}));
vi.mock('../src/admin-control-ui.js', () => ({ openControlCenterModal: vi.fn(), renderTab: vi.fn() }));

import { buildCircuitIndexEntry } from '../src/admin-control-center.js';
import { trackFingerprint } from '../src/track-fingerprint.js';
import { gpxStepsOf, stepsFingerprint } from '../src/gpx-steps.js';

describe('buildCircuitIndexEntry — format index circuit', () => {
    beforeEach(() => { h.realDistance = 7200; });

    it('produit une entrée au format attendu (aligné sur le script)', () => {
        const circuit = { id: 'HW-X', name: 'Boucle du Rym', description: 'desc perso', realTrack: [[1, 2], [3, 4]], poiIds: ['p1', 'p2'] };
        const features = [{ properties: { Zone: 'Taguermess' } }];
        const e = buildCircuitIndexEntry(circuit, features, 'djerba');

        expect(e.id).toBe('HW-X');
        expect(e.name).toBe('Boucle du Rym');
        expect(e.file).toBe('djerba/Boucle du Rym.gpx');           // <mapId>/<nom>.gpx
        expect(e.distance).toBe('7.2 km');                          // 7200 m → "7.2 km"
        expect(e.isOfficial).toBe(true);
        expect(e.hasRealTrack).toBe(true);
        expect(e.zone).toBe('Taguermess');                         // Zone du 1er POI
        expect(e.poiIds).toEqual(['p1', 'p2']);
        // Depuis le 14/09/2026 : la description de l'auteur (plus la constante).
        expect(e.description).toBe('desc perso');
    });

    it("porte l'empreinte des étapes écrites dans le GPX (stepsHash, 17/11/2026)", () => {
        const features = [
            { properties: { HW_ID: 'p1', Nom: 'Mosquée A', description: 'x', descriptionPublic: true }, geometry: { coordinates: [10.1, 33.8] } },
            { properties: { HW_ID: 'p2', Nom: 'Mosquée B' }, geometry: { coordinates: [10.2, 33.9] } },
        ];
        const e = buildCircuitIndexEntry({ id: 'HW-S', name: 'C', realTrack: [[1, 2]], poiIds: ['p1', 'p2'] }, features, 'djerba');
        expect(e.stepsHash).toBe(stepsFingerprint(gpxStepsOf(features)));
        expect(buildCircuitIndexEntry({ id: 'HW-S', name: 'C', realTrack: [[1, 2]], poiIds: [] }, [], 'djerba')).not.toHaveProperty('stepsHash');
    });

    it("porte l'empreinte du tracé publié (trackHash), comparée par le diff", () => {
        const circuit = { id: 'HW-X', name: 'C', realTrack: [[1, 2], [3, 4]], poiIds: ['p1'] };
        const e = buildCircuitIndexEntry(circuit, [], 'djerba');
        expect(e.trackHash).toBe(trackFingerprint([[1, 2], [3, 4]]));
        expect(buildCircuitIndexEntry({ ...circuit, realTrack: [] }, [], 'djerba')).not.toHaveProperty('trackHash');
    });

    it("publie le D+ du tracé (ascend), et l'omet s'il est absent ou nul", () => {
        const circuit = { id: 'HW-X', name: 'C', realTrack: [[1, 2], [3, 4]], poiIds: ['p1'] };
        expect(buildCircuitIndexEntry({ ...circuit, ascend: 84 }, [], 'charleroi').ascend).toBe(84);
        expect(buildCircuitIndexEntry(circuit, [], 'charleroi')).not.toHaveProperty('ascend');
        expect(buildCircuitIndexEntry({ ...circuit, ascend: null }, [], 'charleroi')).not.toHaveProperty('ascend');
        expect(buildCircuitIndexEntry({ ...circuit, ascend: 0 }, [], 'charleroi')).not.toHaveProperty('ascend');
    });

    it('publie la variante (sans le moteur) et les points de passage, et les omet sinon', () => {
        const circuit = { id: 'HW-X', name: 'C', realTrack: [[1, 2], [3, 4]], poiIds: ['p1', 'p2'] };
        const e = buildCircuitIndexEntry({
            ...circuit,
            routing: { variant: 'chemins', force: 3, avoid: true, weight: 1000, engine: 'local' },
            waypoints: { ids: ['p1', 'p2'], passages: { 'p1>p2#0': [[50.1, 4.1]], 'p2>p1#0': [] } },
        }, [], 'charleroi');
        expect(e.routing).toEqual({ variant: 'chemins', force: 3, avoid: true, weight: 1000 });
        expect(e.waypoints).toEqual({ ids: ['p1', 'p2'], passages: { 'p1>p2#0': [[50.1, 4.1]] } });
        const none = buildCircuitIndexEntry({ ...circuit, waypoints: null }, [], 'charleroi');
        expect(none).not.toHaveProperty('routing');
        expect(none).not.toHaveProperty('waypoints');
    });

    it("publie la description SANS signature, et '' s'il n'y a pas de texte", () => {
        const signed = buildCircuitIndexEntry(
            { id: 'a', name: 'n', poiIds: [], description: 'Belle balade.\n\nCircuit généré par Heripia — heripia.com' }, [], 'djerba');
        const empty = buildCircuitIndexEntry(
            { id: 'b', name: 'n', poiIds: [], description: '(Créé par Heripia)' }, [], 'djerba');

        expect(signed.description).toBe('Belle balade.');
        expect(empty.description).toBe('');
    });

    it('formate la distance en km à 1 décimale', () => {
        h.realDistance = 12000;
        const e = buildCircuitIndexEntry({ id: 'i', name: 'n', poiIds: [] }, [], 'djerba');
        expect(e.distance).toBe('12.0 km');
    });

    it('omet `zone` si le 1er POI n\'a pas de Zone', () => {
        const e = buildCircuitIndexEntry({ id: 'i', name: 'n', poiIds: [] }, [{ properties: {} }], 'djerba');
        expect('zone' in e).toBe(false);
    });

    it('omet `zone` s\'il n\'y a aucun POI résolu', () => {
        const e = buildCircuitIndexEntry({ id: 'i', name: 'n', poiIds: [] }, [], 'djerba');
        expect('zone' in e).toBe(false);
    });

    it('respecte le mapId dans le chemin du fichier', () => {
        const e = buildCircuitIndexEntry({ id: 'i', name: 'Mon Circuit', poiIds: [] }, [], 'hammamet');
        expect(e.file).toBe('hammamet/Mon Circuit.gpx');
    });

    it('GARDE le retour d\'un circuit en boucle (poiIds tels quels)', () => {
        // Boucle (« Boucler ») : étape 1 = étape 4 (retour au départ) → [A,B,C,A].
        // Jusqu'au 12/11/2026 on dédoublonnait ([A,B,C]) : la publication perdait
        // le retour. generate-circuit-index.js garde aussi les répétitions.
        const e = buildCircuitIndexEntry(
            { id: 'i', name: 'Boucle', poiIds: ['A', 'B', 'C', 'A'] }, [], 'djerba'
        );
        expect(e.poiIds).toEqual(['A', 'B', 'C', 'A']);
    });

    it('ne modifie pas le tableau poiIds du circuit', () => {
        const circuit = { id: 'i', name: 'n', poiIds: ['A', 'B', 'A'] };
        const e = buildCircuitIndexEntry(circuit, [], 'djerba');
        e.poiIds.push('Z');
        expect(circuit.poiIds).toEqual(['A', 'B', 'A']);
    });
});
