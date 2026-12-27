// walk-course.js — le sens de la marche, pour la carte qui tourne pendant le
// suivi (demande de Stefan, 27/12/2026).

import { describe, it, expect } from 'vitest';
import { bearing, turnBetween, trackBearing, createWalkCourse } from '../src/walk-course.js';
import { prepareTrack, locateOnTrack } from '../src/walk-progress.js';

const LAT = 50.45;
const K = 111320 * Math.cos(LAT * Math.PI / 180);
const at = (north, east = 0) => [LAT + north / 110540, 4.5 + east / K];

describe('les angles', () => {
    it('le cap, et l\'écart par le plus court', () => {
        expect(bearing(at(0), at(100))).toBeCloseTo(0, 1);
        expect(bearing(at(0), at(0, 100))).toBeCloseTo(90, 1);
        expect(bearing(at(0), at(0, -100))).toBeCloseTo(270, 1);
        expect(turnBetween(350, 10)).toBe(20);
        expect(turnBetween(10, 350)).toBe(-20);
        expect(turnBetween(-370, 0)).toBe(10);
    });
});

describe('createWalkCourse', () => {
    // 200 m vers le nord, puis 200 m vers l'est.
    const prep = prepareTrack([at(0), at(200), at(200, 200)]);
    const on = (ll) => ({ prep, along: locateOnTrack(ll, prep).along });

    it('sur le tracé : son sens tout de suite, puis le virage', () => {
        const c = createWalkCourse();
        expect(c.update(at(5), on(at(5)))).toBeCloseTo(0, 0);
        expect(c.update(at(200, 60), on(at(200, 60)))).toBeCloseTo(90, 0);
        expect(trackBearing(prep, 400)).toBeCloseTo(90, 0); // au bout du tracé
    });

    it('une position imprécise ne fait pas tourner la carte', () => {
        const c = createWalkCourse();
        const wobble = [0, 6, -5, 7, -6, 3, -7];
        for (let m = 5; m < 160; m += 3) {
            const ll = at(m + wobble[m % 7], wobble[(m * 3) % 7]);
            expect(c.update(ll, on(ll))).toBeCloseTo(0, 0);
        }
    });

    it('à contresens du tracé : l\'inverse, après quelques positions', () => {
        const c = createWalkCourse();
        for (let m = 150; m > 60; m -= 3) c.update(at(m), on(at(m)));
        expect(c.deg).toBeCloseTo(180, 0);
        for (let m = 60; m < 150; m += 3) c.update(at(m), on(at(m)));
        expect(c.deg).toBeCloseTo(0, 0);
    });

    it('ailleurs : les derniers mètres ; rien avant 20 m, rien à l\'arrêt', () => {
        const c = createWalkCourse();
        expect(c.update(at(0, 500))).toBeNull();
        expect(c.update(at(0, 510))).toBeNull();
        c.update(at(0, 522));
        expect(c.deg).toBeCloseTo(90, 0);
        for (let i = 0; i < 10; i++) c.update(at(i % 2, 522 + (i % 3)));
        expect(c.deg).toBeCloseTo(90, 0);
    });

    it('une position qui saute au loin ne donne pas de sens', () => {
        const c = createWalkCourse();
        c.update(at(0));
        expect(c.update(at(5000))).toBeNull();
    });
});
