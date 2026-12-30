// @vitest-environment jsdom

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// --- Mocks (hoisted par vitest) ---
vi.mock('../src/state.js', () => {
    const state = {
        currentMapId: 'djerba',
        currentCircuit: [],
        activeCircuitId: null,
        myCircuits: [],
        officialCircuits: [],
        loadedFeatures: [],
        userData: {},
        testedCircuits: {},
        officialCircuitsStatus: {},
        currentFeatureId: null,
        currentCircuitIndex: null,
        customDraftName: null,
        isAdmin: false,
        isCircuitCreationMode: false,
        editingMode: false,
        routeBasisKey: null
    };
    return {
        state,
        MAX_CIRCUIT_POINTS: 30,
        setCircuitCreationMode: vi.fn(),
        setEditingMode: vi.fn(v => { state.editingMode = v; }),
        addPoiToCurrentCircuit: vi.fn((f, i = state.currentCircuit.length) => { state.currentCircuit.splice(i, 0, f); }),
        resetCurrentCircuit: vi.fn(() => { state.currentCircuit = []; }),
        addMyCircuit: vi.fn(),
        updateMyCircuit: vi.fn(),
        setTestedCircuits: vi.fn(),
        setActiveCircuitId: vi.fn(id => { state.activeCircuitId = id; }),
        setTestedCircuit: vi.fn(),
        setOfficialCircuitStatus: vi.fn(),
        setOfficialCircuitsStatusUpdatedAt: vi.fn(v => { state.officialCircuitsStatusUpdatedAt = v; }),
        setCustomDraftName: vi.fn(name => { state.customDraftName = name; }),
        setCurrentFeatureId: vi.fn(),
        setCurrentCircuitIndex: vi.fn(),
        setCurrentCircuit: vi.fn(),
        DEFAULT_MAP_ID: 'djerba',
        // Lit le MEME etat mocke que le module : un test qui change
        // currentMapId change aussi la cle resolue.
        getActiveMapId: () => state.currentMapId || state.destinations?.activeMapId || 'djerba'
    };
});

vi.mock('../src/ui-dom.js', () => ({
    DOM: {
        circuitDescription: null,
        circuitTitleText: null
    }
}));

vi.mock('../src/ui-details.js', () => ({
    openDetailsPanel: vi.fn()
}));

vi.mock('../src/ui-sidebar.js', () => ({
    switchSidebarTab: vi.fn()
}));

vi.mock('../src/data.js', () => ({
    getPoiId: vi.fn(f => f?.properties?.HW_ID || f?.id),
    getPoiName: vi.fn(f => f?.properties?.name || 'Unknown'),
    getPatrimonialName: vi.fn(f => f?.properties?.name || 'Unknown'),
    applyFilters: vi.fn(),
    recomputeVu: vi.fn()
}));

vi.mock('../src/utils.js', () => ({
    getRealDistance: vi.fn(() => 0),
    getOrthodromicDistance: vi.fn(() => 0),
    escapeXml: (s) => String(s),
    // Réimplémentation locale de getPoiProp (cf. src/utils.js).
    getPoiProp: (feature, key) => {
        const p = feature?.properties;
        if (!p) return undefined;
        const uv = p.userData?.[key];
        return uv !== undefined ? uv : p[key];
    }
}));

vi.mock('../src/database.js', () => ({
    getAppState: vi.fn(),
    saveAppState: vi.fn(),
    saveCircuit: vi.fn(),
    batchSavePoiData: vi.fn()
}));

vi.mock('../src/mobile-state.js', () => ({
    isFollowActive: vi.fn(() => false),
    isMobileView: vi.fn(() => false)
}));

vi.mock('../src/circuit-view.js', () => ({
    renderCircuitList: vi.fn(),
    updateCircuitHeader: vi.fn(),
    updateCircuitForm: vi.fn()
}));

vi.mock('../src/net.js', () => ({
    fetchWithTimeout: vi.fn()
}));

vi.mock('../src/toast.js', () => ({
    showToast: vi.fn()
}));

vi.mock('../src/modal.js', () => ({
    showConfirm: vi.fn()
}));

// Retour du réseau vérifié (network-status.js) : abonnés notés pour les tests.
const net = vi.hoisted(() => ({ back: [] }));
vi.mock('../src/network-status.js', () => ({ onNetworkBack: (fn) => { net.back.push(fn); } }));
vi.mock('../src/circuit-photos-offline.js', () => ({ keepCircuitPhotosOffline: vi.fn() }));

vi.mock('../src/events.js', () => ({
    eventBus: { emit: vi.fn(), on: vi.fn(), off: vi.fn() }
}));

vi.mock('../src/gist-sync.js', () => ({
    pushToGist: vi.fn()
}));

vi.mock('../src/circuit-flags.js', () => ({
    markEditingStart: vi.fn()
}));

import { state, setOfficialCircuitStatus, setTestedCircuit, addMyCircuit, setCurrentCircuit, setActiveCircuitId, setCircuitCreationMode } from '../src/state.js';
import { DOM } from '../src/ui-dom.js';
import { getOrthodromicDistance } from '../src/utils.js';
import * as View from '../src/circuit-view.js';
import { showToast } from '../src/toast.js';
import { getAppState, saveAppState, saveCircuit, batchSavePoiData } from '../src/database.js';
import { recomputeVu, applyFilters } from '../src/data.js';
import { isMobileView, isFollowActive } from '../src/mobile-state.js';
import { eventBus } from '../src/events.js';
import { pushToGist } from '../src/gist-sync.js';
import {
    isCircuitTested,
    isCircuitCompleted,
    notifyCircuitChanged,
    generateCircuitName,
    getCircuitTitle,
    addPoiToCircuit,
    renderCircuitPanel,
    toggleLoop,
    isLooped,
    convertToDraft,
    setCircuitVisitedState,
    markCircuitPlacesSeen,
    loadCircuitFromIds,
    loadCircuitById,
    reloadMissingTraceOnReconnect,
    refreshActiveCircuitAfterSync,
    saveCircuitDraft,
    loadCircuitDraft,
    continueDraft,
    startEditing,
    clearCircuit,
    updateCircuitMetadata
} from '../src/circuit.js';
import { fetchWithTimeout } from '../src/net.js';
import { keepCircuitPhotosOffline } from '../src/circuit-photos-offline.js';
import { showConfirm } from '../src/modal.js';
import { getPendingDraft, noteCircuitDraft } from '../src/circuit-draft.js';
import { updateCircuitHeader } from '../src/circuit-view.js';
import { getRealDistance, getOrthodromicDistance } from '../src/utils.js';

function resetState() {
    state.currentMapId = 'djerba';
    state.currentCircuit = [];
    state.activeCircuitId = null;
    state.myCircuits = [];
    state.officialCircuits = [];
    state.loadedFeatures = [];
    state.userData = {};
    state.testedCircuits = {};
    state.officialCircuitsStatus = {};
    state.currentFeatureId = null;
    state.currentCircuitIndex = null;
    state.customDraftName = null;
    state.isAdmin = false;
    state.isCircuitCreationMode = false;
    state.editingMode = false;
    state.routeBasisKey = null;
    DOM.circuitDescription = null;
    DOM.circuitTitleText = null;
}

beforeEach(() => {
    resetState();
    vi.clearAllMocks();
});

// Helper to create a mock POI feature
function poi(id, name = id) {
    return { type: 'Feature', properties: { HW_ID: id, name }, geometry: null };
}

