// mobile-follow.js
// Chantier « Suivi de circuit sur mobile » — PR1 (immersif) + PR2 (GPS) + PR3 (POI).
//
// Sur mobile, #map est masqué par CSS (base.css : display:none) au profit des
// vues-listes (#mobile-container), ET la carte Leaflet n'est même PAS
// initialisée au boot (app-startup saute initMap dans la branche mobile, par
// économie : le mobile vivait jusqu'ici en listes pures). Ce module RÉVÈLE donc
// #map en plein écran, initialise Leaflet À LA DEMANDE (1re fois seulement),
// pose un header overlay minimal (titre + croix) + des contrôles, et cadre la
// vue sur le tracé réel du circuit actif.
//
// PR1 : « voir le tracé en plein écran ».
// PR2 : point bleu temps réel (watchPosition) + « recentrer sur moi » + Screen
//       Wake Lock + états GPS (acquisition / refusé).
// PR3 : marqueurs POI du circuit CLIQUABLES + bottom sheet d'aperçu à mi-hauteur
//       (photo + nom + extrait + toggle « visité » + lien « fiche complète »).
//       Le toggle « visité » écrit userData.vu (vuManual) ; le lieu ne disparaît
//       PAS de la carte (le masquage des visités = Lot 2). PAS de turn-by-turn.
//
// Le tracé est dessiné par le listener `circuit:updated` de map.js (enregistré
// par initMap) : après init, on (ré)émet notifyCircuitChanged pour le tracer.
//
// Mode « Autour de moi » (08/11/2026, idée de Stefan après la marche ADEPS de
// Mellet) : la MÊME carte, sans circuit, ouverte par le bouton « Carte » du
// dock. But : voir les lieux proches de l'endroit où l'on marche pour décider
// d'un détour. Pas de tracé ni de flèches ; les lieux affichés sont ceux que
// l'utilisateur peut trouver (isShownToUser, même règle que la recherche),
// limités à la zone visible (Charleroi : plus de 2 600 lieux) ; l'aperçu donne
// la distance au lieu de l'étape. Pas de sélecteur de fond (décision Stefan :
// sur place, on voit les chemins ; la carte dit seulement « il y a un lieu par là »).
//
// Tableau de marche (17/11/2026, maquette « Tableau de marche », variante A) :
// pendant le suivi d'un circuit, la carte du titre dit « 4,3 km faits · reste
// 7,3 km », une barre de progression et le prochain lieu (« 4 Église
// Saint-Nicolas · dans 2,1 km ») ; à plus de 50 m du tracé, « Hors du tracé ·
// à 120 m, vers l'est » et un pointillé vers le point le plus proche du tracé.
// Calculs dans walk-progress.js, depuis la position projetée sur le tracé.

import L from 'leaflet';
import { map, initMap, createHistoryWalkIcon, trackRenderer } from './map.js';
import { state, setActiveCircuitId } from './state.js';
import { eventBus } from './events.js';
import { notifyCircuitChanged } from './circuit.js';
import { updatePoiData, getPatrimonialName } from './data.js';
import { publishedPhotos, unpublishedPhoto } from './place-photo.js';
import { openDetailsPanel } from './ui-details.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getZoneFromCoords, getPoiId, getPoiProp, calculateDistance, getAccessPoint } from './utils.js';
import { isShownToUser } from './poi-visibility.js';
import { pushMobileLevel } from './mobile-state.js';
import { showToast } from './toast.js';
import { getActiveCircuit } from './circuit-lookup.js';
import { arrowPositions, metersPerPixel } from './follow-arrows.js';
import { showNewPlaceModal, createPlaceAt } from './mobile-new-place.js';
import { askNearbyBeforeCreate } from './place-twins-ui.js';
import { createWalkTracker, formatDistance as formatWalkDistance } from './walk-progress.js';
import { isGeoBlocked, openGeoPermissionHelp, onGeoPermissionGranted, inAppGeoSentence } from './geo-permission.js';

let _overlay = null;     // header + contrôles, montés dans le conteneur Leaflet
let _active = false;
let _mode = 'circuit';   // 'circuit' (suivi d'un circuit) | 'around' (« Autour de moi »)

// --- État GPS (PR2) ---
let _watchId = null;     // id de navigator.geolocation.watchPosition
let _wakeLock = null;    // sentinelle Screen Wake Lock
let _gpsMarker = null;   // marqueur Leaflet « point bleu »
let _lastLatLng = null;  // [lat, lng] de la dernière position connue
let _hadFix = false;     // a-t-on déjà reçu au moins une position ?
let _gpsErrStreak = 0;   // échecs GPS consécutifs après le 1er fix (audit R4)
let _gpsState = null;    // 'acquiring' | 'live' | 'blocked' (indisponible) | 'unavailable' (introuvable)
let _inviteHelp = false; // le bouton principal de l'encadré sans position ouvre l'aide (« Comment faire ? »)
let _unsubGeoPerm = null; // abonnement « la position redevient autorisée »
let _didInitialRecenter = false; // recentrage auto une seule fois (1er fix)
let _visHandler = null;  // handler visibilitychange (ré-acquisition Wake Lock)
let _followMode = true;  // mode-follow : la carte garde le point bleu en vue (désengagé au pan manuel, ré-engagé par « Recentrer »)
let _dragHandler = null; // handler dragstart (désengage le mode-follow quand l'utilisateur pane à la main)

// --- État POI / bottom sheet (PR3) ---
let _poiLayer = null;        // L.layerGroup des marqueurs POI cliquables
let _poiMarkers = new Map(); // poiId -> { marker, feature, idx }
let _sheetEl = null;         // élément DOM du bottom sheet (null = fermé)
let _sheetPoiId = null;      // poiId affiché dans le sheet
let _sheetObjUrl = null;     // objectURL d'une photo locale (à révoquer)

// --- « Autour de moi » : marqueurs limités à la zone visible ---
let _moveHandler = null;     // rafraîchit les marqueurs à chaque déplacement de la carte
let _zoneShown = false;      // zone de la position déjà inscrite dans l'en-tête
// Au-delà, on n'affiche rien et on invite à zoomer : des centaines de marqueurs
// font ramer le téléphone, et à cette échelle la carte ne sert plus à choisir un détour.
const AROUND_MAX_MARKERS = 300;

