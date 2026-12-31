// @vitest-environment jsdom

// La nouvelle carte du téléphone, en essai pour l'admin (mobile-map.js) : PR 1
// du chantier « carte du téléphone », plan validé par Stefan le 06/12/2026
// (« Oui, on part »). La carte de la destination cadrée sur ses lieux, les
// pastilles, Plan / Satellite, l'icône de position et ses trois états, le
// message « loin », le dock à quatre boutons, l'aperçu et la fiche.
// PR 2, plan validé le 07/12/2026 : la recherche en haut de la carte (le volet
// lui-même : map_search.test.js), un lieu, une catégorie ou un circuit choisis,
// la bande « Filtres actifs » et le point sur Filtre, le Back.
// Défaut de la PR 2, trouvé par Stefan le 07/12/2026 : les gestes posés sur
// l'écran de la carte restent à l'écran (la liste des résultats défile).
// PR 3, plan validé le 07/12/2026 : le tiroir des circuits (ses trois
// hauteurs, « ici », ses filtres, le Back) et les drapeaux de départ.
// PR 4, plan validé le 07/12/2026 : l'écran d'un circuit (son tiroir lui-même :
// circuit_screen.test.js), son ouverture, son historique, le retour, le suivi,
// le lien d'un circuit partagé et « départ à … ».
// PR 5, plan validé le 07/12/2026 : le suivi sur la même carte (son écran :
// follow-screen.js ; son tableau : walk_progress.test.js).
// PR 8a, plan validé le 08/12/2026 : la bascule. La carte est l'écran
// d'ouverture : le Back ne la ferme plus ; le Menu et les fiches se posent sur
// elle (elle se ferme dessous, le Back la rend) ; Ajout reste sur la carte ;
// goHomeMap, le lien d'un circuit et celui d'un lieu.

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
        markers: [],   // marqueurs ajoutés à la carte (le point bleu)
        clusters: [],  // groupes de lieux
        mapHandlers: {},
        zoom: 11,
        // Zone visible factice : Djerba.
        bounds: { minLat: 33.6, maxLat: 34.0, minLng: 10.7, maxLng: 11.1 },
        fitBounds: vi.fn(),
        flyTo: vi.fn(),
        panTo: vi.fn(),
        setView: vi.fn(),
        base: 'plan',
        setBaseLayer: vi.fn((name) => { h.base = name; }),
        state: {
            loadedFeatures: [], customFeatures: [], currentMapId: 'djerba', destinations: { maps: {} }, activeFilters: {},
        },
        appState: {},        // IndexedDB : le circuit qu'on prépare
        route: vi.fn(),      // brouter.de
        detour: vi.fn(),     // brouter.de, le détour d'un passage bloqué
        saveTraced: vi.fn(),
        destName: 'Djerba',
        filtered: [],
        listeners: {},
        emit: vi.fn(),
        pushMobileLevel: vi.fn(),
        replaceMobileLevel: vi.fn(),
        setFollowActive: vi.fn(),
        announceUpdate: vi.fn(),
        currentView: 'actions',
        openDetailsPanel: vi.fn(),
        showToast: vi.fn(),
        openGeoHelp: vi.fn(),
        onGranted: null,
        inAppSentence: '',
        // Recherche et filtres (PR 2)
        setActiveFilters: vi.fn((f) => { h.state.activeFilters = f; }),
        applyFilters: vi.fn(),
        activeFilters: [],
        removeActiveFilter: vi.fn(),
        resetAll: vi.fn(),
        counts: {},
        places: [],
        circuits: [],
        // Tiroir et drapeaux (PR 3)
        circuitList: [],     // filterCircuits : les circuits qui passent les filtres
        circuitFilters: [],  // getActiveCircuitFilters
        removeCircuitFilter: vi.fn(() => true),
        resetCircuitFilters: vi.fn(),
        // La fenêtre « Filtres » (PR 7)
        openMapFilters: vi.fn(),
        closeMapFilters: vi.fn(),
        refreshFilterCounts: vi.fn(),
        toggleDone: vi.fn(async () => ({ success: true })),
        size: null,          // taille de la carte : null tant qu'elle n'est pas mesurée
        // L'écran d'un circuit (PR 4)
        allCircuits: [],     // les circuits que loadCircuitById trouve
        loadCircuit: vi.fn(async (id) => {
            const c = h.allCircuits.find((x) => String(x.id) === String(id));
            if (!c) return;
            h.state.activeCircuitId = String(id);
            h.state.currentCircuit = (c.poiIds || []).map((pid) => h.state.loadedFeatures.find((f) => f.properties.HW_ID === pid)).filter(Boolean);
        }),
        deleteCircuit: vi.fn(async () => ({ success: true })),
        confirm: vi.fn(async () => true),
        // Le suivi (PR 5)
        newPlace: vi.fn(async () => null),       // la fenêtre « Nouveau lieu »
        nearby: vi.fn(async () => 'create'),     // « Il y a déjà un lieu tout près »
        // L'éditeur du lieu, celui du PC (RichEditor.openForCreate) : nom vide (19/12/2026)
        createPlace: vi.fn(),
        // Les notes de balade (19/12/2026) : l'enregistrement (walk-notes.js)
        addNote: vi.fn(async () => 'sent'),
        pendingNotes: vi.fn(async () => 0),
        // Le son hors du tracé (décidé le 18/12/2026)
        playAlarm: vi.fn(),
        playBack: vi.fn(),
        unlockAlarm: vi.fn(),
    };
});

function fakeMarker(latlng, opts) {
    const handlers = {};
    const m = {
        latlng, opts, removed: false,
        on: (evt, fn) => { handlers[evt] = fn; return m; },
        addTo: () => { h.markers.push(m); return m; },
        setLatLng: (ll) => { m.latlng = ll; return m; },
        remove: () => { m.removed = true; return m; },
        click: () => handlers.click?.(),
    };
    return m;
}

// Zone factice entre deux coins (L.latLngBounds(a, b)).
function fakeBounds(a, b) {
    const minLat = Math.min(a.lat, b.lat);
    const maxLat = Math.max(a.lat, b.lat);
    const minLng = Math.min(a.lng, b.lng);
    const maxLng = Math.max(a.lng, b.lng);
    return {
        minLat, maxLat, minLng, maxLng,
        contains: ([lat, lng]) => lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng,
        pad: () => fakeBounds(a, b),
    };
}

function fakeCluster(opts) {
    const c = {
        opts, layers: [], removed: false,
        addTo: () => { c.removed = false; if (!h.clusters.includes(c)) h.clusters.push(c); return c; },
        clearLayers: () => { c.layers = []; return c; },
        addLayers: (list) => { c.layers.push(...list); return c; },
        addLayer: (m) => { c.layers.push(m); return c; },
        removeLayer: (m) => { c.layers = c.layers.filter((x) => x !== m); return c; },
        remove: () => { c.removed = true; return c; },
        // Encore dans une pastille, le lieu choisi se montre (zoom ou éventail).
        zoomToShowLayer: (m, cb) => { c.shown = m; cb(); },
    };
    return c;
}

// Leaflet factice, sauf DomEvent : le vrai, pour qu'un geste posé sur l'écran
// de la carte suive le même chemin que sur le téléphone.
vi.mock('leaflet', async () => {
    const real = await vi.importActual('leaflet');
    const { DomEvent } = real.default ?? real;
    return {
        default: new Proxy({}, {
            get: (_t, prop) => {
                if (prop === 'DomEvent') return DomEvent;
                if (prop === 'marker') return fakeMarker;
                if (prop === 'markerClusterGroup') return fakeCluster;
                if (prop === 'divIcon') return (o) => ({ divIcon: o });
                if (prop === 'latLng') return (lat, lng) => ({ lat, lng });
                if (prop === 'latLngBounds') return (a, b) => (b ? fakeBounds(a, b) : { points: a });
                if (prop === 'then' || typeof prop === 'symbol') return undefined;
                return () => h.chain;
            },
        }),
    };
});
// La carte factice (map.js) : une fonction, pour la remettre après le test de
// la carte indisponible (vi.doMock).
function mapModule() {
    return {
        map: new Proxy({}, {
            get: (_t, prop) => {
                if (prop === 'getContainer') return () => h.container;
                if (prop === 'getCenter') return () => ({ lat: 33.8, lng: 10.9 });
                if (prop === 'getZoom') return () => h.zoom;
                if (prop === 'on') return (evt, fn) => { h.mapHandlers[evt] = fn; };
                if (prop === 'off') return (evt) => { delete h.mapHandlers[evt]; };
                if (prop === 'fitBounds') return h.fitBounds;
                if (prop === 'flyTo') return h.flyTo;
                if (prop === 'panTo') return h.panTo;
                if (prop === 'setView') return h.setView;
                if (prop === 'removeLayer') return (l) => { if (l) l.offMap = true; };
                if (prop === 'addLayer') return (l) => { if (l) l.offMap = false; };
                // Un point de l'écran : la zone visible factice (h.bounds) étalée
                // sur la taille de la carte (h.size).
                if (prop === 'getSize') return () => h.size;
                if (prop === 'containerPointToLatLng') return ([x, y]) => ({
                    lat: h.bounds.maxLat - (y / h.size.y) * (h.bounds.maxLat - h.bounds.minLat),
                    lng: h.bounds.minLng + (x / h.size.x) * (h.bounds.maxLng - h.bounds.minLng),
                });
                // Projection factice : 1000 px par degré, y vers le bas.
                if (prop === 'project') return (ll) => ({
                    x: ll.lng * 1000, y: -ll.lat * 1000,
                    add: ([dx, dy]) => ({ x: ll.lng * 1000 + dx, y: -ll.lat * 1000 + dy }),
                });
                if (prop === 'unproject') return (p) => ({ lat: -p.y / 1000, lng: p.x / 1000 });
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
        trackRenderer: () => h.chain,
        createHistoryWalkIcon: vi.fn(() => h.chain),
        setBaseLayer: h.setBaseLayer,
        getBaseLayerName: () => h.base,
        baseLayerThumbUrl: (name) => `https://tuiles.test/${name}.png`,
    };
}
vi.mock('../src/map.js', () => mapModule());
vi.mock('../src/database.js', () => ({
    getAppState: async (key) => h.appState[key] ?? null,
    saveAppState: async (key, value) => { h.appState[key] = value; },
}));
vi.mock('../src/state.js', () => ({
    MAX_CIRCUIT_POINTS: 30,
    state: h.state, getActiveDestinationName: () => h.destName, setActiveFilters: h.setActiveFilters,
}));
vi.mock('../src/events.js', () => ({
    eventBus: { on: (evt, fn) => { h.listeners[evt] = fn; }, emit: h.emit, off: vi.fn() },
}));
vi.mock('../src/data.js', () => ({
    getFilteredFeatures: () => h.filtered,
    getPatrimonialName: (f) => f.properties.name,
    isCategoryInName: () => false,
    updatePoiData: vi.fn(),
    applyFilters: h.applyFilters,
}));
vi.mock('../src/place-photo.js', () => ({
    publishedPhotos: (f) => f?.properties?.photos || [],
    unpublishedPhoto: vi.fn(async () => null),
}));
vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: h.openDetailsPanel }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', async () => {
    const real = await vi.importActual('../src/utils.js');
    return {
        escapeHtml: (s) => String(s ?? ''),
        getPoiId: (f) => f?.properties?.HW_ID,
        getPoiProp: (f, k) => f?.properties?.[k],
        calculateDistance: real.calculateDistance,
        getZoneFromCoords: () => 'Midoun',
        getDerivedZone: () => 'Midoun',
        getAccessPoint: () => null,
        getRealDistance: real.getRealDistance,
        getOrthodromicDistance: real.getOrthodromicDistance,
    };
});
vi.mock('../src/mobile-state.js', () => ({
    pushMobileLevel: h.pushMobileLevel,
    replaceMobileLevel: h.replaceMobileLevel,
    setFollowActive: h.setFollowActive,
    getCurrentView: () => h.currentView,
    setCurrentView: (v) => { h.currentView = v; },
}));
// La bande « Filtres actifs » lit la même source que celle du PC.
vi.mock('../src/filter-panel.js', () => ({
    getActiveFilters: () => h.activeFilters,
    removeActiveFilter: h.removeActiveFilter,
    resetAll: h.resetAll,
    getCategoryCounts: () => h.counts,
}));
vi.mock('../src/place-search.js', () => ({
    MAX_PLACES: 50, highlightQuery: (n) => n, queryWords: (q) => [q.toLowerCase()],
    searchPlaces: () => h.places, searchZones: () => [{ value: 'Midoun', label: 'Midoun', count: 3, kind: 'Zone' }],
}));
vi.mock('../src/circuit-list-service.js', () => ({
    getProcessedCircuits: () => h.circuits,
    formatUnseenLabel: () => '',
}));
// Les filtres des circuits, ceux de « Mes Circuits » (circuit-filters.js).
vi.mock('../src/circuit-filters.js', () => ({
    filterCircuits: () => h.circuitList,
    getActiveCircuitFilters: () => h.circuitFilters,
    removeCircuitFilter: h.removeCircuitFilter,
    resetCircuitFilters: h.resetCircuitFilters,
    circuitsEmptyHint: () => 'Aucun officiel pour ces critères.',
}));
// La fenêtre « Filtres » (PR 7) : map_filters.test.js.
vi.mock('../src/map-filters.js', () => ({
    openMapFilters: h.openMapFilters,
    closeMapFilters: h.closeMapFilters,
    refreshMeta: h.refreshFilterCounts,
}));
vi.mock('../src/circuit-routing.js', () => ({
    routeWholeCircuit: h.route,
    routePoints: h.detour,
    resolveEngine: async () => ({ key: 'brouter.de', base: 'https://brouter.de/brouter' }),
    normalizeRouting: (r) => ({ ...(r.force ? { force: r.force } : {}), variant: r.variant }),
    anchorOf: (f) => f.geometry.coordinates,
    splitTrackByAnchors: () => undefined,
}));
vi.mock('../src/circuit.js', () => ({
    autoCircuitNameFor: (steps) => `Auto ${steps.map((f) => f.properties.HW_ID).join('-')}`,
    isAutoNameOf: (steps, name) => String(name).startsWith('Auto '),
    isCircuitTested: () => false,
    isCircuitCompleted: (c) => !!c?._isCompleted,
    loadCircuitById: h.loadCircuit,
    collectCircuitPhotoUrls: async () => ({ urls: [], revoke: () => {} }),
}));
vi.mock('../src/circuit-lookup.js', () => ({
    getActiveCircuit: () => h.allCircuits.find((c) => String(c.id) === String(h.state.activeCircuitId)) || null,
    findCircuitById: (id) => (id == null ? null : h.allCircuits.find((c) => String(c.id) === String(id)) || null),
    circuitHasTrace: (c) => !!(c?.file || c?.realTrack?.length),
}));
vi.mock('../src/circuit-actions.js', () => ({
    getZonesData: () => null,
    saveTracedCircuit: h.saveTraced,
    handleCircuitVisitedToggle: h.toggleDone,
    setCircuitHidden: vi.fn(async () => {}),
    performCircuitDeletion: h.deleteCircuit,
    isOfficialCircuitId: (id) => String(id).startsWith('HW-'),
}));
vi.mock('../src/mobile-new-place.js', () => ({
    showNewPlaceModal: h.newPlace,
}));
vi.mock('../src/richEditor.js', () => ({ RichEditor: { openForCreate: h.createPlace } }));
vi.mock('../src/walk-notes.js', () => ({
    newWalkNote: (p) => ({ id: 'bn_1', ...p }),
    addWalkNote: h.addNote,
    pendingWalkNotes: h.pendingNotes,
}));
vi.mock('../src/place-twins-ui.js', () => ({ askNearbyBeforeCreate: h.nearby }));
vi.mock('../src/ui-circuit-editor.js', () => ({ generateCircuitQR: vi.fn() }));
vi.mock('../src/modal.js', () => ({ showConfirm: h.confirm }));
vi.mock('../src/toast.js', () => ({ showToast: h.showToast }));
vi.mock('../src/app-update.js', () => ({ announceUpdate: h.announceUpdate }));
vi.mock('../src/geo-permission.js', () => ({
    isGeoBlocked: (err) => err?.code === 1,
    geoErrorTexts: (err) => (err?.code === 1
        ? { title: 'Position indisponible', text: 'Vérifiez la localisation du téléphone.' }
        : { title: 'Position introuvable', text: 'Vérifiez que la localisation est activée.' }),
    openGeoPermissionHelp: h.openGeoHelp,
    onGeoPermissionGranted: (fn) => { h.onGranted = fn; return () => { h.onGranted = null; }; },
    inAppGeoSentence: () => h.inAppSentence,
}));
// Le rythme de l'alarme, le vrai ; le son, factice.
// La carte qui tourne : son pivot et son cap, sans Leaflet (essayée en aperçu).
vi.mock('../src/map-turn.js', () => ({
    createMapTurn: () => {
        const t = {
            pivot: null,
            deg: null,
            get turned() { return !!t.pivot; },
            pivotAt: (at) => { t.pivot = at; },
            to: (d) => { t.deg = d; },
            north: () => { t.pivot = null; t.deg = null; },
            toContainer: (p) => ({ x: p[0], y: p[1] }),
            remove: vi.fn(),
        };
        h.turn = t;
        return t;
    },
}));
vi.mock('../src/off-track-alarm.js', async (importOriginal) => ({
    ...(await importOriginal()),
    playAlarm: h.playAlarm,
    playBackOnTrack: h.playBack,
    unlockAlarmSound: h.unlockAlarm,
}));

const runRafs = () => { const q = h.rafs.splice(0); q.forEach((fn) => fn()); };
// Le tracé d'un circuit se télécharge (loadCircuitById) : l'écran s'ouvre après.
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });
// Un circuit que loadCircuitById trouve : officiel, avec son tracé.
const screenCircuit = (id, poiIds = ['A', 'B'], extra = {}) => ({
    id,
    name: `Circuit ${id}`,
    poiIds,
    isOfficial: true,
    file: `djerba/${id}.gpx`,
    realTrack: [[33.80, 10.90], [33.75, 10.85], [33.70, 10.80]],
    ...extra,
});
const csName = () => document.querySelector('.mmap-cs-name')?.textContent;
const poi = (id, lat, lng, extra = {}) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { HW_ID: id, name: `Lieu ${id}`, 'Catégorie': 'Mosquée', ...extra },
});
const setHash = (hash) => history.replaceState(null, '', hash || location.pathname);
const $ = (sel) => document.querySelector(sel);
const posBtn = () => $('#mmap-pos');
// Les pastilles des lieux ; les drapeaux ont leur propre groupe (clusterPane).
const cluster = () => h.clusters.filter((c) => !c.opts.clusterPane).at(-1);
const placeMarker = (id) => cluster().layers.find((m) => m.opts.title === `Lieu ${id}`);
const toast = () => $('#mmap-toast');
const toastTitle = () => toast().querySelector('.mmap-toast-txt').firstChild.textContent;
const toastSmall = () => toast().querySelector('.mmap-toast-txt small')?.textContent;
const puck = () => h.markers.filter((m) => !m.removed && m.opts?.zIndexOffset === 1000);

const BRUXELLES = { latitude: 50.8467, longitude: 4.3525 };
const HOUMT_SOUK = { latitude: 33.8754, longitude: 10.8575 };

let mm;
let watchSuccess = null;
let watchError = null;
let watchCount = 0;
const fix = (coords) => watchSuccess({ coords: { ...coords, accuracy: 10 } });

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

beforeEach(async () => {
    // Module neuf à chaque test : l'état de la position et le fond choisi
    // survivent volontairement à la fermeture de la carte.
    vi.resetModules();
    mm = await import('../src/mobile-map.js');
    document.body.innerHTML = '<div id="map"></div>';
    h.container = document.getElementById('map');
    h.rafs.length = 0;
    h.markers.length = 0;
    h.clusters.length = 0;
    h.mapHandlers = {};
    h.zoom = 11;
    h.base = 'plan';
    h.bounds = { minLat: 33.6, maxLat: 34.0, minLng: 10.7, maxLng: 11.1 };
    [h.fitBounds, h.flyTo, h.panTo, h.setView, h.setBaseLayer, h.emit, h.pushMobileLevel,
        h.replaceMobileLevel, h.setFollowActive, h.announceUpdate, h.openDetailsPanel, h.showToast, h.openGeoHelp,
        h.setActiveFilters, h.applyFilters, h.removeActiveFilter, h.resetAll,
        h.removeCircuitFilter, h.resetCircuitFilters, h.openMapFilters, h.closeMapFilters,
        h.toggleDone, h.loadCircuit, h.deleteCircuit, h.confirm,
        h.newPlace, h.nearby, h.createPlace].forEach((fn) => fn.mockClear());
    h.allCircuits = [];
    h.appState = {};
    h.state.isAdmin = false;
    h.state.activeCircuitId = null;
    h.state.currentCircuit = [];
    navigator.geolocation.clearWatch.mockClear();
    watchSuccess = null;
    watchError = null;
    watchCount = 0;
    h.inAppSentence = '';
    h.currentView = 'actions';
    h.state.loadedFeatures = [
        poi('A', 33.80, 10.90),
        poi('B', 33.70, 10.80),
        poi('C', 33.88, 11.02),
        poi('SCOUT', 36.80, 10.20, { candidate: true }), // à valider : hors du cadre
    ];
    h.state.customFeatures = [];
    h.state.activeFilters = {};
    h.filtered = h.state.loadedFeatures.slice(0, 3);
    h.activeFilters = [];
    h.counts = { 'Mosquée': 3 };
    h.places = [];
    h.circuits = [];
    h.circuitList = [];
    h.circuitFilters = [];
    h.size = null;
    h.state.officialCircuits = [{ id: 'officiel' }]; // la destination a des circuits
    h.state.myCircuits = [];
    setHash('#actions');
});

afterEach(() => {
    // Le Back ne ferme plus la carte (PR 8) : le Menu, posé sur elle, la ferme.
    if (mm.isMobileMapActive()) closeMap();
});

function openMap() {
    mm.openMobileMap();
    runRafs();
}

// Le Menu du dock se pose sur la carte, qui se ferme dessous (PR 8).
function closeMap() {
    $('#mmap-dock-menu').click();
}

