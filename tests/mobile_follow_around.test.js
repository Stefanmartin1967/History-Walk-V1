// @vitest-environment jsdom

// « Autour de moi » (08/11/2026) : la carte du suivi, ouverte sans circuit par le
// bouton « Carte » du dock. Pas de tracé ni de flèches ; seuls les lieux de la
// zone visible sont posés (plafond AROUND_MAX_MARKERS, au-delà invite à zoomer) ;
// l'aperçu donne la distance au lieu de l'étape ; le Back depuis une fiche ouverte
// sur cette carte la rouvre.

import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => {
    // Leaflet factice : tout accès et tout appel renvoient le même objet chaînable.
    const chain = new Proxy(function () {}, {
        get: (_t, prop) => (prop === 'then' || typeof prop === 'symbol' ? undefined : chain),
        apply: () => chain,
    });
    return {
        chain,
        container: null,
        rafs: [],
        markers: [],
        mapHandlers: {},
        // Zone visible factice : un carré autour de Mellet.
        bounds: { minLat: 50.50, maxLat: 50.51, minLng: 4.47, maxLng: 4.49 },
        state: { activeCircuitId: null, currentCircuit: [], loadedFeatures: [], userData: {} },
        showNewPlaceModal: vi.fn(),
        createPlaceAt: vi.fn(() => 7),
        openDetailsPanel: vi.fn(),
        pushMobileLevel: vi.fn(),
        listeners: {},
        shown: vi.fn(() => true),
        openGeoHelp: vi.fn(),
        onGranted: null,
        inAppSentence: '', // navigateur intégré (Facebook…) : la phrase de geo-permission.js
        unpublishedPhoto: vi.fn(async () => null), // règle de la photo d'un lieu (place-photo.js)
    };
});

function fakeMarker(latlng, opts) {
    const handlers = {};
    const m = {
        latlng, opts, removed: false,
        on: (evt, fn) => { handlers[evt] = fn; return m; },
        addTo: () => { h.markers.push(m); return m; },
        remove: () => { m.removed = true; },
        getElement: () => null,
        click: () => handlers.click?.(),
    };
    return m;
}

vi.mock('leaflet', () => ({
    default: new Proxy({}, {
        get: (_t, prop) => {
            if (prop === 'marker') return fakeMarker;
            if (prop === 'then' || typeof prop === 'symbol') return undefined;
            return () => h.chain;
        },
    }),
}));
vi.mock('../src/map.js', () => ({
    map: new Proxy({}, {
        get: (_t, prop) => {
            if (prop === 'getContainer') return () => h.container;
            if (prop === 'getCenter') return () => ({ lat: 50.505, lng: 4.48 });
            if (prop === 'getZoom') return () => 16;
            if (prop === 'on') return (evt, fn) => { h.mapHandlers[evt] = fn; };
            if (prop === 'off') return (evt) => { delete h.mapHandlers[evt]; };
            if (prop === 'getBounds') return () => ({
                pad: () => ({
                    contains: ([lat, lng]) => lat >= h.bounds.minLat && lat <= h.bounds.maxLat
                        && lng >= h.bounds.minLng && lng <= h.bounds.maxLng,
                }),
            });
            if (prop === 'then' || typeof prop === 'symbol') return undefined;
            return () => h.chain;
        },
    }),
    initMap: vi.fn(),
    createHistoryWalkIcon: vi.fn(() => h.chain),
}));
vi.mock('../src/state.js', () => ({ state: h.state, setActiveCircuitId: vi.fn() }));
vi.mock('../src/events.js', () => ({
    eventBus: { on: (evt, fn) => { h.listeners[evt] = fn; }, emit: vi.fn(), off: vi.fn() },
}));
vi.mock('../src/circuit.js', () => ({ notifyCircuitChanged: vi.fn() }));
vi.mock('../src/data.js', () => ({ updatePoiData: vi.fn(), getPatrimonialName: vi.fn((f) => f.properties.name) }));
vi.mock('../src/place-photo.js', () => ({
    publishedPhotos: (f) => f?.properties?.photos || [],
    unpublishedPhoto: h.unpublishedPhoto,
}));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: h.openDetailsPanel }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', async () => {
    const real = await vi.importActual('../src/utils.js');
    return {
        escapeHtml: (s) => String(s ?? ''),
        getZoneFromCoords: vi.fn(() => 'Mellet'),
        getPoiId: (f) => f?.properties?.HW_ID,
        getPoiProp: (f, k) => f?.properties?.[k],
        calculateDistance: real.calculateDistance,
    };
});
vi.mock('../src/poi-visibility.js', () => ({ isShownToUser: h.shown }));
vi.mock('../src/mobile-state.js', () => ({ pushMobileLevel: h.pushMobileLevel }));
vi.mock('../src/toast.js', () => ({ showToast: vi.fn() }));
vi.mock('../src/circuit-lookup.js', () => ({ getActiveCircuit: () => null }));
// Pas de lieu tout près dans ce test : la question n'apparaît pas (place-twins-ui.js).
vi.mock('../src/place-twins-ui.js', () => ({ askNearbyBeforeCreate: vi.fn(async () => 'create') }));
vi.mock('../src/mobile-new-place.js', () => ({
    showNewPlaceModal: h.showNewPlaceModal,
    createPlaceAt: h.createPlaceAt,
}));

