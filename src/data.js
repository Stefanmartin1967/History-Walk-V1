// data.js
// --- 1. IMPORTS ---
import { state, setCurrentMap, setLoadedFeatures, setCustomFeatures, setHiddenPoiIds, setUserData, setActiveFilter, getDestinationLabel } from './state.js';
import { eventBus } from './events.js';
import {
    getAllPoiDataForMap,
    getAllCircuitsForMap,
    savePoiData,
    deletePoiData,
    batchSavePoiData,
    getAppState,
    saveAppState,
    saveCircuit,
    normalizeDescriptionCaseInPoiData,
    renameDescriptionCourteToInfoGpxInPoiData,
    clearGenericSubtypeInPoiData
} from './database.js';
import { migrateLegacyUserData } from './legacy-user-data.js';
import { schedulePush } from './gist-sync.js';
import { recordPlaceDeletion } from './google-sync.js';
import { showToast } from './toast.js';
import { noteCandidatePosition, ORIG_KEY } from './candidate-edits.js';
import { forgetNote } from './note-sync.js';
import { getPoiId, getPoiName, getPoiProp, generateHWID, getDerivedZone, isCandidate, isOsmChecked, isMapsChecked, applyMovedPosition } from './utils.js';
import { addRejected, removeRejected, pendingRejected } from './rejected.js';
import { savePendingRejected } from './rejected-store.js';
import { deleteZoneCacheEntry } from './zones.js';
import { addToDraft, getMigrationId, getAdminDraft } from './admin-control-center.js';
import { getDomainFromUrl } from './url-utils.js';
import { PERSONAL_KEYS } from './config.js';
import { recordModification } from './backup-auto-local.js';
import { getCurrentPatrimonialLang } from './patrimonial-names.js';
import { foldForSearch } from './text-search.js';
import { computeVu, stampVisited } from './visited-state.js';
import { isDescriptionVisible } from './description-visibility.js';
import { isDeletedPoi, isHiddenUnconfirmed } from './poi-visibility.js';
import { keepValidFeatures } from './data-guard.js';

// --- UTILITAIRES ---

export { getPoiId, getPoiName, checkAndApplyMigrations, getDomainFromUrl };

// Nom patrimonial AFFICHÉ selon la préférence de langue (FR ⇄ AR). En AR : renvoie
// le nom arabe du lieu s'il existe (repli FR sinon) ; un renommage explicite
// (custom_title) prime toujours. Pour la RECHERCHE, ne PAS utiliser ça (chercher
// ≠ afficher) → getSearchableNames, qui matche toutes les variantes. Pour la DÉDUP
// et les clés stables, rester sur getPoiName (FR stable).
export function getPatrimonialName(feature, lang) {
    const resolved = lang || getCurrentPatrimonialLang();
    if (resolved === 'ar' && feature && feature.properties) {
        const props = feature.properties;
        const userData = props.userData || {};
        if (!userData.custom_title) {
            const ar = userData['Nom du site arabe'] || props['Nom du site arabe']
                || userData['Nom du site AR'] || props['Nom du site AR'];
            if (ar && ar.trim()) return ar;
        }
    }
    return getPoiName(feature);
}

// Toutes les variantes de nom d'un POI (custom + FR + arabe + AR + brut), non vides,
// pour une recherche AGNOSTIQUE à la langue : on doit retrouver un lieu en tapant
// son nom FR OU arabe, quel que soit le réglage d'affichage (chercher ≠ afficher).
// À utiliser pour le MATCHING uniquement, jamais pour l'affichage.
export function getSearchableNames(feature) {
    if (!feature || !feature.properties) return [];
    const props = feature.properties;
    const userData = props.userData || {};
    return [
        userData.custom_title,
        userData['Nom du site FR'], props['Nom du site FR'],
        userData['Nom du site arabe'], props['Nom du site arabe'],
        userData['Nom du site AR'], props['Nom du site AR'],
        props.name,
    ].filter(n => typeof n === 'string' && n.trim());
}

// Vrai si le libellé de catégorie apparaît DÉJÀ dans une variante de nom du POI
// (FR/arabe, insensible casse + accents) → la catégorie est redondante avec le nom
// (ex. « Mosquée » sur « Mosquée Ben Hadid » / « جامع … ») et se masque dans les
// listes d'étapes. Sous-chaîne simple, pas de synonymes (« Café » ≠ « Restaurant »
// l'afficherait — voulu). Réutilise getSearchableNames → couvre les deux langues.
export function isCategoryInName(feature, categoryLabel) {
    if (!categoryLabel) return false;
    const cat = foldForSearch(categoryLabel);
    if (!cat) return false;
    return getSearchableNames(feature).some((n) => foldForSearch(n).includes(cat));
}

// --- GESTION DES MIGRATIONS D'ID (ADMIN) ---

