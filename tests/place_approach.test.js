// place-approach.js — l'aperçu d'un lieu s'ouvre à son approche, pendant le
// suivi (idée de Stefan, validée le 27/12/2026).

import { describe, it, expect } from 'vitest';
import { createApproach } from '../src/place-approach.js';

// Un tracé plein nord ; at(m, côté) : un point à m mètres, décalé vers l'est.
const at = (m, side = 0) => [50 + m / 110540, 4 + side / (111320 * Math.cos(50 * Math.PI / 180))];
const TRACK = [at(0), at(1000)];
const place = (id, m, side = 0) => ({ id, points: [at(m, side)] });

describe('createApproach', () => {
    it('ouvre à 30 m, une seule fois, et referme à 60 m', () => {
        const a = createApproach([place('A', 200)], TRACK);
        expect(a.update(at(165), false)).toBeNull();
        expect(a.update(at(172), false)).toEqual({ open: 'A' });
        expect(a.update(at(200), false)).toBeNull();
        expect(a.update(at(255), false)).toBeNull();
        expect(a.update(at(265), false)).toEqual({ close: true });
        expect(a.update(at(200), false)).toBeNull();
    });

    it('en silence, le lieu attend ; l\'aperçu ouvert se referme quand même', () => {
        const a = createApproach([place('A', 200), place('B', 300)], TRACK);
        expect(a.update(at(200), true)).toBeNull();
        expect(a.update(at(205), false)).toEqual({ open: 'A' });
        expect(a.update(at(290), true)).toEqual({ close: true });
        expect(a.update(at(295), false)).toEqual({ open: 'B' });
    });

    it('deux lieux voisins : le second quand on en est plus près, ou le premier fermé', () => {
        const a = createApproach([place('A', 200), place('B', 220)], TRACK);
        expect(a.update(at(195), false)).toEqual({ open: 'A' });
        expect(a.update(at(211), false)).toBeNull(); // plus près de B, mais de peu
        expect(a.update(at(214), false)).toEqual({ open: 'B' });
        expect(a.update(at(200), false)).toBeNull();
        const b = createApproach([place('A', 200), place('B', 220)], TRACK);
        b.update(at(195), false);
        b.release();
        expect(b.update(at(196), false)).toEqual({ open: 'B' });
    });

    it('un lieu à l\'écart s\'annonce au plus près sur le tracé ; trop loin, jamais', () => {
        const a = createApproach([place('A', 200, 84), place('Loin', 500, 400)], TRACK);
        expect(a.update(at(160), false)).toBeNull();
        expect(a.update(at(175), false)).toEqual({ open: 'A' });
        a.release();
        expect(a.update(at(500), false)).toBeNull();
    });

    it('ouvert à la main, il ne vient plus tout seul ; gardé, il ne se ferme plus', () => {
        const a = createApproach([place('A', 200), place('B', 400)], TRACK);
        a.see('A');
        expect(a.update(at(200), false)).toBeNull();
        expect(a.update(at(400), false)).toEqual({ open: 'B' });
        a.release();
        expect(a.update(at(600), false)).toBeNull();
    });
});
