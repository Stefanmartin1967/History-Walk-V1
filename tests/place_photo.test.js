import { describe, it, expect, vi, beforeEach } from 'vitest';

// La photo d'un lieu : une seule règle pour la fiche, l'aperçu du téléphone et
// l'infobulle du PC (décision de Stefan du 05/12/2026). Photo publiée, puis
// photo pas encore publiée, puis, pour l'admin seul, la photo de travail.

vi.mock('../src/state.js', () => ({ state: { currentMapId: 'djerba', isAdmin: false } }));
vi.mock('../src/utils.js', () => ({
    getPoiProp: (f, k) => {
        const userVal = f?.properties?.userData?.[k];
        return userVal !== undefined ? userVal : f?.properties?.[k];
    },
}));
vi.mock('../src/database.js', () => ({
    getPoiPhotos: vi.fn(async () => []),
    getPendingAdminPhotos: vi.fn(async () => []),
}));
vi.mock('../src/work-photos.js', () => ({
    getWorkPhotosById: vi.fn(() => []),
    loadWorkPhotoBlob: vi.fn(async () => null),
}));

import { state } from '../src/state.js';
import { getPoiPhotos, getPendingAdminPhotos } from '../src/database.js';
import { getWorkPhotosById, loadWorkPhotoBlob } from '../src/work-photos.js';
import { publishedPhotos, unpublishedPhoto } from '../src/place-photo.js';

const blob = (name) => new Blob([name], { type: 'image/jpeg' });
const photo = (id) => ({ id, blob: blob(id) });

beforeEach(() => {
    vi.clearAllMocks();
    state.currentMapId = 'djerba';
    state.isAdmin = false;
    getPoiPhotos.mockResolvedValue([]);
    getPendingAdminPhotos.mockResolvedValue([]);
    getWorkPhotosById.mockReturnValue([]);
    loadWorkPhotoBlob.mockImplementation(async (path) => blob(path));
});

describe('publishedPhotos : 1er étage, la photo publiée', () => {
    it('les photos du lieu, dans leur ordre (la première est sa photo)', () => {
        const feature = { properties: { photos: ['a.jpg', 'b.jpg'] } };
        expect(publishedPhotos(feature)).toEqual(['a.jpg', 'b.jpg']);
    });

    it("une photo curée par l'overlay passe avant celles du fichier", () => {
        const feature = { properties: { photos: ['a.jpg'], userData: { photos: ['curee.jpg'] } } };
        expect(publishedPhotos(feature)).toEqual(['curee.jpg']);
    });

    it('sans photo, ou valeur inattendue : un tableau vide', () => {
        expect(publishedPhotos({ properties: {} })).toEqual([]);
        expect(publishedPhotos({ properties: { photos: 'a.jpg' } })).toEqual([]);
        expect(publishedPhotos(undefined)).toEqual([]);
    });
});

describe('unpublishedPhoto : visiteur', () => {
    it('ses photos perso, sur son appareil', async () => {
        const first = photo('p1');
        getPoiPhotos.mockResolvedValue([first, photo('p2')]);

        expect(await unpublishedPhoto('HW-1')).toEqual({ kind: 'local', blob: first.blob, count: 2 });
        expect(getPoiPhotos).toHaveBeenCalledWith('djerba', 'HW-1');
        expect(getPendingAdminPhotos).not.toHaveBeenCalled();
    });

    it("jamais de photo de travail : ce ne sont pas les siennes", async () => {
        getWorkPhotosById.mockReturnValue(['work/a.jpg']);

        expect(await unpublishedPhoto('HW-1')).toBeNull();
        expect(loadWorkPhotoBlob).not.toHaveBeenCalled();
    });
});

describe('unpublishedPhoto : admin', () => {
    beforeEach(() => { state.isAdmin = true; });

    it('ses photos en attente de publication, pas les photos perso', async () => {
        const first = photo('a1');
        getPendingAdminPhotos.mockResolvedValue([first]);

        expect(await unpublishedPhoto('HW-1')).toEqual({ kind: 'local', blob: first.blob, count: 1 });
        expect(getPendingAdminPhotos).toHaveBeenCalledWith('djerba', 'HW-1');
        expect(getPoiPhotos).not.toHaveBeenCalled();
    });

    it("une photo en attente passe avant la photo de travail (le provisoire s'efface)", async () => {
        getPendingAdminPhotos.mockResolvedValue([photo('a1')]);
        getWorkPhotosById.mockReturnValue(['work/a.jpg']);

        expect((await unpublishedPhoto('HW-1')).kind).toBe('local');
        expect(loadWorkPhotoBlob).not.toHaveBeenCalled();
    });

    it('rien d\'autre : la première photo de travail, et le nombre de photos de travail', async () => {
        getWorkPhotosById.mockReturnValue(['work/a.jpg', 'work/b.jpg']);

        const result = await unpublishedPhoto('HW-1');

        expect(result.kind).toBe('work');
        expect(result.count).toBe(2);
        expect(loadWorkPhotoBlob).toHaveBeenCalledTimes(1);
        expect(loadWorkPhotoBlob).toHaveBeenCalledWith('work/a.jpg');
    });

    it('photo de travail jamais affichée sur cet appareil, hors-ligne : rien', async () => {
        getWorkPhotosById.mockReturnValue(['work/a.jpg']);
        loadWorkPhotoBlob.mockResolvedValue(null);

        expect(await unpublishedPhoto('HW-1')).toBeNull();
    });

    it('ni photo en attente ni photo de travail : rien', async () => {
        expect(await unpublishedPhoto('HW-1')).toBeNull();
    });
});

describe('unpublishedPhoto : cas limites', () => {
    it('une entrée sans image ne compte pas', async () => {
        const real = photo('p2');
        getPoiPhotos.mockResolvedValue([{ id: 'p1' }, real]);

        expect(await unpublishedPhoto('HW-1')).toEqual({ kind: 'local', blob: real.blob, count: 1 });
    });

    it('sans destination active ou sans lieu : rien, sans lire l\'appareil', async () => {
        state.currentMapId = null;
        expect(await unpublishedPhoto('HW-1')).toBeNull();
        state.currentMapId = 'djerba';
        expect(await unpublishedPhoto('')).toBeNull();
        expect(getPoiPhotos).not.toHaveBeenCalled();
    });
});