// Migration des IDs legacy (gen_*, custom_*, hors format HW-ULID) vers HW-ULID.
// Cascade le rename à travers 4 entités liées : features.HW_ID, state.userData,
// state.hiddenPoiIds, circuit.poiIds (myCircuits + officialCircuits).
//
// Pattern stage-then-commit : on calcule d'abord toutes les mutations dans des
// snapshots locaux (sans toucher state ni features), on persiste ensuite sous
// try/catch unique. Mutations mémoire appliquées UNIQUEMENT après succès complet
// → si une écriture échoue, l'état mémoire reste intact, l'admin peut retenter.
// (Note : IndexedDB n'offre pas de transaction multi-store via notre wrapper, donc
// une corruption DB partielle reste théoriquement possible, mais la mémoire ne
// dériverait jamais de l'état persisté.)
async function checkAndApplyMigrations() {
    if (!state.isAdmin || !state.loadedFeatures) return;

    // ─── 1. PHASE COMPUTE — détection des migrations, aucun side-effect ───
    const idMap = {}; // oldId -> newId

    const draft = getAdminDraft();
    Object.entries(draft.pendingPois).forEach(([newId, data]) => {
        if (data.type === 'migration' && data.oldId) {
            idMap[data.oldId] = newId;
        }
    });

    const featuresToMigrate = []; // { feature, oldId, newId }
    state.loadedFeatures.forEach(feature => {
        const pId = getPoiId(feature);
        const isLegacyId = !pId ||
                           pId.startsWith('gen_') ||
                           pId.startsWith('custom_') ||
                           !pId.startsWith('HW-') ||
                           pId.length !== 29; // HW- (3) + ULID (26)
        if (!isLegacyId) return;
        const oldId = pId;
        const newId = getMigrationId(oldId) || generateHWID();
        idMap[oldId] = newId;
        featuresToMigrate.push({ feature, oldId, newId });
    });

    if (featuresToMigrate.length === 0 && Object.keys(idMap).length === 0) return;

    // ─── 2. PHASE STAGE — snapshots prêts à persister, state encore intact ───

    // userData : ajout des nouveaux IDs (clones de l'ancien, sans HW_ID/id internes)
    const nextUserData = { ...state.userData };
    for (const { oldId, newId } of featuresToMigrate) {
        if (oldId && state.userData[oldId]) {
            const cleaned = { ...state.userData[oldId] };
            delete cleaned.HW_ID;
            delete cleaned.id;
            nextUserData[newId] = cleaned;
        }
    }

    // hiddenPois : remap des anciens IDs vers les nouveaux
    const nextHiddenPoiIds = state.hiddenPoiIds.map(id => idMap[id] || id);

    // customFeatures : clones des features migrées avec le nouveau HW_ID
    const nextCustomFeatures = (state.customFeatures || []).map(f => {
        const oldId = getPoiId(f);
        if (idMap[oldId]) {
            return { ...f, properties: { ...f.properties, HW_ID: idMap[oldId] } };
        }
        return f;
    });

    // Circuits : calcul des nouveaux poiIds, séparation perso/officiels
    const allCircuits = [...(state.myCircuits || []), ...(state.officialCircuits || [])];
    const circuitsToUpdate = []; // { circuit, newPoiIds, isMine }
    for (const circuit of allCircuits) {
        if (!circuit.poiIds) continue;
        let hasChanged = false;
        const newPoiIds = circuit.poiIds.map(pid => {
            if (idMap[pid]) { hasChanged = true; return idMap[pid]; }
            return pid;
        });
        if (hasChanged) {
            circuitsToUpdate.push({
                circuit,
                newPoiIds,
                isMine: !!(state.myCircuits && state.myCircuits.includes(circuit))
            });
        }
    }

    // Données utilisateur des nouveaux ids → store par destination (seul domicile
    // depuis le 14/09/2026 ; avant, elles n'étaient écrites que dans la copie
    // globale appState `userData`, désormais abandonnée).
    const migratedUserData = featuresToMigrate
        .filter(({ newId }) => nextUserData[newId])
        .map(({ newId }) => ({ poiId: newId, data: nextUserData[newId] }));

    // ─── 3. PHASE PERSIST — try/catch unique, abort sur la moindre erreur ───
    try {
        await Promise.all([
            ...(migratedUserData.length > 0 ? [batchSavePoiData(state.currentMapId, migratedUserData)] : []),
            saveAppState(`hiddenPois_${state.currentMapId}`, nextHiddenPoiIds),
            saveAppState(`customPois_${state.currentMapId}`, nextCustomFeatures),
            ...circuitsToUpdate
                .filter(c => c.isMine)
                .map(c => saveCircuit({ ...c.circuit, poiIds: c.newPoiIds }))
        ]);
    } catch (err) {
        console.error('[Migration] Échec de persistance, mémoire intacte :', err);
        showToast('Échec de la migration des IDs. Aucun changement appliqué, réessaie plus tard.', 'error');
        return;
    }

    // ─── 4. PHASE COMMIT — mutations mémoire après succès garanti ───
    for (const { feature, oldId, newId } of featuresToMigrate) {
        feature.properties.HW_ID = newId;
        if (oldId && state.userData[oldId]) {
            state.userData[newId] = state.userData[oldId];
            delete state.userData[newId].HW_ID;
            delete state.userData[newId].id;
            // L'ancien key reste pour la session courante (évite de casser les
            // refs déjà tenues par d'autres modules).
        }
        addToDraft('poi', newId, { type: 'migration', oldId });
    }
    setHiddenPoiIds(nextHiddenPoiIds);
    for (const { circuit, newPoiIds } of circuitsToUpdate) {
        circuit.poiIds = newPoiIds;
        addToDraft('circuit', circuit.id, { type: 'update' });
    }

    showToast(`${featuresToMigrate.length} IDs unifiés et ${circuitsToUpdate.length} circuits mis à jour.`, 'success');
    applyFilters();
}

// Écouteur pour déclencher la migration dès que le mode Admin est activé
eventBus.on('admin:mode-toggled', (isAdmin) => {
    if (isAdmin) checkAndApplyMigrations();
    // setIsAdmin() vient de resynchroniser le défaut « Existence à confirmer »
    // (state.js) — il faut re-filtrer pour que ça se voie immédiatement,
    // login ET logout (checkAndApplyMigrations peut sortir tôt sans réafficher).
    applyFilters();
});

// --- CŒUR DU SYSTÈME : Chargement de la Carte ---

