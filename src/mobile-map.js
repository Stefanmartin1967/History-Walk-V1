// mobile-map.js — la carte du téléphone, l'écran d'ouverture de Heripia.
//
// Chantier « carte du téléphone » : note de conception
// (C:\Heripia\Documentation\Carte mobile - note de conception.md), § 3 pour les
// décisions, § 11 pour le découpage en PR. PR 1, le socle (plan validé par
// Stefan le 06/12/2026 : « Oui, on part ») :
//   - un écran neuf, ouvert par « Nouvelle carte (essai) » dans les Outils admin
//     du Menu : un visiteur ne le voit pas. Il deviendra l'écran d'ouverture de
//     Heripia à la PR 8 ;
//   - la carte de la destination, cadrée sur ses lieux (destination-frame.js),
//     au-dessus du dock ;
//   - les lieux de la carte du PC, avec ses filtres (getFilteredFeatures),
//     regroupés en pastilles comme sur PC (rayon de 50 px), au dessin de la
//     maquette ;
//   - le bouton Plan / Satellite, en haut à droite, sous la recherche ;
//   - l'icône de position et ses trois états : éteinte, pleine (la carte suit la
//     position), en contour (carte libre, après un geste). L'état reste tant que
//     Heripia reste ouvert. Loin des lieux, la carte reste sur la destination ;
//   - le dock à quatre boutons, avec leurs mots : Carte (cet écran), Filtre
//     (la fenêtre « Filtres » depuis la PR 7), Ajout et Menu, ceux
//     d'aujourd'hui, qui quittent la carte ;
//   - un lieu touché ouvre l'aperçu d'aujourd'hui (place-sheet.js). « Fiche »
//     ouvre la fiche ; le Back depuis la fiche rend la carte où on l'a laissée.
// PR 2, la recherche (plan validé par Stefan le 07/12/2026 : « Oui, on part ») :
//   - la barre en haut de la carte et son volet (map-search.js). Un lieu choisi
//     s'affiche sur la carte, centré, avec son aperçu, et le Back rend la liste
//     des résultats ; une catégorie choisie pose le filtre « catégories » du PC,
//     que la bande « Filtres actifs » montre sous la recherche, avec un point sur
//     le bouton Filtre ; un circuit choisi ouvre sa page d'aujourd'hui jusqu'à
//     la PR 4, et le Back depuis elle rouvre la carte.
// PR 3, le tiroir de circuits et les drapeaux de départ (plan validé par
// Stefan le 07/12/2026 : « Oui, on part ») :
//   - un drapeau au départ de chaque circuit (circuit-starts.js), regroupés
//     comme les pastilles ; ils suivent les filtres des circuits, pas ceux des
//     lieux ; un drapeau touché ouvre son circuit ;
//   - le tiroir (circuit-drawer.js), à mi-hauteur à l'ouverture, la carte
//     cadrant les lieux au-dessus de lui. Il liste les circuits qui ont au
//     moins un lieu dans la partie de la carte qu'on voit, entre la recherche
//     et lui, et suit la carte quand elle bouge ; remonté, il garde ceux de la
//     carte telle qu'on l'a laissée. Ses filtres sont ceux de « Mes Circuits »
//     (circuit-filters.js). L'aperçu d'un lieu prend sa place ; la recherche
//     ouverte le cache ; l'icône de position et la mention des sources restent
//     au-dessus de lui ;
//   - un circuit touché, dans le tiroir ou sur un drapeau, ouvre son écran
//     (PR 4).
// PR 4, l'écran d'un circuit (plan validé par Stefan le 07/12/2026 : « Oui, on
// part ») :
//   - un drapeau, une carte du tiroir, un circuit de la recherche ou, pour
//     l'admin, le lien d'un circuit partagé ouvrent l'écran du circuit sur la
//     carte, sans la quitter (circuit-screen.js) : son tracé, ses lieux
//     numérotés et son départ, cadrés au-dessus de son tiroir ; « ‹ Carte » à
//     la place de la recherche. Les autres lieux et les drapeaux des autres
//     circuits se cachent ;
//   - un lieu du circuit touché, sur la carte ou dans les étapes : son aperçu,
//     avec « ÉTAPE 3 / 9 », à la place du tiroir ;
//   - « Suivre ce circuit » lance le suivi (PR 5) ;
//   - le retour (« ‹ Carte », ou le Back) rend la carte et
//     le tiroir des circuits comme on les avait laissés, ou la liste des
//     résultats pour un circuit choisi dans la recherche ; le circuit se ferme.
// PR 5, le suivi sur la même carte (plan validé par Stefan le 07/12/2026 :
// « Oui, on part ») :
//   - « Suivre ce circuit » ne quitte pas la carte : le tiroir, « ‹ Carte », le
//     bouton des fonds et le dock s'effacent ; l'écran du suivi d'aujourd'hui
//     prend le haut (follow-screen.js) ; à droite, le zoom, « Nouveau lieu » et
//     l'icône de position, qui ne coupe jamais la position pendant le suivi ;
//   - avant le tracé, la carte garde en vue la position et le départ, qu'un
//     pointillé relie ; le tableau vise le départ (walk-progress.js,
//     guideToStart). Sur le tracé, la carte suit la position ;
//   - les lieux restent numérotés, comme sur l'écran du circuit ;
//   - « Fiche » ne coupe pas le suivi : au retour, il reprend, la carte où on
//     l'a laissée, le tableau où il en était ;
//   - la croix, ou le Back, arrêtent le suivi : l'écran du circuit revient tel
//     qu'on l'a laissé, la carte reste où elle est, et la position s'éteint,
//     sauf si on l'avait allumée avant.
// PR 7, la fenêtre « Filtres » (plan validé par Stefan le 07/12/2026 : « Oui,
// on part ») :
//   - « Filtre » du dock ouvre la fenêtre (map-filters.js) sur l'onglet Lieux,
//     le bouton des filtres du tiroir remonté sur l'onglet Circuits ;
//   - la carte suit tout de suite ; un circuit ouvert, ou suivi, garde tous ses
//     lieux (son propre calque) ; les drapeaux suivent les filtres des circuits ;
//   - la zone est commune aux lieux et aux circuits : la changer, d'un côté ou
//     de l'autre, passe par applyFilters ;
//   - le point sur « Filtre » : un filtre actif, des lieux ou des circuits.
// PR 8a, la bascule (plan validé par Stefan le 08/12/2026 : « Oui, on part ») :
//   - la carte s'ouvre pour tous au démarrage, à la place de « Mes Circuits » ;
//     son entrée (#carte) remplace celle du démarrage : sur la carte, sans rien
//     d'ouvert, le Back quitte Heripia ;
//   - le lien d'un circuit et le QR ouvrent l'écran du circuit, pour tous ; le
//     lien d'un lieu (les pages faites pour Google) ouvre la carte centrée sur
//     lui, avec son aperçu ;
//   - « Ajout » ouvre « Nouveau lieu » sans quitter la carte ; le lieu créé
//     ouvre sa fiche, que le Back referme sur la carte ;
//   - le Menu se pose sur la carte, comme la fiche : la carte se ferme dessous
//     et le Back, ou « Carte » de son dock, la rendent comme on l'a laissée
//     (goHomeMap).
// « Mon circuit » (24/12/2026 ; compose-draft.js, compose-drawer.js) : on
// prépare un circuit sur la carte, quand on le décide : « Créer », dans le dock
// (revu avec Stefan le 25/12). Son tiroir prend la place de celui des circuits ;
// sa croix le met en pause et rend la carte telle quelle, « Reprendre » y
// revient. Les lieux choisis sont numérotés et reliés ; les drapeaux de départ
// attendent. Un lieu ajouté, son aperçu laisse la place au tiroir. Ses
// étapes à mi-hauteur puis remontées ont chacune leur entrée (#mon-circuit,
// #mon-circuit-etapes), sur #carte : le Back redescend d'un cran, et ne perd
// jamais le circuit. « Tracer » (compose-trace.js) montre le tracé à la place
// des étapes (#mon-trace, sur #mon-circuit) ; enregistré, le circuit s'ouvre.
// Historique : [#carte, #recherche?, #sheet?] ou [#carte, #sheet?] ou
// [#carte, #liste?]. La fiche (#p) et le Menu (#actions) s'empilent sur le
// niveau où l'on est. Ouvrir la recherche remplace l'entrée de l'aperçu,
// pour que la pile garde cette forme ; le tiroir remonté a sa propre entrée
// (#liste). La fenêtre « Filtres » pose la sienne (#filtres) sur le niveau
// où on l'ouvre. L'écran d'un
// circuit s'empile sur #carte, #liste ou #recherche, ou remplace #sheet :
// [.., #circuit, #circuit-fiche?, #sheet?] (#circuit-fiche : son tiroir
// remonté). Le suivi s'empile sur l'écran du circuit :
// [.., #circuit, #circuit-fiche?, #suivi, #sheet?].
//
// La carte Leaflet de map.js (#map), révélée en plein écran par la classe
// body.mmap-active (style/mobile-map.css).

import L from 'leaflet';
import {
    map, initMap, createHistoryWalkIcon,
    setBaseLayer, getBaseLayerName, baseLayerThumbUrl,
    trackRenderer,
} from './map.js';
import { state, getActiveDestinationName, setActiveFilters, MAX_CIRCUIT_POINTS } from './state.js';
import { eventBus } from './events.js';
import { getFilteredFeatures, getPatrimonialName, applyFilters } from './data.js';
import { openDetailsPanel } from './ui-details.js';
import { createIcons, appIcons } from './lucide-icons.js';
import {
    escapeHtml, getPoiId, calculateDistance, getAccessPoint, getZoneFromCoords, getOrthodromicDistance,
} from './utils.js';
import { getAppState, saveAppState } from './database.js';
import { pushMobileLevel, replaceMobileLevel, setCurrentView, setFollowActive } from './mobile-state.js';
import { showToast } from './toast.js';
import { openPlaceSheet, closePlaceSheet, isPlaceSheetOpen, distanceLead } from './place-sheet.js';
import { followPlace } from './tts.js';
import { gpsPuckIcon, setPuckWay } from './gps-puck.js';
import { askCompass, createCompass, createMotion } from './compass.js';
import { getIconHtml } from './poi-icons.js';
import { getActiveFilters, removeActiveFilter, resetAll } from './filter-panel.js';
import {
    mountMapSearch, unmountMapSearch, showSearchPane, hideSearchPane, resetSearch, refreshSearch,
} from './map-search.js';
import {
    currentDestinationFrame, currentDestinationPlaces, distanceToFrame, nearestPlaceDistance,
} from './destination-frame.js';
import {
    isGeoBlocked, geoErrorTexts, openGeoPermissionHelp, onGeoPermissionGranted, inAppGeoSentence,
} from './geo-permission.js';
import {
    filterCircuits, getActiveCircuitFilters, removeCircuitFilter, resetCircuitFilters,
    circuitsEmptyHint,
} from './circuit-filters.js';
import { openMapFilters, closeMapFilters, refreshMeta as refreshFilterCounts } from './map-filters.js';
import { mountCircuitDrawer } from './circuit-drawer.js';
import { mountComposeDrawer, createComposeLayer, placesLabel, kmLabel } from './compose-drawer.js';
import {
    loadDraft, isDraftReady, isComposing, isPaused, isLoop, isDraftFull, draftSteps, indexInDraft,
    startDraft, pauseDraft, addToDraft, removeFromDraft, moveInDraft, setLoop, clearDraft, draftName, setDraftName,
    editedId, editInDraft,
} from './compose-draft.js';
import { bestPlace } from './step-place.js';
import { announceUpdate } from './app-update.js';
import {
    walkedSteps, traceStatus, showTrace, cancelTrace, dropOutdatedTrace, clearTrace, seedTrace,
} from './compose-trace.js';
import { showConfirm } from './modal.js';
import { createStartLayer, circuitPassesIn } from './circuit-starts.js';
import {
    mountCircuitScreen, createCircuitLayer, formatStartDistance,
} from './circuit-screen.js';
import { loadCircuitById, autoCircuitNameFor, isAutoNameOf } from './circuit.js';
import { saveTracedCircuit } from './circuit-actions.js';
import { getActiveCircuit, circuitHasTrace, findCircuitById } from './circuit-lookup.js';
import { getShownOfficialCircuits } from './circuit-visibility.js';
import { circuitWaypointsFor, savedToBySeg } from './circuit-waypoints.js';
import { detectInAppBrowser } from './in-app-browser.js';
import { createWalkTracker, formatDistance } from './walk-progress.js';
import { getZoneAroundKm, zoneWithAround } from './zone-around.js';
import { blockAhead, isKnownBlock, detourTargets, zonesToAvoid, createDetourWalk, BLOCK_RADIUS_M } from './blocked-way.js';
import { routePoints } from './circuit-routing.js';
import { isOffline } from './network-status.js';
import { END as TERRAIN_END } from './terrain-mark.js';
import { openDirections } from './directions.js';
import { createApproach, buzzApproach } from './place-approach.js';
import { createWalkCourse } from './walk-course.js';
import { createOdometer } from './walk-odometer.js';
import { openHelpPanel } from './help-popover.js';
import { GUIDE_SUIVI } from './help-content.js';
import { createMapTurn } from './map-turn.js';
import { createOffTrackAlarm, unlockAlarmSound, playAlarm, playBackOnTrack } from './off-track-alarm.js';
import {
    mountFollowScreen, createFollowArrows, createGuideLine, createDetourLine, createWalkedLine, createWakeLock,
    stepNames,
} from './follow-screen.js';
import { showNewPlaceModal } from './mobile-new-place.js';
import { RichEditor } from './richEditor.js';
import { askNearbyBeforeCreate } from './place-twins-ui.js';
import { markAttention } from './attention.js';
import { openWalkNoteSheet, closeWalkNoteSheet } from './walk-note-sheet.js';
import { newWalkNote, addWalkNote, pendingWalkNotes } from './walk-notes.js';

// Message « loin » (décision du 06/12/2026, valable pour toutes les
// destinations) : la position est à plus de 10 km du cadre des lieux.
const FAR_FROM_FRAME_M = 10000;
const TOAST_MS = 6000;         // un message de la carte se ferme seul (planche 09)
const TOAST_ACTION_MS = 8000;  // un peu plus tard quand il porte un bouton
const GPS_LOSS_STREAK = 3;     // comme le suivi : ~45 s sans position, le point bleu s'efface

// Icône de position : sa forme dit l'état (planche 09), son nom dit ce que fait
// un toucher.
const POS_LOOK = {
    off: { icon: 'locate', label: 'Afficher ma position' },
    on: { icon: 'locate-fixed', label: 'Couper ma position' },
    free: { icon: 'locate-fixed', label: 'Aller à ma position' },
    // Pendant le suivi, elle ne coupe pas la position : elle passe d'une à l'autre.
    north: { icon: 'locate-fixed', label: 'Nord en haut. Tourner la carte dans le sens de la marche' },
    ahead: { icon: 'navigation-2', label: 'Carte dans le sens de la marche. Remettre le nord en haut' },
};

let _active = false;
let _overlay = null;       // .mmap-ui : boutons, message et dock, montés dans le conteneur Leaflet
let _bottom = null;        // .mmap-bottom : l'icône de position, et l'aperçu sous elle
let _cluster = null;       // L.markerClusterGroup des lieux
let _onFiltered = null;    // abonnement 'data:filtered' (les filtres changent)
let _onMoveEnd = null;     // vignette du bouton des fonds
let _dragHandler = null;   // un geste sur la carte : carte libre
let _attrEl = null;        // mention des sources de Leaflet
let _attrHandler = null;
let _toastTimer = null;
let _resume = false;       // 'fiche' | 'view' : une fiche, ou le Menu, posés sur la carte ; le Back la rouvre
let _rewinding = false;    // ce Back est demandé (goHomeMap), la carte revient
let _afterResume = null;   // la suite, une fois la carte revenue : 'filters', 'note', { circuit }, { place }
let _sheetCtx = null;      // l'aperçu ouvert : { kind: 'place'|'step', feature, index }
let _fwTurn = null;        // la carte qui tourne, pendant le suivi (map-turn.js)
let _turnDrag = false;     // la carte tournée suit un doigt
let _sheetAuto = false;    // il s'est ouvert tout seul, à l'approche du lieu : sans entrée d'historique
let _sheetBack = null;     // la fiche ouverte depuis l'aperçu : { base, poiId, ctx } (PR 6)
let _readLatLng = null;    // la position lue une fois, sans rien demander (déjà autorisée)
let _searchLevel = false;  // l'entrée #recherche est là (volet ouvert, ou caché sous l'aperçu d'un lieu choisi)
let _afterSearchClose = null; // une catégorie choisie : le cadrage, une fois la recherche fermée
let _markersById = new Map(); // repère de chaque lieu posé, par identifiant
let _pin = null;           // la position cherchée : des coordonnées, ou un code de Google Maps
let _tempMarker = null;    // lieu choisi qu'un filtre cache : son repère, le temps de son aperçu
let _baseChoice = 'plan';  // fond choisi sur cette carte, gardé tant que Heripia reste ouvert
let _onResize = null;      // l'écran change de taille : les hauteurs du tiroir suivent

// Tiroir des circuits et drapeaux de départ (PR 3).
let _drawer = null;        // le tiroir (circuit-drawer.js)
let _drawerHeight = 'mid'; // sa hauteur, gardée pour le retour d'un circuit ouvert depuis lui
let _listLevel = false;    // l'entrée #liste est là (tiroir remonté)
let _filtersLevel = false; // l'entrée #filtres est là (la fenêtre « Filtres », PR 7)
let _filtersBase = '';     // l'entrée sur laquelle elle s'est posée
let _noteLevel = false;    // l'entrée #note est là (la feuille « Nouvelle note », 19/12/2026)
let _noteBase = '';        // l'entrée sur laquelle elle s'est posée
let _onNotesChanged = null; // abonnement 'walknotes:changed' (le compte des notes en attente)
let _framedZone = null;    // la zone (et son « autour ») déjà cadrée
let _placeCount = 0;       // les lieux sur la carte : « Voir 312 lieux »
let _starts = null;        // les drapeaux (circuit-starts.js)
let _circuits = [];        // les circuits qui passent les filtres : les drapeaux
let _here = [];            // ceux qui passent dans la partie visible : la liste
let _hereBounds = null;    // cette partie, quand on l'a mesurée (gardée tiroir remonté)
let _onCircuitsChanged = null; // abonnement 'circuit:list-updated'
let _bottomObserver = null;    // la mention des sources suit le tiroir ou l'aperçu

// L'écran d'un circuit (PR 4).
let _cs = null;            // son tiroir (circuit-screen.js) ; null hors de l'écran
let _fwClear = false;      // la carte du suivi dégagée d'un toucher
let _bare = false;         // hors du suivi, la carte dégagée d'un toucher (entrée #degagee)
let _bareBase = '#carte';  // l'entrée sur laquelle elle s'est posée
let _mapTap = null;        // un toucher dans le vide, le temps de voir s'il en vient un second
let _fwGuide = null;       // l'aide « Pendant la balade », ouverte
let _csLayer = null;       // son tracé, ses lieux et son départ
let _csId = null;          // le circuit ouvert, gardé quand une fiche ou le suivi le quittent
let _csHeight = 'mid';     // la hauteur de son tiroir
let _csHigh = false;       // l'entrée #circuit-fiche est là (son tiroir remonté)
let _csOverSearch = false; // ouvert depuis la recherche : le retour rend ses résultats
let _csView = null;        // la carte du circuit quitté pour une fiche ou le suivi
let _exploreView = null;   // la carte d'avant le circuit (null : le cadre de la destination)
let _openSeq = 0;          // un circuit s'ouvre (son tracé se télécharge)
let _startSeq = 0;         // « départ à … » se lit
let _onCircuitUpdated = null; // le tracé arrive au retour du réseau

