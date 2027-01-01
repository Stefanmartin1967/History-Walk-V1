import { state, setUserData, setCustomFeatures, setOfficialCircuits, setTestedCircuit, getActiveMapId} from './state.js';
import { setOfficialCircuitDeleted, isOfficialCircuitDeleted, withoutServerDeletedCircuits } from './circuit-deletion-state.js';
import { getAllCircuits, publishedAscend } from './circuit-lookup.js';
import { publishedRouting } from './circuit-routing.js';
import { publishedWaypoints } from './circuit-waypoints.js';
import { findCircuitWithSameName, normalizeCircuitName } from './circuit-name.js';
import { forgetDeletedCircuit, revertCircuitToPublished, renameCircuitCopies } from './circuit-store.js';
import { stripCircuitSignature } from './circuit-description.js';
import { trackFingerprint, rememberPublishedTrack } from './track-fingerprint.js';
import { gpxStepsOf, stepsFingerprint, rememberPublishedSteps } from './gpx-steps.js';
import { getPoiId, getPoiProp, getRealDistance, isDestinationPublished, getDerivedZone, escapeXml } from './utils.js';
import { generateGPXString } from './gpx.js';
import { eventBus } from './events.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { generateMasterGeoJSONData } from './admin-geojson.js';
import { uploadFileToGitHub, deleteFileFromGitHub, getStoredToken } from './github-sync.js';
import { GITHUB_OWNER, GITHUB_REPO, GITHUB_PATHS, PERSONAL_KEYS } from './config.js';
import { showToast } from './toast.js';
import { getTestedSteps, rememberTestedSteps, stepsInvalidateVerified, pushTestedToGitHub } from './tested-sync.js';
import { staysOnPath } from './passage-measure.js';
import { showsTestedCircuitsOnly } from './circuit-visibility.js';
import { showConfirm, showAlert } from './modal.js';
import { assertGeojsonBaseCurrent, uploadGeojsonGuarded, StaleBaseError } from './publish-base.js';
import { fetchRepoFile } from './repo-read.js';
import { BASE_KEY } from './overlay-base.js';
import { saveAppState, getAppState, getPendingAdminPhotos, setPendingAdminPhotos, clearPendingAdminPhotos, deletePoiData, savePoiData, removePoiDataKeys } from './database.js';
import { uploadPhotoForPoi } from './photo-service.js';
import { deleteRemovedPhotoFiles } from './removed-photos.js';
import { pendingRejectedCount } from './rejected.js';
import { pushRejected } from './rejected-store.js';

// Nouveaux imports suite au découpage
import { reconcileLocalChanges, prepareDiffData, purgeOrphanPendingPois, purgeOrphanPendingCircuits, diffData, publishedTrackFor } from './admin-diff-engine.js';
import { openControlCenterModal, renderTab, closeCCModal, syncFooterAndNavCount } from './admin-control-ui.js';

/**
 * Construit l'entrée d'index circuit (circuits/<map>.json) à partir d'un circuit
 * local + ses features POI résolues.
 *
 * **L'app est seule à écrire l'index** (`circuits/<map>.json`) depuis le
 * 05/09/2026 : l'Action `update-circuits.yml`, qui le régénérait après coup,
 * était morte depuis le 25/05/2026 et a été retirée. Le format reste aligné sur
 * `scripts/generate-circuit-index.js` (devenu un outil de réparation MANUEL,
 * `npm run update-circuits`) pour qu'une régénération complète ne produise
 * aucun diff — alignement verrouillé par `tests/circuit-index-entry.test.js`.
 * Champs alignés sur le script :
 *  - distance : Haversine sur realTrack /1000, "X.X km" (getRealDistance = même calcul)
 *  - zone : Zone du 1er POI (le script fait pareil en priorité 1)
 *  - description : constante (le script lit le <desc> de metadata, hardcodé par generateGPXString)
 * Seul écart : `trackHash` (empreinte du tracé, track-fingerprint.js), que le
 * script n'écrit pas. Sans lui, le diff compare au GPX publié — même résultat.
 * Exporté pour test unitaire.
 */
export function buildCircuitIndexEntry(circuit, features, mapId) {
    const distance = (getRealDistance(circuit) / 1000).toFixed(1) + ' km';
    // poiIds TELS QUELS, répétitions comprises. Un circuit en boucle (« Boucler »)
    // répète son 1er lieu à la fin : ce retour EST une étape. Jusqu'au 12/11/2026
    // on dédoublonnait ici (#624, pour s'aligner sur le script) et la publication
    // retirait le retour de la liste des lieux : un circuit rechargé depuis
    // l'index perdait son dernier passage au re-tracé (Rym Beach, 2 boucles).
    // generate-circuit-index.js garde lui aussi les répétitions (même règle).
    const poiIds = [...(circuit.poiIds || [])];
    const entry = {
        id: circuit.id,
        name: circuit.name,
        file: `${mapId}/${circuit.name}.gpx`,
        // Texte de l'auteur, sans signature ('' si aucun) — plus la constante qui
        // masquait toute vraie description dans l'app (14/09/2026).
        description: stripCircuitSignature(circuit.description),
        distance,
        isOfficial: true,
        hasRealTrack: true,
        zone: (features[0] && getDerivedZone(features[0])) || undefined,
        poiIds,
        // Empreinte du tracé publié : le diff y compare le tracé local, pour
        // qu'une retouche du seul tracé soit publiable et annulable.
        trackHash: trackFingerprint(circuit.realTrack) || undefined,
        // Empreinte des étapes écrites dans le GPX (nom, position, description et
        // lien de chaque fiche, 17/11/2026) : le diff y compare les fiches
        // d'aujourd'hui, pour republier un GPX qu'une fiche corrigée a périmé.
        stepsHash: stepsFingerprint(gpxStepsOf(features)) || undefined,
        // Dénivelé positif (D+, mètres) calculé par BRouter avec ce tracé. Absent
        // de l'index jusqu'au 13/11/2026 : seul le PC qui avait tracé le voyait
        // (copie locale), le mobile et les visiteurs jamais.
        ascend: publishedAscend(circuit.ascend),
        // Variante et points de passage du tracé (13/11/2026) : sans eux, un
        // autre appareil — ou ce PC après un rechargement depuis l'index — re-
        // traçait de lieu à lieu, en Direct.
        routing: publishedRouting(circuit.routing),
        waypoints: publishedWaypoints(circuit.waypoints),
    };
    if (!entry.zone) delete entry.zone;
    if (!entry.trackHash) delete entry.trackHash;
    if (!entry.stepsHash) delete entry.stepsHash;
    if (entry.ascend === undefined) delete entry.ascend;
    if (entry.routing === undefined) delete entry.routing;
    if (entry.waypoints === undefined) delete entry.waypoints;
    return entry;
}

// --- STATE MANAGEMENT (Brouillon) ---
const DRAFT_IDB_KEY = 'adminDraft';
let adminDraft = {
    pendingPois: {},
    pendingCircuits: {}
};

// --- INITIALISATION (Point d'entrée principal) ---
export async function initAdminControlCenter() {
    // Lire depuis IndexedDB (nouvelle source de vérité)
    const saved = await getAppState(DRAFT_IDB_KEY);
    if (saved) {
        adminDraft = saved;
        updateButtonBadge();
    }

    // Migration : nettoyer l'ancienne clé localStorage si elle existe encore
    localStorage.removeItem('admin_draft_v1');

    // Synchroniser le flag cross-app au boot (cas : F5 alors qu'un brouillon existait déjà)
    updateUnpublishedFlag();

    // Écoute les modifications faites via RichEditor (évite l'import circulaire
    // richEditor → admin-control-center → richEditor).
    // Quand l'admin sauvegarde un POI via le modal d'édition, on propage
    // l'information dans adminDraft immédiatement (sans attendre reconcileLocalChanges).
    eventBus.on('admin:poi-edited', ({ id, type }) => {
        addToDraft('poi', id, { type });
    });

    // L'onglet Nettoyage écrit DIRECTEMENT sur le serveur (GPX + index), sans
    // passer par le brouillon. Or le diff n'est calculé qu'à l'ouverture du CC :
    // sans ce recalcul, le Tableau de bord gardait l'état d'avant la
    // suppression. Le moteur de diff a déjà été prévenu (noteServerDeletedCircuit)
    // pour qu'une relecture d'index en retard ne ressuscite pas le circuit.
    eventBus.on('admin:circuit-server-deleted', async () => {
        try {
            await prepareDiffAndPurge();
            syncFooterAndNavCount(diffData);
        } catch (e) {
            console.warn('[CC] recalcul du diff après suppression serveur échoué:', e);
        }
    });
}

// Flag cross-app (HW ↔ DM) : indique qu'on a des changements non publiés.
// Lu par le DM au boot (même origin = localStorage partagé) pour afficher
// un bandeau "HW a un brouillon non publié, va publier d'abord".
const UNPUBLISHED_FLAG_KEY = 'hw_has_unpublished_changes';
function updateUnpublishedFlag() {
    const total = Object.keys(adminDraft.pendingPois).length
                + Object.keys(adminDraft.pendingCircuits).length;
    if (total > 0) {
        localStorage.setItem(UNPUBLISHED_FLAG_KEY, '1');
    } else {
        localStorage.removeItem(UNPUBLISHED_FLAG_KEY);
    }
}

/** Le nombre de modifications en attente, sur le bouton « Admin » (admin.js). */
export function updateButtonBadge() {
    const count = document.querySelector('#btn-admin [data-admin-count]');
    if (!count) return;
    const total = Object.keys(adminDraft.pendingPois).length + Object.keys(adminDraft.pendingCircuits).length;
    count.textContent = total > 0 ? String(total) : '';
    count.hidden = total === 0;
}