export async function displayGeoJSON(geoJSON, mapId) {
    setCurrentMap(mapId);

    // 0. Mise à jour de l'Identité (Titre de la page)
    if (mapId) {
        document.title = `Heripia - ${getDestinationLabel(mapId)}`;
    }
    
    // 1. Récupération des données sauvegardées (Cachés, Notes, Ajouts manuels)
    setHiddenPoiIds((await getAppState(`hiddenPois_${mapId}`)) || []);

    // Migration one-shot : normalise toute clé `Description` (capital) en
    // `description` (lowercase) dans le store `poiUserData` AVANT lecture, pour
    // que la fusion en mémoire parte d'une base déjà normalisée. Idempotente
    // (no-op si déjà tout en lowercase). Cf. chantier unification description.
    try { await normalizeDescriptionCaseInPoiData(mapId); }
    catch (e) { console.warn('[data] normalizeDescriptionCaseInPoiData failed:', e); }

    // Migration one-shot : renomme `Description_courte` → `info_gpx` dans le
    // store `poiUserData`. Même pattern + même raison qu'au-dessus. Cf.
    // chantier renommage info_gpx (PR à venir).
    try { await renameDescriptionCourteToInfoGpxInPoiData(mapId); }
    catch (e) { console.warn('[data] renameDescriptionCourteToInfoGpxInPoiData failed:', e); }

    // Migration one-shot : sous-type « Générique » → vide (10/10/2026, retiré
    // de la taxonomie). Sans elle, une surcharge locale ou une sauvegarde
    // restaurée ferait revenir le mot à la prochaine publication.
    try { await clearGenericSubtypeInPoiData(mapId); }
    catch (e) { console.warn('[data] clearGenericSubtypeInPoiData failed:', e); }

    const storedCustomFeatures = (await getAppState(`customPois_${mapId}`)) || [];

    // Migration : `customFeatures[i].properties.Description` → `.description`
    // ET `.Description_courte` → `.info_gpx` (POIs créés via richEditor
    // stockent déjà en lowercase, mais un backup restauré ou un POI venant
    // du DM/scout peut porter les anciennes clés), et sous-type « Générique »
    // → vide (cf. clearGenericSubtypeInPoiData). Persiste si touché — même
    // règle d'idempotence.
    let customDirty = false;
    for (const f of storedCustomFeatures) {
        const p = f?.properties;
        if (!p) continue;
        if ('Description' in p) {
            if (!('description' in p) || p.description == null) {
                p.description = p.Description;
            }
            delete p.Description;
            customDirty = true;
        }
        if ('Description_courte' in p) {
            if (!('info_gpx' in p) || p.info_gpx == null) {
                p.info_gpx = p.Description_courte;
            }
            delete p.Description_courte;
            customDirty = true;
        }
        if (p['Sous-type'] === 'Générique') {
            p['Sous-type'] = '';
            customDirty = true;
        }
    }
    if (customDirty) {
        try { await saveAppState(`customPois_${mapId}`, storedCustomFeatures); }
        catch (e) { console.warn('[data] saveAppState customPois (post-normalize) failed:', e); }
    }
    
    setCustomFeatures(storedCustomFeatures || []);

    // Lieux mal formés écartés un à un (data-guard.js) : un seul lieu sans
    // properties faisait lever la boucle plus bas → carte vide. Les lieux locaux
    // invalides restent dans customFeatures (jamais effacés), ils ne sont
    // simplement pas affichés.
    const officialFeatures = keepValidFeatures(geoJSON.features, `${mapId}.geojson`);
    const customFeaturesToShow = keepValidFeatures(storedCustomFeatures, 'lieux créés sur cet appareil');

    // 1.5 Données utilisateur : UN seul domicile, le store par destination
    // `poiUserData` (14/09/2026). L'ancienne copie globale appState `userData`,
    // fusionnée ici jusque-là, faisait revenir des lieux effacés du store et
    // mêlait les destinations en mémoire. Ses entrées concernant cette
    // destination sont d'abord rapatriées dans le store (sans rien écraser).
    const mapPoiIds = new Set(
        [...officialFeatures, ...storedCustomFeatures].map(getPoiId).filter(Boolean)
    );
    let legacyFallback = null;
    try {
        const r = await migrateLegacyUserData(mapId, mapPoiIds);
        if (r.rapatries > 0 || r.retires > 0) {
            console.info(`[data] Copie globale userData : ${r.rapatries} lieu(x) rapatrié(s), ${r.retires} entrée(s) retirée(s), ${r.restants} conservée(s).`);
        }
    } catch (e) {
        // Échec du rapatriement : la copie est intacte (rejouable au boot suivant).
        // Pour cette session seulement, on complète la mémoire depuis la copie,
        // pour les lieux de CETTE destination, sans jamais écraser le store.
        console.warn('[data] Rapatriement de la copie globale userData échoué (non bloquant) :', e);
        legacyFallback = (await getAppState('userData').catch(() => null)) || null;
    }
    const storedUserData = (await getAllPoiDataForMap(mapId)) || {};
    if (legacyFallback && typeof legacyFallback === 'object') {
        for (const [poiId, data] of Object.entries(legacyFallback)) {
            if (!mapPoiIds.has(poiId) || !data || typeof data !== 'object') continue;
            storedUserData[poiId] = { ...data, ...(storedUserData[poiId] || {}) };
        }
    }
    setUserData(Object.assign({}, storedUserData));

    // 2. FUSION : Carte Officielle + Lieux Ajoutés (Post-its)
    // Utilisation d'un Map pour garantir l'unicité des IDs (évite l'effet fantôme)
    const uniqueFeaturesMap = new Map();

    // A. On charge le GeoJSON (même s'il est "pollué" par le cache, on récupère tout)
    officialFeatures.forEach(feature => {
        const id = getPoiId(feature);
        uniqueFeaturesMap.set(id, feature);
    });

    // B. On fusionne les lieux personnalisés
    if (customFeaturesToShow.length > 0) {
        customFeaturesToShow.forEach(feature => {
            const id = getPoiId(feature);
            // .set() va écraser l'ancien POI s'il existe déjà, empêchant tout doublon !
            uniqueFeaturesMap.set(id, feature); 
        });
    }

    // On reconvertit le Map en tableau pour la suite du traitement
    let allFeatures = Array.from(uniqueFeaturesMap.values());

    // 3. Préparation des données (Injection des notes/statuts utilisateur + Migration IDs)
    const newFeatures = allFeatures.map((feature, index) => {
        let pId = getPoiId(feature);

        // --- GESTION DES IDENTIFIANTS MANQUANTS ---
        // Pour les utilisateurs normaux, on assure un ID temporaire stable pour la session si HW_ID manque.
        // La migration réelle vers HW-ULID est gérée par checkAndApplyMigrations() en mode Admin.
        if (!pId) {
            pId = `gen_${index}`;
            feature.properties.HW_ID = pId;
        }
        
        // On injecte les données utilisateur (Notes, Visité, etc.)
        state.userData[pId] = state.userData[pId] || {};
        feature.properties.userData = state.userData[pId];

        // --- GESTION OVERRIDE GEOMETRY (DÉPLACEMENT DE POINT) ---
        // Seulement des nombres : une position locale illisible rendrait le lieu
        // invalide après le tri, et ferait tomber tous les marqueurs.
        applyMovedPosition(feature, state.userData[pId]);

        return feature;
    });
    setLoadedFeatures(newFeatures);

    // 4. Lancement de l'affichage
    applyFilters();
}

// --- FILTRES & AFFICHAGE ---