// --- Tableau de marche (17/11/2026) ---
let _walk = null;            // createWalkTracker du circuit suivi
let _walkPlaces = [];        // lieux du circuit, dans l'ordre (noms du tableau)
let _offLayer = null;        // pointillé position → tracé quand on s'en écarte

// --- Flèches de sens sur le tracé (06/11/2026) ---
let _arrowLayer = null;      // L.layerGroup des chevrons
let _arrowTrack = null;      // tracé [lat, lng] du circuit suivi
let _zoomHandler = null;     // recalcul de l'écart à chaque zoom
const ARROW_SPACING_PX = 90; // écart entre deux flèches, constant à l'écran

// « Voir la fiche complète » quitte la carte pour afficher la fiche détaillée
// (rendue dans #mobile-container, masqué pendant le suivi). On mémorise ici ce
// qu'on quittait — { mode, circuitId } : le Back depuis cette fiche RELANCE la
// carte là où on l'a laissée (une fiche = une parenthèse, pas une sortie).
// Consommé par resumeFollow() ; annulé par toute fermeture NORMALE de la fiche
// (event 'details-panel:closed', cf. abonnement en bas de module).
let _resumeFollow = null;
export function getResumeFollow() { return _resumeFollow; }

function currentResumeTarget() {
    return { mode: _mode, circuitId: state.activeCircuitId };
}

export function isFollowActive() {
    return _active;
}

// Un circuit est « suivable » s'il a une VRAIE trace : soit un fichier GPX
// (officiels — chargé à la volée par loadCircuitById), soit un realTrack déjà
// peuplé (perso ayant importé un GPX). Le « vol d'oiseau » (lignes droites
// POI→POI, échafaudage temporaire avant routage) n'est jamais suivi.
export function circuitHasTrace(circuit) {
    return !!(circuit && (circuit.file ||
        (Array.isArray(circuit.realTrack) && circuit.realTrack.length > 0)));
}

// Points de cadrage : le tracé réel s'il existe, sinon les POIs du circuit
// (fallback défensif — en pratique « Suivre » exige une trace).
function getFitPoints(circuit) {
    const track = circuit.realTrack;
    if (Array.isArray(track) && track.length > 0) return track;
    return (state.currentCircuit || [])
        .filter(f => f?.geometry?.coordinates)
        .map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
}

function eyebrowHtml(icon, label, zoneName) {
    return `<i data-lucide="${icon}"></i>${zoneName ? `${label} · ${escapeHtml(zoneName.toUpperCase())}` : label}`;
}

function buildOverlay(circuit) {
    const container = map.getContainer();
    const around = _mode === 'around';

    const title = around ? 'Autour de moi' : (circuit.name || 'Circuit')
        .replace(/^(Circuit de |Boucle de |Boucle autour du )/i, '');

    // Suivi : zone du point de départ du tracé (eyebrow « SUIVI · HOUMT SOUK »).
    // Autour de moi : la zone de la position s'inscrit au 1er fix GPS (showAroundZone).
    let zoneName = '';
    if (!around) {
        const pts = getFitPoints(circuit);
        if (pts.length > 0) zoneName = getZoneFromCoords(pts[0][0], pts[0][1]) || '';
    }

    const overlay = document.createElement('div');
    overlay.className = 'follow-ui';
    overlay.innerHTML = `
        <div class="follow-top">
            <div class="follow-title-card">
                <div class="follow-head">
                    <div class="follow-head-txt">
                        <div class="follow-eyebrow" id="follow-eyebrow">
                            ${around ? eyebrowHtml('locate', 'CARTE', '') : eyebrowHtml('route', 'SUIVI', zoneName)}
                        </div>
                        <div class="follow-title">${escapeHtml(title)}</div>
                    </div>
                    <!-- Croix DANS la carte du titre, qui prend toute la largeur
                         (Stefan, 17/11/2026 : plus de place pour le titre et le
                         tableau de marche). -->
                    <button type="button" class="follow-close" id="follow-close" aria-label="${around ? 'Fermer la carte' : 'Quitter le suivi'}">
                        <i data-lucide="x"></i>
                    </button>
                </div>
                <div class="wake-chip" id="follow-wake" hidden>
                    <i data-lucide="sun"></i> Écran maintenu allumé
                </div>
                ${around ? '' : `
                <div class="walk-board" id="follow-walk" hidden aria-live="polite">
                    <div class="wb-row">
                        <span class="wb-done" id="wb-done"></span><span class="wb-lbl">faits</span>
                        <span class="wb-left">reste <b id="wb-left"></b></span>
                    </div>
                    <div class="wb-bar" aria-hidden="true"><span id="wb-bar"></span></div>
                    <div class="wb-next" id="wb-next">
                        <span class="wb-num" id="wb-num"></span>
                        <span class="wb-name" id="wb-name"></span>
                        <span class="wb-in">dans <b id="wb-in"></b></span>
                    </div>
                    <div class="wb-end" id="wb-end" hidden><i data-lucide="flag"></i> Tous les lieux sont passés</div>
                    <div class="wb-off" id="wb-off" hidden>
                        <i data-lucide="alert-triangle"></i>
                        <span><b>Hors du tracé</b> · à <span id="wb-off-m"></span>, vers <span id="wb-off-dir"></span></span>
                    </div>
                </div>`}
            </div>
        </div>

        <div class="acq-toast" id="follow-acq" hidden>
            <span class="acq-spin"></span> Recherche du signal GPS…
        </div>

        <div class="acq-toast" id="follow-zoom-hint" hidden>
            <i data-lucide="zoom-in"></i> Zoomez pour voir les lieux
        </div>

        <div class="gps-invite" id="follow-invite" hidden>
            <div class="gps-invite-ico"><i data-lucide="map-pin-off"></i></div>
            <div class="gps-invite-body">
                <div class="gps-invite-t" id="follow-invite-t">Position indisponible</div>
                <div class="gps-invite-s" id="follow-invite-s" data-lead="${around ? 'Les lieux restent affichés.' : 'Le tracé reste affiché.'}"></div>
            </div>
            <button type="button" class="gps-invite-btn" id="follow-invite-btn">Comment faire ?</button>
            <button type="button" class="gps-invite-btn is-secondary" id="follow-invite-retry">Réessayer</button>
        </div>

        <div class="follow-ctl follow-ctl-zoom">
            <button type="button" id="follow-zoom-in" aria-label="Zoomer"><i data-lucide="plus"></i></button>
            <button type="button" id="follow-zoom-out" aria-label="Dézoomer"><i data-lucide="minus"></i></button>
        </div>
        <div class="follow-ctl follow-ctl-add">
            <button type="button" id="follow-add-place" aria-label="Créer un lieu à ma position">
                <i data-lucide="map-pin-plus"></i>
            </button>
        </div>
        <div class="follow-ctl follow-ctl-locate">
            <button type="button" id="follow-locate" class="is-locate" aria-label="Recentrer sur ma position">
                <i data-lucide="locate"></i>
            </button>
        </div>
    `;
    container.appendChild(overlay);
    createIcons({ icons: appIcons, root: overlay });

    // La croix pop l'entrée d'historique #follow → popstate → onHwBack →
    // followBack(). Même chemin que le Back Android (sortie unique).
    overlay.querySelector('#follow-close').addEventListener('click', () => history.back());
    // Un niveau entier par appui : le pas de la carte (zoomDelta 0.1, réglé pour
    // la molette sur PC) ne bougeait presque pas la carte à chaque toucher.
    overlay.querySelector('#follow-zoom-in').addEventListener('click', () => map.zoomIn(1));
    overlay.querySelector('#follow-zoom-out').addEventListener('click', () => map.zoomOut(1));
    overlay.querySelector('#follow-locate').addEventListener('click', recenterOnGps);
    overlay.querySelector('#follow-add-place').addEventListener('click', addPlaceDuringFollow);
    // Position bloquée (écran 68) : « Comment faire ? » ouvre l'aide en deux
    // volets (écran 69), « Réessayer » relance la recherche (si la localisation
    // du téléphone est coupée, Android propose alors de l'activer).
    // Introuvable (pas de signal) : un seul bouton, « Réessayer ».
    // Navigateur intégré (Facebook…) : « Comment faire ? » seul (fillInvite).
    overlay.querySelector('#follow-invite-btn').addEventListener('click', () => {
        if (_inviteHelp) { openGeoPermissionHelp(); return; }
        restartWatch();
    });
    overlay.querySelector('#follow-invite-retry').addEventListener('click', restartWatch);

    return overlay;
}

