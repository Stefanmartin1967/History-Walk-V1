// @vitest-environment jsdom

// En Wallonie, un visiteur ne voit que les circuits testés (01/01/2027).

import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { state } from '../src/state.js';
import { getShownOfficialCircuits } from '../src/circuit-visibility.js';
import { getProcessedCircuits } from '../src/circuit-list-service.js';

const shown = () => getShownOfficialCircuits().map(c => c.id);

beforeEach(() => {
    localStorage.clear();
    state.isAdmin = false;
    state.destinations = { maps: { wallonie: { testedCircuitsOnly: true }, djerba: {} } };
    state.currentMapId = 'wallonie';
    state.officialCircuits = ['teste', 'neuf', 'fait'].map(id => ({ id, name: id, poiIds: [], isOfficial: true }));
    state.testedCircuits = { teste: true };
    state.officialCircuitsStatus = {};
    state.myCircuits = [];
    state.hiddenCircuitIds = [];
    state.loadedFeatures = [];
});

describe('circuits montrés aux visiteurs', () => {
    it('destination réglée : les testés seulement, aussi dans la liste', () => {
        expect(shown()).toEqual(['teste']);
        expect(getProcessedCircuits().map(c => c.id)).toEqual(['teste']);
        expect(getProcessedCircuits('date_desc', false, null, null, 'all').map(c => c.id)).toEqual(['teste']);
    });

    it('un circuit déjà fait ici reste montré', () => {
        state.officialCircuitsStatus = { fait: true };
        expect(shown()).toEqual(['teste', 'fait']);
    });

    it('un circuit à soi reste montré', () => {
        state.myCircuits = [{ id: 'perso', name: 'perso', poiIds: [] }];
        expect(getProcessedCircuits().map(c => c.id).sort()).toEqual(['perso', 'teste']);
    });

    it('admin, lien d\'essai, destination sans réglage : tous', () => {
        state.isAdmin = true;
        expect(shown()).toHaveLength(3);
        state.isAdmin = false;
        localStorage.setItem('hw_essai', '1');
        expect(shown()).toHaveLength(3);
        localStorage.clear();
        state.currentMapId = 'djerba';
        expect(shown()).toHaveLength(3);
    });

    it('liste des testés inconnue : tous, plutôt qu\'une liste vide', () => {
        state.testedCircuits = {};
        expect(shown()).toHaveLength(3);
    });
});

it('destinations.json : la Wallonie est réglée, pas Djerba', () => {
    const { maps } = JSON.parse(readFileSync('public/destinations.json', 'utf8'));
    expect(maps.charleroi.testedCircuitsOnly).toBe(true);
    expect(maps.djerba.testedCircuitsOnly).toBeUndefined();
});