describe('pastilleDiameter : la taille d\'une pastille selon son nombre de lieux', () => {
    it('suit la maquette : 36 px pour 26 lieux, 50 px pour 128', () => {
        expect(mm.pastilleDiameter(26)).toBe(36);
        expect(mm.pastilleDiameter(128)).toBe(50);
    });

    it('reste entre 32 et 50 px', () => {
        expect(mm.pastilleDiameter(2)).toBe(32);
        expect(mm.pastilleDiameter(5000)).toBe(50);
    });

    it('grandit avec le nombre', () => {
        const sizes = [2, 10, 30, 60, 100].map(mm.pastilleDiameter);
        expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    });
});

describe('formatFarDistance : la distance du message « loin »', () => {
    it('arrondie selon sa grandeur, comme on la dirait', () => {
        expect(mm.formatFarDistance(12400)).toBe('12 km');
        expect(mm.formatFarDistance(343000)).toBe('340 km');
        expect(mm.formatFarDistance(1912000)).toBe('1 900 km');
    });

    it('les milliers séparés par une espace insécable', () => {
        expect(mm.formatFarDistance(2000000)).toBe('2 000 km');
    });
});

describe('ouverture', () => {
    it('révèle la carte, pose son écran et son entrée d\'historique', () => {
        openMap();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(document.body.classList.contains('mmap-active')).toBe(true);
        expect($('.mmap-ui')).not.toBeNull();
        expect(h.pushMobileLevel).toHaveBeenCalledWith('carte');
    });

    it('cadre les lieux de la destination au-dessus du dock, sans les lieux du Scout à valider', () => {
        openMap();
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        const [frame, opts] = h.fitBounds.mock.calls[0];
        expect(frame).toEqual([[33.70, 10.80], [33.88, 11.02]]);
        expect(opts.paddingTopLeft).toEqual([20, 72]);
        expect(opts.maxZoom).toBe(16);
    });

    it('destination encore vide : le cadre enregistré', () => {
        h.state.loadedFeatures = [];
        h.state.destinations.maps.djerba = { bounds: [[33.6, 10.7], [33.95, 11.1]] };
        openMap();
        expect(h.fitBounds.mock.calls[0][0]).toEqual([[33.6, 10.7], [33.95, 11.1]]);
        delete h.state.destinations.maps.djerba;
    });

    it('pose les lieux de la carte du PC, avec ses filtres, regroupés comme sur PC', () => {
        openMap();
        expect(cluster().opts).toMatchObject({
            spiderfyOnMaxZoom: true, showCoverageOnHover: false, chunkedLoading: true, maxClusterRadius: 50,
        });
        expect(cluster().layers.map((m) => m.opts.title)).toEqual(['Lieu A', 'Lieu B', 'Lieu C']);
    });

    it('suit les filtres : la liste change, les lieux aussi', () => {
        openMap();
        h.listeners['data:filtered']([h.state.loadedFeatures[1]]);
        expect(cluster().layers.map((m) => m.opts.title)).toEqual(['Lieu B']);
    });

    it('dessine les pastilles de la maquette, avec leur nombre', () => {
        openMap();
        const icon = cluster().opts.iconCreateFunction({ getChildCount: () => 26 }).divIcon;
        expect(icon.className).toBe('mmap-pastille');
        expect(icon.html).toBe('<span>26</span>');
        expect(icon.iconSize).toEqual([36, 36]);
    });

    it('le dock : quatre boutons, chacun avec son mot ; « Créer » à la place de « Carte »', async () => {
        openMap();
        await settle();
        const words = [...document.querySelectorAll('.mmap-dock-btn span:not(.mmap-dock-dot)')].map((s) => s.textContent);
        expect(words.filter(Boolean)).toEqual(['Créer', 'Filtre', 'Note', 'Menu']);
        expect($('.mmap-dock-btn.is-active')).toBeNull();
    });

    it('carte indisponible : rien ne s\'ouvre', async () => {
        vi.resetModules();
        vi.doMock('../src/map.js', () => ({
            map: null, initMap: vi.fn(), createHistoryWalkIcon: vi.fn(),
            setBaseLayer: vi.fn(), getBaseLayerName: () => 'plan', baseLayerThumbUrl: () => '',
        }));
        const fresh = await import('../src/mobile-map.js');
        fresh.openMobileMap();
        expect(fresh.isMobileMapActive()).toBe(false);
        expect(document.body.classList.contains('mmap-active')).toBe(false);
        expect(h.showToast).toHaveBeenCalledWith('Carte indisponible.', 'error');
        vi.doMock('../src/map.js', () => mapModule());
    });
});

describe('fonds de carte', () => {
    it('le bouton montre l\'autre fond, avec son nom', () => {
        openMap();
        expect($('#mmap-layer-lb').textContent).toBe('Satellite');
        expect($('#mmap-layer').getAttribute('aria-label')).toBe('Passer en Satellite');
        expect($('#mmap-layer-img').getAttribute('src')).toBe('https://tuiles.test/satellite.png');
    });

    it('un toucher passe en Satellite ; le bouton propose alors le Plan', () => {
        openMap();
        $('#mmap-layer').click();
        expect(h.setBaseLayer).toHaveBeenLastCalledWith('satellite');
        expect($('#mmap-layer-lb').textContent).toBe('Plan');
        expect($('#mmap-layer-img').getAttribute('src')).toBe('https://tuiles.test/plan.png');
    });

    it('la carte fermée rend le Plan aux autres écrans ; rouverte, elle reprend le Satellite', () => {
        openMap();
        $('#mmap-layer').click();
        closeMap();
        expect(h.setBaseLayer).toHaveBeenLastCalledWith('plan');
        openMap();
        expect(h.setBaseLayer).toHaveBeenLastCalledWith('satellite');
    });
});

describe('aperçu d\'un lieu', () => {
    it('un lieu touché ouvre l\'aperçu sous l\'icône de position', () => {
        openMap();
        placeMarker('A').click();
        const bottom = $('#mmap-bottom');
        expect(bottom.querySelector('.pv-sheet')).not.toBeNull();
        expect(bottom.lastElementChild.classList.contains('pv-sheet')).toBe(true);
        expect(bottom.firstElementChild.classList.contains('mmap-ctl-row')).toBe(true);
        expect(h.pushMobileLevel).toHaveBeenCalledWith('sheet');
        expect(h.panTo).toHaveBeenCalled();
    });

    it('avec la position connue, l\'aperçu donne la distance au lieu', () => {
        openMap();
        posBtn().click();
        fix({ latitude: 33.8030, longitude: 10.90 });
        placeMarker('A').click();
        expect($('.pv-eyebrow').textContent).toBe('À 330 M · MOSQUÉE');
    });

    it('le Back ferme d\'abord l\'aperçu ; la carte reste', () => {
        openMap();
        placeMarker('A').click();
        setHash('#carte');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('sans rien d\'ouvert, le Back laisse la carte : sous son entrée, il quitte Heripia (PR 8)', () => {
        openMap();
        setHash('#actions'); // une entrée laissée par un rechargement
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(true);
        setHash(''); // le démarrage sans adresse vaut #carte
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.emit).not.toHaveBeenCalledWith('mobile:switch-view', expect.anything());
    });
});

describe('« Fiche », puis retour à la carte', () => {
    function openFiche() {
        openMap();
        placeMarker('C').click();
        setHash('#sheet');
        $('#pv-fiche').click();
    }

    it('« Fiche » ouvre la fiche par-dessus l\'aperçu et ferme la carte (PR 6)', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openFiche();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(2, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
        // Sa croix : le Back, qui rend la carte avec l'aperçu.
        h.openDetailsPanel.mock.calls.at(-1)[3].onMobileClose();
        expect(back).toHaveBeenCalledTimes(1);
        back.mockRestore();
    });

    it('le Back depuis la fiche rouvre la carte où on l\'a laissée', () => {
        openFiche();
        h.pushMobileLevel.mockClear();
        h.fitBounds.mockClear();
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.pushMobileLevel).not.toHaveBeenCalled(); // l'entrée #carte est déjà là
        expect(h.fitBounds).not.toHaveBeenCalled();       // la vue reste où on l'a laissée
        expect(mm.getResumeMobileMap()).toBe(false);
    });

    it('la fiche fermée sans le Back (sa corbeille) : le Back qui retire son entrée, une fois (PR 8)', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openFiche();
        setHash('#p');
        h.listeners['details-panel:closed']();
        expect(back).toHaveBeenCalledTimes(1);
        expect(mm.getResumeMobileMap()).toBe('fiche'); // onHwBack la rouvre
        mm.goHomeMap(); // « Mes Circuits » demandé ensuite : déjà en route
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#sheet');
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect($('.pv-sheet')).not.toBeNull(); // l'aperçu revient
        back.mockRestore();
    });

    it('fermée par le Back : son entrée est déjà partie, rien de plus', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openFiche();
        setHash('#sheet');
        h.listeners['details-panel:closed']();
        expect(back).not.toHaveBeenCalled();
        back.mockRestore();
    });
});

// ─── PR 2 : LA RECHERCHE ─────────────────────────────────────────────────────

const searchBtn = () => $('#mmap-search-btn');
const pane = () => $('#mmap-search-pane');
const searchInput = () => $('#mmap-search-input');
const isSearching = () => $('.mmap-ui').classList.contains('is-searching');
const typeSearch = (text) => {
    searchInput().value = text;
    searchInput().dispatchEvent(new Event('input'));
};
// Ouvre la recherche et choisit un lieu de ses résultats.
function choosePlace(id) {
    h.places = [h.state.loadedFeatures.find((f) => f.properties.HW_ID === id)];
    searchBtn().click();
    typeSearch('lieu');
    $(`[data-id="${id}"]`).click();
}

describe('la recherche en haut de la carte', () => {
    it('fermée : « Rechercher à Djerba », au-dessus de Plan / Satellite', () => {
        openMap();
        expect(searchBtn().textContent.replace(/\s+/g, ' ').trim()).toBe('Rechercher à Djerba');
        const top = $('.mmap-top');
        expect(top.firstElementChild.id).toBe('mmap-head');
        expect(top.lastElementChild.id).toBe('mmap-layer');
        expect(pane().hidden).toBe(true);
    });

    it('touchée : elle s\'ouvre sur sa propre entrée d\'historique, avec la grille des catégories', () => {
        openMap();
        searchBtn().click();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('recherche');
        expect(isSearching()).toBe(true);
        expect(pane().hidden).toBe(false);
        expect($('[data-cat="Mosquée"]')).not.toBeNull();
    });

    it('aperçu ouvert : la recherche le ferme et prend la place de son entrée', () => {
        openMap();
        placeMarker('A').click();
        searchBtn().click();
        expect($('.pv-sheet')).toBeNull();
        expect(h.replaceMobileLevel).toHaveBeenCalledWith('recherche');
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('recherche');
    });

    it('elle efface le message de la carte', () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES); // « loin » : le message de la carte
        expect(toast().hidden).toBe(false);
        searchBtn().click();
        expect(toast().hidden).toBe(true);
    });

    it('la flèche remonte l\'historique ; ce Back referme la recherche, la carte reste', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        searchBtn().click();
        typeSearch('lieu');
        $('#mmap-search-back').click();
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#carte');
        mm.mobileMapBack();
        expect(isSearching()).toBe(false);
        expect(pane().hidden).toBe(true);
        expect(mm.isMobileMapActive()).toBe(true);
        searchBtn().click(); // rouverte : champ vide
        expect(searchInput().value).toBe('');
        back.mockRestore();
    });
});

describe('un lieu choisi dans la recherche', () => {
    it('la carte le centre et ouvre son aperçu, comme un lieu touché', () => {
        openMap();
        choosePlace('A');
        expect(h.setView).toHaveBeenCalledWith({ lat: 33.80, lng: 10.90 }, 16, { animate: false });
        expect(cluster().shown).toBe(placeMarker('A'));
        expect($('.pv-sheet')).not.toBeNull();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('sheet');
        expect(pane().hidden).toBe(true);
        expect(isSearching()).toBe(false);
    });

    it('déjà plus près que le zoom 16 : la carte garde son zoom', () => {
        openMap();
        h.zoom = 18;
        choosePlace('A');
        expect(h.setView).toHaveBeenCalledWith({ lat: 33.80, lng: 10.90 }, 18, { animate: false });
    });

    it('le Back rend la liste des résultats (Stefan, 07/12/2026)', () => {
        openMap();
        choosePlace('A');
        setHash('#recherche');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(pane().hidden).toBe(false);
        expect(isSearching()).toBe(true);
        expect(searchInput().value).toBe('lieu');
        expect($('[data-id="A"]')).not.toBeNull();
    });

    it('la barre touchée sous l\'aperçu fait le même Back', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        choosePlace('A');
        searchBtn().click();
        expect(back).toHaveBeenCalledTimes(1);
        expect(h.pushMobileLevel).not.toHaveBeenLastCalledWith('recherche');
        back.mockRestore();
    });

    it('caché par un filtre : il a un repère le temps de son aperçu', () => {
        h.filtered = h.state.loadedFeatures.slice(0, 2); // C caché
        openMap();
        choosePlace('C');
        const temp = h.markers.filter((m) => m.opts?.zIndexOffset === 500);
        expect(temp).toHaveLength(1);
        expect(temp[0].opts.title).toBe('Lieu C');
        expect($('.pv-sheet')).not.toBeNull();
        setHash('#recherche');
        mm.mobileMapBack();
        expect(temp[0].removed).toBe(true);
    });

    it('le filtre retiré pendant son aperçu : son repère part, le lieu revient parmi les autres', () => {
        h.filtered = h.state.loadedFeatures.slice(0, 2);
        openMap();
        choosePlace('C');
        const temp = h.markers.find((m) => m.opts?.zIndexOffset === 500);
        h.listeners['data:filtered'](h.state.loadedFeatures.slice(0, 3));
        expect(temp.removed).toBe(true);
        expect(placeMarker('C')).toBeDefined();
    });

    it('« Fiche », puis Back : la carte revient avec la liste des résultats', () => {
        openMap();
        choosePlace('C');
        setHash('#sheet');
        $('#pv-fiche').click();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(2, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.getResumeMobileMap()).toBe('fiche');
        setHash('#sheet'); // le Back depuis la fiche : l'aperçu revient, la recherche attend dessous
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect($('.pv-name').textContent).toBe('Lieu C');
        expect(pane().hidden).toBe(true);
        setHash('#recherche'); // Back suivant : la liste des résultats
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(pane().hidden).toBe(false);
        expect(searchInput().value).toBe('lieu');
        expect($('[data-id="C"]')).not.toBeNull();
        setHash('#carte'); // Back suivant : la recherche se ferme
        mm.mobileMapBack();
        expect(pane().hidden).toBe(true);
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('Menu, aperçu ouvert sous la recherche : au retour, l\'aperçu, puis la liste des résultats (PR 8)', () => {
        openMap();
        choosePlace('A');
        $('#mmap-dock-menu').click();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('view');
        setHash('#sheet'); // le Back depuis le Menu
        mm.resumeMobileMap();
        runRafs();
        expect($('.pv-sheet')).not.toBeNull();
        setHash('#recherche');
        mm.mobileMapBack();
        expect(pane().hidden).toBe(false);
        expect(searchInput().value).toBe('lieu');
    });
});

describe('une catégorie choisie dans la grille', () => {
    it('c\'est le filtre « catégories » du PC ; la recherche se ferme, la carte cadre ses lieux sous la bande', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        h.state.activeFilters = { zone: 'Midoun', categories: [] };
        openMap();
        h.fitBounds.mockClear();
        searchBtn().click();
        $('[data-cat="Mosquée"]').click();
        expect(h.setActiveFilters).toHaveBeenCalledWith({ zone: 'Midoun', categories: ['Mosquée'] });
        expect(h.applyFilters).toHaveBeenCalled();
        expect(back).toHaveBeenCalledTimes(1);
        expect(h.fitBounds).not.toHaveBeenCalled(); // pas avant que la recherche soit fermée
        setHash('#carte');
        mm.mobileMapBack();
        expect(pane().hidden).toBe(true);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        const [frame, opts] = h.fitBounds.mock.calls[0];
        expect(frame.points).toEqual([[33.80, 10.90], [33.70, 10.80], [33.88, 11.02]]);
        expect(opts.maxZoom).toBe(16);
        back.mockRestore();
    });

    it('une zone trouvée : le filtre Zone, cadré une fois la recherche fermée', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        h.state.activeFilters = { zone: 'Ajim', zoneAround: { zone: 'Ajim', km: 3 }, categories: [] };
        openMap();
        h.fitBounds.mockClear();
        searchBtn().click();
        typeSearch('midoun');
        $('#mmap-search-body [data-zone]').click();
        expect(h.setActiveFilters).toHaveBeenCalledWith({ zone: 'Midoun', zoneAround: null, categories: [] });
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).not.toHaveBeenCalled();
        setHash('#carte');
        mm.mobileMapBack();
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        back.mockRestore();
    });

    it('des coordonnées : un repère, qu\'un toucher retire', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        phoneScreen(); // une vraie taille : le repère se centre au-dessus du tiroir
        openMap();
        searchBtn().click();
        typeSearch('33.8787, 10.8413');
        $('[data-position]').click();
        setHash('#carte');
        mm.mobileMapBack();
        const pin = h.markers.find((m) => m.opts?.title === 'Position cherchée');
        expect(pin.latlng).toEqual([33.8787, 10.8413]);
        expect($('#mmap-toast').textContent).toContain('Position trouvée');
        pin.click();
        expect(pin.removed).toBe(true);
        back.mockRestore();
    });

    it('la recherche refermée sans choix ne recadre pas la carte', () => {
        openMap();
        h.fitBounds.mockClear();
        searchBtn().click();
        setHash('#carte');
        mm.mobileMapBack();
        expect(h.fitBounds).not.toHaveBeenCalled();
    });
});

describe('la bande « Filtres actifs » et le point sur Filtre', () => {
    const FILTERS = [
        { id: 'zone', section: 'localisation', label: 'Zone : Midoun' },
        { id: 'categorie:Mosquée', section: 'categories', label: 'Mosquée' },
    ];

    it('sans filtre : ni bande, ni point', () => {
        openMap();
        expect($('#mmap-band').hidden).toBe(true);
        expect($('.mmap-dock-dot').hidden).toBe(true);
        expect($('#mmap-dock-filter').hasAttribute('aria-label')).toBe(false);
    });

    it('une puce par filtre, puis « Tout réinitialiser », sans « Filtres actifs » devant', () => {
        h.activeFilters = FILTERS;
        openMap();
        const band = $('#mmap-band');
        expect(band.hidden).toBe(false);
        const chips = [...band.querySelectorAll('.mmap-chip')];
        expect(chips.map((c) => c.dataset.remove)).toEqual(['zone', 'categorie:Mosquée']);
        const words = [...band.querySelectorAll('.mmap-chip > span:not(.mmap-chip-ico)')].map((w) => w.textContent);
        expect(words).toEqual(['Zone : Midoun', 'Mosquée']);
        expect(chips[0].querySelector('.mmap-chip-ico')).toBeNull();
        expect(chips[1].querySelector('.mmap-chip-ico svg')).not.toBeNull(); // l'icône de la catégorie
        expect(chips[1].getAttribute('aria-label')).toBe('Retirer le filtre Mosquée');
        expect(band.lastElementChild.textContent).toBe('Tout réinitialiser');
        expect(band.textContent).not.toContain('Filtres actifs');
    });

    it('un point sur le bouton Filtre, et son nom le dit', () => {
        h.activeFilters = FILTERS;
        openMap();
        expect($('.mmap-dock-dot').hidden).toBe(false);
        expect($('#mmap-dock-filter').getAttribute('aria-label')).toBe('Filtre, 2 actifs');
    });

    it('une puce touchée retire son filtre ; la carte reste où elle est', () => {
        h.activeFilters = FILTERS;
        openMap();
        h.fitBounds.mockClear();
        $('[data-remove="categorie:Mosquée"] span').click();
        expect(h.removeActiveFilter).toHaveBeenCalledWith('categorie:Mosquée');
        expect(h.fitBounds).not.toHaveBeenCalled();
    });

    it('« Tout réinitialiser » les retire tous', () => {
        h.activeFilters = FILTERS;
        openMap();
        $('.mmap-band-clear').click();
        expect(h.resetAll).toHaveBeenCalled();
    });

    it('les filtres changent : la bande et le point suivent', () => {
        openMap();
        h.activeFilters = FILTERS.slice(1);
        h.listeners['data:filtered'](h.filtered);
        expect($('#mmap-band').hidden).toBe(false);
        expect($('.mmap-dock-dot').hidden).toBe(false);
        expect($('#mmap-dock-filter').getAttribute('aria-label')).toBe('Filtre, 1 actif');
        h.activeFilters = [];
        h.listeners['data:filtered'](h.filtered);
        expect($('#mmap-band').hidden).toBe(true);
        expect($('#mmap-band').innerHTML).toBe('');
        expect($('.mmap-dock-dot').hidden).toBe(true);
    });
});

describe('un circuit choisi dans la recherche', () => {
    async function chooseCircuit() {
        h.circuits = [{ id: 'c1', name: 'Circuit de Midoun', _zoneName: 'Midoun', _poiCount: 2, _distDisplay: '2,0 km' }];
        h.allCircuits = [screenCircuit('c1')];
        openMap();
        searchBtn().click();
        setHash('#recherche');
        typeSearch('midoun');
        $('[data-circuit="c1"]').click();
        await settle();
    }

    it('son écran s\'ouvre sur la carte, par-dessus la recherche, qui se cache', async () => {
        await chooseCircuit();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.loadCircuit).toHaveBeenCalledWith('c1');
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('circuit');
        expect(h.replaceMobileLevel).not.toHaveBeenCalledWith('circuit');
        expect(pane().hidden).toBe(true);
        expect(csName()).toBe('Circuit c1');
        expect(h.emit).not.toHaveBeenCalledWith('mobile:open-circuit', expect.anything());
    });

    it('le Back rend la liste des résultats, comme pour un lieu ; le circuit se ferme', async () => {
        await chooseCircuit();
        setHash('#recherche');
        mm.mobileMapBack();
        expect($('.mmap-cs')).toBeNull();
        expect(pane().hidden).toBe(false);
        expect(searchInput().value).toBe('midoun');
        expect(h.emit).toHaveBeenCalledWith('circuit:clear', false);
    });
});

// ─── LES GESTES POSÉS SUR L'ÉCRAN ────────────────────────────────────────────

