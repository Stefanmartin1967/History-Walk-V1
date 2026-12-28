// @vitest-environment jsdom

// compass.js — vers où le téléphone est tourné, et s'il marche (28/12/2026).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { headingFromAngles, createCompass, createMotion, askCompass } from '../src/compass.js';
import { gpsPuckIcon, setPuckWay } from '../src/gps-puck.js';

describe('headingFromAngles', () => {
    it('à plat : 360 moins alpha (norme W3C : vers l\'ouest, alpha vaut 90)', () => {
        expect(headingFromAngles(0, 0, 0)).toBeCloseTo(0, 6);
        expect(headingFromAngles(90, 0, 0)).toBeCloseTo(270, 6);
        expect(headingFromAngles(270, 0, 0)).toBeCloseTo(90, 6);
    });

    it('incliné, ou droit devant soi : le même cap', () => {
        for (const beta of [20, 45, 70, 89, 100]) expect(headingFromAngles(300, beta, 0)).toBeCloseTo(60, 6);
    });

    it('un peu penché de côté : le cap bouge peu', () => {
        const deg = headingFromAngles(300, 45, 10);
        expect(Math.abs(deg - 60)).toBeLessThan(10);
    });
});

describe('createCompass', () => {
    let compass;
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { compass?.stop(); vi.useRealTimers(); delete window.DeviceOrientationEvent; });
    const send = (props) => {
        vi.advanceTimersByTime(50);
        window.dispatchEvent(Object.assign(new Event('deviceorientation'), props));
    };
    const android = (alpha) => send({ absolute: true, alpha, beta: 30, gamma: 0 });

    it('suit la main, en passant par le nord', () => {
        const onChange = vi.fn();
        compass = createCompass(onChange);
        expect(compass.reading).toBeNull();
        android(10); // cap 350
        expect(compass.reading.deg).toBeCloseTo(350, 0);
        for (let i = 0; i < 60; i++) android(350); // cap 10
        expect(compass.reading.deg).toBeCloseTo(10, 0);
        expect(onChange).toHaveBeenCalled();
        compass.stop();
        onChange.mockClear();
        android(100);
        expect(onChange).not.toHaveBeenCalled();
    });

    it('le faisceau s\'élargit quand elle tremble, puis s\'en va', () => {
        compass = createCompass(() => {});
        for (let i = 0; i < 60; i++) android(90);
        const calm = compass.reading.half;
        for (let i = 0; i < 80; i++) android(90 + (i % 2 ? 20 : -20));
        expect(compass.reading.half).toBeGreaterThan(calm + 10);
        for (let i = 0; i < 80; i++) android(90 + (i % 2 ? 70 : -70));
        expect(compass.reading).toBeNull();
    });

    it('sans nord connu, ou précision invalide sur iPhone : rien', () => {
        compass = createCompass(() => {});
        send({ absolute: false, alpha: 10, beta: 0, gamma: 0 });
        expect(compass.reading).toBeNull();
        send({ webkitCompassHeading: 80, webkitCompassAccuracy: 15 });
        expect(compass.reading.deg).toBeCloseTo(80, 0);
        send({ webkitCompassHeading: 80, webkitCompassAccuracy: -1 });
        expect(compass.reading).toBeNull();
    });

    it('iPhone : l\'autorisation refusée ne casse rien ; ailleurs, rien n\'est demandé', async () => {
        expect(() => askCompass()).not.toThrow();
        const requestPermission = vi.fn(() => Promise.reject(new Error('refusée')));
        window.DeviceOrientationEvent = { requestPermission };
        askCompass();
        await Promise.resolve();
        expect(requestPermission).toHaveBeenCalledTimes(1);
    });
});

describe('createMotion', () => {
    const at = (m) => [50.41 + m / 110540, 4.44];

    it('marche, puis arrêt ; sans nouvelle position, arrêté', () => {
        const motion = createMotion();
        expect(motion.walking(0)).toBe(false);
        for (let s = 0; s <= 10; s++) motion.update(at(s * 1.3), s * 1000);
        expect(motion.walking(10000)).toBe(true);
        expect(motion.walking(16000)).toBe(false);
        for (let s = 11; s <= 20; s++) motion.update(at(13 + (s % 2) * 2), s * 1000);
        expect(motion.walking(20000)).toBe(false);
    });
});

describe('setPuckWay', () => {
    it('faisceau, flèche ou rien ; tourne au plus court', () => {
        const el = document.createElement('div');
        el.innerHTML = gpsPuckIcon().options.html;
        const puck = el.firstChild;
        setPuckWay(el, { kind: 'beam', deg: 350, half: 30 });
        expect(puck.classList.contains('has-beam')).toBe(true);
        expect(puck.style.getPropertyValue('--way')).toBe('-10deg');
        setPuckWay(el, { kind: 'walk', deg: 10 });
        expect(puck.classList.contains('has-beam')).toBe(false);
        expect(puck.classList.contains('has-way')).toBe(true);
        expect(puck.style.getPropertyValue('--way')).toBe('10deg');
        setPuckWay(el, null);
        expect(puck.classList.contains('has-way')).toBe(false);
        expect(() => setPuckWay(null, null)).not.toThrow();
    });
});
