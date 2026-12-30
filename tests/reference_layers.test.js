// @vitest-environment jsdom
// Calques de référence (src/circuit-reference-layer.js).
// Plusieurs calques depuis le 17/11/2026 : chacun a sa couleur, s'affiche / se
// masque et se retire seul.
// map.js est mocké (pas de Leaflet en test).
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/map.js', () => ({
    drawReferenceLayers: vi.fn(),
    fitReferenceLayer: vi.fn(),
}));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));

import { state } from '../src/state.js';
import { drawReferenceLayers } from '../src/map.js';
import { eventBus } from '../src/events.js';
import { referenceLayers, removeReferenceLayer, toggleReferenceLayerVisible } from '../src/circuit-reference-layer.js';

const imported = (name, color) => ({ id: `imp-${name}`, name, latlngs: [[0, 0], [1, 1]], visible: true, color });

describe('circuit-reference-layer — plusieurs calques', () => {
    beforeEach(() => { state.referenceLayers = [imported('a', 1), imported('b', 2)]; vi.clearAllMocks(); });

    it('masque puis réaffiche un seul calque ; seuls les visibles sont dessinés', () => {
        toggleReferenceLayerVisible('imp-a');
        expect(referenceLayers().map(l => l.visible)).toEqual([false, true]);
        expect(drawReferenceLayers).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'imp-b' })]);
        toggleReferenceLayerVisible('imp-a');
        expect(referenceLayers()[0].visible).toBe(true);
    });

    it('retire un seul calque, l’autre garde sa couleur', () => {
        removeReferenceLayer('imp-a');
        expect(referenceLayers().map(l => l.id)).toEqual(['imp-b']);
        expect(referenceLayers()[0].color).toBe(2);
    });

    it("fin d'édition du circuit : tous les calques partent, masqués compris", () => {
        toggleReferenceLayerVisible('imp-a');
        eventBus.emit('circuit:editing-ended');
        expect(referenceLayers()).toEqual([]);
        expect(drawReferenceLayers).toHaveBeenLastCalledWith([]);
    });
});