describe('les gestes posés sur l\'écran de la carte (défaut trouvé par Stefan le 07/12/2026)', () => {
    // Leaflet écoute le doigt, la souris et la molette sur le conteneur de la
    // carte : un geste qui lui arrive déplace ou zoome la carte, et une liste
    // posée dessus ne défile plus.
    const GESTURES = ['touchstart', 'mousedown', 'wheel'];
    let reached;
    beforeEach(() => {
        reached = [];
        GESTURES.forEach((type) => h.container.addEventListener(type, () => reached.push(type)));
    });
    function gesture(el) {
        el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
        el.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 }));
    }

    it('sur la liste des résultats, ils n\'arrivent pas à la carte ; un résultat touché s\'ouvre toujours', () => {
        h.places = h.state.loadedFeatures.slice(0, 3);
        openMap();
        searchBtn().click();
        typeSearch('lieu');
        gesture($('[data-id="B"]'));
        gesture(pane());
        expect(reached).toEqual([]);
        $('[data-id="B"]').click();
        expect($('.pv-sheet')).not.toBeNull();
    });

    it('pareil sur la barre, la bande, le dock et l\'aperçu', () => {
        h.activeFilters = [{ id: 'zone', section: 'localisation', label: 'Zone : Midoun' }];
        openMap();
        placeMarker('A').click();
        [searchBtn(), $('#mmap-band'), $('#mmap-dock-filter'), $('.pv-sheet')].forEach(gesture);
        expect(reached).toEqual([]);
    });

    it('sur la carte elle-même, ils lui arrivent toujours', () => {
        const tiles = document.createElement('div'); // les tuiles et les lieux, à côté de l'écran
        h.container.append(tiles);
        openMap();
        gesture(tiles);
        expect(reached).toEqual(GESTURES);
    });
});

describe('le dock pendant l\'essai', () => {
    it('Filtre : la fenêtre « Filtres », sur l\'onglet Lieux et sa propre entrée (PR 7)', () => {
        h.filtered = [poi(1, 33.80, 10.90), poi(2, 33.70, 10.80), poi(3, 33.75, 10.85)];
        openMap();
        $('#mmap-dock-filter').click();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('filtres');
        expect(h.openMapFilters).toHaveBeenCalledTimes(1);
        const win = h.openMapFilters.mock.calls[0][0];
        expect(win.tab).toBe('places');
        expect(win.placesCount()).toBe(3); // « Voir 3 lieux » : ceux de la carte
        $('#mmap-dock-filter').click(); // déjà ouverte : rien de plus
        expect(h.openMapFilters).toHaveBeenCalledTimes(1);
    });

    it('Menu : il se pose sur la carte, qui se ferme dessous ; le Back la rend comme on l\'a laissée (PR 8)', () => {
        openMap();
        setHash('#carte');
        $('#mmap-dock-menu').click();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(document.body.classList.contains('mmap-active')).toBe(false);
        expect($('.mmap-ui')).toBeNull();
        expect(cluster().removed).toBe(true);
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
        expect(mm.getResumeMobileMap()).toBe('view');
        h.pushMobileLevel.mockClear();
        h.fitBounds.mockClear();
        mm.resumeMobileMap(); // le Back depuis le Menu : #carte
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.pushMobileLevel).not.toHaveBeenCalled(); // l'entrée #carte est déjà là
        expect(h.fitBounds).not.toHaveBeenCalled();       // la carte reste où on l'a laissée
        expect(mm.getResumeMobileMap()).toBe(false);
        expect(h.currentView).toBe('carte');              // le Menu, touché ensuite, repose son entrée
    });

    it('« Nouveau lieu », en bas à gauche : la fenêtre sur la carte ; annulé, on reste sur la carte', async () => {
        openMap();
        $('#mmap-add-place').click();
        await settle();
        expect(h.newPlace).toHaveBeenCalledTimes(1);
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.openDetailsPanel).not.toHaveBeenCalled();
        expect(h.emit).not.toHaveBeenCalledWith('mobile:switch-view', expect.anything());
    });

    it('« Nouveau lieu » : l\'éditeur du lieu, nom vide ; enregistré, sa fiche se pose sur la carte ; le Back la rend', async () => {
        openMap();
        setHash('#carte');
        h.newPlace.mockResolvedValueOnce({ latitude: 33.78, longitude: 10.87 });
        $('#mmap-add-place').click();
        await settle();
        expect(h.nearby).toHaveBeenCalledWith(33.78, 10.87);
        // L'éditeur s'ouvre sur la carte, le nom vide ; rien n'est encore créé.
        // Hors suivi : un lieu de terrain sans circuit (terrain-mark.js, admin seulement).
        expect(h.createPlace).toHaveBeenCalledWith(33.78, 10.87, [], { onCreated: expect.any(Function), terrain: { circuit: null } });
        expect(h.openDetailsPanel).not.toHaveBeenCalled();
        expect(mm.isMobileMapActive()).toBe(true);
        // Enregistré : la fiche du lieu se pose sur la carte.
        h.createPlace.mock.calls[0][3].onCreated(7);
        expect(h.openDetailsPanel).toHaveBeenCalledWith(7, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('« Nouveau lieu », un lieu déjà tout près : « Ouvrir ce lieu » ; sa fiche se pose sur la carte, rien n\'est créé', async () => {
        openMap();
        h.newPlace.mockResolvedValueOnce({ latitude: 33.80, longitude: 10.90 });
        h.nearby.mockResolvedValueOnce('opened');
        $('#mmap-add-place').click();
        await settle();
        expect(h.createPlace).not.toHaveBeenCalled();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
    });

    it('rouverte à neuf, elle oublie la recherche', () => {
        openMap();
        searchBtn().click();
        typeSearch('lieu');
        closeMap();
        openMap();
        searchBtn().click();
        expect(searchInput().value).toBe('');
        expect($('[data-cat="Mosquée"]')).not.toBeNull();
    });
});

describe('icône de position : trois états', () => {
    it('éteinte au départ', () => {
        openMap();
        expect(posBtn().className).toBe('mmap-ctl mmap-pos is-off');
        expect(posBtn().getAttribute('aria-label')).toBe('Afficher ma position');
    });

    it('touchée près des lieux : pleine, la carte rejoint la position', () => {
        openMap();
        posBtn().click();
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(watchCount).toBe(1);
        fix(HOUMT_SOUK);
        expect(h.flyTo).toHaveBeenCalledWith([HOUMT_SOUK.latitude, HOUMT_SOUK.longitude], 16, expect.any(Object));
        expect(puck()).toHaveLength(1);
        expect(puck()[0].opts.interactive).toBe(false);
        expect(toast().hidden).toBe(true);
    });

    it('un geste sur la carte la libère : contour', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        h.mapHandlers.dragstart();
        expect(posBtn().classList.contains('is-free')).toBe(true);
        expect(posBtn().getAttribute('aria-label')).toBe('Aller à ma position');
    });

    it('en contour, un toucher ramène la carte sur la position', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        h.mapHandlers.dragstart();
        h.flyTo.mockClear();
        posBtn().click();
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(h.flyTo).toHaveBeenCalledWith([HOUMT_SOUK.latitude, HOUMT_SOUK.longitude], 16, expect.any(Object));
    });

    it('pleine, un toucher l\'éteint et retire le point bleu', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        posBtn().click();
        expect(posBtn().classList.contains('is-off')).toBe(true);
        expect(navigator.geolocation.clearWatch).toHaveBeenCalled();
        expect(puck()).toHaveLength(0);
    });

    it('la carte suit : elle ne bouge que si le point quitte le milieu de l\'écran', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        h.panTo.mockClear();
        fix({ latitude: 33.80, longitude: 10.90 }); // dans la zone du milieu
        expect(h.panTo).not.toHaveBeenCalled();
        fix({ latitude: 34.20, longitude: 10.90 }); // sorti
        expect(h.panTo).toHaveBeenCalledWith([34.20, 10.90], expect.any(Object));
    });

    it('garde son état quand la carte se ferme : rouverte, la position reprend', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        closeMap();
        expect(puck()).toHaveLength(0); // la recherche s'arrête avec la carte
        openMap();
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(watchCount).toBe(2);
        h.flyTo.mockClear();
        fix(HOUMT_SOUK);
        expect(h.flyTo).toHaveBeenCalled();
    });
});

describe('le message « loin » (Stefan, 06/12/2026)', () => {
    it('à plus de 10 km des lieux : la carte reste sur la destination, l\'icône passe en contour', () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES);
        expect(h.flyTo).not.toHaveBeenCalled();
        expect(posBtn().classList.contains('is-free')).toBe(true);
        expect(toastTitle()).toBe('Vous êtes à 2 000 km du lieu le plus proche.');
        expect(toastSmall()).toBe('La carte reste sur les lieux de Djerba.');
    });

    it('un toucher sur l\'icône mène quand même à la position', () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES);
        posBtn().click();
        expect(h.flyTo).toHaveBeenCalledWith([BRUXELLES.latitude, BRUXELLES.longitude], 16, expect.any(Object));
        expect(posBtn().classList.contains('is-on')).toBe(true);
    });

    it('juste au bord des lieux (moins de 10 km) : pas de message, la carte rejoint la position', () => {
        openMap();
        posBtn().click();
        fix({ latitude: 33.92, longitude: 11.02 }); // ~4,4 km au nord du cadre
        expect(toast().hidden).toBe(true);
        expect(h.flyTo).toHaveBeenCalled();
    });

    it('le message se ferme seul', () => {
        vi.useFakeTimers();
        try {
            openMap();
            posBtn().click();
            fix(BRUXELLES);
            expect(toast().hidden).toBe(false);
            vi.advanceTimersByTime(6000);
            expect(toast().hidden).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('carte rouverte, position déjà allumée : contour, sans répéter le message', () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES);
        posBtn().click(); // contour → pleine
        closeMap();
        openMap();
        fix(BRUXELLES);
        expect(posBtn().classList.contains('is-free')).toBe(true);
        expect(toast().hidden).toBe(true);
    });
});

describe('position indisponible', () => {
    it('refusée : l\'icône s\'éteint, le message propose « Comment faire ? »', () => {
        openMap();
        posBtn().click();
        watchError({ code: 1 });
        expect(posBtn().classList.contains('is-off')).toBe(true);
        expect(toastTitle()).toBe('Position indisponible');
        const help = toast().querySelector('.mmap-toast-btn');
        expect(help.textContent).toBe('Comment faire ?');
        help.click();
        expect(h.openGeoHelp).toHaveBeenCalled();
        expect(toast().hidden).toBe(true);
    });

    it('autorisée de nouveau : nouvel essai, sans message s\'il échoue encore', () => {
        openMap();
        posBtn().click();
        watchError({ code: 1 });
        h.onGranted();
        expect(watchCount).toBe(2);
        expect(posBtn().classList.contains('is-on')).toBe(true);
        $('#mmap-toast').hidden = true;
        watchError({ code: 1 });
        expect(toast().hidden).toBe(true);
        expect(posBtn().classList.contains('is-off')).toBe(true);
    });

    it('navigateur d\'une appli (Facebook…) : l\'icône s\'éteint aussi', () => {
        h.inAppSentence = 'Le navigateur de Facebook ne donne pas votre position.';
        openMap();
        posBtn().click();
        watchError({ code: 2 });
        expect(posBtn().classList.contains('is-off')).toBe(true);
        expect(toast().querySelector('.mmap-toast-btn')).not.toBeNull();
    });

    it('introuvable avant toute position : la recherche continue, un seul message', () => {
        openMap();
        posBtn().click();
        watchError({ code: 3 });
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(toastTitle()).toBe('Position introuvable');
        $('#mmap-toast').hidden = true;
        watchError({ code: 3 });
        expect(toast().hidden).toBe(true);
    });

    it('perdue après une position : le point bleu s\'efface au troisième échec', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        watchError({ code: 3 });
        watchError({ code: 3 });
        expect(puck()).toHaveLength(1);
        watchError({ code: 3 });
        expect(puck()).toHaveLength(0);
        expect(posBtn().classList.contains('is-on')).toBe(true);
    });
});

describe('mention des sources', () => {
    it('claire sur le satellite, foncée sur le plan', () => {
        openMap();
        const sat = () => h.container.classList.contains('mmap-sat');
        const label = () => $('#mmap-layer').getAttribute('aria-label');
        expect(sat()).toBe(label() === 'Passer en Plan');
        const before = sat();
        $('#mmap-layer').click();
        expect(sat()).toBe(!before);
        expect(sat()).toBe(label() === 'Passer en Plan');
    });

    it('un toucher la déplie, un autre (hors de ses liens) la replie', () => {
        h.container.innerHTML = '<div class="leaflet-control-attribution"><a href="#">CARTO</a> contributors</div>';
        openMap();
        const attr = $('.leaflet-control-attribution');
        attr.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        expect(attr.classList.contains('is-open')).toBe(true);
        attr.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        expect(attr.classList.contains('is-open')).toBe(false);
    });

    it('le premier toucher sur un lien déplie sans ouvrir le lien', () => {
        h.container.innerHTML = '<div class="leaflet-control-attribution"><a href="#x">CARTO</a></div>';
        openMap();
        const link = $('.leaflet-control-attribution a');
        const evt = new MouseEvent('click', { bubbles: true, cancelable: true });
        link.dispatchEvent(evt);
        expect(evt.defaultPrevented).toBe(true);
        expect($('.leaflet-control-attribution').classList.contains('is-open')).toBe(true);
    });

    it('repliée quand la carte se ferme', () => {
        h.container.innerHTML = '<div class="leaflet-control-attribution">CARTO</div>';
        openMap();
        const attr = $('.leaflet-control-attribution');
        attr.click();
        closeMap();
        expect(attr.classList.contains('is-open')).toBe(false);
    });
});

// ─── PR 3 : LE TIROIR DES CIRCUITS ET LES DRAPEAUX DE DÉPART ─────────────────

const drawer = () => $('.mmap-drawer');
const drawerHeight = () => drawer().dataset.height;
const drawerTitle = () => $('.mmap-dr-title').textContent;
const drawerCards = () => [...document.querySelectorAll('.mmap-dr-list .mc-card')].map((c) => c.dataset.id);
const handle = () => $('.mmap-dr-handle');
const startsCluster = () => h.clusters.filter((c) => c.opts.clusterPane).at(-1);
const flags = () => startsCluster().layers;
const flagOf = (id) => flags().find((m) => m.opts.title === `Circuit ${id}`);

// Un circuit, tel que getProcessedCircuits le rend : ses étapes, dans l'ordre.
const circuit = (id, stops, extra = {}) => ({
    id,
    name: `Circuit ${id}`,
    _validPois: stops.map(([lat, lng]) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] } })),
    _poiCount: stops.length,
    _distDisplay: '3.2 km',
    ...extra,
});

// Les mesures d'un téléphone, que jsdom ne prend pas : l'écran de la carte
// fait 375 × 812 px, le dock 76 px, la rangée de l'icône de position 56 px ;
// la recherche est à 12 px du haut et son bas à 81 px ; le tiroir mesure la
// hauteur qu'on lui donne. Ses hauteurs : baissé 64 px, à mi-hauteur 374
// (46 % de l'écran), remonté 728 (jusqu'à 8 px du haut). La carte factice va
// de 34,0° (en haut) à 33,6° (en bas) : à mi-hauteur, on en voit de 33,96° à
// 33,82° ; baissé, jusqu'à 33,67°.
let unstubScreen = null;
function phoneScreen() {
    const undo = [];
    const stub = (proto, prop, get) => {
        const own = Object.getOwnPropertyDescriptor(proto, prop);
        Object.defineProperty(proto, prop, { configurable: true, get() { return get(this); } });
        undo.push(() => { if (own) Object.defineProperty(proto, prop, own); else delete proto[prop]; });
    };
    const is = (el, cls) => el.classList.contains(cls);
    const drawerPx = (el) => parseFloat(el.querySelector('.mmap-drawer')?.style.height) || 0;
    stub(HTMLElement.prototype, 'clientHeight', (el) => (is(el, 'mmap-ui') ? 812 : 0));
    stub(HTMLElement.prototype, 'offsetHeight', (el) => {
        if (is(el, 'mmap-dock')) return 76;
        if (is(el, 'mmap-ctl-row')) return 56;
        if (is(el, 'mmap-bottom')) return 56 + drawerPx(el);
        return 0;
    });
    stub(HTMLElement.prototype, 'offsetTop', (el) => (is(el, 'mmap-top') ? 12 : 0));
    const rect = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = function () {
        if (is(this, 'mmap-drawer')) {
            const height = parseFloat(this.style.height) || 0;
            return { top: 736 - height, bottom: 736, height, left: 0, right: 375, width: 375 };
        }
        if (is(this, 'mmap-head')) return { top: 12, bottom: 81, height: 69, left: 12, right: 363, width: 351 };
        return rect.call(this);
    };
    undo.push(() => { Element.prototype.getBoundingClientRect = rect; });
    h.size = { x: 375, y: 812 };
    unstubScreen = () => { undo.reverse().forEach((fn) => fn()); unstubScreen = null; };
}
afterEach(() => unstubScreen?.());

// Un doigt sur la poignée du tiroir : posé à y, puis déplacé, à l'instant t (ms).
function pointer(type, y, t) {
    const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', clientY: y });
    Object.defineProperty(e, 'timeStamp', { value: t });
    $('.mmap-dr-grip').dispatchEvent(e);
}
// Le doigt tire la poignée de dy px (vers le bas si positif) en ms
// millisecondes : lentement par défaut, le tiroir se pose à la hauteur la plus
// proche de celle où on le lâche.
function dragDrawer(dy, { ms = 1500, cancel = false } = {}) {
    pointer('pointerdown', 500, 0);
    for (let i = 1; i <= 4; i++) pointer('pointermove', 500 + (dy * i) / 4, (ms * i) / 4);
    pointer(cancel ? 'pointercancel' : 'pointerup', 500 + dy, ms);
}
// Le temps passe : le toucher qui suit de près un glissement ne compte pas.
const later = () => vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 1000);

describe('snapDrawerHeight : la hauteur où le tiroir se pose', () => {
    const px = { low: 64, mid: 374, high: 728 };

    it('lâché doucement : la plus proche', async () => {
        const { snapDrawerHeight } = await import('../src/drawer-gesture.js');
        expect(snapDrawerHeight(px, 200, 0)).toBe('low');
        expect(snapDrawerHeight(px, 428, 0.2)).toBe('mid');
        expect(snapDrawerHeight(px, 600, -0.2)).toBe('high');
    });

    it('un geste vif : la suivante, dans son sens', async () => {
        const { snapDrawerHeight } = await import('../src/drawer-gesture.js');
        expect(snapDrawerHeight(px, 400, 1)).toBe('high');
        expect(snapDrawerHeight(px, 334, -1)).toBe('low');
        expect(snapDrawerHeight(px, 104, 1)).toBe('mid');
    });

    it('au bout de sa course, il y reste', async () => {
        const { snapDrawerHeight } = await import('../src/drawer-gesture.js');
        expect(snapDrawerHeight(px, 728, 1)).toBe('high');
        expect(snapDrawerHeight(px, 64, -1)).toBe('low');
    });
});

describe('hereLabel : la ligne du tiroir', () => {
    it('« Aucun circuit ici », « 1 circuit ici », « 12 circuits ici »', async () => {
        const { hereLabel } = await import('../src/circuit-drawer.js');
        expect(hereLabel(0)).toBe('Aucun circuit ici');
        expect(hereLabel(1)).toBe('1 circuit ici');
        expect(hereLabel(12)).toBe('12 circuits ici');
    });
});

