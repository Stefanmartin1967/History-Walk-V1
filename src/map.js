// map.js
import L from 'leaflet';
// Side-effect : étend L avec L.markerClusterGroup
import 'leaflet.markercluster';
import { state, setOrthodromicPolyline, setRealTrackPolyline, setGeojsonLayer, setDraggingMarkerId } from './state.js';
import { addPoiToCircuit, isCircuitCompleted } from './circuit.js';
import { bindClusterFan, isPickingPlaces } from './cluster-fan.js';
import { openDetailsPanel } from './ui-details.js';
import { eventBus } from './events.js';
import { showToast } from './toast.js';
import { getPoiId, getPatrimonialName } from './data.js';
import { isCandidate } from './utils.js';
import { getZoneAroundKm } from './zone-around.js';
import { currentDestinationFrame } from './destination-frame.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { saveAppState } from './database.js';
import { iconMap, getIconHtml, getIconForFeature } from './poi-icons.js';
import { showInfoPopover } from './info-popover.js';
import { getActiveCircuit, findCircuitById } from './circuit-lookup.js';
import { onNetworkBack } from './network-status.js';
import { isMobileView } from './mobile-state.js';
import { routePreview } from './route-preview.js';
import { bindFullscreenButton, isFullscreenSupported } from './fullscreen-toggle.js';

export { iconMap, getIconHtml, getIconForFeature };

export let map;
let svgRenderer; // Renderer SVG spécifique pour les tracés (permet le CSS styling)
let mapResizeObserver; // Pour observer les changements de taille du conteneur
// Fonds de la carte, posés par initMap : tous ceux du sélecteur du PC, et les
// deux du téléphone (setBaseLayer), avec le modèle d'adresse de leurs tuiles
// (vignette du bouton des fonds, baseLayerThumbUrl).
let allBaseLayers = null;
let phoneBases = null;

// --- INITIALISATION CARTE ---

// Centre/zoom par défaut alignés sur destinations.json (Djerba). Ne servent qu'à la
// création de L.map quand aucune vue n'est connue : le cadrage vient du cadre des
// lieux de la destination (destination-frame.js, fitFrame).
const DEFAULT_CENTER = [33.77478, 10.94353];
const DEFAULT_ZOOM = 12.7;

// Une tuile en erreur garde son <img> sans image : chargement fini, largeur nulle.
// Le Satellite réunit deux couches (images et noms) : on regarde chacune.
function hasBrokenTiles(layer) {
    if (layer.getLayers) return layer.getLayers().some(hasBrokenTiles);
    const container = layer.getContainer();
    return !!container && [...container.querySelectorAll('img.leaflet-tile')]
        .some((img) => img.complete && img.naturalWidth === 0);
}

