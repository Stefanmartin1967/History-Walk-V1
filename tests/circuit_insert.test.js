// circuit_insert.test.js — où « Ajouter ici » met un lieu de terrain dans son
// circuit (« Saisie sur le terrain », PR C2, 19/12/2026).

import { describe, it, expect } from 'vitest';
import { insertionPoint, withStep } from '../src/circuit-insert.js';
import { END } from '../src/terrain-mark.js';

// Un tracé tout droit vers l'est, le long de l'équateur : 0,001° ≈ 111 m.
const at = (m, northM = 0) => [northM / 110540, m / 111320];
const track = [at(0), at(1000)];
const steps = { A: at(0), B: at(300), C: at(600), D: at(1000) };
const coordsOf = (id) => steps[id] || null;
const ids = ['A', 'B', 'C', 'D'];

describe('insertionPoint', () => {
    it('l\'étape retenue par le téléphone : juste avant elle', () => {
        const r = insertionPoint({ poiIds: ids, coordsOf, place: at(450), track, nextStep: 'C' });
        expect(r).toMatchObject({ index: 2, how: 'step', far: false });
        expect(withStep(ids, 'X', r.index)).toEqual(['A', 'B', 'X', 'C', 'D']);
    });

    it('toutes les étapes passées (END) : après la dernière', () => {
        expect(insertionPoint({ poiIds: ids, coordsOf, place: at(990), track, nextStep: END }).index).toBe(4);
    });

    it('une boucle : END ou son départ comme prochaine étape → avant l\'arrivée', () => {
        const loop = ['A', 'B', 'C', 'A'];
        const loopTrack = [at(0), at(600), at(600, 300), at(0)];
        const o = { poiIds: loop, coordsOf, place: at(300, 200), track: loopTrack };
        expect(insertionPoint({ ...o, nextStep: END }).index).toBe(3);
        expect(insertionPoint({ ...o, nextStep: 'A' }).index).toBe(3);
    });

    it('sans étape retenue : entre les deux étapes qui l\'entourent sur le tracé', () => {
        const r = insertionPoint({ poiIds: ids, coordsOf, place: at(450, 20), track });
        expect(r).toMatchObject({ index: 2, how: 'track', far: false });
        expect(r.distM).toBeCloseTo(20, 0);
    });

    it('une étape retenue disparue du circuit : le tracé décide', () => {
        expect(insertionPoint({ poiIds: ids, coordsOf, place: at(150), track, nextStep: 'Z' })).toMatchObject({ index: 1, how: 'track' });
    });

    it('jamais avant le départ ni après l\'arrivée d\'une boucle', () => {
        expect(insertionPoint({ poiIds: ids, coordsOf, place: at(-50), track }).index).toBe(1);
        const loop = ['A', 'B', 'C', 'A'];
        const loopTrack = [at(0), at(600), at(600, 300), at(0)];
        // Sur le retour de la boucle, après C : avant l'arrivée, pas après.
        expect(insertionPoint({ poiIds: loop, coordsOf, place: at(300, 150), track: loopTrack }).index).toBe(3);
    });

    it('à plus de 50 m du tracé : « far », il faudra retracer', () => {
        const r = insertionPoint({ poiIds: ids, coordsOf, place: at(450, 120), track, nextStep: 'C' });
        expect(r.far).toBe(true);
        expect(r.distM).toBeCloseTo(120, 0);
    });

    it('sans tracé : le moindre détour, sans distance', () => {
        const r = insertionPoint({ poiIds: ids, coordsOf, place: at(800, 30), track: null });
        expect(r).toMatchObject({ index: 3, how: 'detour', distM: null, far: false });
    });
});
