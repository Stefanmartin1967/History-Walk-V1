import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mesure d'audience anonyme (GoatCounter, 29/11/2026) : une visite par
// ouverture, jamais pour l'admin, hors ligne, en local ou pour un robot ;
// seulement la destination, jamais l'adresse complète de la page.

const h = vi.hoisted(() => ({ state: { isAdmin: false }, mapId: 'djerba' }));
vi.mock('../src/state.js', () => ({ state: h.state, getActiveMapId: () => h.mapId }));

import { countVisit, skipReason, buildCountUrl, _resetCounted, GOATCOUNTER_ENDPOINT } from '../src/audience.js';

function env(over = {}) {
    const sendBeacon = vi.fn(() => true);
    return {
        navigator: { sendBeacon, onLine: true, webdriver: false, ...(over.navigator || {}) },
        document: { visibilityState: 'visible', referrer: 'https://l.facebook.com/', ...(over.document || {}) },
        location: { hostname: 'heripia.com', origin: 'https://heripia.com', ...(over.location || {}) },
        screen: { width: 412 },
        sendBeacon,
    };
}

describe('audience (GoatCounter)', () => {
    beforeEach(() => { _resetCounted(); h.state.isAdmin = false; h.mapId = 'djerba'; });

    it('visiteur en ligne : une visite /djerba, provenance et largeur, une seule fois', () => {
        const e = env();
        expect(countVisit(e)).toBe(true);
        expect(countVisit(e)).toBe(false);
        expect(e.sendBeacon).toHaveBeenCalledTimes(1);
        const url = new URL(e.sendBeacon.mock.calls[0][0]);
        expect(url.origin + url.pathname).toBe(GOATCOUNTER_ENDPOINT);
        expect(url.searchParams.get('p')).toBe('/djerba');
        expect(url.searchParams.get('r')).toBe('https://l.facebook.com/');
        expect(url.searchParams.get('s')).toBe('412');
        expect(url.searchParams.get('q')).toBeNull();
    });

    it("jamais pour l'admin, hors ligne, en local, pour un robot", () => {
        h.state.isAdmin = true;
        expect(skipReason(env())).toBe('admin');
        h.state.isAdmin = false;
        expect(skipReason(env({ navigator: { onLine: false } }))).toBe('offline');
        expect(skipReason(env({ location: { hostname: 'localhost', origin: 'http://localhost:5173' } }))).toBe('local');
        expect(skipReason(env({ navigator: { webdriver: true } }))).toBe('robot');
        const e = env({ navigator: { onLine: false } });
        expect(countVisit(e)).toBe(false);
        expect(e.sendBeacon).not.toHaveBeenCalled();
    });

    it("n'envoie pas l'adresse de la page (un ?import= peut nommer un circuit perso) ni le site lui-même comme provenance", () => {
        const url = new URL(buildCountUrl(env({ document: { referrer: 'https://heripia.com/?import=1,2&name=Mon%20circuit' } })));
        expect(url.searchParams.get('r')).toBeNull();
        expect(url.toString()).not.toContain('import');
    });

    it('un bloqueur qui fait échouer l\'envoi ne casse rien', () => {
        const e = env();
        e.navigator.sendBeacon = vi.fn(() => { throw new Error('blocked'); });
        expect(() => countVisit(e)).not.toThrow();
    });
});
