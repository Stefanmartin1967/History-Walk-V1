// version-note.js
// Note de version : remplace l'ancien écran de bienvenue auto-déclenché au
// 1er lancement (welcome.js gardait ce rôle + celui du bouton "Visite
// guidée" — les deux ont été dissociés, welcome.js ne sert plus que le 2e).
//
// S'affiche au 1er lancement, puis à chaque fois que NOTE_VERSION est
// incrémenté — PAS à chaque bump d'APP_VERSION (state.js), qui change à
// chaque livraison. NOTE_VERSION est un compteur à part, à incrémenter
// manuellement UNIQUEMENT quand un changement mérite de repasser devant les
// visiteurs (nouvelle réserve sur les données, nouvelle fonctionnalité
// notable...).

import { openHwModal, closeHwModal } from './modal.js';
import { state } from './state.js';
import { isMobileView } from './mobile-state.js';
import { detectInAppBrowser, inAppBrowserLabel, openInBrowserHint } from './in-app-browser.js';

const NOTE_KEY = 'hw_version_note_seen';
// Note vue dans un navigateur intégré (Facebook…) : son paragraphe à lui n'existe
// que depuis le 05/12/2026, d'où une clé à part (voir showVersionNoteIfNeeded).
const IN_APP_NOTE_KEY = 'hw_in_app_note_seen';

// Contenu courant de la note. Incrémenter NOTE_VERSION à chaque mise à jour
// qui doit redéclencher l'affichage.
const NOTE_VERSION = 2; // 2 : « Vos données restent sur cet appareil » (synchro users, PR 9, 23/11/2026)

const NOTE_TITLE = 'Avant de continuer';

// Les deux réserves sur les données (vérification, noms) dépendent du lieu :
// celles de Djerba parlent de mosquées et de noms arabes. Une destination sans
// texte à elle garde celui de Djerba. NOTE_VERSION reste commune : la note
// fermée dans une destination ne revient pas dans l'autre.
const DEFAULT_RESERVES = `
    <p><strong>Chaque site patrimonial a été vérifié sur Google Maps ou
    OpenStreetMap</strong> ; pour les mosquées, la liste des mosquées de Djerba
    sur Wikipédia a aussi servi. Depuis la fiche d'un lieu, vous pouvez l'ouvrir
    directement sur Google Maps ou OpenStreetMap.</p>
    <p><strong>Le nom affiché peut être imprécis.</strong> Google Maps et
    OpenStreetMap se contredisent parfois, et la transcription d'un nom arabe
    en français varie selon les sources.</p>
`;

// Texte validé par Stefan le 01/01/2027.
const RESERVES_BY_DESTINATION = {
    charleroi: `
    <p><strong>Chaque lieu a été vérifié sur Google Maps ou OpenStreetMap.</strong>
    Les descriptions s'appuient surtout sur l'inventaire du patrimoine wallon, les
    sites des communes et Wikipédia ; la source est indiquée sous le texte. Depuis
    la fiche d'un lieu, vous pouvez l'ouvrir directement sur Google Maps ou
    OpenStreetMap.</p>
    <p><strong>Le nom affiché peut varier.</strong> Un même lieu porte parfois
    plusieurs noms selon les sources. Quand aucun nom n'est connu, Heripia indique
    la rue : « Chapelle (Rue du Centre) ».</p>
`,
};

function noteBody() {
    return `
    <p>Heripia est encore en phase d'amélioration.</p>
    ${RESERVES_BY_DESTINATION[state.currentMapId] || DEFAULT_RESERVES}
    <p><strong>Pour commencer :</strong> ouvrez un circuit, ou cherchez un lieu
    par son nom.</p>
`;
}

// Sur le téléphone, qui s'ouvre sur la carte (PR 8 de la carte du téléphone),
// « Pour commencer » montre où toucher (texte validé par Stefan le 08/12/2026).
// NOTE_VERSION ne bouge pas : la note ne repasse pas devant ceux qui l'ont fermée.
const PHONE_START = `<p><strong>Pour commencer :</strong> touchez un circuit dans la liste
    du bas, ou cherchez un lieu par son nom.</p>`;