// « Mon circuit », le circuit qu'on prépare.
const MINE_LEVELS = { low: 'carte', mid: 'mon-circuit', high: 'mon-circuit-etapes' };
const MINE_TRACE = 'mon-trace';
let _mine = null;          // son tiroir (compose-drawer.js)
let _mineLayer = null;     // ses lieux numérotés
let _mineHeight = 'low';
let _mineTrace = false;    // le tracé à la place des étapes (#mon-trace)
let _mineSaving = false;
let _toMine = null;        // le Back mène à « Mon circuit » : ce qu'il y montre (showMine)
let _placesHidden = false; // devant le tracé, comme sur l'écran d'un circuit
let _numbered = new Set(); // lieux dont le numéro remplace le repère

// Le suivi (PR 5).
let _fw = null;            // son écran (follow-screen.js) ; null hors du suivi
let _fwRun = null;         // le suivi en cours, gardé quand une fiche le quitte :
                           // { tracker, track, start, prevPos, last, hadFix }
let _fwCompass = null;     // vers où le téléphone est tourné
let _fwWalked = null;      // ce qui est fait, et les 100 prochains mètres
let _fwArrows = null;      // les flèches de sens
let _fwLine = null;        // le pointillé vers le départ, ou vers le tracé
let _fwDetour = null;      // le tracé du détour, et les endroits bloqués
let _fwWake = null;        // l'écran maintenu allumé
let _fwAlarm = null;       // le son hors du tracé, et son rappel
let _stopConfirmed = false; // la croix ou « Arrêter » : le Back qui suit arrête le suivi sans question

// Position. L'état reste tant que Heripia reste ouvert (décision du 05/12/2026,
// option A) ; la recherche de la position s'arrête quand la carte se ferme et
// reprend à sa réouverture.
let _posState = 'off';     // 'off' | 'on' (la carte suit) | 'free' (carte libre)
let _watchId = null;
let _puck = null;
let _lastLatLng = null;
let _lastAcc = null;       // sa précision (m), pour « Endroit noté (± 6 m) »
let _lastFixAt = 0;        // son heure : une note ne prend qu'une position fraîche
let _hadFix = false;
let _gpsErrStreak = 0;
let _onFix = null;         // au prochain fix : 'recenter' (allumage) ou 'go' (aller à la position)
let _announceFar = false;  // le message « loin » ne vient qu'après un allumage
let _unavailableShown = false;
let _quietErrors = false;  // nouvel essai de soi-même (autorisation revenue) : pas de message
let _awaitingPermission = false; // bloquée : on réessaie quand elle redevient autorisée
let _unsubGeoPerm = null;
let _visHandler = null;

export function isMobileMapActive() {
    return _active;
}

/**
 * 'fiche' : une fiche est posée sur la carte (l'aperçu, « Nouveau lieu ») ; 'view' : le Menu. Le Back qui revient sur l'entrée de la
 * carte la rouvre (mobile-nav).
 * @returns {false|'fiche'|'view'}
 */
export function getResumeMobileMap() {
    return _resume;
}

/**
 * Diamètre d'une pastille selon son nombre de lieux : de 32 à 50 px, comme la
 * maquette (36 px pour 26 lieux, 50 px pour 128).
 * @param {number} count
 * @returns {number}
 */
export function pastilleDiameter(count) {
    return Math.round(Math.min(50, Math.max(32, 36 + 6 * (Math.log2(count) - 4.7))));
}

/**
 * Distance du message « loin » : « 12 km », « 340 km », « 1 900 km ».
 * Arrondie selon sa grandeur, comme on la dirait.
 * @param {number} meters
 * @returns {string}
 */
export function formatFarDistance(meters) {
    const km = meters / 1000;
    const step = km < 100 ? 1 : km < 1000 ? 10 : 100;
    const rounded = Math.round(km / step) * step;
    return `${String(rounded).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0')}\u00a0km`;
}

// ─── ÉCRAN ────────────────────────────────────────────────────────────────────

function buildOverlay() {
    const overlay = document.createElement('div');
    overlay.className = 'mmap-ui';
    overlay.innerHTML = `
        <button type="button" class="mmap-cs-back" id="mmap-cs-back">
            <i data-lucide="chevron-left"></i><span>Carte</span>
        </button>
        <button type="button" class="mmap-bare-filter" id="mmap-bare-filter" hidden>
            <i data-lucide="list-filter"></i>
        </button>
        <div class="mmap-top">
            <div class="mmap-head" id="mmap-head">
                <div class="mmap-band" id="mmap-band" hidden></div>
            </div>
            <div class="mmap-toast" id="mmap-toast" role="status" aria-live="polite" hidden></div>
            <button type="button" class="mmap-layer" id="mmap-layer">
                <span class="mmap-layer-th"><img id="mmap-layer-img" alt="" hidden></span>
                <span class="mmap-layer-lb" id="mmap-layer-lb"></span>
            </button>
        </div>
        <div class="mmap-bottom" id="mmap-bottom">
            <div class="mmap-ctl-row">
                <button type="button" class="mmap-ctl mmap-add" id="mmap-add-place" aria-label="Créer un lieu à ma position"><i data-lucide="map-pin-plus"></i><span>Lieu</span></button>
                <button type="button" class="mmap-ctl mmap-fw-note" id="mmap-fw-note" aria-label="Prendre une note"><i data-lucide="notebook-pen"></i><span>Note</span><span class="mmap-note-badge" data-note-badge hidden></span></button>
                <button type="button" class="mmap-ctl mmap-fw-block" id="mmap-fw-block" aria-label="Passage bloqué" aria-disabled="true"><i data-lucide="route-blocked"></i><span>Bloqué</span></button>
                <div class="mmap-fw-ctl" id="mmap-fw-ctl"></div>
                <button type="button" class="mmap-ctl mmap-pos" id="mmap-pos"></button>
            </div>
        </div>
        <nav class="mmap-dock" aria-label="Navigation de la carte">
            <button type="button" class="mmap-dock-btn" id="mmap-dock-make">
                <i data-lucide="route"></i><span></span>
            </button>
            <button type="button" class="mmap-dock-btn" id="mmap-dock-filter">
                <i data-lucide="list-filter"></i><span>Filtre</span><span class="mmap-dock-dot" hidden></span>
            </button>
            <button type="button" class="mmap-dock-btn" id="mmap-dock-note" aria-label="Prendre une note">
                <i data-lucide="notebook-pen"></i><span>Note</span><span class="mmap-note-badge" data-note-badge hidden></span>
            </button>
            <button type="button" class="mmap-dock-btn" id="mmap-dock-menu">
                <i data-lucide="settings"></i><span>Menu</span>
            </button>
        </nav>
    `;
    map.getContainer().appendChild(overlay);
    // L'écran vit DANS le conteneur Leaflet : sans ça, un doigt ou la molette
    // posés sur la recherche, sa liste, la bande, le dock ou l'aperçu agiraient
    // aussi sur la carte. La liste des résultats ne défilait pas, et la carte
    // bougeait derrière (trouvé par Stefan le 07/12/2026). Même parade que la
    // bande « Filtres actifs » du PC (active-filters-band.js). Sur les parties
    // vides de l'écran (pointer-events: none), les gestes vont droit à la carte.
    L.DomEvent.disableClickPropagation(overlay);
    L.DomEvent.disableScrollPropagation(overlay);
    createIcons({ icons: appIcons, root: overlay });
    markAttention(overlay.querySelector('#mmap-dock-menu')); // le point du Menu (attention.js)
    mountMapSearch(overlay.querySelector('#mmap-head'), overlay, {
        destName: getActiveDestinationName(),
        onOpen: openSearchFromBar,
        onClose: () => history.back(),
        onPlace: choosePlace,
        onCategory: chooseCategory,
        onCircuit: (id) => openCircuit(id, { fromSearch: true }),
        onZone: chooseZone,
        onPosition: choosePosition,
        center: () => map.getCenter(),
    });

    const img = overlay.querySelector('#mmap-layer-img');
    img.addEventListener('load', () => { img.hidden = false; });
    img.addEventListener('error', () => { img.hidden = true; });
    overlay.querySelector('#mmap-layer').addEventListener('click', toggleBaseLayer);
    overlay.querySelector('#mmap-pos').addEventListener('click', onPosTap);
    // « Nouveau lieu », seul en bas à gauche : pendant le suivi (essai de
    // terrain du 18/12/2026) et sur la carte (décidé par Stefan le 19/12 : un
    // lieu découvert en voiture, sans circuit, se crée au même endroit).
    overlay.querySelector('#mmap-add-place').addEventListener('click', addPlace);
    // « Note » : au centre du bas pendant le suivi, dans le dock sinon.
    overlay.querySelector('#mmap-fw-note').addEventListener('click', takeNote);
    overlay.querySelector('#mmap-fw-block').addEventListener('click', reportBlockedWay);
    // « ‹ Carte » : la carte comme on l'avait laissée.
    overlay.querySelector('#mmap-cs-back').addEventListener('click', leaveCircuit);
    // « Créer », ou « Reprendre », à la place de « Carte » (25/12/2026) : la
    // carte est l'écran où l'on est déjà.
    overlay.querySelector('#mmap-dock-make').addEventListener('click', makeCircuit);
    overlay.querySelector('#mmap-toast').addEventListener('click', (e) => {
        if (!e.target.closest('button')) hideMapToast();
    });
    // Bande « Filtres actifs » : une puce retire son filtre, « Tout réinitialiser »
    // les retire tous, comme la bande du PC (filter-panel.js). La carte reste où
    // elle est.
    overlay.querySelector('#mmap-band').addEventListener('click', (e) => {
        const chip = e.target.closest('[data-remove]');
        if (chip) { removeActiveFilter(chip.dataset.remove); return; }
        if (e.target.closest('[data-clear]')) resetAll();
    });
    // Filtre : la fenêtre « Filtres », sur l'onglet Lieux (PR 7).
    overlay.querySelector('#mmap-dock-filter').addEventListener('click', () => openFilters('places'));
    // Carte dégagée, un filtre actif : son rappel ramène tout.
    overlay.querySelector('#mmap-bare-filter').addEventListener('click', () => { if (_bare) history.back(); });
    // Note (« Ajout » jusqu'au 19/12/2026 ; « Nouveau lieu » est passé en bas à
    // gauche). Menu : il se pose sur la carte, comme une fiche (PR 8).
    overlay.querySelector('#mmap-dock-note').addEventListener('click', takeNote);
    overlay.querySelector('#mmap-dock-menu').addEventListener('click', () => leaveMapFor('view'));
    return overlay;
}

/**
 * Ouvre la carte.
 * @param {object} [opts]
 * @param {boolean} [opts.resume] retour depuis une fiche ou le Menu : pas de
 *   nouvelle entrée d'historique, la carte reste où on l'a laissée
 * @param {boolean} [opts.home] l'écran d'ouverture (goHomeMap) : son entrée
 *   remplace celle où l'on est, au lieu de s'empiler
 * @param {boolean} [opts.framed] un circuit ou un lieu vont s'ouvrir (un lien) :
 *   ils se cadrent eux-mêmes
 */
export function openMobileMap(opts = {}) {
    if (_active) return;
    _active = true;
    // La carte est révélée AVANT d'initialiser Leaflet : son conteneur a ainsi
    // ses vraies dimensions (sur le téléphone, la carte n'existe pas encore).
    document.body.classList.add('mmap-active');
    if (!map) initMap();
    if (!map) {
        _active = false;
        document.body.classList.remove('mmap-active');
        showToast('Carte indisponible.', 'error');
        return;
    }
    setCurrentView('carte');
    if (!opts.resume) {
        // Un circuit gardé pour un retour qui n'a pas eu lieu : il se ferme.
        if (_csId || _fwRun) forgetCircuit();
        resetSearch();
        _hereBounds = null;
        _sheetBack = null;
        _mineHeight = 'low';
        _mineTrace = false;
    }
    // Retour de la fiche ouverte depuis l'aperçu : l'entrée #sheet est revenue,
    // l'aperçu aussi, sur le niveau d'en dessous (PR 6, décidé le 07/12/2026).
    const sheetBack = opts.resume && location.hash === '#sheet' ? _sheetBack : null;
    _sheetBack = null;
    let level = sheetBack ? `#${sheetBack.base}` : location.hash;
    // La fiche ouverte depuis la carte dégagée : elle le redevient, sur son niveau.
    const bareBack = opts.resume && level === BARE_LEVEL;
    if (bareBack) level = _bareBase;

    setBaseLayer(_baseChoice);
    _overlay = buildOverlay();
    _bottom = _overlay.querySelector('#mmap-bottom');
    setPosState(_posState);
    refreshLayerButton();
    buildDrawer(!!opts.resume);
    buildPlaces();
    buildStarts();
    void buildMine(opts.resume ? level : '#carte');
    refreshFilterUi();
    watchBottom();

    _onMoveEnd = () => {
        refreshLayerThumb();
        refreshHere();
    };
    map.on('moveend', _onMoveEnd);
    _onResize = () => {
        resetSheetHeight();
        refreshHere();
    };
    map.on('resize', _onResize);
    // Un geste sur la carte la libère de la position (planche 09). Les
    // déplacements faits par le code ne déclenchent pas 'dragstart'.
    _dragHandler = () => {
        // Tournée, elle suit le doigt ; le nord revient quand il se lève.
        if (_fwTurn?.turned) _turnDrag = true;
        else if (_posState === 'on') setPosState('free');
    };
    map.on('dragstart', _dragHandler);
    map.on('dragend', onTurnDragEnd);
    map.on('click', onMapTap);
    map.on('dblclick zoomstart', dropMapTap);
    bindAttribution();

    if (opts.home) replaceMobileLevel('carte');
    else if (!opts.resume) pushMobileLevel('carte');
    // Retour d'une fiche, ou du suivi, lancés de l'écran d'un circuit : il
    // revient comme on l'a laissé.
    else if (_csId) resumeCircuit(level);
    // Retour d'une fiche ouverte depuis un lieu choisi dans la recherche : la
    // recherche attend sous son aperçu, et le Back rend la liste des résultats.
    else if (level === '#recherche') {
        if (sheetBack) _searchLevel = true;
        else showSearch();
    }
    if (bareBack) setBare(true);
    if (sheetBack) restoreSheet(sheetBack);
    readQuietPosition();

    requestAnimationFrame(() => {
        if (!_active || !map) return;
        map.invalidateSize();
        // Les hauteurs du tiroir se mesurent sur l'écran, maintenant à sa taille.
        resetSheetHeight();
        if (_fw && _fwRun?.turned) resumeTurned();
        if (!opts.resume && !opts.framed) fitDestination();
        refreshLayerThumb();
        refreshHere();
    });

    // Position autorisée de nouveau (réglages changés, retour dans l'app) après
    // un blocage : nouvel essai, sans message s'il échoue encore.
    _unsubGeoPerm = onGeoPermissionGranted(() => {
        if (_active && _awaitingPermission) retryPosition();
    });
    _visHandler = () => {
        if (document.visibilityState === 'visible' && _active && _awaitingPermission) retryPosition();
    };
    document.addEventListener('visibilitychange', _visHandler);

    // La position garde son état : allumée, sa recherche reprend. Si la carte
    // la suivait, elle la rejoint au premier fix (sauf au retour d'une fiche).
    if (_posState !== 'off') {
        _onFix = _posState === 'on' && !opts.resume ? 'recenter' : null;
        _announceFar = false;
        startWatch();
    }
}

// Vue de départ : le cadre des lieux de la destination, au-dessus du tiroir à
// mi-hauteur et sous la recherche (planche 01) ; à défaut, le cadre enregistré
// d'une destination encore vide.
function fitDestination() {
    const config = state.currentMapId && state.destinations?.maps?.[state.currentMapId];
    const frame = currentDestinationFrame() || config?.bounds;
    if (!frame) return;
    map.fitBounds(frame, {
        paddingTopLeft: [20, 72],
        paddingBottomRight: [20, drawerCover() + 20],
        maxZoom: 16,
        animate: false,
    });
}

/**
 * Back pendant la carte (mobile-nav.onHwBack). Décidé d'après l'entrée où l'on
 * revient, la pile étant [#carte, #recherche?, #sheet?], [#carte, #sheet?] ou
 * [#carte, #liste?] (le démarrage sans adresse vaut #carte) :
 *   - la fenêtre « Filtres » ouverte (son entrée #filtres, posée sur n'importe
 *     quel niveau où le dock se voit) : elle se ferme, rien d'autre ne bouge ;
 *   - #liste : rien (un circuit ouvert depuis le tiroir remonté est fermé) ;
 *   - #recherche : on quitte l'aperçu d'un lieu choisi, la liste revient ;
 *   - #carte : la recherche, ou l'aperçu, se ferme ; le tiroir remonté revient
 *     à mi-hauteur, comme avec son bouton « Carte » ; la carte reste ;
 *   - une autre entrée (laissée par un rechargement) : la carte reste ; sous
 *     #carte, le Back quitte Heripia.
 * Sur l'écran d'un circuit, [.., #circuit, #circuit-fiche?, #sheet?] :
 *   - #circuit, #circuit-fiche : l'aperçu d'un lieu se ferme, son tiroir
 *     revient ; remonté, le tiroir du circuit revient à mi-hauteur ;
 *   - #carte, #liste ou #recherche : on quitte le circuit ; la carte et le
 *     tiroir des circuits reviennent comme on les avait laissés, ou la liste
 *     des résultats de la recherche.
 * Pendant le suivi, [.., #circuit, #circuit-fiche?, #suivi, #sheet?] :
 *   - #suivi : l'aperçu d'un lieu se ferme ;
 *   - #circuit, #circuit-fiche : le suivi s'arrête, l'écran du circuit revient.
 * « Mon circuit » à mi-hauteur, puis remonté, [#carte, #mon-circuit?,
 * #mon-circuit-etapes?] : l'aperçu ou la recherche se ferment d'abord, puis le
 * tiroir prend la hauteur de l'entrée où l'on revient. #mon-trace, au-dessus
 * d'elles : le tracé ; le Back rend les étapes, et arrête un premier calcul.
 * La carte dégagée, [#carte ou #circuit, #degagee, #sheet?] : l'aperçu se ferme
 * et elle reste dégagée ; un Back de plus ramène tout.
 */
