// state.js
import { getCategoryLabels } from './taxonomy.js';

export const APP_VERSION = '3.7.710'; // Historique des livraisons -> voir CHANGELOG.md (a la racine)
// Plafond TECHNIQUE, pas une règle éditoriale (15 → 30 le 05/11/2026, Charleroi :
// lieux urbains serrés, 15 lieux ≈ 3 km). Ce qui le borne : le QR de partage mobile
// (?import= liste chaque id, ~1 000 caractères à 30 lieux) et le tracé (une requête
// BRouter par tronçon, toutes en parallèle). La longueur de la marche, elle, se
// juge au km affiché, pas à ce plafond.
export const MAX_CIRCUIT_POINTS = 30;

// POI_CATEGORIES : liste plate des libellés de catégories, dérivée du référentiel
// taxonomy.js (source : public/poi-categories.json, chargé async au boot). Le
// fallback initial vient du FALLBACK intégré à taxonomy.js. Binding ESM live :
// la réassignation via setPoiCategories est visible côté importeurs sans reload.
export let POI_CATEGORIES = getCategoryLabels();

export function setPoiCategories(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return;
    // Tri français : le tri par défaut rangeait « Édifice civil » et « Église » après
    // « Vestige industriel » (É vient après Z dans l'ordre des codes).
    POI_CATEGORIES = [...arr].sort((a, b) => a.localeCompare(b, 'fr'));
}

/**
 * Destination de dernier recours, quand ni `currentMapId` ni `destinations.json`
 * ne répondent (boot interrompu, config illisible hors-ligne à froid).
 *
 * ⚠️ C'est le SEUL endroit du code où ce nom peut être écrit en dur. Il l'était
 * dans 19 expressions avant le 07/09/2026, ce qui rendait le jour du changement de
 * destination par défaut impossible à faire sans chasse au grep. Ailleurs, passer
 * par `getActiveMapId()` (clés de données) ou par les sélecteurs de nom/pays
 * (affichage), jamais par la chaîne littérale.
 */
export const DEFAULT_MAP_ID = 'djerba';

