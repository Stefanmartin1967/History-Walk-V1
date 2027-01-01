// @vitest-environment jsdom

// Overpass pour l'admin seulement (01/01/2027) : un visiteur qui trace un circuit
// n'envoie rien au serveur public, et son tracé reste bleu.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ map: null, fetch: null }));

vi.mock('../src/map.js', async () => {
    const L = (await import('leaflet')).default;
    const div = document.createElement('div');
    document.body.appendChild(div);
    h.map = L.map(div, { center: [33.8, 10.85], zoom: 13 });
    return { map: h.map, trackRenderer: () => undefined };
});
vi.mock('../src/osm-overpass.js', () => ({ fetchOverpassJson: (...a) => h.fetch(...a) }));
vi.mock('../src/circuit-lookup.js', () => ({ getActiveCircuit: () => ({ realTrack: TRACK }) }));

const TRACK = [[33.8, 10.85], [33.801, 10.851], [33.802, 10.852]];

import L from 'leaflet';
import { state } from '../src/state.js';
import { eventBus } from '../src/events.js';
import { paintZoneWaysLoading, wayTypesView } from '../src/circuit-way-types.js';

function draw() {
    const line = L.polyline(TRACK).addTo(h.map);
    eventBus.emit('circuit:realtrack-drawn', line);
    return line;
}

describe('types de voie : admin seulement', () => {
    beforeEach(() => {
        h.fetch = vi.fn(() => new Promise(() => {}));
        state.currentMapId = 'djerba';
        state.activeCircuitId = 'c1';
        state.isCircuitCreationMode = true;
        state.routePanelOpen = false;
    });

    it('visiteur : aucune demande, tracé bleu, rien à afficher', () => {
        state.isAdmin = false;
        const line = draw();
        paintZoneWaysLoading(L.layerGroup(), [{ coords: TRACK, ok: true }], () => {});
        expect(h.fetch).not.toHaveBeenCalled();
        expect(wayTypesView()).toBeNull();
        expect(line.getElement().classList.contains('is-way-typed')).toBe(false);
        line.remove();
    });

    it('admin : les voies de la zone sont demandées', () => {
        state.isAdmin = true;
        const line = draw();
        expect(h.fetch).toHaveBeenCalledTimes(1);
        expect(wayTypesView().loading).toBe(true);
        line.remove();
    });
});