export function mobileMapBack() {
    let hash = location.hash || '#carte';
    // La feuille « Nouvelle note » : le Back l'annule ; ses boutons passent
    // aussi par ici (history.back), comme la fenêtre « Filtres ».
    if (_noteLevel) {
        _noteLevel = false;
        closeWalkNoteSheet();
        if (hash === _noteBase) return;
    }
    // La fenêtre « Filtres » se ferme ; revenu sur l'entrée où elle s'est
    // posée, rien d'autre ne bouge. Plus bas (Note, Menu), la suite aussi.
    if (_filtersLevel) {
        _filtersLevel = false;
        closeMapFilters();
        if (hash === _filtersBase) return;
    }
    if (_fw) {
        // [.., #suivi, #sheet] : l'aperçu se ferme, le suivi continue.
        if (hash === '#suivi') {
            closeSheet();
            return;
        }
        // Sous #suivi, sans la croix ni « Arrêter » : la question d'abord
        // (essai du 18/12/2026, un geste Retour involontaire coupait la
        // marche). L'entrée du suivi revient ; un second Back referme la
        // question, et le suivi continue.
        if (!_stopConfirmed) {
            pushMobileLevel('suivi');
            if (_fwGuide) _fwGuide.close();
            else if (_fw.isAsking()) _fw.closeAsk();
            else if (_fwClear) setFollowClear(false);
            // L'aperçu ouvert tout seul n'a pas d'entrée à lui : le Back le ferme.
            else if (_sheetAuto) closeSheet();
            else askStopFollow();
            return;
        }
        // Le suivi s'arrête, l'écran du circuit revient.
        _stopConfirmed = false;
        endFollow();
        if (hash === '#circuit' || hash === '#circuit-fiche') return;
    }
    if (_bare) {
        if (hash === BARE_LEVEL) { closeSheet(); return; }
        setBare(false);
        if (hash === _bareBase) return;
    } else if (hash === BARE_LEVEL) {
        // Son entrée, restée sous un circuit ouvert depuis l'aperçu : rien à y
        // montrer, on passe à celle d'en dessous.
        history.back();
        hash = _bareBase;
    }
    if (_cs) {
        if (hash === '#circuit' || hash === '#circuit-fiche') {
            if (isPlaceSheetOpen()) { closeSheet(); return; }
            if (hash === '#circuit' && _csHigh) {
                _csHigh = false;
                applyCircuitHeight('mid');
            }
            return;
        }
        if (hash === '#carte' || hash === '#liste' || hash === '#recherche' || isMineLevel(hash)) returnToExplore();
    }
    if (_toMine) { backToMine(hash); return; }
    // Le circuit préparé vient d'être enregistré, supprimé ou mis en pause : son entrée n'a
    // plus rien à montrer, le Back continue jusqu'à la carte.
    if (!isComposing() && hash !== '#carte' && isMineLevel(hash)) { history.back(); return; }
    if (hash === '#liste') return;
    if (hash === '#recherche' && _searchLevel) {
        closeSheet();
        showSearch();
        return;
    }
    if (isComposing() && isMineLevel(hash)) {
        if (_searchLevel) closeSearch();
        else closeSheet();
        settleMine(hash);
        return;
    }
    if (hash === '#carte') {
        if (_searchLevel) closeSearch();
        else if (_listLevel) lowerList();
        else closeSheet();
    }
}

/**
 * @param {object} [opts]
 * @param {boolean} [opts.keepSearch] une fiche s'ouvre depuis un lieu choisi :
 *   le mot tapé reste, pour rendre la liste au retour
 * @param {boolean} [opts.keepCircuit] une fiche, ou le suivi, quittent l'écran
 *   d'un circuit : il reste ouvert, pour revenir au retour
 */
function closeMobileMap({ keepSearch = false, keepCircuit = false, keepVoice = false } = {}) {
    if (!_active) return;
    _active = false;
    closeSheet({ keepVoice });
    _bare = false;
    hideMapToast();
    _openSeq++;
    _startSeq++;
    const keepCs = keepCircuit && !!_cs;
    if (keepCs) _csView = { center: map.getCenter(), zoom: map.getZoom() };
    // Une fiche quitte le suivi sans l'arrêter : il reprend au retour.
    closeFollowScreen();
    if (!keepCs) endFollowRun();
    closeCircuitScreen();
    if (!keepCs) forgetCircuit();
    if (!keepSearch) resetSearch();
    unmountMapSearch();
    removePin();
    _searchLevel = false;
    _toMine = null;
    _afterSearchClose = null;
    if (_onFiltered) { eventBus.off('data:filtered', _onFiltered); _onFiltered = null; }
    if (_cluster) { _cluster.remove(); _cluster = null; _placesHidden = false; }
    _markersById = new Map();
    // Le tiroir et les drapeaux. Sa hauteur et la partie mesurée restent, pour
    // le retour d'un circuit ouvert depuis lui (resumeMobileMap).
    if (_filtersLevel) closeMapFilters();
    _filtersLevel = false;
    closeWalkNoteSheet();
    _noteLevel = false;
    if (_onNotesChanged) { eventBus.off('walknotes:changed', _onNotesChanged); _onNotesChanged = null; }
    _listLevel = false;
    if (_onCircuitsChanged) { eventBus.off('circuit:list-updated', _onCircuitsChanged); _onCircuitsChanged = null; }
    if (_starts) { _starts.remove(); _starts = null; }
    if (_mine) { _mine.remove(); _mine = null; }
    if (_mineLayer) { _mineLayer.remove(); _mineLayer = null; }
    if (_drawer) { _drawer.remove(); _drawer = null; }
    if (_bottomObserver) { _bottomObserver.disconnect(); _bottomObserver = null; }

    // L'état de la position reste ; sa recherche s'arrête avec la carte.
    stopWatch();
    removePuck();
    _lastLatLng = null;
    _readLatLng = null;
    _hadFix = false;
    _onFix = null;
    _awaitingPermission = false;
    if (_unsubGeoPerm) { _unsubGeoPerm(); _unsubGeoPerm = null; }
    if (_visHandler) { document.removeEventListener('visibilitychange', _visHandler); _visHandler = null; }

    if (map) {
        if (_dragHandler) map.off('dragstart', _dragHandler);
        map.off('dragend', onTurnDragEnd);
        map.off('click', onMapTap);
        map.off('dblclick zoomstart', dropMapTap);
        dropMapTap();
        if (_onMoveEnd) map.off('moveend', _onMoveEnd);
        if (_onResize) map.off('resize', _onResize);
        map.getContainer().style.removeProperty('--mmap-covered');
    }
    _dragHandler = null;
    _onMoveEnd = null;
    _onResize = null;
    unbindAttribution();
    // Fermée, elle repart du Plan ; son choix (_baseChoice) revient à l'ouverture.
    setBaseLayer('plan');

    document.body.classList.remove('mmap-active');
    if (_overlay && _overlay.parentNode) _overlay.parentNode.removeChild(_overlay);
    _overlay = null;
    _bottom = null;
    // La carte redevient display:none : resynchronise sa taille pour le prochain affichage.
    requestAnimationFrame(() => { if (map) map.invalidateSize(); });
}

/** Back depuis une fiche, ou le Menu, posés sur elle : la carte revient où on l'a laissée. */
export function resumeMobileMap() {
    _resume = false;
    _rewinding = false;
    openMobileMap({ resume: true });
    // La fiche fermée sans que son aperçu revienne : plus rien ne montre la lecture.
    if (!isPlaceSheetOpen()) followPlace(null);
    const action = _afterResume;
    _afterResume = null;
    runHomeAction(action);
}

/**
 * Retour à la carte, l'écran d'ouverture (PR 8) : « Carte » du dock du Menu,
 * et tout chemin qui menait à « Mes Circuits ». Une fiche ou le Menu posés sur
 * elle : le Back qui les défait, puis la suite. Ouverte : la suite tout de
 * suite. Sinon (le démarrage) : elle s'ouvre, son entrée remplaçant celle où
 * l'on est.
 * @param {'filters'|'note'|{circuit: string}|{place: object}|{walkNote: object}} [action] la suite :
 *   la fenêtre « Filtres », « Nouvelle note », l'écran d'un circuit, un lieu et
 *   son aperçu, une note de balade (« Mes notes de balade », PR B2)
 */
export function goHomeMap(action) {
    if (_active) { runHomeAction(action); return; }
    if (_resume) {
        if (action) _afterResume = action;
        rewindToMap();
        return;
    }
    openMobileMap({ home: true, framed: !!(action?.circuit || action?.place || action?.walkNote) });
    runHomeAction(action);
}

function runHomeAction(action) {
    if (!action || !_active) return;
    if (action === 'filters') openFilters('places');
    else if (action === 'note') void takeNote();
    else if (action.circuit) openCircuit(action.circuit, { fromLink: true });
    else if (action.place) showPlaceOnMap(action.place);
    else if (action.walkNote) showWalkNoteOnMap(action.walkNote);
}

// « Voir sur la carte » d'une note de balade (PR B2) : la carte va à l'endroit
// noté, la note dans une bulle ; sur l'écran d'un circuit, le tiroir se baisse.
function showWalkNoteOnMap(note) {
    if (!map || !Number.isFinite(note?.lat) || !Number.isFinite(note?.lng)) return;
    if (_cs) requestCircuitHeight('low');
    const ll = [note.lat, note.lng];
    map.setView(ll, Math.max(map.getZoom() || 0, 17));
    const when = new Date(note.at);
    const time = Number.isNaN(when.getTime()) ? '' : when.toLocaleString('fr-FR', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    L.popup({ className: 'mmap-note-pop', maxWidth: 260, autoPanPaddingBottomRight: [20, drawerCover('low') + 20] })
        .setLatLng(ll)
        .setContent(`<div class="mmap-note-pop-in"><strong>Note de balade</strong>${time ? `<small>${escapeHtml(time)}</small>` : ''}<p dir="auto">${escapeHtml(note.text)}</p></div>`)
        .openOn(map);
}

// Le Back qui revient sur l'entrée de la carte (onHwBack la rouvre), une fois.
function rewindToMap() {
    if (_rewinding) return;
    _rewinding = true;
    history.back();
}

/**
 * Le lien d'un lieu (?poi=, le bouton « Voir sur la carte Heripia » des pages
 * faites pour Google) : la carte centrée sur lui, avec son aperçu (décidé le
 * 06/12/2026).
 * @param {object} feature
 */
export function openMobileMapOnPlace(feature) {
    goHomeMap({ place: feature });
}

// Une fiche (kind 'fiche') ou le Menu ('view') se posent sur la carte : elle
// se ferme dessous, en gardant l'écran d'un circuit, la recherche et l'aperçu
// ouverts ; le Back qui revient sur son entrée la rouvre comme on l'a laissée
// (onHwBack). poiId : la fiche ouverte depuis l'aperçu.
function leaveMapFor(kind, poiId = null) {
    const back = isPlaceSheetOpen() && _sheetCtx
        ? { base: sheetBase(), poiId: poiId ?? getPoiId(_sheetCtx.feature), ctx: _sheetCtx }
        : null;
    closeMobileMap({ keepSearch: _searchLevel, keepCircuit: true, keepVoice: kind === 'fiche' });
    if (kind === 'view') eventBus.emit('mobile:switch-view', 'actions');
    _sheetBack = back;
    _resume = kind;
}

// ─── LIEUX ET PASTILLES ───────────────────────────────────────────────────────

function buildPlaces() {
    // Mêmes réglages que la carte du PC (refreshMapMarkers, map.js) ; seul le
    // dessin des pastilles change (maquette : disque sable, bord terre cuite).
    _cluster = L.markerClusterGroup({
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        chunkedLoading: true,
        maxClusterRadius: 50,
        iconCreateFunction: pastilleIcon,
    }).addTo(map);
    showPlaces(getFilteredFeatures());
    _onFiltered = (visible) => {
        showPlaces(visible);
        refreshFilterUi();
        frameZone();
        // Un lieu marqué « visité » prend son rond vert : sur l'écran d'un
        // circuit, et dans celui qu'on prépare.
        if (_cs) renderCircuit();
        else if (isComposing()) { renderMine(); drawMine(); }
        // Les drapeaux ne suivent pas les filtres des lieux ; mais un lieu
        // coché « visité » peut faire d'un circuit un circuit « fait », et la
        // bande, sous la recherche, change le haut de la partie visible.
        refreshCircuits();
    };
    eventBus.on('data:filtered', _onFiltered);
    _framedZone = zoneKey(); // déjà choisie avant : la vue reste où elle est
    // Les notes de balade en attente de réseau : leur compte sur « Note ».
    _onNotesChanged = () => { void refreshNoteBadge(); };
    eventBus.on('walknotes:changed', _onNotesChanged);
    void refreshNoteBadge();
}

function showPlaces(features) {
    if (!_cluster) return;
    _cluster.clearLayers();
    _markersById = new Map();
    _numbered = new Set();
    const markers = [];
    (features || []).forEach((feature) => {
        const c = feature?.geometry?.coordinates;
        if (feature?.geometry?.type !== 'Point' || !c) return;
        const marker = L.marker([c[1], c[0]], {
            icon: createHistoryWalkIcon(feature),
            title: getPatrimonialName(feature),
        });
        marker.on('click', () => openSheet(feature));
        const id = String(getPoiId(feature));
        _markersById.set(id, marker);
        // Dans « Mon circuit », son numéro prend sa place.
        if (isComposing() && indexInDraft(id) >= 0) _numbered.add(id);
        else markers.push(marker);
    });
    // En une fois : addLayers active le chargement par morceaux (chunkedLoading).
    _cluster.addLayers(markers);
    _placeCount = markers.length + _numbered.size;
    // Le lieu choisi que cachait un filtre est revenu parmi les autres.
    if (_tempMarker && _markersById.has(_tempMarker.poiId)) removeTempMarker();
}

function pastilleIcon(cluster) {
    const count = cluster.getChildCount();
    const size = pastilleDiameter(count);
    return L.divIcon({ html: `<span>${count}</span>`, className: 'mmap-pastille', iconSize: [size, size] });
}

// ─── APERÇU D'UN LIEU ─────────────────────────────────────────────────────────

function openSheet(feature, { pushLevel = true, reveal = true } = {}) {
    if (!_active || !_bottom) return;
    keepAutoSheet();
    if (_tempMarker && _tempMarker.poiId !== String(getPoiId(feature))) removeTempMarker();
    _sheetCtx = { kind: 'place', feature, index: -1 };
    // Monté sous l'icône de position, qui reste juste au-dessus de lui.
    setFollowClear(false);
    openPlaceSheet(_bottom, feature, {
        lead: distanceLead(knownLatLng(), feature),
        ...sheetOptions(),
        compose: composeOptions(),
        pushLevel,
    });
    if (reveal) revealAboveSheet(feature);
}

// L'aperçu de la nouvelle carte : le début de la fiche, qu'on tire ; son bouton
// suit le moment (décidé le 05/12/2026, PR 6).
function sheetOptions() {
    return { onFiche: exitToFiche, action: sheetAction(), pull: true };
}

// « Visité » sur place : pendant le suivi, ou quand Heripia sait qu'on
// est sur la destination (la position de la carte, ou lue une fois sans rien
// demander). Sinon on prépare : « À voir ».
function sheetAction() {
    if (_fw) return 'visited';
    const ll = knownLatLng();
    return ll && !isFarFromDestination(ll) ? 'visited' : 'aVoir';
}

function knownLatLng() {
    return _lastLatLng || _readLatLng;
}

// La position arrive (ou se lit) pendant qu'un aperçu est ouvert : son bouton
// suit, sans rien d'autre (ni entrée d'historique, ni déplacement de la carte).
function refreshSheetAction() {
    if (!isPlaceSheetOpen() || !_sheetCtx) return;
    if (_sheetCtx.kind === 'step') openStep(_sheetCtx.index, { reveal: false });
    else openSheet(_sheetCtx.feature, { reveal: false });
}

// À l'ouverture de la carte, position éteinte mais déjà autorisée : lue une
// fois, sans rien demander ni rien montrer (pas de point bleu), pour le bouton
// de l'aperçu, comme « départ à … » (décidé le 05/12/2026). Rien dans le
// navigateur d'une appli.
async function readQuietPosition() {
    if (_posState !== 'off' || detectInAppBrowser() || !await geoAlreadyGranted()) return;
    const ll = await readPositionOnce();
    if (!_active || !ll || _lastLatLng) return;
    _readLatLng = ll;
    refreshSheetAction();
}

// Le lieu touché reste visible au-dessus de l'aperçu (planche 06a) : la carte le
// centre dans la partie libre, entre le haut de l'écran et l'aperçu.
function revealAboveSheet(feature) {
    const c = feature.geometry.coordinates;
    const sheet = _bottom.querySelector('.pv-sheet');
    const dock = _overlay.querySelector('.mmap-dock');
    const covered = (sheet?.offsetHeight || 0) + (dock?.offsetHeight || 0);
    const zoom = map.getZoom();
    if (_fwTurn?.turned) {
        const size = map.getSize();
        const at = _fwTurn.toContainer([size.x / 2, (size.y - covered) / 2]);
        map.panTo(centerPutting([c[1], c[0]], at, zoom), { animate: true, duration: 0.4 });
        return;
    }
    const center = map.unproject(map.project(L.latLng(c[1], c[0]), zoom).add([0, covered / 2]), zoom);
    map.panTo(center, { animate: true, duration: 0.4 });
}

function closeSheet({ keepVoice = false } = {}) {
    releaseAutoSheet();
    closePlaceSheet({ keepVoice });
    removeTempMarker();
    _sheetCtx = null;
}

function removeTempMarker() {
    if (_tempMarker) { _tempMarker.remove(); _tempMarker = null; }
}

// Un lieu choisi dans une liste s'affiche sur la carte, centré, avec son aperçu
// (règle du 06/12/2026). Au moins au zoom de la recherche du PC (16) ; encore
// dans une pastille, la carte zoome jusqu'à lui. Caché par un filtre (la
// recherche, comme sur PC, n'en tient pas compte), il a un repère le temps de
// son aperçu.
function showPlaceOnMap(feature, { pushLevel = true, move = true } = {}) {
    hidePlaces(false); // un lieu cherché depuis le tracé : il se montre parmi les autres
    const c = feature.geometry.coordinates;
    const ll = L.latLng(c[1], c[0]);
    const id = String(getPoiId(feature));
    removeTempMarker();
    if (move) map.setView(ll, Math.max(map.getZoom(), 16), { animate: false });
    const marker = _markersById.get(id);
    if (marker) {
        if (!move || _numbered.has(id)) { openSheet(feature, { pushLevel, reveal: move }); return; }
        _cluster.zoomToShowLayer(marker, () => openSheet(feature, { pushLevel }));
        return;
    }
    _tempMarker = L.marker(ll, {
        icon: createHistoryWalkIcon(feature),
        title: getPatrimonialName(feature),
        zIndexOffset: 500,
    }).addTo(map);
    _tempMarker.poiId = id;
    _tempMarker.on('click', () => openSheet(feature));
    openSheet(feature, { pushLevel, reveal: move });
}

// La fiche (« Fiche », la poignée, la photo, le nom, ou l'aperçu tiré) : elle se
// rend sous la carte, qu'on ferme, et s'empile sur l'entrée de l'aperçu. La
// baisser (sa croix, le Back, ou la tirer par son haut) rouvre la carte avec
// l'aperçu (onHwBack), un second Back le ferme (décidé le 07/12/2026, PR 6).
function exitToFiche(poiId) {
    const index = state.loadedFeatures.findIndex(f => getPoiId(f) === poiId);
    if (index < 0) { showToast('Fiche introuvable.', 'error'); return; }
    keepAutoSheet();
    leaveMapFor('fiche', poiId);
    openDetailsPanel(index, null, false, { onMobileClose: () => history.back() });
}

// Le niveau sous l'entrée de l'aperçu.
function sheetBase() {
    if (_fw) return 'suivi';
    if (_bare) return BARE_LEVEL.slice(1);
    if (_cs) return _csHigh ? 'circuit-fiche' : 'circuit';
    if (_searchLevel) return 'recherche';
    if (isComposing()) return _mineTrace ? MINE_TRACE : MINE_LEVELS[_mineHeight];
    if (_listLevel) return 'liste';
    return 'carte';
}

// Retour de la fiche : l'aperçu revient, sur le lieu que montrait la fiche (on a
// pu y passer au lieu voisin). Même lieu : la carte ne bouge pas.
function restoreSheet(back) {
    const feature = state.loadedFeatures.find(f => String(getPoiId(f)) === String(back.poiId));
    if (!feature) return; // le lieu n'est plus là : l'entrée #sheet, vide, se refermera au Back
    const moved = String(back.poiId) !== String(getPoiId(back.ctx.feature));
    if (back.ctx.kind === 'step') {
        const index = (state.currentCircuit || []).findIndex(f => String(getPoiId(f)) === String(back.poiId));
        if (index >= 0) { openStep(index, { pushLevel: false, reveal: moved }); return; }
    }
    showPlaceOnMap(feature, { pushLevel: false, move: moved });
}

// ─── RECHERCHE ────────────────────────────────────────────────────────────────

// La barre touchée. Recherche cachée sous l'aperçu d'un lieu choisi : le Back
// la rend (mobileMapBack). Sinon elle s'ouvre, champ vide, sur sa propre entrée
// d'historique, qui remplace celle de l'aperçu s'il est ouvert.
function openSearchFromBar() {
    if (_searchLevel) { history.back(); return; }
    hideMapToast();
    if (isPlaceSheetOpen()) {
        closeSheet();
        replaceMobileLevel('recherche');
    } else {
        pushMobileLevel('recherche');
    }
    removePin();
    resetSearch();
    showSearch();
}

function showSearch() {
    _searchLevel = true;
    _overlay.classList.add('is-searching');
    showSearchPane();
}

// Le volet se cache ; l'entrée #recherche reste (un lieu choisi : le Back la rend).
function hideSearch() {
    if (_overlay) _overlay.classList.remove('is-searching');
    hideSearchPane();
}

// Recherche refermée (sa flèche, ou le Back) : la carte telle qu'on l'a laissée.
function closeSearch() {
    _searchLevel = false;
    hideSearch();
    resetSearch();
    const next = _afterSearchClose;
    _afterSearchClose = null;
    if (next) next();
}

function choosePlace(feature) {
    hideSearch();
    showPlaceOnMap(feature);
}

// Une catégorie choisie : c'est le filtre « catégories » du PC, une catégorie à
// la fois depuis la grille (plusieurs : la fenêtre Filtre, PR 7). La recherche
// se ferme, puis la carte cadre ses lieux, sous la bande.
function chooseCategory(cat) {
    setActiveFilters({ ...state.activeFilters, categories: [cat] });
    applyFilters();
    _afterSearchClose = fitVisiblePlaces;
    history.back();
}

// Une zone choisie : le filtre Zone, cadré comme une catégorie, une fois la
// recherche fermée.
function chooseZone(zone) {
    setActiveFilters({ ...state.activeFilters, zone, zoneAround: null });
    _framedZone = zoneKey();
    applyFilters();
    _afterSearchClose = fitVisiblePlaces;
    history.back();
}

// Des coordonnées, ou un code de Google Maps : un repère à cet endroit. Il reste
// jusqu'à ce qu'on le touche, ou qu'on rouvre la recherche.
function choosePosition({ lat, lng, note }) {
    _afterSearchClose = () => {
        removePin();
        const ll = [lat, lng];
        const zoom = Math.max(map.getZoom(), 17);
        map.setView(centerFor(ll, zoom), zoom, { animate: false });
        _pin = L.marker(ll, { title: 'Position cherchée', zIndexOffset: 500 }).addTo(map);
        _pin.on('click', removePin);
        showMapToast({ icon: 'map-pin', title: 'Position trouvée', text: note || 'Touchez le repère pour le retirer.' });
    };
    history.back();
}

function removePin() {
    if (_pin) { _pin.remove(); _pin = null; }
}

function fitVisiblePlaces() {
    const points = getFilteredFeatures()
        .filter((f) => f?.geometry?.type === 'Point' && f.geometry.coordinates)
        .map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
    if (!_overlay || points.length === 0) return;
    const head = _overlay.querySelector('.mmap-head');
    const top = head ? head.getBoundingClientRect().bottom : 60;
    map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [20, Math.round(top) + 12],
        // Tiroir remonté : il redescendra à mi-hauteur.
        paddingBottomRight: [20, drawerCover(shownHeight() === 'high' ? 'mid' : shownHeight()) + 20],
        maxZoom: 16,
    });
}