describe('le tiroir des circuits', () => {
    it('à mi-hauteur à l\'ouverture, sous l\'icône de position, avec les cartes de « Mes Circuits »', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        openMap();
        const bottom = $('#mmap-bottom');
        expect(drawer().parentElement).toBe(bottom);
        expect(bottom.firstElementChild.classList.contains('mmap-ctl-row')).toBe(true);
        expect(drawerHeight()).toBe('mid');
        expect(bottom.dataset.drawer).toBe('mid');
        expect(drawerTitle()).toBe('2 circuits ici');
        expect(drawerCards()).toEqual(['c1', 'c2']);
        expect($('.mmap-dr-map').hidden).toBe(true);
        expect($('.mmap-dr-tools').hidden).toBe(true);
        expect(handle().getAttribute('aria-label')).toBe('Agrandir la liste');
    });

    it('le cadre de la destination se pose entre la recherche et le tiroir à mi-hauteur', () => {
        phoneScreen();
        openMap();
        expect(drawer().style.height).toBe('374px');
        expect(h.fitBounds.mock.calls[0][1].paddingBottomRight).toEqual([20, 76 + 374 + 20]);
    });

    it('« ici » : les circuits qui ont un lieu dans la partie qu\'on voit, entre la recherche et le tiroir', () => {
        phoneScreen();
        h.circuitList = [
            circuit('nord', [[33.90, 10.90]]),
            circuit('traverse', [[33.62, 10.85], [33.88, 10.95]]), // part d'en bas, passe ici
            circuit('sud', [[33.75, 10.90]]),  // sous le tiroir
            circuit('haut', [[33.98, 10.90]]), // sous la recherche
            circuit('est', [[33.90, 11.20]]),  // hors de l'écran
        ];
        openMap();
        expect(drawerCards()).toEqual(['nord', 'traverse']);
        expect(drawerTitle()).toBe('2 circuits ici');
    });

    it('la carte bouge : la liste suit', () => {
        phoneScreen();
        h.circuitList = [circuit('nord', [[33.90, 10.90]]), circuit('sud', [[33.75, 10.90]])];
        openMap();
        expect(drawerCards()).toEqual(['nord']);
        h.bounds = { minLat: 33.5, maxLat: 33.9, minLng: 10.7, maxLng: 11.1 }; // la carte descend
        h.mapHandlers.moveend();
        expect(drawerCards()).toEqual(['sud']);
    });

    it('baissé : on voit plus de la carte, « ici » en compte plus ; la liste se cache', () => {
        phoneScreen();
        h.circuitList = [circuit('nord', [[33.90, 10.90]]), circuit('sud', [[33.75, 10.90]]), circuit('loin', [[33.62, 10.90]])];
        openMap();
        expect(drawerTitle()).toBe('1 circuit ici');
        dragDrawer(250); // 374 → 124 px
        expect(drawerHeight()).toBe('low');
        expect(drawer().style.height).toBe('64px');
        expect(drawerTitle()).toBe('2 circuits ici');
        expect($('.mmap-dr-list').hidden).toBe(true);
        expect($('.mmap-dr-chev').hidden).toBe(false);
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('liste');
    });

    it('remonté : sa propre entrée d\'historique, « Circuits · N ici », « Carte » et les filtres ; la liste reste celle de la carte laissée', () => {
        phoneScreen();
        h.circuitList = [circuit('nord', [[33.90, 10.90]]), circuit('sud', [[33.75, 10.90]])];
        openMap();
        handle().click();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('liste');
        expect(drawerHeight()).toBe('high');
        expect($('#mmap-bottom').dataset.drawer).toBe('high');
        expect(drawer().style.height).toBe('728px');
        expect($('.mmap-dr-title small').textContent).toBe('1 ici');
        expect($('.mmap-dr-map').hidden).toBe(false);
        expect($('.mmap-dr-tools .mmap-dr-filters')).not.toBeNull();
        expect(handle().getAttribute('aria-expanded')).toBe('true');
        expect(handle().getAttribute('aria-label')).toBe('Réduire la liste');
        expect(drawerCards()).toEqual(['nord']);
        h.bounds = { minLat: 33.5, maxLat: 33.9, minLng: 10.7, maxLng: 11.1 };
        h.mapHandlers.moveend(); // dessous, la carte ne se voit plus
        expect(drawerCards()).toEqual(['nord']);
    });

    it('le Back, remonté : il revient à mi-hauteur ; la carte reste', () => {
        openMap();
        handle().click();
        setHash('#carte');
        mm.mobileMapBack();
        expect(drawerHeight()).toBe('mid');
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('« Carte » le ramène à mi-hauteur et retire son entrée ; ce Back ne fait rien d\'autre', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        handle().click();
        $('.mmap-dr-map').click();
        expect(drawerHeight()).toBe('mid');
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#carte');
        mm.mobileMapBack();
        expect(drawerHeight()).toBe('mid');
        expect(mm.isMobileMapActive()).toBe(true);
        back.mockRestore();
    });

    it('la poignée, remonté : à mi-hauteur aussi ; le bouton des filtres s\'en va avec les puces', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        h.circuitFilters = [{ id: 'resto', label: 'Avec resto' }];
        openMap();
        handle().click();
        handle().click();
        expect(drawerHeight()).toBe('mid');
        expect(back).toHaveBeenCalledTimes(1);
        expect($('.mmap-dr-tools').hidden).toBe(true);
        expect($('.mmap-dr-filters')).toBeNull();
        expect($('.mmap-dr-tools .mmap-chip')).toBeNull();
        back.mockRestore();
    });

    it('Menu, tiroir remonté : au retour, le tiroir est remonté (PR 8)', () => {
        openMap();
        handle().click();
        $('#mmap-dock-menu').click();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(drawer()).toBeNull();
        setHash('#liste'); // le Back depuis le Menu
        mm.resumeMobileMap();
        runRafs();
        expect(drawerHeight()).toBe('high');
    });

    it('la recherche le cache ; l\'aperçu d\'un lieu prend sa place, puis le rend', () => {
        openMap();
        searchBtn().click();
        expect(isSearching()).toBe(true); // .is-searching cache le bas de l'écran (style/mobile-map.css)
        setHash('#carte');
        mm.mobileMapBack();
        placeMarker('A').click();
        expect($('#mmap-bottom').classList.contains('has-sheet')).toBe(true); // .has-sheet cache le tiroir
        setHash('#carte');
        mm.mobileMapBack();
        expect($('#mmap-bottom').classList.contains('has-sheet')).toBe(false);
        expect(drawerHeight()).toBe('mid');
    });
});

describe('le doigt sur la poignée du tiroir', () => {
    beforeEach(() => phoneScreen());

    it('le tiroir suit le doigt, entre baissé et remonté', () => {
        openMap();
        pointer('pointerdown', 500, 0);
        pointer('pointermove', 300, 200);
        expect(drawer().style.height).toBe('574px');
        expect(drawer().classList.contains('is-dragging')).toBe(true);
        pointer('pointermove', -900, 1400);
        expect(drawer().style.height).toBe('728px');
        pointer('pointermove', 1400, 2600);
        expect(drawer().style.height).toBe('64px');
        pointer('pointercancel', 1400, 2600);
        expect(drawer().classList.contains('is-dragging')).toBe(false);
    });

    it('lâché, il se pose à la hauteur la plus proche', () => {
        openMap();
        dragDrawer(100); // 374 → 274 px
        expect(drawerHeight()).toBe('mid');
        expect(drawer().style.height).toBe('374px');
    });

    it('il se pose d\'après la hauteur où le doigt l\'a laissé, même si la page n\'a pas encore redessiné', () => {
        openMap();
        pointer('pointerdown', 500, 0);
        // La page mesure encore le tiroir à mi-hauteur (dernière image dessinée).
        const rect = Element.prototype.getBoundingClientRect;
        Element.prototype.getBoundingClientRect = function () {
            return this.classList.contains('mmap-drawer')
                ? { top: 362, bottom: 736, height: 374, left: 0, right: 375, width: 375 }
                : rect.call(this);
        };
        pointer('pointermove', 600, 500);
        pointer('pointermove', 750, 1000);
        pointer('pointerup', 750, 1500); // 374 → 124 px
        Element.prototype.getBoundingClientRect = rect;
        expect(drawerHeight()).toBe('low');
    });

    it('tiré vers le haut, il remonte, avec son entrée d\'historique', () => {
        openMap();
        dragDrawer(-300); // 374 → 674 px
        expect(drawerHeight()).toBe('high');
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('liste');
    });

    it('tiré vers le bas depuis remonté : à mi-hauteur, son entrée retirée', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        handle().click();
        dragDrawer(300); // 728 → 428 px
        expect(drawerHeight()).toBe('mid');
        expect(back).toHaveBeenCalledTimes(1);
        back.mockRestore();
    });

    it('jusqu\'en bas depuis remonté : baissé, son entrée retirée', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        handle().click();
        dragDrawer(650); // 728 → 78 px
        expect(drawerHeight()).toBe('low');
        expect(back).toHaveBeenCalledTimes(1);
        back.mockRestore();
    });

    it('un geste vif va à la hauteur suivante', () => {
        openMap();
        dragDrawer(40, { ms: 30 }); // 374 → 334 px, mais vif
        expect(drawerHeight()).toBe('low');
        dragDrawer(-40, { ms: 30 }); // 64 → 104 px, vif
        expect(drawerHeight()).toBe('mid');
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('liste');
    });

    it('un toucher sans glisser reste un toucher', () => {
        openMap();
        pointer('pointerdown', 500, 0);
        pointer('pointermove', 503, 50);
        pointer('pointerup', 503, 60);
        expect(drawerHeight()).toBe('mid');
        handle().click();
        expect(drawerHeight()).toBe('high');
    });

    it('le toucher qui suit de près un glissement ne compte pas', () => {
        openMap();
        dragDrawer(250);
        handle().click();
        expect(drawerHeight()).toBe('low');
        const now = later();
        handle().click();
        expect(drawerHeight()).toBe('mid');
        now.mockRestore();
    });

    it('baissé, toute la bande se touche', () => {
        openMap();
        dragDrawer(250);
        const now = later();
        $('.mmap-dr-head').click();
        expect(drawerHeight()).toBe('mid');
        now.mockRestore();
    });

    it('le doigt parti ailleurs (pointercancel) : il reste à sa hauteur', () => {
        openMap();
        dragDrawer(-300, { cancel: true });
        expect(drawerHeight()).toBe('mid');
        expect(drawer().style.height).toBe('374px');
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('liste');
    });
});

describe('les filtres du tiroir remonté', () => {
    function openFilters() {
        openMap();
        handle().click();
        $('.mmap-dr-filters').click();
        return h.openMapFilters.mock.calls[0][0];
    }

    it('son bouton ouvre la fenêtre « Filtres » sur l\'onglet Circuits, sur sa propre entrée', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        const sheet = openFilters();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('filtres');
        expect(sheet.tab).toBe('circuits');
        expect(sheet.circuitsCount()).toBe(2); // « Voir 2 circuits » : ceux d'ici
    });

    it('sa croix remonte l\'historique ; ce Back la ferme, le tiroir reste remonté', () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        const sheet = openFilters();
        sheet.onRequestClose();
        expect(back).toHaveBeenCalledTimes(1);
        expect(h.closeMapFilters).not.toHaveBeenCalled();
        setHash('#liste');
        mm.mobileMapBack();
        expect(h.closeMapFilters).toHaveBeenCalledTimes(1);
        expect(drawerHeight()).toBe('high');
        expect(mm.isMobileMapActive()).toBe(true);
        setHash('#carte'); // le Back suivant
        mm.mobileMapBack();
        expect(drawerHeight()).toBe('mid');
        back.mockRestore();
    });

    it('un filtre changé : les drapeaux et la liste suivent', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        const sheet = openFilters();
        h.circuitList = [h.circuitList[1]];
        sheet.onCircuitsChange();
        expect(drawerCards()).toEqual(['c2']);
        expect(flags().map((m) => m.opts.title)).toEqual(['Circuit c2']);
    });

    it('la fenêtre ouverte se ferme avec la carte', () => {
        setHash('#liste'); // l'entrée où la fenêtre se pose
        openFilters();
        closeMap();
        expect(h.closeMapFilters).toHaveBeenCalledTimes(1);
        expect(mm.isMobileMapActive()).toBe(false);
    });

    it('une puce par filtre : un toucher le retire ; « Tout réinitialiser » les retire tous', () => {
        h.circuitFilters = [{ id: 'type-official', label: 'Officiels' }, { id: 'dist', label: '2–8 km' }];
        openMap();
        handle().click();
        const chips = [...document.querySelectorAll('.mmap-dr-tools .mmap-chip')];
        expect(chips.map((c) => c.textContent.trim())).toEqual(['Officiels', '2–8 km']);
        chips[0].click();
        expect(h.removeCircuitFilter).toHaveBeenCalledWith('type-official');
        $('.mmap-dr-tools [data-clear]').click();
        expect(h.resetCircuitFilters).toHaveBeenCalledTimes(1);
    });

    it('sans filtre, ni puce ni « Tout réinitialiser »', () => {
        openMap();
        handle().click();
        expect($('.mmap-dr-tools .mmap-chip')).toBeNull();
        expect($('.mmap-dr-tools [data-clear]')).toBeNull();
    });
});

describe('la fenêtre « Filtres » (PR 7)', () => {
    const dockAria = () => $('#mmap-dock-filter').getAttribute('aria-label');

    it('ouverte sur l\'aperçu d\'un lieu : le Back ne ferme qu\'elle', () => {
        openMap();
        placeMarker('A').click();
        setHash('#sheet');
        $('#mmap-dock-filter').click();
        mm.mobileMapBack(); // revenu sur #sheet
        expect(h.closeMapFilters).toHaveBeenCalledTimes(1);
        expect($('.pv-sheet')).not.toBeNull();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('sur l\'écran d\'un circuit, « Filtre » l\'ouvre aussi ; le Back ne ferme qu\'elle', async () => {
        h.allCircuits = [screenCircuit('c1')];
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        openMap();
        $('.mmap-dr-list .mc-card[data-id="c1"]').click();
        await settle();
        setHash('#circuit');
        $('#mmap-dock-filter').click();
        expect(h.openMapFilters).toHaveBeenCalledTimes(1);
        expect(h.openMapFilters.mock.calls[0][0].tab).toBe('places');
        mm.mobileMapBack();
        expect(h.closeMapFilters).toHaveBeenCalledTimes(1);
        expect(csName()).toBe('Circuit c1'); // le circuit reste
    });

    it('la zone vaut aussi pour les lieux : retirée dans le tiroir, elle passe par applyFilters', () => {
        h.circuitFilters = [{ id: 'zone', label: 'Midoun' }, { id: 'official', label: 'Officiels' }];
        openMap();
        handle().click();
        $('.mmap-dr-tools [data-remove="official"]').click();
        expect(h.applyFilters).not.toHaveBeenCalled();
        $('.mmap-dr-tools [data-remove="zone"]').click();
        expect(h.applyFilters).toHaveBeenCalledTimes(1);
    });

    it('« Tout réinitialiser » du tiroir, une zone choisie : applyFilters aussi', () => {
        h.state.activeFilters = { zone: 'Midoun' };
        h.circuitFilters = [{ id: 'zone', label: 'Midoun' }];
        openMap();
        handle().click();
        $('.mmap-dr-tools [data-clear]').click();
        expect(h.resetCircuitFilters).toHaveBeenCalledTimes(1);
        expect(h.applyFilters).toHaveBeenCalledTimes(1);
    });

    it('le point sur « Filtre » compte aussi les filtres des circuits ; la zone, une fois', () => {
        h.circuitFilters = [{ id: 'official', label: 'Officiels' }];
        openMap();
        expect($('.mmap-dock-dot').hidden).toBe(false);
        expect($('#mmap-band').hidden).toBe(true); // la bande reste aux lieux
        expect(dockAria()).toBe('Filtre, 1 actif');
        h.state.activeFilters = { zone: 'Midoun' };
        h.activeFilters = [{ id: 'zone', section: 'localisation', label: 'Zone : Midoun' }];
        h.circuitFilters = [{ id: 'zone', label: 'Midoun' }, { id: 'official', label: 'Officiels' }];
        h.listeners['data:filtered'](h.filtered);
        expect(dockAria()).toBe('Filtre, 2 actifs');
    });
});

describe('les listes vides du tiroir', () => {
    it('une destination sans circuit', () => {
        h.state.officialCircuits = [];
        openMap();
        expect($('.mmap-dr-empty').textContent).toBe('Aucun circuit pour cette destination.');
        expect(drawerTitle()).toBe('Aucun circuit ici');
    });

    it('des filtres qui vident tout : la phrase de « Mes Circuits » et « Tout afficher »', () => {
        openMap();
        expect($('.mmap-dr-empty p').textContent).toBe('Aucun officiel pour ces critères.');
        $('[data-reset-all]').click();
        expect(h.resetCircuitFilters).toHaveBeenCalledTimes(1);
    });

    it('aucun circuit dans la partie qu\'on voit', () => {
        phoneScreen();
        h.circuitList = [circuit('loin', [[33.62, 10.90]])];
        openMap();
        expect($('.mmap-dr-empty').textContent).toBe('Aucun circuit dans cette partie de la carte.');
        expect(drawerTitle()).toBe('Aucun circuit ici');
    });
});

describe('un circuit touché dans le tiroir', () => {
    const c1 = circuit('c1', [[33.80, 10.90]]);
    const c2 = circuit('c2', [[33.70, 10.80]]);
    const touchCard = (id) => $(`.mmap-dr-list .mc-card[data-id="${id}"]`).click();
    beforeEach(() => { h.allCircuits = [screenCircuit('c1'), screenCircuit('c2', ['B', 'C'])]; });

    it('son écran s\'ouvre sur la carte, à la place du tiroir des circuits', async () => {
        h.circuitList = [c1, c2];
        openMap();
        touchCard('c2');
        await settle();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('circuit');
        expect(drawer().hidden).toBe(true);
        expect(csName()).toBe('Circuit c2');
    });

    it('le Back rend la carte où on l\'a laissée, le tiroir à mi-hauteur', async () => {
        h.circuitList = [c1, c2];
        openMap();
        touchCard('c1');
        await settle();
        h.setView.mockClear();
        setHash('#carte');
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(true);
        expect($('.mmap-cs')).toBeNull();
        expect(drawer().hidden).toBe(false);
        expect(drawerHeight()).toBe('mid');
        expect(drawerCards()).toEqual(['c1', 'c2']);
        expect(h.setView).toHaveBeenCalledWith({ lat: 33.8, lng: 10.9 }, 11, { animate: false });
    });

    it('touché dans le tiroir remonté : le Back le rend remonté', async () => {
        h.circuitList = [c1, c2];
        openMap();
        handle().click();
        setHash('#liste');
        touchCard('c1');
        await settle();
        setHash('#liste');
        mm.mobileMapBack();
        expect(drawer().hidden).toBe(false);
        expect(drawerHeight()).toBe('high');
        setHash('#carte');
        mm.mobileMapBack();
        expect(drawerHeight()).toBe('mid');
    });

    it('baissé quand on l\'a quitté : baissé au retour', async () => {
        phoneScreen();
        h.circuitList = [c1];
        openMap();
        dragDrawer(250);
        flagOf('c1').click();
        await settle();
        setHash('#carte');
        mm.mobileMapBack();
        expect(drawerHeight()).toBe('low');
    });

    it('la coche « fait » marque le circuit ; la liste se redessine, la carte reste', async () => {
        h.circuitList = [c1];
        openMap();
        h.toggleDone.mockImplementationOnce(async () => {
            h.circuitList = [{ ...c1, _isCompleted: true }];
            return { success: true };
        });
        $('.mmap-dr-list .mobile-toggle-visited').click();
        expect(h.toggleDone).toHaveBeenCalledWith('c1', false);
        await vi.waitFor(() => expect($('.mmap-dr-list .mc-card').classList.contains('is-done')).toBe(true));
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.loadCircuit).not.toHaveBeenCalled();
    });
});

describe('les drapeaux de départ', () => {
    it('un drapeau au départ de chaque circuit : sa première étape', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90], [33.70, 10.80]]), circuit('c2', [[33.88, 11.02]])];
        openMap();
        expect(flags().map((m) => m.latlng)).toEqual([[33.80, 10.90], [33.88, 11.02]]);
        expect(flagOf('c1').opts).toMatchObject({ pane: 'mmapStarts', title: 'Circuit c1' });
        expect(flagOf('c1').opts.icon.divIcon.html).not.toContain('<b>');
    });

    it('sans étape, le début de son tracé ; sans rien, pas de drapeau', () => {
        h.circuitList = [circuit('trace', [], { realTrack: [[33.71, 10.81], [33.72, 10.82]] }), circuit('vide', [])];
        openMap();
        expect(flags().map((m) => m.latlng)).toEqual([[33.71, 10.81]]);
    });

    it('regroupés comme les pastilles des lieux, avec leur nombre, au-dessus d\'elles', () => {
        openMap();
        expect(startsCluster().opts).toMatchObject({
            clusterPane: 'mmapStarts', spiderfyOnMaxZoom: true, showCoverageOnHover: false, maxClusterRadius: 50,
        });
        const group = startsCluster().opts.iconCreateFunction({ getChildCount: () => 2 }).divIcon;
        expect(group.className).toBe('mmap-start');
        expect(group.html).toContain('<b>2</b>');
    });

    it('ils suivent les filtres des circuits, pas ceux des lieux', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        openMap();
        h.listeners['data:filtered']([]); // une catégorie de lieux : plus de lieux
        expect(cluster().layers).toEqual([]);
        expect(flags()).toHaveLength(2);
        h.circuitList = [h.circuitList[1]];
        h.listeners['circuit:list-updated']();
        expect(flags().map((m) => m.opts.title)).toEqual(['Circuit c2']);
    });

    it('un drapeau touché ouvre l\'écran de son circuit ; les drapeaux se cachent, et reviennent au retour', async () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        h.allCircuits = [screenCircuit('c2', ['B', 'C'])];
        openMap();
        flagOf('c2').click();
        await settle();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(csName()).toBe('Circuit c2');
        expect(startsCluster().removed).toBe(true);
        setHash('#carte');
        mm.mobileMapBack();
        expect(startsCluster().removed).toBe(false);
        expect(flags()).toHaveLength(2);
    });

    it('aperçu d\'un lieu ouvert : l\'écran du circuit prend la place de son entrée', async () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        h.allCircuits = [screenCircuit('c1')];
        openMap();
        placeMarker('A').click();
        setHash('#sheet');
        flagOf('c1').click();
        await settle();
        expect(h.replaceMobileLevel).toHaveBeenCalledWith('circuit');
        expect($('.pv-sheet')).toBeNull();
        expect(csName()).toBe('Circuit c1');
    });

    it('la carte fermée : plus de drapeaux', () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        openMap();
        closeMap();
        expect(startsCluster().removed).toBe(true);
    });
});

describe('la position et la mention des sources suivent le tiroir', () => {
    beforeEach(() => phoneScreen());

    it('la position se centre dans la partie qu\'on voit, au-dessus du tiroir', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        // Au milieu de la partie visible (81 à 362 px), 185 px au-dessus du
        // centre de l'écran : 0,185° plus haut que le centre, à 1000 px par degré.
        const [center, zoom] = h.flyTo.mock.calls[0];
        expect(center.lat).toBeCloseTo(HOUMT_SOUK.latitude - 0.185, 6);
        expect(center.lng).toBeCloseTo(HOUMT_SOUK.longitude, 6);
        expect(zoom).toBe(16);
    });

    it('la carte suit : le point qui passe sous le tiroir la fait bouger', () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        h.panTo.mockClear();
        fix({ latitude: 33.90, longitude: 10.90 }); // dans la partie qu'on voit
        expect(h.panTo).not.toHaveBeenCalled();
        fix({ latitude: 33.75, longitude: 10.90 }); // sous le tiroir
        const [center] = h.panTo.mock.calls[0];
        expect(center.lat).toBeCloseTo(33.75 - 0.185, 6);
    });

    it('la mention des sources se pose au-dessus du tiroir, et l\'oublie avec la carte', () => {
        const RO = globalThis.ResizeObserver;
        globalThis.ResizeObserver = class {
            constructor(fn) { this.fn = fn; }
            observe() { this.fn(); }
            disconnect() {}
        };
        openMap();
        expect(h.container.style.getPropertyValue('--mmap-covered')).toBe('374px');
        closeMap();
        expect(h.container.style.getPropertyValue('--mmap-covered')).toBe('');
        globalThis.ResizeObserver = RO;
    });
});

// ─── PR 4 : L'ÉCRAN D'UN CIRCUIT ─────────────────────────────────────────────