// --- 1. LE FRIGO (L'État Global) ---
export const state = {
    isMobile: false,
    currentMapId: null,
    // Structure par défaut robuste pour éviter les crashs si le JSON manque
    destinations: {
        activeMapId: DEFAULT_MAP_ID,
        maps: {}
    },
    userData: {},
    myCircuits: [],
    officialCircuits: [],
    officialCircuitsStatus: {}, // Statut (Completed) des circuits officiels
    officialCircuitsStatusUpdatedAt: {}, // Date (ms) du dernier changement de ce statut, par circuit — synchro Gist (cf. visited-state.js)
    testedCircuits: {},         // Circuits testés sur le terrain par l'admin (badge 🛡️)
    geojsonLayer: null,
    loadedFeatures: [],
    currentFeatureId: null,
    currentCircuitIndex: null,
    // Refactor PR2 (15/05/2026) : renommé depuis `isSelectionModeActive`.
    // Sémantique stricte : true uniquement quand l'user est en train de créer
    // un circuit (sélection de POIs depuis la carte). Auparavant utilisé aussi
    // comme drapeau « panneau Circuit ouvert » en consultation — usages
    // détournés retirés en PR2 au profit de switchSidebarTab + renderCircuitPanel
    // appelés directement.
    isCircuitCreationMode: false,
    currentCircuit: [],
    customFeatures: [],
    hiddenPoiIds: [],
    customDraftName: null, // Titre personnalisé pour le brouillon
    activeCircuitId: null,
    // Édition d'un circuit chargé : true quand admin clique "Modifier" sur un
    // officiel/vérifié et qu'on garde l'ID pour mettre à jour (pas de duplication).
    // applyCircuitMode lit ce flag pour forcer data-mode='create' même si
    // activeCircuitId est set.
    editingMode: false,
    // Filtre POI sur la liste des circuits (Mes Circuits) : true uniquement
    // quand la searchbar a sélectionné un POI. Un clic carte sur un POI ne
    // doit PAS activer ce filtre (juste ouvrir la fiche POI).
    poiFilterFromSearch: false,
    orthodromicPolyline: null,
    realTrackPolyline: null,
    // Routing in-app niveau 2 — focus mode (PR2). État de SESSION uniquement,
    // jamais persisté dans le circuit (décision « trace finale seule » : seul
    // circuit.realTrack est sauvegardé, pas les points qui l'ont produit).
    routeAddPlace: false,      // … et que « Ajouter un lieu » y est actif : un clic sur un lieu l'ajoute
    routePanelOpen: false,     // true pendant que le panneau « Itinéraire » est ouvert (circuit-compare.js)
    routeSegments: null,       // [{coords:[[lat,lon],…], ok:bool, distanceKm}] — découpage POI→POI du tracé courant
    // Clé des poiIds (ordonnés) au moment où le tracé a été posé/édité. Sert à
    // détecter qu'un tracé est PÉRIMÉ : si la séquence de POIs change ensuite, on
    // garde le tracé mais on affiche le badge « à re-tracer » (modèle validé :
    // éditer ne jette plus le tracé). Session uniquement, reset au chargement.
    routeBasisKey: null,
    // Tracé provisoire des étapes changées, pas encore enregistré (route-follow.js ;
    // à lire par routePreview(), route-preview.js). Session uniquement.
    routePreview: null,
    // Copie d'un circuit officiel en cours de modification : l'officiel, dont elle
    // reprend le tracé, la variante et les points de passage. Gardé dans le brouillon.
    copiedCircuitId: null,
    // Calques de référence (PR3, plusieurs depuis le 17/11/2026) : traces GPX
    // importées (Wikiloc…) affichées en fond comme guides visuels.
    // [{ id, name, latlngs:[[lat,lon],…], visible, color }].
    // Session uniquement, n'entrent PAS dans le tracé (circuit-reference-layer.js).
    referenceLayers: [],
    ghostMarker: null, // Marqueur temporaire pour la recherche de coordonnées
    draggingMarkerId: null, // Marqueur en cours de déplacement (pour ignorer le clic)
    hasUnexportedChanges: false,
    isAdmin: false, // Mode admin (bouton « Admin » de la barre du haut)
    // Liste blacklist : circuits cachés du listing (officiels + perso confondus).
    // [] (défaut) = tous visibles. Cohérence : la blacklist filtre la sidebar
    // Mes Circuits, le compteur planifié des POIs et le calcul du Carnet de voyage.
    hiddenCircuitIds: [],
    // Date (ms) du dernier « cacher / réafficher », par circuit — synchro Gist,
    // le plus récent gagne (sync-stamps.js, 18/11/2026).
    hiddenCircuitIdsUpdatedAt: {},
    // [ADMIN] Intentions de suppression de circuits OFFICIELS, en attente de
    // publication. Persisté (IndexedDB) car officialCircuits est rechargé depuis
    // l'index distant à chaque démarrage : sans ça, un F5 avant publication
    // effacerait silencieusement les suppressions en cours. Vidé des ids
    // effectivement publiés à la fin de publishChanges.
    // NON synchronisé par le Gist : c'est une intention de travail admin, pas
    // une donnée utilisateur (gist-sync.js énumère ses clés explicitement).
    deletedOfficialCircuitIds: [],
    // selectionModeFilters supprimé (point #5 audit Stefan) : le filtre topbar
    // (activeFilters) gère désormais le filtrage en mode normal ET en mode création.
    activeFilters: {
        categories: [],
        // 3-states refonte filtres (Claude Design) : 'all' (par défaut) | 'hide' | 'only'
        // L'ancien topbar (toggle binaire) bascule entre 'all' et 'hide' uniquement.
        vus: 'all',
        planifies: 'all',
        verified: 'all',
        candidate: 'all',
        // Caché aux visiteurs (ex-« introuvable sur la carte ») : masqué par
        // défaut — un visiteur non admin ne doit pas se voir proposer un lieu
        // dont l'existence n'est pas confirmée. setIsAdmin() resynchronise
        // cette valeur à chaque connexion/déconnexion admin.
        introuvableCarte: 'hide',
        // Checklist de vérification (15/08/2026), admin-only comme candidate/
        // introuvableCarte — file de travail, sans sens pour un visiteur.
        osmChecked: 'all',
        mapsChecked: 'all',
        mapsHasPhoto: 'all',
        jalelChecked: 'all',
        // Photos de travail (userData.workPhotos) : admin-only comme la
        // checklist — le bloc lui-même est masqué au visiteur dans le Rich
        // Editor, un filtre dessus n'aurait rien à montrer.
        workPhotos: 'all',
        photo: 'all',
        description: 'all',
        incontournablesOnly: false,
        zone: null
    },
    // Point de départ pour le tri par proximité (GPS ou lieu de l'app, défini
    // depuis le contrôle de tri de la liste des circuits — cf. start-point.js).
    // Celui de la destination ouverte (start-point-store.js).
    // null = non défini → tri par proximité désactivé.
    // { lat, lng, savedAt } = défini.
    homeLocation: null
};