const zoneKey = () => (state.activeFilters?.zone ? `${state.activeFilters.zone}|${getZoneAroundKm()}` : null);

// La zone se cadre quand on la choisit ou qu'on l'élargit, comme sur PC
// (map.js) ; pas aux autres filtres, ni sur l'écran d'un circuit.
function frameZone() {
    const key = zoneKey();
    if (key === _framedZone) return;
    _framedZone = key;
    if (!key || _cs || _fw) return;
    // Tiroir remonté : il garde les circuits de la vue d'avant, qui n'est plus la bonne.
    if (shownHeight() === 'high') _hereBounds = null;
    fitVisiblePlaces();
}

// ─── ÉCRAN D'UN CIRCUIT (PR 4) ────────────────────────────────────────────────

// Un circuit touché : un drapeau, une carte du tiroir, un circuit de la
// recherche, un lien. Son tracé se télécharge d'abord (loadCircuitById) ;
// l'écran s'ouvre ensuite, sauf si l'on a bougé entre-temps. Son entrée
// d'historique s'empile sur celle où l'on est (#carte, #liste ou #recherche),
// ou remplace celle de l'aperçu.
async function openCircuit(id, { fromSearch = false, fromLink = false, fromMine = false } = {}) {
    if (!_active) return;
    const seq = ++_openSeq;
    const hashAtTap = location.hash;
    await loadCircuitById(id);
    const loaded = String(state.activeCircuitId) === String(id) && !!getActiveCircuit();
    if (seq !== _openSeq || !_active || location.hash !== hashAtTap) {
        // Le circuit chargé n'est plus attendu : il ne reste pas ouvert dessous.
        if (loaded && !_cs) eventBus.emit('circuit:clear', false);
        return;
    }
    if (!loaded) {
        if (fromLink && !_cs) fitDestination();
        return;
    }
    hideMapToast();
    _csId = String(id);
    if (_cs) { // déjà sur l'écran d'un circuit (un lien) : l'autre le remplace
        showCircuitContent({ fit: true });
        return;
    }
    const bare = _bare;
    setBare(false); // un drapeau touché sur la carte dégagée : l'écran du circuit, entier
    if (isPlaceSheetOpen()) {
        closeSheet();
        replaceMobileLevel('circuit');
    } else if (fromMine || bare) {
        replaceMobileLevel('circuit'); // à la place du tracé qu'on vient d'enregistrer, ou de #degagee
    } else {
        pushMobileLevel('circuit');
    }
    if (fromSearch) hideSearch();
    _csOverSearch = _searchLevel;
    _exploreView = fromLink ? null : { center: map.getCenter(), zoom: map.getZoom() };
    _csHeight = 'mid';
    _csHigh = false;
    showCircuit({ fit: true });
}

// L'écran : les autres lieux et les drapeaux se cachent, le tiroir des
// circuits laisse la place à celui du circuit, « ‹ Carte » remplace la
// recherche.
function showCircuit({ fit }) {
    _overlay.classList.add('is-circuit');
    if (_cluster) map.removeLayer(_cluster);
    _placesHidden = false; // returnToExplore les remet
    _cs = mountCircuitScreen(_bottom, {
        space: drawerSpace,
        onRequestHeight: requestCircuitHeight,
        onFollow: followCircuit,
        onEdit: editCircuit,
        onStep: openStep,
        onChanged: () => { renderCircuit(); refreshCircuits(); },
        onDeleted: () => {
            eventBus.emit('circuit:list-updated');
            leaveCircuit();
        },
        onSeeNote: showWalkNoteOnMap,
    });
    placeDrawers();
    _cs.setHeight(_csHeight, { animate: false });
    _csLayer = createCircuitLayer(map, openStep);
    _onCircuitUpdated = () => renderCircuit();
    window.addEventListener('circuit:updated', _onCircuitUpdated);
    showCircuitContent({ fit });
}

function showCircuitContent({ fit }) {
    const points = renderCircuit();
    if (fit) fitCircuit(points);
    readStartDistance();
}

// Le circuit, son tiroir et ses lieux, tels qu'ils sont maintenant (un lieu
// coché « visité », le circuit fait ou caché, le tracé arrivé).
function renderCircuit() {
    const circuit = getActiveCircuit();
    if (!_cs || !_csLayer || !circuit) return [];
    const steps = state.currentCircuit || [];
    _cs.render(circuit, steps);
    return _csLayer.draw(circuit, steps);
}

// Le circuit cadré au-dessus de son tiroir, sous « ‹ Carte » (planche 07a).
function fitCircuit(points) {
    if (!points.length) return;
    map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [20, 72],
        paddingBottomRight: [20, drawerCover(_csHeight) + 20],
        maxZoom: 17,
        animate: false,
    });
}

// Retour d'une fiche, ou du suivi, lancés de l'écran du circuit : il revient
// comme on l'a laissé, la carte où elle était.
function resumeCircuit(hash = location.hash) {
    // Retour d'une fiche ouverte pendant le suivi : on revient sur #suivi.
    const following = !!_fwRun && hash === '#suivi';
    if ((!following && hash !== '#circuit' && hash !== '#circuit-fiche')
        || String(state.activeCircuitId) !== _csId) {
        forgetCircuit();
        return;
    }
    if (!following) {
        endFollowRun();
        _csHigh = hash === '#circuit-fiche';
        if (_csHigh) _csHeight = 'high';
        else if (_csHeight === 'high') _csHeight = 'mid';
    }
    if (_csOverSearch) _searchLevel = true; // la recherche attend sous le circuit
    showCircuit({ fit: false });
    if (_csView) map.setView(_csView.center, _csView.zoom, { animate: false });
    _csView = null;
    if (following) showFollow();
}

// Le doigt, la poignée ou « Carte » demandent une hauteur : comme le tiroir des
// circuits, remonter pose une entrée (#circuit-fiche), redescendre la retire.
function requestCircuitHeight(next) {
    if (!_cs) return;
    if (next === _csHeight) { _cs.setHeight(next); return; }
    if (next === 'high') {
        pushMobileLevel('circuit-fiche');
        _csHigh = true;
        applyCircuitHeight('high');
        return;
    }
    const leaving = _csHigh;
    _csHigh = false;
    applyCircuitHeight(next);
    if (leaving) history.back();
}

function applyCircuitHeight(next) {
    _csHeight = next;
    _cs.setHeight(next);
}

// Le tiroir visible reprend sa hauteur (l'écran a sa taille, ou en change).
function resetSheetHeight() {
    if (_cs) _cs.setHeight(_csHeight, { animate: false });
    else if (mineVisible()) _mine.setHeight(_mineHeight, { animate: false });
    else if (_drawer) _drawer.setHeight(_drawerHeight, { animate: false });
}

// Un lieu du circuit touché, sur la carte ou dans les étapes : son aperçu à la
// place du tiroir, « ÉTAPE 3 / 9 » comme dans le suivi.
function openStep(index, { pushLevel = true, reveal = true, auto = false } = {}) {
    const steps = state.currentCircuit || [];
    const feature = steps[index];
    if (!feature || !_bottom) return;
    if (!auto) keepAutoSheet();
    _fwRun?.approach?.see(String(getPoiId(feature)));
    _sheetCtx = { kind: 'step', feature, index };
    setFollowClear(false);
    openPlaceSheet(_bottom, feature, {
        lead: `ÉTAPE ${index + 1} / ${steps.length}`,
        ...sheetOptions(),
        onVisitedChange: () => renderCircuit(),
        pushLevel,
    });
    if (reveal) revealAboveSheet(feature);
}

// « ‹ Carte », ou le circuit supprimé : retour dans
// l'historique jusqu'à l'entrée d'avant le circuit ; mobileMapBack rend la
// carte comme on l'a laissée.
function leaveCircuit() {
    if (!_cs) return;
    history.go(-(1 + (_csHigh ? 1 : 0) + (isPlaceSheetOpen() ? 1 : 0)));
}

// Le circuit quitté : la carte d'avant, ses lieux, les drapeaux et le tiroir
// des circuits à sa hauteur ; le circuit se ferme (son tracé s'en va).
function returnToExplore() {
    closeSheet();
    closeCircuitScreen();
    forgetCircuit();
    if (_cluster) map.addLayer(_cluster);
    placeDrawers();
    resetSheetHeight();
    const view = _exploreView;
    _exploreView = null;
    if (view) map.setView(view.center, view.zoom, { animate: false });
    else fitDestination();
    refreshCircuits();
}

// L'écran se démonte ; le circuit reste ouvert (forgetCircuit le ferme).
function closeCircuitScreen() {
    if (_onCircuitUpdated) {
        window.removeEventListener('circuit:updated', _onCircuitUpdated);
        _onCircuitUpdated = null;
    }
    if (_csLayer) { _csLayer.remove(); _csLayer = null; }
    if (_cs) { _cs.remove(); _cs = null; }
    if (_overlay) _overlay.classList.remove('is-circuit');
}

function forgetCircuit() {
    endFollowRun();
    _openSeq++;
    _startSeq++;
    if (_csId && String(state.activeCircuitId) === _csId) eventBus.emit('circuit:clear', false);
    _csId = null;
    _csHigh = false;
    _csOverSearch = false;
    _csView = null;
}


// « départ à 2,3 km » (règle du 05/12/2026) : la position lue une fois, sans
// rien demander : la dernière de la carte, ou une lecture si elle est déjà
// autorisée. Rien loin de la destination, ni dans le navigateur d'une appli.
// La carte ne bouge pas, et pas de point bleu.
async function readStartDistance() {
    const seq = ++_startSeq;
    const first = state.currentCircuit?.[0]?.geometry?.coordinates;
    if (!first || detectInAppBrowser()) return;
    let ll = knownLatLng();
    if (!ll && await geoAlreadyGranted()) ll = await readPositionOnce();
    if (seq !== _startSeq || !_cs || !ll || isFarFromDestination(ll)) return;
    _cs.setStart(formatStartDistance(calculateDistance(ll[0], ll[1], first[1], first[0])));
}

async function geoAlreadyGranted() {
    try {
        const status = await navigator.permissions?.query({ name: 'geolocation' });
        return status?.state === 'granted';
    } catch {
        return false;
    }
}

function readPositionOnce() {
    return new Promise((resolve) => {
        if (!navigator.geolocation) { resolve(null); return; }
        navigator.geolocation.getCurrentPosition(
            (pos) => resolve([pos.coords.latitude, pos.coords.longitude]),
            () => resolve(null),
            { enableHighAccuracy: false, maximumAge: 60000, timeout: 10000 },
        );
    });
}

// ─── SUIVI (PR 5) ─────────────────────────────────────────────────────────────

// « Suivre ce circuit » : le suivi commence sur la même carte. Son entrée
// d'historique s'empile sur celle de l'écran du circuit. La position s'allume
// d'office ; à l'arrêt, elle reprend l'état d'avant (décidé le 05/12/2026).
function followCircuit() {
    const circuit = getActiveCircuit();
    if (!_cs || _fw || !circuitHasTrace(circuit)) return;
    // Dans le geste : sans lui, le navigateur ne laisserait pas sonner l'alarme.
    unlockAlarmSound();
    askCompass(); // iPhone : dans le geste, là aussi
    const track = Array.isArray(circuit.realTrack) && circuit.realTrack.length >= 2 ? circuit.realTrack : null;
    const steps = (state.currentCircuit || []).filter(f => f?.geometry?.coordinates);
    // Les lieux sur le tracé : leur point d'accès s'il y en a un (là où le tracé
    // les rejoint), sinon le lieu lui-même (comme le suivi d'aujourd'hui).
    const places = steps.map((f) => {
        const c = getAccessPoint(f) || f.geometry.coordinates;
        return [c[1], c[0]];
    });
    _fwRun = {
        track,
        steps,          // les étapes du tableau (l'index de `next`)
        tracker: track ? createWalkTracker(track, places, { guideToStart: true }) : null,
        prevPos: _posState,
        last: null,     // le dernier état du tableau, rendu au retour d'une fiche
        motion: createMotion(),
        odometer: createOdometer(), // les mètres marchés, détours compris
        course: createWalkCourse(), // le sens de la marche, pour la carte qui tourne
        hadFix: false,  // une position est arrivée depuis le début du suivi
        // Le lieu dont on approche : son aperçu s'ouvre (place-approach.js).
        approach: track ? createApproach(steps.map((f, i) => {
            const c = f.geometry.coordinates;
            return { id: String(getPoiId(f)), points: [places[i], [c[1], c[0]]] };
        }), track) : null,
        startAt: null,  // « Commencer ici » : le point du tracé d'où l'on part
        clearAfter: false, // la carte était dégagée quand l'aperçu s'est ouvert tout seul
        blocks: [],     // les passages bloqués signalés : centres des zones à éviter
        detour: null,   // le détour affiché ou en calcul (searchDetour)
    };
    setFollowActive(true);
    pushMobileLevel('suivi');
    showFollow();
    setPosState('on');
    _onFix = 'follow';
    _announceFar = true;
    _awaitingPermission = false;
    startWatch();
}

// L'écran du suivi, au début ou au retour d'une fiche (resumeCircuit).
function showFollow() {
    const circuit = getActiveCircuit();
    const first = _fwRun.track?.[0];
    _overlay.classList.add('is-follow');
    closeSheet();
    _fw = mountFollowScreen(_overlay, {
        name: circuit?.name,
        zone: first ? getZoneFromCoords(first[0], first[1]) || '' : '',
        onClose: stopFollow,
        onGuide: openFollowGuide,
        onShow: () => setFollowClear(false),
        onHelp: openGeoPermissionHelp,
        onRetry: retryPosition,
        onStartHere: startFollowHere,
        onReverse: reverseFollow,
        onKeepWay: keepFollowWay,
        onStartCar: () => openDirections(_fwRun?.last?.toStart?.point, circuit?.name || ''),
        onDetourGo: followDetour,
        onDetourSkip: skipDetourPlace,
        onDetourRetry: searchDetour,
        onDetourClose: refuseDetour,
        onMute: () => { _fwAlarm?.mute(); _fw?.setMuted(true); },
    });
    _fwAlarm = createOffTrackAlarm({ ring: playAlarm, back: playBackOnTrack });
    _fwCompass = createCompass(drawWay);
    _fwWalked = createWalkedLine(map); // sous les flèches, le pointillé et le détour
    _fwArrows = createFollowArrows(map, _fwRun.track);
    _fwLine = createGuideLine(map);
    _fwDetour = createDetourLine(map);
    _fwTurn = createMapTurn(map, trackRenderer());
    _fwWake = createWakeLock((on) => _fw?.setWake(on));
    _fwWake.start();
    _fw.setGps('acquiring');
    if (_fwRun.last) {
        _fw.setBoard(_fwRun.last, stepName);
        drawWalked();
    }
    refreshBlockButton();
    showDetour();
    _csLayer?.startAt(_fwRun.startAt);
    // Le bouton des fonds passe dans la barre du bas : sa place habituelle, en
    // haut à droite, est sous la carte du titre (essais du 18 et du 28/12/2026).
    _overlay.querySelector('#mmap-fw-ctl').appendChild(_overlay.querySelector('#mmap-layer'));
    placeAttribution();
    setPosState(_posState); // son icône pendant le suivi
}

