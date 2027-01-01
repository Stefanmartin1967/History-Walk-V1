import { describe, it, expect, vi, beforeEach } from 'vitest';

// « Placer sur l'objet OSM » (01/01/2027) : la position d'un objet OpenStreetMap.

const fetchOverpassJson = vi.hoisted(() => vi.fn());
vi.mock('../src/osm-overpass.js', () => ({ fetchOverpassJson }));

import { elementCenter, osmObjectPosition } from '../src/osm-object-position.js';

const pts = (...list) => list.map(([lat, lon]) => ({ lat, lon }));
const square = pts([50, 4], [50, 4.002], [50.002, 4.002], [50.002, 4], [50, 4]);

beforeEach(() => fetchOverpassJson.mockReset());

describe('elementCenter', () => {
    it('un point : sa position', () => {
        expect(elementCenter({ type: 'node', lat: 50.1, lon: 4.2 })).toEqual({ lat: 50.1, lng: 4.2 });
    });

    it('un bâtiment : le centre du contour', () => {
        expect(elementCenter({ type: 'way', geometry: square })).toEqual({ lat: 50.001, lng: 4.001 });
    });

    it('des points ajoutés d\'un seul côté ne tirent pas le centre', () => {
        const dense = pts([50, 4], [50, 4.0005], [50, 4.001], [50, 4.0015], [50, 4.002], [50.002, 4.002], [50.002, 4], [50, 4]);
        expect(elementCenter({ type: 'way', geometry: dense })).toEqual({ lat: 50.001, lng: 4.001 });
    });

    it('une ligne ouverte (mur, allée) : le milieu de son cadre', () => {
        expect(elementCenter({ type: 'way', geometry: pts([50, 4], [50.002, 4.004]) })).toEqual({ lat: 50.001, lng: 4.002 });
    });

    it('une relation : contours extérieurs seulement, le plus grand compte le plus', () => {
        const small = pts([50, 4.01], [50, 4.011], [50.001, 4.011], [50.001, 4.01], [50, 4.01]);
        const c = elementCenter({ type: 'relation', members: [
            { type: 'way', role: 'outer', geometry: square },
            { type: 'way', role: 'outer', geometry: small },
            { type: 'way', role: 'inner', geometry: pts([51, 5], [51, 5.1], [51.1, 5.1], [51, 5]) },
        ] });
        expect(c.lng).toBeCloseTo((4.001 * 4 + 4.0105) / 5, 6);
        expect(c.lat).toBeCloseTo((50.001 * 4 + 50.0005) / 5, 6);
    });

    it('rien de lisible : null', () => {
        expect(elementCenter({ type: 'way', geometry: [] })).toBeNull();
        expect(elementCenter({ type: 'relation', members: [] })).toBeNull();
        expect(elementCenter(null)).toBeNull();
    });
});

describe('osmObjectPosition', () => {
    it('accepte l\'adresse de la page, et demande ce seul objet', async () => {
        fetchOverpassJson.mockResolvedValue({ elements: [{ type: 'way', id: 12, geometry: square }] });
        expect(await osmObjectPosition('https://www.openstreetmap.org/way/12#map=19')).toEqual({ lat: 50.001, lng: 4.001 });
        expect(fetchOverpassJson.mock.calls[0][0]).toContain('way(12);out geom;');
    });

    it('objet supprimé : null ; référence illisible : null, sans rien demander', async () => {
        fetchOverpassJson.mockResolvedValue({ elements: [] });
        expect(await osmObjectPosition('node/1')).toBeNull();
        fetchOverpassJson.mockClear();
        expect(await osmObjectPosition('bonjour')).toBeNull();
        expect(fetchOverpassJson).not.toHaveBeenCalled();
    });

    it('serveur qui abandonne : une erreur, pas « supprimé »', async () => {
        fetchOverpassJson.mockResolvedValue({ elements: [], remark: 'runtime error: timed out' });
        await expect(osmObjectPosition('node/1')).rejects.toThrow('timed out');
    });
});
