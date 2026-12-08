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
// L'essai du 05/12/2026 dans le navigateur de Facebook (Android) a amené deux
// retouches :
//  - l'adresse garde le lien d'arrivée (clearArrivalLink). « Ouvrir dans un
//    navigateur externe » reprend l'adresse du moment, et le visiteur arrivait
//    sur l'accueil au lieu du circuit ;
//  - le dock perd la marge basse que ce navigateur annonce à tort
//    (markFacebookAndroid, base.css).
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

// Facebook sous Android : le seul navigateur d'appli essayé sur appareil
// (Stefan, 05/12/2026). On n'y applique que ce qui y a été vu :
//  - le libellé du menu (capture 16 : ⋮ en haut à droite, puis « Ouvrir dans
//    un navigateur externe »). Ailleurs (iPhone, Instagram, ancien Messenger),
//    Heripia désigne le menu sans citer d'option ;
//  - la marge basse fausse (markFacebookAndroid).
const FACEBOOK_ANDROID = /\bFB_IAB\/FB4A\b/i;

/**
 * Navigateur intégré d'une appli de Meta, ou null ailleurs.
 * @returns {{ app: 'facebook'|'messenger'|'instagram', name: string, facebookAndroid: boolean } | null}
 */
export function detectInAppBrowser(ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '') {
    const found = APPS.find((a) => a.re.test(ua));
    if (!found) return null;
    return {
        app: found.app,
        name: found.name,
        facebookAndroid: found.app === 'facebook' && FACEBOOK_ANDROID.test(ua),
    };
}

/** « le navigateur de Facebook », « le navigateur d'Instagram ». */
export function inAppBrowserLabel(browser) {
    return `le navigateur ${/^[aeiouy]/i.test(browser.name) ? "d'" : 'de '}${browser.name}`;
}

/** Fin de phrase commune : « ouvrez Heripia dans votre navigateur », avec le geste. */
export function openInBrowserHint(browser) {
    return browser.facebookAndroid
        ? 'ouvrez Heripia dans votre navigateur : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe »'
        : 'ouvrez Heripia dans votre navigateur, depuis le menu ⋮ ou ••• de la page';
}

/** Le geste en étapes, pour l'aide « Retrouver votre position ». `chip` habille le symbole du menu. */
export function openInBrowserSteps(browser, chip = (s) => s) {
    return browser.facebookAndroid
        ? [`Touchez ${chip('⋮')} en haut à droite.`, 'Choisissez « Ouvrir dans un navigateur externe ».']
        : [`Touchez le menu de la page (${chip('⋮')} ou ${chip('•••')}).`, "Choisissez d'ouvrir la page dans votre navigateur."];
}

/**
 * Lien d'arrivée (?import= d'un circuit, ?poi= d'un lieu) : une fois lu, Heripia
 * le retire de l'adresse, pour qu'un rechargement ne le rouvre pas.
 * Dans le navigateur d'une appli, l'adresse le garde, parce que « Ouvrir dans un
 * navigateur externe » reprend l'adresse du moment. Recharger la page n'y crée
 * pas de doublon : un circuit déjà là est rouvert, pas copié (circuit.js,
 * « Déjà présent ? »).
 * @returns {boolean} vrai si l'adresse a été nettoyée
 */
export function clearArrivalLink(browser = detectInAppBrowser()) {
    if (browser) return false;
    // L'entrée du téléphone (#carte, mobile-state.js) reste : seul le lien part.
    window.history.replaceState(window.history.state, document.title,
        window.location.origin + window.location.pathname + window.location.hash);
    return true;
}

/**
 * Classe `hw-fb-android` sur <html> dans le navigateur de Facebook sous Android.
 * Ce navigateur annonce une marge basse, env(safe-area-inset-bottom), égale à la
 * hauteur des boutons d'Android, alors que la page s'arrête au-dessus d'eux.
 * Le dock la comptait deux fois (#mobile-nav et #mobile-dock), d'où un vide
 * d'environ 100 px sous ses boutons. base.css la lui retire avec cette classe.
 */
export function markFacebookAndroid(root = document.documentElement, browser = detectInAppBrowser()) {
    root.classList.toggle('hw-fb-android', !!browser?.facebookAndroid);
}
