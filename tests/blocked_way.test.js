// blocked-way.js — « Passage bloqué » pendant le suivi (27/12/2026) : où poser
// la zone à éviter, et quel lieu viser.

import { describe, it, expect } from 'vitest';
import { blockAhead, isKnownBlock, detourTargets, zonesToAvoid, locateOnDetour, pointAt, BLOCK_RADIUS_M } from '../src/blocked-way.js';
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
    it('où l\'on est, et à quelle distance de lui', () => {
        const at = locateOnDetour(north(120), [north(0), north(400)]);
        expect(at.along).toBeCloseTo(120, 0);
        expect(at.distM).toBeLessThan(1);
        expect(locateOnDetour(north(0), null)).toBeNull();
    });
    it('pointAt : borné au tracé', () => {
        const prep = prepareTrack(TRACK);
        expect(pointAt(prep, -5)).toEqual(TRACK[0]);
        expect(pointAt(prep, 99999)).toEqual(TRACK[3]);
    });
});
