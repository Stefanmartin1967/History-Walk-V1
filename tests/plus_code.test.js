// @vitest-environment jsdom
// Les codes de Google Maps (Stefan, 28/12/2026) : « F86H+JW Courcelles ».
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { readPlusCode } from '../src/plus-code.js';
import { readPastedCoords } from '../src/coords-paste.js';
import { setZonesData } from '../src/zones.js';
import { calculateDistance } from '../src/utils.js';

const zones = (dest) => JSON.parse(readFileSync(`public/${dest}-zones.geojson`, 'utf8'));
const WALLONIE = zones('charleroi');
const DJERBA = zones('djerba');
// Le point de Stefan, copié de Google Maps des deux façons.
const POINT = { lat: 50.461610401519295, lng: 4.32985425595772 };
const BASTOGNE = { lat: 50.0, lng: 5.72 };
const off = (p, q = POINT) => calculateDistance(p.lat, p.lng, q.lat, q.lng);

describe('readPlusCode', () => {
    beforeEach(() => setZonesData(WALLONIE));

    it.each(['F86H+JW Courcelles', 'f86h+jw courcelles', 'F86H+JW Trazegnies', 'F86H+JW, 6180 Courcelles, Belgique', '9F26F86H+JW'])(
        'lit « %s », d\'où qu\'on regarde', (text) => {
            const p = readPlusCode(text, BASTOGNE);
            expect(off(p)).toBeLessThan(9);
            expect(p.guessed).toBe(false);
        });

    it('ville inconnue ou absente : au plus près, et il le dit', () => {
        expect(readPlusCode('F86H+JW Trifouillis', BASTOGNE)).toMatchObject({ guessed: true, town: 'Trifouillis' });
        expect(off(readPlusCode('F86H+JW', BASTOGNE))).toBeGreaterThan(60000);
        expect(off(readPlusCode('F86H+JW', { lat: 50.4, lng: 4.4 }))).toBeLessThan(9);
        expect(readPlusCode('F86H+JW', null)).toBeNull();
    });

    it('les repères publiés de Google : 10 et 11 signes, sud et ouest', () => {
        const near = (code, lat, lng) => { const p = readPlusCode(code, null); expect(p.lat).toBeCloseTo(lat, 5); expect(p.lng).toBeCloseTo(lng, 5); };
        near('7FG49QCJ+2V', 20.3700625, 2.7821875);
        near('7FG49QCJ+2VX', 20.3701125, 2.782234375);
        near('4VCPPQGP+Q9', -41.2730625, 174.7859375);
    });

    it('à Djerba, aucun doute, même vue de loin', () => {
        setZonesData(DJERBA);
        const p = readPlusCode('RQ9Q+GP Djerba', { lat: 36, lng: 8 });
        expect(p.guessed).toBe(false);
        expect(p.lat).toBeGreaterThan(33.5); expect(p.lat).toBeLessThan(34.1);
        expect(p.lng).toBeGreaterThan(10.5); expect(p.lng).toBeLessThan(11.2);
    });

    it.each([[''], ['Courcelles'], ['F86H'], ['F86+JW'], ['AB1L+JW Courcelles'], ['XXXXF86H+JW'], [null]])(
        'refuse « %s »', (text) => expect(readPlusCode(text, BASTOGNE)).toBeNull());
});

describe('dans l\'éditeur', () => {
    it('un code déplace le lieu, à 9 m près ; trop loin, il est refusé', () => {
        setZonesData(WALLONIE);
        const from = { lat: 50.4620, lng: 4.3298 };
        const r = readPastedCoords('F86H+JW Courcelles', from);
        expect(off(r.coords)).toBeLessThan(9);
        expect(r.message).toMatch(/Le lieu se déplace de \d+ m\. Un code de Google Maps est précis à 9 m près\./);
        expect(readPastedCoords('F86H+JW Bastogne', from).message).toContain('10 km au plus');
    });
});