function saveDraft(newDraft) {
    adminDraft = newDraft;
    // Fire-and-forget pour les callbacks synchrones (reconcileLocalChanges, etc.)
    saveAppState(DRAFT_IDB_KEY, adminDraft).catch(e => console.error("Erreur sauvegarde draft", e));
    updateUnpublishedFlag();
}

// Version awaitable : à utiliser dans les chemins où la persistance DOIT être
// committée avant de retourner (ex: Ignorer → éviter que F5 ressuscite le draft).
async function saveDraftAwait(newDraft) {
    adminDraft = newDraft;
    try {
        await saveAppState(DRAFT_IDB_KEY, adminDraft);
        updateUnpublishedFlag();
    } catch (e) {
        console.error("Erreur sauvegarde draft (await)", e);
        throw e;
    }
}

// Helper : appelle prepareDiffData PUIS purgeOrphanPendingPois. Les entrées
// pendingPois sans diff réel sont retirées + userData associée nettoyée.
// Persiste si quelque chose a changé. Voir admin-diff-engine.js
// purgeOrphanPendingPois pour la justification (bug observé 20/05/2026).
async function prepareDiffAndPurge() {
    await prepareDiffData(adminDraft);
    const purgedPois = await purgeOrphanPendingPois(adminDraft);
    const purgedCircuits = purgeOrphanPendingCircuits(adminDraft);
    if (purgedPois.length > 0 || purgedCircuits.length > 0) {
        saveDraft(adminDraft);
        updateButtonBadge();
        if (purgedPois.length > 0) console.log('[CC] purged orphan pendingPois:', purgedPois);
        if (purgedCircuits.length > 0) console.log('[CC] purged orphan pendingCircuits:', purgedCircuits);
    }
}

// --- OUVERTURE DIRECTE ONGLET CONFIG (sans calcul diff) ---
// --- OUVERTURE DU PANNEAU (Interface + Logique) ---
// initialTab : onglet affiché en premier ('dashboard' par défaut, 'settings' pour config token)
export async function openControlCenter(initialTab = 'dashboard') {
    // Garde-fou : quand branché directement via addEventListener('click', openControlCenter),
    // le premier argument est un MouseEvent, pas une string. On retombe alors sur 'dashboard'.
    if (typeof initialTab !== 'string') initialTab = 'dashboard';

    // 1. Ouvrir la modale avec tous les callbacks
    const callbacks = {
        publishChanges: publishChanges,
        toggleDiffDetails: toggleDiffDetails,
        processDecision: processDecision,
        openEditorForPoi: openEditorForPoi,
        togglePhotoSkip: togglePhotoSkip,
        removeAdminPhoto: removeAdminPhoto,
        bulkSetPhotoSkip: bulkSetPhotoSkip,
        resolveConflicts: resolveConflicts,
        // « À traiter » a modifié un circuit ou un lieu (PR C2, 19/12/2026) : le
        // diff est recalculé avant de réafficher l'onglet.
        refreshChanges: async () => {
            reconcileLocalChanges(adminDraft, saveDraft, updateButtonBadge);
            await prepareDiffAndPurge();
            return diffData;
        },
    };

    openControlCenterModal(diffData, callbacks);

    // 2. Calculer les données (Diff Engine) + purger les orphelins éventuels
    reconcileLocalChanges(adminDraft, saveDraft, updateButtonBadge);
    await prepareDiffAndPurge();

    // 3. Rendre l'onglet demandé
    renderTab(initialTab, diffData, callbacks);
}

// --- ACTIONS GLOBALES ---

export const toggleDiffDetails = (id) => {
    const el = document.getElementById(`diff-details-${id}`);
    if (el) {
        el.classList.toggle('open');
    }
};

/**
 * Persiste le flag `skipPublish` d'une photo pending dans IDB (Chantier 2).
 * Appelé quand l'admin coche/décoche une vignette dans l'onglet Modifications.
 * - skipPublish=true : photo reste dans `pendingAdminPhotos` mais sera ignorée
 *   lors du prochain Publier (pas d'upload GitHub). Elle reste visible dans
 *   l'app via `poiPhotos` (source séparée).
 * - skipPublish=false : photo sera uploadée et retirée de pendingAdminPhotos
 *   lors du prochain Publier.
 *
 * MAJ aussi `diffData` en mémoire pour que le compteur du Dashboard reflète
 * l'état courant sans attendre un rafraîchissement complet.
 */
export const togglePhotoSkip = async (poiId, photoId, skipPublish) => {
    try {
        const mapId = getActiveMapId();
        const photos = await getPendingAdminPhotos(mapId, poiId);
        const updated = photos.map(p =>
            p.id === photoId ? { ...p, skipPublish } : p
        );
        await setPendingAdminPhotos(mapId, poiId, updated);

        // MAJ diffData en mémoire (même référence que l'entrée pois[].pendingPhotos,
        // donc la grille reste cohérente si on change d'onglet puis on revient).
        const entry = diffData.pendingPhotos[poiId]?.find(e => e.id === photoId);
        if (entry) {
            const wasPublishable = !entry.skipPublish;
            entry.skipPublish = skipPublish;
            const isPublishable = !skipPublish;
            if (wasPublishable && !isPublishable) {
                diffData.stats.pendingPhotoCount = Math.max(0, diffData.stats.pendingPhotoCount - 1);
            } else if (!wasPublishable && isPublishable) {
                diffData.stats.pendingPhotoCount += 1;
            }
        }
        // B3 — Re-render pour déplacer la photo entre les sections "À publier"
        // et "Gardées en local" selon son nouveau flag.
        try {
            renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
        } catch (e) {
            console.warn('[CC] renderTab after togglePhotoSkip failed:', e);
        }
    } catch (err) {
        console.error('[CC] togglePhotoSkip échoué', err);
        showToast("Impossible d'enregistrer l'état local de la photo", 'error');
    }
};

/**
 * B3 — Supprime UNE photo pending d'un POI (corbeille unitaire dans la grille).
 * Retire de pendingAdminPhotos uniquement (les photos admin ne sont jamais
 * dans poiPhotos avant publication).
 */
export const removeAdminPhoto = async (poiId, photoId) => {
    try {
        const mapId = getActiveMapId();
        const photos = await getPendingAdminPhotos(mapId, poiId);
        const removedEntry = photos.find(p => p.id === photoId);
        const updated = photos.filter(p => p.id !== photoId);
        await setPendingAdminPhotos(mapId, poiId, updated);

        // MAJ diffData en mémoire pour cohérence immédiate
        if (diffData.pendingPhotos[poiId]) {
            diffData.pendingPhotos[poiId] = diffData.pendingPhotos[poiId].filter(e => e.id !== photoId);
            if (diffData.pendingPhotos[poiId].length === 0) {
                delete diffData.pendingPhotos[poiId];
            }
        }
        const item = diffData.pois.find(p => p.id === poiId);
        if (item && Array.isArray(item.pendingPhotos)) {
            item.pendingPhotos = item.pendingPhotos.filter(e => e.id !== photoId);
            if (item.pendingPhotos.length === 0) {
                item.hasPendingPhotos = false;
            }
        }
        // Décrémente le compteur publishable si la photo retirée était à publier
        if (removedEntry && !removedEntry.skipPublish) {
            diffData.stats.pendingPhotoCount = Math.max(0, (diffData.stats.pendingPhotoCount || 0) - 1);
        }

        showToast("Photo supprimée du brouillon", "info");

        // Re-render pour refléter immédiatement (compteurs des pills + grille)
        try {
            renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
        } catch (e) {
            console.warn('[CC] renderTab after removeAdminPhoto failed:', e);
        }
    } catch (err) {
        console.error('[CC] removeAdminPhoto échoué', err);
        showToast("Impossible de supprimer la photo", 'error');
    }
};

/**
 * B3 — Bascule le flag `skipPublish` sur TOUTES les photos pending d'un POI
 * en une seule opération (boutons "Tout cocher" / "Tout décocher" en lot).
 * @param {string} poiId
 * @param {boolean} skipPublish - true = toutes en local, false = toutes à publier
 */
export const bulkSetPhotoSkip = async (poiId, skipPublish) => {
    try {
        const mapId = getActiveMapId();
        const photos = await getPendingAdminPhotos(mapId, poiId);
        if (photos.length === 0) return;

        const updated = photos.map(p => ({ ...p, skipPublish }));
        await setPendingAdminPhotos(mapId, poiId, updated);

        // MAJ diffData en mémoire
        const entries = diffData.pendingPhotos[poiId];
        if (Array.isArray(entries)) {
            const oldPublishable = entries.filter(e => !e.skipPublish).length;
            entries.forEach(e => { e.skipPublish = skipPublish; });
            const newPublishable = entries.filter(e => !e.skipPublish).length;
            diffData.stats.pendingPhotoCount = Math.max(
                0,
                (diffData.stats.pendingPhotoCount || 0) - oldPublishable + newPublishable
            );
        }

        try {
            renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
        } catch (e) {
            console.warn('[CC] renderTab after bulkSetPhotoSkip failed:', e);
        }
    } catch (err) {
        console.error('[CC] bulkSetPhotoSkip échoué', err);
        showToast("Impossible d'appliquer l'action en lot", 'error');
    }
};