// ─── MARQUEURS POI CLIQUABLES (PR3) ───────────────────────────────────────────

function addPoiMarker(feature, idx) {
    const coords = feature?.geometry?.coordinates;
    if (!coords) return;
    const poiId = getPoiId(feature);
    const marker = L.marker([coords[1], coords[0]], {
        icon: createHistoryWalkIcon(feature),
        title: getPatrimonialName(feature),
    });
    marker.on('click', () => openPoiSheet(poiId));
    marker.addTo(_poiLayer);
    _poiMarkers.set(poiId, { marker, feature, idx });
    applyMarkerVisited(poiId);
}

function buildPoiMarkers() {
    _poiLayer = L.layerGroup().addTo(map);
    _poiMarkers.clear();
    if (_mode === 'around') {
        // Marqueurs posés au fil des déplacements (zone visible seulement).
        _moveHandler = () => refreshAroundMarkers();
        map.on('moveend', _moveHandler);
        return;
    }
    (state.currentCircuit || []).forEach((feature, idx) => addPoiMarker(feature, idx));
}

// « Autour de moi » : n'affiche que les lieux de la zone visible, un peu
// élargie pour qu'un léger glissement ne laisse pas de trous. Les marqueurs
// déjà posés sont gardés (pas de clignotement), ceux qui sortent de la zone
// sont retirés. Trop de lieux à l'écran → aucun, et une invite à zoomer.
function refreshAroundMarkers() {
    if (!_active || _mode !== 'around' || !_poiLayer || !map) return;
    const bounds = map.getBounds().pad(0.3);
    const inView = (state.loadedFeatures || []).filter(f => {
        const c = f?.geometry?.coordinates;
        return c && bounds.contains([c[1], c[0]]) && isShownToUser(f);
    });
    const tooMany = inView.length > AROUND_MAX_MARKERS;
    const hint = _overlay && _overlay.querySelector('#follow-zoom-hint');
    if (hint) hint.hidden = !tooMany;

    const keep = new Set(tooMany ? [] : inView.map(f => getPoiId(f)));
    _poiMarkers.forEach((entry, poiId) => {
        // Le lieu dont l'aperçu est ouvert reste sur la carte.
        if (!keep.has(poiId) && poiId !== _sheetPoiId) {
            entry.marker.remove();
            _poiMarkers.delete(poiId);
        }
    });
    if (tooMany) return;
    inView.forEach(f => { if (!_poiMarkers.has(getPoiId(f))) addPoiMarker(f, -1); });
}

// Reflète l'état « visité » sur le marqueur (atténué + pastille verte). Le
// marqueur ne DISPARAÎT pas (le masquage des visités = Lot 2).
function applyMarkerVisited(poiId) {
    const entry = _poiMarkers.get(poiId);
    if (!entry) return;
    const el = entry.marker.getElement();
    if (!el) return; // pas encore rendu → re-tenté au prochain openPoiSheet
    const done = !!getPoiProp(entry.feature, 'vu');
    el.classList.toggle('hw-mk-done', done);
}

function removePoiMarkers() {
    if (_moveHandler && map) map.off('moveend', _moveHandler);
    _moveHandler = null;
    if (_poiLayer) { _poiLayer.remove(); _poiLayer = null; }
    _poiMarkers.clear();
}

// ─── FLÈCHES DE SENS SUR LE TRACÉ ──────────────────────────────────────────────
// Chevrons posés le long du tracé réel, dans le sens de la marche : lisibles là
// où le circuit repasse au même endroit ou forme une boucle. Carte du suivi
// seulement (décision Stefan, 06/11/2026). Écart constant à l'écran : recalculé
// à chaque zoom. Non cliquables, sous les icônes des lieux.

