// mobile-nav.js
// Orchestrateur de navigation mobile : initialisation, bouton Back et Menu.
//
// La carte (mobile-map.js) est l'écran d'ouverture depuis la PR 8 (08/12/2026).
// Les anciennes pages du téléphone (« Mes Circuits », la page d'un circuit, la
// Recherche, l'ancien suivi et « Autour de moi ») sont parties à la PR 8b : il
// ne reste ici que le Menu, posé sur la carte, et le routage du Back.

import { state } from './state.js';
import { DOM } from './ui-dom.js';
import { closeDetailsPanel } from './ui-details.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { eventBus } from './events.js';
import { showAdminLoginModal } from './admin.js';
import {
    isMobileView,
    getCurrentView, setCurrentView,
    animateContainer,
    pushMobileLevel,
    resetMobileSlots,
} from './mobile-state.js';
import { renderMobileMenu } from './mobile-menu.js';
import {
    isMobileMapActive, mobileMapBack, getResumeMobileMap, resumeMobileMap, goHomeMap,
} from './mobile-map.js';

// ─── Bouton Retour Android (pattern proactif) ────────────────────────────────
// Chaque navigation descendante pousse une entrée d'historique avec un hash
// distinct via pushMobileLevel() dans mobile-state.js. Le Back matériel pop
// alors cette entrée, popstate fire, et onHwBack() ci-dessous lit l'état de
// l'app et rend le niveau correspondant — sans rien re-pousser dans le
// handler (évite le lock Chrome Android mid-popstate observé lors des
// tentatives précédentes du pattern réactif).
//
// Niveaux :
//   racine, la carte (PR 8)  : #carte, qui remplace l'entrée du démarrage, puis
//                              #recherche, #sheet, #liste (tiroir remonté),
//                              #filtres, #circuit et #circuit-fiche (écran d'un
//                              circuit), #suivi (son suivi ; cf. mobile-map.js)
//   poi (fiche)              : #p, posée sur la carte
//   actions (le Menu)        : #actions, posé sur la carte
let _backHandled = false;
export function onHwBack() {
    // Déduplication : popstate + hashchange peuvent firer pour un même Back
    if (_backHandled) return;
    _backHandled = true;
    setTimeout(() => { _backHandled = false; }, 100);

    if (!isMobileView()) return;

    // Reprise de la carte (mobile-map.js) : Back depuis une fiche, ou le Menu,
    // posés sur elle. Ce Back retrouve l'entrée où l'on était sur la carte
    // (#carte, #sheet, #circuit…), et la carte revient où on l'a laissée.
    if (getResumeMobileMap()) {
        if (state.currentFeatureId !== null) closeDetailsPanel({ keepVoice: true });
        resumeMobileMap();
        return;
    }

    // La carte ouverte : son Back ferme d'abord ce qui est posé sur elle
    // (l'aperçu, la recherche, l'écran d'un circuit, le suivi…).
    if (isMobileMapActive()) {
        mobileMapBack();
        return;
    }

    // Secours : une fiche ou le Menu ouverts sans reprise notée. On les ferme,
    // et la carte revient. Sinon rien (la carte pas encore ouverte, au
    // démarrage : les lieux ne sont pas encore chargés).
    const onFiche = state.currentFeatureId !== null;
    if (onFiche) closeDetailsPanel();
    if (onFiche || getCurrentView() === 'actions') goHomeMap();
}

// ─── Initialisation ───────────────────────────────────────────────────────────

export function initMobileNavListeners() {
    eventBus.on('mobile:switch-view', (view) => switchMobileView(view));
    // Circuit scanné ou reçu par lien (circuit.js, loadCircuitFromIds) :
    // l'écran du circuit sur la carte, pour tous depuis la bascule (PR 8).
    eventBus.on('mobile:open-circuit', (id) => goHomeMap({ circuit: id }));
}

