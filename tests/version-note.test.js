// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// « Avant de continuer » (version-note.js). Depuis le 23/11/2026 (PR 9 « synchro
// users », écrans 11-12 validés le 19/11) : paragraphe « Vos données restent sur
// cet appareil » et boutons « Plus tard » / « Relier à mon compte Google » ; en
// admin, le bouton « J'ai compris » d'avant (pas de proposition Google).

const h = vi.hoisted(() => ({ resolve: null, opened: [], state: { isAdmin: false }, mobile: false }));
vi.mock('../src/modal.js', () => ({
    openHwModal: vi.fn((opts) => { h.opened.push(opts); return new Promise(r => { h.resolve = r; }); }),
    closeHwModal: vi.fn((v) => h.resolve?.(v)),
}));
vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/mobile-state.js', () => ({ isMobileView: () => h.mobile }));
const linkNow = vi.fn();
vi.mock('../src/sync-reminders.js', () => ({ linkNow: () => linkNow() }));

const NOTE_KEY = 'hw_version_note_seen';
let showVersionNoteIfNeeded;

beforeEach(async () => {
    localStorage.clear();
    h.opened = []; h.resolve = null; h.state.isAdmin = false; h.state.currentMapId = 'djerba'; h.mobile = false;
    linkNow.mockClear();
    document.body.innerHTML = '';
    ({ showVersionNoteIfNeeded } = await import('../src/version-note.js'));
});

const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

describe('showVersionNoteIfNeeded — gate de version', () => {
    it('affiche la note quand aucune version n’a été vue', () => {
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(1);
    });
    it('n’affiche rien si la version courante a déjà été vue', () => {
        localStorage.setItem(NOTE_KEY, '2');
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(0);
    });
    it('réaffiche si la version vue est antérieure (1 → 2 : le paragraphe sur les données)', () => {
        localStorage.setItem(NOTE_KEY, '1');
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(1);
    });
    it('une valeur illisible en localStorage ne bloque pas l’affichage', () => {
        localStorage.setItem(NOTE_KEY, 'nimportequoi');
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(1);
    });
});

describe('showVersionNoteIfNeeded — persistance et boutons', () => {
    it('mémorise la version vue APRÈS fermeture', async () => {
        showVersionNoteIfNeeded();
        expect(localStorage.getItem(NOTE_KEY)).toBeNull();
        h.resolve();
        await flush();
        expect(localStorage.getItem(NOTE_KEY)).toBe('2');
    });
    it('« Relier à mon compte Google » lance la liaison', async () => {
        showVersionNoteIfNeeded();
        h.resolve('link');
        await vi.waitFor(() => expect(linkNow).toHaveBeenCalled());
    });
    it('boutons « Plus tard » et « Relier à mon compte Google » (user)', () => {
        showVersionNoteIfNeeded();
        expect(h.opened[0].footer).toContain('Plus tard');
        expect(h.opened[0].footer).toContain('Relier à mon compte Google');
    });
    it('admin : « J’ai compris », sans proposition Google ni paragraphe sur les données', () => {
        h.state.isAdmin = true;
        showVersionNoteIfNeeded();
        expect(h.opened[0].footer).toContain("J'ai compris");
        expect(h.opened[0].body).not.toContain('Vos données restent sur cet appareil');
    });
});