function arrowIcon(bearing) {
    const el = document.createElement('div');
    el.className = 'follow-arrow';
    el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7"/><path d="M6 4.5 L10 8 L6 11.5"/></svg>';
    // CSSOM (autorisé par la CSP de prod, contrairement à un style="…" inline).
    // Le chevron dessiné pointe vers l'est (cap 90°).
    el.style.transform = `rotate(${Math.round(bearing - 90)}deg)`;
    return L.divIcon({ className: 'follow-arrow-icon', html: el, iconSize: [18, 18], iconAnchor: [9, 9] });
}

function drawArrows() {
    if (!_arrowLayer || !map) return;
    _arrowLayer.clearLayers();
    if (!_arrowTrack) return;
    const spacingM = ARROW_SPACING_PX * metersPerPixel(map.getCenter().lat, map.getZoom());
    arrowPositions(_arrowTrack, spacingM).forEach(({ lat, lng, bearing }) => {
        L.marker([lat, lng], {
            icon: arrowIcon(bearing),
            interactive: false,
            keyboard: false,
            zIndexOffset: -1000, // sous les icônes des lieux et le point bleu
        }).addTo(_arrowLayer);
    });
}

function buildArrows(circuit) {
    const track = circuit?.realTrack;
    _arrowTrack = Array.isArray(track) && track.length >= 2 ? track : null;
    _arrowLayer = L.layerGroup().addTo(map);
    _zoomHandler = () => drawArrows();
    map.on('zoomend', _zoomHandler);
    drawArrows();
}

function removeArrows() {
    if (_zoomHandler && map) map.off('zoomend', _zoomHandler);
    _zoomHandler = null;
    if (_arrowLayer) { _arrowLayer.remove(); _arrowLayer = null; }
    _arrowTrack = null;
}

// ─── BOTTOM SHEET D'APERÇU POI (PR3, variante A : compact, photo à gauche) ────

function revokeSheetObjUrl() {
    if (_sheetObjUrl) { URL.revokeObjectURL(_sheetObjUrl); _sheetObjUrl = null; }
}

// « À 350 M » / « À 1,2 KM » : distance à vol d'oiseau depuis la dernière position.
function formatDistance(meters) {
    if (meters < 1000) return `À ${Math.round(meters / 10) * 10} M`;
    return `À ${(meters / 1000).toFixed(1).replace('.', ',')} KM`;
}

function sheetLead(feature, idx) {
    if (_mode === 'around') {
        if (!_lastLatLng) return '';
        const c = feature.geometry.coordinates;
        return formatDistance(calculateDistance(_lastLatLng[0], _lastLatLng[1], c[1], c[0]));
    }
    const total = (state.currentCircuit || []).length;
    return `ÉTAPE ${idx + 1}${total ? ` / ${total}` : ''}`;
}