describe('l\'écran d\'un circuit', () => {
    const csMarkers = () => h.markers.filter((m) => !m.removed && String(m.opts?.icon?.divIcon?.className).includes('mmap-cs-mk'));
    const csHandle = () => $('.mmap-cs .mmap-dr-handle');
    const csHeight = () => $('.mmap-cs').dataset.height;
    const stepBtn = (i) => $(`.mmap-cs [data-step="${i}"]`);
    let go;
    let back;

    beforeEach(() => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        h.allCircuits = [screenCircuit('c1')];
        go = vi.spyOn(history, 'go').mockImplementation(() => {});
        back = vi.spyOn(history, 'back').mockImplementation(() => {});
    });
    afterEach(() => { go.mockRestore(); back.mockRestore(); });

    async function openCircuitScreen() {
        openMap();
        setHash('#carte');
        flagOf('c1').click();
        await settle();
        setHash('#circuit');
    }

    it('une zone choisie : la carte s\'y place, une fois ; pas aux autres filtres', () => {
        openMap();
        h.fitBounds.mockClear();
        h.state.activeFilters = { zone: 'Midoun' };
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        // La carte arrivée, « Voir N circuits » se recompte.
        h.refreshFilterCounts.mockClear();
        h.mapHandlers.moveend();
        expect(h.refreshFilterCounts).toHaveBeenCalled();
        // « Et autour » élargit : la vue suit.
        h.state.activeFilters = { zone: 'Midoun', zoneAround: { zone: 'Midoun', km: 3 } };
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).toHaveBeenCalledTimes(2);
        h.state.activeFilters = {};
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).toHaveBeenCalledTimes(2);
    });

    it('sur l\'écran d\'un circuit, la zone ne déplace pas la carte', async () => {
        await openCircuitScreen();
        h.fitBounds.mockClear();
        h.state.activeFilters = { zone: 'Midoun' };
        h.listeners['data:filtered'](h.filtered);
        expect(h.fitBounds).not.toHaveBeenCalled();
    });

    it('le tracé, les lieux numérotés et le départ, cadrés au-dessus de son tiroir à mi-hauteur', async () => {
        phoneScreen();
        openMap();
        h.fitBounds.mockClear();
        flagOf('c1').click();
        await settle();
        expect(csMarkers().map((m) => m.opts.icon.divIcon.html)).toEqual(['<span>1</span>', '<span>2</span>']);
        expect(csMarkers().map((m) => m.opts.title)).toEqual(['Lieu A', 'Lieu B']);
        const start = h.markers.find((m) => m.opts?.pane === 'mmapStarts' && m.opts.interactive === false);
        expect(start.latlng).toEqual([33.80, 10.90]);
        expect(csHeight()).toBe('mid');
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(h.fitBounds.mock.calls[0][1]).toMatchObject({
            paddingTopLeft: [20, 72], paddingBottomRight: [20, 76 + 374 + 20], maxZoom: 17,
        });
        expect($('.mmap-ui').classList.contains('is-circuit')).toBe(true);
    });

    it('un lieu visité a son numéro dans un rond vert, sur la carte et dans les étapes ; il suit un changement', async () => {
        await openCircuitScreen();
        expect(stepBtn(0).classList.contains('is-done')).toBe(false);
        h.state.loadedFeatures[0].properties.vu = true;
        h.listeners['data:filtered'](h.filtered);
        // Les repères sont redessinés (le calque factice garde les anciens).
        expect(csMarkers().at(-2).opts.icon.divIcon.className).toContain('is-done');
        expect(csMarkers().at(-2).opts.icon.divIcon.html).toBe('<span>1</span>');
        expect(stepBtn(0).classList.contains('is-done')).toBe(true);
        delete h.state.loadedFeatures[0].properties.vu;
    });

    it('une étape touchée : son aperçu à la place du tiroir, « ÉTAPE 2 / 2 » ; le Back rend le tiroir', async () => {
        await openCircuitScreen();
        stepBtn(1).click();
        expect($('.pv-eyebrow').textContent).toContain('ÉTAPE 2 / 2');
        expect($('#mmap-bottom').classList.contains('has-sheet')).toBe(true);
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(csName()).toBe('Circuit c1');
    });

    it('un lieu touché sur la carte : son aperçu, « ÉTAPE 1 / 2 »', async () => {
        await openCircuitScreen();
        csMarkers()[0].click();
        expect($('.pv-eyebrow').textContent).toContain('ÉTAPE 1 / 2');
    });

    it('remonté, il a son entrée d\'historique ; le Back le ramène à mi-hauteur, comme « Carte »', async () => {
        await openCircuitScreen();
        csHandle().click();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('circuit-fiche');
        expect(csHeight()).toBe('high');
        expect($('.mmap-cs .mmap-dr-map').hidden).toBe(false);
        setHash('#circuit');
        mm.mobileMapBack();
        expect(csHeight()).toBe('mid');
        csHandle().click();
        later();
        $('.mmap-cs .mmap-dr-map').click();
        expect(csHeight()).toBe('mid');
        expect(back).toHaveBeenCalledTimes(1);
        vi.restoreAllMocks();
    });

    it('« ‹ Carte » revient avant le circuit, aperçu et tiroir remonté compris', async () => {
        await openCircuitScreen();
        $('#mmap-cs-back').click();
        expect(go).toHaveBeenLastCalledWith(-1);
        csHandle().click();
        stepBtn(0).click();
        $('#mmap-cs-back').click();
        expect(go).toHaveBeenLastCalledWith(-3);
    });

    it('le retour rend la carte d\'avant ; le circuit se ferme et son tracé s\'en va', async () => {
        await openCircuitScreen();
        setHash('#carte');
        mm.mobileMapBack();
        expect($('.mmap-cs')).toBeNull();
        expect($('.mmap-ui').classList.contains('is-circuit')).toBe(false);
        expect(h.emit).toHaveBeenCalledWith('circuit:clear', false);
    });

    it('« Suivre ce circuit » commence le suivi sur la même carte (PR 5)', async () => {
        await openCircuitScreen();
        $('.mmap-cs-head [data-follow]').click();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('suivi');
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect(h.emit).not.toHaveBeenCalledWith('circuit:clear', false);
    });

    it('« Fiche » depuis l\'aperçu d\'une étape : le Back rend l\'écran du circuit', async () => {
        await openCircuitScreen();
        stepBtn(1).click();
        setHash('#sheet');
        $('#pv-fiche').click();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(1, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
        setHash('#sheet'); // le Back depuis la fiche : l'aperçu de l'étape revient
        mm.resumeMobileMap();
        runRafs();
        expect($('.pv-eyebrow').textContent).toContain('ÉTAPE 2 / 2');
        setHash('#circuit'); // Back suivant : l'écran du circuit
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(csName()).toBe('Circuit c1');
        expect(h.emit).not.toHaveBeenCalledWith('circuit:clear', false);
    });

    it('Menu depuis l\'écran du circuit : il se pose dessus ; au retour, l\'écran du circuit revient (PR 8)', async () => {
        await openCircuitScreen();
        $('#mmap-dock-menu').click();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(h.emit).not.toHaveBeenCalledWith('circuit:clear', false);
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
        mm.resumeMobileMap(); // le Back depuis le Menu : #circuit
        runRafs();
        expect(csName()).toBe('Circuit c1');
    });

    it('sans tracé (copie d\'un QR) : pas de « Suivre », le message d\'aujourd\'hui', async () => {
        h.allCircuits = [screenCircuit('c1', ['A', 'B'], { isOfficial: false, file: undefined, realTrack: null })];
        await openCircuitScreen();
        expect([...document.querySelectorAll('.mmap-cs [data-follow]')].every((b) => b.hidden)).toBe(true);
        expect($('.mmap-cs-notrace').hidden).toBe(false);
    });

    it('un circuit à soi supprimé : la carte d\'avant revient', async () => {
        h.allCircuits = [screenCircuit('c1', ['A', 'B'], { isOfficial: false })];
        await openCircuitScreen();
        $('.mmap-cs [data-act="delete"]').click();
        await settle();
        expect(h.confirm).toHaveBeenCalled();
        expect(h.deleteCircuit).toHaveBeenCalledWith('c1');
        expect(h.emit).toHaveBeenCalledWith('circuit:list-updated');
        expect(go).toHaveBeenLastCalledWith(-1);
    });

    it('un autre circuit touché pendant le téléchargement : seul le dernier s\'ouvre', async () => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]]), circuit('c2', [[33.70, 10.80]])];
        h.allCircuits = [screenCircuit('c1'), screenCircuit('c2', ['B', 'C'])];
        openMap();
        flagOf('c1').click();
        flagOf('c2').click();
        await settle();
        expect(csName()).toBe('Circuit c2');
        expect(document.querySelectorAll('.mmap-cs')).toHaveLength(1);
    });
});

// ─── PR 5 : LE SUIVI SUR LA MÊME CARTE ──────────────────────────────────────

