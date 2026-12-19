// @vitest-environment jsdom

// L'alarme hors du tracé (off-track-alarm.js) : un son et une vibration quand
// « Hors du tracé » apparaît, puis un rappel tant qu'on reste dehors (décidé
// par Stefan le 18/12/2026, après l'essai de la Belle-Motte).

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
    createOffTrackAlarm, playAlarm, unlockAlarmSound, ALARM_EVERY_MS, ALARM_MIN_GAP_MS,
} from '../src/off-track-alarm.js';

describe('createOffTrackAlarm : quand sonner', () => {
    let ring;
    let alarm;
    beforeEach(() => {
        vi.useFakeTimers();
        ring = vi.fn();
        alarm = createOffTrackAlarm({ ring });
    });
    afterEach(() => { alarm.stop(); vi.useRealTimers(); });

    it('sonne en sortant du tracé, une fois, pas à chaque position', () => {
        alarm.set(false);
        expect(ring).not.toHaveBeenCalled();
        alarm.set(true);
        alarm.set(true);
        alarm.set(true);
        expect(ring).toHaveBeenCalledTimes(1);
    });

    it('le rappel, toutes les 30 s tant qu\'on reste dehors ; plus rien une fois revenu', () => {
        alarm.set(true);
        vi.advanceTimersByTime(ALARM_EVERY_MS - 1);
        expect(ring).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(1);
        expect(ring).toHaveBeenCalledTimes(2);
        vi.advanceTimersByTime(ALARM_EVERY_MS);
        expect(ring).toHaveBeenCalledTimes(3);
        alarm.set(false);
        vi.advanceTimersByTime(ALARM_EVERY_MS * 3);
        expect(ring).toHaveBeenCalledTimes(3);
    });

    it('ressorti du tracé peu après : pas de nouvelle alarme tout de suite, le rappel suit', () => {
        alarm.set(true);
        vi.advanceTimersByTime(3000);
        alarm.set(false);
        alarm.set(true); // la position hésite au bord des 50 m
        expect(ring).toHaveBeenCalledTimes(1);
        vi.advanceTimersByTime(ALARM_EVERY_MS);
        expect(ring).toHaveBeenCalledTimes(2);
        alarm.set(false);
        vi.advanceTimersByTime(ALARM_MIN_GAP_MS);
        alarm.set(true);
        expect(ring).toHaveBeenCalledTimes(3);
    });

    it('le son coupé : plus de rappel jusqu\'au retour sur le tracé', () => {
        alarm.set(true);
        alarm.mute();
        expect(alarm.muted).toBe(true);
        vi.advanceTimersByTime(ALARM_EVERY_MS * 3);
        expect(ring).toHaveBeenCalledTimes(1);
        alarm.set(false);
        expect(alarm.muted).toBe(false);
        vi.advanceTimersByTime(ALARM_MIN_GAP_MS);
        alarm.set(true);
        expect(ring).toHaveBeenCalledTimes(2);
    });

    it('couper le son sur le tracé ne fait rien', () => {
        alarm.mute();
        expect(alarm.muted).toBe(false);
    });

    it('stop : plus de rappel', () => {
        alarm.set(true);
        alarm.stop();
        vi.advanceTimersByTime(ALARM_EVERY_MS * 2);
        expect(ring).toHaveBeenCalledTimes(1);
    });
});

describe('playAlarm et unlockAlarmSound', () => {
    afterEach(() => {
        delete window.AudioContext;
        delete navigator.vibrate;
    });

    it('vibre ; sans son possible, rien ne casse', () => {
        navigator.vibrate = vi.fn();
        unlockAlarmSound(); // pas d'AudioContext dans jsdom
        expect(() => playAlarm()).not.toThrow();
        expect(navigator.vibrate).toHaveBeenCalledWith([400, 150, 400, 150, 400]);
    });

    it('le son : six bips aigus, ouverts dans le geste du suivi', () => {
        const oscs = [];
        const param = () => ({ value: 0, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() });
        const node = () => ({ connect: vi.fn(), gain: param() });
        class FakeContext {
            constructor() { this.state = 'suspended'; this.currentTime = 0; this.destination = {}; }
            resume() { this.state = 'running'; return Promise.resolve(); }
            createBuffer() { return {}; }
            createBufferSource() { return { connect: vi.fn(), start: vi.fn() }; }
            createGain() { return node(); }
            createOscillator() {
                const o = { connect: vi.fn(), start: vi.fn(), stop: vi.fn(), frequency: { value: 0 }, type: '' };
                oscs.push(o);
                return o;
            }
        }
        window.AudioContext = FakeContext;
        unlockAlarmSound();
        playAlarm();
        expect(oscs).toHaveLength(6);
        expect(oscs.map(o => o.frequency.value)).toEqual([2000, 2600, 2000, 2600, 2000, 2600]);
        expect(oscs.every(o => o.type === 'square' && o.start.mock.calls.length === 1)).toBe(true);
    });
});