function sheetMarkup(feature, idx) {
    const lead = sheetLead(feature, idx);
    const cat = (getPoiProp(feature, 'Catégorie') || 'Lieu').toString();
    const excerpt = (getPoiProp(feature, 'info_gpx')
        || getPoiProp(feature, 'description') || '').toString().trim();
    const isVu = !!getPoiProp(feature, 'vu');
    // La photo du lieu suit la règle de la fiche (place-photo.js) : la photo
    // publiée tout de suite ; à défaut, celle de l'appareil (hydrateSheetPhoto).
    // Sans photo, pas de cadre vide : le texte prend la largeur (maquette,
    // planche 06b ; Stefan, 06/12/2026). Le cadre attend caché une photo de
    // l'appareil.
    const photoUrl = publishedPhotos(feature)[0] || null;

    return `
        <button type="button" class="pv-handle-row" id="pv-close" aria-label="Fermer l'aperçu">
            <span class="pv-handle"></span>
        </button>
        <div class="pv-row">
            <div class="pv-photo" id="pv-photo"${photoUrl ? '' : ' hidden'}>
                ${photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy">` : ''}
            </div>
            <div class="pv-body">
                <span class="pv-eyebrow">${lead ? `${lead} · ` : ''}${escapeHtml(cat.toUpperCase())}</span>
                <div class="pv-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</div>
                ${excerpt ? `<p class="pv-excerpt">${escapeHtml(excerpt)}</p>` : ''}
            </div>
        </div>
        <div class="pv-actions">
            <button type="button" class="pv-visited ${isVu ? 'is-done' : ''}" id="pv-visited">
                <i data-lucide="${isVu ? 'check-circle' : 'circle'}"></i>
                <span>${isVu ? 'Visité' : 'Marquer visité'}</span>
            </button>
            <button type="button" class="pv-fiche" id="pv-fiche">
                Fiche <i data-lucide="arrow-right"></i>
            </button>
        </div>
    `;
}

function openPoiSheet(poiId) {
    const entry = _poiMarkers.get(poiId);
    if (!entry || !_overlay) return;
    const { feature, idx } = entry;
    _sheetPoiId = poiId;
    revokeSheetObjUrl();

    const firstOpen = !_sheetEl;
    if (!_sheetEl) {
        _sheetEl = document.createElement('div');
        _sheetEl.className = 'pv-sheet';
        _overlay.appendChild(_sheetEl);
        _overlay.classList.add('has-sheet'); // masque les rafts de contrôles
    }
    _sheetEl.innerHTML = sheetMarkup(feature, idx);
    createIcons({ icons: appIcons, root: _sheetEl });

    _sheetEl.querySelector('#pv-close').addEventListener('click', () => history.back());
    _sheetEl.querySelector('#pv-visited').addEventListener('click', () => toggleVisited(poiId));
    _sheetEl.querySelector('#pv-fiche').addEventListener('click', () => exitToFiche(poiId));

    // Sans photo publiée : la suite de la règle de la fiche, photo pas encore
    // publiée puis, pour l'admin seul, photo de travail (hydratation async).
    if (!publishedPhotos(feature).length) hydrateSheetPhoto(poiId);

    // Le marqueur tapé se place dans la moitié haute (visible au-dessus du sheet).
    const c = feature.geometry.coordinates;
    map.panTo([c[1], c[0]], { animate: true, duration: 0.4 });

    // Une seule entrée d'historique pour le sheet (réouverture = swap de contenu).
    if (firstOpen) pushMobileLevel('sheet');
}

async function hydrateSheetPhoto(poiId) {
    let photo = null;
    try { photo = await unpublishedPhoto(poiId); } catch (_) { return; }
    // Le sheet a pu être fermé ou avoir changé de POI pendant l'await.
    if (!photo || !_sheetEl || _sheetPoiId !== poiId) return;
    const box = _sheetEl.querySelector('#pv-photo');
    if (!box) return;
    revokeSheetObjUrl();
    _sheetObjUrl = URL.createObjectURL(photo.blob);
    box.hidden = false; // le cadre, caché faute de photo publiée, apparaît avec elle
    if (photo.kind !== 'work') {
        box.innerHTML = `<img src="${_sheetObjUrl}" alt="">`;
        return;
    }
    // Photo de travail (admin) : marquée comme dans la fiche, cadre en tirets et
    // puce loupe, à l'échelle de la vignette. « Photo de travail » ne tient pas
    // dans 84 px : la puce dit « Travail » (Stefan, 06/12/2026). Le texte
    // complet passe par l'alt, la puce n'est qu'une marque visuelle.
    box.classList.add('is-work');
    box.innerHTML = `<img src="${_sheetObjUrl}" alt="Photo de travail">`
        + '<span class="pv-photo-work" aria-hidden="true"><span class="cartel-chip cartel-chip--warn"><i data-lucide="search"></i>Travail</span></span>';
    createIcons({ icons: appIcons, root: box });
}

async function toggleVisited(poiId) {
    const entry = _poiMarkers.get(poiId);
    if (!entry) return;
    const next = !getPoiProp(entry.feature, 'vu');
    await updatePoiData(poiId, 'vu', next); // écrit vuManual + recompute vu
    // Feedback immédiat in-place (pas d'auto-fermeture ni d'auto-avance ;
    // le lieu reste sur la carte — masquage = Lot 2).
    if (_sheetEl && _sheetPoiId === poiId) {
        const btn = _sheetEl.querySelector('#pv-visited');
        if (btn) {
            btn.classList.toggle('is-done', next);
            btn.innerHTML = `<i data-lucide="${next ? 'check-circle' : 'circle'}"></i><span>${next ? 'Visité' : 'Marquer visité'}</span>`;
            createIcons({ icons: appIcons, root: btn });
        }
    }
    applyMarkerVisited(poiId);
}

// « Voir la fiche complète » : on QUITTE le suivi (la fiche détaillée se rend
// dans #mobile-container, masqué pendant le suivi) puis on l'ouvre. Le Back
// depuis la fiche RELANCE le suivi (cf. _resumeFollowCircuitId + onHwBack) au
// lieu de retomber sur la liste des circuits.
function exitToFiche(poiId) {
    const globalIndex = state.loadedFeatures.findIndex(f => getPoiId(f) === poiId);
    if (globalIndex < 0) { showToast('Fiche introuvable.', 'error'); return; }
    const resume = currentResumeTarget();
    closeSheetInternal();
    stopFollow();
    // Mémorise APRÈS stopFollow (qui ne touche pas au flag) : le Back relancera
    // la marche. La fiche REMPLACE l'entrée #sheet (replaceLevel) au lieu d'en
    // empiler une → la pile reste [.., #follow, #p], un seul Back repop #follow
    // et reprend le suivi (sinon les entrées #follow/#sheet orphelines faisaient
    // vider le circuit au retour).
    _resumeFollow = resume;
    openDetailsPanel(globalIndex, null, false, { replaceLevel: location.hash === '#sheet' });
}

// « Nouveau lieu » pendant le suivi (retour terrain Charleroi, 05/11/2026 : le
// dock et son (+) sont masqués en plein écran). Même fenêtre que le (+) du dock.
// « Annuler » → on reste dans le suivi. « Capturer » → la fiche du nouveau lieu
// s'ouvre pour le nommer, comme « Fiche → » : le Back depuis la fiche relance
// le suivi (_resumeFollowCircuitId + onHwBack). Ici l'entrée courante est
// #follow (pas de #sheet ouvert : le bouton est masqué sous le sheet) → la
// fiche EMPILE #p, la pile reste [.., #follow, #p].
async function addPlaceDuringFollow() {
    const position = await showNewPlaceModal();
    if (!position) return;
    // Un lieu existe déjà tout près ? On demande avant de créer (écran 47).
    // « Ouvrir ce lieu » ouvre sa fiche, comme le bouton « Fiche → » du suivi.
    const answer = await askNearbyBeforeCreate(position.latitude, position.longitude);
    if (answer !== 'create') return;
    const index = createPlaceAt(position);
    // Suivi quitté pendant la fenêtre (Back Android) → création classique.
    if (!_active) { openDetailsPanel(index); return; }
    const resume = currentResumeTarget();
    stopFollow();
    _resumeFollow = resume;
    openDetailsPanel(index);
}

// Relance la carte mémorisée par exitToFiche, SANS re-pousser d'entrée
// d'historique (on vient de repop l'entrée #follow existante). Appelé par
// onHwBack au Back depuis la fiche.
export function resumeFollow(explicit) {
    // Cible explicite quand l'appelant (onHwBack) a déjà fermé la fiche via
    // closeDetailsPanel → 'details-panel:closed' a effacé le flag interne.
    const target = explicit || _resumeFollow;
    _resumeFollow = null;
    if (!target) return;
    if (target.mode === 'around') { startAroundMe({ skipHistory: true }); return; }
    if (!target.circuitId) return;
    if (state.activeCircuitId !== target.circuitId) setActiveCircuitId(target.circuitId);
    startFollow({ skipHistory: true });
}

function closeSheetInternal() {
    revokeSheetObjUrl();
    if (_sheetEl && _sheetEl.parentNode) _sheetEl.parentNode.removeChild(_sheetEl);
    _sheetEl = null;
    _sheetPoiId = null;
    if (_overlay) _overlay.classList.remove('has-sheet');
}

// ─── POINT BLEU GPS (PR2) ─────────────────────────────────────────────────────

function gpsPuckIcon() {
    // divIcon centré (iconAnchor = centre de la boîte 84×84 = le halo). Le point
    // cobalt + anneau blanc se détache du tracé bleu --brand (anti bleu-sur-bleu).
    return L.divIcon({
        className: 'gps-marker',
        html: '<div class="gps-puck"><div class="gps-halo"></div><div class="gps-pulse"></div><div class="gps-dot"></div></div>',
        iconSize: [84, 84],
        iconAnchor: [42, 42],
    });
}

function updatePuck(latlng) {
    if (!map) return;
    if (!_gpsMarker) {
        _gpsMarker = L.marker(latlng, {
            icon: gpsPuckIcon(),
            interactive: false,   // ne capte pas les clics (laisse les POI cliquables)
            keyboard: false,
            zIndexOffset: 1000,   // au-dessus du tracé et des marqueurs POI
        }).addTo(map);
    } else {
        _gpsMarker.setLatLng(latlng);
    }
}

function removePuck() {
    if (_gpsMarker) { _gpsMarker.remove(); _gpsMarker = null; }
}

function recenterOnGps() {
    if (!map) return;
    if (!_lastLatLng) {
        showToast('Position pas encore disponible…', 'info', 2000);
        return;
    }
    // Ré-engage le mode-follow (un pan manuel l'avait désengagé) + recentre.
    _followMode = true;
    map.flyTo(_lastLatLng, Math.max(map.getZoom(), 16), { animate: true, duration: 0.5 });
}

// ─── ÉTATS GPS (acquisition / live / refusé) ──────────────────────────────────

function setGpsState(stateName) {
    _gpsState = stateName;
    if (!_overlay) return;
    const noPosition = stateName === 'blocked' || stateName === 'unavailable';
    const acq = _overlay.querySelector('#follow-acq');
    const invite = _overlay.querySelector('#follow-invite');
    if (acq) acq.hidden = stateName !== 'acquiring';
    if (invite) invite.hidden = !noPosition;
    if (noPosition) fillInvite(stateName === 'blocked');
    // L'invite GPS (refusé) occupe le coin bas → masque les rafts de contrôles
    // pour éviter qu'ils chevauchent le bouton « Autoriser ». De toute façon,
    // sans position il n'y a pas de point bleu à recentrer ni d'intérêt au zoom
    // dans ce cas transitoire. (Même logique que `.has-sheet`.)
    _overlay.classList.toggle('has-invite', noPosition);
    // Le point bleu n'a de sens qu'en 'live' (on a une position).
    if (stateName !== 'live') removePuck();
    // Sans position, le tableau de marche n'a plus rien à dire de vrai.
    if (noPosition) {
        const board = _overlay.querySelector('#follow-walk');
        if (board) board.hidden = true;
        clearOffLine();
    }
}

// Encadré sans position : bloquée (écran 68) → les deux réglages, « Comment
// faire ? » + « Réessayer » ; introuvable (pas de signal) → « Réessayer » seul.
// Navigateur intégré (Facebook…), quel que soit le code : la position n'y
// arrivera pas, « Réessayer » ne servirait à rien ; « Comment faire ? » donne
// le geste qui ouvre Heripia dans son navigateur (décision du 05/12/2026).
function fillInvite(blocked) {
    const t = _overlay.querySelector('#follow-invite-t');
    const sub = _overlay.querySelector('#follow-invite-s');
    const btn = _overlay.querySelector('#follow-invite-btn');
    const retry = _overlay.querySelector('#follow-invite-retry');
    const lead = sub?.dataset.lead || '';
    const inApp = inAppGeoSentence(); // '' hors navigateur intégré
    _inviteHelp = blocked || !!inApp;
    if (t) t.textContent = _inviteHelp ? 'Position indisponible' : 'Position introuvable';
    if (sub) sub.textContent = inApp
        ? `${lead} ${inApp}`
        : blocked
            ? `${lead} Pour vous voir avancer, vérifiez que la localisation du téléphone est activée et que la position est autorisée pour Heripia.`
            : `${lead} Vérifiez que la localisation du téléphone est activée.`;
    if (btn) btn.textContent = _inviteHelp ? 'Comment faire ?' : 'Réessayer';
    if (retry) retry.hidden = !blocked || !!inApp;
}

function restartWatch() {
    _hadFix = false;
    _gpsErrStreak = 0;
    startWatch();
}

// ─── TABLEAU DE MARCHE (17/11/2026) ───────────────────────────────────────────

// Lieux du circuit sur le tracé : leur point d'accès s'il y en a un (là où le
// tracé les rejoint), sinon le lieu lui-même.
function buildWalkTracker(circuit) {
    const track = circuit?.realTrack;
    _walkPlaces = (state.currentCircuit || []).filter(f => f?.geometry?.coordinates);
    const places = _walkPlaces.map(f => {
        const ap = getAccessPoint(f); // [lon, lat]
        const c = ap || f.geometry.coordinates;
        return [c[1], c[0]];
    });
    _walk = Array.isArray(track) && track.length >= 2 ? createWalkTracker(track, places) : null;
}

function clearOffLine() {
    if (_offLayer) { _offLayer.remove(); _offLayer = null; }
}

// Pointillé de la position au point le plus proche du tracé (hors du tracé).
function drawOffLine(from, to) {
    if (!map) return;
    if (!_offLayer) _offLayer = L.layerGroup().addTo(map);
    _offLayer.clearLayers();
    // Rendu SVG (trackRenderer) : la carte peint en canvas par défaut, où les
    // classes CSS ne s'appliquent pas.
    L.polyline([from, to], { className: 'follow-off-line', interactive: false, renderer: trackRenderer() }).addTo(_offLayer);
    L.circleMarker(to, { className: 'follow-off-dot', radius: 5, interactive: false, renderer: trackRenderer() }).addTo(_offLayer);
}

function updateWalkBoard(ll) {
    const board = _overlay && _overlay.querySelector('#follow-walk');
    if (!board || !_walk) return;
    const s = _walk.update(ll);
    const $ = (id) => board.querySelector(`#${id}`);
    board.hidden = false;
    board.classList.toggle('is-off', s.off);
    $('wb-done').textContent = formatWalkDistance(s.done);
    $('wb-left').textContent = formatWalkDistance(s.left);
    // Largeur posée par le CSSOM (la CSP de prod refuse les attributs style).
    $('wb-bar').style.width = `${Math.round(Math.min(1, s.share) * 100)}%`;
    const next = s.next;
    $('wb-next').hidden = s.off || !next;
    $('wb-end').hidden = s.off || !!next || s.done === 0;
    $('wb-off').hidden = !s.off;
    if (next && !s.off) {
        const f = _walkPlaces[next.index];
        $('wb-num').textContent = String(next.index + 1);
        $('wb-name').textContent = f ? getPatrimonialName(f) : '';
        $('wb-in').textContent = formatWalkDistance(next.inM);
    }
    if (s.off) {
        $('wb-off-m').textContent = formatWalkDistance(s.offM);
        $('wb-off-dir').textContent = s.direction;
        drawOffLine(ll, s.nearest);
    } else {
        clearOffLine();
    }
}

