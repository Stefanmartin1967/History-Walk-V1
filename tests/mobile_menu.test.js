// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Hoisted shared state pour capturer les callbacks eventBus enregistrés à l'import
const _hoisted = vi.hoisted(() => ({ adminToggleCallback: null, walkNotes: 0, updateReady: false, applyUpdate: vi.fn() }));
vi.mock('../src/app-update.js', () => ({ isUpdateReady: () => _hoisted.updateReady, applyUpdate: _hoisted.applyUpdate }));

// --- Mocks (hoisted par vitest) ---
// Notes de balade d'un visiteur (PR B2) : le compte du menu.
vi.mock('../src/walk-notes.js', () => ({ walkNoteCount: () => _hoisted.walkNotes }));

vi.mock('../src/state.js', () => {
    // Refonte PR 4 : mobile-menu lit aussi state.loadedFeatures / officialCircuits
    // / myCircuits / officialCircuitsStatus pour calculer les sous-titres
    // dynamiques (« X lieux visités · Y circuits faits »).
    const state = {
        isAdmin: false,
        loadedFeatures: [],
        officialCircuits: [],
        myCircuits: [],
        officialCircuitsStatus: {}
    };
    // Page Facebook de la destination active (une par destination, 09/11/2026).
    const getActiveDestinationFacebook = vi.fn(() => 'https://www.facebook.com/profile.php?id=1');
    return { state, APP_VERSION: '4.2.0', getActiveDestinationFacebook };
});

vi.mock('../src/ui-dom.js', () => ({
    DOM: {
        restoreLoader: { click: vi.fn() },
        geojsonLoader: { click: vi.fn() }
    }
}));

vi.mock('../src/lucide-icons.js', () => ({
    createIcons: vi.fn(),
    appIcons: {}
}));

vi.mock('../src/toast.js', () => ({
    showToast: vi.fn()
}));

vi.mock('../src/modal.js', () => ({
    showConfirm: vi.fn()
}));

vi.mock('../src/fileManager.js', () => ({
    saveUserData: vi.fn()
}));

vi.mock('../src/database.js', () => ({
    deleteDatabase: vi.fn()
}));

vi.mock('../src/sync.js', () => ({
    startGenericScanner: vi.fn()
}));

vi.mock('../src/statistics.js', () => ({
    showStatisticsModal: vi.fn()
}));

vi.mock('../src/admin.js', () => ({
    showAdminLoginModal: vi.fn(),
    logoutAdmin: vi.fn()
}));

vi.mock('../src/admin-control-center.js', () => ({
    openControlCenter: vi.fn()
}));

vi.mock('../src/save-modal-ui.js', () => ({
    openSaveModal: vi.fn()
}));

vi.mock('../src/theme.js', () => ({
    cycleTheme: vi.fn(),
    getCurrentTheme: vi.fn(() => 'maritime'),
    THEME_LABELS: { maritime: 'Maritime', desert: 'Désert', oasis: 'Oasis', night: 'Nuit' }
}));

vi.mock('../src/events.js', () => ({
    eventBus: {
        emit: vi.fn(),
        on: vi.fn((event, cb) => {
            if (event === 'admin:mode-toggled') {
                _hoisted.adminToggleCallback = cb;
            }
        }),
        off: vi.fn()
    }
}));

vi.mock('../src/mobile-state.js', () => ({
    getCurrentView: vi.fn(() => 'actions'),
    isMobileView: vi.fn(() => true),
    setMobileHeaderSlot: vi.fn((html) => {
        const slot = document.getElementById('mobile-header-slot');
        if (slot) slot.innerHTML = html || '';
    }),
    clearMobileViewFooter: vi.fn()
}));


import { state, getActiveDestinationFacebook } from '../src/state.js';
import { DOM } from '../src/ui-dom.js';
import { showStatisticsModal } from '../src/statistics.js';
import { startGenericScanner } from '../src/sync.js';
import { deleteDatabase } from '../src/database.js';
import { showConfirm } from '../src/modal.js';
import { showAdminLoginModal, logoutAdmin } from '../src/admin.js';
import { openControlCenter } from '../src/admin-control-center.js';
import { openSaveModal } from '../src/save-modal-ui.js';
import { eventBus } from '../src/events.js';
import { getCurrentView, isMobileView } from '../src/mobile-state.js';
import { renderMobileMenu } from '../src/mobile-menu.js';

