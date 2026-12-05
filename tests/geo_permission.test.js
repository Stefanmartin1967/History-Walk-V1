// @vitest-environment jsdom

import { describe, it, expect, vi, afterEach } from 'vitest';

// Position indisponible ou introuvable (audit avant publication, tests S25 des
// 24-26/11/2026, écrans 68-70) : textes communs, vouvoiement, jamais le message
// brut du navigateur. Code 1 = refus OU localisation du téléphone coupée,
// indiscernables : on nomme les deux réglages.

const h = vi.hoisted(() => ({ openHwModal: vi.fn() }));
vi.mock('../src/modal.js', () => ({ openHwModal: h.openHwModal }));
vi.mock('../src/install-pwa-banner.js', () => ({ isIOS: () => false }));

import {
    geoErrorTexts, geoErrorSentence, geoHelpSteps, isGeoBlocked, openGeoPermissionHelp, inAppGeoSentence,
} from '../src/geo-permission.js';

describe('geo-permission', () => {
    it('bloquée (code 1) ≠ introuvable (codes 2, 3)', () => {
        expect(isGeoBlocked({ code: 1 })).toBe(true);
        expect(isGeoBlocked({ code: 3 })).toBe(false);
        expect(geoErrorTexts({ code: 1, message: 'User denied Geolocation' })).toEqual({
            title: 'Position indisponible',
            text: "Vérifiez la localisation du téléphone et l'autorisation du navigateur.",
        });
        expect(geoErrorTexts({ code: 2 }).title).toBe('Position introuvable');
        expect(geoErrorTexts(null).title).toBe('Position introuvable');
    });

    it('phrase de toast, sans message du navigateur', () => {
        expect(geoErrorSentence({ code: 1, message: 'User denied Geolocation' }))
            .toBe("Position indisponible : vérifiez la localisation du téléphone et l'autorisation du navigateur.");
        expect(geoErrorSentence({ code: 3 }, ', ou choisissez un lieu'))
            .toBe('Position introuvable : vérifiez que la localisation du téléphone est activée, ou choisissez un lieu.');
    });

    it('aide en deux volets (Android : volet du haut, puis chemin Brave), au vouvoiement', () => {
        const a = geoHelpSteps(false);
        expect(a.phone.join(' ')).toContain('Localisation');
        expect(a.browser.join(' ')).toContain('Paramètres des sites → Position');
        expect(a.browser.join(' ')).toContain('heripia.com');
        const i = geoHelpSteps(true);
        expect([...i.phone, ...i.browser].join(' ')).toContain('Service de localisation');
        for (const s of [...a.phone, ...a.browser, ...i.phone, ...i.browser]) {
            expect(s).not.toMatch(/\b(tu|ta|te|ton|tes)\b/);
        }
    });

    it('la fenêtre « Retrouver votre position » numérote les deux volets à la suite', () => {
        openGeoPermissionHelp();
        const { title, body } = h.openHwModal.mock.calls.at(-1)[0];
        expect(title).toBe('Retrouver votre position');
        expect(body).toContain('1 · La localisation du téléphone');
        expect(body).toContain("2 · L'autorisation du navigateur");
        const nums = [...body.matchAll(/ios-install-num">(\d+)</g)].map((m) => Number(m[1]));
        expect(nums).toEqual([1, 2, 3, 4, 5]);
    });
});

// Navigateur intégré d'une appli (décision de Stefan, 05/12/2026) : la position
// n'y arrive pas, quel que soit le code ; les réglages du téléphone n'y peuvent
// rien. Identifiants relevés sur appareil (tests d'inapp-spy).
const FACEBOOK_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.83 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/488.0.0.62.79;IABMV/1;]';
const INSTAGRAM_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Instagram 355.1.0.44.103 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 658190016)';

describe('geo-permission — navigateur intégré (Facebook, Messenger, Instagram)', () => {
    const setUa = (ua) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
    afterEach(() => { delete navigator.userAgent; });

    it('hors navigateur intégré : pas de phrase', () => {
        expect(inAppGeoSentence()).toBe('');
    });

    it('« Le navigateur de Facebook ne donne pas votre position », bloquée ou introuvable', () => {
        setUa(FACEBOOK_ANDROID);
        expect(inAppGeoSentence()).toBe('Le navigateur de Facebook ne donne pas votre position.');
        for (const err of [{ code: 1 }, { code: 2 }, { code: 3 }]) {
            expect(geoErrorTexts(err)).toEqual({
                title: 'Position indisponible',
                text: 'Le navigateur de Facebook ne donne pas votre position. Ouvrez Heripia dans votre navigateur : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe ».',
            });
        }
    });

    it("toast : la phrase, sans le détail du geste, et la suite de l'appelant", () => {
        setUa(FACEBOOK_ANDROID);
        expect(geoErrorSentence({ code: 1, message: 'User denied Geolocation' }))
            .toBe('Le navigateur de Facebook ne donne pas votre position : ouvrez Heripia dans votre navigateur.');
        expect(geoErrorSentence({ code: 3 }, ', ou choisissez un lieu'))
            .toBe('Le navigateur de Facebook ne donne pas votre position : ouvrez Heripia dans votre navigateur, ou choisissez un lieu.');
    });

    it("l'aide « Retrouver votre position » donne le geste au lieu des réglages", () => {
        setUa(FACEBOOK_ANDROID);
        openGeoPermissionHelp();
        const { title, body } = h.openHwModal.mock.calls.at(-1)[0];
        expect(title).toBe('Retrouver votre position');
        expect(body).toContain('Le navigateur de Facebook ne donne pas votre position. Ouvrez Heripia dans votre navigateur :');
        expect(body).toContain('Touchez <span class="ios-install-chip">⋮</span> en haut à droite.');
        expect(body).toContain('Choisissez « Ouvrir dans un navigateur externe ».');
        expect(body).not.toContain('avec lequel vous avez installé Heripia');
        expect(body).not.toContain('La localisation du téléphone');
        const nums = [...body.matchAll(/ios-install-num">(\d+)</g)].map((m) => Number(m[1]));
        expect(nums).toEqual([1, 2]);
    });

    it("Instagram : nommé, et le menu sans libellé non vérifié", () => {
        setUa(INSTAGRAM_ANDROID);
        expect(geoErrorTexts({ code: 1 }).text)
            .toBe("Le navigateur d'Instagram ne donne pas votre position. Ouvrez Heripia dans votre navigateur, depuis le menu ⋮ ou ••• de la page.");
        openGeoPermissionHelp();
        const { body } = h.openHwModal.mock.calls.at(-1)[0];
        expect(body).toContain("Le navigateur d'Instagram ne donne pas votre position.");
        expect(body).not.toContain('Ouvrir dans un navigateur externe');
    });
});