function onPosition(pos) {
    _hadFix = true;
    _gpsErrStreak = 0;
    const ll = [pos.coords.latitude, pos.coords.longitude];
    _lastLatLng = ll;
    setGpsState('live');
    updatePuck(ll);
    if (_mode === 'circuit') updateWalkBoard(ll);
    if (_mode === 'around' && !_zoneShown) showAroundZone(ll);

    // Recentrage automatique au 1er fix : « voilà où tu es » (zoom-in + flyTo).
    if (!_didInitialRecenter) {
        _didInitialRecenter = true;
        map.flyTo(ll, Math.max(map.getZoom(), 16), { animate: true, duration: 0.6 });
        return;
    }

    // Mode-follow : la carte garde le point bleu en vue pendant la marche. Pour
    // NE PAS avoir une « carte qui sautille » (raison du design initial), on ne
    // recentre QUE lorsque le point quitte la zone centrale (~50 % du milieu de
    // l'écran), par un panTo doux. Le pan manuel désengage `_followMode` (handler
    // dragstart, posé dans startFollow) ; le bouton « Recentrer » le ré-engage.
    // Suspendu tant qu'un sheet POI est ouvert (`!_sheetEl`) : sinon un fix GPS
    // bougerait la carte sous le panneau (annulerait son recadrage en moitié haute).
    if (_followMode && !_sheetEl && map.getBounds && !map.getBounds().pad(-0.25).contains(ll)) {
        map.panTo(ll, { animate: true, duration: 0.5 });
    }
}

