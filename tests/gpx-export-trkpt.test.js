import { describe, it, expect, vi } from 'vitest';

// generateGPXString (gpx.js) construit le GPX exporté. On vérifie qu'en Cas B
// (pas de realTrack — le « vol d'oiseau » qu'on ouvre ensuite dans GPX Studio),
// les <trkpt> portent les coordonnées RÉELLES des POIs, et NON une position
// « snappée » sur la route.
//
// Régression du bug : l'ancien pré-snap OSRM (profil VOITURE) déplaçait chaque
// ancre sur la route carrossable la plus proche → pour un POI en retrait ou sur
// un sentier, l'ancre atterrissait à côté, et GPX Studio (qui s'ancre sur ces
// <trkpt>) routait en IGNORANT le POI. Désormais : <trkpt> = vraies coords POI.
//
// gpx.js importe beaucoup de modules « browser » → on les mocke tous.
vi.mock('../src/state.js', () => ({ state: {}, APP_VERSION: '0.0.0-test', addMyCircuit: vi.fn() }));
vi.mock('../src/data.js', () => ({ getPoiId: (f) => f?.properties?.HW_ID, getPoiName: (f) => f?.properties?.Nom || '' }));
vi.mock('../src/circuit.js', () => ({ loadCircuitById: vi.fn(), generateCircuitName: vi.fn() }));
vi.mock('../src/database.js', () => ({ getAppState: vi.fn(), saveCircuit: vi.fn() }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/utils.js', () => ({
    downloadFile: vi.fn(),
    escapeXml: (s) => (s == null ? '' : String(s)),
    generateHWID: vi.fn(),
    getPoiName: (f) => f?.properties?.Nom || '',
    getPoiId: (f) => f?.properties?.HW_ID,
    getPoiProp: (f, k) => f?.properties?.userData?.[k] ?? f?.properties?.[k],
    // Reproduit getAccessPoint : overlay userData (prime) + validation [lon,lat].
    getAccessPoint: (f) => {
        const u = f?.properties?.userData?.accessPoint;
        const ap = u !== undefined ? u : f?.properties?.accessPoint;
        return (Array.isArray(ap) && ap.length === 2 && Number.isFinite(ap[0]) && Number.isFinite(ap[1])) ? ap : null;
    },
}));
vi.mock('../src/map.js', () => ({ updatePolylines: vi.fn() }));

import { generateGPXString } from '../src/gpx.js';
import { gpxStepsOf, parseGpxSteps, stepsFingerprint } from '../src/gpx-steps.js';

// Signature Heripia : ajoutée au <trk><desc> (lu par Wikiloc), jamais stockée
// dans la description du circuit (14/09/2026).
describe('generateGPXString — <trk><desc> : texte de l\'auteur + signature', () => {
    const trkDesc = (gpx) => gpx.match(/<trk><name>[^<]*<\/name><desc><!\[CDATA\[([\s\S]*?)\]\]><\/desc>/)[1];

    it('ajoute la signature après la description', () => {
        const gpx = generateGPXString([], 'HW-1', 'Circuit', 'Belle balade.');
        expect(trkDesc(gpx)).toBe('Belle balade.\n\nCircuit généré par Heripia — heripia.com');
    });

    it('ne double pas une signature déjà présente (ancienne copie locale)', () => {
        const gpx = generateGPXString([], 'HW-1', 'Circuit', 'Belle balade.\n\n(Créé par Heripia)');
        expect(trkDesc(gpx)).toBe('Belle balade.\n\nCircuit généré par Heripia — heripia.com');
    });

    it('signature seule sans description', () => {
        const gpx = generateGPXString([], 'HW-1', 'Circuit', '');
        expect(trkDesc(gpx)).toBe('Circuit généré par Heripia — heripia.com');
    });
});

const poi = (id, lon, lat, nom, accessPoint) => ({
    properties: { HW_ID: id, Nom: nom, ...(accessPoint !== undefined ? { accessPoint } : {}) },
    geometry: { coordinates: [lon, lat] },
});

// Extrait les <trkpt lat=".." lon=".."> dans l'ordre → renvoie [[lon, lat], …].
function parseTrkpts(gpx) {
    return [...gpx.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)]
        .map(m => [parseFloat(m[2]), parseFloat(m[1])]);
}

