// @vitest-environment jsdom
// Localité et commune (Stefan, 28/12/2026) : « Trazegnies (Courcelles) » sur la
// fiche, la localité seule ailleurs, et le filtre par commune ou par localité.
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const counts = vi.hoisted(() => ({ now: {} }));
vi.mock('../src/circuit-actions.js', () => ({
    getZonesData: () => ({ totalVisible: 99, zoneCounts: counts.now, sortedZones: Object.keys(counts.now).sort() }),
}));

import { composeLocalities } from '../src/zones-localities.mjs';
import { communeOfZone, fullZoneName, isInZone, setZonesData, wholeCommune } from '../src/zones.js';
import { groupZones } from '../src/zone-list.js';
import { renderZonePicker } from '../src/zone-picker.js';
import { hasZoneOutline, passesZoneFilter, setZoneAroundKm } from '../src/zone-around.js';
import { getZoneFromCoords } from '../src/utils.js';
import { state } from '../src/state.js';

const zone = (id, name, [w, s, e, n], extra = {}) => ({
    type: 'Feature', properties: { name, osm_id: id, ...extra },
    geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
});
const COMMUNES = [zone(1, 'Courcelles', [4, 50, 5, 51]), zone(2, 'Mons', [5, 50, 6, 51]), zone(3, 'Farciennes', [6, 50, 7, 51])];
const LOCALITIES = [
    zone(11, 'Courcelles', [4, 50, 4.5, 51]), zone(12, 'Trazegnies', [4.5, 50, 5, 51]),
    zone(21, 'Mons', [5, 50, 5.5, 51]), zone(22, 'Saint-Denis', [5.5, 50, 6, 51]),
    zone(31, 'Farciennes', [6, 50, 7, 51]),
];
const names = (zones) => zones.map((f) => f.properties.name);

describe('composeLocalities', () => {
    it('chaque localité a sa commune ; une commune à une seule localité reste entière', () => {
        const zones = composeLocalities(COMMUNES, LOCALITIES);
        expect(zones.map(({ properties: p }) => [p.name, p.commune, p.parent_osm_id])).toEqual([
            ['Courcelles', 'Courcelles', 1], ['Trazegnies', 'Courcelles', 1],
            ['Mons', 'Mons', 2], ['Saint-Denis', 'Mons', 2],
            ['Farciennes', undefined, undefined],
        ]);
    });

    it('même nom dans deux communes : chacune porte la sienne, sauf celle qui lui a donné son nom', () => {
        const other = [zone(4, 'Ohey', [7, 50, 8, 51]), ...COMMUNES];
        const more = [zone(41, 'Saint-Denis', [7, 50, 7.5, 51]), zone(42, 'Courcelles', [7.5, 50, 8, 51]), ...LOCALITIES];
        expect(names(composeLocalities(other, more))).toEqual([
            'Saint-Denis (Ohey)', 'Courcelles (Ohey)', 'Courcelles', 'Trazegnies', 'Mons', 'Saint-Denis (Mons)', 'Farciennes',
        ]);
    });

    it('une voisine hors des communes est écartée ; un trou garde la commune dessous', () => {
        const zones = composeLocalities([COMMUNES[0]], [
            zone(11, 'Souvret', [4, 50, 4.4, 51]), zone(12, 'Trazegnies', [4.4, 50, 4.8, 51]), zone(99, 'Ailleurs', [5, 50, 6, 51]),
        ]);
        expect(names(zones)).toEqual(['Souvret', 'Trazegnies', 'Courcelles']);
        setZonesData({ features: zones });
        expect([getZoneFromCoords(50.5, 4.2), getZoneFromCoords(50.5, 4.9)]).toEqual(['Souvret', 'Courcelles']);
    });

    it('le fichier de Wallonie : Trazegnies à Courcelles, aucun nom partagé par deux communes', () => {
        const { features } = JSON.parse(readFileSync(resolve(__dirname, '../public/charleroi-zones.geojson'), 'utf8'));
        const communes = new Map();
        features.forEach(({ properties: { name, commune = name } }) => {
            expect(communes.get(name) ?? commune, name).toBe(commune);
            communes.set(name, commune);
        });
        expect(communes.get('Trazegnies')).toBe('Courcelles');
        expect(communes.get('Jumet')).toBe('Charleroi');
        expect(communes.get('Farciennes')).toBe('Farciennes');
        expect(communes.has('Saint-Denis')).toBe(false); // La Bruyère et Mons
    });
});

