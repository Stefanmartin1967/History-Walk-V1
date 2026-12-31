// app-startup.js
import { state, setCurrentMap, setLoadedFeatures, setMyCircuits, setOfficialCircuits, setDestinations, setUserData, setOfficialCircuitsStatus, setOfficialCircuitsStatusUpdatedAt, setTestedCircuits, setCustomFeatures, setHiddenCircuitIds, setHiddenCircuitIdsUpdatedAt, setDeletedOfficialCircuitIds, setPoiCategories, getActiveMapId, getDestinationLabel, DEFAULT_MAP_ID} from './state.js';
import { loadStartPoint } from './start-point-store.js';
import { setTaxonomy, getCategoryLabels } from './taxonomy.js';
import { setZonesData } from './zones.js';
import { setRejectedData } from './rejected.js';
import { loadPendingRejected } from './rejected-store.js';
import { mergeOfficialWithLocal } from './circuit-lookup.js';
import { getAppState, saveAppState, deleteAppState, getAllPoiDataForMap, getAllCircuitsForMap, countCircuitsWithoutMapId, deleteCircuitById, clearModificationLog } from './database.js';
import { initMap } from './map.js';
import { currentDestinationFrame } from './destination-frame.js';
import { displayGeoJSON, applyFilters, getPoiId, checkAndApplyMigrations } from './data.js';
import { isMobileView } from './mobile-state.js';
import { goHomeMap } from './mobile-map.js';
import { DOM } from './ui-dom.js';
import { showToast } from './toast.js';
import { loadCircuitDraft } from './circuit.js';
import { updateCurrencyUnits } from './circuit-view.js';
import { enableDesktopCreationMode } from './desktopMode.js';
import { eventBus } from './events.js';
import { pullFromGist, initGistReconnectSync } from './gist-sync.js';
import { fetchWithTimeout } from './net.js';
import { RAW_BASE, GITHUB_PATHS } from './config.js';
import { fetchRepoFile, fetchRepoFileFresh, repoFileSha, setLoadedGeojsonSha } from './repo-read.js';
import { getStoredToken } from './github-sync.js';
import { fetchDestinationsJson } from './publish-destination.js';
import { isDestinationPublished, applyMovedPosition } from './utils.js';
import { canSeeDestination, readTrialLink } from './trial-access.js';
import { installOverlayBaseHook } from './overlay-base-hook.js';
import { initNoteSync } from './note-sync.js';
import { initWalkNoteSync } from './walk-notes.js';
import { showRestoreSummaryIfPending } from './restore-ui.js';
import { checkOfficialUpdatesAtBoot } from './official-update-ui.js';
import { initGoogleSync } from './google-sync-ui.js';
import { initPlaceTwins } from './place-twins-ui.js';
import { initBackupHint } from './backup-auto-local.js';
import { keepValidFeatures, keepValidCircuitEntries, takeInvalidDataReport, invalidDataMessage } from './data-guard.js';

// (setSaveButtonsState supprimée 10/05/2026, PR cleanup post-#514. Les boutons
// btn-open-backup-modal et btn-restore-data n'existent plus dans le DOM
// — Sauvegarder/Restaurer sont accessibles via Outils > Sauvegarder
// (PR3 dissolution Mon Espace, 06/06/2026 — cf. save-modal-ui.js).)

export function updateAppTitle(mapId) {
    if (!mapId) return;
    const mapName = getDestinationLabel(mapId);
    document.title = `Heripia - ${mapName}`;
    // PR 3 (refonte topbar) : le titre #app-title a été remplacé par le
    // sélecteur de destination. Le nom de la destination active y figure.
    const destName = document.getElementById('hw-dest-selector-name');
    if (destName) destName.textContent = mapName;
}

