// walk-odometer.js — les mètres vraiment marchés, détours compris.
import { describe, it, expect } from 'vitest';
import { createOdometer } from '../src/walk-odometer.js';

const LAT = 50.45, M_LAT = 1 / 110540;
const north = (m, east = 0) => [LAT + m * M_LAT, 4.48 + east / (111320 * Math.cos(LAT * Math.PI / 180))];

// Marche tout droit de `a` à `b` mètres, un point par seconde à 1,25 m/s.
function walk(o, clock, a, b, opts = () => ({})) {
    const way = Math.sign(b - a) * 1.25;
    for (let m = a; way > 0 ? m <= b : m >= b; m += way) o.update(north(m), clock.t += 1000, opts(m));
}

describe('createOdometer', () => {
    it('compte hors du tracé, et l\'aller comme le retour', () => {
        const o = createOdometer(), clock = { t: 0 };
        walk(o, clock, 0, 500);
        expect(o.total).toBeGreaterThan(480);
        expect(o.total).toBeLessThanOrEqual(501);
        walk(o, clock, 500, 0);
        expect(o.total).toBeGreaterThan(960);
        expect(o.total).toBeLessThanOrEqual(1001);
    });

    it('à l\'arrêt, un GPS qui flotte de quelques mètres n\'ajoute rien', () => {
        const o = createOdometer();
        for (let i = 0; i < 600; i++) o.update(north(5 * Math.sin(i), 5 * Math.cos(i * 1.7)), i * 1000, { accuracy: 5 });
        expect(o.total).toBe(0);
    });

    it('un signal imprécis demande un pas plus grand', () => {
        const o = createOdometer();
        o.update(north(0), 0, { accuracy: 14 });
        o.update(north(30), 20000, { accuracy: 14 });
        expect(o.total).toBe(0);
        o.update(north(38), 26000, { accuracy: 14 });
        expect(o.total).toBeCloseTo(38, 0);
    });

    it('sur le tracé, compte le long de lui : les zigzags s\'effacent', () => {
        const o = createOdometer();
        let i = 0;
        for (let m = 0; m <= 600; m += 15) o.update(north(m, i++ % 2 ? 9 : -9), i * 12000, { along: m });
        expect(o.total).toBeCloseTo(600, 0);
    });

    it('écran éteint sur le tracé : le chemin entre les deux points, pas la ligne droite', () => {
        const o = createOdometer();
        o.update(north(0), 0, { along: 1000 });
        o.update(north(100), 400000, { along: 1450 });
        expect(o.total).toBeCloseTo(450, 0);
    });

    it('une place sur le tracé qui saute sans raison ne compte pas', () => {
        const o = createOdometer();
        o.update(north(0), 0, { along: 0 });
        o.update(north(20), 15000, { along: 4000 });
        expect(o.total).toBeCloseTo(20, 0);
    });

    it('une position qui saute, ou un trajet en voiture, ne compte pas', () => {
        const o = createOdometer();
        o.update(north(0), 0);
        o.update(north(300), 2000);
        o.update(north(0), 4000);
        expect(o.total).toBe(0);
        o.update(north(20), 20000);
        expect(o.total).toBeCloseTo(20, 0);
    });

    it('la même position relue ne cache pas un long silence', () => {
        const o = createOdometer();
        o.update(north(0), 0, { along: 0 });
        o.update(north(0), 299000, { along: 0 });
        o.update(north(100), 300000, { along: 400 });
        expect(o.total).toBeCloseTo(400, 0);
    });
});
