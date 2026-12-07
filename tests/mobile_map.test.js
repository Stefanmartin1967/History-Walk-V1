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
        destName: 'Djerba',
        filtered: [],
        listeners: {},
        emit: vi.fn(),
        pushMobileLevel: vi.fn(),
        replaceMobileLevel: vi.fn(),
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

function fakeCluster(opts) {
    const c = {
        opts, layers: [], removed: false,
        addTo: () => { h.clusters.push(c); return c; },
        clearLayers: () => { c.layers = []; return c; },
        addLayers: (list) => { c.layers.push(...list); return c; },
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
                if (prop === 'latLngBounds') return (points) => ({ points });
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
        setBaseLayer: h.setBaseLayer,
        getBaseLayerName: () => h.base,
        baseLayerThumbUrl: (name) => `https://tuiles.test/${name}.png`,
    };
}
vi.mock('../src/map.js', () => mapModule());
vi.mock('../src/state.js', () => ({
    state: h.state, getActiveDestinationName: () => h.destName, setActiveFilters: h.setActiveFilters,
}));
vi.mock('../src/events.js', () => ({
    eventBus: { on: (evt, fn) => { h.listeners[evt] = fn; }, emit: h.emit, off: vi.fn() },
}));
vi.mock('../src/data.js', () => ({
    getFilteredFeatures: () => h.filtered,
    getPatrimonialName: (f) => f.properties.name,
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
    };
});
vi.mock('../src/mobile-state.js', () => ({
    pushMobileLevel: h.pushMobileLevel,
    replaceMobileLevel: h.replaceMobileLevel,
    getCurrentView: () => h.currentView,
}));
// La bande « Filtres actifs » lit la même source que celle du PC.
vi.mock('../src/filter-panel.js', () => ({
    getActiveFilters: () => h.activeFilters,
    removeActiveFilter: h.removeActiveFilter,
    resetAll: h.resetAll,
    getCategoryCounts: () => h.counts,
}));
vi.mock('../src/search.js', () => ({ getSearchResults: () => h.places }));
vi.mock('../src/circuit-list-service.js', () => ({ getProcessedCircuits: () => h.circuits }));
vi.mock('../src/toast.js', () => ({ showToast: h.showToast }));
vi.mock('../src/geo-permission.js', () => ({
    isGeoBlocked: (err) => err?.code === 1,
    geoErrorTexts: (err) => (err?.code === 1
        ? { title: 'Position indisponible', text: 'Vérifiez la localisation du téléphone.' }
        : { title: 'Position introuvable', text: 'Vérifiez que la localisation est activée.' }),
    openGeoPermissionHelp: h.openGeoHelp,
    onGeoPermissionGranted: (fn) => { h.onGranted = fn; return () => { h.onGranted = null; }; },
    inAppGeoSentence: () => h.inAppSentence,
}));

const runRafs = () => { const q = h.rafs.splice(0); q.forEach((fn) => fn()); };
const poi = (id, lat, lng, extra = {}) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { HW_ID: id, name: `Lieu ${id}`, 'Catégorie': 'Mosquée', ...extra },
});
const setHash = (hash) => history.replaceState(null, '', hash || location.pathname);
const $ = (sel) => document.querySelector(sel);
const posBtn = () => $('#mmap-pos');
const cluster = () => h.clusters[h.clusters.length - 1];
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
        h.replaceMobileLevel, h.openDetailsPanel, h.showToast, h.openGeoHelp,
        h.setActiveFilters, h.applyFilters, h.removeActiveFilter, h.resetAll].forEach((fn) => fn.mockClear());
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
    setHash('#actions');
});

afterEach(() => {
    if (mm.isMobileMapActive()) {
        setHash('#actions');
        mm.mobileMapBack();
    }
});