beforeEach(() => {
    document.body.innerHTML = '<div id="mobile-main-container"></div>';
    state.isAdmin = false;
    vi.clearAllMocks();
    // Stub window.open (BMC link). location.reload is NOT spied because jsdom
    // makes reload non-configurable and `vi.spyOn` would throw. The reload call
    // logs a "Not implemented: navigation" warning but does not throw.
    vi.spyOn(window, 'open').mockImplementation(() => null);
    getCurrentView.mockReturnValue('actions');
    isMobileView.mockReturnValue(true);
    getActiveDestinationFacebook.mockReturnValue('https://www.facebook.com/profile.php?id=1');
});

afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
});

// ─────────────────────────────────────────────────────────────────────────────
// 18/10/2026 : « N lieux visités » ne compte que les lieux montrés à
// l'utilisateur (poi-visibility.js) — un lieu visité puis supprimé en sort.
describe('renderMobileMenu — sous-titre du Carnet', () => {
    afterEach(() => {
        state.loadedFeatures = [];
        state.hiddenPoiIds = [];
    });

    it('un lieu visité puis supprimé ne compte plus', () => {
        state.loadedFeatures = [
            { properties: { HW_ID: 'p1', userData: { vu: true } } },
            { properties: { HW_ID: 'p2', userData: { vu: true } } },
            { properties: { HW_ID: 'p3' } },
        ];
        state.hiddenPoiIds = ['p2'];
        renderMobileMenu();
        expect(document.getElementById('mob-action-stats').textContent).toContain('1 lieu visité');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('renderMobileMenu — render structure', () => {
    it('rend les 6 boutons standards (non-admin) — Sauvegarder dans Outils (PR2 dissolution Mon Espace), GeoJSON déplacé en GOD MODE', () => {
        renderMobileMenu();
        expect(document.getElementById('mob-action-stats')).not.toBeNull();
        expect(document.getElementById('mob-action-backup')).not.toBeNull();
        expect(document.getElementById('mob-action-scan')).not.toBeNull();
        expect(document.getElementById('mob-action-reset')).not.toBeNull();
        expect(document.getElementById('mob-action-theme')).not.toBeNull();
        expect(document.getElementById('mob-action-bmc')).not.toBeNull();
        // Mon Espace retiré en PR2 dissolution (06/06/2026) — la Sauvegarde
        // a migré dans la section Outils sous l'id `mob-action-backup`.
        expect(document.getElementById('mob-action-mon-espace')).toBeNull();
        // Sauvegarder/Restaurer historiques retirés du menu mobile (option A, PR #511) —
        // toujours valable : pas de bouton dédié `mob-action-save`/`mob-action-restore`.
        expect(document.getElementById('mob-action-save')).toBeNull();
        expect(document.getElementById('mob-action-restore')).toBeNull();
        // Charger Destination (GeoJSON) retiré du menu mobile (PR PC-1) :
        // déplacé dans le menu GOD MODE desktop (admin-only, usage dev).
        expect(document.getElementById('mob-action-geojson')).toBeNull();
    });

    it('section admin absente si !state.isAdmin', () => {
        state.isAdmin = false;
        renderMobileMenu();
        expect(document.getElementById('mob-action-admin-login')).toBeNull();
        expect(document.getElementById('mob-action-admin-control-center')).toBeNull();
    });

    it('section admin présente si state.isAdmin — 2 items (Déconnexion + CC)', () => {
        // Followup #5 post-chantier mobile : section admin réduite de 6 à 2 items.
        // Publier modifs / Data Manager / Scout / Token sont retirés (CC = point
        // d'entrée unique pour ces actions, ou outils PC-only).
        state.isAdmin = true;
        renderMobileMenu();
        expect(document.getElementById('mob-action-admin-login')).not.toBeNull();
        expect(document.getElementById('mob-action-admin-control-center')).not.toBeNull();
        expect(document.getElementById('mob-action-admin-quick-publish')).toBeNull();
        expect(document.getElementById('mob-action-admin-datamanager')).toBeNull();
        expect(document.getElementById('mob-action-admin-scout')).toBeNull();
        expect(document.getElementById('mob-action-admin-config-token')).toBeNull();
    });

    it("« Changer de destination » : pas pour un visiteur, sauf avec le lien d'essai", () => {
        renderMobileMenu();
        expect(document.getElementById('mob-action-switch-dest')).toBeNull();
        localStorage.setItem('hw_essai', '1');
        renderMobileMenu();
        expect(document.getElementById('mob-action-switch-dest')).not.toBeNull();
        expect(document.getElementById('mob-action-admin-control-center')).toBeNull();
        state.isAdmin = true;
        renderMobileMenu();
        expect(document.querySelectorAll('#mob-action-switch-dest')).toHaveLength(1);
        localStorage.removeItem('hw_essai');
    });

    it("« Nouvelle carte (essai) » est partie : la carte est l'écran d'ouverture (PR 8)", () => {
        state.isAdmin = true;
        renderMobileMenu();
        expect(document.getElementById('mob-action-new-map')).toBeNull();
        expect(document.getElementById('mobile-main-container').textContent).not.toContain('Nouvelle carte');
    });

    it('inclut APP_VERSION dans le footer', () => {
        renderMobileMenu();
        // Refonte PR 4 : .mobile-version-footer → .menu-version (sections groupées).
        const footer = document.querySelector('.menu-version');
        expect(footer.textContent).toContain('4.2.0');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('renderMobileMenu — listeners boutons standards', () => {
    it('click "Stats" → showStatisticsModal()', () => {
        renderMobileMenu();
        document.getElementById('mob-action-stats').click();
        expect(showStatisticsModal).toHaveBeenCalled();
    });

    it('click "Scanner" → startGenericScanner()', () => {
        renderMobileMenu();
        document.getElementById('mob-action-scan').click();
        expect(startGenericScanner).toHaveBeenCalled();
    });

    it('click "Sauvegarder" → openSaveModal()', () => {
        renderMobileMenu();
        document.getElementById('mob-action-backup').click();
        expect(openSaveModal).toHaveBeenCalled();
    });

    it('click "Vider données" confirmé → deleteDatabase appelé (reload ignoré : jsdom)', async () => {
        showConfirm.mockResolvedValueOnce(true);
        renderMobileMenu();
        document.getElementById('mob-action-reset').click();
        // Attendre la résolution de la promise async
        await vi.waitFor(() => expect(deleteDatabase).toHaveBeenCalled());
        // location.reload est appelé après mais non testable en jsdom (warning navigation seulement)
    });

    it('click "Vider données" annulé → no-op (pas de deleteDatabase)', async () => {
        showConfirm.mockResolvedValueOnce(false);
        renderMobileMenu();
        document.getElementById('mob-action-reset').click();
        // Attendre que la promise se résolve
        await Promise.resolve();
        await Promise.resolve();
        expect(deleteDatabase).not.toHaveBeenCalled();
    });

    it('click "Soutenir le projet" → window.open BMC URL, SYNCHRONE', () => {
        renderMobileMenu();
        document.getElementById('mob-action-bmc').click();
        // Synchrone volontairement : différer l'ouverture derrière l'import
        // dynamique la sortirait du geste utilisateur et l'exposerait au blocage
        // de pop-up. Ne pas « moderniser » ce test avec un await.
        expect(window.open).toHaveBeenCalledWith('https://www.buymeacoffee.com/heripia', '_blank');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 09/11/2026 : une page Facebook par destination (destinations.json `facebook`).
describe('renderMobileMenu — Page Facebook de la destination', () => {
    it('click "Page Facebook" → ouvre la page de la destination active', () => {
        getActiveDestinationFacebook.mockReturnValue('https://www.facebook.com/profile.php?id=61596398130361');
        renderMobileMenu();
        document.getElementById('mob-action-facebook').click();
        expect(window.open).toHaveBeenCalledWith('https://www.facebook.com/profile.php?id=61596398130361', '_blank', 'noopener,noreferrer');
    });

    it("destination sans page (Hammamet) → pas d'entrée « Page Facebook »", () => {
        getActiveDestinationFacebook.mockReturnValue('');
        renderMobileMenu();
        expect(document.getElementById('mob-action-facebook')).toBeNull();
        // Le reste de la section est toujours là.
        expect(document.getElementById('mob-action-legal-notice')).not.toBeNull();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('renderMobileMenu — listeners admin', () => {
    it('click "Admin login" (non-admin) → showAdminLoginModal', () => {
        state.isAdmin = false;
        renderMobileMenu();
        // Le bouton n'existe pas en mode non-admin (le bloc admin n'est pas rendu)
        // Donc on teste plutôt le scénario inverse : admin → logoutAdmin
        expect(document.getElementById('mob-action-admin-login')).toBeNull();
    });

    it('click "Admin login" (admin) → logoutAdmin', () => {
        state.isAdmin = true;
        renderMobileMenu();
        document.getElementById('mob-action-admin-login').click();
        expect(logoutAdmin).toHaveBeenCalled();
        expect(showAdminLoginModal).not.toHaveBeenCalled();
    });

    it('click "Centre de Contrôle" (admin) → openControlCenter', () => {
        state.isAdmin = true;
        renderMobileMenu();
        document.getElementById('mob-action-admin-control-center').click();
        expect(openControlCenter).toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('mobile-menu — eventBus listener admin:mode-toggled', () => {
    it('enregistre un listener pour "admin:mode-toggled" au top-level du module', () => {
        // Capturé via vi.hoisted lors de l'import initial (pas vidé par clearAllMocks)
        expect(typeof _hoisted.adminToggleCallback).toBe('function');
    });

    it('callback : re-render menu si view="actions" ET isMobileView()', () => {
        getCurrentView.mockReturnValue('actions');
        isMobileView.mockReturnValue(true);
        // Pré-remplir le DOM pour pouvoir détecter un re-render
        document.body.innerHTML = '<div id="mobile-main-container"></div>';

        _hoisted.adminToggleCallback();
        // Si re-render, mob-action-stats existe maintenant
        expect(document.getElementById('mob-action-stats')).not.toBeNull();
    });

    it('callback : PAS de re-render si view ≠ "actions"', () => {
        getCurrentView.mockReturnValue('search');
        isMobileView.mockReturnValue(true);
        document.body.innerHTML = '<div id="mobile-main-container"></div>';

        _hoisted.adminToggleCallback();
        // Container reste vide
        expect(document.getElementById('mob-action-stats')).toBeNull();
    });

    it('callback : PAS de re-render si !isMobileView()', () => {
        getCurrentView.mockReturnValue('actions');
        isMobileView.mockReturnValue(false);
        document.body.innerHTML = '<div id="mobile-main-container"></div>';

        _hoisted.adminToggleCallback();
        expect(document.getElementById('mob-action-stats')).toBeNull();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Une nouvelle version attend (25/12/2026).
describe('renderMobileMenu — « Mettre à jour »', () => {
    afterEach(() => { _hoisted.updateReady = false; });

    it('seulement quand une version est prête ; touchée, elle s\'applique', () => {
        renderMobileMenu();
        expect(document.getElementById('mob-action-update')).toBeNull();
        _hoisted.updateReady = true;
        renderMobileMenu();
        const entry = document.getElementById('mob-action-update');
        expect(entry.textContent).toContain('Mettre à jour');
        entry.click();
        expect(_hoisted.applyUpdate).toHaveBeenCalledTimes(1);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// « Saisie sur le terrain », PR B2 (19/12/2026) : les notes de balade d'un visiteur.
describe('renderMobileMenu — « Mes notes de balade »', () => {
    afterEach(() => { _hoisted.walkNotes = 0; });

    it('dans « Mon parcours », avec leur nombre, s\'il y en a', () => {
        _hoisted.walkNotes = 3;
        renderMobileMenu();
        const entry = document.getElementById('mob-action-walk-notes');
        expect(entry).not.toBeNull();
        expect(entry.textContent).toContain('Mes notes de balade');
        expect(entry.textContent).toContain('3 notes');
        expect(entry.closest('.menu-section').querySelector('.menu-section-label').textContent).toBe('Mon parcours');
    });

    it('absente sans note, et pour l\'admin (il les lit dans « À traiter »)', () => {
        renderMobileMenu();
        expect(document.getElementById('mob-action-walk-notes')).toBeNull();
        _hoisted.walkNotes = 2;
        state.isAdmin = true;
        renderMobileMenu();
        expect(document.getElementById('mob-action-walk-notes')).toBeNull();
    });
});