export function initMap(initialCenter = DEFAULT_CENTER, initialZoom = DEFAULT_ZOOM, initialFrame = null) {

    // Si la carte existe déjà, on ignore (mais on pourrait repositionner si on le souhaitait)
    if (map) {
        return;
    }

    // Initialisation de la carte
    map = L.map('map', {
        center: initialCenter,
        zoom: initialZoom,
        zoomSnap: 0.1,
        zoomDelta: 0.1,
        wheelPxPerZoomLevel: 180,
        attributionControl: false,
        preferCanvas: true,
        zoomControl: false // On désactive le zoom par défaut pour le repositionner/styler nous-même si besoin
    });

    // Vue de départ : le cadre des lieux de la destination (destination-frame.js,
    // décision du 06/12/2026), posé avant les fonds pour que les premières tuiles
    // soient les bonnes. initialCenter/initialZoom (startView enregistré) ne
    // restent que pour une destination encore vide.
    if (initialFrame) fitFrame(initialFrame, { animate: false });

    // Ajout explicite du contrôle de zoom en haut à gauche (position standard)
    L.control.zoom({
        position: 'topleft'
    }).addTo(map);

    // Les fonds sont chargés en CORS (`crossOrigin: true`) : leurs serveurs
    // renvoient tous `Access-Control-Allow-Origin: *` (vérifié le 18/10/2026,
    // Esri le 06/12/2026). Sans cette option, Leaflet crée des <img> sans
    // crossorigin, les tuiles arrivent en réponses « opaques » et Chrome compte
    // chacune ~7,8 Mo dans le stockage du site (mesuré), au lieu de quelques
    // Ko : 2,2 Go affichés pour heripia.com. Mise en cache : `map-tiles-voyager`
    // (vite.config.js), pour Voyager seulement. Si un serveur retirait un jour cet
    // en-tête, ses tuiles ne s'afficheraient plus : retirer l'option de SA
    // couche (tuiles de nouveau affichées, mais plus gardées hors-ligne, le
    // cache n'acceptant que les réponses CORS).

    // 1. Couche "Plan" (OpenStreetMap) - Très léger. Adresse sans {s} et pas de
    //    hors-ligne : politique d'usage de ses tuiles (relue le 27/12/2026).
    const planLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
        crossOrigin: true,
        // Le Satellite monte à z20, pas OSM/Voyager (tuiles jusqu'à z19). Sans
        // alignement, ces couches se GRISAIENT dans le contrôle de calques dès qu'on
        // zoomait à z20 (impossible de revenir en OSM/Voyager au zoom de pose d'un
        // point d'accès). Fix : maxNativeZoom=19 (tuiles agrandies au-delà) +
        // maxZoom=20 (couche sélectionnable sur toute la plage). Idem Voyager.
        maxNativeZoom: 19,
        maxZoom: 20
    });

    // 2. Couche "Satellite" (Esri), à la place de Google depuis le 06/12/2026
    //    (décision de Stefan). Les règles de Google ne permettent son satellite
    //    nulle part dans la carte de Heripia : ses tuiles étaient prises sur ses
    //    serveurs sans clé, hors de son offre officielle, et gardées hors-ligne
    //    alors qu'il interdit de stocker son contenu ; son offre officielle (Map
    //    Tiles API) refuse le satellite aux nouveaux projets européens.
    //
    //    Deux couches réunies, comme la vue hybride de Google : les images
    //    (World Imagery, tuiles de 256 px) et les noms par-dessus (style
    //    « arcgis/imagery/labels » du service Static Basemap Tiles). Les tuiles
    //    de noms font 512 px, avec un niveau de moins pour la même zone :
    //    tileSize 512 + zoomOffset -1.
    //
    //    Images jusqu'à z18 sur Djerba, z19 en Wallonie ; plus près, rien
    //    (404 ; le service public d'Esri y met une tuile « Map data not yet
    //    available »), mesuré le 06/12/2026 → maxNativeZoom 18 : de z19 à z20,
    //    les images de z18 sont agrandies.
    //
    //    Clé du compte ArcGIS Location Platform de Stefan (privilèges « Basemap
    //    styles service » et « Static basemap tiles »), adresses autorisées :
    //    heripia.com et localhost:5173. Esri ne les fait respecter que pour les
    //    noms : les images répondent depuis n'importe quel site (vérifié le
    //    06/12/2026). Volontairement en clair, comme CARTO_KEY et pour la même
    //    raison. Créée le 06/12/2026, valable jusqu'au 05/12/2027 : la
    //    renouveler avant (location.arcgis.com → Content), sinon le satellite
    //    reste gris. Gratuit jusqu'à 2 millions de tuiles
    //    par mois (images et noms comptés ensemble), sans carte bancaire :
    //    au-delà, plus de tuiles jusqu'au mois suivant, mais aucune facture.
    //    « Powered by Esri » et les sources sont une condition d'usage : ne pas
    //    les retirer.
    //
    //    Pas gardé hors-ligne : absent du cache du service worker
    //    (vite.config.js). Les conditions d'Esri (E204, lues le 27/12/2026) ne
    //    permettent pas plus que ses en-têtes, un jour. Elles demandent aussi que
    //    nos Conditions d'utilisation engagent les visiteurs (conditions.html).
    const ESRI_KEY = 'AAPTa4in21bQZzeYWlbQ18e2WRQ..m-LDmMgzdgQMlvKGtQaIGxVqQCxvKXvzZYWLg90dnNgjirq8eZkrUF1SKCrVhP4ezkPWue8LEZFuGsJhu05VrdKMM-_NXEhDy0mMB7Ux6LiJVROuHg6IW3qo3ReDb5E6eg0DYhOJt-RDNM9QCFnWNAzNs3pJuVCC5gp2oCewvcyVe0FCKPUWYxVs7Easzh_8Gs0YomkHzmmOQymOtQnNUopRtzB39M5-PeJY2ntu4quBwUsl7aNJBg..AT1_1yexTegG';
    const esriImageryUrl = `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${ESRI_KEY}`;
    const esriImageryLayer = L.tileLayer(esriImageryUrl, {
        maxNativeZoom: 18,
        maxZoom: 20,
        attribution: 'Powered by <a href="https://www.esri.com/">Esri</a><span class="attr-short"> · sources</span><span class="attr-more"> | Sources: Esri, Vantor, Earthstar Geographics, TomTom, Garmin, FAO, NOAA, USGS, &copy; OpenStreetMap contributors, and the GIS User Community</span>',
        crossOrigin: true
    });
    const esriLabelsLayer = L.tileLayer(`https://static-map-tiles-api.arcgis.com/arcgis/rest/services/static-basemap-tiles-service/v1/arcgis/imagery/labels/static/tile/{z}/{y}/{x}?token=${ESRI_KEY}`, {
        tileSize: 512,
        zoomOffset: -1,
        maxZoom: 20,
        zIndex: 2, // au-dessus des images
        // Ses sources sont dans la mention des images, au-dessus : les deux
        // couches vont toujours ensemble, et une seule mention se replie.
        crossOrigin: true
    });
    const satelliteLayer = L.layerGroup([esriImageryLayer, esriLabelsLayer]);

    // 3. Couche "Voyager" (CARTO) — beige clair, lisible pour les marqueurs
    //    ocre du chantier iconification. Devient la couche par défaut (20/05/2026).
    //
    //    Clé API obligatoire depuis 08/2026 : sans elle, CARTO renvoie bien la
    //    tuile (HTTP 200) mais y tamponne « API KEY REQUIRED » en diagonale.
    //    Clé gratuite (pas de compte CARTO, fair use 5 M tuiles/mois). Elle est
    //    volontairement en clair : l'app est 100 % statique, il n'existe aucun
    //    endroit côté serveur où la cacher, et c'est l'usage prévu par CARTO
    //    pour ce cas. Ne pas la réutiliser sur un projet non lié à Heripia.
    //    L'attribution CARTO + OSM ci-dessous est une CONDITION de la gratuité :
    //    ne pas la retirer.
    const CARTO_KEY = 'cb1_27w5_1_b786b64232460ab9f5878690';
    const voyagerUrl = `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png?key=${CARTO_KEY}`;
    const voyagerLayer = L.tileLayer(voyagerUrl, {
        maxNativeZoom: 19, // tuiles Voyager jusqu'à z19, agrandies au-delà (cf. planLayer : évite le grisé à z20)
        maxZoom: 20,
        subdomains: 'abcd',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a><span class="attr-more"> contributors</span> &copy; <a href="https://carto.com/">CARTO</a>',
        crossOrigin: true
    });

    // 4. Couche "Plan (FR)" (OSM France) — même rendu que Plan, mais le style
    //    osmfr privilégie l'étiquette `name:fr` quand elle existe → noms en
    //    français là où OSM les renseigne (utile en Tunisie ex-protectorat, où
    //    le `name` local est en arabe). Tuiles jusqu'à z19 (maxNativeZoom=19,
    //    agrandies au-delà — même garde anti-grisé z20 que Plan/Voyager).
    //    Domaine ajouté à la CSP img-src/connect-src ; pas gardé hors-ligne.
    const planFrLayer = L.tileLayer('https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', {
        maxNativeZoom: 19,
        maxZoom: 20,
        subdomains: 'abc',
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors — rendu <a href="https://www.openstreetmap.fr/">OSM France</a>',
        crossOrigin: true
    });

    // Mention des sources AVANT le premier fond : au changement de fond, Leaflet
    // 1.9 ne retire que la mention des couches ajoutées après elle. Créée après
    // Voyager, la mention de CARTO restait sur tous les fonds (vu le 06/12/2026).
    // Sur le téléphone, une forme courte (`attr-more` caché, `attr-short` montré,
    // style/mobile-map.css), dépliée d'un toucher, et sans « Leaflet », que rien
    // n'exige. Règles relues le 25/12/2026 : OpenStreetMap accepte « ©
    // OpenStreetMap » ; CARTO veut son nom toujours visible ; Esri veut
    // « Powered by Esri » visible et accepte des sources à déplier.
    L.control.attribution({
        position: 'bottomleft',
        ...(isMobileView() ? { prefix: false } : {})
    }).addTo(map);

    // Échelle, en mètres et kilomètres seulement. Sur le téléphone, au-dessus de
    // la mention des sources (en bas, Leaflet empile vers le haut), qu'elle suit
    // partout. Sur PC, dans l'autre coin : à gauche, elle passait sur le panneau
    // des filtres.
    L.control.scale({
        position: isMobileView() ? 'bottomleft' : 'bottomright',
        imperial: false,
        maxWidth: 150
    }).addTo(map);

    // Ajout de la couche par défaut (Voyager — base claire, friendly pour les icônes ocre)
    voyagerLayer.addTo(map);

    // Initialisation du rendu SVG pour les lignes (contourne preferCanvas: true)
    svgRenderer = L.svg({ padding: 0.5 });
    svgRenderer.addTo(map);

    // Création du contrôleur de couches
    const baseMaps = {
        "Voyager": voyagerLayer,
        "Plan": planLayer,
        "Plan (FR)": planFrLayer,
        "Satellite": satelliteLayer
    };

    L.control.layers(baseMaps, null, { position: 'topleft' }).addTo(map);

    // Le téléphone n'a que deux fonds : Plan (Voyager) et Satellite (Esri).
    allBaseLayers = baseMaps;
    phoneBases = {
        plan: { layer: voyagerLayer, url: voyagerUrl },
        satellite: { layer: satelliteLayer, url: esriImageryUrl },
    };

    // Retour du réseau (network-status.js) : une tuile demandée hors-ligne (zone
    // jamais vue) reste grise, Leaflet 1.9 ne redemandant une tuile en erreur
    // qu'au changement de zoom (mesuré le 19/10/2026 : 16 tuiles grises,
    // toujours là au retour du réseau, revenues après un zoom). On recrée les
    // tuiles du fond affiché, seulement s'il en a en erreur : une carte complète
    // n'est pas touchée. Les tuiles gardées reviennent du cache du service
    // worker.
    //
    // Retirer puis remettre le fond, comme le sélecteur de fonds : ses tuiles
    // sont recréées au zoom arrondi. PAS layer.redraw() : Leaflet 1.9.4 y
    // reprend le zoom de la carte sans l'arrondir, et Heripia zoome par pas de
    // 0,1 (zoomSnap) → adresses de tuiles invalides, « …/13.600000000000001/… »
    // (mesuré le 20/10/2026).
    onNetworkBack(() => {
        Object.values(baseMaps).forEach((layer) => {
            if (!map.hasLayer(layer) || !hasBrokenTiles(layer)) return;
            map.removeLayer(layer);
            layer.addTo(map);
        });
    });

    // --- BOUTON DE RÉINITIALISATION DE LA VUE ---
    const ResetViewControl = L.Control.extend({
        options: {
            position: 'topleft'
        },
        onAdd: function(mapInstance) {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
            const link = L.DomUtil.create('a', 'leaflet-control-custom', container);
            link.href = '#';
            link.title = "Recentrer la vue";
            link.role = "button";
            link.setAttribute('aria-label', 'Recentrer la vue');
            // Style hérité de leaflet-controls.css (raft doux).
            link.innerHTML = `<i data-lucide="rotate-ccw"></i>`;

            link.onclick = function(e) {
                e.preventDefault();
                fitMapToContent(); // Revient au cadre des lieux de la destination
            };

            return container;
        }
    });

    map.addControl(new ResetViewControl());

    // --- BOUTON LÉGENDE (déplacé depuis la topbar — PR harmonisation PC) ---
    // Bouton CARRÉ de la pile, icône seule + info-bulle « Légende » (retour du
    // 11/11/2026 : le bouton libellé du 11/10 débordait sur le panneau Filtres
    // ouvert et jurait avec la pile ; la légende se trouve en toutes lettres
    // dans « Que faire ? »). aria-expanded suit la légende (info-popover.js).
    const LegendControl = L.Control.extend({
        options: { position: 'topleft' },
        onAdd: function() {
            const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
            const link = L.DomUtil.create('a', 'leaflet-control-custom', container);
            link.href = '#';
            link.id = 'leaflet-btn-legend';
            link.title = 'Légende';
            link.setAttribute('aria-label', 'Légende');
            link.role = 'button';
            link.setAttribute('aria-haspopup', 'dialog');
            link.setAttribute('aria-expanded', 'false');
            link.innerHTML = '<i data-lucide="book-open"></i>';
            L.DomEvent.disableClickPropagation(container);
            link.onclick = function(e) {
                e.preventDefault();
                showInfoPopover();
            };
            return container;
        }
    });
    map.addControl(new LegendControl());

    // --- BOUTON PLEIN ÉCRAN (bas de la pile) ---
    // Handoff Claude Design « écran bas » (12/11/2026) : quitte le menu Outils.
    // C'est un réglage de la vue, et le plus gros gain de hauteur sur un petit
    // portable. PC seulement (la PWA mobile est déjà plein écran).
    if (!isMobileView() && isFullscreenSupported()) {
        const FullscreenControl = L.Control.extend({
            options: { position: 'topleft' },
            onAdd: function() {
                const container = L.DomUtil.create('div', 'leaflet-bar leaflet-control');
                const link = L.DomUtil.create('a', 'leaflet-control-custom', container);
                link.href = '#';
                link.id = 'leaflet-btn-fullscreen';
                link.role = 'button';
                L.DomEvent.disableClickPropagation(container);
                bindFullscreenButton(link); // icône, info-bulle, aria-pressed
                return container;
            }
        });
        map.addControl(new FullscreenControl());
    }

    // Initialisation des icônes après ajout
    createIcons({ icons: appIcons });

    initMapListeners();
    initResizeObserver(); // Activation de l'observateur de redimensionnement

    // invalidateSize seul (pas de re-cadrage ici) : on synchronise les
    // dimensions internes Leaflet avec le DOM stabilisé du 1er frame. Le cadrage
    // est fait une seule fois, à la création de la carte (initialFrame), pour
    // éviter un saut entre deux positions.
    requestAnimationFrame(() => {
        if (map) map.invalidateSize();
    });
}

