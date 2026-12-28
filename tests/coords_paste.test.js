// Coller des coordonnées pour placer un lieu (Stefan, 28/12/2026).
import { describe, it, expect } from 'vitest';
import { parseCoords, readPastedCoords } from '../src/coords-paste.js';

describe('parseCoords', () => {
    it.each([
        ['33.818887, 10.789256'], ['33.818887,10.789256'], ['33.818887; 10.789256'], ['33.818887 10.789256'],
        ['  (33.818887, 10.789256) '], ['33,818887 ; 10,789256'], ['33,818887, 10,789256'], ['33,818887 10,789256'],
    ])('lit « %s »', (text) => expect(parseCoords(text)).toEqual({ lat: 33.818887, lng: 10.789256 }));

    it('lit les degrés de Maps, et le sud ou l\'ouest', () => {
        const p = parseCoords('33°49\'08.0"N 10°47\'21.3"E');
        expect(p.lat).toBeCloseTo(33.818889, 5);
        expect(p.lng).toBeCloseTo(10.789250, 5);
        expect(parseCoords('33°49\'08.0"S 10°47\'21.3"W').lat).toBeCloseTo(-33.818889, 5);
        expect(parseCoords('-33.5, -10.5')).toEqual({ lat: -33.5, lng: -10.5 });
    });

    it.each([[''], ['Houmt Souk'], ['33.818887'], ['33.8, '], ['33, 10'], ['95.1, 10.7'], ['33.81, 10.78, 5.1'], [null]])(
        'refuse « %s »', (text) => expect(parseCoords(text)).toBeNull());
});

describe('readPastedCoords', () => {
    const from = { lat: 33.818887, lng: 10.789256 };
    it('dit de combien le lieu se déplace', () => {
        const r = readPastedCoords('33.819607, 10.789256', from);
        expect(r.coords).toEqual({ lat: 33.819607, lng: 10.789256 });
        expect(r.message).toBe('Le lieu se déplace de 80 m.');
        expect(readPastedCoords('33.838887, 10.789256', from).message).toContain('2,2 km');
    });
    it('refuse trop loin, et reconnaît une inversion', () => {
        expect(readPastedCoords('50.41, 4.44', from)).toMatchObject({ coords: null, message: expect.stringContaining('10 km au plus') });
        expect(readPastedCoords('10.789256, 33.818887', from)).toMatchObject({ coords: null, message: expect.stringContaining('inversées') });
    });
});