// --- 2. LES MAJORDOMES (Les "Gardiens" de l'état) ---
// À partir de maintenant, les autres fichiers devront utiliser ces fonctions 
// pour modifier l'état, au lieu de le faire en cachette.

// Gardien pour activer/désactiver le mode Création de circuit.
// Refactor PR2 : renommé depuis setSelectionMode (sémantique stricte).
export function setCircuitCreationMode(isActive) {
    state.isCircuitCreationMode = isActive;
}

// Gardien pour vider le brouillon de circuit
export function resetCurrentCircuit() {
    state.currentCircuit = [];
}

// Gardien pour changer de carte/zone
export function setCurrentMap(mapId) {
    state.currentMapId = mapId;
}

/**
 * Identifiant de la destination active, pour tout ce qui a besoin d'une CLÉ :
 * lecture/écriture IndexedDB (clés composites `[mapId, poiId]`), chemins GitHub,
 * URLs de fichiers. Chaîne identique à celle des deux sélecteurs ci-dessous —
 * `currentMapId` d'abord, puis la destination active de `destinations.json`.
 *
 * ⚠️ NE PAS confondre avec `getActiveDestinationName` / `getActiveDestinationCountry`,
 * juste en dessous : eux s'arrêtent AVANT tout repli en dur et renvoient `''` si
 * inconnu, parce qu'un « Djerba » affiché ou envoyé dans une recherche web suivrait
 * silencieusement l'utilisateur à Hammamet. Ici c'est l'inverse : une clé vide
 * casserait la lecture des données, donc on garantit une valeur.
 *
 * Remplace 17 `state.currentMapId || 'djerba'` disséminés (07/09/2026) : le repli
 * existait partout, mais chaque site le réécrivait — ajouter une destination
 * obligeait à les retrouver un par un.
 * @returns {string}
 */
export function getActiveMapId() {
    return state.currentMapId || state.destinations?.activeMapId || DEFAULT_MAP_ID;
}

/**
 * Nom affichable de la destination active (« Djerba », « Hammamet »…), lu depuis
 * destinations.json. Sélecteur partagé : sert à contextualiser ce qui sort de
 * l'app (recherche web) et les libellés d'accueil.
 *
 * Retourne '' si inconnu — JAMAIS un nom en dur : l'app est multi-destination,
 * et un « Djerba » codé en dur suivrait silencieusement l'utilisateur à Hammamet.
 * Aux appelants de choisir leur repli (texte d'UI vs requête à ne pas polluer).
 * @returns {string}
 */
export function getActiveDestinationName() {
    const id = state.currentMapId || state.destinations?.activeMapId;
    return state.destinations?.maps?.[id]?.name || '';
}

/**
 * Libellé d'une destination pour l'interface (titre de la page, sélecteur de
 * destination, Centre de Contrôle) : son `name` dans destinations.json, sinon son
 * identifiant avec une majuscule. Ces libellés affichaient l'identifiant seul,
 * donc « Charleroi » pour la destination renommée « Wallonie » (02/11/2026).
 * @param {string} mapId
 * @returns {string}
 */