/**
 * Initialise le ResizeObserver pour adapter la carte automatiquement
 */
function initResizeObserver() {
    if (!map) return;

    // Utilisation d'un debounce via requestAnimationFrame pour fluidité
    let resizeRequest;

    mapResizeObserver = new ResizeObserver(() => {
        if (resizeRequest) return;

        resizeRequest = requestAnimationFrame(() => {
            if (map) {
                map.invalidateSize();
            }
            resizeRequest = null;
        });
    });

    const mapContainer = map.getContainer();
    if (mapContainer) {
        mapResizeObserver.observe(mapContainer);
    }
}

/**
 * Initialise les écouteurs d'événements pour la carte
 */
export function initMapListeners() {

    // --- SAUVEGARDE POSITION CARTE (SUPPRIMÉE) ---
    // On ne sauvegarde plus la vue pour garantir une initialisation propre à chaque démarrage.

    eventBus.on('map:close-popup', () => { if (map) map.closePopup(); });
    eventBus.on('map:clear-highlights', () => clearMarkerHighlights());
    eventBus.on('map:start-marker-drag', ({ poiId, onDrag, onEnd }) => startMarkerDrag(poiId, onDrag, onEnd));
    eventBus.on('map:fit-bounds-to-points', ({ points, options }) => {
        if (!map || !points || points.length === 0) return;
        map.flyToBounds(L.latLngBounds(points), options);
    });
    // Deep-link ?poi= (pages SEO statiques) : centre la carte sur le lieu et
    // le met en valeur — même geste que la sélection d'un résultat de recherche
    // (searchManager.js), exposé en événement car main.js ne doit pas importer
    // la carte directement.
    eventBus.on('map:focus-poi', ({ poiId, zoom }) => focusPlace(poiId, zoom));

    window.addEventListener('circuit:updated', (e) => {
        // Signal SANS données (simple « rafraîchir le panneau ») : rien à
        // dessiner ici. Avant ce garde, la déstructuration de `e.detail` (null)
        // levait une TypeError (depuis #785, alors émis par l'ancien mode
        // « Éditer l'itinéraire »).
        if (!e.detail) return;
        const { points, activeId } = e.detail;

        // 1. On nettoie tout
        clearMapLines();

        if (points.length < 2) return;

        // 2. On récupère les infos fraîches depuis le state (Locaux OU Officiels)
        const activeCircuit = findCircuitById(activeId);

        const isCompleted = isCircuitCompleted(activeCircuit);

        // 3. Choix du tracé (Réel prioritaire sur Vol d'oiseau).
        // Routing in-app (05/06/2026) : éditer ne jette plus le tracé. On affiche
        // donc le tracé réel même en édition, SAUF s'il est PÉRIMÉ (la séquence de
        // POIs a changé depuis qu'il a été posé → on retombe sur le vol d'oiseau
        // pour signaler qu'il faut re-tracer). Avant : `!state.editingMode`.
        if (activeCircuit?.realTrack && !isRouteStale(points)) {
            drawLineOnMap(activeCircuit.realTrack, true, isCompleted);
        } else if (state.routePreview && routePreview(points)) {
            drawRoutePreview(routePreview(points));
        } else {
            const coords = points.map(f => [
                f.geometry.coordinates[1],
                f.geometry.coordinates[0]
            ]);
            drawLineOnMap(coords, false, isCompleted);
        }
    });
}

