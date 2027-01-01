// @vitest-environment jsdom
//
// La fiche du téléphone ouverte depuis l'aperçu de la nouvelle carte (PR 6 du
// chantier « carte du téléphone », plan validé par Stefan le 07/12/2026 : « Oui,
// on part ») : sa croix et sa poignée rendent la carte avec l'aperçu (le Back,
// que reçoit mobile-nav), au lieu de rendre la liste des circuits. Ailleurs, la
// croix ferme la fiche comme avant. Le geste : fiche_pull.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/events.js', () => ({
    eventBus: { on: vi.fn(), emit: vi.fn(), off: vi.fn() },
}));

vi.mock('../src/state.js', () => {
    const mod = ({
    state: {
        isAdmin: false,
        currentFeatureId: null,
        currentCircuitIndex: null,
        currentMapId: 'djerba',
        loadedFeatures: [],
        userData: {},
    },
    setCurrentFeatureId: vi.fn(),
    setCurrentCircuitIndex: vi.fn(),
    setPoiFilterFromSearch: vi.fn(),
    getActiveDestinationName: vi.fn(() => 'Djerba'),
});
    // Ajout 07/09/2026 : getActiveMapId lit le MEME etat mocke que le module,
    // pour qu'un test qui change currentMapId change aussi la cle resolue.
    mod.DEFAULT_MAP_ID = 'djerba';
    mod.getActiveMapId = () => mod.state.currentMapId || mod.state.destinations?.activeMapId || 'djerba';
    return mod;
});

vi.mock('../src/data.js', () => ({
    getPoiId: (f) => f?.properties?.HW_ID,
    getPatrimonialName: vi.fn(),
    updatePoiData: vi.fn((poiId, key, value) => {
        // Reflète le vrai comportement (toujours local, cf. data.js) pour que
        // le test de non-régression sur l'hydratation ait un state cohérent.
        return Promise.resolve();
    }),
    updatePoiCoordinates: vi.fn(),
}));

vi.mock('../src/tts.js', () => ({ speakText: vi.fn(), followPlace: vi.fn() }));
vi.mock('../src/mobile-state.js', () => ({
    isMobileView: vi.fn(() => true),
    pushMobileLevel: vi.fn(),
    animateContainer: vi.fn(),
    setMobileHeaderSlot: (html) => { document.getElementById('mobile-header-slot').innerHTML = html || ''; },
    setMobileViewFooter: vi.fn(),
}));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));

// La fiche du téléphone : son haut (avec la croix), son corps, sa barre.
const buildHTMLMock = vi.fn((feature) => ({
    header: `<div class="poi-mobile-header"><h1>${feature.properties.HW_ID}</h1>`
        + '<button class="poi-mobile-back" id="details-close-btn">x</button></div>',
    body: '<div class="poi-body"><div id="poi-hero" class="poi-hero is-empty"></div></div>',
    footer: '',
}));
vi.mock('../src/circuit-list-service.js', () => ({ countCircuitsOfPlace: () => 0 }));
vi.mock('../src/templates.js', () => ({ buildDetailsPanelHtml: (...a) => buildHTMLMock(...a) }));