// Position indisponible (24-26/11/2026) : l'aide et l'abonnement « autorisée »
// sont remplacés (les textes de l'encadré sont dans mobile-follow.js).
vi.mock('../src/geo-permission.js', () => ({
    isGeoBlocked: (err) => err?.code === 1,
    openGeoPermissionHelp: h.openGeoHelp,
    onGeoPermissionGranted: (fn) => { h.onGranted = fn; return () => { h.onGranted = null; }; },
    inAppGeoSentence: () => h.inAppSentence,
}));

import {
    startAroundMe, stopFollow, isFollowActive, getResumeFollow, followBack,
} from '../src/mobile-follow.js';

const flush = () => new Promise((r) => setTimeout(r, 0));
const runRafs = () => { const q = h.rafs.splice(0); q.forEach((fn) => fn()); };
const poi = (id, lat, lng, extra = {}) => ({
    geometry: { coordinates: [lng, lat] },
    properties: { HW_ID: id, name: `Lieu ${id}`, 'Catégorie': 'Chapelle', ...extra },
});
const liveMarkers = () => h.markers.filter((m) => !m.removed);

let watchSuccess = null;
let watchError = null;
let watchCount = 0;

beforeAll(() => {
    globalThis.requestAnimationFrame = (fn) => { h.rafs.push(fn); return 0; };
    Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: {
            watchPosition: (ok, err) => { watchSuccess = ok; watchError = err; watchCount++; return 1; },
            clearWatch: vi.fn(),
        },
    });
});

beforeEach(() => {
    document.body.innerHTML = '<div id="map"></div>';
    h.container = document.getElementById('map');
    h.rafs.length = 0;
    h.markers.length = 0;
    h.shown.mockImplementation(() => true);
    h.openDetailsPanel.mockClear();
    h.pushMobileLevel.mockClear();
    h.unpublishedPhoto.mockReset();
    h.unpublishedPhoto.mockResolvedValue(null);
    URL.createObjectURL = vi.fn(() => 'blob:apercu');
    URL.revokeObjectURL = vi.fn();
    h.state.loadedFeatures = [
        poi('A', 50.505, 4.480),            // dans la zone visible
        poi('B', 50.506, 4.485),            // dans la zone visible
        poi('FAR', 50.60, 4.60),            // hors zone
    ];
    h.listeners['details-panel:closed']?.();
    startAroundMe();
    runRafs();
});

afterEach(() => {
    stopFollow();
});