// Marker carte HW : icône SVG ocre 44 px, halo blanc CSS pour la lisibilité
// sur le fond Voyager. Accepte une feature pour faire le lookup sous-type
// (un marabout fortifié, une mosquée à minaret…). Fallback compat : un
// string (category) est aussi accepté pour les rares appelants legacy.
//
// PR 3/5 chantier point d'accès v2 : ajout d'une pastille ambre .hw-poi-flagdot
// sur le marqueur si le POI a `accessPointStatus='failed'` (Overpass échoué à
// la création) ET qu'on est admin. Visuel discret qui repère « ce POI attend
// son drapeau » directement sur la carte normale, en complément de la passe
// globale qui les liste.
export function createHistoryWalkIcon(featureOrCategory) {
    const iconHtml = typeof featureOrCategory === 'string'
        ? getIconHtml(featureOrCategory)
        : getIconForFeature(featureOrCategory);

    // Pastille « non-évalué » : admin uniquement, et seulement si la feature
    // porte effectivement le status 'failed' (lookup userData prioritaire).
    let flagDotHtml = '';
    if (state.isAdmin && typeof featureOrCategory !== 'string') {
        const f = featureOrCategory;
        const status = f?.properties?.userData?.accessPointStatus
                    ?? f?.properties?.accessPointStatus;
        if (status === 'failed') {
            flagDotHtml = '<span class="hw-poi-flagdot" title="Drapeau d\'accès à reprendre"></span>';
        }
        // Réunif C1b : badge « à curer » sur un candidat Scout (admin uniquement).
        // isCandidate (overlay) → le badge disparaît après curation, même pour un
        // candidat porté par une feature de base (userData.candidate=false).
        if (isCandidate(f)) {
            flagDotHtml += '<span class="hw-poi-canddot" title="Lieu à valider (Scout)"></span>';
        }
    }

    return L.divIcon({
        html: `<div class="hw-icon-wrapper">${iconHtml}${flagDotHtml}</div>`,
        className: 'hw-icon',
        iconSize: [44, 44],
        iconAnchor: [22, 44],
        popupAnchor: [0, -44]
    });
}

