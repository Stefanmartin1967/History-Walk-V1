// @vitest-environment jsdom
// « Partager le lieu » (Stefan, 27/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ toast: vi.fn(), mobile: false }));
vi.mock('../src/toast.js', () => ({ showToast: h.toast }));
vi.mock('../src/mobile-state.js', () => ({ isMobileView: () => h.mobile }));

import { state } from '../src/state.js';
import { placePageUrl, sharePlace } from '../src/share-place.js';
import { render404 } from '../scripts/generate-poi-pages.mjs';

const place = (id, name, over = {}) => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [10.8, 33.8] },
    properties: { HW_ID: id, 'Nom du site FR': name, description: 'x'.repeat(90), descriptionPublic: true, ...over },
});
const borj = place('HW-1', 'Borj Ajim');
const URL_ = `${window.location.origin}/lieux/djerba/borj-ajim/#HW-1`;
let writeText;

beforeEach(() => {
    h.toast.mockClear();
    h.mobile = false;
    state.currentMapId = 'djerba';
    state.destinations = { maps: { djerba: { status: 'published' }, charleroi: { status: 'draft' } } };
    state.loadedFeatures = [borj];
    state.customFeatures = [];
    writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    delete navigator.share;
});

describe('le lien', () => {
    it("mène à la page du lieu, avec l'identifiant", () => expect(placePageUrl(borj)).toBe(URL_));

    it('rien pour un lieu sans page', () => {
        expect(placePageUrl(place('HW-2', 'A', { descriptionPublic: false }))).toBeNull();
        expect(placePageUrl(place('HW-2', 'A', { description: 'court' }))).toBeNull();
        state.customFeatures = [borj];
        expect(placePageUrl(borj)).toBeNull();
        state.customFeatures = [];
        state.currentMapId = 'charleroi';
        expect(placePageUrl(borj)).toBeNull();
    });
});

describe('le partage', () => {
    it('PC : copie le lien', async () => {
        await sharePlace(borj);
        expect(writeText).toHaveBeenCalledWith(URL_);
        expect(h.toast.mock.calls[0][0]).toContain('Lien copié');
    });

    it('téléphone : ouvre le menu de partage, et se tait si on le referme', async () => {
        h.mobile = true;
        navigator.share = vi.fn(async () => { throw Object.assign(new Error(), { name: 'AbortError' }); });
        await sharePlace(borj);
        expect(navigator.share).toHaveBeenCalledWith({ title: 'Borj Ajim', url: URL_ });
        expect(writeText).not.toHaveBeenCalled();
        expect(h.toast).not.toHaveBeenCalled();
    });

    it('copie refusée : le dit', async () => {
        writeText.mockRejectedValue(new Error('non'));
        await sharePlace(borj);
        expect(h.toast.mock.calls[0][1]).toBe('error');
    });
});

describe('page introuvable', () => {
    const go = (pathname, hash) => {
        const replace = vi.fn();
        new Function('location', render404().match(/<script>([\s\S]*?)<\/script>/)[1])({ pathname, hash, replace });
        return replace.mock.calls[0]?.[0];
    };
    it('lieu renommé : ouvre le bon lieu', () => expect(go('/lieux/djerba/ancien-nom/', '#HW-1')).toBe('/?map=djerba&poi=HW-1'));
    it("ailleurs, ou sans identifiant : reste là", () => {
        expect(go('/lieux/djerba/ancien-nom/', '')).toBeUndefined();
        expect(go('/autre/', '#HW-1')).toBeUndefined();
        expect(go('/lieux/djerba/x/', '#javascript:1')).toBeUndefined();
    });
});