describe('Autour de moi — ouverture', () => {
    it('ouvre la carte plein écran avec le titre « Autour de moi »', () => {
        expect(isFollowActive()).toBe(true);
        expect(document.body.classList.contains('follow-active')).toBe(true);
        expect(document.body.classList.contains('follow-around')).toBe(true);
        expect(document.querySelector('.follow-title').textContent).toBe('Autour de moi');
        expect(h.pushMobileLevel).toHaveBeenCalledWith('follow');
    });

    it('ne pose que les lieux de la zone visible', () => {
        const ids = liveMarkers().map((m) => m.opts.title);
        expect(ids).toEqual(['Lieu A', 'Lieu B']);
    });

    it('écarte les lieux que l\'utilisateur ne voit pas (supprimés, à confirmer)', () => {
        stopFollow();
        h.markers.length = 0;
        h.shown.mockImplementation((f) => f.properties.HW_ID !== 'B');
        startAroundMe();
        runRafs();
        expect(liveMarkers().map((m) => m.opts.title)).toEqual(['Lieu A']);
    });

    it('la fermeture retire la classe et remet le mode suivi par défaut', () => {
        followBack();
        expect(isFollowActive()).toBe(false);
        expect(document.body.classList.contains('follow-around')).toBe(false);
    });
});

describe('Autour de moi — déplacements', () => {
    it('retire les lieux sortis de la zone et ajoute les nouveaux', () => {
        h.bounds = { minLat: 50.59, maxLat: 50.61, minLng: 4.59, maxLng: 4.61 };
        h.mapHandlers.moveend();
        expect(liveMarkers().map((m) => m.opts.title)).toEqual(['Lieu FAR']);
        h.bounds = { minLat: 50.50, maxLat: 50.51, minLng: 4.47, maxLng: 4.49 };
    });

    it('trop de lieux à l\'écran : aucun marqueur, invite à zoomer', () => {
        h.state.loadedFeatures = Array.from({ length: 301 }, (_, i) => poi(`P${i}`, 50.505, 4.48));
        h.mapHandlers.moveend();
        expect(liveMarkers()).toHaveLength(0);
        expect(document.getElementById('follow-zoom-hint').hidden).toBe(false);
    });
});

describe("Autour de moi — photo de l'aperçu (règle de la fiche)", () => {
    const openSheet = (id) => liveMarkers().find((m) => m.opts.title === `Lieu ${id}`).click();
    const photoBox = () => document.getElementById('pv-photo');

    it("photo publiée : la vignette tout de suite, sans lire l'appareil", () => {
        h.state.loadedFeatures[0].properties.photos = ['https://exemple.org/a.jpg'];
        openSheet('A');
        expect(photoBox().hidden).toBe(false);
        expect(photoBox().querySelector('img').getAttribute('src')).toBe('https://exemple.org/a.jpg');
        expect(h.unpublishedPhoto).not.toHaveBeenCalled();
        delete h.state.loadedFeatures[0].properties.photos;
    });

    it('photo pas encore publiée : le cadre apparaît avec elle, sans marque', async () => {
        h.unpublishedPhoto.mockResolvedValue({ kind: 'local', blob: new Blob(['x']), count: 1 });
        openSheet('A');
        expect(photoBox().hidden).toBe(true); // rien tant que l'appareil n'a pas répondu
        await flush();
        expect(h.unpublishedPhoto).toHaveBeenCalledWith('A');
        expect(photoBox().hidden).toBe(false);
        expect(photoBox().querySelector('img').getAttribute('src')).toBe('blob:apercu');
        expect(photoBox().classList.contains('is-work')).toBe(false);
        expect(photoBox().querySelector('.pv-photo-work')).toBeNull();
    });

    it('photo de travail (admin) : cadre en tirets et puce « Travail »', async () => {
        h.unpublishedPhoto.mockResolvedValue({ kind: 'work', blob: new Blob(['x']), count: 2 });
        openSheet('A');
        await flush();
        expect(photoBox().hidden).toBe(false);
        expect(photoBox().classList.contains('is-work')).toBe(true);
        expect(photoBox().querySelector('.pv-photo-work').textContent).toBe('Travail');
        expect(photoBox().querySelector('img').getAttribute('alt')).toBe('Photo de travail');
    });

    it('aucune photo : pas de cadre vide, le texte prend la largeur (planche 06b)', async () => {
        openSheet('A');
        await flush();
        expect(photoBox().hidden).toBe(true);
        expect(photoBox().querySelector('img')).toBeNull();
    });

    it("l'aperçu a changé de lieu pendant la lecture : la photo ne s'y pose pas", async () => {
        let resolveA;
        h.unpublishedPhoto.mockImplementationOnce(() => new Promise((r) => { resolveA = r; }));
        openSheet('A');
        openSheet('B');
        resolveA({ kind: 'work', blob: new Blob(['x']), count: 1 });
        await flush();
        expect(photoBox().classList.contains('is-work')).toBe(false);
        expect(photoBox().hidden).toBe(true);
    });
});