export function initMobileMode() {
    document.body.classList.add('mobile-mode');

    // Hack Android/iOS : masquer la barre d'adresse
    setTimeout(() => { window.scrollTo(0, 1); }, 0);

    window.addEventListener('popstate', onHwBack);
    window.addEventListener('hashchange', onHwBack);

    // ─── Glissement horizontal dans une fiche ─────────────────────────────────
    // La fiche d'une étape d'un circuit : on passe à l'étape voisine.
    let _swipeStartX = 0, _swipeStartY = 0;
    DOM.mobileMainContainer.addEventListener('touchstart', e => {
        _swipeStartX = e.touches[0].clientX;
        _swipeStartY = e.touches[0].clientY;
    }, { passive: true });

    DOM.mobileMainContainer.addEventListener('touchend', e => {
        const dx = _swipeStartX - e.changedTouches[0].clientX;
        const dy = _swipeStartY - e.changedTouches[0].clientY;
        if (Math.abs(dx) <= 60 || Math.abs(dx) <= Math.abs(dy) * 1.5) return;

        if (state.currentFeatureId !== null && state.currentCircuit?.length > 1) {
            eventBus.emit('circuit:navigate-poi', dx > 0 ? 1 : -1);
        }
    });

    // ─── Boutons de navigation du dock du Menu ────────────────────────────────

    const navButtons = document.querySelectorAll('.mobile-nav-btn[data-view]');
    navButtons.forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            switchMobileView(btn.dataset.view);
        });

        // Appui long (600 ms) sur ⚙ Menu → login admin
        if (btn.dataset.view === 'actions') {
            let longPressTimer = null;
            btn.addEventListener('touchstart', () => {
                longPressTimer = setTimeout(() => {
                    longPressTimer = null;
                    if (!state.isAdmin) showAdminLoginModal();
                }, 600);
            }, { passive: true });
            btn.addEventListener('touchend', () => {
                if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
            });
            btn.addEventListener('touchmove', () => {
                if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
            }, { passive: true });
        }
    });

    // ─── « Carte » et « Filtre » : le dock de la carte, sur le Menu ───────────
    // La carte revient comme on l'a laissée ; « Filtre » y ouvre la fenêtre
    // « Filtres » (PR 8). Note (data-view="note") ramène aussi à la carte.
    document.getElementById('btn-mobile-map')?.addEventListener('click', (e) => {
        e.preventDefault();
        goHomeMap();
    });
    document.getElementById('btn-mobile-filter')?.addEventListener('click', (e) => {
        e.preventDefault();
        goHomeMap('filters');
    });

    // La carte s'ouvre une fois les lieux chargés (app-startup.js).
    setCurrentView('carte');
}

// ─── Routeur de vues ──────────────────────────────────────────────────────────
// Deux vues seulement depuis la PR 8b : le Menu ('actions'), posé sur la carte,
// et « Note » ('note'), qui ramène à la carte et y ouvre « Nouvelle note »
// (« Ajout » et « Nouveau lieu » jusqu'au 19/12/2026 ; « Nouveau lieu » est
// passé en bas à gauche de la carte).

export function switchMobileView(viewName) {
    if (viewName === 'note') { goHomeMap('note'); return; }
    if (viewName !== 'actions') return;

    // Proactif C7 : le Menu a sa propre entrée d'historique ; le Back la pop
    // et onHwBack rend la carte. Rien de poussé s'il est déjà affiché.
    if (viewName !== getCurrentView()) pushMobileLevel(viewName);
    setCurrentView(viewName);

    // Mise à jour des boutons du dock
    document.querySelectorAll('.mobile-nav-btn[data-view]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === viewName);
    });

    const container = document.getElementById('mobile-main-container');
    container.innerHTML = '';
    animateContainer(container);

    // Reset des slots dynamiques (header + view-footer) avant le rendu.
    // Vider le view-footer restaure automatiquement le dock via CSS
    // (sélecteur `.mobile-view-footer:not(:empty) ~ #mobile-dock`).
    resetMobileSlots();

    renderMobileMenu();
    createIcons({ icons: appIcons, root: container });
}
