import { describe, it, expect } from 'vitest';
import {
    detectInAppBrowser, inAppBrowserLabel, openInBrowserHint, openInBrowserSteps,
} from '../src/in-app-browser.js';

// Navigateurs intégrés de Meta (décision de Stefan, 05/12/2026). Identifiants
// relevés sur appareil, repris tels quels des tests d'inapp-spy (MIT,
// src/tests/mobile.ts, lu le 05/12/2026). Seule retouche : l'identifiant
// Messenger d'iPhone portait un reste de mise en forme (« {useragents: [ »),
// remplacé par le crochet d'origine.
const UA = {
    facebookAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.83 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/488.0.0.62.79;IABMV/1;]',
    facebookIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 [FBAN/FBIOS;FBAV/488.0.0.68.101;FBBV/658219612;FBDV/iPhone12,8;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/2;FBID/phone;FBLC/en_US;FBOP/5;FBRV/0;IABMV/1]',
    facebookIphoneMetaIab: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22G100 Safari/604.1 MetaIAB Facebook',
    messengerAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/482.0.0.71.108;]',
    messengerIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/482.2.0.68.110;FBBV/658316928;FBDV/iPhone12,8;FBMD/iPhone;FBSN/iOS;FBSV/18.1;FBSS/2;FBCR/;FBID/phone;FBLC/en_US;FBOP/80]',
    messengerForIos: 'Mozilla/5.0 (iPhone; CPU iPhone OS 10_2_1 like Mac OS X) AppleWebKit/602.4.6 (KHTML, like Gecko) Mobile/14D27 [FBAN/MessengerForiOS;FBAV/117.0.0.36.70;FBBV/57539258;FBDV/iPhone7,2;FBMD/iPhone;FBSN/iOS;FBSV/10.2.1;FBSS/2;FBCR/&#20013-&#33775-&#38651-&#20449-;FBID/phone;FBLC/zh_TW;FBOP/5;FBRV/0]',
    instagramAndroid: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36 Instagram 355.1.0.44.103 Android (34/14; 420dpi; 1080x2205; Google/google; Pixel 8; shiba; shiba; en_US; 658190016)',
    instagramIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 354.0.0.29.90 (iPhone12,8; iOS 18_1; en_US; en; scale=2.00; 750x1334; 654111336; IABMV/1)',
};

// Navigateurs ordinaires : ils ne doivent jamais recevoir le message.
// Chrome et Samsung Internet sous Android au format réduit de Chromium
// (« Android 10; K »), Safari d'iPhone, Firefox sous Android, Chrome sur PC, et
// un composant web Android quelconque (« wv »), qui n'est pas une appli de Meta.
const ORDINARY = {
    chromeAndroid: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
    samsungInternet: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36',
    safariIphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
    firefoxAndroid: 'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0',
    chromePc: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
    androidWebView: 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.58 Mobile Safari/537.36',
};

describe('detectInAppBrowser — navigateurs intégrés de Meta', () => {
    it('Facebook sous Android : menu connu (⋮, « Ouvrir dans un navigateur externe »)', () => {
        expect(detectInAppBrowser(UA.facebookAndroid)).toEqual({ app: 'facebook', name: 'Facebook', knownMenu: true });
    });

    it("Facebook sur iPhone, y compris la variante « MetaIAB » : menu non vérifié", () => {
        for (const ua of [UA.facebookIphone, UA.facebookIphoneMetaIab]) {
            expect(detectInAppBrowser(ua)).toEqual({ app: 'facebook', name: 'Facebook', knownMenu: false });
        }
    });

    it('Messenger récent : mêmes marqueurs que Facebook, pris pour Facebook', () => {
        expect(detectInAppBrowser(UA.messengerAndroid)).toEqual({ app: 'facebook', name: 'Facebook', knownMenu: true });
        expect(detectInAppBrowser(UA.messengerIphone)).toMatchObject({ app: 'facebook', knownMenu: false });
    });

    it('Messenger qui se nomme (FBAN/MessengerForiOS) : reconnu avant Facebook', () => {
        expect(detectInAppBrowser(UA.messengerForIos)).toEqual({ app: 'messenger', name: 'Messenger', knownMenu: false });
    });

    it('Instagram, sous Android et sur iPhone', () => {
        for (const ua of [UA.instagramAndroid, UA.instagramIphone]) {
            expect(detectInAppBrowser(ua)).toEqual({ app: 'instagram', name: 'Instagram', knownMenu: false });
        }
    });

    it('navigateurs ordinaires et composant web quelconque : rien', () => {
        for (const ua of Object.values(ORDINARY)) expect(detectInAppBrowser(ua)).toBeNull();
        expect(detectInAppBrowser('')).toBeNull();
    });

    it("lit l'identifiant du navigateur quand on ne lui en donne pas", () => {
        expect(detectInAppBrowser()).toBeNull(); // identifiant de l'environnement de test
    });
});

describe('textes du geste', () => {
    const fbAndroid = detectInAppBrowser(UA.facebookAndroid);
    const instagram = detectInAppBrowser(UA.instagramIphone);

    it('nomme le navigateur, avec élision devant une voyelle', () => {
        expect(inAppBrowserLabel(fbAndroid)).toBe('le navigateur de Facebook');
        expect(inAppBrowserLabel(instagram)).toBe("le navigateur d'Instagram");
        expect(inAppBrowserLabel(detectInAppBrowser(UA.messengerForIos))).toBe('le navigateur de Messenger');
    });

    it('Facebook sous Android : le libellé exact du menu (capture du 05/12/2026)', () => {
        expect(openInBrowserHint(fbAndroid))
            .toBe('ouvrez Heripia dans votre navigateur : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe »');
        expect(openInBrowserSteps(fbAndroid))
            .toEqual(['Touchez ⋮ en haut à droite.', 'Choisissez « Ouvrir dans un navigateur externe ».']);
    });

    it("ailleurs : le menu, sans citer d'option non vérifiée", () => {
        for (const b of [instagram, detectInAppBrowser(UA.facebookIphone)]) {
            const all = [openInBrowserHint(b), ...openInBrowserSteps(b)].join(' ');
            expect(all).toContain('⋮');
            expect(all).toContain('•••');
            expect(all).not.toContain('Ouvrir dans un navigateur externe');
        }
    });

    it('habille le symbole du menu quand on le demande', () => {
        const chip = (s) => `<span class="chip">${s}</span>`;
        expect(openInBrowserSteps(fbAndroid, chip)[0]).toBe('Touchez <span class="chip">⋮</span> en haut à droite.');
    });

    it("apostrophe droite et vouvoiement dans tous les textes", () => {
        for (const b of [fbAndroid, instagram]) {
            const all = [inAppBrowserLabel(b), openInBrowserHint(b), ...openInBrowserSteps(b)].join(' ');
            expect(all).not.toContain('’');
            expect(all).not.toMatch(/\b(tu|ta|te|ton|tes)\b/);
        }
    });
});
