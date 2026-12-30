import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ store: {} }));
vi.mock('../src/database.js', () => ({
    getAppState: vi.fn(async (k) => h.store[k]),
    saveAppState: vi.fn(async (k, v) => { h.store[k] = v; }),
}));
vi.mock('../src/github-sync.js', () => ({ deleteFileFromGitHub: vi.fn(async () => ({})) }));

import { deleteFileFromGitHub } from '../src/github-sync.js';
import { photoFileFromUrl, photoStorage, GITHUB_REPO } from '../src/config.js';
import { noteRemovedPhotos, deleteRemovedPhotoFiles } from '../src/removed-photos.js';

const REPO = 'heripia-photos-charleroi';
const url = (n) => photoStorage(`poi_HW-A_${n}.jpg`, REPO).url;
const map = (...photos) => ({ features: [{ properties: { HW_ID: 'HW-A', photos } }] });
const noted = () => h.store.removedPhotos_charleroi;

beforeEach(() => { h.store = {}; vi.clearAllMocks(); vi.mocked(deleteFileFromGitHub).mockResolvedValue({}); });

describe('photoFileFromUrl — inverse de photoStorage', () => {
    it('retrouve le dépôt et le chemin, dans les deux formes', () => {
        expect(photoFileFromUrl(url(1))).toEqual({ repo: REPO, path: 'photos/poi_HW-A_1.jpg', filename: 'poi_HW-A_1.jpg' });
        const main = photoStorage('poi_HW-B_2.jpg');
        expect(photoFileFromUrl(main.url)).toEqual({ repo: GITHUB_REPO, path: main.path, filename: 'poi_HW-B_2.jpg' });
    });

    it.each([
        '', null, 'data:image/jpeg;base64,AAAA', 'photos/autre.jpg', 'photos/../poi_x.jpg', 'photos/poi_a/../../x.jpg',
        'https://quelquun.github.io/heripia-photos-charleroi/photos/poi_x.jpg',
        'https://stefanmartin1967.github.io/autre-depot/photos/poi_x.jpg',
    ])('refuse %s', (u) => expect(photoFileFromUrl(u)).toBeNull());
});

describe('photos retirées : supprimées à la publication', () => {
    it('supprime le fichier que la carte ne cite plus, une seule fois', async () => {
        await noteRemovedPhotos('charleroi', [url(1)], [url(2)]);
        expect(await deleteRemovedPhotoFiles('charleroi', 'tok', map(url(2)))).toEqual({ deleted: 1, failed: 0 });
        expect(deleteFileFromGitHub).toHaveBeenCalledWith('tok', expect.any(String), REPO, 'photos/poi_HW-A_1.jpg', expect.any(String));

        await deleteRemovedPhotoFiles('charleroi', 'tok', map(url(2)));
        expect(deleteFileFromGitHub).toHaveBeenCalledTimes(1);
    });

    it('ne touche pas une photo encore citée (retrait mis en attente)', async () => {
        await noteRemovedPhotos('charleroi', [url(1)], []);
        await deleteRemovedPhotoFiles('charleroi', 'tok', map(url(1)));
        expect(deleteFileFromGitHub).not.toHaveBeenCalled();
        expect(noted()).toEqual([url(1)]);
    });

    it('ne supprime jamais une photo absente de la carte que personne n\'a retirée', async () => {
        await deleteRemovedPhotoFiles('charleroi', 'tok', map());
        expect(deleteFileFromGitHub).not.toHaveBeenCalled();
    });

    it('oublie une photo remise sur la fiche', async () => {
        await noteRemovedPhotos('charleroi', [url(1)], []);
        await noteRemovedPhotos('charleroi', [], [url(1)]);
        expect(noted()).toEqual([]);
    });

    it('échec : gardée pour la fois suivante ; fichier déjà absent : oubliée', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        await noteRemovedPhotos('charleroi', [url(1), url(2)], []);
        vi.mocked(deleteFileFromGitHub)
            .mockRejectedValueOnce(Object.assign(new Error('réseau'), { status: 500 }))
            .mockRejectedValueOnce(Object.assign(new Error('absent'), { status: 404 }));
        expect(await deleteRemovedPhotoFiles('charleroi', 'tok', map())).toEqual({ deleted: 0, failed: 1 });
        expect(noted()).toEqual([url(1)]);
    });

    it('une destination ne vide pas la liste d\'une autre', async () => {
        await noteRemovedPhotos('charleroi', [url(1)], []);
        await deleteRemovedPhotoFiles('djerba', 'tok', map());
        expect(deleteFileFromGitHub).not.toHaveBeenCalled();
        expect(noted()).toEqual([url(1)]);
    });
});