describe('avec les zones chargées', () => {
    beforeEach(() => {
        setZonesData({ features: composeLocalities([...COMMUNES, zone(4, 'Ohey', [7, 50, 8, 51])],
            [...LOCALITIES, zone(41, 'Saint-Denis', [7, 50, 7.5, 51]), zone(42, 'Goesnes', [7.5, 50, 8, 51])]) });
        state.activeFilters = {};
        counts.now = { Courcelles: 3, Trazegnies: 9, 'Saint-Denis (Mons)': 2, Farciennes: 5, 'Hors zone': 1 };
    });

    it('le nom de la fiche : la commune une seule fois', () => {
        expect(['Trazegnies', 'Courcelles', 'Farciennes', 'Saint-Denis (Mons)', 'Hors zone', ''].map(fullZoneName))
            .toEqual(['Trazegnies (Courcelles)', 'Courcelles', 'Farciennes', 'Saint-Denis (Mons)', 'Hors zone', '']);
        expect(communeOfZone('Hors zone')).toBe('');
    });

    it('le filtre : une localité, ou toute la commune', () => {
        const all = wholeCommune('Courcelles');
        expect(['Courcelles', 'Trazegnies', 'Mons', ''].filter((z) => isInZone(z, all))).toEqual(['Courcelles', 'Trazegnies']);
        expect(['Courcelles', 'Trazegnies'].filter((z) => isInZone(z, 'Courcelles'))).toEqual(['Courcelles']);
        const at = (lng) => ({ properties: { HW_ID: `p${lng}` }, geometry: { coordinates: [lng, 50.5] } });
        const places = [at(4.2), at(4.7), at(5.02)];
        state.activeFilters = { zone: all };
        expect(places.map(passesZoneFilter)).toEqual([true, true, false]);
        expect(hasZoneOutline(all)).toBe(true);
        setZoneAroundKm(3); // la limite de la commune, 1,4 km plus loin
        expect(places.map(passesZoneFilter)).toEqual([true, true, true]);
    });

    it('la liste : les communes, leurs localités dessous ; Djerba reste simple', () => {
        const short = (g) => [g.label, g.count, g.places.map((p) => p.label)];
        expect(groupZones(counts.now).map(short)).toEqual([
            ['Courcelles', 12, ['Courcelles', 'Trazegnies']],
            ['Farciennes', 5, []],
            ['Hors zone', 1, []],
            ['Mons', 2, ['Saint-Denis']],
        ]);
        expect(groupZones({ Mons: 4 }).map(short)).toEqual([['Mons', 4, []]]);
        setZonesData(null);
        expect(groupZones({ Midoun: 2, Ajim: 1 }).map(short)).toEqual([['Ajim', 1, []], ['Midoun', 2, []]]);
    });

    it('PC : le chevron déplie sans choisir ; la commune et la localité se choisissent', () => {
        const host = document.createElement('div');
        const onPick = vi.fn();
        renderZonePicker(host, onPick);
        const unfold = () => host.querySelector('[data-unfold="Courcelles"]');
        const places = () => unfold().closest('.zone-commune').nextElementSibling;
        expect(places().hidden).toBe(true);
        unfold().click();
        expect(places().hidden).toBe(false);
        expect(onPick).not.toHaveBeenCalled();
        renderZonePicker(host, onPick, { keep: true }); // les comptes changent : elle reste dépliée
        expect(places().hidden).toBe(false);
        host.querySelector('[data-zone="Courcelles (commune)"]').click();
        host.querySelector('[data-zone="Trazegnies"]').click();
        host.querySelector('[data-all]').click();
        expect(onPick.mock.calls.flat()).toEqual(['Courcelles (commune)', 'Trazegnies', null]);
    });

    it('PC : la commune de la zone choisie est dépliée d\'office', () => {
        const host = document.createElement('div');
        state.activeFilters = { zone: 'Trazegnies' };
        renderZonePicker(host, vi.fn());
        expect(host.querySelector('[data-unfold="Courcelles"]').getAttribute('aria-expanded')).toBe('true');
        expect(host.querySelector('[data-unfold="Mons"]').getAttribute('aria-expanded')).toBe('false');
        expect(host.querySelector('.is-current').dataset.zone).toBe('Trazegnies');
    });

    it('PC : on tape une commune ou une localité ; la commune d\'abord', () => {
        counts.now = { ...counts.now, Mons: 1, 'Saint-Denis (Ohey)': 1, Goesnes: 1, Jumet: 1, Gilly: 1 };
        const host = document.createElement('div');
        renderZonePicker(host, vi.fn());
        const field = host.querySelector('.hw-fp-zone-field');
        const type = (v) => {
            field.value = v; field.dispatchEvent(new Event('input'));
            return [...host.querySelectorAll('[data-zone] > span:first-child')].map((s) => s.textContent);
        };
        expect(type('courc')).toEqual(['Courcelles commune', 'Courcelles Courcelles']);
        expect(type('traz')).toEqual(['Trazegnies Courcelles']);
        expect(type('saint den')).toEqual(['Saint-Denis Mons', 'Saint-Denis Ohey']);
    });
});