describe('le suivi sur la même carte (PR 5)', () => {
    const WEST_OF_START = { latitude: 33.80, longitude: 10.88 }; // ~1,9 km à l'ouest du départ
    const ON_TRACE = { latitude: 33.775, longitude: 10.875 };    // au milieu du premier tronçon
    const NEAR_START = { latitude: 33.79985, longitude: 10.89985 }; // sur le tracé, ~22 m après le départ (la marche commence à 30 m)
    const OFF_NEAR_START = { latitude: 33.7985, longitude: 10.9005 }; // ~140 m à côté du tracé
    const board = () => $('.mmap-follow [data-board]');
    const inBoard = (sel) => $(`.mmap-follow ${sel}`);
    const stepMarker = (name) => h.markers.filter((m) => !m.removed && m.opts?.title === name
        && String(m.opts?.icon?.divIcon?.className).includes('mmap-cs-mk')).at(-1);
    let go;
    let back;

    beforeEach(() => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        h.allCircuits = [screenCircuit('c1')];
        go = vi.spyOn(history, 'go').mockImplementation(() => {});
        back = vi.spyOn(history, 'back').mockImplementation(() => {});
    });
    afterEach(() => { go.mockRestore(); back.mockRestore(); });

    async function openCircuitScreen() {
        setHash('#carte');
        flagOf('c1').click();
        await settle();
        setHash('#circuit');
        h.size = { x: 375, y: 812 };
    }

    async function startFollowing() {
        openMap();
        await openCircuitScreen();
        $('.mmap-cs-head [data-follow]').click();
        setHash('#suivi');
    }

    it('l\'écran du suivi : la carte du titre, sans tiroir ni dock ; la position s\'allume', async () => {
        const before = watchCount;
        await startFollowing();
        expect(inBoard('.follow-title').textContent).toBe('Circuit c1');
        expect(inBoard('.follow-eyebrow').textContent).toContain('SUIVI · MIDOUN');
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        // La barre du bas (28/12/2026) : pas de zoom ; les fonds en font partie.
        expect([...document.querySelectorAll('.mmap-ctl-row button')].map((b) => b.id))
            .toEqual(['mmap-add-place', 'mmap-fw-note', 'mmap-fw-block', 'mmap-layer', 'mmap-pos']);
        expect($('#mmap-zoom-in')).toBeNull();
        expect($('#mmap-add-place')).not.toBeNull();
        expect($('#mmap-layer').parentElement.id).toBe('mmap-fw-ctl');
        // L'échelle s'en va : l'écran donne déjà les distances.
        expect(h.container.classList.contains('mmap-following')).toBe(true);
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(watchCount).toBe(before + 1);
        expect($('.mmap-follow-acq').hidden).toBe(false);
        expect(board().hidden).toBe(true);
    });

    it('avant le tracé : « Départ à … km, vers l\'est », la position et le départ cadrés ensemble', async () => {
        await startFollowing();
        h.fitBounds.mockClear();
        h.flyTo.mockClear();
        fix(WEST_OF_START);
        expect(board().hidden).toBe(false);
        expect($('.mmap-follow-acq').hidden).toBe(true);
        expect(inBoard('[data-start]').hidden).toBe(false);
        expect(inBoard('[data-start]').textContent).toMatch(/Départ à 1,[89] km/);
        expect(inBoard('[data-start]').textContent).toContain('vers l\'est');
        expect(inBoard('[data-next]').hidden).toBe(true);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(h.fitBounds.mock.calls[0][0].points).toEqual([[33.80, 10.88], [33.80, 10.90]]);
        expect(h.flyTo).not.toHaveBeenCalled();
    });

    it('en chemin vers le départ, les deux restent en vue', async () => {
        await startFollowing();
        fix(WEST_OF_START);
        h.fitBounds.mockClear();
        h.bounds = { minLat: 33.79, maxLat: 33.81, minLng: 10.885, maxLng: 10.91 }; // la position sort
        fix({ latitude: 33.80, longitude: 10.882 });
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
    });

    it('le tracé rejoint après le guidage : la carte va vers la position, au zoom de la marche', async () => {
        await startFollowing();
        fix(WEST_OF_START);
        h.fitBounds.mockClear();
        h.flyTo.mockClear();
        fix(NEAR_START);
        expect(h.flyTo).toHaveBeenCalledTimes(1);
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect(inBoard('[data-start]').hidden).toBe(true);
        expect(inBoard('[data-start-acts]').hidden).toBe(true);
        h.flyTo.mockClear();
        fix({ latitude: 33.799, longitude: 10.899 });
        expect(h.flyTo).not.toHaveBeenCalled();
    });

    it('sur le tracé loin du départ : le départ reste visé ; « Commencer ici » fait partir de là', async () => {
        await startFollowing();
        h.fitBounds.mockClear();
        h.flyTo.mockClear();
        fix(ON_TRACE);
        expect(inBoard('[data-start]').hidden).toBe(false);
        expect(inBoard('[data-start-acts]').hidden).toBe(false);
        expect(inBoard('[data-start-here]').hidden).toBe(false);
        expect(inBoard('[data-next]').hidden).toBe(true);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(h.flyTo).not.toHaveBeenCalled();
        inBoard('[data-start-here]').click();
        expect(h.flyTo).toHaveBeenCalledTimes(1);
        expect(inBoard('[data-start]').hidden).toBe(true);
        expect(inBoard('[data-start-acts]').hidden).toBe(true);
        expect(inBoard('[data-done]').textContent).toBe('0 m');
        expect(inBoard('[data-next]').hidden).toBe(false);
        expect(inBoard('[data-name]').textContent).toBe('Lieu B');
    });

    describe('un toucher dans le vide dégage la carte', () => {
        const clear = () => $('.mmap-ui').classList.contains('is-clear');
        const ON_WAY = { latitude: 33.799, longitude: 10.899 };
        const wait = (ms) => new Promise((r) => setTimeout(r, ms));
        const tap = async () => { h.mapHandlers.click(); await wait(300); };

        it('un autre, la ligne du haut ou le Back ramènent tout ; pas un double toucher', async () => {
            await startFollowing();
            await tap();
            expect(clear()).toBe(false); // pas encore de tableau
            fix(NEAR_START);
            fix(ON_WAY); // l'aperçu du premier lieu se referme
            await tap();
            expect(clear()).toBe(true);
            await tap();
            expect(clear()).toBe(false);
            h.mapHandlers.click();
            h.mapHandlers['dblclick zoomstart']();
            await wait(300);
            expect(clear()).toBe(false);
            await tap();
            inBoard('[data-next]').click();
            expect(clear()).toBe(false);
            await tap();
            setHash('#circuit');
            mm.mobileMapBack();
            expect(clear()).toBe(false);
            expect($('.mmap-follow-ask').hidden).toBe(true);
        });

        it('hors du tracé, tout revient ; dégagée ensuite, elle le reste', async () => {
            await startFollowing();
            fix(NEAR_START);
            fix(ON_WAY); // l'aperçu du premier lieu se referme
            await tap();
            fix({ latitude: 33.7985, longitude: 10.8985 });
            expect(clear()).toBe(true);
            fix({ latitude: 33.799, longitude: 10.902 });
            expect(inBoard('[data-off]').hidden).toBe(false);
            expect(clear()).toBe(false);
            await tap();
            fix({ latitude: 33.7989, longitude: 10.902 });
            expect(clear()).toBe(true);
        });

        it('l\'aperçu qui s\'ouvre seul ramène tout ; refermé seul, la carte se dégage de nouveau', async () => {
            await startFollowing();
            fix(WEST_OF_START); // le départ, guidé
            await tap();
            expect(clear()).toBe(true);
            fix(NEAR_START); // Lieu A
            expect($('.pv-sheet')).not.toBeNull();
            expect(clear()).toBe(false);
            fix(ON_WAY);
            expect($('.pv-sheet')).toBeNull();
            expect(clear()).toBe(true);
        });

        describe('hors du suivi', () => {
            const bare = () => $('.mmap-ui').classList.contains('is-bare');
            const back = (hash) => { setHash(hash); mm.mobileMapBack(); };
            beforeEach(() => { delete h.appState.bareMapExplained; });

            it('la carte se dégage sur sa propre entrée ; un autre toucher, ou le Back, ramène tout', async () => {
                openMap();
                setHash('#carte');
                h.pushMobileLevel.mockClear();
                await tap();
                expect(bare()).toBe(true);
                expect(h.pushMobileLevel).toHaveBeenCalledWith('degagee');
                expect($('#mmap-toast').textContent).toContain('Touchez la carte pour tout ramener.');
                expect(h.appState.bareMapExplained).toBe(true);
                setHash('#degagee');
                const spy = vi.spyOn(history, 'back').mockImplementation(() => {});
                await tap();
                expect(spy).toHaveBeenCalledTimes(1);
                spy.mockRestore();
                back('#carte');
                expect(bare()).toBe(false);
                await tap();
                expect(bare()).toBe(true);
                expect($('#mmap-toast').hidden).toBe(true); // dit une seule fois
            });

            it('l\'aperçu d\'un lieu s\'ouvre et se referme sans quitter le plein écran', async () => {
                openMap();
                setHash('#carte');
                await tap();
                setHash('#degagee');
                mm.goHomeMap({ place: h.state.loadedFeatures[0] });
                expect($('.pv-sheet')).not.toBeNull();
                setHash('#sheet');
                await tap();
                expect(bare()).toBe(true);
                back('#degagee');
                expect($('.pv-sheet')).toBeNull();
                expect(bare()).toBe(true);
            });

            it('un drapeau touché : l\'écran du circuit, entier, à la place de #degagee', async () => {
                openMap();
                setHash('#carte');
                await tap();
                setHash('#degagee');
                flagOf('c1').click();
                await settle();
                expect(bare()).toBe(false);
                expect(h.replaceMobileLevel).toHaveBeenLastCalledWith('circuit');
                expect($('.mmap-ui').classList.contains('is-circuit')).toBe(true);
            });

            it('un circuit ouvert se dégage aussi ; le Back le rend, sans le quitter', async () => {
                openMap();
                await openCircuitScreen();
                await tap();
                expect(bare()).toBe(true);
                setHash('#degagee');
                back('#circuit');
                expect(bare()).toBe(false);
                expect($('.mmap-ui').classList.contains('is-circuit')).toBe(true);
            });

            it('un bouton de l\'écran, redessiné au toucher, n\'est pas le vide', async () => {
                openMap();
                setHash('#carte');
                h.mapHandlers.click({ originalEvent: { composedPath: () => [document.createElement('button'), $('.mmap-ui')] } });
                await wait(300);
                expect(bare()).toBe(false);
            });

            it('un double toucher zoome, sans dégager', async () => {
                openMap();
                setHash('#carte');
                h.mapHandlers.click();
                h.mapHandlers['dblclick zoomstart']();
                await wait(300);
                expect(bare()).toBe(false);
            });
        });
    });

    it('parti à l\'envers : la question ; « Oui » retourne le circuit pour cette marche', async () => {
        await startFollowing();
        fix(ON_TRACE);
        inBoard('[data-start-here]').click();
        fix({ latitude: 33.7757, longitude: 10.8757 }); // ~100 m vers le départ
        expect(inBoard('[data-reverse]').hidden).toBe(false);
        expect(inBoard('[data-next]').hidden).toBe(true);
        expect(h.container.classList.contains('mmap-attr-wide')).toBe(true); // la mention du plan, en entier
        inBoard('[data-reverse-yes]').click();
        expect(inBoard('[data-reverse]').hidden).toBe(true);
        expect(inBoard('[data-name]').textContent).toBe('Lieu A');
    });

    it('le « ? » ouvre l\'aide ; le Back la referme, le suivi continue', async () => {
        await startFollowing();
        fix(WEST_OF_START);
        inBoard('[data-guide]').click();
        expect($('.help-drawer-title').textContent).toBe('Pendant la balade');
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.help-drawer').classList.contains('help-closing')).toBe(true);
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect($('.mmap-follow-ask').hidden).toBe(true);
        // Le Back suivant pose la question, comme avant.
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-follow-ask').hidden).toBe(false);
    });

    it('« Itinéraire » : le départ loin, l\'appli de navigation y mène', async () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        await startFollowing();
        fix(WEST_OF_START); // ~1,9 km : « Itinéraire », pas « Commencer ici »
        expect(inBoard('[data-start-car]').hidden).toBe(false);
        expect(inBoard('[data-start-here]').hidden).toBe(true);
        inBoard('[data-start-car]').click();
        expect(open).toHaveBeenCalledTimes(1);
        expect(open.mock.calls[0][0]).toContain('destination=33.800000,10.900000');
        // À moins d'un kilomètre du départ : à pied, plus d'itinéraire.
        fix({ latitude: 33.80, longitude: 10.895 });
        expect(inBoard('[data-start-acts]').hidden).toBe(true);
        open.mockRestore();
    });

    it('l\'écran du circuit : l\'itinéraire vers le départ', async () => {
        const open = vi.spyOn(window, 'open').mockImplementation(() => null);
        openMap();
        await openCircuitScreen();
        $('.mmap-cs-acts [data-act="route"]').click();
        expect(open.mock.calls[0][0]).toContain('destination=33.800000,10.900000');
        open.mockRestore();
    });

    it('loin de la destination : la carte reste, avec le message ; l\'icône en contour', async () => {
        await startFollowing();
        h.fitBounds.mockClear();
        h.flyTo.mockClear();
        fix(BRUXELLES);
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect(h.flyTo).not.toHaveBeenCalled();
        expect(toast().hidden).toBe(false);
        expect(posBtn().classList.contains('is-free')).toBe(true);
    });

    it('l\'icône touchée ne coupe jamais la position : la carte revient', async () => {
        await startFollowing();
        fix(WEST_OF_START);
        h.mapHandlers.dragstart();
        expect(posBtn().classList.contains('is-free')).toBe(true);
        h.fitBounds.mockClear();
        navigator.geolocation.clearWatch.mockClear();
        posBtn().click();
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        posBtn().click();
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(navigator.geolocation.clearWatch).not.toHaveBeenCalled();
    });

    it('carte libre : la position ne la fait plus bouger', async () => {
        await startFollowing();
        fix(ON_TRACE);
        h.mapHandlers.dragstart();
        h.panTo.mockClear();
        h.fitBounds.mockClear();
        h.bounds = { minLat: 33.0, maxLat: 33.1, minLng: 10.0, maxLng: 10.1 }; // la position hors de vue
        fix({ latitude: 33.770, longitude: 10.870 });
        expect(h.panTo).not.toHaveBeenCalled();
        expect(h.fitBounds).not.toHaveBeenCalled();
    });

    describe('la carte dans le sens de la marche (27/12/2026)', () => {
        const FURTHER = { latitude: 33.774, longitude: 10.874 };
        beforeEach(() => localStorage.removeItem('hw_follow_ahead'));
        afterEach(() => localStorage.removeItem('hw_follow_ahead'));

        async function walkTurned() {
            await startFollowing();
            fix(NEAR_START);
            fix(ON_TRACE);
            posBtn().click();
        }

        it('nord en haut d\'office ; l\'icône passe d\'une position à l\'autre', async () => {
            await startFollowing();
            fix(NEAR_START);
            fix(ON_TRACE);
            expect(h.turn.turned).toBe(false);
            expect(posBtn().getAttribute('aria-label')).toContain('Nord en haut.');
            posBtn().click();
            expect(h.turn.deg).toBeGreaterThan(200); // le tracé va vers le sud-ouest
            expect(h.turn.deg).toBeLessThan(230);
            expect(posBtn().getAttribute('aria-label')).toContain('Carte dans le sens de la marche.');
            posBtn().click();
            expect(h.turn.turned).toBe(false);
            expect(posBtn().classList.contains('is-on')).toBe(true);
        });

        it('le choix reste au suivi suivant ; en allant au départ, la carte ne tourne pas', async () => {
            localStorage.setItem('hw_follow_ahead', '1');
            await startFollowing();
            fix(ON_TRACE); // loin du départ : pas commencé
            expect(h.turn.turned).toBe(false);
            fix(NEAR_START);
            fix(FURTHER);
            expect(h.turn.turned).toBe(true);
        });

        it('déplacée au doigt : le nord revient quand il se lève, un appui la tourne de nouveau', async () => {
            await walkTurned();
            vi.useFakeTimers();
            h.mapHandlers.dragstart();
            expect(h.turn.turned).toBe(true);
            h.panTo.mockClear();
            fix(FURTHER); // le doigt tient la carte
            expect(h.panTo).not.toHaveBeenCalled();
            h.mapHandlers.dragend();
            vi.advanceTimersByTime(100);
            vi.useRealTimers();
            expect(h.turn.turned).toBe(false);
            expect(posBtn().classList.contains('is-free')).toBe(true);
            posBtn().click();
            expect(h.turn.turned).toBe(true);
        });
    });

    describe('à l\'approche d\'un lieu (27/12/2026)', () => {
        const NEAR_B = { latitude: 33.7001, longitude: 10.8001 };
        const isAuto = () => $('#mmap-bottom').classList.contains('is-auto');
        async function reachB() {
            await startFollowing();
            fix(NEAR_START);
            fix(ON_TRACE); // loin de A : son aperçu se referme
            expect($('.pv-sheet')).toBeNull();
            h.pushMobileLevel.mockClear();
            fix(NEAR_B);
            expect($('.pv-sheet')).not.toBeNull();
        }

        it('l\'aperçu s\'ouvre sans entrée d\'historique, et se referme en s\'éloignant', async () => {
            await reachB();
            expect($('.pv-sheet').textContent).toContain('ÉTAPE 2 / 2');
            expect(isAuto()).toBe(true);
            expect(h.pushMobileLevel).not.toHaveBeenCalled();
            fix(ON_TRACE);
            expect($('.pv-sheet')).toBeNull();
            expect(isAuto()).toBe(false);
            fix(NEAR_B);
            expect($('.pv-sheet')).toBeNull(); // une fois par lieu
        });

        it('le Back le ferme, sans demander d\'arrêter le suivi', async () => {
            await reachB();
            setHash('#circuit');
            mm.mobileMapBack();
            expect($('.pv-sheet')).toBeNull();
            expect(h.pushMobileLevel).toHaveBeenLastCalledWith('suivi');
            expect($('.mmap-follow-ask').hidden).toBe(true);
            expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        });

        it('touché, il reste, et prend son entrée d\'historique', async () => {
            await reachB();
            $('.pv-excerpt, .pv-eyebrow').click();
            expect(isAuto()).toBe(false);
            expect(h.pushMobileLevel).toHaveBeenLastCalledWith('sheet');
            fix(ON_TRACE);
            expect($('.pv-sheet')).not.toBeNull();
            setHash('#suivi');
            mm.mobileMapBack();
            expect($('.pv-sheet')).toBeNull();
        });

        it('rien avant le départ, ni avec une position trop imprécise', async () => {
            await startFollowing();
            fix(NEAR_B); // sur le tracé, loin du départ : pas commencé
            expect($('.pv-sheet')).toBeNull();
            watchSuccess({ coords: { ...NEAR_START, accuracy: 80 } });
            expect($('.pv-sheet')).toBeNull();
            fix(NEAR_START);
            expect($('.pv-sheet').textContent).toContain('ÉTAPE 1 / 2');
        });
    });

    it('un lieu touché : son aperçu « ÉTAPE 2 / 2 » ; le Back le ferme, le suivi continue', async () => {
        await startFollowing();
        stepMarker('Lieu B').click();
        expect($('.pv-sheet').textContent).toContain('ÉTAPE 2 / 2');
        setHash('#suivi');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
    });

    it('la croix, ou le Back : le suivi s\'arrête, l\'écran du circuit revient, la carte reste, la position s\'éteint', async () => {
        await startFollowing();
        fix(ON_TRACE);
        inBoard('[data-close]').click();
        expect(back).toHaveBeenCalled();
        h.setView.mockClear();
        h.fitBounds.mockClear();
        h.flyTo.mockClear();
        navigator.geolocation.clearWatch.mockClear();
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(false);
        expect($('.mmap-follow')).toBeNull();
        expect(csName()).toBe('Circuit c1');
        expect(posBtn().classList.contains('is-off')).toBe(true);
        expect(navigator.geolocation.clearWatch).toHaveBeenCalled();
        expect(h.setView).not.toHaveBeenCalled();
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect(h.flyTo).not.toHaveBeenCalled();
        expect(h.emit).not.toHaveBeenCalledWith('circuit:clear', false);
    });

    it('le Back qui arrêterait le suivi demande d\'abord ; un second Back referme la question, le suivi continue', async () => {
        await startFollowing();
        fix(ON_TRACE);
        h.pushMobileLevel.mockClear();
        setHash('#circuit');
        mm.mobileMapBack();
        expect(h.pushMobileLevel).toHaveBeenCalledWith('suivi');
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect($('.mmap-follow-ask').hidden).toBe(false);
        expect($('.mmap-follow-ask').textContent).toContain('Arrêter le suivi ?');
        expect($('.mmap-ui').classList.contains('has-ask')).toBe(true);
        setHash('#circuit'); // second Back
        mm.mobileMapBack();
        expect($('.mmap-follow-ask').hidden).toBe(true);
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect(h.setFollowActive).not.toHaveBeenCalledWith(false);
        // « Continuer le suivi » referme aussi la question.
        setHash('#circuit');
        mm.mobileMapBack();
        $('.mmap-follow-ask [data-ask-continue]').click();
        expect($('.mmap-follow-ask').hidden).toBe(true);
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
    });

    it('« Arrêter » : le suivi s\'arrête ; le bouton des fonds retrouve sa place en haut', async () => {
        await startFollowing();
        fix(ON_TRACE);
        setHash('#circuit');
        mm.mobileMapBack();
        back.mockClear();
        $('.mmap-follow-ask [data-ask-stop]').click();
        expect(back).toHaveBeenCalled();
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(false);
        expect($('.mmap-follow-ask')).toBeNull();
        expect($('.mmap-top').lastElementChild.id).toBe('mmap-layer');
        // Un nouveau suivi pose de nouveau la question au Back.
        setHash('#circuit');
        $('.mmap-cs-head [data-follow]').click();
        setHash('#suivi');
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect($('.mmap-follow-ask').hidden).toBe(false);
    });

    it('la position allumée avant le suivi le reste à l\'arrêt', async () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        await openCircuitScreen();
        $('.mmap-cs-head [data-follow]').click();
        setHash('#suivi');
        navigator.geolocation.clearWatch.mockClear();
        inBoard('[data-close]').click();
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(false);
        expect(posBtn().classList.contains('is-on')).toBe(true);
        expect(navigator.geolocation.clearWatch).not.toHaveBeenCalled();
    });

    it('la marque du suivi (lue par la synchro) : allumée au départ, gardée sous une fiche, éteinte à l\'arrêt', async () => {
        await startFollowing();
        expect(h.setFollowActive).toHaveBeenLastCalledWith(true);
        fix(ON_TRACE);
        stepMarker('Lieu B').click();
        setHash('#sheet');
        $('#pv-fiche').click(); // une fiche posée sur le suivi : il continue
        expect(h.setFollowActive).not.toHaveBeenCalledWith(false);
        setHash('#sheet');
        mm.resumeMobileMap();
        runRafs();
        setHash('#suivi');
        mm.mobileMapBack(); // l'aperçu se ferme
        expect(h.setFollowActive).not.toHaveBeenCalledWith(false);
        setHash('#circuit');
        mm.mobileMapBack(); // la question
        expect(h.setFollowActive).not.toHaveBeenCalledWith(false);
        $('.mmap-follow-ask [data-ask-stop]').click();
        setHash('#circuit');
        mm.mobileMapBack(); // le suivi s'arrête
        expect(h.setFollowActive).toHaveBeenLastCalledWith(false);
        expect(h.announceUpdate).toHaveBeenCalled(); // une mise à jour arrivée pendant la marche
    });

    it('« Fiche » ne coupe pas le suivi : au retour, il reprend, la carte où on l\'a laissée, le tableau où il en était', async () => {
        await startFollowing();
        fix(ON_TRACE);
        inBoard('[data-start-here]').click();
        stepMarker('Lieu B').click();
        setHash('#sheet');
        $('#pv-fiche').click();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(1, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
        h.flyTo.mockClear();
        h.fitBounds.mockClear();
        h.setView.mockClear();
        setHash('#sheet');
        mm.resumeMobileMap();
        runRafs();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        expect($('.pv-name').textContent).toBe('Lieu B'); // l'aperçu revient
        expect($('#pv-visited').textContent).toContain('Visité');
        setHash('#suivi'); // Back suivant : l'aperçu se ferme, le suivi continue
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(board().hidden).toBe(false);
        expect(inBoard('[data-name]').textContent).toBe('Lieu B');
        expect(h.setView).toHaveBeenCalledWith({ lat: 33.8, lng: 10.9 }, 11, { animate: false });
        fix(ON_TRACE);
        expect(h.flyTo).not.toHaveBeenCalled();
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect(h.emit).not.toHaveBeenCalledWith('circuit:clear', false);
        // Le suivi s'arrête ensuite comme d'habitude, par la croix.
        inBoard('[data-close]').click();
        setHash('#circuit');
        mm.mobileMapBack();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(false);
        expect(posBtn().classList.contains('is-off')).toBe(true);
    });

    it('position refusée : l\'encadré du suivi, « Comment faire ? » et « Réessayer »', async () => {
        await startFollowing();
        watchError({ code: 1 });
        const invite = $('.mmap-follow-invite');
        expect(invite.hidden).toBe(false);
        expect(invite.textContent).toContain('Position indisponible');
        expect($('.mmap-ui').classList.contains('has-invite')).toBe(true);
        invite.querySelector('[data-invite-btn]').click();
        expect(h.openGeoHelp).toHaveBeenCalledTimes(1);
        const before = watchCount;
        invite.querySelector('[data-invite-retry]').click();
        expect(watchCount).toBe(before + 1);
        expect(invite.hidden).toBe(true);
        expect($('.mmap-follow-acq').hidden).toBe(false);
    });

    it('position introuvable : « Réessayer » seul', async () => {
        await startFollowing();
        watchError({ code: 3 });
        const invite = $('.mmap-follow-invite');
        expect(invite.textContent).toContain('Position introuvable');
        expect(invite.querySelector('[data-invite-btn]').textContent).toBe('Réessayer');
        expect(invite.querySelector('[data-invite-retry]').hidden).toBe(true);
    });

    it('« Nouveau lieu » : l\'éditeur, puis la fiche du nouveau lieu ; le suivi est gardé pour le retour', async () => {
        await startFollowing();
        h.newPlace.mockResolvedValueOnce({ latitude: 33.78, longitude: 10.87 });
        $('#mmap-add-place').click();
        await vi.waitFor(() => expect(h.createPlace).toHaveBeenCalledTimes(1));
        // Le lieu de terrain retient le circuit suivi ; pas encore de position :
        // pas d'étape (le PC calculera sa place).
        expect(h.createPlace.mock.calls[0][3].terrain).toEqual({ circuit: { id: 'c1', name: 'Circuit c1', nextStep: null } });
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
        h.createPlace.mock.calls[0][3].onCreated(7);
        expect(h.openDetailsPanel).toHaveBeenCalledWith(7, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
    });

    it('« Nouveau lieu » en marchant : le lieu retient la prochaine étape (PR C2)', async () => {
        await startFollowing();
        fix(NEAR_START); // parti : A passé, B est la prochaine
        h.newPlace.mockResolvedValueOnce({ latitude: 33.78, longitude: 10.87 });
        $('#mmap-add-place').click();
        await vi.waitFor(() => expect(h.createPlace).toHaveBeenCalledTimes(1));
        expect(h.createPlace.mock.calls[0][3].terrain.circuit.nextStep).toBe('B');
    });

    it('« Nouveau lieu » hors du tracé : pas d\'étape retenue', async () => {
        await startFollowing();
        fix(NEAR_START);
        fix(OFF_NEAR_START);
        h.newPlace.mockResolvedValueOnce({ latitude: 33.78, longitude: 10.87 });
        $('#mmap-add-place').click();
        await vi.waitFor(() => expect(h.createPlace).toHaveBeenCalledTimes(1));
        expect(h.createPlace.mock.calls[0][3].terrain.circuit.nextStep).toBeNull();
    });

    it('« Nouveau lieu » annulé : on reste dans le suivi', async () => {
        await startFollowing();
        $('#mmap-add-place').click();
        await settle();
        expect(h.createPlace).not.toHaveBeenCalled();
        expect(mm.isMobileMapActive()).toBe(true);
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
    });

    it('hors du tracé : le son, une fois ; « Couper le son » jusqu\'au retour sur le tracé', async () => {
        h.playAlarm.mockClear();
        h.unlockAlarm.mockClear();
        await startFollowing();
        expect(h.unlockAlarm).toHaveBeenCalledTimes(1); // dans le geste « Suivre »
        fix(NEAR_START);
        expect(h.playAlarm).not.toHaveBeenCalled();
        fix(OFF_NEAR_START);
        expect(inBoard('[data-off]').hidden).toBe(false);
        expect(h.playAlarm).toHaveBeenCalledTimes(1);
        fix(OFF_NEAR_START);
        expect(h.playAlarm).toHaveBeenCalledTimes(1);
        const mute = inBoard('[data-mute]');
        mute.click();
        expect(mute.classList.contains('is-muted')).toBe(true);
        expect(mute.disabled).toBe(true);
        fix(NEAR_START);
        expect(mute.classList.contains('is-muted')).toBe(false);
        expect(mute.disabled).toBe(false);
    });

    it('de retour sur le tracé après l\'alarme : les trois notes ; le son coupé : rien', async () => {
        h.playBack.mockClear();
        await startFollowing();
        fix(NEAR_START);
        fix(OFF_NEAR_START);
        expect(h.playBack).not.toHaveBeenCalled();
        fix(NEAR_START);
        expect(h.playBack).toHaveBeenCalledTimes(1);
        fix(NEAR_START);
        expect(h.playBack).toHaveBeenCalledTimes(1);
        const later = Date.now() + 15000; // passé le délai entre deux alarmes
        const clock = vi.spyOn(Date, 'now').mockReturnValue(later);
        try {
            h.playAlarm.mockClear();
            fix(OFF_NEAR_START);
            expect(h.playAlarm).toHaveBeenCalledTimes(1);
            inBoard('[data-mute]').click();
            fix(NEAR_START);
            expect(h.playBack).toHaveBeenCalledTimes(1);
        } finally {
            clock.mockRestore();
        }
    });

    it('en allant au départ, pas de son, même loin du tracé', async () => {
        h.playAlarm.mockClear();
        await startFollowing();
        fix(WEST_OF_START);
        expect(inBoard('[data-start]').hidden).toBe(false);
        expect(h.playAlarm).not.toHaveBeenCalled();
    });

    it('un circuit sans tracé ne se suit pas', async () => {
        h.allCircuits = [screenCircuit('c1', ['A', 'B'], { file: null, realTrack: null })];
        openMap();
        await openCircuitScreen();
        const cta = $('.mmap-cs-head [data-follow]');
        expect(cta.hidden).toBe(true);
        cta.click();
        expect($('.mmap-ui').classList.contains('is-follow')).toBe(false);
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('suivi');
    });
});

describe('le lien d\'un circuit partagé, ou son QR, pour tous (PR 4, PR 8)', () => {
    beforeEach(() => { h.allCircuits = [screenCircuit('c1')]; });

    it('la carte s\'ouvre sur l\'écran du circuit, sans cadrer la destination d\'abord', async () => {
        phoneScreen();
        mm.goHomeMap({ circuit: 'c1' });
        runRafs();
        await settle();
        expect(h.replaceMobileLevel).toHaveBeenCalledWith('carte'); // l'écran d'ouverture
        expect(h.pushMobileLevel.mock.calls.map((c) => c[0])).toEqual(['circuit']);
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(h.fitBounds.mock.calls[0][1].maxZoom).toBe(17);
        expect(csName()).toBe('Circuit c1');
        setHash('#carte');
        mm.mobileMapBack();
        expect(h.fitBounds).toHaveBeenCalledTimes(2); // le cadre de la destination, au retour
        expect(h.fitBounds.mock.calls[1][1].maxZoom).toBe(16);
    });

    it('un circuit introuvable : la carte cadre la destination', async () => {
        phoneScreen();
        mm.goHomeMap({ circuit: 'absent' });
        runRafs();
        await settle();
        expect($('.mmap-cs')).toBeNull();
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(h.fitBounds.mock.calls[0][1].maxZoom).toBe(16);
    });
});

describe('« départ à … » sur l\'écran d\'un circuit (règle du 05/12/2026)', () => {
    const startText = () => $('.mmap-cs-start').textContent;
    beforeEach(() => {
        h.circuitList = [circuit('c1', [[33.80, 10.90]])];
        h.allCircuits = [screenCircuit('c1')];
    });
    afterEach(() => { delete navigator.permissions; delete navigator.geolocation.getCurrentPosition; });

    async function openWithFlag() {
        flagOf('c1').click();
        await settle();
        await settle();
    }

    it('la position de la carte, connue : la distance au départ, à vol d\'oiseau', async () => {
        openMap();
        posBtn().click();
        fix(HOUMT_SOUK);
        await openWithFlag();
        expect(startText()).toMatch(/^ · départ à \d+,\d km$/);
    });

    it('loin de la destination : rien', async () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES);
        await openWithFlag();
        expect(startText()).toBe('');
    });

    it('position déjà autorisée : lue une fois, sans point bleu ; non autorisée : rien, sans rien demander', async () => {
        const read = vi.fn((ok) => ok({ coords: { latitude: 33.81, longitude: 10.90 } }));
        navigator.geolocation.getCurrentPosition = read;
        navigator.permissions = { query: async () => ({ state: 'prompt' }) };
        openMap();
        await openWithFlag();
        expect(read).not.toHaveBeenCalled();
        expect(startText()).toBe('');
        setHash('#carte');
        mm.mobileMapBack();
        navigator.permissions = { query: async () => ({ state: 'granted' }) };
        await openWithFlag();
        expect(read).toHaveBeenCalledTimes(1);
        expect(startText()).toBe(' · départ à 1,1 km');
        expect(puck()).toEqual([]);
        expect(watchCount).toBe(0);
    });
});

// ─── PR 6 : L'APERÇU QU'ON TIRE POUR LA FICHE ────────────────────────────────