// Écrans 11-12 (textes validés par Stefan le 19/11/2026), avant « Pour commencer ».
// « sauvegarde complète » est devenu « Sauvegarder mes photos » (PR 3, Données / Photos).
const SYNC_PARAGRAPH = `
    <p><strong>Vos données restent sur cet appareil.</strong> Vos visites, notes et
    circuits sont enregistrés ici, sans compte Heripia. Pour les retrouver sur votre
    téléphone et votre PC, et ne pas les perdre si vous changez d'appareil, reliez
    Heripia à votre compte Google : elles y sont rangées à part, sans toucher à vos
    fichiers, et Heripia ne les reçoit jamais. Les photos ne suivent pas : pour les
    garder, sauvegardez-les dans un fichier (Sauvegarder → Sauvegarder mes photos).</p>
`;
// « Pour commencer » (note de test 13, textes validés par Stefan le
// 11/10/2026) : une phrase dans cette note plutôt qu'un 2e écran au démarrage
// (décision du 09/08/2026). Elle ne cite pas le bouton de l'écran « Que
// voulez-vous faire ? » : invisible derrière la note, et PC seulement. Depuis
// le 11/10/2026 il a un libellé, « Que faire ? » : le citer serait un texte à
// faire valider par Stefan.

// Navigateur intégré d'une appli (Facebook, Messenger, Instagram ; décision de
// Stefan, 05/12/2026). Google y refuse sa connexion : « Relier à mon compte
// Google » ne peut pas marcher. Ce paragraphe prend la place de « Vos données
// restent sur cet appareil », et un seul bouton, « Continuer ici », laisse le
// visiteur regarder sur place.
function inAppParagraph(browser) {
    return `
    <p><strong>Vous êtes dans ${inAppBrowserLabel(browser)}.</strong> Pour suivre un
    circuit avec votre position et garder vos visites, ${openInBrowserHint(browser)}.</p>
`;
}

function getSeenVersion() {
    return parseInt(localStorage.getItem(NOTE_KEY) || '0', 10);
}

export function showVersionNoteIfNeeded() {
    const inApp = detectInAppBrowser();
    // Dans un navigateur intégré, la note est revue une fois, même déjà fermée :
    // les visiteurs venus de Facebook depuis le 23/11 ont vu la version qui
    // proposait Google.
    const inAppNotSeen = !!inApp && !localStorage.getItem(IN_APP_NOTE_KEY);
    if (getSeenVersion() >= NOTE_VERSION && !inAppNotSeen) return;

    // Admin : pas de proposition Google (ses données suivent par GitHub).
    const offerGoogle = !state.isAdmin && !inApp;
    const extra = inApp ? inAppParagraph(inApp) : (offerGoogle ? SYNC_PARAGRAPH : '');
    const note = noteBody();
    const base = isMobileView()
        ? note.replace(/<p><strong>Pour commencer[\s\S]*?<\/p>/, () => PHONE_START)
        : note;
    const body = extra
        ? base.replace('<p><strong>Pour commencer', () => `${extra}<p><strong>Pour commencer`)
        : base;
    const footer = offerGoogle
        ? `<button class="btn btn-secondary" type="button" data-note-later>Plus tard</button>
           <button class="btn btn-primary" type="button" data-note-link>Relier à mon compte Google</button>`
        : `<button class="btn btn-primary" type="button" data-note-ok>${inApp ? 'Continuer ici' : "J'ai compris"}</button>`;
    openHwModal({ size: 'md', title: NOTE_TITLE, body, footer }).then((v) => {
        localStorage.setItem(NOTE_KEY, String(NOTE_VERSION));
        if (inApp) localStorage.setItem(IN_APP_NOTE_KEY, '1');
        if (v === 'link') void import('./sync-reminders.js').then(m => m.linkNow());
    });
    const root = document.querySelector('.hw-modal-overlay:last-of-type') || document;
    // Petit écran (320 px) : les deux boutons l'un sous l'autre (audit du 23/11/2026 :
    // « Plus tard » sortait de l'écran par la gauche).
    root.querySelector('.hw-modal-footer')?.classList.add('note-footer');
    root.querySelector('[data-note-later]')?.addEventListener('click', () => closeHwModal());
    root.querySelector('[data-note-ok]')?.addEventListener('click', () => closeHwModal());
    root.querySelector('[data-note-link]')?.addEventListener('click', () => closeHwModal('link'));
}
