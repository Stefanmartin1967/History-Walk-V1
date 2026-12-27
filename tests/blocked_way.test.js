// blocked-way.js — « Passage bloqué » pendant le suivi (27/12/2026) : où poser
// la zone à éviter, et quel lieu viser.

import { describe, it, expect } from 'vitest';
import { blockAhead, isKnownBlock, detourTargets, zonesToAvoid, createDetourWalk, pointAt, BLOCK_RADIUS_M } from '../src/blocked-way.js';
import { createWalkTracker, prepareTrack, metersBetween } from '../src/walk-progress.js';

const M = 1 / 110540; // un mètre de latitude
const north = (m) => [50 + m * M, 4.5];
const TRACK = [north(0), north(500), north(1000), north(2000)];
const PLACES = [north(0), north(600), north(1200), north(2000)];

function walkedTo(m) {
    const t = createWalkTracker(TRACK, PLACES, { guideToStart: true });
    for (let x = 0; x <= m; x += 20) t.update(north(x));
    return t;
}

describe('la zone à éviter', () => {
    const prep = prepareTrack(TRACK);
    it('devant la position, qui reste dehors', () => {
        const b = blockAhead(north(300), prep, 300);
        expect(b.along).toBe(340);
        expect(metersBetween(north(300), b.point)).toBeGreaterThan(BLOCK_RADIUS_M + 5);
    });
    it('un tracé qui revient sur soi : la zone est posée plus loin', () => {
        const hairpin = prepareTrack([north(0), north(20), north(0), north(-200)]);
        const b = blockAhead(north(0), hairpin, 0);
        expect(metersBetween(north(0), b.point)).toBeGreaterThanOrEqual(35);
    });
    it('rien au bout du tracé', () => {
        expect(blockAhead(north(1990), prep, 1990)).toBeNull();
    });
    it('le même endroit signalé deux fois', () => {
        expect(isKnownBlock([north(340)], north(350))).toBe(true);
        expect(isKnownBlock([north(340)], north(400))).toBe(false);
    });
    it('une zone qui contient la position n\'est pas envoyée', () => {
        expect(zonesToAvoid(north(0), [north(10), north(100)])).toEqual([
            { lat: north(100)[0], lng: 4.5, radius: BLOCK_RADIUS_M },
        ]);
    });
});

describe('le lieu visé', () => {
    it('le prochain après l\'endroit bloqué, puis les suivants', () => {
        const list = detourTargets(walkedTo(300).course(), 340, [north(340)]);
        expect(list.map((t) => t.index)).toEqual([1, 2, 3]);
        expect(metersBetween(list[0].point, north(600))).toBeLessThan(1);
    });
    it('pas un lieu dans la zone bloquée', () => {
        const list = detourTargets(walkedTo(540).course(), 580, [north(580)]);
        expect(list.map((t) => t.index)).toEqual([2, 3]);
    });
    it('l\'arrivée, quand le dernier lieu est avant le bout du tracé', () => {
        const t = createWalkTracker(TRACK, PLACES.slice(0, 2));
        t.update(north(700));
        const list = detourTargets(t.course(), 740, []);
        expect(list).toHaveLength(1);
        expect(list[0].index).toBeNull();
        expect(list[0].along).toBeCloseTo(2000, 0);
    });
    it('une boucle commencée ailleurs garde les numéros du circuit', () => {
        const side = (n, e) => [50 + n * M, 4.5 + e / (111320 * Math.cos(50 * Math.PI / 180))];
        const loop = [side(0, 0), side(500, 0), side(500, 500), side(0, 500), side(0, 0)];
        const t = createWalkTracker(loop, [side(0, 0), side(500, 250), side(250, 500), side(0, 0)], { guideToStart: true });
        t.update(side(500, 400));
        expect(t.startHere()).toBe(true);
        t.update(side(500, 400));
        expect(detourTargets(t.course(), 50, []).map((x) => x.index)).toEqual([2, 0, 1, null]);
    });
});

describe('sur le détour', () => {
    // Le circuit monte au nord ; bloqué à 340 m, le détour passe 200 m à l'est
    // et revient au lieu visé, à 1000 m, par le circuit depuis 800 m.
    const p = (n, e = 0) => [50 + n * M, 4.5 + e / (111320 * Math.cos(50 * Math.PI / 180))];
    const target = { index: 1, along: 1000, point: p(1000) };
    const walk = () => createDetourWalk([p(300), p(300, 200), p(800, 200), p(800), p(1000)], prepareTrack(TRACK), 340, target);
    it('dessus : ce qu\'il reste, ni alarme ni retour', () => {
        const w = walk();
        expect(w.update(p(300)).left).toBeCloseTo(1100, -1);
        const s = w.update(p(500, 200));
        expect(s).toMatchObject({ off: false, back: null });
        expect(s.left).toBeCloseTo(700, -1);
    });
    it('quitté : dit la distance et la direction du détour', () => {
        const w = walk();
        w.update(p(500, 200));
        const s = w.update(p(500, 280));
        expect(s.off).toBe(true);
        expect(s.offM).toBeCloseTo(80, 0);
        expect(s.direction).toBe('l\'ouest');
        expect(w.update(p(500, 240)).off).toBe(true); // encore trop loin
        expect(w.update(p(500, 230)).off).toBe(false);
    });
    it('le circuit rejoint : après 30 m le long de lui, pas en le touchant', () => {
        const w = walk();
        w.update(p(800, 100));
        expect(w.update(p(800)).back).toBeNull();
        expect(w.update(p(815)).back).toBeNull();
        expect(w.update(p(835)).back).toBeCloseTo(835, 0);
    });
    it('traversé : le détour continue', () => {
        const w = walk();
        [40, 20, 0, -20, -40].forEach((e) => expect(w.update(p(700, e)).back).toBeNull());
    });
    it('rejoint ailleurs que par le détour : pas d\'alarme sur le circuit', () => {
        const w = walk();
        expect(w.update(p(600)).off).toBe(false);
        expect(w.update(p(640)).back).toBeCloseTo(640, 0);
    });
    it('avant l\'endroit bloqué, le circuit ne compte pas', () => {
        const w = walk();
        [100, 140, 180, 220].forEach((n) => expect(w.update(p(n)).back).toBeNull());
        expect(w.update(p(200)).off).toBe(true);
    });
    it('le lieu visé atteint', () => {
        expect(walk().update(p(985, 10)).back).toBe(1000);
    });
    it('un circuit qui reprend plus loin : les lieux d\'avant sont passés', () => {
        const t = walkedTo(300);
        t.resumeAt(835);
        const s = t.update(p(835));
        expect(s.off).toBe(false);
        expect(s.next.index).toBe(2);
        expect(s.next.inM).toBeCloseTo(365, 0);
    });
    it('sans tracé, rien', () => {
        expect(createDetourWalk(null, prepareTrack(TRACK), 340, target)).toBeNull();
    });
    it('pointAt : borné au tracé', () => {
        const prep = prepareTrack(TRACK);
        expect(pointAt(prep, -5)).toEqual(TRACK[0]);
        expect(pointAt(prep, 99999)).toEqual(TRACK[3]);
    });
});
