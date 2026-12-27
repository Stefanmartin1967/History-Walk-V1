// @vitest-environment jsdom

import { describe, it, expect, vi, beforeAll } from 'vitest';

// ============================================================================
// map.js — fonds de carte chargés en CORS
//
// Sans `crossOrigin`, Leaflet crée des <img> sans attribut crossorigin : les
// tuiles arrivent en réponses opaques, que Chrome compte ~7,8 Mo chacune dans
// le stockage du site (2,2 Go constatés le 18/10/2026 pour heripia.com). Le
// cache du service worker (`map-tiles-voyager`) n'accepte plus que les réponses
// 200 : une couche sans CORS ne serait plus gardée hors-ligne.
// ============================================================================

const h = vi.hoisted(() => ({ tileLayers: [], scales: [] }));

// Faux Leaflet « tout-terrain » : tout accès, appel ou `new` renvoie le même
// objet chaînable, ce qui suffit à dérouler initMap. Seul tileLayer est noté.
vi.mock('leaflet', () => {
    const chain = new Proxy(function () {}, {
        get: (_target, key) => (key === 'tileLayer'
            ? (url, options) => { h.tileLayers.push({ url, options }); return chain; }
            : key === 'scale'
                ? (options) => { h.scales.push(options); return chain; }
                : chain),
        apply: () => chain,
        construct: () => chain,
    });
    return { default: chain };
});
vi.mock('leaflet.markercluster', () => ({}));
vi.mock('../src/state.js', () => ({
    state: {},
    setOrthodromicPolyline: vi.fn(),
    setRealTrackPolyline: vi.fn(),
    setGeojsonLayer: vi.fn(),
    setDraggingMarkerId: vi.fn(),
}));
vi.mock('../src/circuit.js', () => ({ addPoiToCircuit: vi.fn(), isCircuitCompleted: vi.fn(() => false) }));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: vi.fn() }));
vi.mock('../src/events.js', () => ({ eventBus: { on: vi.fn(), emit: vi.fn(), off: vi.fn() } }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/data.js', () => ({ getPoiId: vi.fn(), getPatrimonialName: vi.fn() }));
vi.mock('../src/utils.js', () => ({ isCandidate: vi.fn(() => false) }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/database.js', () => ({ saveAppState: vi.fn() }));
vi.mock('../src/poi-icons.js', () => ({ iconMap: {}, getIconHtml: vi.fn(), getIconForFeature: vi.fn() }));
vi.mock('../src/info-popover.js', () => ({ showInfoPopover: vi.fn() }));
vi.mock('../src/circuit-lookup.js', () => ({ getActiveCircuit: vi.fn(() => null), findCircuitById: vi.fn(() => null) }));

import { initMap } from '../src/map.js';

beforeAll(() => {
    // Absents de jsdom, appelés en fin d'initMap.
    globalThis.ResizeObserver = class { observe() {} disconnect() {} };
    globalThis.requestAnimationFrame = () => 0;
    initMap();
});

describe('map.js — échelle', () => {
    it('une seule, en mètres et kilomètres, à droite sur PC (le panneau des filtres est à gauche)', () => {
        expect(h.scales).toHaveLength(1);
        expect(h.scales[0]).toMatchObject({ imperial: false, position: 'bottomright' });
    });
});

describe('map.js — fonds de carte', () => {
    it('crée les quatre fonds de carte (Plan, Satellite en deux couches, Voyager, Plan FR)', () => {
        expect(h.tileLayers).toHaveLength(5);
    });

    it('Satellite : images Esri agrandies au-delà de z18, noms par-dessus en tuiles de 512 px', () => {
        const imagery = h.tileLayers.find(({ url }) => url.includes('/World_Imagery/'));
        const labels = h.tileLayers.find(({ url }) => url.includes('/arcgis/imagery/labels/'));
        expect(imagery.options).toMatchObject({ maxNativeZoom: 18, maxZoom: 20 });
        // Une seule mention pour les deux couches : « Powered by Esri » toujours
        // visible, les noms des sources dépliés d'un toucher sur le téléphone.
        expect(imagery.options.attribution).toContain('Powered by');
        expect(imagery.options.attribution).toMatch(/<span class="attr-more">.*Vantor.*TomTom.*OpenStreetMap/);
        expect(labels.options.attribution).toBeUndefined();
        expect(labels.options).toMatchObject({ tileSize: 512, zoomOffset: -1, maxZoom: 20 });
        expect(h.tileLayers.some(({ url }) => url.includes('google.com'))).toBe(false);
    });

    it('les charge tous en CORS', () => {
        for (const { url, options } of h.tileLayers) {
            expect(options.crossOrigin, url).toBe(true);
        }
    });
});