export function openEditorForPoi(id) {
    // On n'ouvre PAS le RichEditor sur la map — on le laisse s'ouvrir par-dessus le CC
    // Le CC reste ouvert en dessous (z-index CC=3000, RichEditor=4000)
    eventBus.emit('richEditor:open-for-edit', id);

    // Quand l'éditeur se ferme, on rafraîchit l'onglet Modifications
    window.addEventListener('richEditor:closed', async () => {
        await prepareDiffAndPurge();
        const callbacks = {
            publishChanges,
            toggleDiffDetails,
            processDecision,
            openEditorForPoi,
            togglePhotoSkip,
            removeAdminPhoto,
            bulkSetPhotoSkip,
            resolveConflicts
        };
        renderTab('changes', diffData, callbacks);
    }, { once: true });
}

/**
 * Résout les conflits d'une fiche (18/11/2026, écran « Résoudre » du Centre de
 * contrôle ; principe dans overlay-base.js). Pour chaque champ :
 *  - 'online' : on garde la version en ligne → le champ quitte l'overlay ;
 *  - 'local'  : on garde celle d'ici → le champ reste, et son départ devient la
 *               version en ligne (il apparaît alors en modification normale) ;
 *  - 'final'  : la version finale composée (texte) remplace celle d'ici, même
 *               départ que 'local'.
 * @param {string} poiId
 * @param {Array<{key: string, choice: 'online'|'local'|'final', value?: string}>} choices
 */
/**
 * Ce que « Tout publier » laisse de côté quand des conflits restent :
 *  - fields : Map(poiId → { keys: Set, original }) — champs publiés avec leur
 *    valeur EN LIGNE (position → lat + lng) ;
 *  - circuits : ids des circuits qui passent par un lieu dont la position est
 *    en conflit (leur GPX prendrait la position d'ici).
 */
export function conflictHold(diff) {
    const fields = new Map();
    const heldPositions = new Set();
    for (const p of diff.pois || []) {
        if (!p.conflicts?.length) continue;
        const original = (diff.originalFeatures || []).find(f => getPoiId(f) === p.id) || null;
        const keys = new Set();
        p.conflicts.forEach(c => {
            if (c.key === 'position') { keys.add('lat'); keys.add('lng'); heldPositions.add(String(p.id)); }
            else keys.add(c.key);
        });
        fields.set(p.id, { keys, original });
    }
    const circuits = new Set();
    if (heldPositions.size > 0) {
        for (const c of diff.circuits || []) {
            const full = getAllCircuits().find(x => String(x.id) === String(c.id));
            if ((full?.poiIds || []).some(id => heldPositions.has(String(id)))) circuits.add(String(c.id));
        }
    }
    return { fields, circuits };
}

function buildConflictNote(diff, hold) {
    if (hold.fields.size === 0) return '';
    const label = (k) => (k === 'position' ? 'Position' : k === 'description' ? 'Description' : k);
    const lines = (diff.pois || []).filter(p => p.conflicts?.length)
        .map(p => `• ${p.name} · ${p.conflicts.map(c => label(c.key)).join(', ')}`);
    const n = lines.length;
    let note = `${n} conflit${n > 1 ? 's seront laissés' : ' sera laissé'} de côté :\n${lines.join('\n')}\n`
        + `La version en ligne est gardée pour ${n > 1 ? 'ces champs' : 'ce champ'} ; ta version reste en attente ici.\n\n`;
    if (hold.circuits.size > 0) {
        const names = (diff.circuits || []).filter(c => hold.circuits.has(String(c.id))).map(c => `• ${c.name}`);
        note += `Circuit${names.length > 1 ? 's' : ''} laissé${names.length > 1 ? 's' : ''} de côté (${names.length > 1 ? 'ils passent' : 'il passe'} par une position en conflit) :\n${names.join('\n')}\n\n`;
    }
    return note;
}

export async function resolveConflicts(poiId, choices) {
    const onlineSha = diffData.onlineGeojsonSha;
    const original = (diffData.originalFeatures || []).find(f => getPoiId(f) === poiId);
    const ud = state.userData[poiId];
    if (!onlineSha || !original || !ud || !Array.isArray(choices) || choices.length === 0) return;
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    const mapId = getActiveMapId();
    const stamps = { ...(ud[BASE_KEY] || {}) };
    const toRemove = [];
    const toWrite = {};

    for (const c of choices) {
        const keys = c.key === 'position' ? ['lat', 'lng'] : [c.key];
        if (c.choice === 'online') {
            keys.forEach(k => { toRemove.push(k); delete ud[k]; delete stamps[k]; });
            if (feature && c.key === 'position') {
                feature.geometry.coordinates = [...original.geometry.coordinates];
            } else if (feature) {
                if (original.properties[c.key] === undefined) delete feature.properties[c.key];
                else feature.properties[c.key] = original.properties[c.key];
            }
        } else if (c.choice === 'local' || c.choice === 'final') {
            if (c.choice === 'final') { ud[c.key] = c.value; toWrite[c.key] = c.value; }
            keys.forEach(k => { stamps[k] = onlineSha; });
        }
    }

    if (Object.keys(stamps).length > 0) ud[BASE_KEY] = stamps;
    else delete ud[BASE_KEY];
    try {
        if (toRemove.length > 0) await removePoiDataKeys(mapId, poiId, toRemove);
        if (Object.keys(toWrite).length > 0 || ud[BASE_KEY]) {
            await savePoiData(mapId, poiId, { ...toWrite, ...(ud[BASE_KEY] ? { [BASE_KEY]: ud[BASE_KEY] } : {}) });
        }
    } catch (e) {
        console.error('[CC] résolution du conflit non enregistrée :', poiId, e);
        showToast("Choix non enregistrés, réessaie.", 'error');
    }
    if (Object.keys(ud).length === 0) delete state.userData[poiId];
    if (feature) feature.properties.userData = state.userData[poiId] || {};

    await prepareDiffAndPurge();
    renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip, resolveConflicts });
}

// « Annuler » sur un lieu créé sur cet appareil et jamais publié : le lieu
// n'existe nulle part ailleurs → confirmation, puis retrait complet (lieu,
// ligne du brouillon, photos en attente). Cf. processDecision.
async function cancelUnpublishedCreation(id) {
    const item = diffData.pois.find(p => p.id === id);
    const name = item?.name || 'Ce lieu';
    const ok = await showConfirm(
        "Annuler la création",
        `« ${name} » n'existe que sur cet appareil : l'annuler le supprime définitivement.`,
        "Supprimer le lieu",
        "Garder",
        true
    );
    if (!ok) return;

    const card = document.getElementById(`cc-diff-item-${id}`);
    if (card) card.remove();

    delete adminDraft.pendingPois[id];
    try { await saveDraftAwait(adminDraft); }
    catch (e) { console.warn('[CC] saveDraftAwait failed:', e); }
    try { updateButtonBadge(); } catch (e) { console.warn('[CC] updateButtonBadge failed:', e); }

    try { await clearPendingAdminPhotos(getActiveMapId(), id); }
    catch (e) { console.warn('[CC] clearPendingAdminPhotos failed:', e); }

    // Import dynamique : data.js importe déjà ce module (addToDraft).
    const { removeUnpublishedPoi } = await import('./data.js');
    await removeUnpublishedPoi(id);

    showToast("Lieu supprimé de cet appareil", "info");

    try {
        await prepareDiffAndPurge();
        renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
    } catch (e) {
        console.warn('[CC] prepareDiffData/renderTab after creation cancel failed:', e);
    }
}

// « Annuler » sur un circuit créé sur cet appareil et jamais publié (NOUVEAU) :
// il n'a pas de version publiée à laquelle revenir. Avant le 12/11/2026, le
// bouton ne faisait rien (la ligne disparaissait puis revenait au recalcul du
// diff, cf. vidéo de Stefan) et « Tout publier » l'aurait publié. Désormais :
// confirmation, puis CORBEILLE (récupérable), comme « Supprimer » depuis sa page.
// Une corbeille plutôt qu'une suppression définitive : le circuit n'existe
// nulle part ailleurs.
async function cancelUnpublishedCircuit(id) {
    const item = diffData.circuits.find(c => String(c.id) === String(id));
    const name = item?.name || 'Ce circuit';
    const ok = await showConfirm(
        "Ne pas publier ce circuit",
        `« ${name} » n'a jamais été publié. Il ira dans la Corbeille de Mes circuits : il ne sera pas publié, et vous pourrez le restaurer.`,
        "Mettre à la corbeille",
        "Garder",
        true
    );
    if (!ok) return;

    const card = document.getElementById(`cc-diff-item-${id}`);
    if (card) card.remove();

    // Import dynamique : même point de suppression que la page du circuit.
    const { performCircuitDeletion } = await import('./circuit-actions.js');
    const result = await performCircuitDeletion(id);
    if (result?.success) {
        eventBus.emit('circuit:list-updated');
        showToast("Circuit placé dans la Corbeille — il ne sera pas publié", "info");
    } else {
        showToast(result?.message || "Impossible de retirer ce circuit", "error");
    }

    try {
        await prepareDiffAndPurge();
        renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
    } catch (e) {
        console.warn('[CC] prepareDiffData/renderTab after circuit cancel failed:', e);
    }
}

/**
 * Refuser une modification ou supprimer un sous-ensemble de l'état pending.
 *
 * @param {string} id - POI / circuit ID
 * @param {string} decision - 'refuse' (revert) ou autre (accepter, no-op affichage)
 * @param {string} [scope='poi'] - 'poi' : revert geom + userData, garde les photos
 *                                  pending (sur une CRÉATION jamais publiée : retire
 *                                  le lieu de l'appareil, après confirmation) ;
 *                                  'photos' : supprime UNIQUEMENT les
 *                                  photos pending pour ce POI sans toucher au reste.
 *                                  Pour les circuits, le scope est ignoré
 *                                  (comportement legacy conservé).
 */
