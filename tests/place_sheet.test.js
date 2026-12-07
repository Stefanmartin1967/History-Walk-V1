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

    it('« Marquer visité » écrit vu et prévient la carte, sans fermer l\'aperçu', async () => {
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