describe('generateGPXString — Cas B (vol d\'oiseau) : <trkpt> = vraies coords POI', () => {
    it('écrit les trkpt aux coordonnées EXACTES des POIs (pas de snap routier)', () => {
        const circuit = [
            poi('A', 11.021607, 33.793757, 'Mosquée Sidi Abdelkader'),
            poi('B', 11.028802, 33.798111, 'Mosquée Khaled Ibn Elwalid'),
            poi('C', 11.033472, 33.787861, 'Mosquée Sidi Wahlan'),
        ];
        const gpx = generateGPXString(circuit, 'HW-X', 'Boucle test', 'desc'); // pas de realTrack

        expect(parseTrkpts(gpx)).toEqual([
            [11.021607, 33.793757],
            [11.028802, 33.798111],
            [11.033472, 33.787861],
        ]);
    });

    it('les <trkpt> coïncident avec les <wpt> (ancres pile sur les POIs)', () => {
        const circuit = [poi('A', 11.05, 33.80, 'A'), poi('B', 11.06, 33.81, 'B')];
        const gpx = generateGPXString(circuit, 'HW-X', 'C', 'd');

        const wpts = [...gpx.matchAll(/<wpt lat="([^"]+)" lon="([^"]+)"/g)]
            .map(m => [parseFloat(m[2]), parseFloat(m[1])]);
        expect(parseTrkpts(gpx)).toEqual(wpts);
    });

    it('Cas A (realTrack fourni) : <trkpt> = la trace réelle, pas les POIs', () => {
        const circuit = [poi('A', 11.0, 33.0, 'A'), poi('B', 11.1, 33.1, 'B')];
        const realTrack = [[33.0, 11.0], [33.05, 11.05], [33.1, 11.1]]; // [lat, lon]
        const gpx = generateGPXString(circuit, 'HW-X', 'C', 'd', realTrack);

        const trkpts = parseTrkpts(gpx);
        expect(trkpts).toEqual([[11.0, 33.0], [11.05, 33.05], [11.1, 33.1]]);
        expect(trkpts.length).toBe(3); // 3 points de trace ≠ 2 POIs → bien realTrack
    });

    it("n'écrit aucune altitude (<ele>) : l'app ne la connaît pas", () => {
        const circuit = [poi('A', 11.0, 33.0, 'A'), poi('B', 11.1, 33.1, 'B')];
        const casA = generateGPXString(circuit, 'HW-X', 'C', 'd', [[33.0, 11.0], [33.1, 11.1]]);
        const casB = generateGPXString(circuit, 'HW-X', 'C', 'd');
        for (const gpx of [casA, casB]) {
            expect(gpx).not.toContain('<ele>');
            expect(parseTrkpts(gpx)).toHaveLength(2);
        }
    });
});

describe('generateGPXString — Cas B : point d\'accès (accessPoint) comme ancre de tracé', () => {
    const wptsOf = (gpx) => [...gpx.matchAll(/<wpt lat="([^"]+)" lon="([^"]+)"/g)].map(m => [parseFloat(m[2]), parseFloat(m[1])]);

    it('utilise accessPoint comme <trkpt> quand il est défini (POI hors voie)', () => {
        // POI sur un bâtiment ; accessPoint posé sur la route voisine.
        const circuit = [poi('A', 11.000, 33.000, 'Mosquée isolée', [11.005, 33.002])];
        const gpx = generateGPXString(circuit, 'HW-X', 'C', 'd');

        expect(parseTrkpts(gpx)).toEqual([[11.005, 33.002]]); // trkpt = point d'accès (sur la route)
        expect(wptsOf(gpx)).toEqual([[11.000, 33.000]]);       // wpt = vrai POI (marqueur sur le bâtiment)
    });

    it('lit accessPoint depuis l\'overlay userData (prime sur properties)', () => {
        const circuit = [{
            properties: { HW_ID: 'A', Nom: 'X', userData: { accessPoint: [11.009, 33.004] } },
            geometry: { coordinates: [11.000, 33.000] },
        }];
        const gpx = generateGPXString(circuit, 'HW-X', 'C', 'd');
        expect(parseTrkpts(gpx)).toEqual([[11.009, 33.004]]);
    });

    it('retombe sur les coords du POI si accessPoint absent ou invalide', () => {
        const circuit = [
            poi('A', 11.0, 33.0, 'A'),                 // absent
            poi('B', 11.1, 33.1, 'B', [11.2]),         // longueur invalide
            poi('C', 11.3, 33.3, 'C', ['x', 'y']),     // non numérique
            poi('D', 11.4, 33.4, 'D', [11.45, 33.42]), // valide
        ];
        const gpx = generateGPXString(circuit, 'HW-X', 'C', 'd');
        expect(parseTrkpts(gpx)).toEqual([
            [11.0, 33.0],   // fallback (absent)
            [11.1, 33.1],   // fallback (longueur)
            [11.3, 33.3],   // fallback (non numérique)
            [11.45, 33.42], // accessPoint valide
        ]);
    });
});

// Les étapes écrites se relisent à l'identique : c'est ce que compare le Centre
// de contrôle pour republier un GPX qu'une fiche corrigée a périmé (17/11/2026).
describe('generateGPXString — <wpt> relus par parseGpxSteps', () => {
    it('même empreinte que les étapes des fiches', () => {
        const features = [
            { properties: { HW_ID: 'A', Nom: 'Mosquée A', description: 'Coupole blanche', descriptionPublic: true, Source: 'https://a.example' }, geometry: { coordinates: [10.85, 33.87] } },
            { properties: { HW_ID: 'B', Nom: 'Mosquée B', userData: { description: 'Minaret', descriptionPublic: true } }, geometry: { coordinates: [10.9, 33.8] } },
        ];
        const gpx = generateGPXString(features, 'HW-1', 'Circuit', '', [[33.87, 10.85], [33.8, 10.9]]);
        expect(stepsFingerprint(parseGpxSteps(gpx))).toBe(stepsFingerprint(gpxStepsOf(features)));
        expect(parseGpxSteps(gpx).map(s => s.link)).toEqual(['https://a.example', '']);
    });
});