vi.mock('../src/utils.js', () => ({ sanitizeHTML: vi.fn(s => s), openPoiOnMap: vi.fn() }));
vi.mock('../src/ui-photo-grid.js', () => ({ openPhotoGrid: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: vi.fn() }));
vi.mock('../src/ui-sidebar.js', () => ({ switchSidebarTab: vi.fn() }));
// vi.hoisted : les imports (donc l'exécution des factories vi.mock) sont
// traités avant tout code top-level ordinaire — sans ça, `detailsPanelEl`
// serait encore undefined quand la factory ci-dessous s'exécute (même piège
// de TDZ que rencontré pour ui_details_photo_refresh.test.js).
const { detailsPanelEl, mobileContainerEl } = vi.hoisted(() => ({
    detailsPanelEl: document.createElement('div'),
    mobileContainerEl: document.createElement('div'),
}));
document.body.appendChild(detailsPanelEl);
document.body.appendChild(mobileContainerEl);
vi.mock('../src/ui-dom.js', () => ({
    DOM: { detailsPanel: detailsPanelEl, mobileMainContainer: mobileContainerEl },
}));
vi.mock('../src/database.js', () => ({
    getPoiPhotos: vi.fn(() => Promise.resolve([])),
    getPendingAdminPhotos: vi.fn(() => Promise.resolve([])),
}));
vi.mock('../src/work-photos.js', () => ({ getWorkPhotosById: vi.fn(() => []), loadWorkPhotoBlob: vi.fn() }));
// Synchronisation par version (18/11/2026) : la décision et l'envoi sont dans
// note-sync.js (testés à part) ; ici, seulement le câblage de la fiche.
vi.mock('../src/note-sync.js', () => ({
    noteEdited: vi.fn(() => Promise.resolve('push')),
    syncNote: vi.fn(() => Promise.resolve('none')),
}));
vi.mock('../src/note-conflict-ui.js', () => ({ openNoteConflict: vi.fn() }));
vi.mock('../src/github-sync.js', () => ({ getStoredToken: vi.fn(() => null) }));
vi.mock('../src/access-point-editor.js', () => ({ startAccessPointPlacement: vi.fn() }));
vi.mock('../src/help-popover.js', () => ({ configureHelp: vi.fn(), attachHelp: vi.fn() }));
vi.mock('../src/help-content.js', () => ({ GUIDE_LIRE_LIEU: {} }));

import { state } from '../src/state.js';
import { eventBus } from '../src/events.js';
import { openDetailsPanel, closeDetailsPanel } from '../src/ui-details.js';

const feature = (id) => ({ properties: { HW_ID: id }, geometry: { coordinates: [0, 0] } });
const closeBtn = () => document.getElementById('details-close-btn');
const grip = () => document.querySelector('#mobile-header-slot .fiche-grip');

beforeEach(() => {
    vi.clearAllMocks();
    document.body.innerHTML = '';
    const container = document.createElement('div');
    container.id = 'mobile-container';
    container.innerHTML = '<div id="mobile-header-slot"></div>';
    document.body.appendChild(container);
    document.body.appendChild(detailsPanelEl);
    document.body.appendChild(mobileContainerEl);
    state.currentFeatureId = null;
    state.userData = {};
    state.loadedFeatures = [feature('HW-1'), feature('HW-2')];
});

describe('la fiche venue de l\'aperçu de la nouvelle carte', () => {
    it('sa croix et sa poignée rendent la carte (onMobileClose), sans fermer la fiche elles-mêmes', () => {
        const onMobileClose = vi.fn();
        openDetailsPanel(0, null, { onMobileClose });
        expect(grip()).not.toBeNull();
        closeBtn().click();
        grip().click();
        expect(onMobileClose).toHaveBeenCalledTimes(2);
        expect(eventBus.emit).not.toHaveBeenCalledWith('details-panel:closed');
    });

    it('fermée (le Back) : plus de poignée ; ouverte ensuite d\'ailleurs, la croix ferme la fiche', () => {
        const onMobileClose = vi.fn();
        openDetailsPanel(0, null, { onMobileClose });
        closeDetailsPanel();
        expect(grip()).toBeNull();
        openDetailsPanel(1);
        expect(grip()).toBeNull();
        closeBtn().click();
        expect(onMobileClose).not.toHaveBeenCalled();
        expect(eventBus.emit).toHaveBeenCalledWith('details-panel:closed');
        // Rien n'est redessiné dessous : l'ancienne liste est partie (PR 8b).
        expect(eventBus.emit).not.toHaveBeenCalledWith('mobile:render-circuits-list');
    });

    it('sans fermeture donnée, sur son entrée (#p) : la croix fait le Back, comme le téléphone (PR 8)', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        history.replaceState(null, '', '#p');
        openDetailsPanel(1);
        closeBtn().click();
        expect(back).toHaveBeenCalledTimes(1);
        expect(eventBus.emit).not.toHaveBeenCalledWith('details-panel:closed'); // onHwBack la fermera
        history.replaceState(null, '', location.pathname);
        back.mockRestore();
    });
});
