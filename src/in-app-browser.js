// in-app-browser.js — navigateurs intégrés aux applis de Meta (Facebook,
// Messenger, Instagram).
//
// La plupart des visiteurs arrivent par le lien d'un circuit posté sur
// Facebook : il s'ouvre dans le navigateur de Facebook, pas dans celui du
// téléphone. Constats de Stefan (Android, 04-05/12/2026) : la position n'y
// arrive pas, et « Ouvrir dans un navigateur externe » (menu ⋮) règle le
// souci. Google y refuse aussi sa connexion (règle de 2021 sur les navigateurs
// intégrés aux applis), et ce que le visiteur y marque reste à part de son
// navigateur. Heripia le dit deux fois, pas plus (décision du 05/12/2026) :
// dans la fenêtre « Avant de continuer » (version-note.js) et quand la
// position manque (geo-permission.js, mobile-follow.js).
//
// Marqueurs de l'identifiant (user agent), repris de deux détecteurs
// maintenus, inapp-spy (ses tests portent des identifiants relevés sur
// appareil) et ua-parser-js, relus le 05/12/2026 :
//  - Facebook : FB_IAB/FB4A sous Android, FBAN/FBIOS sur iPhone, FBAV/<version>
//    dans les deux ; une variante récente sur iPhone : « MetaIAB Facebook ».
//  - Messenger : FBAN/MessengerForiOS dans les anciennes versions (motif
//    FB…/Messenger d'inapp-spy). Les versions récentes portent les marqueurs
//    de Facebook (FB_IAB/FB4A, FBAN/FBIOS) : impossible de les distinguer,
//    elles sont prises pour Facebook, dont elles utilisent le navigateur.
//  - Instagram : « Instagram <version> ».
// Messenger et Instagram sont testés avant Facebook, comme dans inapp-spy :
// leurs identifiants peuvent aussi porter des marqueurs Facebook.

const APPS = [
    { app: 'messenger', name: 'Messenger', re: /\bFB\w+\/Messenger/i },
    { app: 'instagram', name: 'Instagram', re: /\bInstagram\b/i },
    { app: 'facebook', name: 'Facebook', re: /\bFB_IAB\/|\bFBAN\/|\bFBAV\/|\bMetaIAB\b/i },
];

// Seul libellé vérifié : Facebook sous Android (capture 16 de Stefan,
// 05/12/2026 : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe »).
// Ailleurs (iPhone, Instagram, ancien Messenger), le libellé n'est pas vérifié :
// Heripia désigne le menu sans citer d'option.
const FACEBOOK_ANDROID = /\bFB_IAB\/FB4A\b/i;

/**
 * Navigateur intégré d'une appli de Meta, ou null ailleurs.
 * @returns {{ app: 'facebook'|'messenger'|'instagram', name: string, knownMenu: boolean } | null}
 */
export function detectInAppBrowser(ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '') {
    const found = APPS.find((a) => a.re.test(ua));
    if (!found) return null;
    return {
        app: found.app,
        name: found.name,
        knownMenu: found.app === 'facebook' && FACEBOOK_ANDROID.test(ua),
    };
}

/** « le navigateur de Facebook », « le navigateur d'Instagram ». */
export function inAppBrowserLabel(browser) {
    return `le navigateur ${/^[aeiouy]/i.test(browser.name) ? "d'" : 'de '}${browser.name}`;
}

/** Fin de phrase commune : « ouvrez Heripia dans votre navigateur », avec le geste. */
export function openInBrowserHint(browser) {
    return browser.knownMenu
        ? 'ouvrez Heripia dans votre navigateur : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe »'
        : 'ouvrez Heripia dans votre navigateur, depuis le menu ⋮ ou ••• de la page';
}

/** Le geste en étapes, pour l'aide « Retrouver votre position ». `chip` habille le symbole du menu. */
export function openInBrowserSteps(browser, chip = (s) => s) {
    return browser.knownMenu
        ? [`Touchez ${chip('⋮')} en haut à droite.`, 'Choisissez « Ouvrir dans un navigateur externe ».']
        : [`Touchez le menu de la page (${chip('⋮')} ou ${chip('•••')}).`, "Choisissez d'ouvrir la page dans votre navigateur."];
}