// La croix, ou « Arrêter » : le suivi s'arrête sans rien demander, par le
// Back de l'entrée du suivi (mobileMapBack).
function stopFollow() {
    _stopConfirmed = true;
    _fw?.closeAsk();
    history.back();
}

// « Commencer ici » : sur le tracé loin du départ, la marche part de là (une
// boucle fait le tour et revient ici ; décidé par Stefan le 18/12/2026).
function startFollowHere() {
    const at = _fwRun?.last?.nearest || null;
    if (!_fwRun?.tracker?.startHere() || !_lastLatLng) return;
    // Le drapeau vient là où l'on commence : c'est aussi là qu'une boucle finit.
    _fwRun.startAt = at;
    _csLayer?.startAt(at);
    redrawArrows();
    followPosition(_lastLatLng);
}

// Parti à l'envers, « Oui, dans ce sens » : pour cette marche, le tracé, ses
// flèches et ses lieux se retournent (28/12/2026). Le circuit ne change pas.
function reverseFollow() {
    if (!_fwRun?.tracker?.reverse() || !_lastLatLng) return;
    redrawArrows();
    followPosition(_lastLatLng);
}

// Les flèches du parcours tel qu'on le fait : une boucle commencée ailleurs a
// tourné, un circuit pris à l'envers s'est retourné.
function redrawArrows() {
    _fwRun.track = _fwRun.tracker.course().prep.pts;
    _fwArrows.remove();
    _fwArrows = createFollowArrows(map, _fwRun.track);
}

// Sur le point bleu : en marchant, le sens de la marche ; à l'arrêt, vers où le
// téléphone est tourné, pour comparer avec le trait épais.
function drawWay() {
    if (!_fw || !_fwRun) return;
    const { deg } = _fwRun.course;
    const look = _fwCompass.reading;
    let way = null;
    if (deg != null && _fwRun.motion.walking(Date.now())) way = { kind: 'walk', deg };
    else if (look) way = { kind: 'beam', ...look };
    setPuckWay(_puck?.getElement?.(), way);
}

// Ce qui est fait et les prochains mètres, une fois la marche commencée. Sur un
// détour, ou avant d'en choisir un, c'est lui qui dit par où aller.
function drawWalked() {
    const { tracker, detour } = _fwRun;
    if (tracker?.along == null) { _fwWalked.clear(); return; }
    _fwWalked.show(tracker.course().prep, tracker.along, !detour);
    _fwArrows.passed(tracker.along);
}

// « Non » : le tableau attend qu'on revienne sur ses pas.
function keepFollowWay() {
    _fwRun?.tracker?.keepWay();
    if (_lastLatLng) followPosition(_lastLatLng);
}

// « Arrêter le suivi ? », posée par un Back qui arrêterait le suivi.
function askStopFollow() {
    setFollowClear(false);
    _fw.askStop({
        done: _fwRun?.last?.walked || 0,
        onContinue: () => _fw.closeAsk(),
        onStop: stopFollow,
    });
}

function stepName(index) {
    const steps = (state.currentCircuit || []).filter(s => s?.geometry?.coordinates);
    return stepNames(steps.map((f) => getPatrimonialName(f)))[index] || '';
}

// Le « ? » : l'aide couvre l'écran ; un Back la referme, la marche continue.
function openFollowGuide() {
    _fwGuide = openHelpPanel({ ...GUIDE_SUIVI, onClose: () => { _fwGuide = null; } });
}

// ─── LA CARTE DÉGAGÉE ─────────────────────────────────────────────────────────
// Un toucher dans le vide retire la barre et replie le tableau sur une ligne ;
// un autre les ramène (idée de Stefan d'après Wikiloc, 28/12/2026). Ils
// reviennent aussi seuls quand il y a quelque chose à lire ou à décider.

const DOUBLE_TAP_MS = 260; // le double toucher zoome : on attend le second

function dropMapTap() {
    clearTimeout(_mapTap);
    _mapTap = null;
}

function onMapTap(e) {
    // Un bouton de l'écran qui se redessine quand on le touche (une puce de
    // filtre) n'est plus dans la page : Leaflet le prend pour la carte. Le
    // chemin de l'événement, lui, passe toujours par l'écran.
    if (e?.originalEvent?.composedPath?.().includes(_overlay)) return;
    dropMapTap();
    _mapTap = setTimeout(() => {
        _mapTap = null;
        if (_fw) setFollowClear(!_fwClear);
        else if (_bare) { if (!isPlaceSheetOpen()) history.back(); }
        else if (canBare()) bareMap();
    }, DOUBLE_TAP_MS);
}

// Hors du suivi (note de Stefan, 31/12/2026) : la recherche, le tiroir et le
// dock s'effacent ; restent les lieux, la position et les fonds. L'aperçu d'un
// lieu s'ouvre sans les ramener. Pas pendant qu'on prépare un circuit : un
// toucher involontaire cacherait ses étapes.
const BARE_LEVEL = '#degagee';

function canBare() {
    return _active && !!_overlay && !isComposing() && !_toMine && !isPlaceSheetOpen()
        && !_filtersLevel && !_noteLevel && shownHeight() !== 'high'
        && (_cs ? location.hash === '#circuit' : !_searchLevel && ['', '#carte'].includes(location.hash));
}

function bareMap() {
    _bareBase = location.hash || '#carte';
    pushMobileLevel(BARE_LEVEL.slice(1));
    hideMapToast();
    setBare(true);
    void explainBare();
}

function setBare(on) {
    if (on === _bare) return;
    _bare = on;
    _overlay?.classList.toggle('is-bare', on);
    if (!on) {
        // L'écran a pu changer de taille, et la carte bouger, pendant ce temps.
        resetSheetHeight();
        refreshHere();
    }
    placeAttribution();
}

// Le geste ne se devine pas : dit une fois, la première.
async function explainBare() {
    if (await getAppState('bareMapExplained')) return;
    if (!_bare) return;
    showMapToast({ icon: 'maximize', title: 'Carte en plein écran', text: 'Touchez la carte pour tout ramener.' });
    await saveAppState('bareMapExplained', true);
}

function setFollowClear(on) {
    // Rien à dégager sans tableau, ni sous un aperçu ou une question.
    if (on && (!_fwRun?.last || _fwRun.last.askReverse || !_fw.hasBoard() || _fw.isAsking() || isPlaceSheetOpen())) return;
    if (on === _fwClear) return;
    _fwClear = on;
    _overlay?.classList.toggle('is-clear', on);
    placeAttribution();
}

// Ce qui ramène le tableau et la barre, quand cela arrive.
function followNews(run, s) {
    return [
        !!s?.off, !!s?.askReverse, !!s?.canStartHere, !!run.detour && !run.detour.following,
        !!s && !s.toStart && !s.off && !s.detour && !s.next,
    ];
}

// L'écran du suivi se démonte ; le suivi reste (une fiche le quitte), ou
// s'arrête (endFollowRun).
function closeFollowScreen() {
    if (!_fw) return;
    setFollowClear(false);
    _fwWake.stop();
    _fwAlarm.stop();
    _fw.remove();
    _fwArrows.remove();
    _fwWalked.remove();
    _fwCompass.stop();
    setPuckWay(_puck?.getElement?.(), null);
    _fwLine.remove();
    _fwDetour.remove();
    if (_fwRun) _fwRun.turned = !!_fwTurn.pivot; // rendu au retour d'une fiche
    _fwTurn.remove();
    _fwTurn = null;
    _turnDrag = false;
    _fw = null;
    _fwArrows = null;
    _fwWalked = null;
    _fwCompass = null;
    _fwLine = null;
    _fwDetour = null;
    _fwWake = null;
    _fwAlarm = null;
    if (_overlay) {
        _overlay.classList.remove('is-follow');
        // Le bouton des fonds retrouve sa place, en haut à droite.
        _overlay.querySelector('.mmap-top').appendChild(_overlay.querySelector('#mmap-layer'));
        placeAttribution();
    }
}

// La croix, ou le Back : l'écran du circuit revient comme on l'a laissé, la
// carte reste où elle est.
function endFollow() {
    closeSheet();
    closeFollowScreen();
    endFollowRun();
}

// Le suivi est fini : la position reprend l'état d'avant lui. Éteinte avant,
// elle s'éteint ; allumée, elle reste, et l'icône reprend son état.
function endFollowRun() {
    if (!_fwRun) return;
    const prev = _fwRun.prevPos;
    _csLayer?.startAt(null);
    _fwRun.detour?.abort?.abort();
    _fwRun = null;
    _stopConfirmed = false;
    setFollowActive(false);
    announceUpdate(); // une mise à jour arrivée pendant la marche
    _onFix = null;
    if (prev === 'off') turnOff();
    else if (_posState !== 'off') setPosState(prev);
}

// Une position pendant le suivi : le tableau, le pointillé, puis la carte.
function followPosition(ll) {
    const run = _fwRun;
    run.hadFix = true;
    run.at = ll;
    _fw.setGps('live');
    const wasGuided = !!run.last?.toStart;
    const wasAsked = !!run.last?.askReverse;
    const before = followNews(run, run.last);
    const s = run.tracker ? boardState(run, ll) : null;
    run.last = s;
    // Sur le tracé, son sens ; ailleurs (détour compris), celui des derniers mètres.
    const onTrack = s && !s.off && !s.toStart && !s.backwards && !run.detour?.following && run.tracker.along != null;
    run.course.update(ll, onTrack ? { prep: run.tracker.course().prep, along: run.tracker.along } : null);
    run.motion.update(ll, Date.now());
    // Compté dès que la marche a commencé, sur le tracé ou non.
    if (s && run.tracker.along != null) {
        run.odometer.update(ll, Date.now(), { accuracy: _lastAcc, along: onTrack ? run.tracker.along : null });
    }
    if (s) s.walked = run.odometer.total;
    drawWay();
    _fw.setBoard(s, stepName);
    if (s?.askReverse && !wasAsked) buzzApproach();
    if (_fwClear && followNews(run, s).some((v, i) => v && !before[i])) setFollowClear(false);
    refreshBlockButton();
    leaveDetourOnceBack();
    drawWalked();
    // Le détour s'éloigne du circuit et l'on est dessus : on le suit, bouton
    // touché ou pas. La carte ne quitte la vue d'ensemble qu'en chemin.
    if (run.detour?.following) {
        if (!run.detour.engaged && run.detour.walked >= DETOUR_ENGAGED_M) followDetour();
        _fw.setDetour(detourView(run.detour));
    }
    // Hors du tracé, ou du détour suivi (pas en allant au départ) : le son, puis son rappel.
    const off = !!(s?.off && !s.toStart);
    _fwAlarm.set(off);
    if (!off) _fw.setMuted(false);
    approachPlace(run, ll, s);
    const far = isFarFromDestination(ll);
    // Pas de pointillé de l'autre bout du monde : la carte reste sur la
    // destination (planche 09).
    if (far) _fwLine.clear();
    else if (s?.toStart) _fwLine.toStart(ll, s.toStart.point);
    else if (s?.off) _fwLine.offTrack(ll, s.nearest);
    else _fwLine.clear();

    const next = _onFix;
    _onFix = null;
    const announce = _announceFar;
    _announceFar = false;
    if (next === 'follow') {
        if (far) {
            setPosState('free');
            if (announce) showFarToast(ll);
            return;
        }
        // Avant le tracé : la position et le départ, ensemble (décidé le
        // 06/12/2026). Déjà sur le tracé : vers la position, comme aujourd'hui.
        if (s?.toStart) fitGuide(ll, s.toStart.point);
        else flyToPosition(ll);
        return;
    }
    if (next === 'go') { recenterFollow(); return; }
    // Ouvert tout seul, l'aperçu n'arrête pas la carte : elle suit au-dessus de lui.
    if (_posState !== 'on' || (isPlaceSheetOpen() && !_sheetAuto)) return;
    if (_turnDrag || map.touchZoom?._zooming) return; // un doigt sur la carte
    if (s?.toStart && !far) {
        // Les deux restent en vue jusqu'au tracé.
        const visible = visibleBounds(currentCover());
        if (!visible || !visible.contains(ll) || !visible.contains(s.toStart.point)) fitGuide(ll, s.toStart.point);
        return;
    }
    // Le tracé rejoint : la carte quitte le cadre du guidage pour la position,
    // au zoom de la marche, comme un suivi qui commence sur le tracé.
    if (wasGuided && s && !s.toStart) { flyToPosition(ll); return; }
    if (turnMap()) {
        map.panTo(centerFor(ll, map.getZoom()), { animate: true, duration: 0.5 });
        return;
    }
    if (!followBounds().contains(ll)) map.panTo(centerFor(ll, map.getZoom()), { animate: true, duration: 0.5 });
}

// ─── LA CARTE DANS LE SENS DE LA MARCHE ───────────────────────────────────────
// Deux positions, comme Wikiloc (Stefan, 27/12/2026) : nord en haut, ou le sens
// de la marche en haut (walk-course.js), la position plus bas sur l'écran pour
// voir devant soi. L'icône de position passe de l'une à l'autre ; le choix reste
// d'un suivi à l'autre. La carte déplacée au doigt revient nord en haut.

const AHEAD_KEY = 'hw_follow_ahead';
const AHEAD_SHARE = 0.7;       // la position, à cette hauteur de la partie visible
const BUTTONS_COVER = 100;     // px, les boutons posés au-dessus d'un aperçu

function wantsAhead() {
    try { return localStorage.getItem(AHEAD_KEY) === '1'; } catch { return false; }
}

function setWantsAhead(on) {
    try { localStorage.setItem(AHEAD_KEY, on ? '1' : '0'); } catch { /* stockage fermé */ }
}

// Pas en allant au départ (la carte cadre la position et lui), ni loin des lieux.
function canTurn() {
    return !!_fwTurn && !!_lastLatLng && !_fwRun?.last?.toStart && !isFarFromDestination(_lastLatLng);
}

// Tourne la carte si elle doit l'être ; dit si elle l'est.
function turnMap() {
    if (_posState !== 'on' || !wantsAhead() || !canTurn()) {
        _fwTurn?.north();
        return false;
    }
    turnAhead();
    return true;
}

function turnAhead() {
    const size = map.getSize();
    const top = headBottom();
    const bottom = size.y - currentCover() - (isPlaceSheetOpen() ? BUTTONS_COVER : 0);
    _fwTurn.pivotAt({ x: size.x / 2, y: top + Math.max(0, bottom - top) * AHEAD_SHARE });
    if (_fwRun.course.deg != null) _fwTurn.to(_fwRun.course.deg);
}

// Retour d'une fiche, la carte à sa taille : tournée comme avant, sur la
// dernière position (la prochaine n'est pas encore arrivée).
function resumeTurned() {
    _fwRun.turned = false;
    turnAhead();
    const zoom = map.getZoom();
    map.setView(centerFor(_fwRun.at, zoom), zoom, { animate: false });
}

// Le doigt se lève. Deux doigts pour zoomer : le premier a pu glisser un peu,
// la carte reste tournée.
function onTurnDragEnd() {
    if (!_turnDrag) return;
    setTimeout(() => {
        if (!_turnDrag) return;
        _turnDrag = false;
        if (!map.touchZoom?._zooming) setPosState('free');
    }, 60);
}

// ─── À L'APPROCHE D'UN LIEU ───────────────────────────────────────────────────
// Son aperçu s'ouvre à 30 m, une fois, et se referme en s'éloignant
// (place-approach.js). Il ne prend pas d'entrée d'historique tant qu'on n'y
// touche pas : personne n'a demandé à l'ouvrir. « Note » reste au-dessus de lui.

const APPROACH_ACC_M = 40; // une position moins sûre n'annonce rien

function approachPlace(run, ll, s) {
    if (!run.approach || !s) return;
    const sheet = _bottom.querySelector('.pv-sheet');
    if (sheet?.matches('.is-dragging, .is-settling')) return;
    const quiet = s.off || !!s.toStart || !!run.detour || _noteLevel || _fw.isAsking()
        || (sheet && !_sheetAuto) || _lastAcc > APPROACH_ACC_M;
    const change = run.approach.update(ll, quiet);
    if (change?.close) {
        closeSheet();
        if (run.clearAfter && !followNews(run, s).some(Boolean)) setFollowClear(true);
    }
    if (!change?.open) return;
    const index = (state.currentCircuit || []).findIndex(f => String(getPoiId(f)) === change.open);
    if (index < 0) return;
    // La carte était dégagée : elle le sera de nouveau, l'aperçu refermé.
    if (!_sheetAuto) run.clearAfter = _fwClear;
    openStep(index, { pushLevel: false, reveal: false, auto: true });
    _bottom.classList.add('is-auto');
    // Touché (écouter, lire) : il reste. « Visité » ne le retient pas.
    if (!_sheetAuto) {
        _bottom.querySelector('.pv-sheet')?.addEventListener('click', (e) => {
            if (!e.target.closest('#pv-visited')) keepAutoSheet();
        });
    }
    _sheetAuto = true;
    buzzApproach();
}

function releaseAutoSheet() {
    if (!_sheetAuto) return;
    _sheetAuto = false;
    _bottom?.classList.remove('is-auto');
    _fwRun?.approach?.release();
}

// Le marcheur s'en sert : c'est un aperçu comme un autre, que le Back ferme.
function keepAutoSheet() {
    if (!_sheetAuto) return;
    releaseAutoSheet();
    pushMobileLevel('sheet');
}

// ─── PASSAGE BLOQUÉ ───────────────────────────────────────────────────────────
// Un geste devant l'obstacle (validé par Stefan le 27/12/2026, après la balade
// de Farciennes) : la note part avec l'endroit exact, et un détour vers le
// prochain lieu s'affiche. Le circuit n'est pas modifié. Calcul : blocked-way.js.

// Marché sur le détour sans toucher « Suivre le détour » : la carte le suit.
const DETOUR_ENGAGED_M = 40;

// L'état du tableau : le circuit ; ou le détour, tant qu'on le suit (27/12/2026).
// Le circuit attend alors là où on l'a quitté : ni « Hors du tracé », ni retour
// vers l'endroit bloqué. Rejoint plus loin, il reprend de là.
function boardState(run, ll) {
    const { tracker } = run;
    const d = run.detour;
    let w = d?.walk ? d.walk.update(ll) : null;
    if (w && d.following && w.back != null) {
        tracker.resumeAt(w.back);
        clearDetour();
        showMapToast({ icon: 'check', title: 'De retour sur le circuit' });
        w = null;
    }
    if (!run.detour?.following) {
        const s = tracker.update(ll);
        if (!w || w.off || !s.off || s.toStart) return s;
        d.following = true; // sur le détour, et plus sur le circuit
    }
    const { prep } = tracker.course();
    const done = run.last?.done || 0;
    const base = { done, share: run.last?.share || 0, next: null, toStart: null, canStartHere: false, detour: true };
    // Un autre détour se calcule, pour l'avoir trouvé bloqué lui aussi.
    if (!w) return { ...base, left: run.last?.left || 0, off: false };
    d.left = w.left;
    d.start ??= w.along;
    d.walked = w.along - d.start;
    return {
        ...base, left: w.left + Math.max(0, prep.total - d.target.along),
        off: w.off, offM: w.offM, nearest: w.nearest, direction: w.direction,
    };
}