export const processDecision = async (id, decision, scope = 'poi') => {
    if (decision !== 'refuse') {
        // Branche "accepter" : griser la ligne, UI mise à jour immédiatement
        showToast("Modification validée pour publication", "success");
        const card = document.getElementById(`cc-diff-item-${id}`);
        if (card) {
            card.style.opacity = "0.5";
            card.style.pointerEvents = "none";
        }
        return;
    }

    // Création jamais publiée (lieu ajouté sur cet appareil) : il n'y a pas de
    // version publiée à laquelle revenir, « Annuler » retire donc le lieu
    // lui-même. Retirer la seule ligne du brouillon le laissait sur l'appareil,
    // et « Tout publier » (qui repart de tous les lieux de l'appareil) le
    // publiait quand même (06/11/2026, Charleroi).
    // Même chose pour un circuit NOUVEAU (jamais publié) : corbeille.
    if (scope === 'circuit' && diffData.circuits.some(c => String(c.id) === String(id) && c.isCreation)) {
        await cancelUnpublishedCircuit(id);
        return;
    }

    if (scope === 'poi' && diffData.pois.some(p => p.id === id && p.isCreation)) {
        await cancelUnpublishedCreation(id);
        return;
    }

    // Feedback UI immédiat — ne jamais dépendre du succès des awaits
    // async qui suivent (IDB / fetch peuvent échouer silencieusement).
    const card = document.getElementById(`cc-diff-item-${id}`);
    if (card) card.remove();

    if (scope === 'photos') {
        // B2 — Suppression isolée des photos pending d'un POI : ne touche
        // pas au userData / geometry. L'admin garde la main sur le contenu
        // texte (voir vue Lieux) tout en pouvant nettoyer le contenu visuel.
        try { await clearPendingAdminPhotos(getActiveMapId(), id); }
        catch (e) { console.warn('[CC] clearPendingAdminPhotos failed:', e); }

        showToast("Photos retirées du brouillon", "info");

        try {
            await prepareDiffAndPurge();
            renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
        } catch (e) {
            console.warn('[CC] prepareDiffData/renderTab after photos refuse failed:', e);
        }
        return;
    }

    if (scope === 'circuit') {
        // « Restaurer » sur une suppression de circuit OFFICIEL : l'intention est
        // persistée (deletedOfficialCircuitIds), il ne suffit donc pas de retirer
        // la carte de l'écran — sans ça la ligne réapparaîtrait au prochain diff.
        // Le circuit lui-même est rechargé depuis l'index distant, qui le liste
        // toujours (rien n'a encore été publié).
        if (isOfficialCircuitDeleted(id)) {
            try { await setOfficialCircuitDeleted(id, false); }
            catch (e) { console.warn('[CC] restauration circuit échec:', id, e); }

            try {
                const r = await fetchRepoFile(GITHUB_PATHS.circuits(getActiveMapId()));
                if (r.ok) {
                    // Filtré : ne jamais « restaurer » depuis une relecture en retard
                    // un circuit dont l'app a déjà supprimé le GPX — il reviendrait
                    // dans la liste avec un fichier en 404.
                    const remoteIndex = withoutServerDeletedCircuits(await r.json());
                    const restored = remoteIndex.find(e => String(e.id) === String(id)) || null;
                    if (restored && !(state.officialCircuits || []).some(c => String(c.id) === String(id))) {
                        setOfficialCircuits([
                            ...(state.officialCircuits || []),
                            { ...restored, isOfficial: true, id: String(restored.id), poiIds: (restored.poiIds || []).map(String) }
                        ]);
                    }
                }
            } catch (e) { console.warn('[CC] rechargement circuit restauré échec:', id, e); }

            showToast("Circuit restauré", "info");
            eventBus.emit('circuit:list-updated');
        } else {
            // « Annuler » sur une MODIFICATION non publiée d'un officiel : revenir à
            // la version publiée. Avant le 13/09/2026, cette branche n'existait pas :
            // le diff était recalculé, l'édition locale restait, la carte revenait.
            // Un circuit absent de l'index (création non publiée) n'est pas touché —
            // l'effacer ferait perdre un travail qui n'existe nulle part ailleurs.
            try {
                const r = await fetchRepoFile(GITHUB_PATHS.circuits(getActiveMapId()));
                const remoteIndex = r.ok ? withoutServerDeletedCircuits(await r.json()) : [];
                const published = remoteIndex.find(e => String(e.id) === String(id)) || null;
                if (published) {
                    const ok = await showConfirm(
                        "Annuler la modification",
                        `« ${published.name} » reprendra sa version publiée. Les modifications faites sur ce poste (étapes, tracé, nom) seront perdues.`,
                        "Annuler la modification",
                        "Garder",
                        true
                    );
                    if (ok) {
                        await revertCircuitToPublished(published);
                        if (String(state.activeCircuitId) === String(id)) eventBus.emit('circuit:clear', false);
                        eventBus.emit('circuit:list-updated');
                        showToast("Modification annulée — version publiée rétablie", "info");
                    }
                }
            } catch (e) { console.warn('[CC] annulation modification circuit échec:', id, e); }
        }

        try {
            await prepareDiffAndPurge();
            renderTab('changes', diffData, { publishChanges, processDecision, openEditorForPoi, togglePhotoSkip, removeAdminPhoto, bulkSetPhotoSkip });
        } catch (e) {
            console.warn('[CC] prepareDiffData/renderTab after circuit refuse failed:', e);
        }
        return;
    }

    // scope === 'poi' (vue Lieux) ou non spécifié
    //
    // Revert en mémoire COMPLET : coordonnées ET userData. Mais (B2) NE TOUCHE
    // PLUS aux photos pending — l'admin doit les supprimer explicitement
    // depuis la vue Photos s'il le souhaite.
    //
    // Problème avant ce fix : Ignorer ne nettoyait que l'IDB et adminDraft.
    // En mémoire, feature.geometry.coordinates restait muté (POI en position
    // déplacée sur la carte) et feature.properties.userData pointait vers un
    // objet orphelin conservant les champs édités.
    // Résultat : carte et panneau Détails montraient l'état "modifié" jusqu'au F5.

    // 1. Restauration des coordonnées originales (si déplacement tracé)
    const draftEntry = adminDraft.pendingPois[id] || {};
    const feature = state.loadedFeatures.find(f => getPoiId(f) === id);
    // Suppression d'une fiche publiée : lue AVANT le nettoyage de l'overlay, qui
    // efface `_deleted` et un éventuel osm_ref saisi mais pas encore publié.
    const wasDeleted = draftEntry.type === 'delete'
        || !!state.userData[id]?._deleted
        || !!feature?.properties?.userData?._deleted;
    const deletedOsmRef = wasDeleted && feature ? getPoiProp(feature, 'osm_ref') : null;
    if (feature && draftEntry.originalLat !== undefined && draftEntry.originalLng !== undefined) {
        feature.geometry.coordinates = [draftEntry.originalLng, draftEntry.originalLat];
    }

    // 2. Nettoyage de userData en mémoire — SAUF les clés personnelles (note,
    //    vu, incontournable, photos de travail, statut du drapeau…), qui ne sont
    //    jamais des modifications publiables : « Annuler » n'a pas à les
    //    toucher. Avant le 14/09/2026, tout l'overlay était effacé, notes
    //    comprises, sans rien envoyer au dépôt privé (9 notes trouvées
    //    présentes sur heripia-travail et absentes du poste).
    if (adminDraft.pendingPois[id]) delete adminDraft.pendingPois[id];

    const personal = {};
    Object.entries(state.userData[id] || {}).forEach(([key, value]) => {
        if (PERSONAL_KEYS.includes(key)) personal[key] = value;
    });
    const keepsPersonal = Object.keys(personal).length > 0;
    const newUserData = { ...state.userData };
    if (keepsPersonal) newUserData[id] = personal;
    else delete newUserData[id];
    setUserData(newUserData);

    // 3. Rebind feature.properties.userData → {} pour couper le lien avec
    //    l'objet orphelin (qui conservait l'ancienne description, lat, lng…)
    if (feature) {
        feature.properties.userData = state.userData[id] || {};
    }

    // 3 bis. Suppression annulée : la fiche sort des lieux masqués et le rejet de
    //    son osm_ref, posé par deletePoi, sort de l'attente (data.js). Sans ça elle
    //    restait invisible, et le rejet partait à la publication suivante.
    if (wasDeleted) {
        try {
            const { restoreDeletedPoi } = await import('./data.js');
            await restoreDeletedPoi(id, { osmRef: deletedOsmRef });
        } catch (e) { console.warn('[CC] restauration de la fiche supprimée échouée:', id, e); }
    }

    showToast(wasDeleted ? "Suppression annulée, fiche restaurée" : "Modification refusée et annulée", "info");

    // 4. Persistance asynchrone — on AWAIT la sauvegarde du draft pour
    //    garantir qu'un F5 immédiat ne ressuscite pas l'entrée. Avant,
    //    saveDraft était fire-and-forget : sous forte charge IDB, la
    //    deletion pouvait se perdre en race avec les écritures suivantes.
    try { await saveDraftAwait(adminDraft); }
    catch (e) { console.warn('[CC] saveDraftAwait failed:', e); }
    try { updateButtonBadge(); } catch (e) { console.warn('[CC] updateButtonBadge failed:', e); }

    // Purge systématique — pas de garde hadUserData. `deletePoiData`
    // est idempotent (no-op si absent) donc ça coûte rien de le tenter
    // toujours, et ça ferme un trou si state.userData[id] était undefined
    // au moment du clic (race possible entre init et action).
    // Remplacement de l'entrée par les seules clés personnelles : suppression
    // puis réécriture (savePoiData fusionne, il ne retirerait pas les clés annulées).
    try {
        await deletePoiData(getActiveMapId(), id);
        if (keepsPersonal) await savePoiData(getActiveMapId(), id, personal);
    }
    catch (e) { console.warn('[CC] réécriture poiUserData après annulation échouée:', id, e); }

    // 5. Re-calcul du diff + re-render complet (pour retomber sur
    //    l'empty state s'il ne reste rien). Isolé pour que l'UI déjà
    //    mise à jour ne soit pas perdue si prepareDiffData plante.
    try {
        await prepareDiffAndPurge();
        renderTab('changes', diffData, { publishChanges });
    } catch (e) {
        console.warn('[CC] prepareDiffData/renderTab after refuse failed:', e);
    }
};


