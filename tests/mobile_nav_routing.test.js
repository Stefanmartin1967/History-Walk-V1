// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Le routeur du téléphone (mobile-nav.js). Depuis la PR 8b de la carte du
// téléphone (08/12/2026), il ne reste que deux vues : le Menu ('actions'),
// posé sur la carte, et « Ajout » ('add-poi'), qui ramène à la carte. Les
// anciennes pages (« Mes Circuits », la Recherche…) sont parties.

// --- Mocks (hoisted par vitest) ---
vi.mock('../src/state.js', () => ({
    state: { currentFeatureId: null, currentCircuit: [], isAdmin: false },
}));

vi.mock('../src/ui-dom.js', () => ({
    DOM: { mobileMainContainer: null },
}));

vi.mock('../src/ui-details.js', () => ({
    closeDetailsPanel: vi.fn(),
}));

vi.mock('../src/lucide-icons.js', () => ({
    createIcons: vi.fn(),
    appIcons: {},
}));

vi.mock('../src/events.js', () => ({
    eventBus: { emit: vi.fn(), on: vi.fn(), off: vi.fn() },
}));

vi.mock('../src/admin.js', () => ({
    showAdminLoginModal: vi.fn(),
}));

vi.mock('../src/mobile-state.js', () => ({
    isMobileView: vi.fn(() => true),
    getCurrentView: vi.fn(() => 'carte'),
    setCurrentView: vi.fn(),
    animateContainer: vi.fn(),
    pushMobileLevel: vi.fn(),
    resetMobileSlots: vi.fn(),
}));

vi.mock('../src/mobile-menu.js', () => ({
    renderMobileMenu: vi.fn(),
}));

// La carte, écran d'ouverture (PR 8).
vi.mock('../src/mobile-map.js', () => ({
    isMobileMapActive: vi.fn(() => false),
    mobileMapBack: vi.fn(),
    getResumeMobileMap: vi.fn(() => false),
    resumeMobileMap: vi.fn(),
    goHomeMap: vi.fn(),
}));

import { eventBus } from '../src/events.js';
import {
    getCurrentView,
    setCurrentView,
    pushMobileLevel,
    animateContainer,
    resetMobileSlots,
} from '../src/mobile-state.js';
import { renderMobileMenu } from '../src/mobile-menu.js';
import { goHomeMap } from '../src/mobile-map.js';
import { initMobileNavListeners, switchMobileView } from '../src/mobile-nav.js';

// Le dock du Menu : les quatre boutons de la carte (PR 8).
function setupMobileDOM() {
    document.body.innerHTML = `
        <div id="mobile-header-slot"></div>
        <div id="mobile-main-container"></div>
        <div id="mobile-view-footer"></div>
        <div id="mobile-dock"></div>
        <button class="mobile-nav-btn" id="btn-mobile-map">Carte</button>
        <button class="mobile-nav-btn" id="btn-mobile-filter">Filtre</button>
        <button class="mobile-nav-btn" data-view="add-poi">Ajout</button>
        <button class="mobile-nav-btn" data-view="actions">Menu</button>
    `;
}

beforeEach(() => {
    setupMobileDOM();
    vi.clearAllMocks();
    getCurrentView.mockReturnValue('carte');
});

afterEach(() => {
    document.body.innerHTML = '';
});

// ─────────────────────────────────────────────────────────────────────────────
describe('initMobileNavListeners', () => {
    it('le Menu demandé par la carte (« mobile:switch-view »)', () => {
        initMobileNavListeners();
        expect(eventBus.on).toHaveBeenCalledWith('mobile:switch-view', expect.any(Function));
    });

    it('un circuit scanné ou reçu par lien : son écran, sur la carte', () => {
        initMobileNavListeners();
        const call = eventBus.on.mock.calls.find(([name]) => name === 'mobile:open-circuit');
        expect(call).toBeTruthy();
        call[1]('c1');
        expect(goHomeMap).toHaveBeenCalledWith({ circuit: 'c1' });
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('switchMobileView — le Menu', () => {
    it('rendu sur sa propre entrée, dans le conteneur vidé', () => {
        const container = document.getElementById('mobile-main-container');
        container.innerHTML = '<p>old content</p>';
        switchMobileView('actions');
        expect(pushMobileLevel).toHaveBeenCalledWith('actions');
        expect(setCurrentView).toHaveBeenCalledWith('actions');
        expect(container.innerHTML).toBe('');
        expect(animateContainer).toHaveBeenCalledWith(container);
        expect(resetMobileSlots).toHaveBeenCalled();
        expect(renderMobileMenu).toHaveBeenCalledTimes(1);
    });

    it('déjà affiché : rien de poussé (anti-doublon), le Menu se redessine', () => {
        getCurrentView.mockReturnValue('actions');
        switchMobileView('actions');
        expect(pushMobileLevel).not.toHaveBeenCalled();
        expect(renderMobileMenu).toHaveBeenCalledTimes(1);
    });

    it('le bouton Menu du dock est allumé', () => {
        switchMobileView('actions');
        const menu = document.querySelector('.mobile-nav-btn[data-view="actions"]');
        const add = document.querySelector('.mobile-nav-btn[data-view="add-poi"]');
        expect(menu.classList.contains('active')).toBe(true);
        expect(add.classList.contains('active')).toBe(false);
    });
});

describe('switchMobileView — « Ajout » et les vues parties', () => {
    it('« Ajout » : la carte, puis « Nouveau lieu » sur elle', () => {
        switchMobileView('add-poi');
        expect(goHomeMap).toHaveBeenCalledWith('add');
        expect(setCurrentView).not.toHaveBeenCalled();
        expect(renderMobileMenu).not.toHaveBeenCalled();
    });

    it('« Mes Circuits » ou la Recherche (retirées à la PR 8b) : rien', () => {
        switchMobileView('circuits');
        switchMobileView('search');
        expect(goHomeMap).not.toHaveBeenCalled();
        expect(setCurrentView).not.toHaveBeenCalled();
        expect(pushMobileLevel).not.toHaveBeenCalled();
    });
});
