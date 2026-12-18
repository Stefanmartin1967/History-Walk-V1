// @vitest-environment jsdom

import { describe, it, expect } from 'vitest';
import { directionsUrl, directionsPlatform } from '../src/directions.js';

// « Itinéraire » vers le départ d'un circuit (essai de la Belle-Motte, 18/12/2026).
describe('directions', () => {
    it('Android : un lien geo:, qui laisse choisir l’appli, avec le nom du circuit', () => {
        expect(directionsUrl(50.402769, 4.600413, 'Boucle (Aiseau)', 'android'))
            .toBe('geo:50.402769,4.600413?q=50.402769,4.600413(Boucle%20%28Aiseau%29)');
        expect(directionsUrl(50.4, 4.6, '', 'android')).toBe('geo:50.400000,4.600000?q=50.400000,4.600000');
    });

    it('iPhone : Plans d’Apple en itinéraire ; ailleurs, Google Maps', () => {
        expect(directionsUrl(50.4, 4.6, 'x', 'ios')).toBe('https://maps.apple.com/?daddr=50.400000,4.600000&dirflg=d');
        expect(directionsUrl(50.4, 4.6, 'x', 'other'))
            .toBe('https://www.google.com/maps/dir/?api=1&destination=50.400000,4.600000&travelmode=driving');
    });

    it('reconnaît le téléphone', () => {
        const android = { userAgent: 'Mozilla/5.0 (Linux; Android 15; SM-S931B) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36', maxTouchPoints: 5, platform: 'Linux armv8l' };
        const iphone = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1', maxTouchPoints: 5, platform: 'iPhone' };
        const pc = { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36', maxTouchPoints: 0, platform: 'Win32' };
        expect(directionsPlatform(android)).toBe('android');
        expect(directionsPlatform(iphone)).toBe('ios');
        expect(directionsPlatform(pc)).toBe('other');
    });
});