export function handleMarkerClick(feature) {
    // Si ce marqueur est en cours de déplacement (via le bouton "Déplacer"), on ignore le clic
    // Cela évite d'ajouter le point au circuit alors qu'on veut juste valider sa position
    if (state.draggingMarkerId === getPoiId(feature)) return;

    // Panneau « Itinéraire » ouvert : la carte sert à poser des points de
    // passage : on ignore le clic POI, sauf si « Ajouter un lieu » y est actif.
    if (state.routePanelOpen && !state.routeAddPlace) return;

    clearMarkerHighlights();

    // On ajoute au circuit UNIQUEMENT si :
    //  - Mode création actif ET
    //  - On est réellement en train d'éditer (brouillon OU admin en mode édition).
    // Refactor PR2 (15/05/2026) : drapeau renommé en isCircuitCreationMode. La
    // nuance du mode édition reste utile pour distinguer création vierge / édition
    // admin d'un officiel — `convertToDraft` ne met pas (encore) le flag de
    // création quand l'admin clique « Modifier ».
    // (isPickingPlaces, cluster-fan.js : les ronds suivent la même règle.)
    if (isPickingPlaces()) {
        // --- MODE SELECTION (ON) ---
        // On délègue toute la logique (ajout, bouclage, limitation) à addPoiToCircuit
        addPoiToCircuit(feature);
    } else {
        // --- MODE CONSULTATION (OFF) ou consultation d'un circuit chargé ---
        const globalIndex = state.loadedFeatures.findIndex(f => f.properties.HW_ID === feature.properties.HW_ID);
        const coords = feature.geometry.coordinates;
        map.flyTo([coords[1], coords[0]], Math.max(map.getZoom(), 16), { animate: true, duration: 0.6 });
        openDetailsPanel(globalIndex, null);
    }
}

// --- LE NOUVEAU PEINTRE ---
let currentDrawnLine = null; 

// Le lieu cherché que les filtres cachent : son repère, le temps de le regarder.
let _lonePin = null;
// Le lieu cherché, mis en valeur aussi quand il sort d'un rond en arrivant dessus.
let _focused = null;
const highlight = ({ target }) => target.getElement()?.classList.add('marker-highlight');