/**
 * Calcule à la volée le nombre de circuits ACTIFS contenant ce POI.
 *
 * Définition métier (refonte Mon Espace V2, 14/05/2026) :
 * - Circuit ACTIF = circuit perso non supprimé ET non caché, OU circuit officiel non caché
 * - state.hiddenCircuitIds = []         → tous visibles (défaut)
 * - state.hiddenCircuitIds = [...ids]   → ces ids sont exclus (blacklist, officiels + perso)
 *
 * Placée ici (data.js) plutôt que circuit-actions.js pour éviter un cycle d'import :
 * data.js ne peut pas importer circuit-actions.js (qui importe déjà data.js).
 *
 * @param {string} poiId - HW_ID du POI
 * @returns {number} - Nombre de circuits actifs contenant ce POI
 */
// Circuits ACTIFS = officiels non cachés + perso non supprimés non cachés.
// Source unique pour computePlanifieCounter et buildPlannedPoiSet (P4).
function getActiveCircuits() {
    const hidden = state.hiddenCircuitIds || [];
    const isHidden = (c) => hidden.includes(String(c.id));
    const activeOfficial = (state.officialCircuits || []).filter(c => !isHidden(c));
    const activePerso = (state.myCircuits || []).filter(c => !c.isDeleted && !isHidden(c));
    return [...activeOfficial, ...activePerso];
}

export function computePlanifieCounter(poiId) {
    if (!poiId) return 0;
    return getActiveCircuits()
        .filter(c => Array.isArray(c.poiIds) && c.poiIds.includes(poiId))
        .length;
}

/**
 * Ensemble des POI présents dans AU MOINS un circuit actif. Construit UNE fois
 * par passe de filtrage (P4) : remplace l'appel computePlanifieCounter O(circuits)
 * par POI (→ O(N×M) par filtre, ×2 avec les zones) par une construction O(M) +
 * consultation O(1). À 1000 POI × dizaines de circuits, c'est le cœur du gain.
 * @returns {Set<string>} HW_IDs planifiés
 */
export function buildPlannedPoiSet() {
    const set = new Set();
    for (const c of getActiveCircuits()) {
        if (Array.isArray(c.poiIds)) for (const id of c.poiIds) set.add(id);
    }
    return set;
}

// --- 1. LE TAMIS PUR (Le Cerveau) ---
// Règles "personnelles" (état utilisateur) avec leurs exceptions :
//   - hidden → out
//   - incontournable → in (court-circuit)
//   - POI du circuit actif → in (court-circuit)
//   - non-vérifiés (admin) / vus / planifiés selon mode standard ou sélection
// Ne traite PAS les filtres structurels (zone, catégorie multi). Réutilisée par
// getFilteredFeatures et getZonesData pour garantir la cohérence du compteur de
// zones avec les POI réellement affichés.
export function passesUserFilters(feature, plannedSet = null) {
    if (!feature) return false;
    const props = { ...feature.properties, ...feature.properties.userData };
    const poiId = getPoiId(feature);
    const f = state.activeFilters;

    // Supprimé : même règle que la recherche et les compteurs (poi-visibility.js).
    if (isDeletedPoi(feature)) return false;

    // État de la fiche (s'applique avant le court-circuit incontournable :
    // un POI incontournable peut être "non vérifié" et l'admin veut le voir).
    // 3-states : 'all' (pas de filtre) | 'hide' (cache ceux qui ont la prop) | 'only' (n'affiche que ceux qui ont la prop).
    if (f.verified === 'hide' && props.verified) return false;
    if (f.verified === 'only' && !props.verified) return false;
    // P8 — « Existence à confirmer » (ex-« Introuvable sur la carte »). 'only' =
    // file de revue (n'affiche que ces lieux pour les retraiter).
    if (isHiddenUnconfirmed(feature)) return false;
    if (f.introuvableCarte === 'only' && !props.introuvableCarte) return false;
    // Checklist de vérification (15/08/2026) : 'only' = file de travail par
    // source (n'affiche que ceux encore à checker, ou déjà checkés, selon le sens).
    // isOsmChecked/isMapsChecked (utils.js) et NON props.osmChecked en direct :
    // une référence renseignée vaut vérifié, sinon le filtre ignore les 280 POI
    // qui ont un osm_ref sans avoir été ré-enregistrés depuis l'ajout du flag.
    const osmOk = isOsmChecked(props);
    const mapsOk = isMapsChecked(props);
    if (f.osmChecked === 'hide' && osmOk) return false;
    if (f.osmChecked === 'only' && !osmOk) return false;
    if (f.mapsChecked === 'hide' && mapsOk) return false;
    if (f.mapsChecked === 'only' && !mapsOk) return false;
    if (f.mapsHasPhoto === 'hide' && props.mapsHasPhoto) return false;
    if (f.mapsHasPhoto === 'only' && !props.mapsHasPhoto) return false;
    if (f.jalelChecked === 'hide' && props.jalelChecked) return false;
    if (f.jalelChecked === 'only' && !props.jalelChecked) return false;
    // Photos de travail : 'only' = la file « j'ai un repère visuel à exploiter »,
    // 'hide' = « lieux qu'il reste à documenter ». Admin-only comme la checklist.
    if (f.workPhotos === 'hide' && hasWorkPhotos(props)) return false;
    if (f.workPhotos === 'only' && !hasWorkPhotos(props)) return false;
    // Candidat « à curer » (réunif C1) : 'only' = file de tri (n'affiche que les candidats).
    if (f.candidate === 'hide' && isCandidate(feature)) return false;
    if (f.candidate === 'only' && !isCandidate(feature)) return false;
    if (f.incontournablesOnly && !props.incontournable) return false;
    if (f.photo === 'hide' && hasPhotos(props)) return false;
    if (f.photo === 'only' && !hasPhotos(props)) return false;
    // Même règle que la fiche (isDescriptionVisible) : le filtre « Lieux avec
    // description » ne doit pas annoncer un résultat que la fiche dément.
    if (f.description === 'hide' && isDescriptionVisible(feature)) return false;
    if (f.description === 'only' && !isDescriptionVisible(feature)) return false;

    // Court-circuits (priment sur Visités/Planifiés)
    if (state.activeCircuitId && state.currentCircuit && state.currentCircuit.some(g => getPoiId(g) === poiId)) {
        return true;
    }
    if (props.incontournable) return true;

    // Filtres parcours (3-states 'all' | 'hide' | 'only') du panneau topbar.
    // Point #5 audit Stefan : on utilise UN SEUL système — l'ancien
    // selectionModeFilters (qui s'appliquait uniquement en mode sélection)
    // est supprimé. Le filtre topbar pilote le filtrage en mode normal ET
    // en mode création de circuit.
    if (f.vus === 'hide' && props.vu) return false;
    if (f.vus === 'only' && !props.vu) return false;
    // Filtre Planifiés — évalué SEULEMENT s'il est actif (P4 : sinon on balayait
    // tous les circuits pour CHAQUE POI, même filtre éteint = cas courant). Set
    // pré-construit par la passe de filtrage quand fourni ; sinon repli ponctuel.
    if (f.planifies === 'hide' || f.planifies === 'only') {
        const isPlanned = plannedSet ? plannedSet.has(poiId) : computePlanifieCounter(poiId) > 0;
        if (f.planifies === 'hide' && isPlanned) return false;
        if (f.planifies === 'only' && !isPlanned) return false;
    }

    return true;
}