// Une fois la marche commencée : avant, il n'y a ni « devant » ni prochain lieu.
function refreshBlockButton() {
    const btn = _overlay?.querySelector('#mmap-fw-block');
    // Grisé, pas caché : les autres boutons de la barre ne bougent pas.
    btn?.setAttribute('aria-disabled', String(_fwRun?.tracker?.along == null));
}

async function reportBlockedWay() {
    const run = _fwRun;
    if (!_fw) return;
    if (run?.tracker?.along == null) {
        showMapToast({ icon: 'info', title: '« Bloqué » sert une fois la marche commencée.' });
        return;
    }
    if (!_lastLatLng || Date.now() - _lastFixAt >= NOTE_FRESH_MS) {
        showMapToast({ icon: 'locate', title: 'Position pas encore disponible…', text: 'Rien n\'est noté : réessayez dans un instant.' });
        return;
    }
    const here = _lastLatLng;
    const { prep } = run.tracker.course();
    let after = run.tracker.alongOf(here);
    // Bloqué sur le détour lui-même : l'obstacle est devant soi sur le détour,
    // et l'on vise toujours au-delà du premier endroit.
    const walk = run.detour?.following ? run.detour.walk : null;
    const at = walk?.update(here);
    const onDetour = !!at && !at.off;
    let block;
    if (onDetour) {
        block = blockAhead(here, walk.prep, at.along);
        after = run.detour.after;
    } else {
        block = blockAhead(here, prep, after);
        if (block) after = block.along;
    }
    const known = !!block && isKnownBlock(run.blocks, block.point);
    if (block && !known) run.blocks.push(block.point);
    if (!known) void saveBlockedNote(here, _lastAcc);
    const from = Math.max(after, onDetour ? run.detour.target?.along ?? 0 : 0);
    run.detour?.abort?.abort();
    const targets = block ? detourTargets(run.tracker.course(), after, run.blocks).filter((t) => t.along >= from) : [];
    // following : on le suit (alarme et tableau) ; engaged : la carte aussi.
    run.detour = {
        after, targets, target: targets[0] || null, track: null, status: 'none',
        walk: null, following: !!run.detour?.following, engaged: false,
    };
    void searchDetour();
}

async function saveBlockedNote(latLng, accuracy) {
    const circuit = getActiveCircuit();
    try {
        const how = await addWalkNote(newWalkNote({
            text: 'Passage bloqué',
            mapId: state.currentMapId,
            latLng,
            accuracy,
            circuit: circuit ? { id: circuit.id, name: circuit.name } : null,
        }));
        if (!_active) return;
        showMapToast({
            icon: 'check',
            title: 'Passage bloqué noté',
            text: how === 'sent' ? 'Envoyé vers le PC.' : how === 'pending' ? 'La note partira dès qu\'il y aura du réseau.' : 'Note gardée sur ce téléphone.',
        });
    } catch (e) {
        console.error('[WalkNotes] passage bloqué non noté :', e);
        showMapToast({ icon: 'alert-triangle', title: 'Note non enregistrée', text: 'Réessayez avec « Note ».' });
    }
}

// Le détour vers le lieu visé, de la position du moment.
async function searchDetour() {
    const run = _fwRun;
    const d = run?.detour;
    if (!d) return;
    d.abort?.abort();
    d.track = null;
    d.walk = null;
    d.engaged = false;
    d.start = undefined;
    // Sans détour à suivre, le tableau et l'alarme reviennent au circuit.
    if (!d.target) { d.status = 'none'; d.following = false; showDetour(); return; }
    if (isOffline()) { d.status = 'network'; d.following = false; showDetour(); return; }
    const abort = new AbortController();
    d.abort = abort;
    d.status = 'loading';
    showDetour();
    const here = _lastLatLng;
    const lonLat = (p) => [p[1], p[0]];
    try {
        const saved = getActiveCircuit()?.routing;
        const res = await routePoints([lonLat(here), lonLat(d.target.point)], {
            routing: saved ? { variant: saved.variant, force: saved.force } : undefined,
            nogos: zonesToAvoid(here, run.blocks),
            patient: true,
            signal: abort.signal,
        });
        if (abort.signal.aborted) return;
        d.track = res.realTrack;
        d.meters = res.distanceKm * 1000;
        d.left = d.meters;
        d.walk = createDetourWalk(res.realTrack, run.tracker.course().prep, d.after, d.target);
        d.status = 'ready';
    } catch (e) {
        if (abort.signal.aborted) return;
        console.warn('[Détour]', e.message);
        d.status = e.kind === 'network' || e.kind === 'busy' ? e.kind : 'refused';
        d.following = false;
    }
    if (_fwRun !== run || run.detour !== d) return;
    showDetour();
    if (d.track && _fw) fitDetour(d.track);
}

// « Passer ce lieu » : lui aussi inaccessible, le détour vise le suivant.
function skipDetourPlace() {
    const d = _fwRun?.detour;
    if (!d) return;
    d.targets = d.targets.slice(1);
    d.target = d.targets[0] || null;
    void searchDetour();
}

function clearDetour() {
    if (!_fwRun?.detour) return;
    _fwRun.detour.abort?.abort();
    _fwRun.detour = null;
    showDetour();
}

// « Suivre le détour » : la carte quitte la vue d'ensemble et suit la position.
function followDetour() {
    const d = _fwRun?.detour;
    if (!d?.walk) return;
    const already = d.following;
    d.following = true;
    d.engaged = true;
    _fw.setDetour(detourView(d));
    if (!_lastLatLng) return;
    if (!already) followPosition(_lastLatLng);
    if (isPlaceSheetOpen()) return;
    setPosState('on');
    flyToPosition(_lastLatLng);
}

// La croix : le tableau et l'alarme reviennent au circuit, tout de suite.
function refuseDetour() {
    const following = _fwRun?.detour?.following;
    clearDetour();
    if (following && _lastLatLng) followPosition(_lastLatLng);
}

// De retour sur le circuit, après l'endroit bloqué, sans avoir suivi le détour.
function leaveDetourOnceBack() {
    const run = _fwRun;
    if (!run.detour || run.detour.following || !run.last || run.last.off) return;
    if (run.tracker.along > run.detour.after + BLOCK_RADIUS_M) clearDetour();
}

function detourView(d) {
    const to = !d.target ? '' : d.target.index == null ? 'l\'arrivée' : `${d.target.index + 1} · ${stepName(d.target.index)}`;
    const skip = d.targets.length > 1;
    switch (d.status) {
        case 'loading': return { text: `Recherche d'un détour vers ${to}…` };
        case 'ready': return {
            text: d.following
                ? `Détour : encore ${formatDistance(d.left)} vers ${to}`
                : `Détour de ${formatDistance(d.meters)} vers ${to}`,
            go: !d.engaged,
            skip,
        };
        case 'network': return {
            text: isOffline() ? 'Pas de réseau : pas de détour.' : 'Le calcul du détour ne répond pas.',
            retry: true,
        };
        case 'busy': return { text: 'Le calcul d\'itinéraire est trop demandé en ce moment.', retry: true };
        case 'refused': return { text: `Pas de détour trouvé vers ${to}.`, retry: true, skip };
        default: return { text: 'Pas de détour à proposer d\'ici.' };
    }
}

function showDetour() {
    if (!_fw) return;
    const d = _fwRun?.detour;
    _fw.setDetour(d ? detourView(d) : null);
    _fwDetour.show(d?.track || null, d ? _fwRun.blocks : []);
}

// Le détour en entier ; la carte reste libre, l'icône de position la ramène.
function fitDetour(track) {
    const size = map.getSize();
    if (!size || !(size.y > 0) || isPlaceSheetOpen()) return;
    setPosState('free');
    map.fitBounds(L.latLngBounds(track), {
        paddingTopLeft: [32, headBottom() + 32],
        paddingBottomRight: [80, currentCover() + 48],
        maxZoom: 17,
        animate: true,
        duration: 0.5,
    });
}

// La position et le départ cadrés entre la carte du titre et le bas de
// l'écran, à côté des boutons.
function fitGuide(ll, start) {
    const size = map.getSize();
    if (!size || !(size.y > 0)) return;
    _fwTurn?.north();
    map.fitBounds(L.latLngBounds([ll, start]), {
        paddingTopLeft: [32, headBottom() + 32],
        paddingBottomRight: [80, currentCover() + 48],
        maxZoom: 17,
        animate: true,
        duration: 0.5,
    });
}

// L'icône touchée pendant le suivi : la carte revient sur la position (et le
// départ, avant le tracé). Elle ne coupe jamais la position (planche 09).
function recenterFollow() {
    const ll = _lastLatLng;
    if (!ll) {
        _onFix = 'go';
        showMapToast({ icon: 'locate', title: 'Position pas encore disponible…' });
        return;
    }
    const s = _fwRun?.last;
    if (s?.toStart && !isFarFromDestination(ll)) fitGuide(ll, s.toStart.point);
    else flyToPosition(ll);
}

// Bloquée, introuvable, ou perdue longtemps, pendant le suivi : l'encadré du
// suivi d'aujourd'hui, qui reste (« Comment faire ? », « Réessayer »).
function followGpsError(err) {
    if (isGeoBlocked(err) || inAppGeoSentence()) {
        stopWatch();
        removePuck();
        _fwLine.clear();
        _awaitingPermission = true;
        setFollowClear(false);
        _fwAlarm.stop(); // pas le son du retour : on n'a pas rejoint le tracé
        _fw.setGps('blocked');
        return;
    }
    if (!_hadFix) {
        setFollowClear(false);
        _fw.setGps('unavailable');
        return;
    }
    _gpsErrStreak++;
    if (_gpsErrStreak >= GPS_LOSS_STREAK) {
        removePuck();
        _fwAlarm.stop(); // plus de position : plus de rappel, ni son du retour
        _fw.setGps('acquiring');
    }
}

// Nouvel essai : « Réessayer », ou la position de nouveau autorisée.
function retryPosition() {
    if (!_fw) { turnOn({ quiet: true }); return; }
    _awaitingPermission = false;
    _onFix = _fwRun.hadFix ? null : 'follow';
    _fw.setGps('acquiring');
    startWatch();
}

// « Nouveau lieu », en bas à gauche, sur la carte comme pendant le suivi
// (« Ajout » du dock jusqu'au 19/12/2026) : la fenêtre « Nouveau lieu » sur la carte, sans la quitter, puis
// l'éditeur du lieu, celui du PC, le nom vide (essai de la Belle-Motte,
// 18/12/2026 : « Nouveau Lieu » à effacer, puis « Éditer » à toucher pour
// compléter la fiche). Annulé, on reste sur la carte, sans lieu créé ;
// enregistré, le lieu ouvre sa fiche, posée sur la carte comme celle de
// l'aperçu (le suivi continue dessous ; le Back y revient).
async function addPlace() {
    if (!_active) return;
    const position = await showNewPlaceModal();
    if (!position || !_active) return;
    // Un lieu existe déjà tout près ? « Ouvrir ce lieu » ouvre sa fiche.
    const answer = await askNearbyBeforeCreate(position.latitude, position.longitude);
    if (answer === 'cancel' || !_active) return;
    if (answer === 'opened') {
        leaveMapFor('fiche');
        return;
    }
    // Lieu de terrain (admin) : caché aux visiteurs, à valider, avec le circuit
    // suivi s'il y en a un (terrain-mark.js ; sans effet pour un visiteur).
    const followed = _fwRun ? getActiveCircuit() : null;
    RichEditor.openForCreate(position.latitude, position.longitude, [], {
        terrain: { circuit: followed ? { id: followed.id, name: followed.name, nextStep: nextStepNow() } : null },
        onCreated: (index) => {
            if (!_active) return;
            leaveMapFor('fiche');
            openDetailsPanel(index, null, false, { onMobileClose: () => history.back() });
        },
    });
}

// La prochaine étape du suivi, pour le lieu créé maintenant (« À traiter » le
// placera avant elle dans le circuit, PR C2 du 19/12/2026) ; TERRAIN_END s'il
// les a toutes passées. Rien hors du tracé, avant le départ ou dans l'autre sens :
// le PC calcule.
function nextStepNow() {
    const s = _fwRun?.last;
    if (!s || s.off || s.toStart || s.detour || s.backwards || _fwRun.tracker?.reversed) return null;
    if (!s.next) return TERRAIN_END;
    const step = _fwRun.steps?.[s.next.index];
    return step ? String(getPoiId(step)) : null;
}

// ─── NOTE DE BALADE ───────────────────────────────────────────────────────────
// « Saisie sur le terrain », PR B1 (validée par Stefan le 19/12/2026) : un
// texte, avec l'endroit, l'heure et le circuit suivi ajoutés tout seuls.
// Feuille : walk-note-sheet.js ; enregistrement et envoi : walk-notes.js.

const NOTE_FRESH_MS = 60000; // au-delà, la dernière position ne vaut plus pour l'endroit

async function takeNote() {
    if (!_active || _noteLevel) return;
    const followed = _fwRun ? getActiveCircuit() : null;
    const fresh = _lastLatLng && Date.now() - _lastFixAt < NOTE_FRESH_MS;
    _noteBase = location.hash;
    pushMobileLevel('note');
    _noteLevel = true;
    const result = await openWalkNoteSheet(_overlay, {
        circuitName: followed?.name || null,
        position: fresh ? { latLng: _lastLatLng, accuracy: _lastAcc } : null,
        locate: locateOnce,
    });
    // Fermée par ses boutons : son entrée d'historique s'en va par le Back
    // (mobileMapBack), qui ne trouve plus rien à fermer.
    if (_noteLevel) history.back();
    if (!result || !_active) return;
    const note = newWalkNote({
        text: result.text,
        mapId: state.currentMapId,
        latLng: result.position?.latLng || null,
        accuracy: result.position?.accuracy ?? null,
        circuit: followed ? { id: followed.id, name: followed.name } : null,
    });
    let how;
    try {
        how = await addWalkNote(note);
    } catch (e) {
        console.error('[WalkNotes] note non enregistrée :', e);
        showMapToast({ icon: 'alert-triangle', title: 'Note non enregistrée', text: 'Réessayez.' });
        return;
    }
    if (!_active) return;
    if (how === 'sent') {
        showMapToast({ icon: 'check', title: 'Note enregistrée', text: 'Envoyée vers le PC.' });
    } else if (how === 'pending') {
        showMapToast({ icon: 'cloud-off', title: 'Note gardée sur le téléphone', text: 'Elle partira dès qu\'il y aura du réseau.' });
    } else {
        showMapToast({ icon: 'check', title: 'Note enregistrée', text: 'Gardée sur ce téléphone.' });
    }
}

