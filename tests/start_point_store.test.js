// Un point de départ par destination (Stefan, 31/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({ store: {} }));
vi.mock('../src/database.js', () => ({
    getAppState: async (k) => db.store[k],
    saveAppState: async (k, v) => { db.store[k] = v; },
    deleteAppState: async (k) => { delete db.store[k]; },
}));

import { loadStartPoint, nearestDestination, saveStartPoint } from '../src/start-point-store.js';
import { setCurrentMap, setDestinations, state } from '../src/state.js';

const maps = {
    djerba: { startView: { center: [33.807, 10.896] } },
    hammamet: { bounds: [[36.34, 10.5], [36.49, 10.8]] },
    charleroi: { startView: { center: [50.42, 4.43] } },
    brouillon: {},
};
const RYM = { lat: 33.8265, lng: 11.0461, label: 'Rym Beach', poiId: 'x' };
const HOME = { lat: 50.4, lng: 4.4, label: 'Ma position' };

beforeEach(() => {
    db.store = {};
    setDestinations({ activeMapId: 'djerba', maps });
    state.homeLocation = null;
});

describe('un point de départ par destination', () => {
    it('trouve la destination la plus proche', () => {
        expect(nearestDestination(RYM, maps)).toBe('djerba');
        expect(nearestDestination({ lat: 36.4, lng: 10.6 }, maps)).toBe('hammamet');
        expect(nearestDestination(RYM, {})).toBeNull();
    });

    it("l'ancien point unique ne sert pas en Wallonie, et revient à Djerba", async () => {
        db.store.homeLocation = RYM;
        await loadStartPoint('charleroi');
        expect(state.homeLocation).toBeNull();
        expect(db.store).toEqual({ homeLocation: RYM });
        await loadStartPoint('djerba');
        expect(state.homeLocation).toEqual(RYM);
        expect(db.store).toEqual({ homeLocation_djerba: RYM });
    });

    it('choisir un départ en Wallonie ne change pas celui de Djerba', async () => {
        db.store.homeLocation_djerba = RYM;
        setCurrentMap('charleroi');
        await saveStartPoint(HOME);
        expect(state.homeLocation).toEqual(HOME);
        await loadStartPoint('djerba');
        expect(state.homeLocation).toEqual(RYM);
        await loadStartPoint('charleroi');
        expect(state.homeLocation).toEqual(HOME);
    });

    it("un départ effacé le reste, même si l'ancien point existe encore", async () => {
        db.store = { homeLocation: RYM, homeLocation_djerba: null };
        await loadStartPoint('djerba');
        expect(state.homeLocation).toBeNull();
    });
});