export async function loadOfficialCircuits() {
    const mapId = getActiveMapId();
    // BASE_URL (chemin FIXE), pas un chemin relatif : si l'app est lancée à une
    // URL profonde (ex. scan d'un QR de partage …/circuits/x.gpx qui ouvre la
    // PWA), un './circuits/...' se résoudrait en …/circuits/circuits/...json →
    // 404 → « Mes Circuits » vide. Aligné sur les autres loaders (destinations,
    // catégories, geojson).
    const baseUrl = import.meta.env?.BASE_URL || './';
    const circuitsUrl = `${baseUrl}circuits/${mapId}.json`;

    // SW NetworkFirst 'app-data' + fallback cache (circuits/*.json est exclu du
    // précache, cf. vite.config.js globIgnores — même raison que destinations.json).
    // cache:'reload' force la fraîcheur si le SW est contourné.
    let officials = [];
    try {
        const response = await fetchWithTimeout(circuitsUrl, { cache: 'reload' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        officials = await response.json();
    } catch (e) {
        console.error(`[Startup] Erreur chargement circuits:`, e);
    }
    // Une entrée mal formée est écartée seule (data-guard.js) : avant, elle
    // faisait lever le .map() ci-dessous et AUCUN circuit officiel ne s'affichait.
    officials = keepValidCircuitEntries(officials, `circuits/${mapId}.json`);

    if (officials.length > 0) {
        const processedOfficials = officials.map(off => ({
            ...off,
            isOfficial: true,
            id: String(off.id || `official_${off.name.replace(/\s+/g, '_')}`),
            poiIds: (off.poiIds || []).map(pid => String(pid))
        }));

        // [ADMIN] Suppressions officielles en attente de publication : elles
        // vivent en IndexedDB (pas dans l'index distant, qui liste encore le
        // circuit). On les retire du state AVANT de le poser, sinon un F5
        // ressusciterait un circuit que l'admin a supprimé mais pas encore
        // publié — et le CC perdrait la ligne « SUPPRESSION » correspondante.
        const savedDeleted = await getAppState('deletedOfficialCircuitIds');
        const deletedIds = Array.isArray(savedDeleted) ? savedDeleted.map(String) : [];
        setDeletedOfficialCircuitIds(deletedIds);
        setOfficialCircuits(
            deletedIds.length > 0
                ? processedOfficials.filter(c => !deletedIds.includes(String(c.id)))
                : processedOfficials
        );

        // Charger la blacklist des circuits cachés depuis IndexedDB.
        // [] par défaut = tous visibles. Persistance écrite par PR2 (bouton "Cacher ce circuit").
        const savedHidden = await getAppState('hiddenCircuitIds');
        if (Array.isArray(savedHidden)) {
            setHiddenCircuitIds(savedHidden);
        }
        setHiddenCircuitIdsUpdatedAt((await getAppState('hiddenCircuitIdsUpdatedAt')) || {});

        // Si on est déjà en mode Admin, on déclenche une migration pour mettre à jour les circuits chargés
        if (state.isAdmin) {
            checkAndApplyMigrations();
        }

        // Pas d'émission `circuit:list-updated` ici : `loadOfficialCircuits` est
        // appelé pendant le boot AVANT que `setLoadedFeatures` ne soit invoqué.
        // Émettre maintenant déclenche un 1er render avec validPois=[] (POI=0,
        // pas de pastille Resto). L'appelant (loadAndInitializeMap) émet déjà
        // l'event après chargement complet — c'est suffisant.
    } else {
        setOfficialCircuits([]);
    }
}

export async function loadDestinationsConfig() {
    const baseUrl = import.meta.env?.BASE_URL || './';
    const configUrl = baseUrl + 'destinations.json';

    // SW NetworkFirst 'app-data' + fallback cache (destinations.json est exclu du
    // précache, cf. vite.config.js globIgnores). cache:'reload' = ceinture-bretelles :
    // si le SW est vidé/contourné, on force une revalidation réseau (sinon le cache
    // HTTP navigateur peut resservir l'ancienne config). Sans danger hors-ligne :
    // n'affecte que le cache HTTP, pas la Cache Storage du SW.
    let config = null;
    try {
        const response = await fetchWithTimeout(configUrl, { cache: 'reload' });
        if (response.ok) {
            config = await response.json();
        }
    } catch (e) {
        console.error("[Startup] Erreur chargement destinations.json.", e);
    }

    // Fallback hors-ligne : réseau coupé OU cache SW froid/évincé → on relit la
    // dernière config connue en IndexedDB. Sans ce filet, config reste null → repli
    // sur Djerba codé en dur (activeMapId par défaut) → une dest non-Djerba (Hammamet)
    // ne boote PAS hors-ligne à froid. Miroir de lastZones_/lastGeoJSON_ (#893, qui
    // couvrent le CONTENU) — ici on couvre la CONFIG, qui n'avait aucun filet.
    let fromCache = false;
    if (!config) {
        try {
            const cached = await getAppState('lastDestinations');
            if (cached && cached.maps) {
                config = cached;
                fromCache = true;
                console.warn('[Startup] destinations.json servi depuis le cache hors-ligne.');
            }
        } catch (e) { /* IDB indispo (mode privé, quota) → repli codé en dur, pas de crash boot */ }
    }

    if (config) {
        setDestinations(config);
        // Persiste la copie de secours hors-ligne (best-effort ; sauf si elle EN vient déjà).
        if (!fromCache) { try { await saveAppState('lastDestinations', config); } catch (e) {} }
    }

    // MODÈLE C : pour l'ADMIN (token présent), relire destinations.json FRAIS via la
    // Contents API (no-store) et l'appliquer PAR-DESSUS la version Pages — qui lag de
    // ~1-2 min après création/publication d'une destination. Un non-admin n'a pas de
    // token → lit Pages seul → ne voit JAMAIS un brouillon fraîchement créé (garde de
    // confidentialité préservée). Échec API → on garde la version Pages (sûr).
    const token = getStoredToken();
    if (token) {
        try {
            const fresh = await fetchDestinationsJson(token);
            if (fresh && fresh.maps) {
                setDestinations(fresh);
                try { await saveAppState('lastDestinations', fresh); } catch (e) {} // version la plus fraîche → cache offline
            }
        } catch (e) {
            console.warn('[Startup] Lecture fraîche de destinations.json (admin) échouée — repli Pages.', e);
        }
    }

}

// Zones (quartiers OSM) de la destination ACTIVE — réunif : remplace l'ancien
// zones.js codé en dur (Djerba only) par un chargement PAR destination. Modèle C :
// toute destination (publiée ou brouillon) a son {dest}-zones.geojson sur GitHub —
// publiée via Pages, brouillon via RAW frais (admin). Échec/absence → zones vides
// → getZoneFromCoords renvoie « A définir » (sûr).
// Exporté pour les tests (knip compte tests/ comme entrée) : ce loader est
// désormais lancé EN PARALLÈLE du geojson, son contrat « ne rejette jamais »
// doit donc être verrouillé par des tests. Cf. loadAndInitializeMap.
export async function loadZonesForActive(mapId, dest) {
    try {
        const baseUrl = import.meta.env?.BASE_URL || './';
        const zonesFile = dest?.zonesFile || `${mapId}-zones.geojson`;
        // MODÈLE C : admin sur un BROUILLON → zones depuis le repo FRAIS (RAW), car
        // Pages lag après création. Dest publiée → Pages inchangé (URL stable, cache
        // SW). Pas de ?t=Date.now() côté Pages (audit P2) : une URL unique à chaque
        // boot empêchait le SW NetworkFirst de retrouver son cache hors-ligne. `cache:
        // 'reload'` suffit à la fraîcheur. URL stable → cache hors-ligne réparé.
        const adminDraft = !!getStoredToken() && dest && dest.status !== 'published';
        const resp = adminDraft
            ? await fetchRepoFile(GITHUB_PATHS.zones(mapId))
            : await fetchWithTimeout(`${baseUrl}${zonesFile}`, { cache: 'reload' });
        if (resp.ok) {
            const z = await resp.json();
            setZonesData(z);
            // P6 (audit) : ne réécrire la copie hors-ligne que si le fichier a
            // changé (ETag GitHub Pages). Sans etag (mock, proxy) → on écrit
            // comme avant (sûr). L'etag vit dans le même store que la copie :
            // vider la base invalide les deux ensemble.
            try {
                const etag = resp.headers?.get?.('etag') || null;
                if (!etag || (await getAppState(`lastZones_etag_${mapId}`)) !== etag) {
                    await saveAppState(`lastZones_${mapId}`, z);
                    await saveAppState(`lastZones_etag_${mapId}`, etag);
                }
            } catch (e) {}
            return;
        }
        throw new Error(`zones HTTP ${resp.status}`);
    } catch (e) {
        // Le repli lui-même doit être increvable : getAppState peut lever (mode
        // privé, quota, base corrompue). Sans cette garde, une panne d'IndexedDB
        // faisait REJETER le loader — contrat de non-rejet cassé, et rejet non
        // géré depuis que le lancement est anticipé. Zones vides = sûr
        // (getZoneFromCoords renvoie « A définir »).
        let cached = null;
        try { cached = await getAppState(`lastZones_${mapId}`); } catch (_) {}
        setZonesData(cached || { type: 'FeatureCollection', features: [] });
    }
}

// Rejets de curation Scout (tombstones OSM) de la destination ACTIVE — même schéma de
// chargement que les zones : {dest}-rejected.json sur GitHub (Pages si publiée, RAW
// frais si brouillon admin). Absence du fichier (dest jamais curée) → 404 → rejets
// vides (sûr : rien n'est masqué au scan). Sert au dédup du Scout et à la corbeille.
// Exporté pour les tests, même raison que loadZonesForActive ci-dessus.
// Rejets EN ATTENTE (pas encore poussés, rejected-store.js) relus en parallèle de la
// requête, et attendus avant setRejectedData qui les ajoute aux rejets publiés : sinon
// un rejet du jour ressortirait au prochain scan. loadPendingRejected ne lève jamais.
export async function loadRejectedForActive(mapId, dest) {
    const pendingLoaded = loadPendingRejected(mapId);
    try {
        const baseUrl = import.meta.env?.BASE_URL || './';
        const adminDraft = !!getStoredToken() && dest && dest.status !== 'published';
        const resp = adminDraft
            ? await fetchRepoFile(GITHUB_PATHS.rejected(mapId))
            : await fetchWithTimeout(`${baseUrl}${mapId}-rejected.json`, { cache: 'reload' });
        if (resp.ok) {
            const r = await resp.json();
            await pendingLoaded;
            setRejectedData(r);
            try {
                const etag = resp.headers?.get?.('etag') || null;
                if (!etag || (await getAppState(`lastRejected_etag_${mapId}`)) !== etag) {
                    await saveAppState(`lastRejected_${mapId}`, r);
                    await saveAppState(`lastRejected_etag_${mapId}`, etag);
                }
            } catch (e) {}
            return;
        }
        throw new Error(`rejected HTTP ${resp.status}`);
    } catch (e) {
        // Même garde que pour les zones : le repli ne doit jamais lever.
        // Rejets vides = sûr (rien n'est masqué au scan Scout).
        let cached = null;
        try { cached = await getAppState(`lastRejected_${mapId}`); } catch (_) {}
        await pendingLoaded;
        setRejectedData(cached || {});
    }
}

// P6 (audit) : la copie de secours hors-ligne (~1,2 Mo) était réécrite en
// IndexedDB à CHAQUE démarrage, même inchangée. On mémorise « destination|ETag »
// de la dernière copie écrite : identique → écriture sautée. Sans etag (brouillon
// local, mock de test, proxy qui le strippe) ou différent → on écrit comme avant
// (sûr). L'etag vit dans le même store appState que la copie : vider la base
// invalide les deux ensemble.
//
// Cache PAR DESTINATION (lastGeoJSON_<mapId> / lastGeoJSON_etag_<mapId>), aligné sur
// lastZones_/lastRejected_ : plus de slot global unique. Chaque destination (publiée
// OU brouillon) a son propre cache offline → un brouillon en curation (Hammamet) ne
// peut plus écraser celui de la dest publiée par défaut.
async function saveGeoJSONBackup(mapId, data, etag) {
    const key = etag ? `${mapId}|${etag}` : null;
    if (key && (await getAppState(`lastGeoJSON_etag_${mapId}`)) === key) return;
    await saveAppState(`lastGeoJSON_${mapId}`, data);
    await saveAppState(`lastGeoJSON_etag_${mapId}`, key);
}

export async function loadPoiCategoriesConfig() {
    const baseUrl = import.meta.env?.BASE_URL || './';
    const configUrl = baseUrl + 'poi-categories.json';

    // SW NetworkFirst 'app-data' + fallback cache (poi-categories.json est exclu
    // du précache, cf. vite.config.js globIgnores — même piège que
    // destinations.json, cf. [[reference_pwa_precache_config_freshness]]).
    // cache:'reload' force la fraîcheur si le SW est contourné.
    try {
        const response = await fetchWithTimeout(configUrl, { cache: 'reload' });
        if (response.ok) {
            const data = await response.json();
            setTaxonomy(data);
            setPoiCategories(getCategoryLabels());
        }
    } catch (e) {
        console.warn("[Startup] poi-categories.json indisponible — fallback sur la taxonomie intégrée.", e);
    }
}

export async function loadAndInitializeMap() {
    // Migration one-shot : la clé localStorage `hw_poi_tools_open` (drawer
    // outils PC, refonte 11/05/2026) n'est plus utilisée. Cleanup pour les
    // users existants. No-op si la clé n'existe pas.
    try { localStorage.removeItem('hw_poi_tools_open'); } catch {}

    // Conflits à la publication (18/11/2026) : chaque champ publié modifié note
    // la version de la carte sur laquelle il l'a été (overlay-base.js).
    installOverlayBaseHook();

    // 0. Configs (CRITIQUE : On attend les configs avant tout)
    await Promise.all([
        loadDestinationsConfig(),
        loadPoiCategoriesConfig()
    ]);

    await readTrialLink();

    const baseUrl = import.meta.env?.BASE_URL || './';

    // 1. Calcul de la stratégie de vue (Avant d'init la carte)
    let activeMapId = DEFAULT_MAP_ID;
    let initialView = { center: [33.77478, 10.94353], zoom: 11.5 }; // Fallback ultime

    // A. Détermination Map ID — priorité :
    //    1. URL `?map=...` (intention explicite)
    //    2. localStorage `hw_active_dest` (dernier choix utilisateur, partagé avec le DM)
    //    3. `destinations.activeMapId` (default config)
    //    4. fallback "djerba"
    if (state.destinations) {
        const urlParams = new URLSearchParams(window.location.search);
        const urlMapId = urlParams.get('map');
        const lsMapId = localStorage.getItem('hw_active_dest');
        if (urlMapId && state.destinations.maps[urlMapId]) {
            activeMapId = urlMapId;
        } else if (lsMapId && state.destinations.maps[lsMapId]) {
            activeMapId = lsMapId;
        } else if (state.destinations.activeMapId) {
            activeMapId = state.destinations.activeMapId;
        }

        // Garde brouillon : un user non-admin ne doit jamais booter sur une
        // destination non publiée (URL ?map=hammamet partagée, ou clé
        // hw_active_dest héritée d'une session admin). Repli sur la destination
        // par défaut publiée (sinon la 1ʳᵉ publiée trouvée). L'admin garde tout,
        // et un appareil qui a ouvert le lien d'essai aussi (trial-access.js).
        if (!canSeeDestination(state.destinations.maps[activeMapId])) {
            const fallback = state.destinations.activeMapId;
            if (fallback && isDestinationPublished(state.destinations.maps[fallback])) {
                activeMapId = fallback;
            } else {
                const firstPublished = Object.keys(state.destinations.maps)
                    .find(id => isDestinationPublished(state.destinations.maps[id]));
                if (firstPublished) activeMapId = firstPublished;
            }
        }
        // Synchronise le localStorage avec le choix final → si Stefan ouvre
        // le DM ensuite, il prendra la même destination active.
        try { localStorage.setItem('hw_active_dest', activeMapId); } catch (e) { /* QuotaExceeded etc. */ }
        // B. Config View (si dispo)
        if (state.destinations.maps[activeMapId] && state.destinations.maps[activeMapId].startView) {
            initialView = state.destinations.maps[activeMapId].startView;
        }

        // Peuple le sélecteur de destination du topbar maintenant qu'on connaît
        // l'activeMapId définitif (URL > activeMapId config > fallback).
        // Toute destination présente dans destinations.json est cliquable —
        // plus de section "Bientôt" hardcodée.
        try {
            const { renderDestinationMenu } = await import('./topbar-v2.js');
            renderDestinationMenu(state.destinations, activeMapId);
        } catch (e) {
            console.warn('[Startup] renderDestinationMenu failed', e);
        }
    }

    // C. Restauration Vue Utilisateur (SUPPRIMÉE)
    // On force la vue par défaut pour éviter les conflits d'initialisation

    // 2. Chargement des données (GeoJSON)
    let geojsonData = null;
    let geojsonEtag = null;        // ETag de la réponse fraîche (P6, cf. saveGeoJSONBackup)
    let geojsonFromCache = false;  // true si geojsonData VIENT de lastGeoJSON → ne pas le réécrire
    const activeDest = state.destinations?.maps?.[activeMapId];

    // Legacy : avant le cache par-destination (v3.7.328), le geojson offline vivait
    // dans un slot GLOBAL unique. Purge one-shot best-effort de ces clés orphelines
    // (plus aucun lecteur) pour ne pas laisser ~1,2 Mo morts dans l'IndexedDB.
    deleteAppState('lastGeoJSON').catch(() => {});
    deleteAppState('lastGeoJSON_etag').catch(() => {});

    if (DOM.loaderOverlay) DOM.loaderOverlay.classList.remove('is-hidden');

    // PERF (27/08/2026) : geojson, zones et rejets ne dépendent QUE de activeMapId,
    // connu ici. Ils étaient pourtant fetchés en FILE — trois allers-retours mis
    // bout à bout. Mesuré sur heripia.com : 765→1192 ms, soit ~430 ms passés à
    // attendre, pour des charges minuscules (djerba-rejected.json = 1 ko). Le coût
    // est de la LATENCE, pas du transfert : il vaut 3 × RTT et se dégrade donc
    // exactement là où sont les visiteurs (mobile, RTT élevé).
    //
    // Ces deux loaders sont lancés ICI pour que leurs requêtes partent en même
    // temps que celle du geojson, et attendus juste après le bloc. La
    // post-condition est INCHANGÉE — les trois sont résolus avant la suite,
    // exactement comme avec trois `await` successifs ; seule l'attente est
    // mutualisée. Le bloc geojson ci-dessous n'est volontairement pas touché.
    //
    // Sûr parce que les trois sont indépendants : les loaders reçoivent
    // (mapId, dest) en paramètres — ils ne lisent rien que le geojson poserait —
    // et écrivent des états disjoints (setZonesData / setRejectedData / geojsonData).
    // Chacun encapsule son propre try/catch + repli hors-ligne et NE REJETTE JAMAIS,
    // donc pas de rejet non géré entre le lancement et l'await (contrat verrouillé
    // par tests/app_startup_loaders.test.js).
    //
    // ⚠️ NE PAS étendre ce Promise à tested_*.json / circuits : ces deux-là ont une
    // sémantique d'ORDRE (le local est posé depuis IndexedDB puis REMPLACÉ par le
    // serveur, cf. plus bas) et loadOfficialCircuits lit state.currentMapId, posé
    // seulement après. Les paralléliser rouvrirait la course qui faisait rester un
    // « vérifié » retiré collé à vie côté utilisateur.
    const activeDestEntry = state.destinations?.maps?.[activeMapId];
    const zonesPromise = loadZonesForActive(activeMapId, activeDestEntry);
    const rejectedPromise = loadRejectedForActive(activeMapId, activeDestEntry);

    // MODÈLE C : toute destination (publiée OU brouillon) vit sur GitHub → on fetch
    // toujours son geojson (plus de branche IndexedDB locale).
    {
        const fileName = activeDest?.file || `${activeMapId}.geojson`;
        // MODÈLE C : admin sur un BROUILLON (status≠published) → lire le repo FRAIS
        // (RAW, cache-busté comme le diff engine), car Pages lag de ~1-2 min après
        // création/curation → sinon 404 « Impossible de charger la carte » juste après
        // création. Dest PUBLIÉE (Djerba) → chemin Pages inchangé (URL stable = cache
        // SW hors-ligne préservé, audit P2). RAW n'a pas la limite 1 Mo de la Contents API.
        const adminDraft = !!getStoredToken() && activeDest && activeDest.status !== 'published';
        try {
            // Pas de ?t=Date.now() (audit P2) : ce cache-buster donnait une URL
            // unique à chaque boot, donc le SW NetworkFirst (#809) ne retrouvait
            // jamais son entrée en cache hors-ligne — fatal sur MOBILE, qui ne
            // sauvegarde pas lastGeoJSON en IndexedDB (cf. plus bas). `cache:
            // 'reload'` assure la fraîcheur (ignore le cache HTTP navigateur ;
            // GitHub Pages purge son CDN à chaque déploiement après publication).
            // URL stable → le SW sert le geojson hors-ligne, mobile inclus.
            // ADMIN (jeton) : la carte est lue par l'API GitHub, seule source à jour
            // juste après une publication (RAW garde 5 min, Pages attend son
            // déploiement), et sa version git est retenue : « Tout publier »
            // refuse de réécrire la carte en ligne si elle a changé depuis
            // (publish-base.js). Repli sur le chemin habituel si l'API échoue,
            // version alors inconnue → publication refusée jusqu'au rechargement.
            const fresh = await fetchRepoFileFresh(GITHUB_PATHS.geojson(activeMapId));
            const resp = (fresh && fresh.ok) ? fresh
                : adminDraft
                    ? await fetchWithTimeout(`${RAW_BASE}/${GITHUB_PATHS.geojson(activeMapId)}?t=${Date.now()}`, { cache: 'reload' })
                    : await fetchWithTimeout(`${baseUrl}${fileName}`, { cache: 'reload' });
            // Une réponse en erreur (500 du CDN…) doit déclencher le MÊME repli
            // hors-ligne qu'un échec réseau (audit R5) — avant, geojsonData
            // restait null et le boot s'arrêtait sur « Impossible de charger ».
            if (!resp.ok) throw new Error(`geojson HTTP ${resp.status}`);
            geojsonData = await resp.json();
            setLoadedGeojsonSha(activeMapId, repoFileSha(resp));
            // RAW cache-busté = pas d'ETag exploitable. De toute façon le cache
            // hors-ligne n'est PAS écrit pour un brouillon (cf. saveGeoJSONBackup gardé).
            // Lu par l'API : l'ETag (SHA git) change avec le fichier, il convient.
            geojsonEtag = adminDraft ? null : (resp.headers?.get?.('etag') || null);
        } catch(e) {
            // Fallback offline : on relit le cache PAR DESTINATION (lastGeoJSON_<mapId>).
            // La clé encode déjà la destination → plus besoin de comparer lastMapId.
            // Un BROUILLON (Hammamet en curation) boote ainsi hors-ligne en mode admin,
            // indispensable pour le test terrain (réseau mobile instable).
            setLoadedGeojsonSha(activeMapId, null); // version inconnue → publication refusée
            const cached = await getAppState(`lastGeoJSON_${activeMapId}`);
            if (cached) {
                geojsonData = cached;
                geojsonFromCache = true;
                console.warn("Chargement hors-ligne (fallback)");
            } else {
                console.error("Erreur download map", e);
            }
        }
    }

    // Zones (quartiers OSM) + rejets de curation Scout de la destination active :
    // lancés plus haut, en parallèle du geojson. On les attend ici, au même point
    // du flux qu'avant — rien en aval ne s'exécute avant qu'ils soient résolus.
    await zonesPromise;
    await rejectedPromise;

    if (!geojsonData) {
        showToast("Impossible de charger la carte.", 'error');
        if (DOM.loaderOverlay) DOM.loaderOverlay.classList.add('is-hidden');
        return;
    }
    // Lieux mal formés écartés un à un, AVANT les deux branches (PC, téléphone) et
    // la copie hors-ligne : un seul lieu sans position valide faisait tomber tous
    // les marqueurs (data-guard.js).
    geojsonData.features = keepValidFeatures(geojsonData.features, `${activeMapId}.geojson`);

    // 3. Mise à jour État
    setCurrentMap(activeMapId);
    updateAppTitle(activeMapId);
    await saveAppState('lastMapId', activeMapId);
    // Cache hors-ligne PAR DESTINATION : écrit AUSSI pour les BROUILLONS (Hammamet en
    // curation) afin qu'ils bootent hors-ligne en admin. La clé par-destination
    // (lastGeoJSON_<mapId>) évite tout écrasement croisé — plus de slot global.
    // Garde « features non vide » : on ne fige pas un geojson vide/partiel lu en RAW
    // pendant la curation (sinon un boot hors-ligne ouvrirait une carte vide).
    const hasFeatures = Array.isArray(geojsonData?.features) && geojsonData.features.length > 0;
    if (!isMobileView() && !geojsonFromCache && hasFeatures) await saveGeoJSONBackup(activeMapId, geojsonData, geojsonEtag);

    // Point de départ du tri « Proximité » de CETTE destination, avant la liste.
    await loadStartPoint(activeMapId).catch((e) => console.warn('[Startup] point de départ illisible :', e));

    // 4. Chargement User Data & Circuits (Smart Merge)
    try {
        const loadedUserData = await getAllPoiDataForMap(activeMapId) || {};

        // Migrations one-shot userData :
        //   1. Visité binaire (vu=true sans vuManual) → vuManual=true + visitedByCircuits=[]
        //   2. Champs legacy `timeH/timeM/price` → supprimés (PR 5 chantier DM, le geojson
        //      stocke désormais Temps_minutes / Prix_TND en racine, plus en userData).
        const migrationUpdates = [];
        for (const [poiId, ud] of Object.entries(loadedUserData)) {
            if (!ud || typeof ud !== 'object') continue;
            let dirty = false;

            // Migration 1
            const alreadyMigrated = ud.vuManual !== undefined || Array.isArray(ud.visitedByCircuits);
            if (ud.vu === true && !alreadyMigrated) {
                ud.vuManual = true;
                ud.visitedByCircuits = [];
                dirty = true;
            }

            // Migration 2 (PR 5)
            if ('timeH' in ud) { delete ud.timeH; dirty = true; }
            if ('timeM' in ud) { delete ud.timeM; dirty = true; }
            if ('price' in ud) { delete ud.price; dirty = true; }

            if (dirty) migrationUpdates.push({ poiId, data: ud });
        }
        if (migrationUpdates.length > 0) {
            try {
                const { batchSavePoiData } = await import('./database.js');
                await batchSavePoiData(activeMapId, migrationUpdates);
                console.log(`[Migration] ${migrationUpdates.length} POI(s) migrés vers vuManual.`);
            } catch (e) {
                console.warn("[Migration] Échec sauvegarde migration vuManual :", e);
            }
        }

        setUserData(loadedUserData);
        const loadedCircuits = await getAllCircuitsForMap(activeMapId) || [];
        setMyCircuits(loadedCircuits);
        // Alarme (lecture seule) : un circuit écrit sans mapId est invisible à la
        // relecture ci-dessus. Aucun ne devrait apparaître depuis circuit-store ;
        // un compte > 0 signale d'anciens déchets ou un écrivain qui contourne
        // l'invariant. Rien n'est supprimé.
        countCircuitsWithoutMapId()
            .then(n => { if (n > 0) console.warn(`[Startup] ${n} circuit(s) enregistré(s) sans mapId — invisibles à l'app.`); })
            .catch(() => {});
        // Ancien journal des modifications, plus lu par rien (retiré le 14/09/2026) :
        // on vide le store. Non bloquant, sans effet une fois vide.
        clearModificationLog().catch(() => {});
        const loadedStatus = await getAppState(`official_circuits_status_${activeMapId}`) || {};
        setOfficialCircuitsStatus(loadedStatus);
        // Dates des changements de ce statut (synchro Gist : le plus récent gagne).
        setOfficialCircuitsStatusUpdatedAt(await getAppState(`official_circuits_status_updated_${activeMapId}`) || {});
        const loadedTested = await getAppState(`tested_circuits_${activeMapId}`) || {};
        setTestedCircuits(loadedTested);

        // Fetch du statut "vérifié" public (publié par admin via Control Center).
        // AUTORITÉ SERVEUR : le fichier publié est la SEULE source de vérité du
        // « vérifié » → on REMPLACE le local (pas de fusion). Une fusion
        // `{...local, ...public}` n'ôtait jamais une clé absente du serveur → un
        // vérifié retiré par l'admin restait collé À VIE côté user (et obligeait à
        // vider la DB). Le remplacement fait propager les RETRAITS. Sûr car le
        // local ne contient que ce qui vient des publications passées (le user
        // n'est pas admin). Si le fetch échoue (offline / 404 avant 1re
        // publication) → on garde le dernier local connu (fallback ligne ~279).
        try {
            const respTested = await fetchRepoFile(GITHUB_PATHS.tested(activeMapId));
            if (respTested.ok) {
                const publicTested = await respTested.json();
                if (publicTested && typeof publicTested === 'object') {
                    setTestedCircuits(publicTested);
                    await saveAppState(`tested_circuits_${activeMapId}`, state.testedCircuits);
                }
            }
        } catch (e) {
            // Silencieux : pas de fichier = premier démarrage, ou offline.
        }
        await loadOfficialCircuits();

        const validCircuits = [];
        for (const c of state.myCircuits) {
            let toDelete = false;
            if (!c.poiIds || c.poiIds.length === 0) toDelete = true;
            if (toDelete) await deleteCircuitById(c.id);
            else validCircuits.push(c);
        }
        setMyCircuits(validCircuits);

        if (state.officialCircuits) {
            const mergedOfficials = state.officialCircuits.map(off => {
                const loc = state.myCircuits.find(l => String(l.id) === String(off.id));
                // Règle de fusion centralisée (circuit-lookup) : le local prime,
                // SAUF sur `file` et `distance`, artefacts de publication que
                // l'index seul recalcule. Détail et dégâts constatés : voir la
                // doc de mergeOfficialWithLocal.
                return mergeOfficialWithLocal(off, loc);
            });
            setOfficialCircuits(mergedOfficials);

            const filteredCircuits = state.myCircuits.filter(c =>
                !state.officialCircuits.some(off => String(off.id) === String(c.id))
            );
            setMyCircuits(filteredCircuits);
        }
    } catch (e) { console.warn("Erreur chargement user data", e); }

    // 5. RENDU (La stabilisation est ici)
    if (isMobileView()) {
        setLoadedFeatures(geojsonData.features || []);

        // --- MERGE CUSTOM POIS (MOBILE) ---
        const customPois = await getAppState(`customPois_${activeMapId}`) || [];
        if (customPois.length > 0) {
            // Dédup par ID : le cache offline (lastGeoJSON_<mapId>) peut DÉJÀ contenir
            // des POIs custom (les chemins d'édition y persistent loadedFeatures entier),
            // donc on ne ré-ajoute que les customs absents — sinon doublons de marqueurs
            // au boot hors-ligne. (Le boot desktop déduplique déjà via Map, cf. data.js.)
            // Un lieu local mal formé n'est pas affiché, mais reste dans
            // customFeatures (la donnée de l'utilisateur n'est jamais effacée).
            const existingIds = new Set(state.loadedFeatures.map(getPoiId));
            const freshCustoms = keepValidFeatures(customPois, 'lieux créés sur cet appareil')
                .filter(f => !existingIds.has(getPoiId(f)));
            setLoadedFeatures([...state.loadedFeatures, ...freshCustoms]);
            setCustomFeatures(customPois);
        }

        // FIX: Ensure userData is linked to features on Mobile too
        state.loadedFeatures.forEach(feature => {
            const id = getPoiId(feature);
            if (state.userData[id]) {
                feature.properties.userData = state.userData[id];
                // Lieu déplacé : à sa nouvelle place, comme au démarrage PC (17/11/2026).
                applyMovedPosition(feature, state.userData[id]);
            }
        });

        // Compteur planifié calculé à la volée par computePlanifieCounter (data.js) — plus de recalc à faire ici
        if (!geojsonFromCache && hasFeatures) await saveGeoJSONBackup(activeMapId, geojsonData, geojsonEtag); // Mobile : cache par-destination (brouillons inclus, cf. plus haut)
        goHomeMap(); // la carte, l'écran d'ouverture du téléphone (PR 8)
    } else {
        // CORRECTION: On doit aussi peupler loadedFeatures sur Desktop
        setLoadedFeatures(geojsonData.features || []);

        // INIT MAP UNE SEULE FOIS AVEC LA BONNE VUE (pas de saut ensuite) : le
        // cadre des lieux de la destination (destination-frame.js, 06/12/2026).
        // initialView (startView enregistré) ne sert plus qu'à une destination
        // encore vide.
        const startFrame = currentDestinationFrame();
        initMap(initialView.center, initialView.zoom, startFrame);

        // NOUVEAU : On active la création desktop après que la map soit prête
        enableDesktopCreationMode();

        try {
            // displayGeoJSON se termine déjà par applyFilters() → PAS de second
            // appel ici (P3 : évitait une 2ᵉ construction complète des marqueurs
            // au boot, dos à dos avec la première).
            await displayGeoJSON(geojsonData, activeMapId);

            // Cadrage carte au boot : déjà fait à la création de la carte
            // (cadre des lieux, ou startView d'une destination encore vide). On
            // ne re-cadre PAS ici, sinon glissement visible. Seul cas restant :
            // ni lieux ni startView → le cadre enregistré (fitMapToContent).
            const hasStartView = !!state.destinations?.maps?.[activeMapId]?.startView;
            if (!startFrame && !hasStartView) {
                try {
                    const { fitMapToContent } = await import('./map.js');
                    fitMapToContent();
                } catch (e) { console.warn('fitMapToContent failed:', e); }
            }

            try { await loadCircuitDraft(); } catch (e) {}

            // V2 : premier rendu de l'onglet Circuit (applique data-mode/data-flag,
            // rend l'empty state ou les steps existants, met à jour le breadcrumb)
            try {
                const { renderCircuitPanel } = await import('./circuit.js');
                renderCircuitPanel();
                updateCurrencyUnits();
            } catch (e) { console.warn('Init circuit panel V2 failed:', e); }

            eventBus.emit('circuit:list-updated');
        } catch (e) {
            console.error("Erreur lors du rendu de la carte :", e);
            showToast("Erreur lors de l'affichage de la carte. Réessayez ou rechargez la page.", "error");
        }
    }

    if (DOM.loaderOverlay) DOM.loaderOverlay.classList.add('is-hidden');

    // Données écartées au chargement : un seul toast, pour l'admin seulement (le
    // visiteur voit simplement ce qui est valide ; le détail est dans la console).
    const invalidData = invalidDataMessage(takeInvalidDataReport());
    if (invalidData && state.isAdmin) showToast(invalidData, 'warning', 8000);

    // Splash de boot retiré : tout est chargé (POIs, circuits, layout stabilisé,
    // 1er render circuit-list-updated émis). Double rAF pour s'assurer que les
    // pixels du 1er frame sont peints avant le fade out (sinon on peut encore
    // voir un saut sur des layouts complexes).
    requestAnimationFrame(() => {
        requestAnimationFrame(() => {
            document.documentElement.setAttribute('hw-ready', '');
        });
    });

    // Gist sync : pull après chargement complet, puis armer le retry au retour
    // du réseau (un push tenté hors-ligne sera rejoué, cf. network-status.js).
    pullFromGist();
    // Notes privées (18/11/2026) : passe de synchronisation par version, puis à
    // chaque retour du réseau (note-sync.js). Admin avec jeton seulement.
    initNoteSync();
    // Notes de balade (19/12/2026) : celles qui attendent partent, puis au
    // retour du réseau (walk-notes.js). Admin avec jeton seulement.
    initWalkNoteSync();
    // Restauration qui vient d'avoir lieu (19/11/2026) : son résumé, ses textes à choisir.
    void showRestoreSummaryIfPending();
    // Fiches officielles mises à jour depuis une modification du user (20/11/2026).
    void checkOfficialUpdatesAtBoot().catch(e => console.warn('[official-updates] passe du démarrage :', e));
    // Synchro Google des users (PR 6) : premier toucher, modifications, retour.
    // Puis les lieux au même endroit (PR 8) : réponses chargées, « À choisir » à jour.
    void initBackupHint().catch(() => {});
    void initGoogleSync()
        .then(() => initPlaceTwins())
        .catch(e => console.warn('[google-sync] démarrage :', e));
    initGistReconnectSync();
}