// La position pour une note, quand la carte n'en a pas de fraîche : une
// lecture, sans rien demander de plus que la carte (null si refusée ou trop longue).
function locateOnce() {
    return new Promise((resolve) => {
        if (!navigator.geolocation?.getCurrentPosition) { resolve(null); return; }
        navigator.geolocation.getCurrentPosition(
            (pos) => resolve({ latLng: [pos.coords.latitude, pos.coords.longitude], accuracy: pos.coords.accuracy }),
            () => resolve(null),
            { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
        );
    });
}

// Le compte des notes qui attendent le réseau (admin), sur les deux boutons « Note ».
async function refreshNoteBadge() {
    const n = await pendingWalkNotes().catch(() => 0);
    if (!_overlay) return;
    _overlay.querySelectorAll('[data-note-badge]').forEach((b) => {
        b.hidden = !n;
        b.textContent = n ? String(n) : '';
    });
    const label = n ? `Prendre une note (${n} en attente de réseau)` : 'Prendre une note';
    _overlay.querySelectorAll('#mmap-fw-note, #mmap-dock-note').forEach((btn) => btn.setAttribute('aria-label', label));
}

// ─── FILTRES ──────────────────────────────────────────────────────────────────

// Bande « Filtres actifs » sous la recherche (planche 05) : une puce par
// filtre, de la même source que la bande du PC (getActiveFilters), sans le mot
// « Filtres actifs » devant ; un point sur le bouton Filtre du dock.
function refreshFilterUi() {
    if (!_overlay) return;
    const filters = getActiveFilters();
    const band = _overlay.querySelector('#mmap-band');
    band.hidden = filters.length === 0;
    band.innerHTML = filters.length === 0 ? '' : filters.map(chipHtml).join('')
        + '<button type="button" class="mmap-band-clear" data-clear>Tout réinitialiser</button>';
    createIcons({ icons: appIcons, root: band });
    refreshDockDot();
}

// Le point sur « Filtre » : un filtre actif, des lieux ou des circuits (la
// zone, commune aux deux, ne compte qu'une fois).
function refreshDockDot() {
    if (!_overlay) return;
    const n = getActiveFilters().length + getActiveCircuitFilters().length
        - (state.activeFilters?.zone ? 1 : 0);
    const btn = _overlay.querySelector('#mmap-dock-filter');
    btn.querySelector('.mmap-dock-dot').hidden = n === 0;
    if (n > 0) btn.setAttribute('aria-label', `Filtre, ${n} actif${n > 1 ? 's' : ''}`);
    else btn.removeAttribute('aria-label');
    // Carte dégagée : sans ce rappel, on croirait que des lieux manquent.
    const mark = _overlay.querySelector('#mmap-bare-filter');
    mark.hidden = n === 0;
    mark.setAttribute('aria-label', `${n} filtre${n > 1 ? 's actifs' : ' actif'}. Tout ramener`);
}

// La puce entière retire son filtre, d'un toucher.
function chipHtml({ id, section, label: name }) {
    const label = id === 'zone' && getZoneAroundKm() > 0 ? `Zone : ${zoneWithAround(state.activeFilters.zone)}` : name;
    const ico = section === 'categories' ? `<span class="mmap-chip-ico">${getIconHtml(label)}</span>` : '';
    return `<button type="button" class="mmap-chip" data-remove="${escapeHtml(id)}"`
        + ` aria-label="Retirer le filtre ${escapeHtml(label)}">`
        + `${ico}<span>${escapeHtml(label)}</span><i data-lucide="x"></i></button>`;
}

// ─── TIROIR DES CIRCUITS ET DRAPEAUX DE DÉPART ────────────────────────────────

function buildDrawer(resume) {
    _drawer = mountCircuitDrawer(_bottom, {
        space: drawerSpace,
        onRequestHeight: requestDrawerHeight,
        onOpen: (id) => openCircuit(id),
        onToggled: refreshCircuits,
        onFilters: () => openFilters('circuits'),
        onRemoveFilter: (id) => { if (removeCircuitFilter(id)) circuitFiltersChanged(id === 'zone'); },
        onResetFilters: () => {
            const zone = !!state.activeFilters?.zone;
            resetCircuitFilters();
            circuitFiltersChanged(zone);
        },
    });
    // À mi-hauteur à l'ouverture. Au retour d'un circuit ouvert depuis lui, la
    // hauteur où on l'avait laissé : remonté, le Back a retrouvé l'entrée #liste.
    if (!resume) _drawerHeight = 'mid';
    else if (_csId) { /* sous l'écran d'un circuit : sa hauteur reste */ }
    else if (location.hash === '#liste') _drawerHeight = 'high';
    else if (_drawerHeight === 'high') _drawerHeight = 'mid';
    _listLevel = _drawerHeight === 'high';
    _drawer.setHeight(_drawerHeight, { animate: false });
}

// La place du tiroir : la hauteur de l'écran, le dock dessous ; remonté, il
// s'arrête 8 px sous le haut de l'écran (planche 03), marge du téléphone
// comprise (la recherche est à 12 px de cette marge).
function drawerSpace() {
    const top = _overlay.querySelector('.mmap-top');
    const dock = _overlay.querySelector('.mmap-dock');
    return {
        screen: _overlay.clientHeight,
        below: dock ? dock.offsetHeight : 0,
        above: top ? Math.max(8, top.offsetTop - 4) : 8,
    };
}

function buildStarts() {
    _starts = createStartLayer(map, (id) => openCircuit(id));
    _onCircuitsChanged = () => { refreshCircuits(); refreshSearch(); };
    eventBus.on('circuit:list-updated', _onCircuitsChanged);
    refreshCircuits();
}

// Le doigt, la poignée ou « Carte » demandent une hauteur. Remonter pose
// l'entrée #liste ; quitter le tiroir remonté la retire : le Back qui suit
// trouve #carte sans tiroir remonté, et ne fait rien d'autre (mobileMapBack).
function requestDrawerHeight(next) {
    if (!_drawer) return;
    if (next === _drawerHeight) { _drawer.setHeight(next); return; }
    if (next === 'high') {
        pushMobileLevel('liste');
        _listLevel = true;
        applyDrawerHeight('high');
        return;
    }
    const leaving = _listLevel;
    _listLevel = false;
    applyDrawerHeight(next);
    if (leaving) history.back();
}

// Le Back, tiroir remonté : il revient à mi-hauteur, comme avec « Carte ».
function lowerList() {
    _listLevel = false;
    applyDrawerHeight('mid');
}

function applyDrawerHeight(next) {
    _drawerHeight = next;
    _drawer.setHeight(next);
    refreshHere();
}

// Les filtres des circuits, ou les circuits eux-mêmes, ont changé : les
// drapeaux et la liste suivent.
function refreshCircuits() {
    if (!_active || !_drawer) return;
    _circuits = filterCircuits();
    refreshDockDot();
    if (_cs) return; // l'écran d'un circuit cache les drapeaux et le tiroir
    if (_starts && !mineVisible()) _starts.show(_circuits);
    refreshHere();
}

// « Ici » : les circuits qui ont au moins un lieu dans la partie de la carte
// qu'on voit, entre la recherche et le tiroir. Tiroir baissé, on en voit plus.
// Remonté, il garde la partie mesurée avant : la carte, dessous, ne se voit
// plus. Tant que la carte n'a pas sa taille, tous les circuits.
function refreshHere() {
    if (!_active || !_drawer || _cs || _bare) return;
    if (shownHeight() !== 'high') _hereBounds = visibleBounds(drawerCover()) || _hereBounds;
    _here = _hereBounds ? _circuits.filter((c) => circuitPassesIn(c, _hereBounds)) : _circuits;
    _drawer.render({
        circuits: _here,
        total: _circuits.length,
        hasAny: getShownOfficialCircuits().length + (state.myCircuits?.length || 0) > 0,
        filters: getActiveCircuitFilters(),
        emptyHint: circuitsEmptyHint(),
    });
    refreshFilterCounts();
}


// Un filtre des circuits retiré dans le tiroir. La zone vaut aussi pour les
// lieux : elle passe par applyFilters (data:filtered redessine tout).
function circuitFiltersChanged(zoneChanged) {
    if (zoneChanged) applyFilters();
    else refreshCircuits();
}

// La fenêtre « Filtres » (map-filters.js, PR 7), sur sa propre entrée
// d'historique ; le Back la ferme, comme sa croix. Le dock l'ouvre sur Lieux,
// le bouton des filtres du tiroir remonté sur Circuits. Pas pendant le suivi
// (ni dock ni tiroir).
function openFilters(tab) {
    if (!_active || _filtersLevel || _fw) return;
    _filtersBase = location.hash;
    pushMobileLevel('filtres');
    _filtersLevel = true;
    openMapFilters({
        tab,
        placesCount: () => _placeCount,
        circuitsCount: circuitsHereCount,
        onCircuitsChange: refreshCircuits,
        onRequestClose: () => history.back(),
    });
}

// « Voir 12 circuits » : ceux d'ici, comme le tiroir, même sous l'écran d'un
// circuit (la partie de la carte mesurée avant lui).
function circuitsHereCount() {
    return _hereBounds ? _circuits.filter((c) => circuitPassesIn(c, _hereBounds)).length : _circuits.length;
}

// ─── « MON CIRCUIT » : LE CIRCUIT QU'ON PRÉPARE (24/12/2026) ──────────────────

const mineVisible = () => !!_mine && isComposing();
const isMineLevel = (hash) => hash === `#${MINE_TRACE}` || !!mineHeightOf(hash);
const mineHeightOf = (hash) => Object.keys(MINE_LEVELS).find((h) => `#${MINE_LEVELS[h]}` === hash);

// Le tiroir et ses lieux, une fois le brouillon lu. `level` : l'entrée où la
// carte s'est ouverte (retour d'une fiche ou du Menu : la hauteur suit).
async function buildMine(level) {
    const overlay = _overlay;
    if (!isDraftReady()) {
        await loadDraft();
        // Fermée, ou fermée puis rouverte, pendant la lecture.
        if (!_active || _overlay !== overlay) return;
        if (editedCircuit()) seedTrace(editedCircuit());
    }
    if (!isDraftReady()) return;
    _mineTrace = level === `#${MINE_TRACE}` && isComposing() && hasTraceToShow();
    if (_mineTrace) _mineHeight = _mineHeight === 'low' ? 'low' : 'mid';
    else if (level !== '#carte') _mineHeight = mineHeightOf(level) || _mineHeight;
    else _mineHeight = 'low';
    _mine = mountComposeDrawer(_bottom, {
        space: drawerSpace,
        onRequestHeight: requestMineHeight,
        onPause: pauseMine,
        onDelete: deleteMine,
        onMove: (from, to) => { moveInDraft(from, to); mineChanged(); },
        onRemove: removeStep,
        onLoop: (on) => { setLoop(on); mineChanged(); },
        onTrace: openMineTrace,
        onVariant: traceMine,
        onSteps: () => history.back(),
        onName: (name) => { setDraftName(name || null); renderMine(); },
        onSave: saveMine,
    });
    _mineLayer = createComposeLayer(map, (feature) => openSheet(feature));
    renderMine();
    placeDrawers();
    hidePlaces(_mineTrace && !_cs);
    resetSheetHeight();
    refreshCircuits();
    refreshSheetAction(); // un aperçu ouvert entre-temps (lien d'un lieu) prend sa ligne
}

// Un seul tiroir à la fois ; les drapeaux de départ vont avec la liste des
// circuits, les lieux numérotés avec la carte.
function placeDrawers() {
    const mine = mineVisible();
    if (_drawer) _drawer.setHidden(!!_cs || mine);
    if (_mine) _mine.setHidden(!!_cs || !mine);
    if (_starts) _starts.setVisible(!_cs && !mine);
    drawMine();
}

function drawMine() {
    if (!_mineLayer) return;
    // En pause, la carte n'en montre rien.
    const composing = isComposing();
    _mineLayer.draw(_cs || !composing ? [] : draftSteps(), isLoop(), mineTrace().route);
    _markersById.forEach((marker, id) => {
        const chosen = composing && indexInDraft(id) >= 0;
        if (chosen === _numbered.has(id)) return;
        if (chosen) { _numbered.add(id); _cluster.removeLayer(marker); }
        else { _numbered.delete(id); _cluster.addLayer(marker); }
    });
    if (composing && _tempMarker && indexInDraft(_tempMarker.poiId) >= 0) removeTempMarker();
}

function renderMine() {
    if (!_mine) return;
    const steps = draftSteps();
    _mine.render({
        steps,
        loop: isLoop(),
        canLoop: steps.length > 1 && !isDraftFull(),
        distance: mineDistance(),
        trace: mineTrace(),
        showTrace: _mineTrace && hasTraceToShow(),
        name: _mineTrace ? mineName() : '',
        editing: editedCircuit()?.name || '',
        saving: _mineSaving,
    });
    renderMakeButton();
}

// Avant le tracé, d'un lieu au suivant à vol d'oiseau ; tracé, la vraie.
function mineDistance() {
    const walked = mineWalk();
    if (walked.length < 2) return '';
    const { status, km, variant } = mineTrace();
    return status === 'done' ? kmLabel(km[variant]) : `${kmLabel(getOrthodromicDistance(walked))} à vol d'oiseau`;
}

// Le bouton du dock : « Créer », allumé tant qu'on prépare un circuit ;
// « Reprendre » quand un brouillon attend.
function renderMakeButton() {
    const btn = _overlay?.querySelector('#mmap-dock-make');
    if (!btn) return;
    const paused = isPaused();
    btn.querySelector('span').textContent = paused ? 'Reprendre' : 'Créer';
    btn.setAttribute('aria-label', paused ? 'Reprendre mon circuit' : 'Créer un circuit');
    btn.setAttribute('aria-pressed', String(isComposing()));
    btn.classList.toggle('is-active', isComposing());
}

// Une étape ajoutée, retirée ou déplacée.
function mineChanged() {
    dropOutdatedTrace(mineWalk());
    renderMine();
    drawMine();
    if (!draftSteps().length && !isPlaceSheetOpen()) requestMineHeight('low');
}

// La poubelle, dans les étapes ou l'aperçu.
function removeStep(id) {
    const feature = draftSteps().find((f) => String(getPoiId(f)) === String(id));
    const undo = removeFromDraft(id);
    mineChanged();
    showToast(`« ${feature ? getPatrimonialName(feature) : 'Lieu'} » retiré du circuit.`, 'success', 5000, {
        label: 'Annuler',
        onClick: () => {
            undo();
            if (!_active || !_mine) return;
            mineChanged();
            refreshSheetAction();
        },
    });
}

// On se met à préparer, ou on arrête : le bas de la carte, les numéros et les
// drapeaux de départ suivent.
function refreshMine() {
    renderMine();
    placeDrawers();
    resetSheetHeight();
    refreshCircuits();
}

// « Créer » : le lieu de l'aperçu ouvert est le départ, même sur l'écran d'un
// circuit, qui ne change pas. « Reprendre » : ses étapes, la carte cadrée sur
// elles. Pendant qu'on prépare : ses étapes.
function makeCircuit() {
    if (!isDraftReady() || !_mine || _toMine || _filtersLevel || _noteLevel) return;
    if (isComposing()) { goToMine({ steps: true }); return; }
    if (isPaused()) {
        startDraft();
        goToMine({ steps: true, fit: true });
        return;
    }
    const start = isPlaceSheetOpen() && _sheetCtx?.feature;
    startDraft();
    if (start) addToDraft(getPoiId(start));
    // Baissé : on choisit la suite sur la carte. Le circuit quitté rendait une
    // autre vue : le départ y est ramené, ses voisins autour.
    goToMine({ low: true, fit: !!_cs && !!start, maxZoom: 15 });
}

// Jusqu'à « Mon circuit », d'où qu'on soit : l'aperçu, l'écran d'un circuit, la
// recherche et la liste rendent leurs entrées d'un seul saut (de deux Back
// enchaînés, mobile-nav.js prend le second pour un doublon).
function goToMine(then) {
    const up = (isPlaceSheetOpen() ? 1 : 0) + (_cs ? 1 + (_csHigh ? 1 : 0) : 0)
        + (_searchLevel ? 1 : 0) + (_listLevel ? 1 : 0);
    if (!up) { refreshMine(); showMine(then); return; }
    _toMine = then;
    history.go(-up);
}

// L'historique est revenu où « Mon circuit » se montre. Parti de ses étapes ou
// de son tracé, on y revient.
function backToMine(hash) {
    const then = _toMine;
    _toMine = null;
    closeSheet();
    if (_searchLevel) closeSearch();
    const onMine = hash !== '#carte' && isMineLevel(hash);
    if (!onMine) {
        if (_listLevel) lowerList();
        _mineHeight = 'low';
    }
    refreshMine();
    if (onMine) {
        settleMine(hash);
        if (_mineTrace) applyMineHeight('mid');
    }
    showMine(then);
}

// @param {{steps?: boolean, low?: boolean, fit?: boolean, maxZoom?: number}} then
//   ses étapes à mi-hauteur, ou baissé ; la carte cadrée sur ses lieux
function showMine({ steps = false, low = false, fit = false, maxZoom }) {
    if (low && _mineHeight !== 'low') requestMineHeight('low');
    if (steps && _mineHeight === 'low') requestMineHeight('mid');
    if (fit && draftSteps().length) fitMine(maxZoom);
}

// « Modifier », sur l'écran d'un circuit à soi : ses étapes se copient dans
// « Mon circuit », avec son tracé. Lui ne change qu'à « Enregistrer ».
async function editCircuit() {
    const circuit = getActiveCircuit();
    if (!circuit || !isDraftReady()) return;
    if (editedId() !== String(circuit.id)) {
        const all = circuit.poiIds.map(String);
        const loop = all.length > 2 && all[0] === all[all.length - 1];
        const ids = loop ? all.slice(0, -1) : all;
        // Ici un lieu n'est qu'une fois dans la liste.
        if (new Set(ids).size !== ids.length) {
            showToast('Ce circuit passe deux fois par un même lieu : il se modifie sur un ordinateur.', 'info', 6000);
            return;
        }
        const others = draftSteps().length;
        if (others) {
            const ok = await showConfirm('Modifier ce circuit ?',
                `Vous avez déjà un brouillon (${placesLabel(others)}). Il sera supprimé.`,
                'Modifier', 'Annuler', true);
            if (!ok || !_active || !_cs || getActiveCircuit() !== circuit) return;
        }
        const name = isAutoNameOf(state.currentCircuit || [], circuit.name) ? null : circuit.name;
        editInDraft({ circuitId: circuit.id, ids, loop, name });
        seedTrace(circuit);
    }
    startDraft();
    goToMine({ steps: true, fit: true });
}

// Le brouillon supprimé ou en pause : la liste des circuits, à mi-hauteur.
function leaveMine() {
    const depth = mineDepth(_mineHeight);
    _mineHeight = 'low';
    _drawerHeight = 'mid';
    refreshMine();
    if (depth) history.go(-depth);
}

// La croix. Sans aucun lieu, il n'y a rien à garder ni à dire.
function pauseMine() {
    pauseDraft();
    leaveMine();
    if (isPaused()) showToast('Votre brouillon est gardé.', 'success');
}

async function deleteMine() {
    const ok = editedCircuit() ? await showConfirm('Abandonner les changements ?',
        'Le circuit enregistré reste comme il est.', 'Abandonner', 'Continuer', true)
        : await showConfirm('Supprimer ce brouillon ?',
        `Sa liste (${placesLabel(draftSteps().length)}) sera effacée. Les lieux restent sur la carte.`,
        'Supprimer', 'Garder', true);
    if (!ok || !_active || !mineVisible()) return;
    clearDraft();
    clearTrace();
    leaveMine();
}

const mineDepth = (height) => ['low', 'mid', 'high'].indexOf(height);

// Le doigt, la poignée ou « Carte » demandent une hauteur : une entrée
// d'historique par cran, que redescendre retire.
function requestMineHeight(next) {
    if (!_mine) return;
    if (_mineTrace) { applyMineHeight(next === 'low' ? 'low' : 'mid'); return; } // sans entrée de plus
    const wanted = draftSteps().length ? next : 'low'; // sans lieu, rien à montrer
    const diff = mineDepth(wanted) - mineDepth(_mineHeight);
    if (diff > 0) {
        if (_mineHeight === 'low') pushMobileLevel(MINE_LEVELS.mid);
        if (wanted === 'high') pushMobileLevel(MINE_LEVELS.high);
    }
    applyMineHeight(wanted);
    if (diff < 0) history.go(diff);
}

// Un Back a rendu une entrée du tiroir. Le dernier lieu retiré entre-temps,
// depuis son aperçu : plus rien à y montrer, il se baisse et l'entrée s'en va.
// Le tracé s'en va avec son entrée ; ses étapes ont changé pendant qu'on était
// sur un aperçu : il n'a plus lieu, on revient à elles.
function settleMine(hash) {
    let up = 0;
    if (hash === `#${MINE_TRACE}`) {
        if (hasTraceToShow()) { renderMine(); hidePlaces(true); return; }
        up = 1;
    }
    const height = mineHeightOf(hash) || 'mid'; // sous le tracé : les étapes
    if (_mineTrace) {
        _mineTrace = false;
        if (mineTrace().status === 'wait') cancelTrace();
        hidePlaces(false);
        renderMine();
        drawMine();
    }
    const empty = height !== 'low' && !draftSteps().length;
    applyMineHeight(empty ? 'low' : height);
    if (empty) up += mineDepth(height);
    if (up) history.go(-up); // d'un seul saut
}

function applyMineHeight(next) {
    if (!_mine) return;
    _mineHeight = next;
    _mine.setHeight(next);
    refreshHere();
}

// ─── Son tracé (PR 2) ───

const mineWalk = () => walkedSteps(draftSteps(), isLoop());
const mineTrace = () => traceStatus(mineWalk());
const hasTraceToShow = () => ['wait', 'error', 'done'].includes(mineTrace().status);
const mineName = () => draftName() || autoCircuitNameFor(mineWalk(), editedId());
// Le circuit enregistré qu'on modifie ; null pour un nouveau, ou s'il a disparu.
const editedCircuit = () => findCircuitById(editedId());

// « Tracer », « Retracer » ou « Voir le tracé » : à la place des étapes.
function openMineTrace() {
    if (!mineVisible() || draftSteps().length < 2) return;
    if (_mineHeight === 'high') replaceMobileLevel(MINE_TRACE);
    else pushMobileLevel(MINE_TRACE);
    _mineTrace = true;
    if (mineTrace().status !== 'done') {
        const saved = editedCircuit()?.routing?.variant;
        traceMine(['direct', 'rues'].includes(saved) ? saved : 'chemins');
    }
    renderMine();
    applyMineHeight('mid');
    drawMine();
    hidePlaces(true);
    fitMine();
}

function hidePlaces(on) {
    if (!_cluster || on === _placesHidden) return;
    _placesHidden = on;
    if (on) map.removeLayer(_cluster);
    else map.addLayer(_cluster);
}

// Le calcul peut finir la carte fermée (une fiche, le Menu) : elle le montrera
// en revenant.
function traceMine(variant) {
    const before = mineTrace().route;
    const walked = mineWalk();
    const edited = editedCircuit();
    void showTrace(walked, variant, () => {
        if (!_active || !_mine) return;
        renderMine();
        drawMine();
        const { route } = mineTrace();
        if (route && !before && _mineTrace && mineVisible() && !_cs && !isPlaceSheetOpen() && !_searchLevel) fitMine();
    }, edited ? {
        routing: edited.routing,
        waypoints: savedToBySeg(circuitWaypointsFor(edited, walked), walked.map(getPoiId)),
    } : undefined);
}

// Les lieux et leur tracé, cadrés au-dessus du tiroir.
function fitMine(maxZoom = 17) {
    const points = [
        ...draftSteps().map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]),
        ...(mineTrace().route?.realTrack || []),
    ];
    map.fitBounds(L.latLngBounds(points), {
        paddingTopLeft: [24, 90], // sous la recherche, le rond entier
        paddingBottomRight: [20, drawerCover() + 68], // les deux boutons ronds compris
        maxZoom,
        animate: false,
    });
}