function openMap() {
    mm.openMobileMap();
    runRafs();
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

    it('le dock : quatre boutons, chacun avec son mot ; Carte est l\'écran où l\'on est', () => {
        openMap();
        const words = [...document.querySelectorAll('.mmap-dock-btn span:not(.mmap-dock-dot)')].map((s) => s.textContent);
        expect(words).toEqual(['Carte', 'Filtre', 'Ajout', 'Menu']);
        expect($('.mmap-dock-btn.is-active').getAttribute('aria-current')).toBe('page');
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
        setHash('#actions');
        mm.mobileMapBack();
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

    it('le Back suivant ferme la carte', () => {
        openMap();
        setHash('#actions');
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(document.body.classList.contains('mmap-active')).toBe(false);
        expect($('.mmap-ui')).toBeNull();
        expect(cluster().removed).toBe(true);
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

    it('« Fiche » ouvre la fiche à la place de l\'aperçu et ferme la carte', () => {
        openFiche();
        expect(h.openDetailsPanel).toHaveBeenCalledWith(2, null, false, { replaceLevel: true });
        expect(mm.isMobileMapActive()).toBe(false);
        expect(mm.getResumeMobileMap()).toBe('fiche');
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

    it('en quittant la carte ensuite, la vue d\'où on l\'avait ouverte revient', () => {
        openFiche();
        mm.resumeMobileMap();
        runRafs();
        setHash('#actions');
        mm.mobileMapBack();
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
    });

    it('la fiche fermée autrement (sa croix) ne rouvre pas la carte', () => {
        openFiche();
        h.listeners['details-panel:closed']();
        expect(mm.getResumeMobileMap()).toBe(false);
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
        $('#mmap-dock-filter').click();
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
        expect(h.openDetailsPanel).toHaveBeenCalledWith(2, null, false, { replaceLevel: true });
        expect(mm.getResumeMobileMap()).toBe('fiche');
        setHash('#recherche'); // le Back depuis la fiche
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(pane().hidden).toBe(false);
        expect(searchInput().value).toBe('lieu');
        expect($('[data-id="C"]')).not.toBeNull();
        setHash('#carte'); // Back suivant : la recherche se ferme
        mm.mobileMapBack();
        expect(pane().hidden).toBe(true);
        expect(mm.isMobileMapActive()).toBe(true);
    });

    it('Menu, aperçu ouvert sous la recherche : remonte les trois entrées d\'un coup', () => {
        const go = vi.spyOn(history, 'go').mockImplementation(() => {});
        openMap();
        choosePlace('A');
        $('#mmap-dock-menu').click();
        expect(go).toHaveBeenCalledWith(-3);
        setHash('#actions');
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
        go.mockRestore();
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

describe('un circuit choisi dans la recherche (jusqu\'à la PR 4)', () => {
    function chooseCircuit() {
        h.circuits = [{ id: 'c1', name: 'Circuit de Midoun', _zoneName: 'Midoun', _poiCount: 3, _distDisplay: '2.0 km' }];
        openMap();
        searchBtn().click();
        typeSearch('midoun');
        $('[data-circuit="c1"]').click();
    }

    it('sa page d\'aujourd\'hui s\'ouvre à la place de la recherche ; la carte se ferme', () => {
        chooseCircuit();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(h.emit).toHaveBeenCalledWith('mobile:open-circuit', { id: 'c1', replaceLevel: true });
        expect(mm.getResumeMobileMap()).toBe('circuit');
    });

    it('le Back depuis elle rouvre la carte où on l\'a laissée, recherche fermée', () => {
        chooseCircuit();
        h.pushMobileLevel.mockClear();
        h.fitBounds.mockClear();
        setHash('#carte');
        mm.resumeMobileMap();
        runRafs();
        expect(mm.isMobileMapActive()).toBe(true);
        expect(h.pushMobileLevel).not.toHaveBeenCalled();
        expect(h.fitBounds).not.toHaveBeenCalled();
        expect(pane().hidden).toBe(true);
        expect(mm.getResumeMobileMap()).toBe(false);
        searchBtn().click(); // la recherche repart de zéro
        expect(searchInput().value).toBe('');
    });

    it('en quittant la carte ensuite, la vue d\'où on l\'avait ouverte revient', () => {
        chooseCircuit();
        setHash('#carte');
        mm.resumeMobileMap();
        runRafs();
        setHash('#actions');
        mm.mobileMapBack();
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
    });

    it('une autre vue choisie entre-temps : plus de reprise', () => {
        chooseCircuit();
        mm.cancelMobileMapResume();
        expect(mm.getResumeMobileMap()).toBe(false);
    });

    it('une fiche ouverte depuis sa page et refermée ne touche pas à la reprise', () => {
        chooseCircuit();
        h.listeners['details-panel:closed']();
        expect(mm.getResumeMobileMap()).toBe('circuit');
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
    it('Filtre : les filtres arrivent bientôt', () => {
        openMap();
        $('#mmap-dock-filter').click();
        expect(toast().hidden).toBe(false);
        expect(toastTitle()).toBe('Les filtres arrivent bientôt.');
    });

    it('Menu quitte la carte et rend le Menu d\'aujourd\'hui', () => {
        const go = vi.spyOn(history, 'go').mockImplementation(() => {});
        openMap();
        $('#mmap-dock-menu').click();
        expect(go).toHaveBeenCalledWith(-1);
        setHash('#actions'); // le Back qui en résulte
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'actions');
        go.mockRestore();
    });

    it('Ajout, aperçu ouvert : remonte les deux entrées d\'un coup', () => {
        const go = vi.spyOn(history, 'go').mockImplementation(() => {});
        openMap();
        placeMarker('A').click();
        $('#mmap-dock-add').click();
        expect(go).toHaveBeenCalledWith(-2);
        setHash('#actions');
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(false);
        expect($('.pv-sheet')).toBeNull();
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'add-poi');
        go.mockRestore();
    });

    it('Ajout, recherche ouverte : remonte ses deux entrées d\'un coup', () => {
        const go = vi.spyOn(history, 'go').mockImplementation(() => {});
        openMap();
        searchBtn().click();
        $('#mmap-dock-add').click();
        expect(go).toHaveBeenCalledWith(-2);
        setHash('#actions');
        mm.mobileMapBack();
        expect(mm.isMobileMapActive()).toBe(false);
        expect(h.emit).toHaveBeenCalledWith('mobile:switch-view', 'add-poi');
        go.mockRestore();
    });

    it('la carte fermée oublie la recherche', () => {
        openMap();
        searchBtn().click();
        typeSearch('lieu');
        setHash('#actions');
        mm.mobileMapBack();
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
        setHash('#actions');
        mm.mobileMapBack();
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
        setHash('#actions');
        mm.mobileMapBack();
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
        setHash('#actions');
        mm.mobileMapBack();
        expect(attr.classList.contains('is-open')).toBe(false);
    });
});
