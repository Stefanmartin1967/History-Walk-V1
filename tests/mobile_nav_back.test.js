// @vitest-environment jsdom

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';

// onHwBack : handler Back Android extrait de initMobileMode() (pattern
// proactif C7). Logique pure : lit state + mobile-state + la carte
// (mobile-map.js), qui est l'écran d'ouverture depuis la PR 8. Les anciennes
// pages (« Mes Circuits », la page d'un circuit, la Recherche, l'ancien suivi)
// sont parties à la PR 8b (08/12/2026).

vi.mock('../src/state.js', () => {
    const mod = ({
    state: {
        currentFeatureId: null,
        activeCircuitId: null,
        isAdmin: false
    },
});
    // Ajout 07/09/2026 : getActiveMapId lit le MEME etat mocke que le module,
    // pour qu'un test qui change currentMapId change aussi la cle resolue.
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || mod.state.destinations?.activeMapId || 'djerba';
    return mod;
});

vi.mock('../src/mobile-state.js', () => ({
    isMobileView: vi.fn(() => true),
    getCurrentView: vi.fn(() => 'carte'),
    setCurrentView: vi.fn(),
    animateContainer: vi.fn(),
    pushMobileLevel: vi.fn(),
    resetMobileSlots: vi.fn(),
}));

vi.mock('../src/ui-details.js', () => ({
    openDetailsPanel: vi.fn(),
    closeDetailsPanel: vi.fn()
}));

vi.mock('../src/events.js', () => ({
    eventBus: { emit: vi.fn(), on: vi.fn() }
}));

vi.mock('../src/mobile-menu.js', () => ({
    renderMobileMenu: vi.fn()
}));

vi.mock('../src/ui.js', () => ({ DOM: {} }));

// Carte d'essai (mobile-map.js, PR 1 de la nouvelle carte du téléphone,
// 06/12/2026) : le Back passe par elle quand elle est ouverte, et la rouvre
// depuis une fiche ouverte par son aperçu. Depuis la PR 5 (07/12/2026), le
// suivi lancé de l'écran d'un circuit vit sur la carte : son Back passe par
// elle (mobileMapBack). Depuis la PR 8 (08/12/2026), la carte est l'écran
// d'ouverture (goHomeMap).
vi.mock('../src/mobile-map.js', () => ({
    isMobileMapActive: vi.fn(() => false),
    mobileMapBack: vi.fn(),
    getResumeMobileMap: vi.fn(() => false),
    resumeMobileMap: vi.fn(),
    goHomeMap: vi.fn(),
}));

vi.mock('../src/data.js', () => ({
    getPoiId: vi.fn(),
    getPoiName: vi.fn(),
    addPoiFeature: vi.fn(),
    addPendingPoiFeature: vi.fn()
}));

vi.mock('../src/lucide-icons.js', () => ({
    createIcons: vi.fn(),
    appIcons: {}
}));

vi.mock('../src/map.js', () => ({ getIconForFeature: vi.fn() }));
vi.mock('../src/zones.js', () => ({ zonesData: { features: [] } }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: vi.fn() }));
vi.mock('../src/search.js', () => ({ getSearchResults: vi.fn(() => []) }));
vi.mock('../src/admin.js', () => ({ showAdminLoginModal: vi.fn() }));
vi.mock('../src/utils.js', () => ({
    escapeHtml: vi.fn(s => s),
    sanitizeHTML: vi.fn(s => s),
    isPointInPolygon: vi.fn(() => false)
}));

import { state } from '../src/state.js';
import { isMobileView, getCurrentView, setCurrentView, pushMobileLevel } from '../src/mobile-state.js';
import { closeDetailsPanel } from '../src/ui-details.js';
import { renderMobileMenu } from '../src/mobile-menu.js';
import { onHwBack, switchMobileView } from '../src/mobile-nav.js';
import {
    isMobileMapActive, mobileMapBack, getResumeMobileMap, resumeMobileMap, goHomeMap,
} from '../src/mobile-map.js';

