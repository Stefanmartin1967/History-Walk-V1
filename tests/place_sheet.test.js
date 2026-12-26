// @vitest-environment jsdom

// L'aperçu d'un lieu (place-sheet.js), sorti de mobile-follow.js le 06/12/2026
// pour servir aux deux cartes du téléphone : celle du suivi et d'« Autour de
// moi », et la nouvelle carte, en essai (mobile-map.js). La carte qui l'ouvre
// donne l'élément où il se monte, sa ligne du haut et ce que fait « Fiche ».

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
    pushMobileLevel: vi.fn(),
    updatePoiData: vi.fn(async (_id, _k, value) => { h.lastVu = value; }),
    unpublishedPhoto: vi.fn(async () => null),
    lastVu: null,
}));

vi.mock('../src/data.js', () => ({
    updatePoiData: h.updatePoiData,
    getPatrimonialName: (f) => f.properties.name,
}));
vi.mock('../src/place-photo.js', () => ({
    publishedPhotos: (f) => f?.properties?.photos || [],
    unpublishedPhoto: h.unpublishedPhoto,
}));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', async () => {
    const real = await vi.importActual('../src/utils.js');
    return {
        escapeHtml: (s) => String(s ?? ''),
        getPoiId: (f) => f?.properties?.HW_ID,
        getPoiProp: (f, k) => f?.properties?.[k],
        calculateDistance: real.calculateDistance,
    };
});
vi.mock('../src/description-visibility.js', () => ({
    isDescriptionVisible: (f) => !!f.properties.description && f.properties.descriptionPublic !== false,
}));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/mobile-state.js', () => ({ pushMobileLevel: h.pushMobileLevel }));

import {
    openPlaceSheet, closePlaceSheet, isPlaceSheetOpen, placeSheetPoiId, distanceLead,
} from '../src/place-sheet.js';

const flush = () => new Promise((r) => setTimeout(r, 0));
const poi = (id, lat, lng, extra = {}) => ({
    geometry: { coordinates: [lng, lat] },
    properties: { HW_ID: id, name: `Lieu ${id}`, 'Catégorie': 'Mosquée', ...extra },
});

let host;

beforeEach(() => {
    document.body.innerHTML = '<div id="host"></div>';
    host = document.getElementById('host');
    h.pushMobileLevel.mockClear();
    h.updatePoiData.mockClear();
});

afterEach(() => {
    closePlaceSheet();
});

describe('distanceLead', () => {
    const lieu = poi('A', 33.8000, 10.9000);

    it('sans position : rien', () => {
        expect(distanceLead(null, lieu)).toBe('');
    });

    it('moins d\'un kilomètre : en mètres, arrondis à la dizaine', () => {
        // 0,003° de latitude : environ 334 m
        expect(distanceLead([33.8030, 10.9000], lieu)).toBe('À 330 M');
    });

    it('au-delà : en kilomètres, une décimale, virgule française', () => {
        // 0,011° de latitude : environ 1,2 km
        expect(distanceLead([33.8110, 10.9000], lieu)).toBe('À 1,2 KM');
    });
});

