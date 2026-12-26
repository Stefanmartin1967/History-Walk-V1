// @vitest-environment jsdom
// « Et autour » : le filtre Zone élargi de quelques km (Stefan, 26/12/2026).
import { describe, it, expect, beforeEach } from 'vitest';
import { state, setActiveFilter } from '../src/state.js';
import { setZonesData } from '../src/zones.js';
import { passesZoneFilter, setZoneAroundKm, getZoneAroundKm, hasZoneOutline } from '../src/zone-around.js';

// 0,01° de latitude = 1,11 km. Zone : un carré autour de (4,5 ; 50,4).
const square = (w, s, e, n) => [[w, s], [e, s], [e, n], [w, n], [w, s]];
const place = (id, lng, lat) => ({ properties: { HW_ID: id }, geometry: { coordinates: [lng, lat] } });
const inside = place('in', 4.5, 50.4);
const near = place('near', 4.5, 50.42);   // 1,1 km au nord de la limite
const corner = place('corner', 4.53, 50.42); // nord-est du coin : 1,8 km
const far = place('far', 4.5, 50.5);

beforeEach(() => {
    setZonesData({ features: [
        { properties: { name: 'Farciennes' }, geometry: { type: 'Polygon', coordinates: [square(4.49, 50.39, 4.51, 50.41)] } },
        { properties: { name: 'Fleurus' }, geometry: { type: 'MultiPolygon', coordinates: [[square(4.4, 50.411, 4.6, 50.6)]] } },
    ] });
    state.activeFilters = { zone: 'Farciennes' };
});
const seen = () => [inside, near, corner, far].filter(passesZoneFilter).map((f) => f.properties.HW_ID);

describe('zone et autour', () => {
    it('à 0 : la zone seule, comme avant', () => expect(seen()).toEqual(['in']));

    it('s\'élargit depuis la limite, coins compris', () => {
        setZoneAroundKm(1); expect(seen()).toEqual(['in']);
        setZoneAroundKm(1.5); expect(seen()).toEqual(['in', 'near']);
        setZoneAroundKm(2); expect(seen()).toEqual(['in', 'near', 'corner']);
    });

    it('changer de zone repart de 0 ; sans zone, tout passe', () => {
        setZoneAroundKm(5);
        setActiveFilter('zone', 'Fleurus');
        expect(getZoneAroundKm()).toBe(0);
        expect(seen()).toEqual(['near', 'corner', 'far']);
        setActiveFilter('zone', null);
        expect(seen()).toHaveLength(4);
    });

    it('zone sans limite connue : pas de jauge, le filtre reste celui d\'avant', () => {
        expect([hasZoneOutline('Farciennes'), hasZoneOutline('Fleurus'), hasZoneOutline('Ailleurs'), hasZoneOutline(null)]).toEqual([true, true, false, false]);
        setActiveFilter('zone', 'Ailleurs');
        setZoneAroundKm(5);
        expect(seen()).toEqual([]);
    });
});