// --- GESTION DE LA PUBLICATION ET SYNCHRONISATION ---

/**
 * Préambule d'alerte du dialogue de publication : liste les champs dont le
 * contenu déjà publié va être VIDÉ ou nettement RACCOURCI (marqués `loss` par le
 * diff engine). Retourne '' quand il n'y a rien à signaler — le dialogue reste
 * alors exactement celui d'avant, pour que l'alerte garde sa valeur de signal.
 * @returns {string}
 */
export function buildPublishWarning() {
    const lignes = [];
    (diffData.pois || []).forEach(p => {
        const pertes = (p.changes || []).filter(c => c.loss);
        if (!pertes.length) return;
        const details = pertes.map(c => c.loss === 'cleared'
            ? `${c.key} (vidé)`
            : `${c.key} (raccourci)`).join(', ');
        lignes.push(`• ${p.name} — ${details}`);
    });
    if (!lignes.length) return '';
    return `⚠️ Cette publication retire du contenu déjà en ligne :\n${lignes.join('\n')}\n\n`
         + `Vérifiez que c'est voulu (une valeur peut revenir en arrière si la fiche a été rouverte sur un état ancien).\n\n`;
}

/**
 * Texte de confirmation → HTML de la fenêtre : noms de fiches échappés, retours à
 * la ligne gardés (showConfirm insère le message tel quel dans un <p>, où les
 * retours à la ligne s'effaçaient : conflits, pertes de contenu et rejets en un
 * seul bloc, constaté par Stefan le 18/11/2026).
 * @param {string} text
 */
export function confirmHtml(text) {
    return escapeXml(String(text ?? '')).replace(/\n/g, '<br>');
}