/** Amène la carte sur un lieu et le met en valeur, même caché par les filtres. */
export function focusPlace(poiId, zoom = 16) {
    if (!map || !state.geojsonLayer) return;
    clearMarkerHighlights();
    let found = false;
    state.geojsonLayer.eachLayer(layer => {
        if (!layer.feature || getPoiId(layer.feature) !== poiId) return;
        found = true;
        _focused = layer.on('add', highlight);
        highlight({ target: layer });
        map.flyTo(layer.getLatLng(), zoom);
    });
    if (found) return;
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    const [lng, lat] = feature?.geometry?.coordinates || [];
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
    _lonePin = L.marker([lat, lng], { icon: createHistoryWalkIcon(feature), title: getPatrimonialName(feature) })
        .on('click', () => handleMarkerClick(feature))
        .addTo(map);
    _lonePin.getElement()?.classList.add('marker-highlight');
    map.flyTo([lat, lng], zoom);
}

export function clearMarkerHighlights() {
    _focused?.off('add', highlight);
    _focused = null;
    _lonePin?.remove();
    _lonePin = null;
    if (state.geojsonLayer) {
        state.geojsonLayer.eachLayer(layer => {
            if (layer.getElement()) {
                layer.getElement().classList.remove('marker-highlight');
            }
        });
    }
}

// Tracé PÉRIMÉ : un realTrack existe mais la séquence de POIs (ordonnée) a changé
// depuis qu'il a été posé (state.routeBasisKey, posé au Tracer / à l'entrée en
// édition). Le tracé provisoire (route-follow.js) le remplace, ou à défaut le vol
// d'oiseau. routeBasisKey null ⇒ jamais périmé.
function isRouteStale(features) {
    if (state.routeBasisKey == null) return false;
    const key = (features || []).map(getPoiId).join('|');
    return key !== state.routeBasisKey;
}

// Renderer SVG des tracés : la carte est en preferCanvas, et un tracé dessiné en
// canvas ignore sa classe CSS (couleur, pointillé). Tout tracé stylé en CSS
// doit passer par lui.
export function trackRenderer() {
    return svgRenderer;
}

export function clearMapLines() {
    if (currentDrawnLine) {
        currentDrawnLine.remove();
        currentDrawnLine = null;
    }

    if (state.orthodromicPolyline) {
        state.orthodromicPolyline.remove();
        setOrthodromicPolyline(null);
    }

    if (state.realTrackPolyline) {
        state.realTrackPolyline.remove();
        setRealTrackPolyline(null);
    }
}

export function drawLineOnMap(coordinates, isRealTrack = false, isCompleted = false) {
    clearMapLines();
    if (state.routePanelOpen) return; // le panneau « Itinéraire » dessine ses variantes

    let className = 'circuit-polyline'; // Default (Bird flight - Red)

    if (isRealTrack) {
        if (isCompleted) {
            className = 'real-track-polyline-done'; // Real Done (Green)
        } else {
            className = 'real-track-polyline'; // Real Not Done (Blue)
        }
    }

    const polyline = L.polyline(coordinates, {
        className: className,
        interactive: false,
        renderer: svgRenderer
    }).addTo(map);

    currentDrawnLine = polyline;
    
    if (isRealTrack) {
        setRealTrackPolyline(polyline);
        eventBus.emit('circuit:realtrack-drawn', polyline); // types de voie (création)
    } else {
        setOrthodromicPolyline(polyline);
    }
}

// Tracé provisoire : une seule ligne en plusieurs morceaux. Les passages en ligne
// droite (en cours de calcul, sans chemin) sont à route-fail-overlay.js.
function drawRoutePreview(preview) {
    if (state.routePanelOpen) return;
    const parts = preview.segments.filter(s => s.ok).map(s => s.coords);
    if (parts.length === 0) return;
    setRealTrackPolyline(L.polyline(parts, { className: 'real-track-polyline', interactive: false, renderer: svgRenderer }).addTo(map));
    eventBus.emit('circuit:realtrack-drawn', state.realTrackPolyline); // types de voie
}

export function updatePolylines() {
    if (state.orthodromicPolyline) state.orthodromicPolyline.remove();
    if (state.realTrackPolyline) state.realTrackPolyline.remove();

    if (state.routePanelOpen) return; // le panneau « Itinéraire » dessine ses variantes
    if (!state.currentCircuit || state.currentCircuit.length < 2) return;

    // Récupération du circuit (Local ou Officiel)
    const activeCircuitData = getActiveCircuit();

    const isCompleted = isCircuitCompleted(activeCircuitData);

    if (activeCircuitData && activeCircuitData.realTrack && !isRouteStale(state.currentCircuit)) {
        const className = isCompleted ? 'real-track-polyline-done' : 'real-track-polyline';
        setRealTrackPolyline(L.polyline(activeCircuitData.realTrack, {
            className: className,
            renderer: svgRenderer
        }).addTo(map));
        eventBus.emit('circuit:realtrack-drawn', state.realTrackPolyline); // types de voie (création)
    }
    else if (state.routePreview && routePreview()) {
        drawRoutePreview(routePreview());
    }
    else {
        const latLngs = state.currentCircuit.map(feature => {
            const [lon, lat] = feature.geometry.coordinates;
            return [lat, lon];
        });
        setOrthodromicPolyline(L.polyline(latLngs, {
            className: 'circuit-polyline',
            renderer: svgRenderer
        }).addTo(map));
    }
}

// --- CALQUES DE RÉFÉRENCE (PR3, plusieurs depuis le 17/11/2026) ---
// Traces importées (Wikiloc…) affichées en fond comme GUIDES VISUELS. N'entrent
// PAS dans le tracé du circuit (purement décoratif, en session). Tireté d'une
// couleur par calque (.route-reference-layer--N), non interactif, sous les
// marqueurs.
const referenceLayerPolylines = new Map(); // id → L.polyline

