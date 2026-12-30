// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Corbeille de la grille de photos, avec les VRAIES fenêtres (modal.js) : la
// confirmation fermait la grille et rien n'était retiré (30/12/2026).
const h = vi.hoisted(() => ({
    state: { currentMapId: 'charleroi', isAdmin: true, loadedFeatures: [], userData: {} },
    updatePoiData: vi.fn(async () => {}),
    noteRemovedPhotos: vi.fn(async () => {}),
}));
vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f.properties.HW_ID, getPatrimonialName: () => 'Lieu', updatePoiData: h.updatePoiData,
}));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/database.js', () => ({
    getPoiPhotos: vi.fn(async () => []), savePoiPhotos: vi.fn(async () => {}),
    getPendingAdminPhotos: vi.fn(async () => []), setPendingAdminPhotos: vi.fn(async () => {}),
}));
vi.mock('../src/work-photos.js', () => ({ getWorkPhotosById: vi.fn(), loadWorkPhotoBlob: vi.fn() }));
vi.mock('../src/removed-photos.js', () => ({ noteRemovedPhotos: h.noteRemovedPhotos }));

import { openPhotoGrid } from '../src/ui-photo-grid.js';
import { closeHwModal } from '../src/modal.js';

const wait = (ms) => new Promise(r => setTimeout(r, ms));
const cards = () => document.querySelectorAll('.photo-card').length;
const A = 'photos/poi_A_1.jpg';
const B = 'photos/poi_A_2.jpg';

beforeEach(() => {
    closeHwModal();
    document.body.innerHTML = '';
    vi.clearAllMocks();
    h.state.loadedFeatures = [{ properties: { HW_ID: 'A', photos: [A, B] } }];
});

describe('corbeille de la grille de photos', () => {
    it('confirmer garde la grille ouverte, retire la photo, puis Enregistrer la note', async () => {
        const done = openPhotoGrid('A');
        await wait(80);
        document.querySelectorAll('.photo-card .delete')[0].click();
        await wait(10);
        document.querySelector('[data-confirm-action="confirm"]').click();
        await wait(20);
        expect(cards()).toBe(1);

        document.getElementById('pg-btn-save').click();
        expect(await done).toMatchObject({ saved: true });
        expect(h.updatePoiData).toHaveBeenCalledWith('A', 'photos', [B]);
        expect(h.noteRemovedPhotos).toHaveBeenCalledWith('charleroi', [A], [B]);
    });

    it('annuler la confirmation, ou la grille : rien n\'est retiré', async () => {
        const done = openPhotoGrid('A');
        await wait(80);
        document.querySelectorAll('.photo-card .delete')[0].click();
        await wait(10);
        document.querySelector('[data-confirm-action="cancel"]').click();
        await wait(20);
        expect(cards()).toBe(2);
        document.getElementById('pg-btn-cancel').click();
        await done;
        expect(h.updatePoiData).not.toHaveBeenCalled();
        expect(h.noteRemovedPhotos).not.toHaveBeenCalled();
    });

    it('une photo retirée, pas encore publiée, ne revient pas à la réouverture', async () => {
        h.state.loadedFeatures[0].properties.userData = { photos: [B] };
        openPhotoGrid('A');
        await wait(80);
        expect(cards()).toBe(1);
    });
});