function hasPhotos(props) {
    return Array.isArray(props.photos) && props.photos.length > 0;
}

// Photos de travail — lecture directe du merge `properties + userData` et non
// via `getWorkPhotosById` : `workPhotos` est une clé PERSONNELLE (cf. config.js
// PERSONAL_KEYS), elle n'existe jamais dans le geojson patrimonial, donc il n'y
// a pas d'overlay à arbitrer ici. `feature.properties.userData` pointe sur le
// même objet que `state.userData[poiId]` (updatePoiData, gist-sync) — les deux
// sources sont la même.
function hasWorkPhotos(props) {
    return Array.isArray(props.workPhotos) && props.workPhotos.length > 0;
}


// Filtres "structurels" (Zone, Catégorie multi) — s'appliquent TOUJOURS, même
// aux incontournables.
//
// RÈGLE DES COMPTEURS DE FACETTE : un menu qui affiche des compteurs doit appliquer
// tous les filtres SAUF LE SIEN. Sans ça il s'auto-annule — choisir une zone mettrait
// toutes les AUTRES zones à 0, et on ne pourrait plus en ajouter une au choix.
//   - `skipZone`       → pour le menu Zone (getZonesData) : applique la catégorie,
//                        pas la zone.
//   - `skipCategories` → pour le menu Type de lieu (getCategoryCounts) : applique la
//                        zone et l'état de la fiche, pas la catégorie. Ajouté le
//                        07/09/2026, symétrique du précédent.
export function passesStructuralFilters(feature, { skipZone = false, skipCategories = false } = {}) {
    if (!feature) return false;
    const props = { ...feature.properties, ...feature.properties.userData };

    if (!skipZone && state.activeFilters.zone && getDerivedZone(feature) !== state.activeFilters.zone) return false;
    if (!skipCategories && state.activeFilters.categories && state.activeFilters.categories.length > 0) {
        if (!state.activeFilters.categories.includes(props['Catégorie'])) return false;
    }
    return true;
}

// Il ne fait que du tri mathématique en mémoire. Il ne touche pas à la carte.
// `skipZone` (P2) : applique tous les filtres SAUF la zone — sert à la sonde
// d'auto-reset (« sans la zone, y aurait-il des POI ? ») et aux compteurs de zone.
// `skipCategories` : idem pour les compteurs du menu Type de lieu (cf. la règle des
// compteurs de facette dans passesStructuralFilters).
export function getFilteredFeatures({ skipZone = false, skipCategories = false } = {}) {
    if (!state.loadedFeatures) return [];
    // Set planifiés construit UNE fois pour toute la passe (P4), uniquement si le
    // filtre Planifiés est actif.
    const pf = state.activeFilters.planifies;
    const plannedSet = (pf === 'hide' || pf === 'only') ? buildPlannedPoiSet() : null;
    return state.loadedFeatures.filter(feature =>
        passesStructuralFilters(feature, { skipZone, skipCategories }) && passesUserFilters(feature, plannedSet)
    );
}

// --- 2. LE DISTRIBUTEUR ---
// P2 — garde anti-récursion. setActiveFilter ne déclenche aucun listener réactif
// (état = objet nu), donc l'auto-reset ci-dessous ne reboucle pas ; ce flag est une
// ceinture+bretelles contre une régression future (ex. si applyFilters était un jour
// rappelé par un watcher d'état).
let _autoResettingZone = false;

export function applyFilters() {
    if (_autoResettingZone) return;

    // 1. On passe les données au Tamis
    let visibleFeatures = getFilteredFeatures();

    // P2 — Auto-reset du filtre Zone : si une zone est filtrée et qu'elle ne contient
    // plus AUCUN POI visible (dernier POI supprimé/déplacé/recatégorisé hors zone),
    // mais qu'il existe des POI ailleurs (la zone est bien le coupable, pas un autre
    // filtre), on revient à « Toutes les zones » — sinon l'utilisateur reste face à une
    // liste/carte vide sans comprendre. On ne touche QUE la zone. Le panneau Filtres se
    // réaffiche tout seul (« Toutes les zones ») via son propre listener data:filtered.
    if (state.activeFilters.zone && visibleFeatures.length === 0
        && getFilteredFeatures({ skipZone: true }).length > 0) {
        _autoResettingZone = true;
        try {
            setActiveFilter('zone', null);
        } finally {
            _autoResettingZone = false;
        }
        visibleFeatures = getFilteredFeatures();
    }

    // 2. On envoie le signal
    // On notifie le reste de l'application que les données filtrées sont prêtes
    eventBus.emit('data:filtered', visibleFeatures);
}

// --- MODIFICATION DES DONNÉES ---

// Recalcule le flag `vu` (dérivé) à partir de vuManual + visitedByCircuits.
// Utilisé par les call-sites qui modifient vuManual ou visitedByCircuits.
// Seuls les circuits qui existent encore comptent (cf. visited-state.js).
export function recomputeVu(userData) {
    if (!userData) return;
    userData.vu = computeVu(userData);
}