describe('l\'aperçu, début de la fiche, et son bouton selon le moment (PR 6)', () => {
    const action = () => $('#pv-visited').textContent.trim();
    afterEach(() => { delete navigator.permissions; delete navigator.geolocation.getCurrentPosition; });

    it('on prépare : « À voir » ; la position arrive sur la destination : « Visité »', () => {
        openMap();
        placeMarker('C').click();
        expect(action()).toBe('À voir');
        expect($('.pv-sheet').classList.contains('can-pull')).toBe(true);
        posBtn().click();
        fix(HOUMT_SOUK);
        expect(action()).toBe('Visité');
        expect(h.pushMobileLevel.mock.calls.filter(([l]) => l === 'sheet')).toHaveLength(1);
    });

    it('loin de la destination : « À voir »', () => {
        openMap();
        posBtn().click();
        fix(BRUXELLES);
        placeMarker('C').click();
        expect(action()).toBe('À voir');
    });

    it('position déjà autorisée : lue une fois, sans rien demander ni point bleu, et le bouton suit', async () => {
        const read = vi.fn((ok) => ok({ coords: { latitude: 33.81, longitude: 10.90 } }));
        navigator.geolocation.getCurrentPosition = read;
        navigator.permissions = { query: async () => ({ state: 'granted' }) };
        openMap();
        placeMarker('C').click();
        await settle();
        await settle();
        expect(read).toHaveBeenCalledTimes(1);
        expect(action()).toBe('Visité');
        expect(puck()).toEqual([]);
        expect(watchCount).toBe(0);
    });

    it('non autorisée : rien n\'est lu, « À voir »', async () => {
        const read = vi.fn();
        navigator.geolocation.getCurrentPosition = read;
        navigator.permissions = { query: async () => ({ state: 'prompt' }) };
        openMap();
        placeMarker('C').click();
        await settle();
        expect(read).not.toHaveBeenCalled();
        expect(action()).toBe('À voir');
    });

    it('la poignée touchée ouvre la fiche, par-dessus l\'aperçu', () => {
        openMap();
        placeMarker('C').click();
        setHash('#sheet');
        $('#pv-close').click();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(2, null, false, { onMobileClose: expect.any(Function) });
        expect(mm.isMobileMapActive()).toBe(false);
    });

    it('la fiche baissée : la carte où on l\'a laissée, avec l\'aperçu ; un second Back le ferme', () => {
        openMap();
        placeMarker('C').click();
        setHash('#sheet');
        $('#pv-fiche').click();
        h.setView.mockClear();
        h.panTo.mockClear();
        h.pushMobileLevel.mockClear();
        setHash('#sheet');
        mm.resumeMobileMap();
        runRafs();
        expect($('.pv-name').textContent).toBe('Lieu C');
        expect(h.pushMobileLevel).not.toHaveBeenCalled(); // l'entrée #sheet est déjà là
        expect(h.setView).not.toHaveBeenCalled();
        expect(h.panTo).not.toHaveBeenCalled();
        setHash('#carte');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('passé au lieu voisin dans la fiche : au retour, l\'aperçu montre ce lieu, centré', () => {
        openMap();
        placeMarker('C').click();
        setHash('#sheet');
        $('#pv-fiche').click();
        h.listeners['details-panel:opened']({ poiId: 'A' });
        h.setView.mockClear();
        setHash('#sheet');
        mm.resumeMobileMap();
        runRafs();
        expect($('.pv-name').textContent).toBe('Lieu A');
        expect(h.setView).toHaveBeenCalled();
    });
});

// ─── PR 8a : LA CARTE, ÉCRAN D'OUVERTURE ─────────────────────────────────────

describe('goHomeMap : la carte, écran d\'ouverture (PR 8)', () => {
    let back;
    beforeEach(() => { back = vi.spyOn(history, 'back').mockImplementation(() => {}); });
    afterEach(() => back.mockRestore());

    it('au démarrage : elle s\'ouvre, cadrée sur la destination ; son entrée remplace celle du démarrage', () => {
        mm.goHomeMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.replaceMobileLevel).toHaveBeenCalledWith('carte');
        expect(h.pushMobileLevel).not.toHaveBeenCalledWith('carte');
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(back).not.toHaveBeenCalled();
    });

    it('ouverte : la suite tout de suite, sans Back', () => {
        openMap();
        mm.goHomeMap('filters');
        expect(h.openMapFilters).toHaveBeenCalledTimes(1);
        expect(back).not.toHaveBeenCalled();
    });

    it('depuis le Menu : « Carte » fait le Back qui la rend', () => {
        openMap();
        closeMap();
        mm.goHomeMap();
        expect(back).toHaveBeenCalledTimes(1);
        mm.goHomeMap(); // touché deux fois : un seul Back
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#carte');
        mm.resumeMobileMap();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('« Filtre » du dock du Menu : la fenêtre « Filtres », sur Lieux, une fois la carte revenue', () => {
        openMap();
        closeMap();
        mm.goHomeMap('filters');
        expect(h.openMapFilters).not.toHaveBeenCalled();
        setHash('#carte');
        mm.resumeMobileMap();
        expect(h.openMapFilters).toHaveBeenCalledTimes(1);
        expect(h.openMapFilters.mock.calls[0][0].tab).toBe('places');
    });

    it('« Note » du dock du Menu : la feuille « Nouvelle note », une fois la carte revenue', async () => {
        openMap();
        closeMap();
        mm.goHomeMap('note');
        expect($('.wn-sheet')).toBeNull();
        setHash('#carte');
        mm.resumeMobileMap();
        await settle();
        expect($('.wn-sheet')).not.toBeNull();
    });

    it('un QR scanné depuis le Menu : la carte revient, puis l\'écran du circuit', async () => {
        h.allCircuits = [screenCircuit('c1')];
        openMap();
        closeMap();
        mm.goHomeMap({ circuit: 'c1' }); // circuit.js : « mobile:open-circuit »
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#carte');
        mm.resumeMobileMap();
        await settle();
        expect(csName()).toBe('Circuit c1');
    });
});

describe('le lien d\'un lieu (?poi=), sur téléphone (PR 8)', () => {
    const feature = (id) => h.state.loadedFeatures.find((f) => f.properties.HW_ID === id);

    it('la carte ouverte : centrée sur le lieu, avec son aperçu', () => {
        openMap();
        mm.openMobileMapOnPlace(feature('C'));
        expect(h.setView).toHaveBeenCalledWith({ lat: 33.88, lng: 11.02 }, 16, { animate: false });
        expect($('.pv-sheet')).not.toBeNull();
        expect($('.pv-sheet').textContent).toContain('Lieu C');
        expect(h.pushMobileLevel).toHaveBeenCalledWith('sheet');
    });

    it('pas encore ouverte : elle s\'ouvre sur le lieu, sans cadrer la destination', () => {
        mm.openMobileMapOnPlace(feature('A'));
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.replaceMobileLevel).toHaveBeenCalledWith('carte');
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect($('.pv-sheet').textContent).toContain('Lieu A');
    });
});

// ─── La note de balade (« Saisie sur le terrain », PR B1, 19/12/2026) ─────────
describe('la note de balade', () => {
    beforeEach(() => {
        h.addNote.mockClear();
        h.addNote.mockResolvedValue('sent');
        h.pendingNotes.mockResolvedValue(0);
    });
    const typeNote = (text) => {
        const area = $('.wn-text');
        area.value = text;
        area.dispatchEvent(new Event('input'));
    };

    it('« Nouveau lieu » est en bas à gauche, « Note » dans le dock, sur la carte comme dans le suivi', () => {
        openMap();
        expect($('#mmap-add-place')).not.toBeNull();
        expect($('#mmap-dock-note')).not.toBeNull();
        expect($('#mmap-dock-add')).toBeNull();
    });

    it('« Note » du dock : la feuille, son entrée d\'historique ; « Enregistrer » attend un texte ; « Annuler » passe par le Back', async () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        setHash('#carte');
        h.pushMobileLevel.mockClear();
        $('#mmap-dock-note').click();
        expect(h.pushMobileLevel).toHaveBeenCalledWith('note');
        expect($('.wn-sheet')).not.toBeNull();
        expect($('[data-save]').disabled).toBe(true);
        expect($('.wn-meta').textContent).toContain('Sans circuit');
        typeNote('Passage barré');
        expect($('[data-save]').disabled).toBe(false);
        $('[data-cancel]').click();
        await settle();
        expect($('.wn-sheet')).toBeNull();
        expect(back).toHaveBeenCalledTimes(1);
        // Le Back revient sur #carte : rien d'autre ne bouge.
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.addNote).not.toHaveBeenCalled();
        back.mockRestore();
    });

    it('le Back du téléphone annule la feuille, sans rien enregistrer', async () => {
        openMap();
        setHash('#carte');
        $('#mmap-dock-note').click();
        typeNote('Un texte commencé');
        mm.mobileMapBack();
        await settle();
        expect($('.wn-sheet')).toBeNull();
        expect(h.addNote).not.toHaveBeenCalled();
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('un toucher à côté ne jette pas un texte commencé', () => {
        openMap();
        $('#mmap-dock-note').click();
        typeNote('À garder');
        $('[data-scrim]').click();
        expect($('.wn-sheet')).not.toBeNull();
    });

    it('enregistrée sur la carte : sans circuit ; « Envoyée vers le PC »', async () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        openMap();
        $('#mmap-dock-note').click();
        typeNote('  Panneau à rephotographier  ');
        $('[data-save]').click();
        await vi.waitFor(() => expect(h.addNote).toHaveBeenCalledTimes(1));
        const note = h.addNote.mock.calls[0][0];
        expect(note.text).toBe('Panneau à rephotographier');
        expect(note.circuit).toBeNull();
        expect(note.mapId).toBe(h.state.currentMapId);
        await settle();
        expect($('#mmap-toast').textContent).toContain('Note enregistrée');
        expect($('#mmap-toast').textContent).toContain('Envoyée vers le PC.');
        back.mockRestore();
    });

    it('sans réseau : « Note gardée sur le téléphone » ; le compte en attente sur « Note »', async () => {
        const back = vi.spyOn(history, 'back').mockImplementation(() => {});
        h.addNote.mockResolvedValueOnce('pending');
        openMap();
        $('#mmap-dock-note').click();
        typeNote('Sans réseau');
        $('[data-save]').click();
        await vi.waitFor(() => expect(h.addNote).toHaveBeenCalledTimes(1));
        await settle();
        expect($('#mmap-toast').textContent).toContain('Note gardée sur le téléphone');
        h.pendingNotes.mockResolvedValue(2);
        h.listeners['walknotes:changed']();
        await settle();
        const badge = $('#mmap-dock-note [data-note-badge]');
        expect(badge.hidden).toBe(false);
        expect(badge.textContent).toBe('2');
        expect($('#mmap-dock-note').getAttribute('aria-label')).toBe('Prendre une note (2 en attente de réseau)');
        h.pendingNotes.mockResolvedValue(0);
        back.mockRestore();
    });

    describe('pendant le suivi', () => {
        let go;
        beforeEach(() => {
            h.circuitList = [circuit('c1', [[33.80, 10.90]])];
            h.allCircuits = [screenCircuit('c1')];
            go = vi.spyOn(history, 'go').mockImplementation(() => {});
        });
        afterEach(() => { go.mockRestore(); });

        async function startFollowing() {
            openMap();
            setHash('#carte');
            flagOf('c1').click();
            await settle();
            setHash('#circuit');
            h.size = { x: 375, y: 812 };
            $('.mmap-cs-head [data-follow]').click();
            setHash('#suivi');
        }

        it('« Note » au centre : l\'endroit, l\'heure et le circuit suivi s\'ajoutent', async () => {
            const back = vi.spyOn(history, 'back').mockImplementation(() => {});
            await startFollowing();
            fix({ latitude: 33.7995, longitude: 10.8995 });
            $('#mmap-fw-note').click();
            expect($('.wn-meta').textContent).toContain('Endroit noté (± 10 m)');
            expect($('.wn-meta').textContent).toContain('Circuit c1');
            typeNote('Passage barré par une nouvelle construction');
            $('[data-save]').click();
            await vi.waitFor(() => expect(h.addNote).toHaveBeenCalledTimes(1));
            const note = h.addNote.mock.calls[0][0];
            expect(note.circuit).toEqual({ id: 'c1', name: 'Circuit c1' });
            expect(note.latLng).toEqual([33.7995, 10.8995]);
            expect(note.accuracy).toBe(10);
            expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
            back.mockRestore();
        });

        describe('« Passage bloqué » (27/12/2026)', () => {
            const at = (k) => ({ latitude: 33.80 - 0.05 * k, longitude: 10.90 - 0.05 * k }); // le long du 1er tronçon
            const row = () => $('.mmap-follow [data-detour]');
            const rowText = () => $('.mmap-follow [data-detour-t]').textContent;
            async function walk() {
                await startFollowing();
                h.addNote.mockClear();
                h.detour.mockReset();
                h.detour.mockResolvedValue({ realTrack: [[33.79, 10.89], [33.70, 10.80]], distanceKm: 1.763 });
                expect($('#mmap-fw-block').getAttribute('aria-disabled')).toBe('true');
                $('#mmap-fw-block').click();
                expect(toast().textContent).toContain('une fois la marche commencée');
                fix(at(0.0002));
                fix(at(0.01));
            }

            it('la note part avec l\'endroit, et le détour vise le prochain lieu en évitant la zone', async () => {
                await walk();
                expect($('#mmap-fw-block').getAttribute('aria-disabled')).toBe('false');
                $('#mmap-fw-block').click();
                expect(rowText()).toContain('Recherche d\'un détour');
                await settle();
                expect(h.addNote).toHaveBeenCalledTimes(1);
                expect(h.addNote.mock.calls[0][0]).toMatchObject({ text: 'Passage bloqué', accuracy: 10, circuit: { id: 'c1', name: 'Circuit c1' } });
                const [points, opts] = h.detour.mock.calls[0];
                expect(points).toHaveLength(2);
                expect(opts.nogos).toHaveLength(1);
                expect(rowText()).toMatch(/^Détour de 1,8 km vers /);
                expect(posBtn().classList.contains('is-on')).toBe(false); // le détour en entier
                // Le même endroit retouché : pas de seconde note.
                $('#mmap-fw-block').click();
                await settle();
                expect(h.addNote).toHaveBeenCalledTimes(1);
                expect(h.detour).toHaveBeenCalledTimes(2);
            });

            it('de retour sur le circuit, plus loin : le détour s\'en va', async () => {
                await walk();
                $('#mmap-fw-block').click();
                await settle();
                fix(at(0.012));
                expect(row().hidden).toBe(false); // encore devant l'obstacle
                fix(at(0.5));
                expect(row().hidden).toBe(true);
            });

            // Le détour part vers l'est, loin du circuit, et finit au 2e lieu.
            describe('suivi', () => {
                const east = { latitude: 33.7995, longitude: 10.95 };
                const nowhere = { latitude: 33.78, longitude: 10.95 };
                const goBtn = () => $('.mmap-follow [data-detour-go]');
                const off = () => $('.mmap-follow [data-off]');
                const board = () => $('.mmap-follow [data-board]').textContent;
                async function detour() {
                    await walk();
                    h.detour.mockResolvedValue({ realTrack: [[33.7995, 10.8995], [33.7995, 11], [33.70, 10.80]], distanceKm: 20 });
                    $('#mmap-fw-block').click();
                    await settle();
                    h.playAlarm.mockClear();
                }

                it('« Suivre le détour » : la carte revient sur soi, l\'alarme se tait', async () => {
                    await detour();
                    expect(goBtn().hidden).toBe(false);
                    goBtn().click();
                    expect(goBtn().hidden).toBe(true);
                    expect(posBtn().classList.contains('is-on')).toBe(true);
                    expect(h.flyTo).toHaveBeenCalled();
                    expect(rowText()).toMatch(/^Détour : encore /);
                    fix(east);
                    expect(h.playAlarm).not.toHaveBeenCalled();
                    expect(off().hidden).toBe(true);
                    expect($('.mmap-follow [data-next]').hidden).toBe(true);
                });

                it('sans toucher le bouton : marcher dessus suffit', async () => {
                    await detour();
                    fix({ latitude: 33.7995, longitude: 10.9015 });
                    fix(east);
                    expect(h.playAlarm).not.toHaveBeenCalled();
                    expect(rowText()).toMatch(/^Détour : encore /);
                    expect(goBtn().hidden).toBe(true);
                    expect(posBtn().classList.contains('is-on')).toBe(true);
                });

                it('quitté : l\'alarme sonne, « Hors du détour »', async () => {
                    await detour();
                    goBtn().click();
                    fix(east);
                    fix(nowhere);
                    expect(h.playAlarm).toHaveBeenCalledTimes(1);
                    expect(off().hidden).toBe(false);
                    expect(board()).toContain('Hors du détour');
                });

                it('le circuit rejoint : le suivi normal reprend', async () => {
                    await detour();
                    goBtn().click();
                    fix(east);
                    fix(at(0.5));
                    expect(row().hidden).toBe(false);
                    fix(at(0.52));
                    expect(row().hidden).toBe(true);
                    expect(off().hidden).toBe(true);
                    expect($('.mmap-follow [data-next]').hidden).toBe(false);
                    expect(h.playAlarm).not.toHaveBeenCalled();
                });

                it('la croix : l\'alarme et le tableau reviennent au circuit', async () => {
                    await detour();
                    goBtn().click();
                    fix(east);
                    $('.mmap-follow [data-detour-close]').click();
                    expect(row().hidden).toBe(true);
                    expect(board()).toContain('Hors du tracé');
                    expect(h.playAlarm).toHaveBeenCalledTimes(1);
                });

                it('bloqué aussi sur le détour : pas d\'alarme pendant le nouveau calcul ; en échec, elle revient', async () => {
                    await detour();
                    goBtn().click();
                    fix(east);
                    h.detour.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'network' }));
                    $('#mmap-fw-block').click();
                    fix(east);
                    expect(h.playAlarm).not.toHaveBeenCalled();
                    await settle();
                    expect(h.detour.mock.calls.at(-1)[1].nogos).toHaveLength(2);
                    expect(h.addNote).toHaveBeenCalledTimes(2);
                    fix(east);
                    expect(h.playAlarm).toHaveBeenCalledTimes(1);
                });
            });

            it('échec, « Réessayer », puis la croix', async () => {
                await walk();
                h.detour.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'network' }));
                $('#mmap-fw-block').click();
                await settle();
                expect(rowText()).toBe('Le calcul du détour ne répond pas.');
                expect(h.addNote).toHaveBeenCalledTimes(1);
                $('.mmap-follow [data-detour-retry]').click();
                await settle();
                expect(rowText()).toMatch(/^Détour de/);
                $('.mmap-follow [data-detour-close]').click();
                expect(row().hidden).toBe(true);
            });
        });

        it('le Back ferme la feuille ; le suivi continue, sans « Arrêter le suivi ? »', async () => {
            await startFollowing();
            $('#mmap-fw-note').click();
            mm.mobileMapBack(); // revenu sur #suivi
            await settle();
            expect($('.wn-sheet')).toBeNull();
            expect($('.mmap-ui').classList.contains('is-follow')).toBe(true);
            expect($('.mmap-follow-ask').hidden).toBe(true);
        });
    });
});

// ─── « MON CIRCUIT » : PRÉPARER UN CIRCUIT (24/12/2026) ──────────────────────