describe('Autour de moi — aperçu et fiche', () => {
    it('l\'aperçu affiche la distance depuis la position GPS', () => {
        watchSuccess({ coords: { latitude: 50.505, longitude: 4.480 } });
        liveMarkers().find((m) => m.opts.title === 'Lieu B').click();
        const eyebrow = document.querySelector('.pv-eyebrow').textContent;
        expect(eyebrow).toMatch(/^À \d+ M · CHAPELLE$/);
    });

    it('sans position : la catégorie seule, sans « ÉTAPE »', () => {
        liveMarkers().find((m) => m.opts.title === 'Lieu A').click();
        expect(document.querySelector('.pv-eyebrow').textContent).toBe('CHAPELLE');
    });

    it('la zone de la position s\'inscrit dans l\'en-tête au 1er fix', () => {
        watchSuccess({ coords: { latitude: 50.505, longitude: 4.480 } });
        expect(document.getElementById('follow-eyebrow').textContent).toContain('CARTE · MELLET');
    });

    it('« Fiche → » mémorise la reprise de la carte Autour de moi', () => {
        h.state.loadedFeatures = [poi('A', 50.505, 4.480)];
        liveMarkers().find((m) => m.opts.title === 'Lieu A').click();
        document.getElementById('pv-fiche').click();
        expect(isFollowActive()).toBe(false);
        expect(h.openDetailsPanel).toHaveBeenCalled();
        expect(getResumeFollow()).toEqual({ mode: 'around', circuitId: null });
    });

    it('« Nouveau lieu » → fiche, avec reprise de la carte Autour de moi', async () => {
        h.showNewPlaceModal.mockResolvedValue({ latitude: 50.505, longitude: 4.48 });
        document.getElementById('follow-add-place').click();
        await flush();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(7);
        expect(getResumeFollow()).toEqual({ mode: 'around', circuitId: null });
    });
});