// « CARTE · MELLET » : zone de la position, inscrite une fois au 1er fix.
function showAroundZone(ll) {
    _zoneShown = true;
    const zone = getZoneFromCoords(ll[0], ll[1]) || '';
    const el = _overlay && _overlay.querySelector('#follow-eyebrow');
    if (!el || !zone) return;
    el.innerHTML = eyebrowHtml('locate', 'CARTE', zone);
    createIcons({ icons: appIcons, root: el });
}

// Seuil de pertes consécutives avant de réafficher « Recherche du signal GPS… ».
// watchPosition a un timeout de 15 s → 3 échecs ≈ 45 s sans position : au-delà,
// laisser le point bleu figé ferait croire au marcheur qu'il est encore « là ».
const GPS_LOSS_STREAK = 3;

function onGpsError(err) {
    // Bloquée (code 1) : refusée pour le site OU localisation du téléphone
    // coupée, indiscernables (test E, S25, 26/11/2026). Aucune position ne
    // reviendra seule → encadré « Position indisponible », même en cours de
    // suivi.
    if (isGeoBlocked(err)) {
        console.warn('[follow] position bloquée (refus ou localisation coupée)');
        setGpsState('blocked');
        return;
    }
    if (!_hadFix) {
        console.warn('[follow] GPS indisponible :', err?.code, err?.message);
        // Introuvable : la recherche continue, et le prochain fix rebascule en
        // live.
        setGpsState('unavailable');
        return;
    }
    // Erreur transitoire après un 1er fix (perte momentanée) : on garde le
    // dernier point affiché. Mais une perte LONGUE (ruelle couverte, GPS coupé)
    // figerait le point bleu en silence (audit R4) → au-delà du seuil, on
    // réaffiche « Recherche… » et on retire le point obsolète ; le prochain
    // fix (onPosition) rebascule en live et remet le point.
    _gpsErrStreak++;
    if (_gpsErrStreak >= GPS_LOSS_STREAK) setGpsState('acquiring');
}