/** Redessine les calques visibles : [{ id, latlngs, color }]. */
export function drawReferenceLayers(layers) {
    referenceLayerPolylines.forEach(p => p.remove());
    referenceLayerPolylines.clear();
    if (!map) return;
    (layers || []).forEach(l => {
        if (!Array.isArray(l.latlngs) || l.latlngs.length < 2) return;
        referenceLayerPolylines.set(l.id, L.polyline(l.latlngs, {
            className: `route-reference-layer route-reference-layer--${l.color}`,
            interactive: false,
            renderer: svgRenderer,
        }).addTo(map));
    });
}

// Cadre la carte sur un calque (après import) pour qu'on le voie tout de suite.
export function fitReferenceLayer(id) {
    const line = referenceLayerPolylines.get(id);
    if (line && map) map.fitBounds(line.getBounds(), { padding: [50, 50] });
}

// --- LE PEINTRE DE POINTS (Reçoit les données déjà filtrées) ---
// PC seulement. Sur mobile, la carte du téléphone (mobile-map.js) pose ses
// propres marqueurs : ses pastilles, les étapes d'un circuit.
// Peindre ici toute la destination par-dessus (enregistrement d'une fiche,
// 05/11/2026, Charleroi) laissait des icônes jamais mises à jour : lieu en
// double après « Capturer position », et un clic qui ouvrait la fiche
// complète cachée derrière la carte au lieu de l'aperçu du suivi.
export function refreshMapMarkers(visibleFeatures) {
    if (!map || isMobileView()) return;

    if (!state.geojsonLayer) {
        // Clustering progressif : Leaflet regroupe les marqueurs dont la distance
        // est inférieure à maxClusterRadius pixels. Plus on zoome, plus la
        // distance pixel entre POIs augmente, donc les clusters se défont
        // naturellement. Pas de seuil binaire = transition douce.
        // Au max zoom, spiderfyOnMaxZoom permet d'éclater en spirale les POIs
        // qui restent superposés (cas Houmt Souk : 23 mosquées sur ~50m).
        // Toutes les icônes POI sont désormais des SVG inline (poi-icons.js),
        // donc pas besoin de re-déclencher createIcons sur l'animation des
        // clusters — les icônes apparaissent immédiatement dans le DOM.
        // Pendant la création d'un circuit, les petits ronds s'ouvrent sur place
        // (cluster-fan.js).
        setGeojsonLayer(bindClusterFan(L.markerClusterGroup({
            spiderfyOnMaxZoom: true,
            showCoverageOnHover: false,
            chunkedLoading: true,
            maxClusterRadius: 50,
            spiderLegPolylineOptions: { weight: 2, color: '#222', opacity: 0.65 },
        })).addTo(map));
    } else {
        state.geojsonLayer.clearLayers();
    }
    _lonePin?.remove(); // les filtres ont changé : le lieu y est, ou plus
    _lonePin = null;

    if (visibleFeatures.length === 0) return;

    const tempLayer = L.geoJSON(visibleFeatures, {
        pointToLayer: (feature, latlng) => {
            // On passe la feature à createHistoryWalkIcon pour qu'elle puisse
            // résoudre catégorie + sous-type (lookup hiérarchique poi-icons.js)
            // et tirer l'icône la plus spécifique (ex: Mosquée à minaret).
            const icon = createHistoryWalkIcon(feature);

            // Suppression volontaire des décorations marker-vip/-visited/-planned
            // (audit Stefan #5) : redondantes avec les filtres "Mon parcours",
            // "Officiel", "Incontournable" qui contrôlent déjà l'affichage des POIs.
            // Garde le marqueur en marker-highlight (utilisé par la recherche topbar
            // pour mettre en évidence un POI ciblé).

            const marker = L.marker(latlng, {
                icon: icon,
                title: getPatrimonialName(feature) // Tooltip natif au survol (suit la langue des noms)
            });
            
            marker.on('click', (e) => {
                L.DomEvent.stop(e); 
                handleMarkerClick(feature); 
            });
            return marker;
        }
    });
    
    // Ajout EN MASSE (P3) : addLayers (pluriel) active le chunkedLoading de
    // markercluster. L'ancien addLayer un-par-un dans la boucle le neutralisait
    // → chemin le plus lent à chaque filtre. Invisible à 294 POI, coûteux à 1000.
    const markers = [];
    tempLayer.eachLayer(layer => markers.push(layer));
    state.geojsonLayer.addLayers(markers);

    // La zone se cadre quand on la choisit ou qu'on l'élargit, pas à chaque
    // passage des filtres : une fiche enregistrée ne déplace plus la carte.
    const zoneKey = state.activeFilters.zone ? `${state.activeFilters.zone}|${getZoneAroundKm()}` : null;
    if (zoneKey !== framedZone && (!zoneKey || frameZone())) framedZone = zoneKey;

    createIcons({ icons: appIcons });
}