export function getDestinationLabel(mapId) {
    const name = state.destinations?.maps?.[mapId]?.name;
    if (name) return name;
    return mapId ? mapId.charAt(0).toUpperCase() + mapId.slice(1) : '';
}

/**
 * Code pays ISO de la destination active (`country` dans destinations.json,
 * ex. 'tn'). Même contrat que getActiveDestinationName : '' si inconnu, jamais
 * de valeur en dur — c'est ce code qui choisit le plan de numérotation des
 * téléphones (formatPhone, utils.js), et se tromper de pays formaterait un
 * numéro marocain aux règles tunisiennes.
 * @returns {string}
 */
export function getActiveDestinationCountry() {
    const id = state.currentMapId || state.destinations?.activeMapId;
    return state.destinations?.maps?.[id]?.country || '';
}

/**
 * Page Facebook de la destination active (`facebook` dans destinations.json).
 * Une page par destination depuis le 09/11/2026 : « Heripia » pour Djerba,
 * « Heripia Wallonie » pour la Wallonie. Même contrat que les sélecteurs
 * ci-dessus : '' si la destination n'a pas de page — le bouton « Page Facebook »
 * est alors caché, plutôt que d'envoyer vers la page d'une autre destination.
 * Seul un lien http(s) est rendu (même garde que le champ Facebook des fiches).
 * @returns {string}
 */
export function getActiveDestinationFacebook() {
    const id = state.currentMapId || state.destinations?.activeMapId;
    const url = (state.destinations?.maps?.[id]?.facebook || '').trim();
    return /^https?:\/\//i.test(url) ? url : '';
}

// Gardien pour définir les points d'intérêt chargés (features)
export function setLoadedFeatures(features) {
    state.loadedFeatures = features || [];
}

// Gardien pour remplacer toute la liste des circuits persos
export function setMyCircuits(circuits) {
    state.myCircuits = circuits || [];
}

// Gardien pour ajouter un circuit perso
export function addMyCircuit(circuit) {
    if (!circuit) return;
    state.myCircuits.push(circuit);
}

// Gardien pour mettre à jour un circuit perso existant
export function updateMyCircuit(updatedCircuit) {
    if (!updatedCircuit) return;
    const index = state.myCircuits.findIndex(c => String(c.id) === String(updatedCircuit.id));
    if (index !== -1) {
        state.myCircuits[index] = updatedCircuit;
    } else {
        console.warn(`[State] Impossible de mettre à jour le circuit ${updatedCircuit.id}, il n'existe pas.`);
    }
}

// Gardien pour supprimer un circuit perso
export function removeMyCircuit(circuitId) {
    state.myCircuits = state.myCircuits.filter(c => String(c.id) !== String(circuitId));
}

// Gardien pour ajouter un point au circuit
/** @param {number} [index] son rang ; à la fin sans lui */
export function addPoiToCurrentCircuit(feature, index = state.currentCircuit.length) {
    state.currentCircuit.splice(index, 0, feature);
}

// --- Nouveaux Gardiens ajoutés (Nettoyage de Dette Technique) ---

export function setUserData(userData) {
    state.userData = userData || {};
}

export function setOfficialCircuits(circuits) {
    state.officialCircuits = circuits || [];
}

export function setOfficialCircuitsStatus(status) {
    state.officialCircuitsStatus = status || {};
}

export function setOfficialCircuitsStatusUpdatedAt(stamps) {
    state.officialCircuitsStatusUpdatedAt = stamps || {};
}

export function setTestedCircuits(tested) {
    state.testedCircuits = tested || {};
}

export function setGeojsonLayer(layer) {
    state.geojsonLayer = layer;
}

export function setCurrentFeatureId(featureId) {
    state.currentFeatureId = featureId;
}

export function setCurrentCircuitIndex(index) {
    state.currentCircuitIndex = index;
}

export function setCurrentCircuit(features) {
    state.currentCircuit = features || [];
}