describe('le haut-parleur : la description lue sans ouvrir la fiche', () => {
    const synth = { speaking: false, speak: vi.fn(), cancel: vi.fn() };
    const lu = (id, extra = {}) => poi(id, 33.8, 10.9, { description: `Texte ${id}`, ...extra });

    beforeEach(() => {
        synth.speaking = false;
        synth.speak = vi.fn(() => { synth.speaking = true; });
        synth.cancel = vi.fn(() => { synth.speaking = false; });
        vi.stubGlobal('speechSynthesis', synth);
        vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(t) { this.text = t; } });
    });
    afterEach(() => { closePlaceSheet(); vi.unstubAllGlobals(); });

    it('lit la description, même quand une Info GPX est affichée, puis un second toucher arrête', () => {
        const onFiche = vi.fn();
        openPlaceSheet(host, lu('A', { info_gpx: 'Texte court' }), { onFiche });
        host.querySelector('#pv-speak').click();
        expect(synth.speak.mock.calls[0][0].text).toBe('Texte A');
        host.querySelector('#pv-speak').click();
        expect(synth.cancel).toHaveBeenCalledTimes(1);
        expect(synth.speak).toHaveBeenCalledTimes(1);
        expect(onFiche).not.toHaveBeenCalled();
    });

    it('sans description, ou pas encore publiée pour ce visiteur : ni bouton, ni extrait', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        expect(host.querySelector('#pv-speak')).toBeNull();
        openPlaceSheet(host, lu('B', { descriptionPublic: false }));
        expect(host.querySelector('#pv-speak')).toBeNull();
        expect(host.querySelector('.pv-excerpt')).toBeNull();
    });

    it('un autre lieu, ou l\'aperçu fermé, arrête la lecture', () => {
        openPlaceSheet(host, lu('A'));
        host.querySelector('#pv-speak').click();
        openPlaceSheet(host, lu('B'));
        expect(synth.speaking).toBe(false);
        host.querySelector('#pv-speak').click();
        closePlaceSheet();
        expect(synth.speaking).toBe(false);
    });

    it('sa fiche s\'ouvre : la lecture continue, et l\'aperçu revenu l\'arrête', () => {
        openPlaceSheet(host, lu('A'));
        host.querySelector('#pv-speak').click();
        closePlaceSheet({ keepVoice: true });
        expect(synth.speaking).toBe(true);
        openPlaceSheet(host, lu('A'));
        expect(synth.speaking).toBe(true);
        expect(host.querySelector('#pv-speak').innerHTML).toContain('<line');
        host.querySelector('#pv-speak').click();
        expect(synth.speaking).toBe(false);
        expect(host.querySelector('#pv-speak').innerHTML).not.toContain('<line');
    });

    it('le même lieu réaffiché ne coupe pas la lecture, et son bouton l\'arrête encore', () => {
        openPlaceSheet(host, lu('A'));
        host.querySelector('#pv-speak').click();
        openPlaceSheet(host, lu('A'), { action: 'aVoir' });
        expect(synth.speaking).toBe(true);
        host.querySelector('#pv-speak').click();
        expect(synth.speaking).toBe(false);
        expect(synth.speak).toHaveBeenCalledTimes(1);
    });
});

describe("openPlaceSheet : l'aperçu dans la carte qui l'ouvre", () => {
    it('se monte dans l\'élément donné, avec la ligne du haut, la catégorie et le nom', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9), { lead: 'À 330 M' });
        const sheet = host.querySelector('.pv-sheet');
        expect(sheet).not.toBeNull();
        expect(host.classList.contains('has-sheet')).toBe(true);
        expect(sheet.querySelector('.pv-eyebrow').textContent).toBe('À 330 M · MOSQUÉE');
        expect(sheet.querySelector('.pv-name').textContent).toBe('Lieu A');
        expect(isPlaceSheetOpen()).toBe(true);
        expect(placeSheetPoiId()).toBe('A');
    });

    it('sans ligne du haut, la catégorie seule', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        expect(host.querySelector('.pv-eyebrow').textContent).toBe('MOSQUÉE');
    });

    it("pose une seule entrée d'historique : un autre lieu touché change seulement son contenu", () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        openPlaceSheet(host, poi('B', 33.81, 10.91));
        expect(h.pushMobileLevel).toHaveBeenCalledTimes(1);
        expect(h.pushMobileLevel).toHaveBeenCalledWith('sheet');
        expect(host.querySelectorAll('.pv-sheet')).toHaveLength(1);
        expect(host.querySelector('.pv-name').textContent).toBe('Lieu B');
        expect(placeSheetPoiId()).toBe('B');
    });

    it('« Fiche » passe la main à la carte, avec le lieu', () => {
        const onFiche = vi.fn();
        openPlaceSheet(host, poi('A', 33.8, 10.9), { onFiche });
        host.querySelector('#pv-fiche').click();
        expect(onFiche).toHaveBeenCalledWith('A');
    });

    it('la poignée revient en arrière : la carte reçoit le Back et ferme l\'aperçu', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        host.querySelector('#pv-close').click();
        expect(back).toHaveBeenCalledTimes(1);
        back.mockRestore();
    });

    it('photo publiée : la vignette ; sans photo, pas de cadre vide', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9, { photos: ['https://exemple.org/a.jpg'] }));
        expect(host.querySelector('#pv-photo').hidden).toBe(false);
        expect(host.querySelector('#pv-photo img').getAttribute('src')).toBe('https://exemple.org/a.jpg');
        openPlaceSheet(host, poi('B', 33.8, 10.9));
        expect(host.querySelector('#pv-photo').hidden).toBe(true);
    });

    it('« Visité » écrit vu et prévient la carte, sans fermer l\'aperçu', async () => {
        const onVisitedChange = vi.fn();
        openPlaceSheet(host, poi('A', 33.8, 10.9), { onVisitedChange });
        host.querySelector('#pv-visited').click();
        await flush();
        expect(h.updatePoiData).toHaveBeenCalledWith('A', 'vu', true);
        expect(onVisitedChange).toHaveBeenCalledWith('A', true);
        const btn = host.querySelector('#pv-visited');
        expect(btn.classList.contains('is-done')).toBe(true);
        expect(btn.textContent.trim()).toBe('Visité');
        expect(isPlaceSheetOpen()).toBe(true);
    });
});