function startWatch() {
    if (!navigator.geolocation) { setGpsState('unavailable'); return; }
    setGpsState('acquiring');
    // On nettoie un éventuel watch précédent (cas « Autoriser » re-cliqué).
    if (_watchId !== null) { navigator.geolocation.clearWatch(_watchId); _watchId = null; }
    _watchId = navigator.geolocation.watchPosition(
        onPosition,
        onGpsError,
        { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    );
}

function stopWatch() {
    if (_watchId !== null) { navigator.geolocation.clearWatch(_watchId); _watchId = null; }
}

// ─── SCREEN WAKE LOCK (écran maintenu allumé pendant la marche) ───────────────
// Sans ça, l'écran se verrouille en ~30 s et watchPosition gèle. Le lock est
// automatiquement relâché quand l'onglet passe en arrière-plan → on le
// ré-acquiert au retour au premier plan (visibilitychange).

async function requestWakeLock() {
    if (!('wakeLock' in navigator)) return; // non supporté (iOS < 16.4…) : on n'affiche pas la puce
    try {
        _wakeLock = await navigator.wakeLock.request('screen');
        _wakeLock.addEventListener('release', () => { setWakeChip(false); });
        setWakeChip(true);
    } catch (e) {
        // Refus (batterie faible…) : non bloquant, on continue sans la puce.
        _wakeLock = null;
        setWakeChip(false);
    }
}

function releaseWakeLock() {
    if (_wakeLock) { _wakeLock.release().catch(() => {}); _wakeLock = null; }
    setWakeChip(false);
}

function setWakeChip(on) {
    const chip = _overlay && _overlay.querySelector('#follow-wake');
    if (chip) chip.hidden = !on;
}

// ─── CYCLE DE VIE DU SUIVI ────────────────────────────────────────────────────

export function startFollow(opts = {}) {
    if (_active) return;
    const circuit = getActiveCircuit();
    if (!circuitHasTrace(circuit)) return; // garde-fou : pas de plein écran vide
    openMap('circuit', circuit, opts);
}

// « Autour de moi » : la carte du suivi, sans circuit (bouton « Carte » du dock).
export function startAroundMe(opts = {}) {
    if (_active) return;
    openMap('around', null, opts);
}

function openMap(mode, circuit, opts) {
    _mode = mode;
    _active = true;
    // On révèle #map AVANT d'initialiser Leaflet : le conteneur a ainsi ses
    // vraies dimensions au moment du L.map() (sinon init à taille 0).
    document.body.classList.add('follow-active');
    // Autour de moi : le tracé d'un circuit resté actif est masqué (CSS).
    document.body.classList.toggle('follow-around', mode === 'around');

    // Init paresseuse : sur mobile la carte n'existe pas encore au 1er suivi.
    // `map` est un live binding ESM → il reflète la réassignation d'initMap.
    if (!map) {
        initMap();
        // Le listener `circuit:updated` (→ drawLineOnMap) vient d'être
        // enregistré par initMap : on (re)dessine le tracé du circuit actif.
        notifyCircuitChanged();
    }
    if (!map) { // init impossible (cas extrême) → on annule proprement
        _active = false;
        _mode = 'circuit';
        document.body.classList.remove('follow-active', 'follow-around');
        showToast('Carte indisponible.', 'error');
        return;
    }

    _overlay = buildOverlay(circuit);
    buildPoiMarkers(); // marqueurs POI cliquables (PR3)
    if (mode === 'circuit') {
        buildArrows(circuit);      // flèches de sens sur le tracé
        buildWalkTracker(circuit); // tableau de marche (au 1er fix GPS)
    }

    // Entrée d'historique : le Back Android (et la croix) quittent le suivi
    // au lieu de revenir à la liste des circuits. À la REPRISE depuis une fiche
    // (resumeFollow), on vient de repop l'entrée #follow existante → ne pas en
    // empiler une nouvelle (skipHistory).
    if (!opts.skipHistory) pushMobileLevel('follow');

    // Resync de la taille interne Leaflet (le conteneur vient de passer de
    // display:none à plein écran) puis cadrage sur le tracé, au frame suivant
    // (DOM stabilisé).
    requestAnimationFrame(() => {
        if (!_active || !map) return;
        map.invalidateSize();
        if (mode === 'around') {
            // Lieux de la vue courante en attendant le 1er fix GPS, qui recentre
            // sur la position ; ensuite chaque déplacement rafraîchit les marqueurs.
            refreshAroundMarkers();
            return;
        }
        // Les marqueurs sont rendus : on peut appliquer l'état « visité ».
        _poiMarkers.forEach((_v, poiId) => applyMarkerVisited(poiId));
        const points = getFitPoints(circuit);
        if (points.length > 0) {
            eventBus.emit('map:fit-bounds-to-points', {
                points,
                options: { padding: [40, 40], maxZoom: 17 }
            });
        }
    });

    // GPS + Wake Lock (PR2)
    _hadFix = false;
    _gpsErrStreak = 0;
    _didInitialRecenter = false;
    _zoneShown = false;
    // Mode-follow ON par défaut ; un pan manuel le désengage (regarder autour
    // sans que la carte ne resaute sur le point), le bouton « Recentrer » le
    // ré-engage. Les panTo/flyTo programmatiques NE déclenchent PAS 'dragstart'
    // (Leaflet : dragstart = geste utilisateur) → pas d'auto-désengagement.
    _followMode = true;
    _dragHandler = () => { _followMode = false; };
    map.on('dragstart', _dragHandler);
    startWatch();
    // Position autorisée dans les réglages pendant le suivi → on relance seul
    // (écran 66 : « votre position apparaîtra toute seule »).
    _unsubGeoPerm = onGeoPermissionGranted(() => {
        if (_active && (_gpsState === 'blocked' || _gpsState === 'unavailable')) restartWatch();
    });
    requestWakeLock();
    _visHandler = () => {
        if (document.visibilityState !== 'visible' || !_active) return;
        requestWakeLock();
        // Retour des réglages (navigateur ou téléphone) sans événement
        // « change » : un nouvel essai ; si rien n'a changé, l'encadré reste.
        if (_gpsState === 'blocked' || _gpsState === 'unavailable') restartWatch();
    };
    document.addEventListener('visibilitychange', _visHandler);
}

// Point d'entrée unique du Back/croix pendant le suivi : si un sheet POI est
// ouvert, on le ferme d'abord ; sinon on quitte le suivi. (Appelé par
// mobile-nav.onHwBack, déclenché par le pop de l'entrée d'historique.)
export function followBack() {
    if (_sheetEl) { closeSheetInternal(); return; }
    stopFollow();
}

export function stopFollow() {
    if (!_active) return;
    _active = false;

    // Sheet + marqueurs POI (PR3)
    closeSheetInternal();
    removePoiMarkers();
    removeArrows();
    clearOffLine();
    _walk = null;
    _walkPlaces = [];

    // GPS + Wake Lock teardown (PR2)
    stopWatch();
    if (_unsubGeoPerm) { _unsubGeoPerm(); _unsubGeoPerm = null; }
    _gpsState = null;
    _inviteHelp = false;
    releaseWakeLock();
    removePuck();
    if (_visHandler) { document.removeEventListener('visibilitychange', _visHandler); _visHandler = null; }
    if (_dragHandler && map) { map.off('dragstart', _dragHandler); }
    _dragHandler = null;
    _followMode = true;
    _lastLatLng = null;
    _hadFix = false;
    _gpsErrStreak = 0;
    _didInitialRecenter = false;

    document.body.classList.remove('follow-active', 'follow-around');
    _mode = 'circuit';
    if (_overlay && _overlay.parentNode) _overlay.parentNode.removeChild(_overlay);
    _overlay = null;

    // La carte redevient display:none ; resync pour éviter un état de taille
    // figé au prochain affichage.
    requestAnimationFrame(() => { if (map) map.invalidateSize(); });
}

// Anti-fuite : toute fermeture NORMALE de la fiche (bouton X, ou Back non-repris)
// passe par closeDetailsPanel → 'details-panel:closed' → annule une reprise de
// suivi en attente. La reprise (resumeFollow) ne passe PAS par closeDetailsPanel
// (elle remet currentFeatureId à null directement) → n'émet pas cet event, son
// flag survit jusqu'à sa consommation. Empêche un flag résiduel de relancer un
// suivi lors d'un Back depuis une fiche ouverte plus tard par un autre chemin.
eventBus.on('details-panel:closed', () => { _resumeFollow = null; });