describe('« Mon circuit », le circuit qu\'on prépare', () => {
    const TRACK = [[33.8, 10.8], [33.81, 10.81], [33.82, 10.82]];
    const routed = (track = TRACK, failedSegments = []) => ({
        realTrack: track, ascend: 12, failedSegments, segments: [{ coords: track }],
    });
    const wait = () => $('.cn-wait');
    const result = () => $('.cn-res');
    const option = (v) => $(`[data-variant="${v}"]`);
    const KEY = 'monCircuit_djerba';
    const mine = () => $('.mmap-drawer[aria-label="Mon circuit"]');
    const list = () => $('.mmap-drawer[aria-label="Circuits"]');
    const dock = () => $('#mmap-dock-make');
    const addBtn = () => $('.cn-add');
    const names = () => [...mine().querySelectorAll('.cn-list .cartel-step-name')].map((s) => s.textContent);
    const peek = () => $('.cn-peek-main').textContent.trim();
    let back;
    let go;

    beforeEach(() => {
        h.route.mockReset().mockResolvedValue(routed());
        h.saveTraced.mockReset().mockResolvedValue('NEW');
        back = vi.spyOn(history, 'back').mockImplementation(() => {});
        go = vi.spyOn(history, 'go').mockImplementation(() => {});
    });
    afterEach(() => { back.mockRestore(); go.mockRestore(); });

    async function open(saved) {
        if (saved) h.appState[KEY] = saved;
        openMap();
        await settle();
    }
    function add(id) {
        if (dock().getAttribute('aria-pressed') !== 'true') dock().click();
        placeMarker(id).click();
        addBtn().click();
        setHash('#carte');
        mm.mobileMapBack();
    }
    const word = () => dock().textContent.trim();

    it('sans rien préparer, l\'aperçu ne parle pas de circuit ; « Créer », pour tous', async () => {
        await open();
        expect(word()).toBe('Créer');
        placeMarker('A').click();
        expect(addBtn()).toBeNull();
        expect($('#pv-visited')).not.toBeNull();
        expect($('#pv-fiche').textContent).toBe('Fiche');
    });

    it('« Créer » : son tiroir baissé attend un premier lieu ; la croix rend la liste, sans rien dire', async () => {
        await open();
        dock().click();
        expect(list().hidden).toBe(true);
        expect(mine().hidden).toBe(false);
        expect(mine().dataset.height).toBe('low');
        expect(peek()).toContain('Touchez un premier lieu');
        expect(dock().classList.contains('is-active')).toBe(true);
        h.showToast.mockClear();
        $('.cn-peek [data-pause]').click();
        expect(list().hidden).toBe(false);
        expect(mine().hidden).toBe(true);
        expect(word()).toBe('Créer');
        expect(h.showToast).not.toHaveBeenCalled();
    });

    it('« Créer » depuis l\'aperçu d\'un lieu : il est le départ', async () => {
        await open();
        placeMarker('B').click();
        dock().click();
        expect(go).toHaveBeenLastCalledWith(-1);
        setHash('#carte');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(names()).toEqual(['Lieu B']);
        expect(mine().dataset.height).toBe('low');
        expect(peek()).toContain('1 lieu');
    });

    it('« Créer » depuis l\'étape d\'un circuit : un nouveau circuit part de ce lieu', async () => {
        h.allCircuits = [screenCircuit('HW-1', ['A', 'B'])];
        await open();
        mm.goHomeMap({ circuit: 'HW-1' });
        await settle();
        $('.cartel-step[data-step="1"]').click();
        expect(addBtn()).toBeNull();
        dock().click();
        expect(go).toHaveBeenLastCalledWith(-2);
        setHash('#carte');
        mm.mobileMapBack();
        expect(csName()).toBeUndefined();
        expect(mine().hidden).toBe(false);
        expect(h.appState[KEY]).toMatchObject({ ids: ['B'], circuitId: null });
    });

    it('« Créer » depuis le circuit qu\'on vient d\'enregistrer : le tiroir est baissé, pas sur les étapes', async () => {
        h.allCircuits = [screenCircuit('HW-1', ['A', 'B'])];
        await open();
        mm.goHomeMap({ circuit: 'HW-1' });
        await settle();
        $('.cartel-step[data-step="1"]').click();
        dock().click();
        setHash('#mon-circuit'); // l'entrée des étapes, restée sous le circuit
        go.mockClear();
        mm.mobileMapBack();
        expect(mine().dataset.height).toBe('low');
        expect(go.mock.calls).toEqual([[-1]]);
    });

    it('l\'aperçu dit où le lieu irait et ce qu\'il ajoute ; rien pour le premier', async () => {
        await open();
        dock().click();
        placeMarker('A').click();
        expect(addBtn().textContent).toBe('Ajouter');
        expect($('.cn-gain')).toBeNull();
        addBtn().click();
        setHash('#carte');
        mm.mobileMapBack();
        placeMarker('B').click();
        expect($('.cn-gain').textContent).toMatch(/^\d+,\d km à vol d'oiseau$/);
        addBtn().click();
        setHash('#carte');
        mm.mobileMapBack();
        placeMarker('C').click();
        expect($('.cn-gain').textContent).toMatch(/· \d+,\d km à vol d'oiseau \(\+ .+\)$/);
    });

    it('un lieu au milieu se range entre ses voisins ; « Mettre à la fin » le déplace', async () => {
        const near = poi('M', 33.8001, 10.8999); // à côté de A, vers B
        h.state.loadedFeatures.push(near);
        h.filtered.push(near);
        await open();
        add('A');
        add('B');
        h.showToast.mockClear();
        placeMarker('M').click();
        expect($('.cn-gain').textContent).toMatch(/^Entre 1 et 2 · /);
        addBtn().click();
        setHash('#carte');
        mm.mobileMapBack();
        expect(names()).toEqual(['Lieu A', 'Lieu M', 'Lieu B']);
        const [message, , , action] = h.showToast.mock.calls[0];
        expect(message).toBe('Ajouté entre 1 et 2.');
        expect(action.label).toBe('Mettre à la fin');
        action.onClick();
        expect(names()).toEqual(['Lieu A', 'Lieu B', 'Lieu M']);
    });

    it('« Ajouter » : l\'aperçu laisse la place à « Mon circuit », avec la distance', async () => {
        await open();
        add('A');
        expect(peek()).toMatch(/Mon circuit1 lieu$/);
        placeMarker('B').click();
        expect($('#pv-visited')).toBeNull();
        go.mockClear();
        addBtn().click();
        expect(go.mock.calls).toEqual([[-1]]);
        setHash('#carte');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(mine().dataset.height).toBe('low');
        expect(peek()).toMatch(/2 lieux · \d+,\d km à vol d'oiseau$/);
        expect(h.appState[KEY]).toMatchObject({ ids: ['A', 'B'], loop: false });
    });

    it('ajouté depuis les étapes : elles reviennent, sans entrée de plus', async () => {
        await open();
        add('A');
        $('.cn-peek-main').click();
        setHash('#mon-circuit');
        placeMarker('B').click();
        h.pushMobileLevel.mockClear();
        addBtn().click();
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(mine().dataset.height).toBe('mid');
        expect(names()).toEqual(['Lieu A', 'Lieu B']);
        expect(h.pushMobileLevel).not.toHaveBeenCalled();
    });

    // Un seul saut : de deux Back enchaînés, mobile-nav.js ignore le second.
    it('ajouté depuis la recherche : elle ne se rouvre pas', async () => {
        await open();
        add('A');
        choosePlace('B');
        go.mockClear();
        addBtn().click();
        expect(go.mock.calls).toEqual([[-2]]);
        expect(back).not.toHaveBeenCalled();
        setHash('#carte');
        mm.mobileMapBack();
        expect(isSearching()).toBe(false);
        expect(mine().hidden).toBe(false);
    });

    it('un lieu du circuit touché : « Dans le circuit » ; la poubelle le retire, « Annuler » le remet', async () => {
        await open();
        add('A');
        add('B');
        // Son numéro remplace son repère ; touché, il ouvre le même aperçu.
        expect(placeMarker('A')).toBeUndefined();
        h.markers.filter((m) => !m.removed && m.opts?.title === '1. Lieu A').at(-1).click();
        expect($('.cn-in').textContent).toBe('1Dans le circuit');
        h.showToast.mockClear();
        $('.cn-in .cn-bin').click();
        expect(placeMarker('A')).toBeDefined();
        expect(h.appState[KEY].ids).toEqual(['B']);
        expect(addBtn()).not.toBeNull();
        const [message, , , action] = h.showToast.mock.calls[0];
        expect(message).toContain('Lieu A');
        action.onClick();
        expect(h.appState[KEY].ids).toEqual(['A', 'B']);
        expect($('.cn-in').textContent).toBe('1Dans le circuit');
    });

    it('la croix : la carte redevient propre, « Reprendre » rend les étapes et cadre dessus', async () => {
        await open();
        add('A');
        add('B');
        h.showToast.mockClear();
        $('.cn-peek [data-pause]').click();
        expect(h.showToast.mock.calls[0][0]).toBe('Votre brouillon est gardé.');
        expect(list().hidden).toBe(false);
        expect(word()).toBe('Reprendre');
        placeMarker('A').click(); // son repère est revenu
        expect(addBtn()).toBeNull();
        expect($('#pv-visited')).not.toBeNull();
        h.fitBounds.mockClear();
        dock().click();
        setHash('#carte');
        mm.mobileMapBack();
        expect(names()).toEqual(['Lieu A', 'Lieu B']); // le lieu affiché n'ajoute rien
        expect(mine().dataset.height).toBe('mid');
        expect(h.fitBounds).toHaveBeenCalledTimes(1);
        expect(word()).toBe('Créer');
    });

    it('la croix, étapes montrées : leur entrée s\'en va', async () => {
        await open();
        add('A');
        $('.cn-peek-main').click();
        go.mockClear();
        $('.cn-head [data-pause]').click();
        expect(go.mock.calls).toEqual([[-1]]);
        expect(mine().hidden).toBe(true);
    });

    it('ouvrir un autre circuit ne touche pas au circuit en préparation', async () => {
        h.allCircuits = [screenCircuit('HW-1', ['C', 'A'])];
        h.circuits = h.allCircuits;
        h.circuitList = h.allCircuits;
        await open();
        add('A');
        add('B');
        setHash('#carte');
        mm.goHomeMap({ circuit: 'HW-1' });
        await settle();
        expect(csName()).toBe('Circuit HW-1');
        expect(mine().hidden).toBe(true);
        setHash('#carte');
        mm.mobileMapBack();
        expect(csName()).toBeUndefined();
        expect(mine().hidden).toBe(false);
        expect(list().hidden).toBe(true);
        expect(names()).toEqual(['Lieu A', 'Lieu B']);
        expect(h.appState[KEY].ids).toEqual(['A', 'B']);
    });

    it('le Back descend d\'un cran à la fois, et garde le circuit', async () => {
        await open();
        add('A');
        const handle = mine().querySelector('.mmap-dr-handle');
        handle.click();
        handle.click();
        expect(h.pushMobileLevel.mock.calls.slice(-2).flat()).toEqual(['mon-circuit', 'mon-circuit-etapes']);
        expect(mine().dataset.height).toBe('high');
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(mine().dataset.height).toBe('mid');
        setHash('#carte');
        mm.mobileMapBack();
        expect(mine().dataset.height).toBe('low');
        expect(h.appState[KEY].ids).toEqual(['A']);
    });

    it('Heripia rouvert : le brouillon attend, la carte n\'en montre rien', async () => {
        await open({ ids: ['A', 'B'], loop: true });
        expect(mine().hidden).toBe(true);
        expect(list().hidden).toBe(false);
        expect(placeMarker('A')).toBeDefined();
        expect(word()).toBe('Reprendre');
        dock().click();
        expect(names()).toEqual(['Lieu A', 'Lieu B']);
        expect(mine().dataset.height).toBe('mid');
    });

    it('le retour d\'une fiche rend ses étapes à leur hauteur', async () => {
        await open();
        add('A');
        $('.cn-peek-main').click();
        setHash('#mon-circuit');
        placeMarker('B').click();
        setHash('#sheet');
        $('#pv-fiche').click();
        mm.resumeMobileMap();
        runRafs();
        expect($('.pv-sheet')).not.toBeNull();
        expect(mine().dataset.height).toBe('mid');
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect($('.pv-sheet')).toBeNull();
        expect(mine().dataset.height).toBe('mid');
    });

    // ─── Le tracé (PR 2) ───

    async function openSteps(ids = ['A', 'B'], more = {}) {
        await open({ ids, loop: false, ...more });
        dock().click();
        setHash('#mon-circuit');
    }
    async function trace() {
        $('[data-trace]').click();
        setHash('#mon-trace');
        await settle();
    }

    it('« Tracer » : l\'attente, puis Chemins seul, le nom et « Enregistrer »', async () => {
        let done;
        h.route.mockReturnValueOnce(new Promise((r) => { done = r; }));
        await openSteps();
        await trace();
        expect(h.pushMobileLevel).toHaveBeenLastCalledWith('mon-trace');
        expect(wait().textContent).toContain('Tracé en cours');
        expect(wait().textContent).toContain('vos 2 lieux');
        done(routed());
        await settle();
        expect(wait().hidden).toBe(true);
        expect(result().hidden).toBe(false);
        expect(option('chemins').getAttribute('aria-checked')).toBe('true');
        expect($('.cn-name textarea').value).toBe('Auto A-B');
        expect(h.route).toHaveBeenCalledTimes(1);
        expect(h.route.mock.calls[0][2]).toMatchObject({ routing: { variant: 'chemins' }, base: 'https://brouter.de/brouter' });
    });

    it('devant le tracé, les autres lieux se cachent ; les étapes les rendent', async () => {
        await openSteps();
        const shown = () => !cluster().offMap;
        expect(shown()).toBe(true);
        await trace();
        expect(shown()).toBe(false);
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(shown()).toBe(true);
    });

    it('une boucle se trace jusqu\'à son départ', async () => {
        await openSteps(['A', 'B', 'C'], { loop: true });
        await trace();
        expect(h.route.mock.calls[0][0].map((f) => f.properties.HW_ID)).toEqual(['A', 'B', 'C', 'A']);
        expect($('.cn-km').textContent).toContain('3 lieux · en boucle');
    });

    it('« Direct » se calcule à la demande, puis on passe de l\'un à l\'autre sans attendre', async () => {
        await openSteps();
        await trace();
        let done;
        h.route.mockReturnValueOnce(new Promise((r) => { done = r; }));
        option('direct').click();
        await settle();
        expect(option('direct').textContent).toContain('Calcul en cours');
        expect(option('chemins').getAttribute('aria-checked')).toBe('true');
        done(routed([[33.8, 10.8], [33.82, 10.82]]));
        await settle();
        expect(option('direct').getAttribute('aria-checked')).toBe('true');
        option('chemins').click();
        option('direct').click();
        expect(h.route).toHaveBeenCalledTimes(2);
    });

    it('« Direct » échoue : Chemins reste, « Direct » propose de réessayer', async () => {
        await openSteps();
        await trace();
        h.route.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'busy' }));
        option('direct').click();
        await settle();
        expect(result().hidden).toBe(false);
        expect(option('chemins').getAttribute('aria-checked')).toBe('true');
        expect(option('direct').textContent).toContain('Réessayer');
        option('direct').click();
        await settle();
        expect(option('direct').getAttribute('aria-checked')).toBe('true');
    });

    it('serveur occupé : le circuit est gardé, « Réessayer » relance', async () => {
        h.route.mockRejectedValueOnce(Object.assign(new Error('x'), { kind: 'busy' }));
        await openSteps();
        await trace();
        expect(wait().textContent).toContain('Trop de demandes');
        expect(h.appState[KEY].ids).toEqual(['A', 'B']);
        $('[data-retry]').click();
        await settle();
        expect(result().hidden).toBe(false);
    });

    it('« Annuler » arrête la demande et rend les étapes', async () => {
        h.route.mockReturnValueOnce(new Promise(() => {}));
        await openSteps();
        await trace();
        const { signal } = h.route.mock.calls[0][2];
        wait().querySelector('[data-steps]').click();
        expect(back).toHaveBeenCalled();
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(signal.aborted).toBe(true);
        expect($('.cn-body').hidden).toBe(false);
        expect($('[data-trace]').textContent.trim()).toBe('Tracer');
    });

    it('les étapes changent : « Retracer » ; remises comme avant, le tracé sert encore', async () => {
        await openSteps(['A', 'B', 'C']);
        await trace();
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect($('[data-trace]').textContent.trim()).toBe('Voir le tracé');
        $('.cn-main').click();
        $('[data-act="down"]').click();
        expect($('[data-trace]').textContent.trim()).toBe('Retracer');
        expect($('.cn-say').textContent).toContain('il faut retracer');
        $('.cn-list .cn-step:nth-child(2) [data-act="up"]').click();
        expect($('[data-trace]').textContent.trim()).toBe('Voir le tracé');
        await trace();
        expect(h.route).toHaveBeenCalledTimes(1);
        expect(result().hidden).toBe(false);
    });

    it('un lieu retiré depuis l\'aperçu, tracé affiché : le Back va jusqu\'aux étapes', async () => {
        await openSteps(['A', 'B', 'C']);
        await trace();
        h.markers.filter((m) => !m.removed && m.opts?.title === '1. Lieu A').at(-1).click();
        setHash('#sheet');
        $('.cn-in .cn-bin').click();
        back.mockClear();
        setHash('#mon-trace');
        mm.mobileMapBack();
        expect(go).toHaveBeenCalledWith(-1); // et les étapes sont déjà là
        expect($('.cn-body').hidden).toBe(false);
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(names()).toEqual(['Lieu B', 'Lieu C']);
        expect($('.cn-body').hidden).toBe(false);
    });

    it('le tiroir du tracé se baisse, sans entrée d\'historique de plus', async () => {
        await openSteps();
        await trace();
        h.pushMobileLevel.mockClear();
        mine().querySelector('.mmap-dr-handle').click();
        expect(mine().dataset.height).toBe('low');
        expect(peek()).toContain('Chemins · 2 lieux');
        mine().querySelector('.mmap-dr-handle').click();
        expect(mine().dataset.height).toBe('mid');
        expect(h.pushMobileLevel).not.toHaveBeenCalled();
    });

    it('le nom tapé est gardé avec le brouillon ; vidé, le nom automatique revient', async () => {
        await openSteps();
        await trace();
        const field = $('.cn-name textarea');
        field.focus();
        field.value = '  Ma  balade ';
        field.blur();
        expect(h.appState[KEY].name).toBe('Ma balade');
        field.focus();
        field.value = '';
        field.blur();
        expect(h.appState[KEY].name).toBeNull();
        expect(field.value).toBe('Auto A-B');
    });

    it('« Enregistrer » : le circuit s\'ouvre à la place du tracé ; ensuite le Back rend la carte', async () => {
        await openSteps();
        await trace();
        h.allCircuits = [{ id: 'NEW', name: 'Auto A-B', poiIds: ['A', 'B'], realTrack: TRACK }];
        result().querySelector('[data-save-mine]').click();
        await settle();
        const [steps, traced] = h.saveTraced.mock.calls[0];
        expect(steps.map((f) => f.properties.HW_ID)).toEqual(['A', 'B']);
        expect(traced).toMatchObject({ name: 'Auto A-B', realTrack: TRACK, ascend: 12, routing: { variant: 'chemins', engine: 'brouter.de' } });
        expect(h.replaceMobileLevel).toHaveBeenLastCalledWith('circuit');
        expect(csName()).toBe('Auto A-B');
        expect(h.appState[KEY]).toBeNull();
        back.mockClear();
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(back).toHaveBeenCalledTimes(1);
        setHash('#carte');
        mm.mobileMapBack();
        expect(list().hidden).toBe(false);
        expect(word()).toBe('Créer');
    });

    // ─── « Modifier » un de ses circuits (PR 3) ───

    const own = (poiIds = ['A', 'B', 'A'], extra = {}) => ({
        id: 'P1', name: 'Ma balade', poiIds, realTrack: TRACK, routing: { variant: 'direct' }, ...extra,
    });
    const editBtn = () => $('[data-edit]');
    async function openOwn(circuit, saved) {
        h.allCircuits = [circuit];
        await open(saved);
        mm.goHomeMap({ circuit: circuit.id });
        await settle();
        setHash('#circuit');
    }
    async function edit() {
        editBtn().click();
        await settle();
        setHash('#carte');
        mm.mobileMapBack();
    }

    it('« Modifier » : ses étapes et son tracé viennent dans « Mon circuit », sans rien recalculer', async () => {
        await openOwn(own());
        await edit();
        expect(go).toHaveBeenLastCalledWith(-1);
        expect($('.mmap-cs')).toBeNull();
        expect(mine().dataset.height).toBe('mid');
        expect($('.cn-head h2').textContent).toMatch(/^Modifier mon circuit2 lieux · /);
        expect($('.cn-say').textContent).toContain('Vous modifiez « Ma balade »');
        expect($('.cn-return').hidden).toBe(false);
        expect(h.appState[KEY]).toMatchObject({ ids: ['A', 'B'], loop: true, name: 'Ma balade', circuitId: 'P1' });
        expect($('[data-trace]').textContent.trim()).toBe('Voir le tracé');
        await trace();
        expect(h.route).not.toHaveBeenCalled();
        expect(option('direct').getAttribute('aria-checked')).toBe('true');
        expect(option('rues')).toBeNull();
        expect($('.cn-name textarea').value).toBe('Ma balade');
    });

    it('« Modifier » : un lieu retiré, retracé comme avant, enregistré dans le même circuit', async () => {
        const waypoints = { ids: ['A', 'B', 'C'], passages: { 'A>B#0': [[33.805, 10.805]] } };
        await openOwn(own(['A', 'B', 'C'], { waypoints }));
        await edit();
        $('.cn-list .cn-step:nth-child(3) .cn-bin').click();
        expect($('[data-trace]').textContent.trim()).toBe('Retracer');
        await trace();
        const [, bySeg, opts] = h.route.mock.calls[0];
        expect(bySeg).toEqual({ 0: [{ lat: 33.805, lng: 10.805 }] });
        expect(opts.routing.variant).toBe('direct');
        h.saveTraced.mockResolvedValueOnce('P1');
        result().querySelector('[data-save-mine]').click();
        await settle();
        expect(h.saveTraced.mock.calls[0][1]).toMatchObject({ circuitId: 'P1', name: 'Ma balade' });
    });

    it('« Modifier » un circuit tracé avec Rues : proposée, et retracée ainsi', async () => {
        await openOwn(own(['A', 'B', 'C'], { routing: { variant: 'rues' } }));
        await edit();
        await trace();
        expect(option('rues').getAttribute('aria-checked')).toBe('true');
        mm.mobileMapBack();
        $('.cn-list .cn-step:nth-child(3) .cn-bin').click();
        await trace();
        expect(h.route.mock.calls[0][2].routing.variant).toBe('rues');
    });

    it('« Modifier » : un nom automatique suit les étapes ; un tracé importé se garde', async () => {
        await openOwn(own(['A', 'B'], { name: 'Auto A-B', routing: undefined }));
        await edit();
        expect(h.appState[KEY].name).toBeNull();
        await trace();
        expect($('.cn-note').textContent).toContain('Le tracé enregistré');
        expect($('.cn-opt[aria-checked="true"]')).toBeNull();
    });

    it('« Modifier », un autre brouillon : la question d\'abord', async () => {
        await openOwn(own(), { ids: ['C'], loop: false, startedAt: 1 });
        h.confirm.mockResolvedValueOnce(false);
        editBtn().click();
        await settle();
        expect(go).not.toHaveBeenCalled();
        expect(h.appState[KEY].ids).toEqual(['C']);
        await edit();
        expect(h.appState[KEY]).toMatchObject({ ids: ['A', 'B'], circuitId: 'P1' });
    });

    it('« Modifier » le circuit déjà en cours de modification : les changements restent', async () => {
        await openOwn(own(), { ids: ['B', 'A', 'C'], loop: false, startedAt: 1, name: 'Ma balade', circuitId: 'P1' });
        await edit();
        expect(h.confirm).not.toHaveBeenCalled();
        expect(names()).toEqual(['Lieu B', 'Lieu A', 'Lieu C']);
        expect($('[data-trace]').textContent.trim()).toBe('Retracer');
    });

    it('« Modifier » : un circuit qui repasse par un lieu reste au PC ; un officiel n\'a pas le bouton', async () => {
        await openOwn(own(['A', 'B', 'A', 'C']));
        editBtn().click();
        await settle();
        expect(go).not.toHaveBeenCalled();
        expect(h.appState[KEY] ?? null).toBeNull();
        h.allCircuits = [screenCircuit('HW-1')];
        mm.goHomeMap({ circuit: 'HW-1' });
        await settle();
        expect(editBtn().hidden).toBe(true);
    });

    it('« Modifier », juste après l\'avoir enregistré : l\'entrée laissée dessous sert', async () => {
        await openOwn(own());
        editBtn().click();
        await settle();
        setHash('#mon-circuit');
        mm.mobileMapBack();
        expect(back).not.toHaveBeenCalled();
        expect(mine().hidden).toBe(false);
        expect(mine().dataset.height).toBe('mid');
        expect(names()).toEqual(['Lieu A', 'Lieu B']);
    });

    it('« Abandonner les changements » : le circuit enregistré reste', async () => {
        await openOwn(own());
        await edit();
        $('[data-delete]').click();
        await settle();
        expect(h.confirm.mock.calls.at(-1)[1]).toContain('reste comme il est');
        expect(h.appState[KEY]).toBeNull();
        expect(h.saveTraced).not.toHaveBeenCalled();
    });

    it('enregistrement refusé ou raté : rien n\'est perdu', async () => {
        h.saveTraced.mockResolvedValueOnce(null);
        await openSteps();
        await trace();
        result().querySelector('[data-save-mine]').click();
        await settle();
        expect(result().hidden).toBe(false);
        expect(result().querySelector('[data-save-mine]').disabled).toBe(false);
        expect(h.appState[KEY].ids).toEqual(['A', 'B']);
    });

    it('« Supprimer ce brouillon » demande d\'abord ; « Garder » garde tout', async () => {
        await open();
        add('A');
        $('.cn-peek-main').click();
        h.confirm.mockResolvedValueOnce(false);
        $('[data-delete]').click();
        await settle();
        expect(h.appState[KEY].ids).toEqual(['A']);
        $('[data-delete]').click();
        await settle();
        expect(h.appState[KEY]).toBeNull();
        expect(list().hidden).toBe(false);
        expect(go).toHaveBeenCalledWith(-1);
    });

    it('le dernier lieu retiré de la liste : le tiroir se baisse et son entrée s\'en va', async () => {
        await open();
        add('A');
        $('.cn-peek-main').click();
        $('.cn-bin').click();
        expect(mine().dataset.height).toBe('low');
        expect(go).toHaveBeenCalledWith(-1);
        expect(peek()).toContain('Touchez un premier lieu');
    });
});