// Clés dont la modification peut changer la visibilité d'un POI sur la carte
// ou la liste mobile (cf. passesUserFilters / passesStructuralFilters).
// Toute nouvelle prop influençant ces fonctions doit être ajoutée ici.
const FILTER_AFFECTING_KEYS = new Set([
    'Catégorie', 'Zone',
    'vu', 'vuManual',
    'incontournable', 'verified', 'candidate', 'introuvableCarte',
    // Filtres "État de la fiche" (refonte Claude Design) : photos absentes
    // / description absente. Modif d'une de ces props peut changer la
    // visibilité si filter photo / description est actif.
    'photos', 'description', 'Description', 'descriptionPublic',
    // Photos de travail : ajoutées/retirées depuis le Rich Editor pendant que le
    // filtre peut être actif — sans cette clé, la carte garderait à l'écran un
    // lieu qui vient de sortir du filtre (ou l'inverse).
    'workPhotos',
    // Note : 'planifieCounter' retiré (03/05/2026) — plus stocké dans userData,
    // calculé à la volée par computePlanifieCounter().
]);

/**
 * Ce que le user vient de faire, pour le premier rappel « Enregistré sur cet
 * appareil » (sync-reminders.js, écran 52) : « Votre visite de… », etc.
 */
function modificationDetail(poiId, key, value) {
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    const name = feature ? getPoiName(feature) : '';
    if (key === 'vu' && value === true) return { kind: 'visit', name };
    if (key === 'notes') return { kind: 'note', name };
    if ((state.customFeatures || []).some(f => getPoiId(f) === poiId)) return { kind: 'place', name };
    return { name };
}

export async function updatePoiData(poiId, key, value) {
    // Initialisation si vide
    if (!state.userData[poiId]) state.userData[poiId] = {};

    // Le toggle "vu" du panneau détails représente une action MANUELLE de l'utilisateur.
    // On stocke donc dans vuManual ; `vu` reste dérivé (vuManual || visitedByCircuits > 0).
    if (key === 'vu') {
        state.userData[poiId].vuManual = value === true;
        // Décocher = « je n'ai pas vu ce lieu » : le geste l'emporte aussi sur les
        // circuits marqués « fait » qui le contiennent. Sans ça, la case revenait
        // cochée à la réouverture (fix 18/09/2026 : cocher « fait » un circuit puis
        // décocher les lieux sautés). Recocher le circuit les remarquera.
        if (value !== true) state.userData[poiId].visitedByCircuits = [];
        stampVisited(state.userData[poiId]);
        recomputeVu(state.userData[poiId]);
    } else {
        state.userData[poiId][key] = value;
    }

    // Si c'est un POI en attente (créé mobile, non encore persisté),
    // on finalise sa création dès qu'un champ est touché.
    await commitPendingPoiIfNeeded(poiId);

    // Mise à jour visuelle immédiate (sans recharger toute la carte)
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    if (feature) {
        feature.properties.userData = state.userData[poiId];
    }

    // Sauvegarde en Base de Données
    await savePoiData(state.currentMapId, poiId, state.userData[poiId]);
    showToast('Enregistré', 'success', 1500);

    // Sync Gist (debounced 3s)
    schedulePush();

    // Force le rafraîchissement carte/liste mobile si la clé modifiée affecte
    // la visibilité (passesUserFilters + passesStructuralFilters). Centralisé
    // ici pour que les call-sites n'aient pas à connaître la liste.
    if (FILTER_AFFECTING_KEYS.has(key)) {
        applyFilters();
    }

    // [ADMIN] Tracking (exclure champs personnels — restent dans le Gist perso)
    if (state.isAdmin && !PERSONAL_KEYS.includes(key)) {
        addToDraft('poi', poiId, { key: key, value: value });
    }

    // [USER] Compte la modif pour l'auto-backup local. No-op côté admin.
    void recordModification(modificationDetail(poiId, key, value));
}

// --- AJOUT D'UN LIEU (Fonction Post-it) ---

// --- POI EN ATTENTE (Option 1 : persistance différée) ---
// Usage : sur mobile, le bouton "+" crée un POI en mémoire uniquement.
// La persistance (customPois + lastGeoJSON) n'intervient qu'à la première édition réelle.
// Si l'utilisateur ferme le panneau sans rien éditer, le POI est jeté.

export function addPendingPoiFeature(feature) {
    if (!feature.properties) feature.properties = {};

    // Garantie ID HW-ULID
    const currentId = getPoiId(feature);
    if (!currentId || !currentId.startsWith('HW-') || currentId.length !== 29) {
        feature.properties.HW_ID = generateHWID();
    }

    // Marqueur pending
    feature.properties._pending = true;

    // Lien userData
    const id = getPoiId(feature);
    if (!state.userData[id]) state.userData[id] = {};
    feature.properties.userData = state.userData[id];

    // Ajout mémoire uniquement (pas de saveAppState)
    state.loadedFeatures.push(feature);
    if (!state.customFeatures) setCustomFeatures([]);
    if (!state.customFeatures.find(f => getPoiId(f) === id)) {
        state.customFeatures.push(feature);
    }

    // Rafraîchissement carte (le POI apparaît visuellement)
    applyFilters();
}

export async function commitPendingPoiIfNeeded(poiId) {
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    if (!feature || !feature.properties || !feature.properties._pending) return;

    // On retire le flag avant persistance pour que le GeoJSON sauvegardé soit propre
    delete feature.properties._pending;

    await saveAppState(`customPois_${state.currentMapId}`, state.customFeatures);
    await saveAppState(`lastGeoJSON_${state.currentMapId}`, {
        type: 'FeatureCollection',
        features: state.loadedFeatures
    });

    // [ADMIN] Tracking à la validation réelle (pas à la création volatile)
    if (state.isAdmin) {
        addToDraft('poi', poiId, { type: 'creation' });
    }
}

export function discardPendingPoi(poiId) {
    let changed = false;

    const idx = state.loadedFeatures.findIndex(f => getPoiId(f) === poiId);
    if (idx !== -1 && state.loadedFeatures[idx].properties?._pending) {
        state.loadedFeatures.splice(idx, 1);
        changed = true;
    }

    if (state.customFeatures) {
        const cIdx = state.customFeatures.findIndex(f => getPoiId(f) === poiId);
        if (cIdx !== -1 && state.customFeatures[cIdx].properties?._pending) {
            state.customFeatures.splice(cIdx, 1);
            changed = true;
        }
    }

    // Nettoyage userData éventuellement initialisé
    if (state.userData[poiId]) {
        // userData n'a pas encore été persistée via savePoiData tant que l'utilisateur
        // n'a rien édité, donc un simple delete mémoire suffit.
        const isEmpty = Object.keys(state.userData[poiId]).length === 0;
        if (isEmpty) delete state.userData[poiId];
    }

    if (changed) applyFilters();
}