describe('onHwBack (bouton Back Android)', () => {
    beforeEach(() => {
        // switchMobileView() touche #mobile-main-container — doit exister
        document.body.innerHTML = '<div id="mobile-main-container"></div>';
        vi.clearAllMocks();
        vi.useFakeTimers();
        isMobileView.mockReturnValue(true);
        getCurrentView.mockReturnValue('carte');
        state.currentFeatureId = null;
        state.activeCircuitId = null;
        isMobileMapActive.mockReturnValue(false);
        getResumeMobileMap.mockReturnValue(false);
    });

    afterEach(() => {
        // Vider les timers en attente pour reset le flag _backHandled entre tests
        vi.runAllTimers();
        vi.useRealTimers();
    });

    describe('Secours, sans reprise notée', () => {
        it('une fiche ouverte : elle se ferme, la carte revient', () => {
            state.currentFeatureId = 'poi1';

            onHwBack();

            expect(closeDetailsPanel).toHaveBeenCalledTimes(1);
            expect(goHomeMap).toHaveBeenCalledWith();
        });

        it('le Menu : la carte revient', () => {
            getCurrentView.mockReturnValue('actions');

            onHwBack();

            expect(closeDetailsPanel).not.toHaveBeenCalled();
            expect(goHomeMap).toHaveBeenCalledWith();
        });
    });

    describe('No-op', () => {
        it('non-mobile → aucun effet métier (flag posé quand même)', () => {
            isMobileView.mockReturnValue(false);
            state.currentFeatureId = 'poi1';
            state.activeCircuitId = 'c1';

            onHwBack();

            expect(closeDetailsPanel).not.toHaveBeenCalled();
            expect(goHomeMap).not.toHaveBeenCalled();
        });

        it('la carte pas encore ouverte (démarrage), rien de posé → aucun effet', () => {
            onHwBack();

            expect(closeDetailsPanel).not.toHaveBeenCalled();
            expect(goHomeMap).not.toHaveBeenCalled();
            expect(setCurrentView).not.toHaveBeenCalled();
        });
    });

    describe('Déduplication', () => {
        it('2 appels synchrones → seul le 1er agit (flag 100 ms)', () => {
            getCurrentView.mockReturnValue('actions');

            onHwBack();
            onHwBack(); // ignoré : _backHandled actif

            expect(goHomeMap).toHaveBeenCalledTimes(1);

            // Après 100 ms, le flag se reset → nouvel appel agit à nouveau
            vi.advanceTimersByTime(100);
            onHwBack();

            expect(goHomeMap).toHaveBeenCalledTimes(2);
        });
    });

    describe('La carte (mobile-map.js)', () => {
        it("carte ouverte → mobileMapBack, rien d'autre", () => {
            isMobileMapActive.mockReturnValue(true);
            getCurrentView.mockReturnValue('actions');

            onHwBack();

            expect(mobileMapBack).toHaveBeenCalledTimes(1);
            expect(setCurrentView).not.toHaveBeenCalled();
            expect(closeDetailsPanel).not.toHaveBeenCalled();
        });

        it("fiche ouverte par l'aperçu de la carte → la fiche se ferme, la carte revient", () => {
            getResumeMobileMap.mockReturnValue('fiche');
            state.currentFeatureId = 'poi1';

            onHwBack();

            expect(closeDetailsPanel).toHaveBeenCalledTimes(1);
            expect(resumeMobileMap).toHaveBeenCalledTimes(1);
            expect(mobileMapBack).not.toHaveBeenCalled();
        });

        it('fiche déjà fermée sans le Back (sa corbeille) : le Back qui suit rend la carte (PR 8)', () => {
            getResumeMobileMap.mockReturnValue('fiche');
            state.currentFeatureId = null;

            onHwBack();

            expect(closeDetailsPanel).not.toHaveBeenCalled();
            expect(resumeMobileMap).toHaveBeenCalledTimes(1);
        });

        it('le Menu posé sur la carte → la carte revient (PR 8)', () => {
            getResumeMobileMap.mockReturnValue('view');
            getCurrentView.mockReturnValue('actions');

            onHwBack();

            expect(resumeMobileMap).toHaveBeenCalledTimes(1);
            expect(closeDetailsPanel).not.toHaveBeenCalled();
        });

        it('une vue inconnue (les anciennes pages, PR 8b) : rien ne se passe', () => {
            switchMobileView('circuits');
            switchMobileView('search');

            expect(goHomeMap).not.toHaveBeenCalled();
            expect(setCurrentView).not.toHaveBeenCalled();
            expect(pushMobileLevel).not.toHaveBeenCalled();
        });

        it('« Ajout » : la carte, puis « Nouveau lieu » sur elle (PR 8)', () => {
            switchMobileView('add-poi');

            expect(goHomeMap).toHaveBeenCalledWith('add');
            expect(pushMobileLevel).not.toHaveBeenCalled();
        });

        it('le Menu : sa vue, sur sa propre entrée', () => {
            getCurrentView.mockReturnValue('carte');
            switchMobileView('actions');

            expect(pushMobileLevel).toHaveBeenCalledWith('actions');
            expect(setCurrentView).toHaveBeenCalledWith('actions');
            expect(renderMobileMenu).toHaveBeenCalledTimes(1);
            expect(goHomeMap).not.toHaveBeenCalled();
        });
    });
});