async function publishChanges() {
    const token = getStoredToken();
    if (!token) {
        showToast("Token manquant. Vérifiez la configuration.", "error");
        return;
    }

    // Conflits à la publication : publier le reste, laisser les conflits de côté
    // (18/11/2026, demande de Stefan ; avant, « Tout publier » était bloqué). Les
    // champs en conflit partent avec leur valeur EN LIGNE (rien n'écrase l'autre
    // appareil), la version d'ici reste en attente ; les circuits qui passent par
    // un lieu dont la POSITION est en conflit attendent aussi.
    const hold = conflictHold(diffData);
    const conflictNote = buildConflictNote(diffData, hold);

    // MODÈLE C : « Tout publier » fonctionne sur une destination brouillon (status:draft)
    // comme sur une publiée — son entrée + ses fichiers existent déjà sur GitHub
    // (registerDraftDestinationOnGitHub à la création) → le {id}.geojson poussé n'est
    // jamais orphelin. L'ancien garde « brouillon local » (Option A) est retiré.

    // Rejets de candidats en attente (02/11/2026) : ils partent avec cette publication.
    const rejectedToSend = pendingRejectedCount();
    const rejectedNote = rejectedToSend > 0
        ? `${rejectedToSend} rejet${rejectedToSend > 1 ? 's' : ''} de candidats ${rejectedToSend > 1 ? 'seront aussi publiés' : 'sera aussi publié'} (Nettoyage → Lieux rejetés).\n\n`
        : '';

    // Garde-fou perte de contenu : le diff affiche fidèlement les champs modifiés,
    // mais un champ vidé ou raccourci par mégarde (état local périmé, saisie
    // écrasée) y ressemble à une correction voulue — perte constatée le 26/07 sur
    // « Mosquée de Midoun ». On les REMONTE ici, au seul moment où l'admin décide,
    // en les nommant. Pas de blocage : l'effacement peut être volontaire.
    const ok = await showConfirm(
        "Publication GitHub",
        confirmHtml(conflictNote + buildPublishWarning() + rejectedNote + "Publier toutes les modifications sur GitHub ?\n\nCette action rendra visibles toutes vos modifications pour tous les utilisateurs."),
        "Publier",
        "Annuler"
    );
    if (!ok) return;

    const btn = document.getElementById('btn-cc-publish');
    // Affiche l'étape en cours dans le bouton (spinner + libellé court). Permet
    // à l'admin de voir où en est la publication sur un gros lot (photos
    // séquentielles + circuits) au lieu d'un « Envoi... » statique.
    const setBtnLabel = (label) => {
        if (!btn) return;
        btn.innerHTML = `<i data-lucide="loader-2" class="spin"></i> ${label}`;
        createIcons({ icons: appIcons, root: btn });
    };
    if (btn) {
        btn.disabled = true;
        setBtnLabel('Envoi…');
    }

    try {
        const mapId = getActiveMapId();

        // ─── 0. LA CARTE CHARGÉE EST-ELLE LA VERSION EN LIGNE ? ───
        // Le geojson est réécrit EN ENTIER depuis l'état en mémoire : parti d'une
        // copie plus ancienne, il effacerait la publication précédente (Beffroi
        // de Charleroi, 10/11/2026). Vérifié AVANT tout envoi, photos comprises.
        setBtnLabel('Vérification…');
        const onlineGeojsonSha = await assertGeojsonBaseCurrent(mapId);

        // ─── 1. UPLOAD DES PHOTOS PENDING (blobs locaux → GitHub) ───
        // Doit précéder la génération du geojson pour que les URLs fraîches
        // soient injectées dans userData.photos et sérialisées dans le geojson.
        //
        // Chantier 2 : filtrage par flag `skipPublish`
        //   — skipPublish=true : photo gardée locale (jamais poussée), reste
        //     dans pendingAdminPhotos pour rester visible dans la grille CC.
        //   — skipPublish=false : photo uploadée puis retirée de pendingAdminPhotos.
        let uploadedPhotoCount = 0;
        let failedPhotoCount   = 0;
        let keptLocalCount     = 0;

        const pendingMap = diffData.pendingPhotos || {};
        const pendingPoiIds = Object.keys(pendingMap);
        // Total des photos publiables (déjà calculé par le diff engine) — sert
        // de dénominateur à la progression « Photos N/M ».
        const totalPhotosToPublish = diffData.stats?.pendingPhotoCount || 0;

        if (pendingPoiIds.length > 0) {
            for (const poiId of pendingPoiIds) {
                const pending = await getPendingAdminPhotos(mapId, poiId);
                if (pending.length === 0) continue;

                // Sépare les photos à publier des photos gardées en local
                const toPublish = pending.filter(p => !p.skipPublish);
                const toKeep    = pending.filter(p =>  p.skipPublish);
                keptLocalCount += toKeep.length;

                const newUrls    = [];
                const successIds = [];
                // Séquentiel : évite les conflits de commit parallèles sur main.
                for (const item of toPublish) {
                    if (totalPhotosToPublish > 0) {
                        // Numéro courant padé (espace chiffre U+2007) à la largeur du
                        // total → le libellé ne s'élargit pas au fil du compteur.
                        const cur = String(uploadedPhotoCount + failedPhotoCount + 1)
                            .padStart(String(totalPhotosToPublish).length, ' ');
                        setBtnLabel(`Photos ${cur}/${totalPhotosToPublish}`);
                    }
                    try {
                        const file = new File([item.blob], 'photo.jpg', { type: 'image/jpeg' });
                        const url = await uploadPhotoForPoi(file, poiId, mapId);
                        newUrls.push(url);
                        successIds.push(item.id);
                        uploadedPhotoCount++;
                    } catch (err) {
                        console.error('[CC] Upload photo échoué pour', poiId, err);
                        failedPhotoCount++;
                    }
                }

                if (newUrls.length > 0) {
                    // Fusion avec la liste COURANTE de la fiche, photos déjà
                    // publiées en tête. Lue par getPoiProp : l'overlay
                    // userData.photos s'il existe (l'admin a retiré ou réordonné
                    // des photos), sinon les photos publiées (properties.photos).
                    // Avant le 10/11/2026 on ne lisait que l'overlay : une photo
                    // ajoutée par la modale d'import (qui ne pose que la photo en
                    // attente) à une fiche déjà illustrée REMPLAÇAIT la photo en
                    // ligne (« Kiosque du parc Reine Astrid », Charleroi).
                    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
                    const existingUrls = (feature
                        ? getPoiProp(feature, 'photos')
                        : state.userData[poiId]?.photos) || [];
                    const mergedUrls   = [...existingUrls, ...newUrls.filter(u => !existingUrls.includes(u))];

                    const newUserData = { ...state.userData };
                    if (!newUserData[poiId]) newUserData[poiId] = {};
                    newUserData[poiId].photos = mergedUrls;
                    setUserData(newUserData);

                    // Sync indispensable : generateMasterGeoJSONData lit
                    // feature.properties.userData (pas state.userData directement).
                    // Sans ce rebind, les URLs fraîches restent invisibles du geojson
                    // publié bien que uploadées avec succès sur GitHub.
                    if (feature) feature.properties.userData = newUserData[poiId];
                    // Persistance dans le store par destination (seul domicile depuis
                    // le 14/09/2026 ; avant : la copie globale appState `userData`).
                    await savePoiData(mapId, poiId, { photos: mergedUrls });
                }

                // Photos restantes dans pendingAdminPhotos :
                //   — Celles marquées skipPublish (jamais tentées, conservées).
                //   — Celles dont l'upload a échoué (retentées au prochain Publier).
                const successSet = new Set(successIds);
                const failedPublish = toPublish.filter(p => !successSet.has(p.id));
                const remaining = [...toKeep, ...failedPublish];
                await setPendingAdminPhotos(mapId, poiId, remaining);
            }
        }

        // ─── 2. GÉNÉRATION + UPLOAD DU GEOJSON ───
        setBtnLabel('Géojson…');
        // Collect IDs to delete
        const idsToDelete = Object.keys(adminDraft.pendingPois).filter(id => adminDraft.pendingPois[id].type === 'delete');

        // Cible PUBLIÉE → on exclut les candidats Scout non curés (pas de fuite vers
        // la source publique) ; cible BROUILLON (status:draft, admin-only) → on les
        // garde (ils s'y curent ensuite). Cible inconnue → exclusion (sûr).
        const activeDest = state.destinations?.maps?.[mapId];
        const keepCandidates = !!activeDest && !isDestinationPublished(activeDest);
        const geojson = generateMasterGeoJSONData(idsToDelete, { keepCandidates, hold: hold.fields });
        if (!geojson) throw new Error("Erreur données GeoJSON");
        const filename = `${mapId}.geojson`;
        const blob = new Blob([JSON.stringify(geojson, null, 2)], { type: 'application/geo+json' });
        const file = new File([blob], filename, { type: 'application/geo+json' });

        // Build a descriptive commit message from the diff stats
        const stats = diffData.stats || {};
        const msgParts = [`feat(map): Publication ${mapId}`];
        if (stats.poisModified > 0) msgParts.push(`${stats.poisModified} POI(s)`);
        const totalPhotos = (stats.photosAdded || 0) + uploadedPhotoCount;
        if (totalPhotos > 0) msgParts.push(`${totalPhotos} photo(s)`);
        if (rejectedToSend > 0) msgParts.push(`${rejectedToSend} rejet(s)`);
        const commitMessage = msgParts.join(' — ');

        await uploadGeojsonGuarded(file, token, mapId, commitMessage, onlineGeojsonSha);

        // La carte ne cite plus ces photos : leurs fichiers peuvent partir. Un
        // échec ne bloque rien, ils seront retentés à la prochaine publication.
        try {
            const { failed } = await deleteRemovedPhotoFiles(mapId, token, geojson);
            if (failed > 0) showToast(`${failed} fichier(s) de photo retirée non supprimé(s), nouvel essai à la prochaine publication`, "warning", 5000);
        } catch (err) {
            console.warn('[Admin] Suppression des photos retirées :', err);
        }

        // Publication du statut "vérifié" (testedCircuits) si changements détectés.
        // Fichier public lu par tous les users au boot pour afficher le bouclier vert.
        if (diffData.testedChanges && diffData.testedChanges.hasChanges) {
            setBtnLabel('Statut vérifié…');
            try {
                const testedPayload = diffData.testedChanges.snapshot || {};
                const testedBlob = new Blob([JSON.stringify(testedPayload, null, 2)], { type: 'application/json' });
                const testedFile = new File([testedBlob], `tested_${mapId}.json`, { type: 'application/json' });

                const addCount = diffData.testedChanges.additions.length;
                const rmCount  = diffData.testedChanges.removals.length;
                const testedMsg = `feat(verified): ${addCount} ajout(s), ${rmCount} retrait(s) sur ${mapId}`;

                await uploadFileToGitHub(testedFile, token, GITHUB_OWNER, GITHUB_REPO, GITHUB_PATHS.tested(mapId), testedMsg);
            } catch (err) {
                console.warn('[Admin] Échec publication tested.json:', err);
                showToast("Statut vérifié non publié (géojson OK)", "warning", 5000);
            }
        }

        // Rejets de candidats en attente (02/11/2026) : le fichier entier en UN commit,
        // au lieu d'un commit par rejet. Échec → ils restent en attente, repartiront
        // au prochain « Tout publier » (le geojson, lui, est déjà publié).
        if (pendingRejectedCount() > 0) {
            setBtnLabel('Rejets…');
            try {
                await pushRejected(mapId);
            } catch (err) {
                console.warn('[Admin] Échec publication des rejets :', err);
                showToast("Rejets non publiés, gardés pour la prochaine fois (géojson OK)", "warning", 5000);
            }
        }

        // ─── PUBLICATION DES CIRCUITS (nouveaux / modifiés / supprimés) ───
        // Vraie solution (21/05/2026, cf. project_circuit_publish_chantier) :
        // « Tout publier » ne publiait historiquement AUCUN circuit nouveau/modifié
        // (seulement les suppressions) — le bouton manuel « Upload fichier » était
        // le contournement. Ici on commit le GPX ET on met à jour l'index
        // circuits/<map>.json directement → cohérence immédiate (plus de
        // transitoire ~40s où le CC re-flague le circuit).
        //
        // ⚠️ Ce bloc est le SEUL écrivain de l'index côté publication : il n'y a
        // plus de filet automatique derrière. Le commentaire précédent annonçait
        // que l'Action `update-circuits.yml` reconfirmait l'index — c'était FAUX
        // depuis le 25/05/2026 (son push sur `main` protégée était rejeté à tous
        // les coups), et le workflow a été retiré le 05/09/2026. Le seul repli
        // est manuel : `npm run update-circuits` en local, puis commit.
        const circuitChanges = (diffData.circuits || []).filter(c => !hold.circuits.has(String(c.id)));
        if (circuitChanges.length > 0) {
            try {
                let circuitProgress = 0;
                // Index distant courant (base pour upsert / suppression).
                let index = [];
                try {
                    const r = await fetchRepoFile(GITHUB_PATHS.circuits(mapId));
                    if (r.ok) index = await r.json();
                } catch (_) { /* index vide si fetch échoue */ }
                if (!Array.isArray(index)) index = [];
                // Cet index est RÉÉCRIT plus bas : si la relecture est en retard,
                // republier tel quel RESSUSCITERAIT un circuit déjà supprimé
                // (son GPX, lui, est bien parti → entrée orpheline, 404 visiteur).
                index = withoutServerDeletedCircuits(index);

                // Même source que le diff (une entrée par id) : ce qui a été
                // affiché « MAJ » est exactement ce qui est publié.
                const allLocal = getAllCircuits();
                let indexDirty = false;
                // Ids d'officiels réellement retirés de l'index : leur intention
                // de suppression persistée n'a plus lieu d'être une fois publiée.
                const publishedDeletions = [];
                // Badges « Vérifié » que la modification publiée rend caducs
                // (étapes ajoutées ou réordonnées — règle dans tested-sync.js).
                const testedSteps = await getTestedSteps(mapId);
                const unverified = [];
                // Circuits « Fait » modifiés (30/12/2026) : même chemin → les lieux
                // ajoutés sont vus ; autre chemin → le circuit redevient à marcher.
                const stillWalked = [];
                const toWalkAgain = [];
                // Circuits non publiés : leur nom (= leur fichier GPX) est déjà pris.
                const blockedByName = [];
                // Circuits non publiés : l'admin a préféré ne pas les cacher aux visiteurs.
                const keptPending = [];
                let openCircuitPublished = false;

                for (const c of circuitChanges) {
                    circuitProgress++;
                    setBtnLabel(`Circuits ${circuitProgress}/${circuitChanges.length}`);
                    const isDeletion = c.isDeletion
                        || (c.changes && c.changes.some(ch => ch.key === 'STATUT' && ch.new === 'SUPPRESSION'));

                    if (isDeletion) {
                        const entry = index.find(e => String(e.id) === String(c.id));
                        if (entry?.file) {
                            try { await deleteFileFromGitHub(token, GITHUB_OWNER, GITHUB_REPO, `public/circuits/${entry.file}`, `feat(circuit): Suppression "${c.name}"`); }
                            catch (e) { console.warn('[CC] suppression GPX échec:', c.name, e); }
                        }
                        // `indexDirty` seulement si l'entrée était VRAIMENT là.
                        // Sinon (circuit déjà retiré de l'index — suppression faite
                        // depuis l'onglet Nettoyage, ou diff calculé sur une
                        // relecture en retard) on réécrivait un index identique :
                        // commit vide + run CI pour rien, à chaque publication
                        // (4 observés le 04/09/2026).
                        const before = index.length;
                        index = index.filter(e => String(e.id) !== String(c.id));
                        if (index.length !== before) indexDirty = true;
                        publishedDeletions.push(String(c.id));
                        continue;
                    }

                    // Création / modification : nécessite un tracé. Celui du circuit en
                    // mémoire ; pour un officiel jamais ouvert sur ce poste dont seules
                    // les étapes ont vieilli (fiches corrigées), celui du GPX publié.
                    const local = allLocal.find(x => String(x.id) === String(c.id));
                    if (!local) continue;
                    const oldEntry = index.find(e => String(e.id) === String(local.id));
                    const isNew = !oldEntry;
                    const track = (local.realTrack && local.realTrack.length > 0)
                        ? local.realTrack
                        : (oldEntry ? await publishedTrackFor(oldEntry) : null);
                    if (!track || track.length === 0) continue;

                    const features = (local.poiIds || [])
                        .map(pid => state.loadedFeatures.find(f => getPoiId(f) === pid))
                        .filter(Boolean);

                    // Nom automatique dont une extrémité a été renommée : le diff
                    // propose le nouveau (« Nom » dans la liste) ; on le prend si le
                    // circuit porte encore le nom que le diff a jugé (`renameFrom`,
                    // depuis le 19/12/2026 ; avant, le nom publié seulement).
                    const judged = c.renameFrom !== undefined ? c.renameFrom : oldEntry?.name;
                    const name = (c.renameTo && judged !== undefined && local.name === judged) ? c.renameTo : local.name;

                    // Nom = fichier GPX : refusé s'il est déjà pris par un autre circuit
                    // (index publié ou circuit local), casse et accents ignorés. Sans ce
                    // contrôle, le second écrasait le GPX du premier (12/11/2026, boucles
                    // de Rym Beach). Le circuit reste en attente, le reste est publié.
                    const newFile = `${mapId}/${name}.gpx`;
                    const clash = index.find(e => String(e.id) !== String(local.id)
                            && normalizeCircuitName(e.file) === normalizeCircuitName(newFile))
                        || findCircuitWithSameName(name, allLocal, local.id);
                    if (clash) {
                        blockedByName.push(name);
                        continue;
                    }
                    const cid = String(local.id);
                    const isTested = state.testedCircuits?.[cid] === true;
                    const isDone = state.officialCircuitsStatus?.[cid] === true;
                    if (!isNew && (isTested || isDone)) {
                        const walked = testedSteps[cid] || oldEntry.poiIds || [];
                        if (stepsInvalidateVerified(walked, local.poiIds)) {
                            // Lu AVANT l'envoi du nouveau GPX, qui le remplace.
                            if (staysOnPath(await publishedTrackFor(oldEntry), track)) {
                                const before = new Set(walked.map(String));
                                stillWalked.push({
                                    id: cid, isTested, isDone, poiIds: local.poiIds,
                                    added: local.poiIds.filter(p => !before.has(String(p))),
                                });
                            } else {
                                // Destination qui ne montre que ses circuits testés : sans
                                // son badge, celui-ci disparaît chez les visiteurs. Demandé
                                // avant tout envoi ; refusé, il reste en attente.
                                if (isTested && showsTestedCircuitsOnly() && !(await showConfirm(
                                    'Circuit à remarcher',
                                    `« ${escapeXml(name)} » passe maintenant ailleurs : il perdra « Vérifié » et les visiteurs ne le verront plus, jusqu'à ce que vous le marquiez de nouveau « fait ».`,
                                    'Publier quand même',
                                    'Garder en attente'
                                ))) {
                                    keptPending.push(name);
                                    continue;
                                }
                                if (isTested) unverified.push(cid);
                                if (isDone) toWalkAgain.push({ id: cid, name });
                            }
                        }
                    }

                    // 1. Commit du GPX (nom de fichier = nom du circuit).
                    const gpxStr = generateGPXString(features, local.id, name, local.description || '', track);
                    const gpxFile = new File([gpxStr], `${name}.gpx`, { type: 'application/gpx+xml' });
                    const gpxPath = `public/circuits/${mapId}/${name}.gpx`;
                    await uploadFileToGitHub(gpxFile, token, GITHUB_OWNER, GITHUB_REPO, gpxPath, `feat(circuit): ${isNew ? 'Ajout' : 'MAJ'} "${name}"`);
                    // Ce tracé et ces étapes SONT désormais les publiés : on se fie à
                    // notre écriture plutôt qu'à une relecture du GPX (en retard de
                    // quelques secondes).
                    rememberPublishedTrack(local.id, track);
                    rememberPublishedSteps(local.id, gpxStepsOf(features));

                    // 2. Renommage → supprimer l'ancien fichier GPX (sinon doublon dans l'index régénéré).
                    //    SAUF s'il sert encore à un autre circuit de l'index : le 12/11/2026,
                    //    renommer une boucle de Rym Beach a supprimé le GPX de l'autre.
                    const oldFileStillUsed = !!oldEntry?.file && index.some(e =>
                        String(e.id) !== String(local.id)
                        && normalizeCircuitName(e.file) === normalizeCircuitName(oldEntry.file));
                    if (oldEntry?.file && oldEntry.file !== newFile && !oldFileStillUsed) {
                        try { await deleteFileFromGitHub(token, GITHUB_OWNER, GITHUB_REPO, `public/circuits/${oldEntry.file}`, `feat(circuit): renommage — retrait ancien fichier`); }
                        catch (e) { console.warn('[CC] suppression ancien GPX échec:', oldEntry.file, e); }
                    }

                    // 3. Upsert de l'entrée d'index (préserve `transport` existant).
                    const newEntry = buildCircuitIndexEntry({ ...local, name, realTrack: track }, features, mapId);
                    if (oldEntry?.transport) newEntry.transport = oldEntry.transport;
                    const i = index.findIndex(e => String(e.id) === String(local.id));
                    if (i > -1) index[i] = newEntry; else index.push(newEntry);
                    indexDirty = true;
                    if (String(local.id) === String(state.activeCircuitId)) openCircuitPublished = true;

                    // Nouveau nom publié : le circuit le porte aussi sur ce poste (sinon
                    // sa copie locale, qui prime, ressortirait avec l'ancien nom).
                    if (name !== local.name) {
                        try { await renameCircuitCopies(local.id, name, newFile); }
                        catch (e) { console.warn('[CC] renommage local échec:', local.id, e); }
                    }
                }

                if (blockedByName.length > 0) {
                    const liste = blockedByName.map(n => `« ${n} »`).join(', ');
                    showToast(`Non publié${blockedByName.length > 1 ? 's' : ''} : ${liste} — un autre circuit porte déjà ce nom. Renommez-le, puis republiez.`, 'warning', 10000);
                }

                if (keptPending.length > 0) {
                    showToast(`Resté en attente : ${keptPending.map(n => `« ${n} »`).join(', ')}. La version en ligne ne change pas.`, 'info', 8000);
                }

                // 4. Commit de l'index mis à jour (cohérence immédiate).
                if (indexDirty) {
                    const idxFile = new File([JSON.stringify(index, null, 2)], `${mapId}.json`, { type: 'application/json' });
                    await uploadFileToGitHub(idxFile, token, GITHUB_OWNER, GITHUB_REPO, GITHUB_PATHS.circuits(mapId), `feat(circuit): MAJ index ${mapId}`);
                }

                // 4 bis. Circuit publié ≠ circuit marché : « Vérifié » et « Fait »
                //    tombent ensemble (les lieux déjà vus restent vus), et le retrait part en ligne tout de suite, comme un ajout.
                //    APRÈS le commit de l'index : si la publication échoue, le
                //    badge reste (le circuit en ligne est toujours celui marché).
                if (unverified.length > 0) {
                    for (const cid of unverified) {
                        setTestedCircuit(cid, false);
                        await rememberTestedSteps(mapId, cid, null);
                    }
                    await saveAppState(`tested_circuits_${mapId}`, state.testedCircuits);
                    await pushTestedToGitHub();
                }
                if (toWalkAgain.length > 0 || stillWalked.length > 0) {
                    // Import à la demande : circuit.js tire toute l'interface.
                    const { setCircuitVisitedState, markCircuitPlacesSeen } = await import('./circuit.js');
                    for (const { id } of toWalkAgain) {
                        await setCircuitVisitedState(id, false, { keepPlaces: true, publishTested: false });
                    }
                    for (const w of stillWalked) {
                        if (w.isTested) await rememberTestedSteps(mapId, w.id, w.poiIds);
                        if (w.isDone) await markCircuitPlacesSeen(w.id, w.added);
                    }
                    if (toWalkAgain.length > 0) {
                        const noms = toWalkAgain.map(w => `« ${w.name} »`).join(', ');
                        showToast(`Le tracé passe ailleurs, à remarcher : ${noms}. Les lieux déjà vus restent vus.`, 'info', 10000);
                    }
                }

                // 5. L'index publié ne liste plus ces circuits : l'intention de
                //    suppression a été honorée, on purge la liste persistée.
                //    APRÈS le commit de l'index seulement — en cas d'échec plus
                //    haut, l'intention doit survivre pour être rejouée.
                if (publishedDeletions.length > 0) {
                    for (const deletedId of publishedDeletions) {
                        try { await setOfficialCircuitDeleted(deletedId, false); }
                        catch (e) { console.warn('[CC] purge intention suppression échec:', deletedId, e); }
                        // Copie locale + brouillon lié : purgés seulement une fois la
                        // suppression PUBLIÉE (avant, « Restaurer » doit rester
                        // possible). Sinon la copie d'un officiel déjà édité revient au
                        // F5 en « NOUVEAU » et serait republiée.
                        try { await forgetDeletedCircuit(deletedId); }
                        catch (e) { console.warn('[CC] purge copie locale échec:', deletedId, e); }
                    }
                }

                // 6. La liste « Mes Circuits » se redessine sur ce qui vient d'être
                //    publié (nom automatique mis à jour, circuit retiré). Oublié
                //    jusqu'au 17/11/2026 : le circuit Kharroubi gardait son ancien
                //    nom dans la liste alors que la mémoire portait déjà le nouveau.
                if (indexDirty) eventBus.emit('circuit:list-updated');
                // Le circuit ouvert est en ligne : ses calques GPX de comparaison partent.
                if (openCircuitPublished) eventBus.emit('circuit:editing-ended');
            } catch (err) {
                console.warn('[CC] Publication circuits échouée (POI/photos OK):', err);
                showToast("Circuits non publiés (le reste OK) — réessayez", "warning", 5000);
            }
        }

        // Toast adapté au contexte : mentionne les photos gardées en local si
        // l'admin a décoché des vignettes (flag skipPublish).
        const toastParts = ["Publication réussie !"];
        if (uploadedPhotoCount > 0) toastParts.push(`${uploadedPhotoCount} photo(s) publiée(s)`);
        if (keptLocalCount   > 0) toastParts.push(`${keptLocalCount} gardée(s) en local`);
        if (failedPhotoCount > 0) toastParts.push(`${failedPhotoCount} échec(s) d'upload`);
        const toastMsg  = toastParts.length > 1 ? toastParts.join(' · ') : toastParts[0];
        const toastKind = failedPhotoCount > 0 ? 'warning' : 'success';
        showToast(toastMsg, toastKind, failedPhotoCount > 0 ? 6000 : 3500);

        setBtnLabel('Nettoyage…');
        adminDraft = { pendingPois: {}, pendingCircuits: {} };
        // AWAIT : même raison que Ignorer — garantir que le draft vide est
        // persisté avant tout F5 éventuel.
        await saveDraftAwait(adminDraft);
        updateButtonBadge();

        // ─── ALIGNEMENT DE L'ÉTAT MÉMOIRE SUR CE QUI VIENT D'ÊTRE PUBLIÉ ───
        //
        // Ce qui est publié devient le PATRIMOINE : on aplatit l'overlay dans
        // feature.properties, puis on le retire. Sans cet alignement, deux vues
        // de la même donnée divergeaient après publication :
        //   — la fiche lit `feature.properties.userData` (conservé) → valeurs neuves
        //   — le RichEditor lit `state.userData[id]` (vidé)         → valeurs d'AVANT
        // L'admin rouvrait donc la fiche sur du périmé, corrigeait un champ, et
        // son enregistrement republiait l'ancien contenu par-dessus le neuf.
        // Deux pertes constatées le 26/07 (Mosquée de Midoun, Marabout Bouziri).
        //
        // Deux garde-fous :
        //   — les clés PERSO ne sont jamais publiées (purgées du geojson par
        //     generateMasterGeoJSONData) → elles RESTENT en overlay, sinon publier
        //     effacerait le « visité » et les notes de l'utilisateur.
        //   — les SUPPRESSIONS ne sont pas aplaties : c'est `userData._deleted` qui
        //     exclut le POI du geojson ; le fondre dans properties le ferait
        //     réapparaître à la publication suivante.
        const newUserData = { ...state.userData };
        const poisToDeleteFromIdb = [];
        const poisToTrimInIdb = []; // { id, keys } : clés publiées, retirées du store
        diffData.pois.forEach(p => {
            const overlay = newUserData[p.id];
            if (!overlay) return;
            const feature = state.loadedFeatures.find(f => getPoiId(f) === p.id);

            if (p.isDeletion) {
                delete newUserData[p.id];
                poisToDeleteFromIdb.push(p.id);
                return;
            }

            // Champs en conflit laissés de côté : ils RESTENT en attente, avec leur
            // estampille (le conflit réapparaît à la réouverture).
            const held = hold.fields.get(p.id)?.keys || new Set();
            const personal = {};
            Object.entries(overlay).forEach(([key, value]) => {
                if (PERSONAL_KEYS.includes(key) || held.has(key)) personal[key] = value;
                else if (key === BASE_KEY) return; // estampilles : retirées avec les champs publiés
                else if (feature) feature.properties[key] = value;
            });
            if (held.size > 0 && overlay[BASE_KEY]) {
                const stamps = Object.fromEntries(Object.entries(overlay[BASE_KEY]).filter(([k]) => held.has(k)));
                if (Object.keys(stamps).length > 0) personal[BASE_KEY] = stamps;
            }

            if (Object.keys(personal).length > 0) {
                newUserData[p.id] = personal;
                const published = Object.keys(overlay).filter(k => !PERSONAL_KEYS.includes(k) && !held.has(k) && k !== BASE_KEY);
                if (personal[BASE_KEY] === undefined && overlay[BASE_KEY]) published.push(BASE_KEY);
                if (published.length > 0) poisToTrimInIdb.push({ id: p.id, keys: published });
            } else {
                delete newUserData[p.id];
                poisToDeleteFromIdb.push(p.id);
            }

            // Rebind : fiche et éditeur doivent lire le même overlay.
            if (feature) {
                if (newUserData[p.id]) feature.properties.userData = newUserData[p.id];
                else delete feature.properties.userData;
            }
        });
        setUserData(newUserData);

        // Supprime les entrées du store IDB `poiUserData` : sans ça,
        // getAllPoiDataForMap repeuplerait state.userData au prochain F5
        // et le diff engine signalerait à nouveau les modifications déjà publiées.
        const cleanupMapId = getActiveMapId();
        // Lieux qui gardent des clés PERSO : on retire du store les seules clés
        // publiées (savePoiData fusionnerait et les laisserait en base — c'est ce
        // qui remettait des centaines de lieux « en attente », cf. v3.7.396).
        // Avant le 14/09/2026, l'overlay réduit n'était écrit que dans la copie
        // globale appState `userData`, désormais abandonnée.
        for (const { id: poiId, keys } of poisToTrimInIdb) {
            try {
                await removePoiDataKeys(cleanupMapId, poiId, keys);
            } catch (e) {
                console.warn('[CC] removePoiDataKeys failed:', poiId, e);
            }
        }
        for (const poiId of poisToDeleteFromIdb) {
            try {
                await deletePoiData(cleanupMapId, poiId);
            } catch (e) {
                console.warn('[CC] deletePoiData failed:', poiId, e);
            }
        }

        // GRADUATION des POIs CUSTOM publiés (fix curation Scout) : un POI capturé/créé
        // en local, une fois publié, vit désormais dans le geojson de BASE (GitHub).
        // S'il restait dans customPois_{id}, sa version locale ÉCRASERAIT la version
        // GitHub à la fusion (« custom gagne », data.js) ET reconcileLocalChanges le
        // re-marquerait 'creation' à chaque boot → badge fantôme permanent. On le sort
        // donc de customFeatures + customPois_{id}. Les candidats NON curés ne sont pas
        // dans diffData.pois (exclus du diff) → ils restent locaux, intacts.
        // (Les ids viennent d'être poussés avec succès → garantis présents sur GitHub ;
        // seul un transitoire de déploiement Pages ~1-2 min peut différer leur réaffichage.)
        const publishedIds = new Set((diffData.pois || []).map(p => String(p.id)));
        const customBefore = (state.customFeatures || []).length;
        if (customBefore > 0 && publishedIds.size > 0) {
            const remainingCustom = state.customFeatures.filter(f => !publishedIds.has(String(getPoiId(f))));
            if (remainingCustom.length !== customBefore) {
                setCustomFeatures(remainingCustom);
                await saveAppState(`customPois_${cleanupMapId}`, remainingCustom);
            }
        }

        // Invalide le cache SW pour .geojson et circuits.json — sinon au prochain
        // F5 la session principale pourrait servir une version stale via NetworkFirst
        // (fallback cache si la réponse réseau traîne) et l'admin ne verrait pas
        // immédiatement ses propres modifs fraîchement publiées.
        try {
            if ('caches' in window) {
                const names = await caches.keys();
                await Promise.all(
                    names
                        .filter(n => n === 'geojson-data' || n === 'app-data')
                        .map(n => caches.delete(n))
                );
            }
        } catch (e) {
            console.warn('[CC] Purge SW cache failed:', e);
        }

        // Le CC utilise son propre shell custom .admin-cc-overlay (refonte PR 3),
        // pas la modale legacy ni V2 → closeModal() de modal.js était un no-op
        // (bug : le CC restait ouvert après publication réussie). closeCCModal
        // est la fermeture dédiée (révoque les blob URLs, retire le DOM, etc.).
        closeCCModal();

    } catch (e) {
        console.error(e);
        if (e instanceof StaleBaseError) showAlert("Publication refusée", e.message);
        else showToast("Erreur: " + e.message, "error");
        if (btn) {
            btn.disabled = false;
            btn.innerHTML = `<i data-lucide="rocket"></i> TOUT PUBLIER`;
            createIcons({ icons: appIcons, root: btn });
        }
    }
}



// --- EXPORTS POUR COMPATIBILITÉ ET TESTS ---

export { publishChanges };

export function getAdminDraft() {
    return adminDraft;
}

export function addToDraft(type, id, details) {
    if (type === 'poi') {
        adminDraft.pendingPois[id] = {
            ...(adminDraft.pendingPois[id] || {}),
            timestamp: Date.now(),
            ...details
        };
    }
    if (type === 'circuit') adminDraft.pendingCircuits[id] = { timestamp: Date.now() };

    saveDraft(adminDraft);
    updateButtonBadge();
}

/**
 * Cherche si une migration est déjà enregistrée pour un ancien ID
 */
export function getMigrationId(oldId) {
    if (!oldId) return null;
    const entries = Object.entries(adminDraft.pendingPois);
    const found = entries.find(([newId, data]) => data.type === 'migration' && data.oldId === oldId);
    return found ? found[0] : null;
}