// Retire de l'appareil un lieu CRÉÉ ici et jamais publié : « Annuler » sur une
// création, dans le Centre de contrôle. Il n'y a rien à supprimer côté dépôt, on
// efface donc le lieu lui-même. Avant, seule la ligne du brouillon partait : le lieu
// restait dans customFeatures, et « Tout publier » — qui régénère le geojson depuis
// TOUS les lieux de l'appareil (admin-geojson.js) — le publiait quand même
// (06/11/2026, Charleroi : Chapelle Saint-Fiacre et le mémorial en double).
export async function removeUnpublishedPoi(poiId) {
    const idx = state.loadedFeatures.findIndex(f => getPoiId(f) === poiId);
    if (idx !== -1) state.loadedFeatures.splice(idx, 1);

    if (state.customFeatures) {
        const cIdx = state.customFeatures.findIndex(f => getPoiId(f) === poiId);
        if (cIdx !== -1) {
            state.customFeatures.splice(cIdx, 1);
            await saveAppState(`customPois_${state.currentMapId}`, state.customFeatures);
        }
    }

    delete state.userData[poiId];
    await deletePoiData(state.currentMapId, poiId);
    deleteZoneCacheEntry(poiId);

    applyFilters();
}

// Inverse de `deletePoi` pour une fiche PUBLIÉE : « Restaurer » sa suppression dans
// le Centre de contrôle. `deletePoi` fait trois choses ; le CC n'annulait que la
// dernière (l'intention de suppression). La fiche restait masquée (hiddenPoiIds) et
// le rejet de son osm_ref restait en attente : la publication suivante l'aurait
// poussé dans le fichier des rejets (01/12/2026, Mosquée Wersighen, supprimée au
// lieu du puits voisin). `osmRef` est lu par l'appelant AVANT qu'il vide l'overlay
// (un osm_ref saisi et non publié n'y vit que là). Seul un rejet EN ATTENTE est
// retiré : un rejet déjà publié n'a pas été posé par cette suppression.
export async function restoreDeletedPoi(poiId, { osmRef = null } = {}) {
    const hidden = state.hiddenPoiIds || [];
    if (hidden.includes(poiId)) {
        setHiddenPoiIds(hidden.filter(id => id !== poiId));
        await saveAppState(`hiddenPois_${state.currentMapId}`, state.hiddenPoiIds);
    }

    if (osmRef && Object.prototype.hasOwnProperty.call(pendingRejected, osmRef)) {
        removeRejected(osmRef);
        try {
            await savePendingRejected(state.currentMapId);
        } catch (e) {
            console.warn('[data] retrait du rejet non enregistré sur cet appareil :', e);
        }
    }

    applyFilters();
}

export function isPendingPoi(poiId) {
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    return !!(feature && feature.properties && feature.properties._pending);
}

export async function addPoiFeature(feature, { draft = true } = {}) {


    // 1. Ajout à la liste en mémoire vive (pour affichage immédiat)

    // Sécurité : On s'assure que le POI a un ID au format HW-ULID avant traitement
    if (!feature.properties) feature.properties = {};
    const currentId = getPoiId(feature);
    if (!currentId || !currentId.startsWith('HW-') || currentId.length !== 29) {
        feature.properties.HW_ID = generateHWID();
    }

    // IMPORTANT : On s'assure que le lien userData est établi
    const id = getPoiId(feature);
    if (!state.userData[id]) state.userData[id] = {};
    feature.properties.userData = state.userData[id];

    state.loadedFeatures.push(feature);
    
    if (!state.customFeatures) setCustomFeatures([]);
    // ID déjà récupéré plus haut
    if (!state.customFeatures.find(f => getPoiId(f) === id)) {
        state.customFeatures.push(feature);
    }

    // 2. Sauvegarde SÉPARÉE des ajouts (ne touche pas au GeoJSON officiel)
    await saveAppState(`customPois_${state.currentMapId}`, state.customFeatures);

    // 3. Rafraîchissement de la carte pour afficher le nouveau point
    applyFilters();

    // [ADMIN] Tracking. draft:false pour les candidats Scout (réunif C1) : un
    // candidat « à curer » n'est pas publiable tant qu'il n'est pas validé →
    // on ne le met pas au brouillon de publication.
    if (state.isAdmin && draft) {
        addToDraft('poi', id, { type: 'creation' });
    }

    // [USER] Compte la modif pour l'auto-backup local. No-op côté admin.
    void recordModification({ kind: 'place', name: feature.properties?.['Nom du site FR'] });
}

// --- MISE À JOUR DE LA POSITION (GEOMETRY) ---

export async function updatePoiCoordinates(poiId, lat, lng) {
    // Initialisation
    if (!state.userData[poiId]) state.userData[poiId] = {};

    // Mise à jour des données (lat/lng)
    state.userData[poiId].lat = lat;
    state.userData[poiId].lng = lng;

    // Mise à jour de la géométrie en mémoire vive
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);

    // Candidat Scout gardé sur l'appareil : position capturée notée AVANT le
    // déplacement (Centre de contrôle, « candidats modifiés », 18/11/2026).
    const customEntry = (state.customFeatures || []).find(f => getPoiId(f) === poiId);
    if (customEntry && feature) {
        noteCandidatePosition(feature.properties, feature.geometry?.coordinates);
        if (customEntry !== feature) customEntry.properties[ORIG_KEY] = feature.properties[ORIG_KEY];
    }

    // [ADMIN] Capture des coordonnées ORIGINALES AVANT mutation, pour
    // permettre un revert propre en cas de "Ignorer" dans le CC.
    // Sans ça, la géométrie en mémoire reste mutée même après Ignorer
    // (jusqu'au F5). Stocké dans adminDraft pour être disponible dans
    // processDecision sans re-fetch réseau.
    let originalLat = null;
    let originalLng = null;
    if (state.isAdmin && feature) {
        const [curLng, curLat] = feature.geometry.coordinates;
        originalLat = curLat;
        originalLng = curLng;
    }

    if (feature) {
        feature.geometry.coordinates = [lng, lat];
        feature.properties.userData = state.userData[poiId];
        // Dégel de Zone : on ne FIGE plus la zone au déplacement — elle se dérive
        // désormais des coordonnées (getDerivedZone). On invalide juste le cache de
        // ce POI pour que la prochaine lecture recalcule depuis la nouvelle position.
        deleteZoneCacheEntry(poiId);
    }

    // Gestion de la persistance (Custom vs Officiel)
    // Si c'est un POI custom, on doit aussi mettre à jour la liste des customFeatures
    // car elle est sauvegardée séparément dans customPois_mapId
    const customFeatureIndex = state.customFeatures.findIndex(f => getPoiId(f) === poiId);
    if (customFeatureIndex !== -1) {
        state.customFeatures[customFeatureIndex].geometry.coordinates = [lng, lat];
        // On sauvegarde la liste complète des customs
        await saveAppState(`customPois_${state.currentMapId}`, state.customFeatures);
    }

    // Dans tous les cas, on sauvegarde userData (pour les officiels, c'est la seule trace)
    await savePoiData(state.currentMapId, poiId, state.userData[poiId]);

    // [ADMIN] Tracking — on stocke aussi les coords d'origine pour le revert Ignorer.
    if (state.isAdmin) {
        addToDraft('poi', poiId, { type: 'coords', lat, lng, originalLat, originalLng });
    }

    // [USER] Compte la modif pour l'auto-backup local. No-op côté admin.
    void recordModification();
}