describe('closePlaceSheet', () => {
    it("retire l'aperçu et la classe de la carte, sans toucher à l'historique", () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        closePlaceSheet();
        expect(host.querySelector('.pv-sheet')).toBeNull();
        expect(host.classList.contains('has-sheet')).toBe(false);
        expect(isPlaceSheetOpen()).toBe(false);
        expect(placeSheetPoiId()).toBeNull();
        expect(back).not.toHaveBeenCalled();
        back.mockRestore();
    });

    it('rouvert ensuite, il pose de nouveau son entrée d\'historique', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        closePlaceSheet();
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        expect(h.pushMobileLevel).toHaveBeenCalledTimes(2);
    });
});

// PR 6 du chantier « carte du téléphone » (plan validé par Stefan le
// 07/12/2026 : « Oui, on part ») : sur la nouvelle carte, l'aperçu est le
// début de la fiche, et son bouton suit le moment.
describe('le bouton selon le moment : « À voir » quand on prépare', () => {
    it('écrit l\'étoile de la fiche, étoile pleine une fois marqué ; « Visité » ne bouge pas', async () => {
        const onVisitedChange = vi.fn();
        openPlaceSheet(host, poi('A', 33.8, 10.9), { action: 'aVoir', onVisitedChange });
        const btn = () => host.querySelector('#pv-visited');
        expect(btn().textContent.trim()).toBe('À voir');
        expect(btn().classList.contains('is-star')).toBe(true);
        expect(btn().getAttribute('aria-pressed')).toBe('false');
        btn().click();
        await flush();
        expect(h.updatePoiData).toHaveBeenCalledWith('A', 'incontournable', true);
        expect(btn().classList.contains('is-done')).toBe(true);
        expect(btn().getAttribute('aria-pressed')).toBe('true');
        expect(onVisitedChange).not.toHaveBeenCalled();
    });

    it('déjà marqué : étoile pleine dès l\'ouverture', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9, { incontournable: true }), { action: 'aVoir' });
        expect(host.querySelector('#pv-visited').classList.contains('is-done')).toBe(true);
    });

    it('sans `action` : « Visité », comme les autres cartes', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9));
        expect(host.querySelector('#pv-visited').textContent.trim()).toBe('Visité');
    });
});

describe('pendant qu\'on prépare un circuit (option `compose`)', () => {
    const compose = (index, full = false) => ({ max: 30, state: () => ({ index, full }), onAdd: vi.fn(), onRemove: vi.fn() });

    it('« Visité » n\'est plus qu\'une mention, seulement si le lieu l\'est', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9, { vu: true }), { compose: compose(-1) });
        expect(host.querySelector('#pv-visited')).toBeNull();
        expect(host.querySelector('.pv-eyebrow').textContent).toBe('MOSQUÉE · Visité');
        openPlaceSheet(host, poi('B', 33.8, 10.9), { compose: compose(-1) });
        expect(host.querySelector('.pv-seen')).toBeNull();
    });

    it('au maximum : le bouton attend, une phrase dit pourquoi', () => {
        openPlaceSheet(host, poi('A', 33.8, 10.9), { compose: compose(-1, true) });
        expect(host.querySelector('.cn-add').disabled).toBe(true);
        expect(host.querySelector('.cn-full').textContent).toContain('30 étapes');
    });
});