describe('showVersionNoteIfNeeded — contenu', () => {
    const body = () => { showVersionNoteIfNeeded(); return h.opened[0].body; };

    it('titre « Avant de continuer »', () => {
        showVersionNoteIfNeeded();
        expect(h.opened[0].title).toBe('Avant de continuer');
    });
    it('Wallonie : son propre texte, sans mosquées ni noms arabes, le reste inchangé', () => {
        h.state.currentMapId = 'charleroi';
        const b = body();
        expect(b).toContain('patrimoine wallon');
        expect(b).toContain('Chapelle (Rue du Centre)');
        expect(b).not.toMatch(/mosqu|arabe|Djerba/i);
        expect(b).toContain('Vos données restent sur cet appareil');
        expect(b).toContain('ouvrez un circuit');
    });
    it('Wallonie sur téléphone : « Pour commencer » du téléphone', () => {
        h.state.currentMapId = 'charleroi';
        h.mobile = true;
        const b = body();
        expect(b).toContain('touchez un circuit dans la liste');
        expect(b).not.toContain('ouvrez un circuit');
        expect(b).toContain('patrimoine wallon');
    });
    it('Djerba et une destination sans texte à elle : le texte de Djerba', () => {
        expect(body()).toContain('liste des mosquées de Djerba');
        h.state.currentMapId = 'hammamet';
        h.opened = [];
        expect(body()).toContain('liste des mosquées de Djerba');
    });
    it('annonce la phase d’amélioration et les deux réserves sur les données', () => {
        const b = body();
        expect(b).toContain('phase d\'amélioration');
        expect(b).toContain('Google Maps');
        expect(b).toContain('OpenStreetMap');
        expect(b).toContain('imprécis');
    });
    it('dit la vérité sur les sources (texte validé le 11/10/2026)', () => {
        const b = body();
        expect(b).toContain('Chaque site patrimonial');
        expect(b).not.toContain('Chaque lieu a été vérifié');
        expect(b).toContain('Wikipédia');
    });
    it('« Vos données restent sur cet appareil » AVANT « Pour commencer » (écrans 11-12)', () => {
        const b = body();
        expect(b).toContain('<strong>Vos données restent sur cet appareil.</strong>');
        expect(b).toContain('Heripia ne les reçoit jamais');
        expect(b).toContain('Sauvegarder mes photos');
        expect(b).not.toContain('sauvegarde complète'); // plus de « complète » depuis la PR 3
        expect(b.indexOf('Vos données restent')).toBeLessThan(b.indexOf('Pour commencer'));
    });
    it('« Pour commencer » (texte validé le 11/10/2026)', () => {
        expect(body()).toMatch(/<strong>Pour commencer :<\/strong> ouvrez un circuit, ou cherchez un lieu\s+par son nom\./);
    });
    it('sur le téléphone, « Pour commencer » montre la liste du bas (texte validé le 08/12/2026)', () => {
        h.mobile = true;
        const b = body();
        expect(b).toMatch(/<strong>Pour commencer :<\/strong> touchez un circuit dans la liste\s+du bas, ou cherchez un lieu par son nom\./);
        expect(b).not.toContain('ouvrez un circuit');
        expect(b.match(/Pour commencer/g)).toHaveLength(1);
        expect(b.indexOf('Vos données restent')).toBeLessThan(b.indexOf('Pour commencer'));
    });
    it('ne cite pas la boussole, ni « ces services »', () => {
        const b = body();
        expect(b).not.toMatch(/boussole/i);
        expect(b).not.toContain('ces services');
        expect(b).toMatch(/l'ouvrir\s+directement sur Google Maps ou OpenStreetMap/);
    });
});

// Navigateur intégré d'une appli (décision de Stefan, 05/12/2026) : Google y
// refuse sa connexion, la position n'y arrive pas. Le message prend la place de
// la proposition Google ; « Continuer ici » laisse regarder sur place.
// Identifiants relevés sur appareil (tests d'inapp-spy, voir in_app_browser.test.js).
const FACEBOOK_ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240905.003; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/130.0.6723.83 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/488.0.0.62.79;IABMV/1;]';
const INSTAGRAM_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 354.0.0.29.90 (iPhone12,8; iOS 18_1; en_US; en; scale=2.00; 750x1334; 654111336; IABMV/1)';
const IN_APP_KEY = 'hw_in_app_note_seen';

describe('showVersionNoteIfNeeded — navigateur intégré (Facebook, Messenger, Instagram)', () => {
    const setUa = (ua) => Object.defineProperty(navigator, 'userAgent', { value: ua, configurable: true });
    const flat = (html) => html.replace(/\s+/g, ' ');
    afterEach(() => { delete navigator.userAgent; });

    it('Facebook sous Android : le message et le geste exact, à la place de la proposition Google', () => {
        setUa(FACEBOOK_ANDROID);
        showVersionNoteIfNeeded();
        const { body, footer } = h.opened[0];
        expect(flat(body)).toContain('<strong>Vous êtes dans le navigateur de Facebook.</strong> Pour suivre un circuit avec votre position et garder vos visites, ouvrez Heripia dans votre navigateur : ⋮ en haut à droite, puis « Ouvrir dans un navigateur externe ».');
        expect(body).not.toContain('Vos données restent sur cet appareil');
        expect(body).not.toContain('compte Google');
        expect(body.indexOf('Vous êtes dans')).toBeLessThan(body.indexOf('Pour commencer'));
        expect(footer).toContain('Continuer ici');
        expect(footer).not.toContain('Relier à mon compte Google');
        expect(footer).not.toContain('Plus tard');
    });

    it('Instagram : nommé, et le menu sans libellé non vérifié', () => {
        setUa(INSTAGRAM_IPHONE);
        showVersionNoteIfNeeded();
        const b = flat(h.opened[0].body);
        expect(b).toContain("<strong>Vous êtes dans le navigateur d'Instagram.</strong>");
        expect(b).toContain('ouvrez Heripia dans votre navigateur, depuis le menu ⋮ ou ••• de la page.');
    });

    it('« Continuer ici » ferme la note, sans liaison Google', async () => {
        setUa(FACEBOOK_ANDROID);
        document.body.innerHTML = '<div class="hw-modal-overlay"><div class="hw-modal-footer"><button data-note-ok></button></div></div>';
        showVersionNoteIfNeeded();
        document.querySelector('[data-note-ok]').click();
        await flush();
        expect(localStorage.getItem(NOTE_KEY)).toBe('2');
        expect(localStorage.getItem(IN_APP_KEY)).toBe('1');
        expect(linkNow).not.toHaveBeenCalled();
    });

    it("revue une fois même après la note d'avant (visiteurs venus de Facebook depuis le 23/11)", async () => {
        setUa(FACEBOOK_ANDROID);
        localStorage.setItem(NOTE_KEY, '2');
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(1);
        h.resolve();
        await flush();
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(1); // pas une deuxième fois
    });

    it('hors navigateur intégré, la clé à part ne change rien', () => {
        localStorage.setItem(NOTE_KEY, '2');
        showVersionNoteIfNeeded();
        expect(h.opened).toHaveLength(0);
    });
});