// ─────────────────────────────────────────────────────────────────────────────
describe('isCircuitTested', () => {
    it('retourne true si testedCircuits[id] === true', () => {
        state.testedCircuits = { 'c1': true };
        expect(isCircuitTested('c1')).toBe(true);
    });

    it('retourne false si testedCircuits[id] absent ou false', () => {
        state.testedCircuits = { 'c1': false };
        expect(isCircuitTested('c1')).toBe(false);
        expect(isCircuitTested('c2')).toBe(false);
    });

    it('coerce l\'ID en string (lookup avec ID numérique)', () => {
        state.testedCircuits = { '42': true };
        expect(isCircuitTested(42)).toBe(true);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('isCircuitCompleted', () => {
    it('retourne false pour null/undefined', () => {
        expect(isCircuitCompleted(null)).toBe(false);
        expect(isCircuitCompleted(undefined)).toBe(false);
    });

    it('officiel : lit officialCircuitsStatus[id]', () => {
        state.officialCircuitsStatus = { 'off1': true };
        expect(isCircuitCompleted({ id: 'off1', isOfficial: true })).toBe(true);
        expect(isCircuitCompleted({ id: 'off2', isOfficial: true })).toBe(false);
    });

    it('local : lit circuit.isCompleted directement', () => {
        expect(isCircuitCompleted({ id: 'loc1', isCompleted: true })).toBe(true);
        expect(isCircuitCompleted({ id: 'loc2', isCompleted: false })).toBe(false);
        expect(isCircuitCompleted({ id: 'loc3' })).toBe(false);
    });

    it('officiel ignore la propriété isCompleted directe (source = officialCircuitsStatus)', () => {
        state.officialCircuitsStatus = { 'off1': false };
        expect(isCircuitCompleted({ id: 'off1', isOfficial: true, isCompleted: true })).toBe(false);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('notifyCircuitChanged', () => {
    it('dispatch un CustomEvent "circuit:updated" avec detail.points et detail.activeId', () => {
        state.currentCircuit = [poi('p1')];
        state.activeCircuitId = 'c-active';

        const handler = vi.fn();
        window.addEventListener('circuit:updated', handler);
        notifyCircuitChanged();
        window.removeEventListener('circuit:updated', handler);

        expect(handler).toHaveBeenCalledTimes(1);
        const evt = handler.mock.calls[0][0];
        expect(evt.type).toBe('circuit:updated');
        expect(evt.detail.points).toEqual([poi('p1')]);
        expect(evt.detail.activeId).toBe('c-active');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Source unique du titre (en-tête, enregistrement, export GPX). Régression du
// 16/09/2026 : l'enregistrement relisait le titre dans le DOM, dont la référence
// devenait un nœud détaché après un renommage inline — l'ancien nom est parti à
// la publication.
describe('getCircuitTitle', () => {
    const saved = { id: 'c1', name: 'Nom enregistré', poiIds: ['p1', 'p2'] };

    it('consultation : le nom enregistré prime', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        state.customDraftName = 'Brouillon';
        expect(getCircuitTitle(saved)).toBe('Nom enregistré');
    });

    it('édition : le nom saisi (renommage inline) prime sur le nom enregistré', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        state.editingMode = true;
        state.customDraftName = 'Boucle via le mausolée';
        DOM.circuitTitleText = { textContent: 'Ancien nom (nœud détaché)' };
        expect(getCircuitTitle(saved)).toBe('Boucle via le mausolée');
    });

    it('édition sans renommage : nom auto (Q2)', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        state.editingMode = true;
        expect(getCircuitTitle(saved)).toBe("Circuit d'A à B");
    });

    it('création : nom saisi, sinon nom auto', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        expect(getCircuitTitle(null)).toBe("Circuit d'A à B");
        state.customDraftName = 'Mon titre';
        expect(getCircuitTitle(null)).toBe('Mon titre');
    });

    it('un nom enregistré « Nouveau Circuit… » ne compte pas', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        expect(getCircuitTitle({ ...saved, name: 'Nouveau Circuit 3' })).toBe("Circuit d'A à B");
    });

    it('sans argument : résout le circuit actif', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        state.myCircuits = [saved];
        state.activeCircuitId = 'c1';
        expect(getCircuitTitle()).toBe('Nom enregistré');
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('generateCircuitName', () => {
    it('retourne "Nouveau Circuit" si circuit vide', () => {
        state.currentCircuit = [];
        expect(generateCircuitName()).toBe('Nouveau Circuit');
    });

    it('retourne "Départ de X" si 1 seul POI', () => {
        state.currentCircuit = [poi('p1', 'Houmt Souk')];
        expect(generateCircuitName()).toBe('Départ de Houmt Souk');
    });

    it('retourne "Circuit de A à B" pour 2 POIs distincts (pas de milieu)', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'B')];
        expect(generateCircuitName()).toBe("Circuit d'A à B");
    });

    it('retourne "Circuit de A à B" pour 3+ POIs distincts (sans « via »)', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'M'), poi('p3', 'B')];
        expect(generateCircuitName()).toBe("Circuit d'A à B");
    });

    it('retourne "Boucle autour de X" si départ === arrivée et pas de milieu distinct', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p1', 'A')];
        expect(generateCircuitName()).toBe("Boucle autour d'A");
    });

    it('retourne "Boucle autour de A" si départ === arrivée (3+ POIs, sans « via »)', () => {
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'M'), poi('p1', 'A')];
        expect(generateCircuitName()).toBe("Boucle autour d'A");
    });

    it('retombe sur "Boucle autour de A" si milieu = départ', () => {
        // 5 POIs, milieu (index 2) = même que départ
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'X'), poi('p1', 'A'), poi('p3', 'Y'), poi('p1', 'A')];
        expect(generateCircuitName()).toBe("Boucle autour d'A");
    });

    // 12/11/2026 : un nom = un fichier GPX publié, il doit être unique.
    it('nom déjà pris par un AUTRE circuit : « via » le lieu du milieu', () => {
        state.officialCircuits = [{ id: 'o1', name: "Boucle autour d'A", poiIds: [] }];
        state.activeCircuitId = null; // création
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'M'), poi('p1', 'A')];
        expect(generateCircuitName()).toBe("Boucle autour d'A via M");
    });

    it("le circuit en cours d'édition ne se gêne pas lui-même", () => {
        state.officialCircuits = [{ id: 'o1', name: "Boucle autour d'A", poiIds: [] }];
        state.activeCircuitId = 'o1';
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'M'), poi('p1', 'A')];
        expect(generateCircuitName()).toBe("Boucle autour d'A");
        state.activeCircuitId = null;
    });

    it('inclut un restaurant en extrémité (exclusion resto retirée le 07/06)', () => {
        // Un circuit qui finit à un resto DOIT le nommer ainsi : le nom décrit le
        // parcours réel. Avant, le resto était exclu → on nommait d'après une
        // étape du milieu (trompeur).
        const resto = { type: 'Feature', properties: { HW_ID: 'r1', name: 'Chez Adel', 'Catégorie': 'Restaurant' }, geometry: null };
        state.currentCircuit = [poi('p1', 'A'), poi('p2', 'M'), resto];
        expect(generateCircuitName()).toBe("Circuit d'A à Chez Adel");
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('addPoiToCircuit', () => {
    it('refuse l\'ajout en mode lecture seule (activeCircuitId présent) + toast info', () => {
        state.activeCircuitId = 'c1';
        const result = addPoiToCircuit(poi('p1'));
        expect(result).toBe(false);
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('lecture seule'),
            'info'
        );
    });

    it('refuse l\'ajout d\'un doublon (même ID que dernier POI du circuit)', () => {
        state.currentCircuit = [poi('p1')];
        const result = addPoiToCircuit(poi('p1'));
        expect(result).toBe(false);
    });

    it('refuse au-delà de MAX_CIRCUIT_POINTS (30) + toast warning', () => {
        // Remplir avec 30 POIs distincts
        state.currentCircuit = Array.from({ length: 30 }, (_, i) => poi(`p${i}`));
        const result = addPoiToCircuit(poi('p99'));
        expect(result).toBe(false);
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Maximum'),
            'warning'
        );
    });

    it('ajoute un POI normal et persiste via saveAppState("currentCircuit", ...)', () => {
        const feature = poi('p1', 'A');
        const result = addPoiToCircuit(feature);
        expect(result).toBe(true);
        expect(state.currentCircuit).toContain(feature);
        expect(saveAppState).toHaveBeenCalledWith('currentCircuit', state.currentCircuit);
    });

    // Lieux sur une ligne (km = x), distances mesurées : la vraie règle de step-place.js.
    describe('la place d\'un lieu ajouté', () => {
        const at = (id, x) => ({ ...poi(id, id.toUpperCase()), x });
        const ids = () => state.currentCircuit.map(f => f.properties.HW_ID);
        beforeEach(() => {
            getOrthodromicDistance.mockImplementation(list =>
                list.slice(1).reduce((s, f, i) => s + Math.abs(f.x - list[i].x) * 1000, 0));
        });
        afterEach(() => { getOrthodromicDistance.mockImplementation(() => 0); });

        it('entre deux étapes s\'il y raccourcit nettement ; « Mettre à la fin » le déplace', () => {
            state.currentCircuit = [at('a', 0), at('b', 5)];
            addPoiToCircuit(at('c', 2));
            expect(ids()).toEqual(['a', 'c', 'b']);
            const [message, , , action] = showToast.mock.calls.at(-1);
            expect(message).toBe('Ajouté entre 1 et 2.');
            action.onClick();
            expect(ids()).toEqual(['a', 'b', 'c']);
        });

        it('sinon à la fin, sans message ; une boucle garde son retour en dernier', () => {
            state.currentCircuit = [at('a', 0), at('b', 5)];
            showToast.mockClear();
            addPoiToCircuit(at('c', 8));
            expect(ids()).toEqual(['a', 'b', 'c']);
            expect(showToast).not.toHaveBeenCalled();
            toggleLoop();
            addPoiToCircuit(at('d', 9));
            expect(ids().at(0)).toBe('a');
            expect(ids().at(-1)).toBe('a');
            expect(ids()).toHaveLength(5);
        });

        it('recliquer le départ boucle ; un lieu déjà présent repasse à la fin', () => {
            state.currentCircuit = [at('a', 0), at('b', 5), at('c', 8)];
            expect(addPoiToCircuit(at('b', 5))).toBe(true);
            expect(ids()).toEqual(['a', 'b', 'c', 'b']);
            expect(addPoiToCircuit(at('a', 0))).toBe(true);
            expect(isLooped()).toBe(true);
            expect(addPoiToCircuit(at('a', 0))).toBe(false);
        });
    });

    it('étapes changées depuis le tracé : la distance repasse à vol d\'oiseau', () => {
        const [a, b] = [poi('a'), poi('b')];
        state.myCircuits = [{ id: 'c1', name: 'X', poiIds: ['a', 'z', 'b'], realTrack: [[0, 0], [1, 1]], ascend: 50 }];
        state.activeCircuitId = 'c1';
        state.editingMode = true;
        state.routeBasisKey = 'a|z|b';
        state.currentCircuit = [a, b];
        renderCircuitPanel();
        const shown = View.updateCircuitHeader.mock.calls.at(-1)[0];
        expect(shown.distanceText).toContain('à vol d\'oiseau');
        expect(shown.ascend).toBeNull();
        expect(shown.hasChanges).toBe(true);
    });

    it('« Boucler » ajoute le retour, puis le retire ; rien sous deux lieux', () => {
        state.currentCircuit = [poi('a')];
        toggleLoop();
        expect(state.currentCircuit).toHaveLength(1);
        state.currentCircuit = [poi('a'), poi('b')];
        toggleLoop();
        expect(isLooped()).toBe(true);
        toggleLoop();
        expect(state.currentCircuit).toHaveLength(2);
    });

    it('une étape retirée revient à sa place avec « Annuler »', () => {
        state.currentCircuit = [poi('a', 'A'), poi('b', 'B'), poi('c', 'C')];
        renderCircuitPanel();
        View.renderCircuitList.mock.calls.at(-1)[1].onAction('remove', 1);
        expect(state.currentCircuit).toHaveLength(2);
        const [message, , , action] = showToast.mock.calls.at(-1);
        expect(message).toBe('« B » retiré du circuit.');
        action.onClick();
        expect(state.currentCircuit.map(f => f.properties.HW_ID)).toEqual(['a', 'b', 'c']);
    });

    it('dispatch l\'event circuit:updated après ajout', () => {
        const handler = vi.fn();
        window.addEventListener('circuit:updated', handler);
        addPoiToCircuit(poi('p1'));
        window.removeEventListener('circuit:updated', handler);
        expect(handler).toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('convertToDraft', () => {
    it('no-op si aucun activeCircuitId (pas de toast, pas de side effect)', () => {
        state.activeCircuitId = null;
        convertToDraft();
        expect(showToast).not.toHaveBeenCalled();
    });

    it('OFFICIEL chez un non-admin : copie — reset activeCircuitId, customDraftName "(modifié)", toast info', () => {
        // Depuis le fix bug 2 du 07/06/2026 : le nom modifié est persisté via
        // setCustomDraftName (state) plutôt qu'écrit dans textContent
        // directement — sinon renderCircuitPanel l'écrasait avec
        // generateCircuitName. textContent reste donc la valeur d'origine ;
        // c'est customDraftName qui porte le suffixe « (modifié) ».
        state.activeCircuitId = 'o1';
        state.officialCircuits = [{ id: 'o1', name: 'Mon Circuit', poiIds: [] }];
        // Texte périmé : le nom de la copie vient du circuit, pas du DOM
        // (référence détachée après un renommage inline, 16/09/2026).
        DOM.circuitTitleText = { textContent: 'Titre périmé du DOM' };

        convertToDraft();

        expect(state.activeCircuitId).toBeNull();
        expect(state.customDraftName).toBe('Mon Circuit (modifié)');
        // La copie part du tracé de l'officiel (30/12/2026).
        expect(state.copiedCircuitId).toBe('o1');
        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Mode édition'),
            'info'
        );
        // Régression 13/09/2026 (test U5 de Stefan) : sans mode création, pas de
        // « Tracer l'itinéraire » ni d'ajout de lieu au clic avant un F5.
        expect(setCircuitCreationMode).toHaveBeenCalledWith(true);
    });

    // Régression C1 de l'audit (12/09/2026) : la copie « (modifié) » valait pour
    // tout non-admin, y compris sur SES circuits — chaque modification en créait
    // un nouveau à côté de l'original.
    it('son PROPRE circuit chez un non-admin : édition EN PLACE (id préservé, pas de copie)', () => {
        state.isAdmin = false;
        state.activeCircuitId = 'm1';
        state.currentCircuit = [poi('A'), poi('B')];
        state.myCircuits = [{ id: 'm1', name: 'Mon circuit', poiIds: ['A', 'B'], realTrack: [[1, 2], [3, 4]] }];
        DOM.circuitTitleText = { textContent: 'Mon circuit' };

        convertToDraft();

        expect(state.activeCircuitId).toBe('m1');
        expect(state.customDraftName).toBeNull();
        expect(state.editingMode).toBe(true);
        expect(state.routeBasisKey).toBe('A|B');
    });

    it('admin sur un OFFICIEL : édition en place', () => {
        state.isAdmin = true;
        state.activeCircuitId = 'o1';
        state.currentCircuit = [poi('A')];
        state.officialCircuits = [{ id: 'o1', name: 'Off', poiIds: ['A'] }];
        DOM.circuitTitleText = { textContent: 'Off' };

        convertToDraft();

        expect(state.activeCircuitId).toBe('o1');
        expect(state.editingMode).toBe(true);
    });

    it('CONSERVE le tracé réel et mémorise la base de péremption', () => {
        // Routing in-app : éditer ne jette plus le tracé (avant : realTrack=null).
        state.isAdmin = true;
        state.activeCircuitId = 'c1';
        state.currentCircuit = [poi('A'), poi('B'), poi('C')];
        state.myCircuits = [{ id: 'c1', name: 'Mon Circuit', poiIds: ['A', 'B', 'C'], realTrack: [[1, 2], [3, 4], [5, 6]] }];
        DOM.circuitTitleText = { textContent: 'Mon Circuit' };

        convertToDraft();

        expect(state.activeCircuitId).toBe('c1');          // ID préservé (mise à jour en place)
        expect(state.myCircuits[0].realTrack).toHaveLength(3); // tracé CONSERVÉ
        expect(state.routeBasisKey).toBe('A|B|C');         // base = séquence courante
        expect(state.editingMode).toBe(true);              // reste en mode 'create'
    });

    // 18/09/2026 : le badge « Vérifié » ne se décide plus à l'ouverture de
    // l'édition (retrait en mémoire seule, qui revenait au rechargement) mais à
    // la publication, selon les étapes (tested-sync.js).
    it('admin sur un officiel VÉRIFIÉ : ouvrir « Modifier » ne retire pas le badge', () => {
        state.isAdmin = true;
        state.activeCircuitId = 'o1';
        state.currentCircuit = [poi('A')];
        state.officialCircuits = [{ id: 'o1', name: 'Off', poiIds: ['A'] }];
        state.testedCircuits = { o1: true };
        DOM.circuitTitleText = { textContent: 'Off' };

        convertToDraft();

        expect(setTestedCircuit).not.toHaveBeenCalled();
    });

    it('sans tracé : pas de base de péremption', () => {
        state.isAdmin = true;
        state.activeCircuitId = 'c2';
        state.currentCircuit = [poi('A'), poi('B')];
        state.myCircuits = [{ id: 'c2', name: 'Sans tracé', poiIds: ['A', 'B'], realTrack: null }];
        DOM.circuitTitleText = { textContent: 'Sans tracé' };

        convertToDraft();

        expect(state.routeBasisKey).toBeNull();
        expect(state.editingMode).toBe(true);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('setCircuitVisitedState', () => {
    it('no-op si circuit introuvable (ni local ni officiel)', async () => {
        await setCircuitVisitedState('unknown-id', true);
        expect(setOfficialCircuitStatus).not.toHaveBeenCalled();
        expect(saveCircuit).not.toHaveBeenCalled();
        expect(eventBus.emit).not.toHaveBeenCalled();
    });

    it('officiel non-admin : setOfficialCircuitStatus + saveAppState status, PAS setTestedCircuit', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'Off Circuit', poiIds: [] }];
        state.isAdmin = false;

        await setCircuitVisitedState('off1', true);

        expect(setOfficialCircuitStatus).toHaveBeenCalledWith('off1', true);
        expect(saveAppState).toHaveBeenCalledWith(
            'official_circuits_status_djerba',
            state.officialCircuitsStatus
        );
        expect(setTestedCircuit).not.toHaveBeenCalled();
    });

    it('officiel admin : setOfficialCircuitStatus + setTestedCircuit + saveAppState x2', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'Off', poiIds: [] }];
        state.isAdmin = true;

        await setCircuitVisitedState('off1', true);

        expect(setOfficialCircuitStatus).toHaveBeenCalledWith('off1', true);
        expect(setTestedCircuit).toHaveBeenCalledWith('off1', true);
        expect(saveAppState).toHaveBeenCalledWith('official_circuits_status_djerba', expect.anything());
        expect(saveAppState).toHaveBeenCalledWith('tested_circuits_djerba', expect.anything());
    });

    // 18/09/2026 : les étapes marchées sont mémorisées au moment de cocher —
    // référence pour décider, à la publication, si le badge tient.
    it('officiel admin coché « fait » : mémorise les étapes marchées', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'Off', poiIds: ['p1', 'p2'] }];
        state.isAdmin = true;

        await setCircuitVisitedState('off1', true);

        expect(saveAppState).toHaveBeenCalledWith('tested_steps_djerba', { off1: ['p1', 'p2'] });
    });

    it('officiel admin décoché : oublie les étapes', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'Off', poiIds: ['p1'] }];
        state.isAdmin = true;
        // Implémentation ciblée (pas de « Once » : non consommée, elle fuirait
        // dans le test suivant).
        getAppState.mockImplementation(async k => (k === 'tested_steps_djerba' ? { off1: ['p1'], other: ['x'] } : undefined));
        try {
            await setCircuitVisitedState('off1', false);
            expect(saveAppState).toHaveBeenCalledWith('tested_steps_djerba', { other: ['x'] });
        } finally {
            getAppState.mockReset();
        }
    });

    // Fix 17/09/2026 : statut et contributions datés, pour que la synchro Gist
    // propage aussi un « pas fait ».
    it('officiel : date le changement de statut et la persiste', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'Off', poiIds: ['p1'] }];
        state.loadedFeatures = [poi('p1')];
        const before = Date.now();

        await setCircuitVisitedState('off1', false);

        expect(state.officialCircuitsStatusUpdatedAt.off1).toBeGreaterThanOrEqual(before);
        expect(saveAppState).toHaveBeenCalledWith('official_circuits_status_updated_djerba', state.officialCircuitsStatusUpdatedAt);
        expect(state.userData.p1.vuUpdatedAt).toBeGreaterThanOrEqual(before);
    });

    it('local : saveCircuit avec isCompleted MAJ', async () => {
        const local = { id: 'loc1', name: 'L', poiIds: [], isCompleted: false };
        state.myCircuits = [local];

        await setCircuitVisitedState('loc1', true);

        expect(local.isCompleted).toBe(true);
        expect(saveCircuit).toHaveBeenCalledWith(local);
    });

    it('officiel + shadow local : les deux MAJ', async () => {
        const off = { id: 'cx', name: 'O', poiIds: [] };
        const shadow = { id: 'cx', name: 'O-shadow', poiIds: [], isCompleted: false };
        state.officialCircuits = [off];
        state.myCircuits = [shadow];

        await setCircuitVisitedState('cx', true);

        expect(setOfficialCircuitStatus).toHaveBeenCalledWith('cx', true);
        expect(saveCircuit).toHaveBeenCalledWith(shadow);
        expect(shadow.isCompleted).toBe(true);
    });

    it('coerce circuitId numérique en string', async () => {
        const local = { id: '42', name: 'X', poiIds: [], isCompleted: false };
        state.myCircuits = [local];

        await setCircuitVisitedState(42, true);

        expect(saveCircuit).toHaveBeenCalledWith(local);
    });

    it('propagation POIs : ajoute circuitId dans visitedByCircuits + recomputeVu', async () => {
        const feature = poi('p1', 'A');
        state.loadedFeatures = [feature];
        state.myCircuits = [{ id: 'c1', name: 'C', poiIds: ['p1'], isCompleted: false }];

        await setCircuitVisitedState('c1', true);

        expect(feature.properties.userData.visitedByCircuits).toContain('c1');
        expect(recomputeVu).toHaveBeenCalled();
        expect(state.userData['p1']).toBe(feature.properties.userData);
    });

    it('propagation POIs : retire circuitId de visitedByCircuits quand isVisited=false', async () => {
        const feature = poi('p1', 'A');
        feature.properties.userData = { visitedByCircuits: ['c1', 'c2'] };
        state.loadedFeatures = [feature];
        state.myCircuits = [{ id: 'c1', name: 'C', poiIds: ['p1'], isCompleted: true }];

        await setCircuitVisitedState('c1', false);

        expect(feature.properties.userData.visitedByCircuits).toEqual(['c2']);
        expect(recomputeVu).toHaveBeenCalled();
    });

    // 30/12/2026 : circuit retracé, plus « fait », mais ces lieux ont été vus.
    it('décoché avec keepPlaces : la visite devient manuelle, un lieu jamais vu ne le devient pas', async () => {
        const vu = poi('p1', 'A');
        vu.properties.userData = { visitedByCircuits: ['c1'] };
        const jamaisVu = poi('p2', 'B');
        state.loadedFeatures = [vu, jamaisVu];
        state.myCircuits = [{ id: 'c1', name: 'C', poiIds: ['p1', 'p2'], isCompleted: true }];

        await setCircuitVisitedState('c1', false, { keepPlaces: true });

        expect(vu.properties.userData).toMatchObject({ vuManual: true, visitedByCircuits: [] });
        expect(jamaisVu.properties.userData.vuManual).toBeUndefined();
        expect(state.myCircuits[0].isCompleted).toBe(false);
    });

    it('markCircuitPlacesSeen : seuls les lieux donnés sont marqués, sans perdre leur overlay', async () => {
        const ajoute = poi('p1', 'A');
        const autre = poi('p2', 'B');
        state.loadedFeatures = [ajoute, autre];
        state.userData = { p1: { notes: 'à garder' } };

        await markCircuitPlacesSeen('c1', ['p1']);

        expect(state.userData.p1).toMatchObject({ notes: 'à garder', visitedByCircuits: ['c1'] });
        expect(autre.properties.userData).toBeUndefined();
    });

    it('batchSavePoiData + pushToGist appelés si updates', async () => {
        const feature = poi('p1', 'A');
        state.loadedFeatures = [feature];
        state.myCircuits = [{ id: 'c1', name: 'C', poiIds: ['p1'], isCompleted: false }];

        await setCircuitVisitedState('c1', true);

        expect(batchSavePoiData).toHaveBeenCalledWith('djerba', expect.arrayContaining([
            expect.objectContaining({ poiId: 'p1' })
        ]));
        expect(pushToGist).toHaveBeenCalled();
    });

    it('notifyCircuitChanged + circuit:list-updated quand activeCircuitId === circuitId', async () => {
        state.myCircuits = [{ id: 'c1', name: 'C', poiIds: [], isCompleted: false }];
        state.activeCircuitId = 'c1';

        const handler = vi.fn();
        window.addEventListener('circuit:updated', handler);
        await setCircuitVisitedState('c1', true);
        window.removeEventListener('circuit:updated', handler);

        expect(handler).toHaveBeenCalled();
        expect(eventBus.emit).toHaveBeenCalledWith('circuit:list-updated');
    });

    it('toast error + early return si saveAppState lance', async () => {
        state.officialCircuits = [{ id: 'off1', name: 'O', poiIds: ['p1'] }];
        state.loadedFeatures = [poi('p1', 'A')];
        saveAppState.mockRejectedValueOnce(new Error('IDB down'));

        await setCircuitVisitedState('off1', true);

        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Erreur'),
            'error'
        );
        // Propagation POIs ne doit pas avoir lieu
        expect(batchSavePoiData).not.toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
describe('loadCircuitFromIds', () => {
    it('no-op si inputString vide ou falsy', async () => {
        await loadCircuitFromIds('');
        await loadCircuitFromIds(null);
        await loadCircuitFromIds(undefined);
        expect(saveCircuit).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
    });

    it('parsing format URL "?import=ID1,ID2"', async () => {
        state.loadedFeatures = [poi('p1'), poi('p2')];
        isMobileView.mockReturnValueOnce(true); // évite renderCircuitPanel desktop

        await loadCircuitFromIds('https://example.com/?import=p1,p2');

        expect(saveCircuit).toHaveBeenCalledWith(expect.objectContaining({
            poiIds: ['p1', 'p2']
        }));
    });

    it('parsing format URL avec name : importedName décodé', async () => {
        state.loadedFeatures = [poi('p1')];
        isMobileView.mockReturnValueOnce(true);

        await loadCircuitFromIds('?import=p1&name=Mon%20Circuit');

        expect(saveCircuit).toHaveBeenCalledWith(expect.objectContaining({
            name: 'Mon Circuit'
        }));
    });

    it('parsing format Legacy "hw:ID1,ID2"', async () => {
        state.loadedFeatures = [poi('p1'), poi('p2')];
        isMobileView.mockReturnValueOnce(true);

        await loadCircuitFromIds('hw:p1,p2');

        expect(saveCircuit).toHaveBeenCalledWith(expect.objectContaining({
            poiIds: ['p1', 'p2']
        }));
    });

    it('parsing format brut "ID1,ID2" (fallback)', async () => {
        state.loadedFeatures = [poi('p1'), poi('p2')];
        isMobileView.mockReturnValueOnce(true);

        await loadCircuitFromIds('p1,p2');

        expect(saveCircuit).toHaveBeenCalledWith(expect.objectContaining({
            poiIds: ['p1', 'p2']
        }));
    });

    it('toast warning si aucun POI résolu dans loadedFeatures', async () => {
        state.loadedFeatures = [poi('px')];

        await loadCircuitFromIds('p1,p2');

        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Aucune étape correspondante'),
            'warning'
        );
        expect(saveCircuit).not.toHaveBeenCalled();
    });

    it('toast warning si IDs vides après parsing', async () => {
        await loadCircuitFromIds('hw:,,');

        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('Données de circuit vides'),
            'warning'
        );
        expect(saveCircuit).not.toHaveBeenCalled();
    });

    // Test 5 sur S25 (26/11/2026) : scanner un circuit déjà présent l'ouvre.
    it("mêmes étapes qu'un officiel : ouvre l'officiel, pas de copie", async () => {
        state.loadedFeatures = [poi('p1'), poi('p2')];
        state.officialCircuits = [{ id: 'off-1', name: 'Fatou', poiIds: ['p1', 'p2'], realTrack: [[0, 0], [1, 1]] }];
        isMobileView.mockReturnValue(true);

        await loadCircuitFromIds('?import=p1,p2&name=Fatou');

        expect(saveCircuit).not.toHaveBeenCalled();
        // Téléphone : l'écran de l'officiel, sur la carte (PR 8).
        expect(eventBus.emit).toHaveBeenCalledWith('mobile:open-circuit', 'off-1');
        expect(eventBus.emit).not.toHaveBeenCalledWith('mobile:switch-view', expect.anything());
        expect(showToast).toHaveBeenCalledWith('Ce circuit est déjà dans Heripia : il est ouvert.', 'info');
        isMobileView.mockReset();
    });

    it("mêmes étapes qu'un circuit perso : l'ouvre ; en corbeille ou autre ordre : copie", async () => {
        state.loadedFeatures = [poi('p1'), poi('p2')];
        state.myCircuits = [{ id: 'mine-1', name: 'Le mien', poiIds: ['p1', 'p2'], realTrack: null }];
        isMobileView.mockReturnValue(true);

        await loadCircuitFromIds('p1,p2');
        expect(saveCircuit).not.toHaveBeenCalled();
        expect(eventBus.emit).toHaveBeenCalledWith('mobile:open-circuit', 'mine-1');

        await loadCircuitFromIds('p2,p1'); // autre ordre = autre circuit
        expect(saveCircuit).toHaveBeenCalledTimes(1);

        state.myCircuits = [{ id: 'mine-2', poiIds: ['p1', 'p2'], isDeleted: true }];
        await loadCircuitFromIds('p1,p2'); // celui de la corbeille ne compte pas
        expect(saveCircuit).toHaveBeenCalledTimes(2);
        isMobileView.mockReset();
    });

    it("nouveau circuit importé (téléphone) : sa fiche s'ouvre", async () => {
        state.loadedFeatures = [poi('p1')];
        isMobileView.mockReturnValue(true);

        await loadCircuitFromIds('p1');

        const newId = saveCircuit.mock.calls[0][0].id;
        expect(eventBus.emit).toHaveBeenCalledWith('mobile:open-circuit', newId);
        isMobileView.mockReset();
    });

    it('addMyCircuit + emit circuit:list-updated après sauvegarde réussie', async () => {
        state.loadedFeatures = [poi('p1')];
        isMobileView.mockReturnValueOnce(true);

        await loadCircuitFromIds('p1');

        expect(addMyCircuit).toHaveBeenCalled();
        expect(eventBus.emit).toHaveBeenCalledWith('circuit:list-updated');
    });

    it('toast error si saveCircuit lance', async () => {
        state.loadedFeatures = [poi('p1')];
        saveCircuit.mockRejectedValueOnce(new Error('IDB fail'));

        await loadCircuitFromIds('p1');

        expect(showToast).toHaveBeenCalledWith(
            expect.stringContaining('sauvegarde'),
            'error'
        );
        expect(addMyCircuit).not.toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Régression 12/09/2026 (audit du cycle circuits) : le lazy-load du tracé d'un
// officiel créait une COPIE dans myCircuits et l'écrivait en IndexedDB. L'édition
// suivante allait dans la copie, la publication prenait l'officiel resté ancien.
describe('loadCircuitById — lazy-load du tracé officiel', () => {
    const GPX = '<gpx><trk><trkseg>'
        + '<trkpt lat="33.1" lon="10.1"/><trkpt lat="33.2" lon="10.2"/>'
        + '</trkseg></trk></gpx>';

    beforeEach(() => {
        resetState();
        vi.clearAllMocks();
        fetchWithTimeout.mockResolvedValue({ ok: true, text: async () => GPX });
        isMobileView.mockReturnValue(true);
    });

    it("pose le tracé sur l'officiel en mémoire, sans copie ni écriture en base", async () => {
        const off = { id: 'HW-off', name: 'Officiel', poiIds: [], file: 'djerba/Officiel.gpx', isOfficial: true };
        state.officialCircuits = [off];

        await loadCircuitById('HW-off');

        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
        expect(state.officialCircuits[0].realTrack).toEqual([[33.1, 10.1], [33.2, 10.2]]);
        expect(addMyCircuit).not.toHaveBeenCalled();
        expect(state.myCircuits).toHaveLength(0);
        // Écrire ici figerait la version consultée chez chaque visiteur (la copie
        // locale prime sur l'index publié au boot).
        expect(saveCircuit).not.toHaveBeenCalled();
    });

    // 20/10/2026 : photos des étapes gardées pour le hors-ligne (PR 3/3).
    it('garde les photos des étapes du circuit ouvert', async () => {
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true }];

        await loadCircuitById('HW-off');

        expect(keepCircuitPhotosOffline).toHaveBeenCalledTimes(1);
        expect(keepCircuitPhotosOffline).toHaveBeenCalledWith(state.currentCircuit);
    });

    it('ne télécharge rien si le tracé est déjà en mémoire', async () => {
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', realTrack: [[1, 1], [2, 2]] }];

        await loadCircuitById('HW-off');

        expect(fetchWithTimeout).not.toHaveBeenCalled();
    });

    // 14/09/2026 : le texte de l'auteur ne vivait que dans le <trk><desc> du GPX,
    // l'index ne portant qu'une constante. On le reprend (mémoire seule).
    const GPX_WITH_DESC = '<gpx><metadata><desc>Circuit généré par Heripia — heripia.com</desc></metadata>'
        + '<trk><name>O</name><desc><![CDATA[Les courageux peuvent aller à pied (Créé par Heripia)]]></desc><trkseg>'
        + '<trkpt lat="33.1" lon="10.1"/><trkpt lat="33.2" lon="10.2"/>'
        + '</trkseg></trk></gpx>';

    it("reprend la description du GPX quand l'index ne porte que la constante", async () => {
        fetchWithTimeout.mockResolvedValue({ ok: true, text: async () => GPX_WITH_DESC });
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true,
            description: 'Circuit généré par Heripia — heripia.com' }];

        await loadCircuitById('HW-off');

        expect(state.officialCircuits[0].description).toBe('Les courageux peuvent aller à pied');
        expect(saveCircuit).not.toHaveBeenCalled(); // mémoire seule : le CC le verra en « MODIFIÉ »
    });

    it("n'écrase JAMAIS une vraie description par celle du GPX", async () => {
        fetchWithTimeout.mockResolvedValue({ ok: true, text: async () => GPX_WITH_DESC });
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true,
            description: 'Texte déjà publié' }];

        await loadCircuitById('HW-off');

        expect(state.officialCircuits[0].description).toBe('Texte déjà publié');
    });

    // 24/11/2026, test hors-ligne de Stefan (S25) : « Erreur de chargement du
    // tracé GPX (hors-ligne ?) » en rouge, alors que ce n'est pas une panne.
    it("sans réseau : message clair, en information, et le circuit s'ouvre quand même", async () => {
        fetchWithTimeout.mockRejectedValue(new TypeError('Failed to fetch'));
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true }];

        await loadCircuitById('HW-off');

        expect(showToast).toHaveBeenCalledWith(
            expect.stringMatching(/^Pas de réseau : le tracé de ce circuit n'est pas encore sur ce téléphone\./),
            'info', 7000);
        expect(showToast.mock.calls.flat().join(' ')).not.toMatch(/GPX/);
        expect(state.currentCircuit).toBeTruthy();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// 20/10/2026 : un officiel ouvert sans réseau (jamais ouvert en ligne sur
// l'appareil) restait en vol d'oiseau au retour du réseau, suivi compris, tant
// qu'on ne fermait pas puis rouvrait le circuit (mesuré le 19/10/2026).
describe('reloadMissingTraceOnReconnect — tracé rechargé au retour du réseau', () => {
    const GPX = '<gpx><trk><trkseg>'
        + '<trkpt lat="33.1" lon="10.1"/><trkpt lat="33.2" lon="10.2"/>'
        + '</trkseg></trk></gpx>';
    const redrawn = [];
    const onUpdate = (e) => redrawn.push(e.detail.activeId);

    beforeEach(() => {
        resetState();
        vi.clearAllMocks();
        fetchWithTimeout.mockResolvedValue({ ok: true, text: async () => GPX });
        isMobileView.mockReturnValue(true);
        redrawn.length = 0;
        window.addEventListener('circuit:updated', onUpdate);
    });
    afterEach(() => window.removeEventListener('circuit:updated', onUpdate));

    // Circuit officiel affiché, sans tracé (ouvert hors-ligne).
    const showOfficial = (extra = {}) => {
        const off = { id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true, ...extra };
        state.officialCircuits = [off];
        state.activeCircuitId = 'HW-off';
        return off;
    };

    it('télécharge le tracé manquant du circuit affiché et le redessine, sans message', async () => {
        const off = showOfficial();

        await reloadMissingTraceOnReconnect();

        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
        expect(off.realTrack).toEqual([[33.1, 10.1], [33.2, 10.2]]);
        expect(redrawn).toEqual(['HW-off']); // carte, suivi compris
        expect(showToast).not.toHaveBeenCalled();
        expect(saveCircuit).not.toHaveBeenCalled(); // mémoire seule, comme à l'ouverture
    });

    it('est abonné au retour du réseau vérifié (network-status.js)', async () => {
        const off = showOfficial();
        expect(net.back).toContain(reloadMissingTraceOnReconnect);

        net.back.forEach((fn) => fn());

        await vi.waitFor(() => expect(off.realTrack).toHaveLength(2));
    });

    it('ne télécharge rien si le tracé est déjà là, ni pour un circuit perso', async () => {
        showOfficial({ realTrack: [[1, 1], [2, 2]] });
        await reloadMissingTraceOnReconnect();

        state.officialCircuits = [];
        state.myCircuits = [{ id: 'perso', name: 'P', poiIds: [] }];
        state.activeCircuitId = 'perso';
        await reloadMissingTraceOnReconnect();

        state.activeCircuitId = null;
        await reloadMissingTraceOnReconnect();

        expect(fetchWithTimeout).not.toHaveBeenCalled();
        expect(redrawn).toEqual([]);
    });

    it('réseau pas encore utilisable : rien ne change, sans message', async () => {
        fetchWithTimeout.mockRejectedValue(new TypeError('Failed to fetch'));
        const off = showOfficial();

        await reloadMissingTraceOnReconnect();

        expect(off.realTrack).toBeUndefined();
        expect(redrawn).toEqual([]);
        expect(showToast).not.toHaveBeenCalled();
    });

    it('autre circuit ouvert pendant le téléchargement : tracé posé sur le sien, rien redessiné', async () => {
        const off = showOfficial();
        fetchWithTimeout.mockImplementation(async () => {
            state.activeCircuitId = 'HW-autre';
            return { ok: true, text: async () => GPX };
        });

        await reloadMissingTraceOnReconnect();

        expect(off.realTrack).toHaveLength(2);
        expect(redrawn).toEqual([]);
    });

    it('PC : panneau du circuit (distance réelle) et carte rafraîchis', async () => {
        isMobileView.mockReturnValue(false);
        showOfficial();

        await reloadMissingTraceOnReconnect();

        expect(updateCircuitHeader).toHaveBeenCalled();
        expect(redrawn).toEqual(['HW-off']);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Une synchro a modifié le circuit ouvert (08/12/2026) : rechargé, sauf pendant
// le suivi de la carte du téléphone, où l'on prévient sans couper la marche.
// Avant, la garde lisait body.follow-active, que le suivi de la carte ne posait pas.
describe('refreshActiveCircuitAfterSync — synchro et suivi', () => {
    const GPX = '<gpx><trk><trkseg>'
        + '<trkpt lat="33.1" lon="10.1"/><trkpt lat="33.2" lon="10.2"/>'
        + '</trkseg></trk></gpx>';

    beforeEach(() => {
        resetState();
        vi.clearAllMocks();
        fetchWithTimeout.mockResolvedValue({ ok: true, text: async () => GPX });
        isFollowActive.mockReturnValue(false);
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: [], file: 'djerba/O.gpx', isOfficial: true }];
        state.activeCircuitId = 'HW-off';
    });

    it('sans suivi : le circuit ouvert est rechargé', async () => {
        await refreshActiveCircuitAfterSync(['HW-off']);
        expect(fetchWithTimeout).toHaveBeenCalledTimes(1);
        expect(showToast).not.toHaveBeenCalled();
    });

    it('pendant le suivi : un message, et rien n\'est rechargé', async () => {
        isFollowActive.mockReturnValue(true);
        await refreshActiveCircuitAfterSync(['HW-off']);
        expect(fetchWithTimeout).not.toHaveBeenCalled();
        expect(showToast).toHaveBeenCalledWith(expect.stringContaining('modifié sur un autre appareil'), 'info', 8000);
        expect(state.activeCircuitId).toBe('HW-off');
    });

    it('un autre circuit modifié : rien', async () => {
        await refreshActiveCircuitAfterSync(['autre']);
        expect(fetchWithTimeout).not.toHaveBeenCalled();
        expect(showToast).not.toHaveBeenCalled();
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Régression A2 de l'audit (12/09/2026) : le brouillon ne portait pas l'id du
// circuit édité. Au boot, l'édition d'un circuit existant revenait en brouillon
// ANONYME et le tracé suivant créait un doublon (Rym Beach, Santorini).
describe('brouillon lié à son circuit', () => {
    const DRAFT_KEY = 'circuitDraft_djerba';
    const draftWrites = () => saveAppState.mock.calls.filter(([k]) => k === DRAFT_KEY);

    beforeEach(() => {
        resetState();
        vi.clearAllMocks();
        isMobileView.mockReturnValue(true);
    });

    it('saveCircuitDraft : en édition, le brouillon porte circuitId', async () => {
        state.activeCircuitId = 'HW-off';
        state.editingMode = true;
        state.currentCircuit = [poi('p1')];

        await saveCircuitDraft();

        expect(draftWrites()[0][1]).toMatchObject({ circuitId: 'HW-off', poiIds: ['p1'] });
    });

    it('saveCircuitDraft : en création vierge, circuitId null', async () => {
        state.currentCircuit = [poi('p1')];

        await saveCircuitDraft();

        expect(draftWrites()[0][1].circuitId).toBeNull();
    });

    it("saveCircuitDraft : en consultation, n'écrit rien", async () => {
        state.activeCircuitId = 'HW-off';
        state.editingMode = false;
        state.currentCircuit = [poi('p1')];

        await saveCircuitDraft();

        expect(draftWrites()).toHaveLength(0);
    });

    it("loadCircuitDraft : rouvre l'ÉDITION du circuit, pas un brouillon anonyme", async () => {
        const p1 = poi('p1'), p2 = poi('p2');
        state.loadedFeatures = [p1, p2];
        state.isAdmin = true;
        state.officialCircuits = [{ id: 'HW-off', name: 'Officiel', poiIds: ['p1'], isOfficial: true, realTrack: [[1, 1], [2, 2]] }];
        getAppState.mockResolvedValue({ circuitId: 'HW-off', poiIds: ['p1', 'p2'], description: 'D', transport: {} });

        await loadCircuitDraft();

        expect(state.activeCircuitId).toBe('HW-off');
        expect(state.editingMode).toBe(true);
        expect(setCurrentCircuit).toHaveBeenLastCalledWith([p1, p2]);
        expect(state.routeBasisKey).toBe('p1'); // séquence du tracé enregistré
    });

    it('loadCircuitDraft : circuit introuvable → rien restauré, brouillon conservé', async () => {
        state.loadedFeatures = [poi('p1')];
        getAppState.mockResolvedValue({ circuitId: 'HW-absent', poiIds: ['p1'] });

        await loadCircuitDraft();

        expect(state.activeCircuitId).toBeNull();
        expect(setCurrentCircuit).not.toHaveBeenCalled();
        expect(draftWrites()).toHaveLength(0);
    });

    it("loadCircuitDraft : brouillon d'un officiel chez un non-admin → vidé", async () => {
        state.loadedFeatures = [poi('p1')];
        state.officialCircuits = [{ id: 'HW-off', name: 'O', poiIds: ['p1'], isOfficial: true }];
        getAppState.mockResolvedValue({ circuitId: 'HW-off', poiIds: ['p1'] });

        await loadCircuitDraft();

        expect(state.activeCircuitId).toBeNull();
        expect(draftWrites()).toEqual([[DRAFT_KEY, null]]);
    });

    // Stefan, 26/12/2026 : « ça efface tout sans prévenir ».
    it('ouvrir un autre circuit garde la création en cours, et « Continuer » y ramène', async () => {
        const p1 = poi('p1'), p2 = poi('p2');
        state.loadedFeatures = [p1, p2];
        state.myCircuits = [{ id: 'B', name: 'B', poiIds: ['p2'], realTrack: [[1, 1], [2, 2]] }];
        state.currentCircuit = [p1];

        await loadCircuitById('B');

        expect(state.activeCircuitId).toBe('B');
        expect(draftWrites().at(-1)[1]).toMatchObject({ circuitId: null, poiIds: ['p1'] });
        expect(getPendingDraft()).toMatchObject({ poiIds: ['p1'] });

        // Fermer le circuit qu'on regardait n'y touche pas non plus.
        getAppState.mockResolvedValue(getPendingDraft());
        saveAppState.mockClear();
        await continueDraft();
        expect(draftWrites().filter(([, v]) => v === null)).toHaveLength(0);
        expect(state.activeCircuitId).toBeNull();
        expect(setCurrentCircuit).toHaveBeenLastCalledWith([p1]);
    });

    it('ouvrir un autre circuit garde les changements non enregistrés ; sans changement, rien à garder', async () => {
        const p1 = poi('p1'), p2 = poi('p2');
        state.loadedFeatures = [p1, p2];
        const track = [[1, 1], [2, 2]];
        state.myCircuits = [{ id: 'A', name: 'A', poiIds: ['p1'], realTrack: track }, { id: 'B', name: 'B', poiIds: ['p2'], realTrack: track }];
        state.activeCircuitId = 'A';
        state.editingMode = true;
        state.currentCircuit = [p1, p2];
        await loadCircuitById('B');
        expect(getPendingDraft()).toMatchObject({ circuitId: 'A', poiIds: ['p1', 'p2'] });

        state.activeCircuitId = 'A';
        state.editingMode = true;
        state.currentCircuit = [p1];
        await loadCircuitById('B');
        expect(getPendingDraft()).toBeNull();
    });

    it("« Modifier » un autre circuit demande avant d'effacer le brouillon", async () => {
        const p1 = poi('p1');
        state.loadedFeatures = [p1];
        state.myCircuits = [{ id: 'B', name: 'B', poiIds: ['p1'] }];
        noteCircuitDraft({ circuitId: null, poiIds: ['p1'] });
        state.activeCircuitId = 'B';
        state.editingMode = false;
        showConfirm.mockResolvedValueOnce(false);
        await startEditing();
        expect(state.editingMode).toBe(false);
        showConfirm.mockResolvedValueOnce(true);
        await startEditing();
        expect(state.editingMode).toBe(true);
    });

    it('supprimer le brouillon le supprime vraiment', async () => {
        state.currentCircuit = [poi('p1')];
        await saveCircuitDraft();
        expect(getPendingDraft()).not.toBeNull();
        await clearCircuit(false);
        expect(eventBus.emit).toHaveBeenCalledWith('circuit:editing-ended'); // calques GPX effacés
        expect(draftWrites().at(-1)[1]).toBeNull();
        expect(getPendingDraft()).toBeNull();
    });

    it('loadCircuitDraft : brouillon ancien sans circuitId → création restaurée comme avant', async () => {
        const p1 = poi('p1');
        state.loadedFeatures = [p1];
        getAppState.mockResolvedValue({ poiIds: ['p1'] });

        await loadCircuitDraft();

        expect(state.activeCircuitId).toBeNull();
        expect(setCurrentCircuit).toHaveBeenCalledWith([p1]);
    });
});

// ─────────────────────────────────────────────────────────────────────────────
// Régression : `updateCircuitMetadata` ne cherchait le circuit actif que dans
// `state.myCircuits`. Or app-startup retire un OFFICIEL de cette liste au boot
// (il vit dans `officialCircuits`) → la recherche échouait toujours pour un
// officiel, et quatre valeurs du bandeau en dépendaient.
describe('updateCircuitMetadata — circuit OFFICIEL actif', () => {
    const STORED_NAME = 'Circuit de Mosquée Sidi Youssef à Mosquée Elyounsiine';

    function activerOfficiel() {
        // Deux POIs distincts → nom auto « Circuit de Alpha à Omega »,
        // volontairement différent du nom enregistré pour les distinguer.
        state.currentCircuit = [poi('p1', 'Alpha'), poi('p2', 'Omega')];
        state.officialCircuits = [{
            id: 'HW-off1',
            name: STORED_NAME,
            description: 'Description enregistrée',
            realTrack: [[33.1, 10.1], [33.2, 10.2]],
            ascend: 12
        }];
        state.activeCircuitId = 'HW-off1';
    }

    it('donne la distance du TRACÉ RÉEL, pas le vol d\'oiseau', () => {
        activerOfficiel();
        getRealDistance.mockReturnValue(7700);
        getOrthodromicDistance.mockReturnValue(5668);

        updateCircuitMetadata();

        const arg = updateCircuitHeader.mock.calls[0][0];
        expect(arg.distanceText).toBe('7,7 km');
    });

    it('affiche le nom ENREGISTRÉ et non le nom auto-généré', () => {
        activerOfficiel();

        updateCircuitMetadata();

        expect(updateCircuitHeader.mock.calls[0][0].title).toBe(STORED_NAME);
    });

    it('affiche la description enregistrée du circuit', () => {
        activerOfficiel();

        updateCircuitMetadata();

        expect(updateCircuitHeader.mock.calls[0][0].description).toBe('Description enregistrée');
    });

    it('en ÉDITION, le nom auto reprend la main (décision 03/05/2026)', () => {
        activerOfficiel();
        state.editingMode = true;

        updateCircuitMetadata();

        expect(updateCircuitHeader.mock.calls[0][0].title).toBe("Circuit d'Alpha à Omega");
    });

    // Garde-fou, pas discriminant : le D+ fonctionnait déjà grâce à un
    // contournement local (`activeCircuitData || getActiveCircuit()`) supprimé
    // par le correctif. Ce test vérifie que sa suppression n'a rien cassé.
    it('expose le D+ stocké sur l\'officiel', () => {
        activerOfficiel();

        updateCircuitMetadata();

        expect(updateCircuitHeader.mock.calls[0][0].ascend).toBe(12);
    });

    it('un circuit PERSO continue de fonctionner comme avant', () => {
        state.currentCircuit = [poi('p1', 'Alpha'), poi('p2', 'Omega')];
        state.myCircuits = [{ id: 'HW-perso', name: 'Mon circuit', realTrack: [[1, 1], [2, 2]] }];
        state.activeCircuitId = 'HW-perso';
        getRealDistance.mockReturnValue(4200);

        updateCircuitMetadata();

        const arg = updateCircuitHeader.mock.calls[0][0];
        expect(arg.distanceText).toBe('4,2 km');
        expect(arg.title).toBe('Mon circuit');
    });
});