// --- NOUVEAU : AUTO-CENTRAGE INTELLIGENT (FITBOUNDS) ---
export function startMarkerDrag(poiId, onDrag, onEnd) {
    if (!state.geojsonLayer) return false;

    let targetLayer = null;
    state.geojsonLayer.eachLayer(layer => {
        if (getPoiId(layer.feature) === poiId) targetLayer = layer;
    });

    if (!targetLayer) {
        showToast("Marqueur introuvable sur la carte.", "error");
        return false;
    }

    if (targetLayer.dragging) {
        setDraggingMarkerId(poiId);
        targetLayer.dragging.enable();
        targetLayer.setOpacity(0.7);
        showToast("Mode déplacement activé. Glissez le marqueur !", "info");

        const originalLatLng = targetLayer.getLatLng();

        const dragHandler = (e) => {
            const { lat, lng } = e.target.getLatLng();
            if (onDrag) onDrag(lat, lng);
        };

        const endHandler = (e) => {
            const { lat, lng } = e.target.getLatLng();

            // Cleanup
            targetLayer.dragging.disable();
            targetLayer.setOpacity(1);
            targetLayer.off('drag', dragHandler);
            targetLayer.off('dragend', endHandler);
            setDraggingMarkerId(null);

            if (onEnd) {
                // Pass new coords + Revert function
                onEnd(lat, lng, () => {
                    targetLayer.setLatLng(originalLatLng);
                });
            }
        };

        targetLayer.on('drag', dragHandler);
        targetLayer.on('dragend', endHandler);
        return true;
    }
    return false;
}

// Montre un cadre [[sud, ouest], [nord, est]], avec 20 px d'air sur chaque bord.
// maxZoom 16 : le cadre d'une destination d'un seul lieu n'est qu'un point, la
// carte ne colle pas au zoom maximum.
function fitFrame(frame, options = {}) {
    const size = map.getSize();
    if (!size.x || !size.y) return; // conteneur pas encore mesuré : la vue reste celle de départ
    map.fitBounds(frame, {
        paddingTopLeft: [20, 20],
        paddingBottomRight: [rightSidebarOverlap() + 20, 20],
        maxZoom: 16,
        ...options
    });
}

// Largeur de carte cachée par la sidebar droite. Aujourd'hui la carte s'arrête à
// son bord (mesuré le 06/12/2026 en 1500 px : carte 0-1050, sidebar 1050-1500),
// donc 0. Avant, on ajoutait toute sa largeur au bord droit, comme si elle
// couvrait la carte : « Recentrer la vue » décalait le cadre vers la gauche.
function rightSidebarOverlap() {
    const sidebar = document.getElementById('right-sidebar');
    if (!sidebar?.offsetWidth) return 0;
    const mapRight = map.getContainer().getBoundingClientRect().right;
    return Math.max(0, Math.round(mapRight - sidebar.getBoundingClientRect().left));
}

let framedZone = null; // la zone (et son « autour ») déjà cadrée

// Filtre Zone actif : cadre ses lieux. false s'il n'y a rien à cadrer.
function frameZone() {
    if (!state.activeFilters.zone || !state.geojsonLayer?.getLayers().length) return false;
    const bounds = state.geojsonLayer.getBounds();
    if (!bounds.isValid()) return false;
    // À gauche : le panneau Filtres, s'il est ouvert. En haut : la bande
    // « Filtres actifs », et la hauteur d'un repère dessous.
    const panel = document.querySelector('#hw-filter-panel.is-open');
    const left = panel ? panel.offsetLeft + panel.offsetWidth + 40 : 80;
    map.flyToBounds(bounds, { paddingTopLeft: [left, 120], paddingBottomRight: [60, 40], maxZoom: 16 });
    return true;
}

// « Recentrer la vue » : la zone filtrée, s'il y en a une. Sinon (et démarrage
// sans lieux ni startView) : le cadre des lieux
// de la destination (destination-frame.js) ; à défaut, pour une destination
// encore vide, le cadre enregistré dans destinations.json.
export function fitMapToContent() {
    if (!map || frameZone()) return;
    const config = state.currentMapId && state.destinations?.maps?.[state.currentMapId];
    const frame = currentDestinationFrame() || config?.bounds;
    if (frame) fitFrame(frame);
}

// --- FONDS DE LA CARTE DU TÉLÉPHONE (nouvelle carte, mobile-map.js) ---
// Deux fonds sur le téléphone (décision du 06/12/2026) : Plan (Voyager) et
// Satellite (Esri). Le sélecteur du PC suit ces changements de lui-même, et la
// mention des sources aussi (contrôle posé avant les fonds, cf. initMap).

/** Fond affiché : 'satellite', ou 'plan' (Voyager, et les autres fonds du PC). */
export function getBaseLayerName() {
    return map && phoneBases && map.hasLayer(phoneBases.satellite.layer) ? 'satellite' : 'plan';
}

/** Affiche le fond 'plan' ou 'satellite', à la place de celui qui l'était. */
export function setBaseLayer(name) {
    const target = phoneBases?.[name]?.layer;
    if (!map || !target || map.hasLayer(target)) return;
    Object.values(allBaseLayers).forEach((layer) => {
        if (map.hasLayer(layer)) map.removeLayer(layer);
    });
    target.addTo(map);
}

/**
 * Adresse de la tuile du fond 'plan' ou 'satellite' qui contient `latlng` au
 * zoom donné : la vignette du bouton des fonds montre l'autre fond, au même
 * endroit (maquette, planches 10a et 10b).
 * @returns {string} '' avant la création de la carte
 */
export function baseLayerThumbUrl(name, latlng, zoom) {
    const base = phoneBases?.[name];
    if (!map || !base) return '';
    const z = Math.max(1, Math.min(18, Math.round(zoom)));
    const tile = map.project(latlng, z).divideBy(256).floor();
    return L.Util.template(base.url, { s: 'a', r: L.Browser.retina ? '@2x' : '', x: tile.x, y: tile.y, z });
}