// --- SUPPRESSION DE LIEU (Soft Delete + Admin Draft) ---

/**
 * Retire un POI localement (soft delete) + intention de suppression côté admin.
 *
 * @param {string} poiId
 * @param {Object}  [opts]
 * @param {boolean} [opts.tombstone=true]  Poser le tombstone de rejet si le POI porte
 *   un osm_ref. `false` pour la fusion de doublon (poi-duplicate.js) : l'objet OSM
 *   n'est pas rejeté, il vient d'être reporté sur le POI gardé — le tombstoner
 *   l'afficherait à tort dans la corbeille des rejets et le ferait ressortir en
 *   candidat si on la vidait.
 */
export async function deletePoi(poiId, { tombstone = true } = {}) {
    // 1. Gestion Liste cachée (pour l'affichage local immédiat)
    if (!state.hiddenPoiIds) setHiddenPoiIds([]);
    if (!state.hiddenPoiIds.includes(poiId)) {
        state.hiddenPoiIds.push(poiId);
    }
    await saveAppState(`hiddenPois_${state.currentMapId}`, state.hiddenPoiIds);

    // 2. Gestion de la persistance (Si c'est un POI Custom)
    // On le retire physiquement de la liste des customs pour ne pas le recharger au prochain démarrage
    if (state.customFeatures) {
        const idx = state.customFeatures.findIndex(f => getPoiId(f) === poiId);
        if (idx !== -1) {
            state.customFeatures.splice(idx, 1);
            await saveAppState(`customPois_${state.currentMapId}`, state.customFeatures);
            // Synchro Google des users : supprimé aussi sur les autres appareils.
            if (!state.isAdmin) {
                await recordPlaceDeletion(state.currentMapId, poiId);
                eventBus.emit('sync:local-change');
            }
        }
    }

    // 3. Admin Tracking (Pour suppression définitive sur le serveur)
    if (state.isAdmin) {
        const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);

        // Tombstone de curation (chantier rejets) : si le POI vient d'OSM (osm_ref
        // porté à la capture), on enregistre son REJET pour que le re-scan ne le
        // re-propose pas (sinon, plus dans les données, il revient comme neuf). Cas
        // courant = candidats supprimés en curation. Un POI créé à la main (sans
        // osm_ref) n'est pas tombstoné. On garde un instantané (nom/cat/coords) pour
        // afficher et restaurer depuis la corbeille (PR-2) sans re-scanner.
        // getPoiProp (overlay prioritaire) et non properties brut : un osm_ref saisi
        // dans le RichEditor — ou reporté par la fusion de doublon — vit dans userData
        // tant que la destination n'est pas republiée ; le lire brut ratait le
        // tombstone de ces POI-là.
        const osmRef = tombstone ? getPoiProp(feature, 'osm_ref') : null;
        if (osmRef) {
            const coords = feature.geometry?.coordinates || [];
            addRejected({
                osm_ref: osmRef,
                name: getPoiName(feature) || '',
                nameAr: feature.properties?.['Nom du site arabe'] || '',
                category: getPoiProp(feature, 'Catégorie') || '',
                lng: Number(coords[0]),
                lat: Number(coords[1]),
                rejectedAt: Date.now(),
            });
            // Rejet EN ATTENTE, gardé sur l'appareil (02/11/2026) : plus de push par
            // rejet (un commit et un déploiement chacun, intenable avec ~3000
            // candidats). Il part en un commit avec « Tout publier » ou la corbeille
            // (rejected-store.js).
            try {
                await savePendingRejected(state.currentMapId);
            } catch (e) {
                console.warn('[data] rejet non enregistré sur cet appareil (gardé en mémoire) :', e);
            }
        }

        // Un CANDIDAT (scout non curé) n'est JAMAIS publié → il n'existe pas sur
        // GitHub : enregistrer une intention de suppression créerait une entrée
        // FANTÔME (« SUPPRESSION / Inconnu ») dans le Centre de Contrôle alors
        // qu'il n'y a rien à supprimer côté dépôt. On se contente du retrait local
        // (hiddenPoiIds + customFeatures ci-dessus). Filet côté diff : la garde
        // « pas d'original GitHub » d'admin-diff-engine (prepareDiffData).
        const isCand = !!(feature && isCandidate(feature));
        // Note privée d'un candidat rejeté : retirée du dépôt, sinon elle y
        // resterait rattachée à aucun lieu (18/11/2026, point 3).
        if (isCand) void forgetNote(poiId);

        if (!isCand) {
            // On marque l'intention de suppression
            addToDraft('poi', poiId, { type: 'delete' });
            // On marque aussi l'objet en mémoire pour l'exporteur
            if (feature) {
                if (!feature.properties.userData) feature.properties.userData = {};
                feature.properties.userData._deleted = true;
            }
        }
    }

    // 4. Rafraîchissement UI
    applyFilters();

    // [USER] Compte la modif pour l'auto-backup local. No-op côté admin.
    void recordModification();
}