describe('l\'aperçu qu\'on tire pour la fiche (option `pull`)', () => {
    let onFiche;
    let back;
    const sheet = () => host.querySelector('.pv-sheet');

    // Le doigt part de y = 600 et tire de dy px (vers le haut si négatif) en ms
    // millisecondes : lentement par défaut.
    function drag(dy, { ms = 1500 } = {}) {
        const fire = (type, y, t) => {
            const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3, pointerType: 'touch', clientY: y });
            Object.defineProperty(e, 'timeStamp', { value: t });
            host.querySelector('.pv-name').dispatchEvent(e);
        };
        fire('pointerdown', 600, 0);
        for (let i = 1; i <= 4; i++) fire('pointermove', 600 + (dy * i) / 4, (ms * i) / 4);
        fire('pointerup', 600 + dy, ms);
    }

    beforeEach(() => {
        vi.useFakeTimers();
        onFiche = vi.fn();
        back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openPlaceSheet(host, poi('A', 33.8, 10.9), { onFiche, pull: true });
        // 200 px de haut, posé à 700 px du haut de l'écran : 492 px de place au-dessus.
        sheet().getBoundingClientRect = () => ({ top: 500, bottom: 700, height: 200 });
    });
    afterEach(() => {
        vi.useRealTimers();
        back.mockRestore();
    });

    it('la poignée, la photo et le nom touchés ouvrent la fiche (planche 06a)', () => {
        expect(host.querySelector('#pv-close').getAttribute('aria-label')).toBe('Ouvrir la fiche');
        host.querySelector('#pv-close').click();
        host.querySelector('#pv-photo').click();
        host.querySelector('.pv-name').click();
        expect(onFiche).toHaveBeenCalledTimes(3);
        expect(onFiche).toHaveBeenCalledWith('A');
        expect(back).not.toHaveBeenCalled();
    });

    it('tiré assez haut : il monte jusqu\'en haut, puis la fiche s\'ouvre', () => {
        drag(-200);
        expect(sheet().style.height).toBe('692px');
        expect(onFiche).not.toHaveBeenCalled();
        vi.advanceTimersByTime(300);
        expect(onFiche).toHaveBeenCalledWith('A');
    });

    it('un autre lieu affiché ensuite : tiré, c\'est sa fiche qui s\'ouvre', () => {
        openPlaceSheet(host, poi('B', 33.81, 10.91), { onFiche, pull: true });
        drag(-200);
        vi.advanceTimersByTime(300);
        expect(onFiche).toHaveBeenCalledTimes(1);
        expect(onFiche).toHaveBeenCalledWith('B');
    });

    it('tiré un peu : il reprend sa place ; d\'un geste vif : la fiche', () => {
        drag(-60);
        vi.advanceTimersByTime(300);
        expect(onFiche).not.toHaveBeenCalled();
        expect(sheet().style.height).toBe('');
        drag(-60, { ms: 40 });
        vi.advanceTimersByTime(300);
        expect(onFiche).toHaveBeenCalledTimes(1);
    });

    it('vers le bas : il se ferme (le Back) ; un peu : il reste', () => {
        drag(30);
        vi.advanceTimersByTime(300);
        expect(back).not.toHaveBeenCalled();
        expect(sheet().style.transform).toBe('');
        drag(120);
        vi.advanceTimersByTime(300);
        expect(back).toHaveBeenCalledTimes(1);
        expect(onFiche).not.toHaveBeenCalled();
    });

    it('le toucher qui suit de près un glissement ne compte pas', () => {
        drag(-60);
        host.querySelector('.pv-name').click();
        expect(onFiche).not.toHaveBeenCalled();
    });

    it('les boutons gardent leur toucher : un glissement parti de « Fiche » ne tire pas', () => {
        const fire = (type, y, t) => {
            const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 3, pointerType: 'touch', clientY: y });
            Object.defineProperty(e, 'timeStamp', { value: t });
            host.querySelector('#pv-fiche').dispatchEvent(e);
        };
        fire('pointerdown', 600, 0);
        fire('pointermove', 400, 500);
        fire('pointerup', 400, 1000);
        expect(sheet().style.height).toBe('');
    });

    it('son entrée d\'historique déjà là (retour de la fiche) : il n\'en pose pas', () => {
        closePlaceSheet();
        h.pushMobileLevel.mockClear();
        openPlaceSheet(host, poi('B', 33.8, 10.9), { pull: true, pushLevel: false });
        expect(h.pushMobileLevel).not.toHaveBeenCalled();
    });
});