describe('Autour de moi — position indisponible ou introuvable (tests S25, 24-26/11/2026)', () => {
    const invite = () => document.querySelector('#follow-invite');
    const text = (id) => document.querySelector(id).textContent;
    const retry = () => document.querySelector('#follow-invite-retry');

    it("bloquée : « Position indisponible », les deux réglages, « Comment faire ? » ouvre l'aide", () => {
        watchError({ code: 1, message: 'User denied Geolocation' });
        expect(invite().hidden).toBe(false);
        expect(text('#follow-invite-t')).toBe('Position indisponible');
        expect(text('#follow-invite-s')).toBe('Les lieux restent affichés. Pour vous voir avancer, vérifiez que la localisation du téléphone est activée et que la position est autorisée pour Heripia.');
        expect(invite().textContent).not.toMatch(/Autorise |te voir|User denied|refusée/);
        const before = watchCount;
        document.querySelector('#follow-invite-btn').click();
        expect(text('#follow-invite-btn')).toBe('Comment faire ?');
        expect(h.openGeoHelp).toHaveBeenCalledTimes(1);
        expect(watchCount).toBe(before); // l'aide ne relance pas
    });

    it('bloquée : « Réessayer » (2e bouton) relance la recherche', () => {
        watchError({ code: 1 });
        expect(retry().hidden).toBe(false);
        const before = watchCount;
        retry().click();
        expect(watchCount).toBe(before + 1);
        expect(h.openGeoHelp).toHaveBeenCalledTimes(1); // pas d'aide en plus
    });

    it('introuvable (pas de signal) : un seul bouton, « Réessayer »', () => {
        watchError({ code: 2, message: 'Position unavailable' });
        expect(text('#follow-invite-t')).toBe('Position introuvable');
        expect(text('#follow-invite-s')).toContain('Vérifiez que la localisation du téléphone est activée.');
        expect(text('#follow-invite-btn')).toBe('Réessayer');
        expect(retry().hidden).toBe(true);
        const before = watchCount;
        document.querySelector('#follow-invite-btn').click();
        expect(watchCount).toBe(before + 1);
    });

    it('bloquée en cours de suivi (après une position) : encadré aussi', () => {
        watchSuccess({ coords: { latitude: 50.5, longitude: 4.48, accuracy: 10 } });
        expect(invite().hidden).toBe(true);
        watchError({ code: 1 });
        expect(invite().hidden).toBe(false);
        expect(text('#follow-invite-t')).toBe('Position indisponible');
    });

    it('position de nouveau autorisée : la recherche repart toute seule', () => {
        watchError({ code: 1 });
        const before = watchCount;
        h.onGranted();
        expect(watchCount).toBe(before + 1);
    });

    it("à la fermeture, plus d'abonnement", () => {
        stopFollow();
        expect(h.onGranted).toBeNull();
    });
});

// Navigateur intégré (Facebook, Messenger, Instagram ; décision du 05/12/2026) :
// la position n'y arrive pas, quel que soit le code. L'encadré le dit, sans les
// réglages du téléphone ; « Comment faire ? » ouvre l'aide (qui donne le geste),
// et « Réessayer » ne s'affiche pas : il ne servirait à rien.
describe('Autour de moi — navigateur intégré (Facebook…)', () => {
    const invite = () => document.querySelector('#follow-invite');
    const text = (id) => document.querySelector(id).textContent;
    const retry = () => document.querySelector('#follow-invite-retry');
    beforeEach(() => {
        h.inAppSentence = 'Le navigateur de Facebook ne donne pas votre position.';
        h.openGeoHelp.mockClear();
    });
    afterEach(() => { h.inAppSentence = ''; });

    for (const err of [{ code: 1, message: 'User denied Geolocation' }, { code: 2 }, { code: 3 }]) {
        it(`code ${err.code} : la phrase du navigateur, « Comment faire ? » seul, qui ouvre l'aide`, () => {
            watchError(err);
            expect(invite().hidden).toBe(false);
            expect(text('#follow-invite-t')).toBe('Position indisponible');
            expect(text('#follow-invite-s')).toBe('Les lieux restent affichés. Le navigateur de Facebook ne donne pas votre position.');
            expect(invite().textContent).not.toMatch(/localisation du téléphone|autorisée pour Heripia/);
            expect(text('#follow-invite-btn')).toBe('Comment faire ?');
            expect(retry().hidden).toBe(true);
            const before = watchCount;
            document.querySelector('#follow-invite-btn').click();
            expect(h.openGeoHelp).toHaveBeenCalledTimes(1);
            expect(watchCount).toBe(before); // l'aide ne relance pas
        });
    }

    it("une position qui arrive quand même efface l'encadré", () => {
        watchError({ code: 1 });
        watchSuccess({ coords: { latitude: 50.505, longitude: 4.480 } });
        expect(invite().hidden).toBe(true);
    });
});