// « Enregistrer » : un circuit à soi, comme sur PC, qui s'ouvre aussitôt. On ne
// prépare plus rien ensuite.
async function saveMine() {
    const { route } = mineTrace();
    if (!route || _mineSaving) return;
    cancelTrace();
    _mineSaving = true;
    renderMine();
    const id = await saveTracedCircuit(mineWalk(), {
        name: mineName(), realTrack: route.realTrack, ascend: route.ascend, routing: route.routing,
        circuitId: editedId(),
    });
    _mineSaving = false;
    if (!id) {
        if (_mine) renderMine();
        return;
    }
    clearDraft();
    clearTrace();
    _drawerHeight = 'mid';
    if (_active && location.hash === `#${MINE_TRACE}`) await openCircuit(id, { fromMine: true });
    _mineTrace = false;
    _mineHeight = 'low';
    showToast('Circuit enregistré', 'success');
    if (!_active || !_mine) return;
    renderMine();
    placeDrawers();
    if (_cs) return;
    hidePlaces(false);
    // Pas ouvert (on était ailleurs) : la liste des circuits, où il figure.
    resetSheetHeight();
    refreshCircuits();
    if (location.hash === `#${MINE_TRACE}`) history.back();
}

// « Entre 2 et 3 · 5,2 km à vol d'oiseau (+ 0,4 km) » : la place où l'appli
// rangerait le lieu, et ce qu'il ajoute. Rien pour le premier.
function gainLabel(feature) {
    const steps = draftSteps();
    if (!steps.length || indexInDraft(getPoiId(feature)) >= 0) return '';
    const { index, atEnd, added, total } = bestPlace(steps, feature, isLoop());
    // Le deuxième lieu : tout le circuit, c'est lui.
    if (steps.length === 1) return `${kmLabel(total)} à vol d'oiseau`;
    const more = added < 950 ? `${Math.round(added / 10) * 10} m` : kmLabel(added);
    return `${atEnd ? 'À la fin' : `Entre ${index} et ${index + 1}`} · ${kmLabel(total)} à vol d'oiseau (+ ${more})`;
}

// Rangé entre deux étapes : on le dit, et un appui le met à la fin.
function sayPlaced(feature, index) {
    const id = getPoiId(feature);
    showToast(`Ajouté entre ${index} et ${index + 1}.`, 'success', 6000, {
        label: 'Mettre à la fin',
        onClick: () => {
            const from = indexInDraft(id);
            if (from < 0) return;
            moveInDraft(from, draftSteps().length - 1);
            if (!_active || !_mine) return;
            mineChanged();
            refreshSheetAction();
        },
    });
}

// « Ajouter », dans l'aperçu d'un lieu : seulement quand on prépare
// un circuit (Stefan, 25/12/2026). Pas sur l'écran d'un autre, ni en le suivant.
function composeOptions() {
    if (!isComposing() || _cs || _fw) return null;
    return {
        max: MAX_CIRCUIT_POINTS,
        state: (feature) => ({
            index: indexInDraft(getPoiId(feature)), full: isDraftFull(), gain: gainLabel(feature),
        }),
        // Ajouté, l'aperçu laisse la place à « Mon circuit · 7 lieux ».
        onAdd: (feature) => {
            if (_toMine) return;
            const { index, atEnd } = bestPlace(draftSteps(), feature, isLoop());
            addToDraft(getPoiId(feature), index);
            mineChanged();
            goToMine({});
            if (!atEnd) sayPlaced(feature, index);
        },
        onRemove: (feature) => removeStep(getPoiId(feature)),
    };
}

// ─── LA PARTIE VISIBLE DE LA CARTE ────────────────────────────────────────────
// Le haut est sous la recherche (et la bande) ; le bas est couvert par le dock,
// puis par le tiroir ou l'aperçu.

// La hauteur du tiroir qu'on voit : l'écran d'un circuit, « Mon circuit », ou
// les circuits.
function shownHeight() {
    if (_cs) return _csHeight;
    return mineVisible() ? _mineHeight : _drawerHeight;
}

// Hauteur couverte en bas par le dock et ce tiroir, à cette hauteur.
function drawerCover(height = shownHeight()) {
    const dock = _overlay && _overlay.querySelector('.mmap-dock');
    const drawer = _cs || (mineVisible() ? _mine : _drawer);
    return (dock?.offsetHeight || 64) + (drawer ? drawer.heightPx(height) : 0);
}

// Hauteur couverte maintenant : l'aperçu ouvert, ou le tiroir.
function currentCover() {
    const sheet = _bottom && _bottom.querySelector('.pv-sheet');
    // Le suivi n'a ni dock ni tiroir : sa barre, ou l'aperçu qui la remplace.
    if (_fw && _fwClear && !sheet) return 0;
    if (_fw) return (sheet || _bottom.querySelector('.mmap-ctl-row')).offsetHeight;
    if (_bare) return sheet ? sheet.offsetHeight : 0;
    if (!sheet) return drawerCover();
    const dock = _overlay.querySelector('.mmap-dock');
    return (dock?.offsetHeight || 64) + sheet.offsetHeight;
}

function headBottom() {
    const head = _overlay && (_fw ? _fw.el : _overlay.querySelector('.mmap-head'));
    if (!head) return 0;
    const top = map.getContainer().getBoundingClientRect().top;
    return Math.max(0, Math.round(head.getBoundingClientRect().bottom - top));
}

// La partie visible, le bas couvert sur cette hauteur ; null tant que la carte
// n'a pas sa taille.
function visibleBounds(cover) {
    const size = map.getSize();
    if (!size || !(size.x > 0) || !(size.y > 0)) return null;
    const top = headBottom();
    const bottom = size.y - cover;
    if (!(bottom > top)) return null;
    return L.latLngBounds(map.containerPointToLatLng([0, top]), map.containerPointToLatLng([size.x, bottom]));
}

// Le centre à donner à la carte, à ce zoom, pour que ce point tombe au milieu
// de la partie visible, et non sous le tiroir.
function centerFor(ll, zoom) {
    const size = map.getSize();
    if (!size || !(size.y > 0)) return ll;
    if (_fwTurn?.pivot) return centerPutting(ll, _fwTurn.pivot, zoom);
    const top = headBottom();
    const bottom = size.y - currentCover();
    const shift = Math.round(size.y / 2 - (top + bottom) / 2);
    if (!shift || !(bottom > top)) return ll;
    return map.unproject(map.project(L.latLng(ll[0], ll[1]), zoom).add([0, shift]), zoom);
}

// Le centre à donner à la carte pour que ce point tombe là, sur l'écran.
function centerPutting(ll, at, zoom) {
    const size = map.getSize();
    return map.unproject(map.project(L.latLng(ll[0], ll[1]), zoom).add([size.x / 2 - at.x, size.y / 2 - at.y]), zoom);
}

// La carte suit la position quand le point quitte le milieu de la partie visible.
function followBounds() {
    return (visibleBounds(currentCover()) || map.getBounds()).pad(-0.25);
}

// L'échelle et la mention des sources, au milieu, entre « Nouveau lieu » et
// l'icône de position (style/mobile-map.css). Elles suivent le tiroir qu'on tire.
function watchBottom() {
    if (typeof ResizeObserver === 'undefined') return;
    _bottomObserver = new ResizeObserver(placeAttribution);
    _bottomObserver.observe(_bottom);
}

const ATTR_INSET = 3;       // px, du bas des boutons au bas de la mention
const ATTR_UNDER_NOTE = 22; // px, du bas de « Note » au bas de la mention (suivi)

function placeAttribution() {
    if (!_bottom || !map) return;
    const row = _bottom.querySelector('.mmap-ctl-row');
    const covered = Math.max(0, _bottom.offsetHeight - (row ? row.offsetHeight : 0));
    const box = map.getContainer();
    box.style.setProperty('--mmap-covered', `${covered}px`);
    const add = _overlay && _overlay.querySelector('#mmap-add-place');
    const follow = !!_overlay && _overlay.classList.contains('is-follow');
    box.classList.toggle('mmap-following', follow); // le suivi cache l'échelle
    // La barre du suivi : la mention est juste au-dessus d'elle, et toute la
    // largeur est à elle (Stefan, 28/12/2026).
    const wide = follow && !!row && !isPlaceSheetOpen();
    box.classList.toggle('mmap-attr-wide', wide);
    if (wide) {
        box.style.setProperty('--mmap-attr-bottom', _fwClear
            ? 'calc(var(--mmap-safe-bottom) + 6px)'
            : `${row.offsetHeight + 4}px`);
        return;
    }
    // Sous l'aperçu d'un lieu pendant le suivi, seule l'icône de position reste.
    const btn = [add, _overlay && _overlay.querySelector('#mmap-pos')].find((el) => el && el.offsetParent);
    if (!btn) {
        box.style.removeProperty('--mmap-attr-bottom');
        return;
    }
    const boxR = box.getBoundingClientRect();
    const a = btn.getBoundingClientRect();
    // Sur la ligne des boutons, sans dépasser leur hauteur. Aperçu ouvert tout seul,
    // « Note » est au milieu : la mention passe dessous, dans la marge ; dépliée,
    // au-dessus des boutons, qui la cacheraient.
    let bottom = boxR.bottom - a.bottom + ATTR_INSET;
    if (follow && btn === add) {
        const open = !!_attrEl && _attrEl.classList.contains('is-open');
        bottom = open ? boxR.bottom - a.top + 8 : boxR.bottom - a.bottom - ATTR_UNDER_NOTE;
    }
    box.style.setProperty('--mmap-attr-bottom', `${Math.round(bottom)}px`);
}

// ─── FONDS DE CARTE ───────────────────────────────────────────────────────────

function otherBase() {
    return getBaseLayerName() === 'satellite' ? 'plan' : 'satellite';
}

function toggleBaseLayer() {
    _baseChoice = otherBase();
    setBaseLayer(_baseChoice);
    refreshLayerButton();
}

// Le bouton montre l'autre fond, avec son nom (planches 10a et 10b).
function refreshLayerButton() {
    // Textes posés sur la carte : clairs sur le satellite, foncés sur le plan.
    map?.getContainer().classList.toggle('mmap-sat', getBaseLayerName() === 'satellite');
    const btn = _overlay && _overlay.querySelector('#mmap-layer');
    if (!btn) return;
    const label = otherBase() === 'satellite' ? 'Satellite' : 'Plan';
    btn.setAttribute('aria-label', `Passer en ${label}`);
    btn.querySelector('#mmap-layer-lb').textContent = label;
    refreshLayerThumb();
}

function refreshLayerThumb() {
    const img = _overlay && _overlay.querySelector('#mmap-layer-img');
    if (!img || !map) return;
    const url = baseLayerThumbUrl(otherBase(), map.getCenter(), map.getZoom());
    if (!url) { img.hidden = true; return; }
    if (img.getAttribute('src') !== url) img.setAttribute('src', url);
}

// Mention des sources : une ligne au-dessus du dock ; un toucher la montre en
// entier, un autre (hors de ses liens) la replie.
function bindAttribution() {
    _attrEl = map.getContainer().querySelector('.leaflet-control-attribution');
    if (!_attrEl) return;
    _attrHandler = (e) => {
        if (!_attrEl.classList.contains('is-open')) {
            e.preventDefault(); // le premier toucher déplie, il n'ouvre pas un lien
            _attrEl.classList.add('is-open');
        } else if (!e.target.closest('a')) {
            _attrEl.classList.remove('is-open');
        }
        placeAttribution();
    };
    _attrEl.addEventListener('click', _attrHandler);
}

function unbindAttribution() {
    if (_attrEl) {
        _attrEl.removeEventListener('click', _attrHandler);
        _attrEl.classList.remove('is-open');
    }
    _attrEl = null;
    _attrHandler = null;
}

// ─── MESSAGE DE LA CARTE ──────────────────────────────────────────────────────

function showMapToast({ icon, title, text = '', action = null }) {
    const el = _overlay && _overlay.querySelector('#mmap-toast');
    if (!el) return;
    el.innerHTML = `<i data-lucide="${icon}"></i>`
        + `<span class="mmap-toast-txt">${escapeHtml(title)}${text ? `<small>${escapeHtml(text)}</small>` : ''}</span>`
        + (action ? `<button type="button" class="mmap-toast-btn">${escapeHtml(action.label)}</button>` : '');
    createIcons({ icons: appIcons, root: el });
    if (action) {
        el.querySelector('.mmap-toast-btn').addEventListener('click', () => {
            hideMapToast();
            action.run();
        });
    }
    el.hidden = false;
    clearTimeout(_toastTimer);
    _toastTimer = setTimeout(hideMapToast, action ? TOAST_ACTION_MS : TOAST_MS);
}

function hideMapToast() {
    clearTimeout(_toastTimer);
    _toastTimer = null;
    const el = _overlay && _overlay.querySelector('#mmap-toast');
    if (el) { el.hidden = true; el.innerHTML = ''; }
}

// ─── POSITION ─────────────────────────────────────────────────────────────────

function setPosState(next) {
    _posState = next;
    if (next !== 'on') _fwTurn?.north();
    const btn = _overlay && _overlay.querySelector('#mmap-pos');
    if (!btn) return;
    const look = POS_LOOK[_fw && next === 'on' ? (wantsAhead() ? 'ahead' : 'north') : next];
    btn.className = `mmap-ctl mmap-pos is-${next}`;
    btn.setAttribute('aria-label', look.label);
    btn.innerHTML = `<i data-lucide="${look.icon}"></i><span>Position</span>`;
    createIcons({ icons: appIcons, root: btn });
}

function onPosTap() {
    if (_fw) {
        // Déjà sur la position : l'autre orientation.
        if (_posState === 'on' && canTurn()) setWantsAhead(!wantsAhead());
        setPosState('on');
        recenterFollow();
        return;
    }
    if (_posState === 'off') { turnOn(); return; }
    if (_posState === 'on') { turnOff(); return; }
    // Carte libre : retour sur la position, que la carte suit de nouveau, même
    // loin des lieux.
    setPosState('on');
    if (_lastLatLng) flyToPosition(_lastLatLng);
    else _onFix = 'go';
}

function turnOn({ quiet = false } = {}) {
    _awaitingPermission = false;
    _quietErrors = quiet;
    _unavailableShown = false;
    setPosState('on');
    _onFix = 'recenter';
    _announceFar = true;
    startWatch();
}

function turnOff() {
    stopWatch();
    removePuck();
    _lastLatLng = null;
    _hadFix = false;
    _onFix = null;
    _awaitingPermission = false;
    setPosState('off');
}

function flyToPosition(ll) {
    if (_fwTurn) turnMap();
    const zoom = Math.max(map.getZoom(), 16);
    map.flyTo(centerFor(ll, zoom), zoom, { animate: true, duration: 0.6 });
}

function startWatch() {
    stopWatch();
    _hadFix = false;
    _gpsErrStreak = 0;
    if (!navigator.geolocation) { onGpsError({ code: 2 }); return; }
    _watchId = navigator.geolocation.watchPosition(onPosition, onGpsError,
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 });
}

function stopWatch() {
    if (_watchId !== null) { navigator.geolocation.clearWatch(_watchId); _watchId = null; }
}

function updatePuck(ll) {
    if (!_puck) {
        _puck = L.marker(ll, {
            icon: gpsPuckIcon(),
            interactive: false, // laisse les lieux cliquables
            keyboard: false,
            zIndexOffset: 1000, // au-dessus des lieux
        }).addTo(map);
    } else {
        _puck.setLatLng(ll);
    }
}

function removePuck() {
    if (_puck) { _puck.remove(); _puck = null; }
}

function isFarFromDestination(ll) {
    const frame = currentDestinationFrame();
    return !!frame && distanceToFrame(ll, frame) > FAR_FROM_FRAME_M;
}

// « Vous êtes à 1 900 km du lieu le plus proche. La carte reste sur les lieux
// de Djerba. » (Stefan, 06/12/2026)
function showFarToast(ll) {
    const nearest = nearestPlaceDistance(ll, currentDestinationPlaces());
    const name = getActiveDestinationName();
    showMapToast({
        icon: 'locate-fixed',
        title: `Vous êtes à ${formatFarDistance(nearest)} du lieu le plus proche.`,
        text: `La carte reste sur les lieux de ${name || 'la destination'}.`,
    });
}

function onPosition(pos) {
    if (!_active) return;
    const firstFix = !_lastLatLng;
    _hadFix = true;
    _gpsErrStreak = 0;
    _quietErrors = false;
    const ll = [pos.coords.latitude, pos.coords.longitude];
    _lastLatLng = ll;
    _lastAcc = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : null;
    _lastFixAt = Date.now();
    updatePuck(ll);
    if (firstFix && !_fw) refreshSheetAction();
    if (_fw) { followPosition(ll); return; }

    const next = _onFix;
    _onFix = null;
    const announce = _announceFar;
    _announceFar = false;
    if (next === 'recenter' && _posState === 'on') {
        if (isFarFromDestination(ll)) {
            // Loin (planche 09) : la carte reste sur la destination et l'icône
            // passe en contour ; la toucher mène quand même à la position.
            setPosState('free');
            if (announce) showFarToast(ll);
        } else {
            flyToPosition(ll);
        }
        return;
    }
    if (next === 'go') { flyToPosition(ll); return; }
    // La carte suit : elle ne bouge que quand le point quitte le milieu de la
    // partie qu'on voit, et jamais sous un aperçu ouvert (comme le suivi).
    if (_posState === 'on' && !isPlaceSheetOpen() && !followBounds().contains(ll)) {
        map.panTo(centerFor(ll, map.getZoom()), { animate: true, duration: 0.5 });
    }
}

function showGeoToast(err, withHelp) {
    const { title, text } = geoErrorTexts(err);
    showMapToast({
        icon: 'map-pin-off',
        title,
        text,
        action: withHelp ? { label: 'Comment faire ?', run: openGeoPermissionHelp } : null,
    });
}

function onGpsError(err) {
    if (!_active) return;
    if (_fw) { followGpsError(err); return; }
    // Bloquée (refusée, ou localisation du téléphone coupée), ou navigateur
    // d'une appli (Facebook…), qui ne la donne jamais : elle ne viendra pas
    // seule. L'icône s'éteint ; « Comment faire ? » ouvre l'aide
    // (geo-permission.js). Quand la position redevient autorisée, nouvel essai.
    if (isGeoBlocked(err) || inAppGeoSentence()) {
        const quiet = _quietErrors;
        turnOff();
        _awaitingPermission = true;
        _quietErrors = false;
        if (!quiet) showGeoToast(err, true);
        return;
    }
    if (!_hadFix) {
        // Introuvable (pas de signal, délai dépassé) : la recherche continue et
        // la position arrivera peut-être ; le message ne vient qu'une fois.
        if (!_unavailableShown && !_quietErrors) {
            _unavailableShown = true;
            showGeoToast(err, false);
        }
        return;
    }
    // Perte après une position : au-delà de ~45 s, le point bleu figé ferait
    // croire qu'on est encore là. Le prochain fix le remet.
    _gpsErrStreak++;
    if (_gpsErrStreak >= GPS_LOSS_STREAK) removePuck();
}

// La fiche posée sur la carte fermée sans le Back (sa corbeille) : son entrée
// (#p) est encore là ; le Back qui la retire rouvre la carte (onHwBack). Fermée
// par le Back, l'entrée est déjà partie.
eventBus.on('details-panel:closed', () => {
    if (_resume === 'fiche' && !_active && location.hash === '#p') rewindToMap();
});
// Dans la fiche, on passe au lieu voisin (‹ 3/12 ›, ou d'un geste) : au retour,
// l'aperçu montre ce lieu-là.
eventBus.on('details-panel:opened', ({ poiId } = {}) => { if (_sheetBack && poiId) _sheetBack.poiId = poiId; });