export function setCustomFeatures(features) {
    state.customFeatures = features || [];
}

export function setHiddenPoiIds(ids) {
    state.hiddenPoiIds = ids || [];
}

export function setHiddenCircuitIds(ids) {
    state.hiddenCircuitIds = Array.isArray(ids) ? ids.map(String) : [];
}

export function setHiddenCircuitIdsUpdatedAt(stamps) {
    state.hiddenCircuitIdsUpdatedAt = stamps && typeof stamps === 'object' ? stamps : {};
}

export function setDeletedOfficialCircuitIds(ids) {
    state.deletedOfficialCircuitIds = Array.isArray(ids) ? ids.map(String) : [];
}

export function setCustomDraftName(name) {
    state.customDraftName = name;
}

export function setActiveCircuitId(id) {
    state.activeCircuitId = id;
    // Charger un nouveau circuit (ou clear) sort automatiquement du mode édition.
    state.editingMode = false;
    // …et invalide la base de péremption du tracé (recalculée à l'édition/au tracé
    // du circuit fraîchement chargé).
    state.routeBasisKey = null;
    state.routePreview = null;
    state.copiedCircuitId = null;
}

export function setEditingMode(value) {
    state.editingMode = value === true;
}

export function setPoiFilterFromSearch(value) {
    state.poiFilterFromSearch = value === true;
}

export function setOrthodromicPolyline(polyline) {
    state.orthodromicPolyline = polyline;
}

export function setRealTrackPolyline(polyline) {
    state.realTrackPolyline = polyline;
}

export function setGhostMarker(marker) {
    state.ghostMarker = marker;
}

export function setDraggingMarkerId(id) {
    state.draggingMarkerId = id;
}

export function setIsAdmin(isAdmin) {
    if (state.isAdmin === isAdmin) return;
    state.isAdmin = isAdmin;
    // « Caché aux visiteurs » : visible pour l'admin (doit pouvoir les
    // retrouver pour aller les vérifier sur le terrain), masqué par défaut
    // dès qu'on repasse non-admin (logout = aperçu fidèle de ce que voit un
    // visiteur). Ne touche pas un choix manuel fait PENDANT la session admin
    // (ex. 'only' = file de revue) : ce n'est resynchronisé qu'à la transition.
    state.activeFilters.introuvableCarte = isAdmin ? 'all' : 'hide';
}

export function setDestinations(destinations) {
    state.destinations = destinations;
}

export function setHasUnexportedChanges(value) {
    state.hasUnexportedChanges = value;
}

// setSelectionModeFilters supprimé (point #5 audit Stefan).
// Le filtre topbar (setActiveFilters) gère désormais tous les modes.

export function setActiveFilters(filters) {
    state.activeFilters = filters || {};
}

// Majordome granulaire : modifie une seule clé du filtre actif.
// Utile pour les toggles individuels (vus, planifies, zone, etc.) sans remplacer tout l'objet.
export function setActiveFilter(key, value) {
    if (!key) return;
    if (!state.activeFilters) state.activeFilters = {};
    state.activeFilters[key] = value;
}

// Majordome granulaire : marque/démarque un circuit testé par l'admin.
// value falsy → suppression de la clé (évite la pollution de l'objet).
export function setTestedCircuit(circuitId, value) {
    if (!circuitId) return;
    if (!state.testedCircuits) state.testedCircuits = {};
    if (value) {
        state.testedCircuits[circuitId] = true;
    } else {
        delete state.testedCircuits[circuitId];
    }
}

// Majordome granulaire : statut "Completed" d'un circuit officiel.
export function setOfficialCircuitStatus(circuitId, value) {
    if (!circuitId) return;
    if (!state.officialCircuitsStatus) state.officialCircuitsStatus = {};
    state.officialCircuitsStatus[circuitId] = value;
}

// Majordome pour le point de départ (tri par proximité).
// Accepte { lat, lng, savedAt, label } ou null pour réinitialiser.
export function setHomeLocation(home) {
    state.homeLocation = home || null;
}

