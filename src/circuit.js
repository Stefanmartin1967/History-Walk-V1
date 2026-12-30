import { state, MAX_CIRCUIT_POINTS, addPoiToCurrentCircuit, resetCurrentCircuit, setTestedCircuits, setActiveCircuitId, setTestedCircuit, setOfficialCircuitStatus, setOfficialCircuitsStatusUpdatedAt, setCustomDraftName, setCurrentFeatureId, setCurrentCircuitIndex, setCurrentCircuit, setEditingMode, setCircuitCreationMode, getActiveMapId} from './state.js';
import { fetchWithTimeout } from './net.js';
import { onNetworkBack } from './network-status.js';
import { keepCircuitPhotosOffline } from './circuit-photos-offline.js';
import { DOM } from './ui-dom.js';
import { openDetailsPanel, collectPoiPhotoUrls } from './ui-details.js';
import { switchSidebarTab } from './ui-sidebar.js';
import { getPoiId, getPoiName, getPatrimonialName, applyFilters, recomputeVu } from './data.js';
import { getRealDistance, getOrthodromicDistance, getZoneFromCoords, getPoiProp, escapeXml } from './utils.js';
import { getAppState, saveAppState, saveCircuit, batchSavePoiData, getPoiPhotos, getPendingAdminPhotos } from './database.js';
import { isMobileView, isFollowActive } from './mobile-state.js';
import * as View from './circuit-view.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { showToast } from './toast.js';
import { showConfirm } from './modal.js';
import { eventBus } from './events.js';
import { pushToGist } from './gist-sync.js';
import { schedulePushTestedToGitHub, rememberTestedSteps } from './tested-sync.js';
// Import statique : pose le listener window 'circuit:updated' dès le boot pour
// synchroniser les drapeaux d'accès en mode création/édition (PR 4/5 chantier
// drapeaux v2), ET expose markEditingStart pour l'appeler SYNCHRONIQUEMENT à
// l'entrée en édition. L'ancien import dynamique exécutait markEditingStart en
// microtask, APRÈS notifyCircuitChanged (rendu des drapeaux) → snapshot cadenas
// trop tard, drapeaux des POI préexistants non verrouillés (fix v3.7.308).
import { markEditingStart, getDirtyCount } from './circuit-flags.js';
import { getActiveCircuit, findCircuitById, getAllCircuits, canEditCircuitInPlace } from './circuit-lookup.js';
import { takenCircuitNames, uniqueAutoCircuitName } from './circuit-name.js';
import { autoCircuitBaseName, withDe, isAutoCircuitName } from './gpx-steps.js';
import { persistCircuit } from './circuit-store.js';
import { writeCircuitDraft, noteCircuitDraft, getPendingDraft, ownsDraft, noteEditingStarted } from './circuit-draft.js';
import { stripCircuitSignature } from './circuit-description.js';
import { rememberPublishedTrack } from './track-fingerprint.js';
import { stampVisited } from './visited-state.js';
import { setHeroPhoto } from './hero-photo.js';
import { getPhotoFocus } from './photo-focus.js';
import { bestPlace } from './step-place.js';
import { formatKm } from './way-types.js';
import { routePreview } from './route-preview.js';

export function isCircuitTested(circuitId) {
    return state.testedCircuits[String(circuitId)] === true;
}

// Le statut "testé/vérifié" d'un circuit officiel est désormais dérivé
// automatiquement du "coché fait" par l'admin (cf. setCircuitVisitedState).
// Publication via Control Center → tous les users voient le bouclier vert.

export function isCircuitCompleted(circuit) {
    if (!circuit) return false;
    if (circuit.isOfficial) {
        // Pour les officiels, on regarde dans la carte d'état chargée
        return state.officialCircuitsStatus[circuit.id] === true;
    } else {
        // Pour les locaux, c'est une propriété directe
        return circuit.isCompleted === true;
    }
}

// --- LE CHEF D'ORCHESTRE (Traducteur pour la carte) ---
export function notifyCircuitChanged() {
    const event = new CustomEvent('circuit:updated', {
        detail: {
            points: state.currentCircuit,
            activeId: state.activeCircuitId
        }
    });
    window.dispatchEvent(event);
}

// --- FONCTION CORRIGÉE ---
/**
 * @param {string} circuitId
 * @param {boolean} isVisited
 * @param {{keepPlaces?: boolean, publishTested?: boolean}} [opts]
 *   keepPlaces : en décochant, les lieux déjà vus grâce à ce circuit restent vus.
 *   publishTested : false si l'appelant publie lui-même le badge « Vérifié ».
 */
export async function setCircuitVisitedState(circuitId, isVisited, { keepPlaces = false, publishTested = true } = {}) {
    // Sanitization: Ensure ID is a string to match state structure
    circuitId = String(circuitId);

    // 1. Recherche du circuit (Local ou Officiel)
    let localCircuit = state.myCircuits.find(c => c.id === circuitId);
    let officialCircuit = state.officialCircuits ? state.officialCircuits.find(c => c.id === circuitId) : null;

    if (!localCircuit && !officialCircuit) return;

    // 2. Mise à jour de l'état (Mémoire & Persistance)
    try {
        // CORRECTION : Si un circuit est officiel (même s'il a un Shadow local),
        // on DOIT mettre à jour le statut officiel car c'est lui qui est lu par la liste Explorer.
        if (officialCircuit) {
            setOfficialCircuitStatus(circuitId, isVisited);
            officialCircuit.isCompleted = isVisited; // Maj en mémoire pour UI immédiate
            await saveAppState(`official_circuits_status_${state.currentMapId}`, state.officialCircuitsStatus);
            // Date du changement : la synchro Gist fait gagner le plus récent,
            // sinon un « pas fait » serait ré-écrasé par un autre appareil.
            setOfficialCircuitsStatusUpdatedAt({ ...(state.officialCircuitsStatusUpdatedAt || {}), [circuitId]: Date.now() });
            await saveAppState(`official_circuits_status_updated_${state.currentMapId}`, state.officialCircuitsStatusUpdatedAt);

            // Admin : "coché fait" = circuit vérifié.
            // Règle métier : si l'admin l'a fait, il est testé → rassure l'utilisateur lambda.
            // Auto-publish : on push tested_{mapId}.json directement sur GitHub
            // (debounced 2s) afin que les users publics voient le bouclier vert
            // immédiatement, sans attendre un clic "Tout publier" via le CC.
            // Le filet de sécurité du CC reste actif si l'auto-push échoue.
            if (state.isAdmin) {
                setTestedCircuit(circuitId, isVisited);
                await saveAppState(`tested_circuits_${state.currentMapId}`, state.testedCircuits);
                // Étapes marchées : référence pour décider, à la publication d'une
                // modification, si le badge tient encore (cf. tested-sync.js).
                const walkedIds = (localCircuit || officialCircuit).poiIds;
                await rememberTestedSteps(state.currentMapId, circuitId, isVisited ? (walkedIds || []) : null);
                if (publishTested) schedulePushTestedToGitHub();
            }
        }

        // Si on a (aussi ou uniquement) une copie locale (Shadow), on la met à jour aussi pour la cohérence
        if (localCircuit) {
            localCircuit.isCompleted = isVisited;
            // Date du geste : la synchro fait gagner le plus récent (téléphone ↔ PC).
            localCircuit.completedUpdatedAt = Date.now();
            await saveCircuit(localCircuit);
        }

        const name = (officialCircuit || localCircuit).name;

    } catch (error) {
        console.error("Erreur de sauvegarde statut circuit :", error);
        showToast("Erreur lors de la sauvegarde du statut", "error");
        return;
    }

    // 3. Mise à jour des POIs (contribution du circuit à l'état visité)
    // Modèle : chaque POI garde `visitedByCircuits` (liste des circuits qui le marquent).
    // `vu` est dérivé = vuManual || un circuit de visitedByCircuits existe encore (visited-state.js).
    // Cocher "Fait"   → ajoute circuitId à visitedByCircuits
    // Décocher "Fait" → retire circuitId ; si plus aucun circuit et pas de vuManual, le POI redevient non-visité.
    //   … sauf `keepPlaces` : la visite devient manuelle, le lieu reste vu.
    const circuit = officialCircuit || localCircuit;
    await updateCircuitPlaces(circuitId, circuit?.poiIds, isVisited, keepPlaces);

    // 4. Mise à jour de l'interface
    // Si c'est le circuit actif affiché sur la carte, on doit redessiner la ligne (couleur change)
    if (state.activeCircuitId === circuitId) {
        notifyCircuitChanged();
    }

    // On notifie tout le monde que la liste a changé (pour mettre à jour la coche dans l'explorer)
    eventBus.emit('circuit:list-updated');
}

/**
 * Marque comme vus, grâce à ce circuit déjà fait, des lieux qu'on vient d'y
 * ajouter et devant lesquels on était passé (publication, 30/12/2026).
 * Les autres lieux du circuit ne bougent pas : l'un a pu être décoché à la main.
 */
export async function markCircuitPlacesSeen(circuitId, poiIds) {
    await updateCircuitPlaces(String(circuitId), poiIds, true, false);
}

/** Ajoute ou retire la contribution d'un circuit au statut « vu » de ses lieux. */
async function updateCircuitPlaces(circuitId, poiIds, isVisited, keepPlaces) {
    if (poiIds && poiIds.length > 0) {
        const updates = [];
        poiIds.forEach(id => {
            const feature = state.loadedFeatures.find(f => getPoiId(f) === id);
            if (feature) {
                if (!feature.properties.userData) feature.properties.userData = state.userData[id] || {};
                const ud = feature.properties.userData;
                if (!Array.isArray(ud.visitedByCircuits)) ud.visitedByCircuits = [];

                if (isVisited) {
                    if (!ud.visitedByCircuits.includes(circuitId)) {
                        ud.visitedByCircuits.push(circuitId);
                    }
                } else {
                    if (keepPlaces && ud.visitedByCircuits.includes(circuitId)) ud.vuManual = true;
                    ud.visitedByCircuits = ud.visitedByCircuits.filter(cid => cid !== circuitId);
                }
                stampVisited(ud);
                recomputeVu(ud);

                // Mémoire state.userData (source de vérité pour updatePoiData et Gist)
                state.userData[id] = ud;

                updates.push({ poiId: id, data: ud });
            }
        });

        if (updates.length > 0) {
            try {
                await batchSavePoiData(state.currentMapId, updates);
                // Refresh des marqueurs (couleur peut changer dans les 2 sens)
                import('./data.js').then(({ applyFilters }) => applyFilters())
                    .catch(e => console.warn('[circuit] import data.js échoué (déploiement en cours ?) :', e));
                // Push Gist (événement important)
                pushToGist();
            } catch (e) {
                console.error("Erreur mise à jour POIs du circuit:", e);
            }
        }
    }
}


// Le brouillon porte l'id du circuit qu'il édite (`circuitId`, null pour une
// création vierge). Avant le 12/09/2026 il n'en portait aucun : l'id ne vivait
// qu'en mémoire (`activeCircuitId`), les étapes survivaient seules au F5, et le
// boot restaurait l'édition d'un circuit existant comme un brouillon ANONYME —
// le tracé suivant créait alors un doublon (Rym Beach, Santorini).
export async function saveCircuitDraft() {
    if (!state.currentMapId) return;
    // Consultation d'un circuit chargé : rien à brouillonner. Écrire ici créerait
    // un brouillon sans id que le boot restaurerait comme une création.
    if (state.activeCircuitId && !state.editingMode) return;
    try {
        // Petit helper local pour lire une valeur sans crasher si l'élément manque
        const getVal = (id) => {
            const el = document.getElementById(id);
            return el ? el.value : '';
        };

        const circuitData = {
            circuitId: state.activeCircuitId ? String(state.activeCircuitId) : null,
            copiedFrom: state.copiedCircuitId,
            poiIds: state.currentCircuit.map(getPoiId).filter(Boolean),
            customDraftName: state.customDraftName,
            // On vérifie aussi DOM.circuitDescription au cas où
            description: DOM.circuitDescription ? DOM.circuitDescription.value : '',
            transport: {
                allerTemps: getVal('transport-aller-temps'),
                allerCout: getVal('transport-aller-cout'),
                retourTemps: getVal('transport-retour-temps'),
                retourCout: getVal('transport-retour-cout')
            }
        };
        await writeCircuitDraft(circuitData);
    } catch (error) {
        console.error("Erreur lors de la sauvegarde du brouillon:", error);
    }
}

/**
 * Reprise, au boot, de l'ÉDITION d'un circuit existant (brouillon avec
 * `circuitId`) — décision Stefan 12/09/2026 : on rouvre l'édition du circuit,
 * jamais un brouillon anonyme (qui créerait un doublon au tracé suivant).
 *
 * Circuit introuvable (hors-ligne, index non chargé, supprimé ailleurs) : on ne
 * restaure RIEN et on GARDE le brouillon — le prochain boot en ligne le reprendra.
 * Brouillon d'un officiel chez un non-admin (seul l'admin édite un officiel sur
 * place) : incohérent, on le vide.
 * @param {object} draft Brouillon lu en appState (poiIds non vide, circuitId posé).
 */
async function resumeCircuitEdit(draft) {
    const target = findCircuitById(draft.circuitId);
    if (!target) {
        console.warn(`[Circuit] Brouillon lié à un circuit introuvable (${draft.circuitId}) — conservé, non restauré.`);
        return;
    }
    if (target.isOfficial && !state.isAdmin) {
        await writeCircuitDraft(null);
        return;
    }

    // Ouverture normale (tracé chargé au besoin, officiel compris).
    await loadCircuitById(target.id);
    if (String(state.activeCircuitId) !== String(target.id)) return; // chargement supplanté

    const saved = findCircuitById(target.id) || target;
    const toFeatures = (ids) => (ids || [])
        .map(id => state.loadedFeatures.find(f => getPoiId(f) === id))
        .filter(Boolean);

    // Même bascule que convertToDraft (admin), avec les étapes du brouillon.
    noteEditingStarted();
    markEditingStart(toFeatures(saved.poiIds)); // POI préexistants = étapes enregistrées
    setCurrentCircuit(toFeatures(draft.poiIds));
    setCustomDraftName(draft.customDraftName || null);
    View.updateCircuitForm({ ...saved, description: draft.description, transport: draft.transport });
    setEditingMode(true);
    setCircuitCreationMode(true);
    // Base de péremption = séquence du tracé ENREGISTRÉ : si le brouillon a
    // changé les étapes sans re-tracer, le badge « à re-tracer » s'affiche.
    const hasTrack = Array.isArray(saved.realTrack) && saved.realTrack.length >= 2;
    state.routeBasisKey = hasTrack ? (saved.poiIds || []).join('|') : null;

    renderCircuitPanel();
    applyFilters();
    await saveCircuitDraft();
}

export async function loadCircuitDraft() {
    if (!state.currentMapId || state.loadedFeatures.length === 0) return;
    try {
        const savedData = await getAppState(`circuitDraft_${state.currentMapId}`);
        noteCircuitDraft(savedData);
        if (savedData && Array.isArray(savedData.poiIds) && savedData.poiIds.length > 0 && savedData.circuitId) {
            await resumeCircuitEdit(savedData);
            return;
        }
        if (savedData && Array.isArray(savedData.poiIds) && savedData.poiIds.length > 0) {
            const copied = savedData.copiedFrom ? findCircuitById(savedData.copiedFrom) : null;
            if (copied) {
                await ensureCircuitTrace(copied);
                followCopied(copied);
            }
            setCurrentCircuit(savedData.poiIds.map(id => state.loadedFeatures.find(feature => getPoiId(feature) === id)).filter(Boolean));
            setCustomDraftName(savedData.customDraftName || null);

            View.updateCircuitForm({
                name: state.customDraftName || generateCircuitName(),
                description: savedData.description,
                transport: savedData.transport,
            });

            if (state.currentCircuit.length > 0) {
                // Reprise d'un brouillon en cours → on s'assure d'être en mode
                // création (usage légitime du drapeau, rename PR2).
                if (!state.isCircuitCreationMode) {
                    eventBus.emit('circuit:toggle-selection-mode', {});
                } else {
                    renderCircuitPanel();
                }
            }
        }
    } catch (e) {
        console.error("Erreur lors du chargement du brouillon sauvegardé:", e);
        await writeCircuitDraft(null);
    }
}

/**
 * « Continuer » (Mes Circuits, PC) : revient au brouillon, tel qu'on l'a laissé.
 * S'il est encore à l'écran, on rouvre juste son onglet.
 */
export async function continueDraft() {
    if (ownsDraft()) {
        switchSidebarTab('circuit');
        return;
    }
    cancelPendingCircuitLoad();
    await clearCircuit(false); // un circuit qu'on regarde : le brouillon reste
    await loadCircuitDraft();
    const points = state.currentCircuit.map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
    if (points.length) eventBus.emit('map:fit-bounds-to-points', { points, options: { padding: [50, 50], maxZoom: 16 } });
}

/** Le nom d'un brouillon : tapé à la main, sinon celui de son circuit, sinon l'automatique. */
export function draftName(draft) {
    return draft.customDraftName || findCircuitById(draft.circuitId)?.name
        || autoCircuitNameFor(draft.poiIds.map(id => state.loadedFeatures.find(f => getPoiId(f) === id)).filter(Boolean));
}

// Le brouillon rejoint ou quitte le circuit enregistré : l'étiquette le dit.
eventBus.on('circuit:draft-changed', () => View.updateModeTag());

/**
 * « Modifier » le circuit qu'on regarde, alors qu'un brouillon attend : le sien,
 * on y revient ; celui d'un autre, on demande, car il n'y en a qu'un à la fois.
 */
export async function startEditing() {
    const pending = getPendingDraft();
    if (pending) {
        if (pending.circuitId && String(pending.circuitId) === String(state.activeCircuitId)) {
            await continueDraft();
            return;
        }
        const n = new Set(pending.poiIds).size;
        const name = draftName(pending);
        if (!await showConfirm('Un autre circuit est en cours',
            `« ${escapeXml(name)} » (${n} lieu${n > 1 ? 'x' : ''}) n'est pas enregistré. Si vous modifiez celui-ci, ${pending.circuitId ? 'ses changements seront perdus' : 'il sera effacé'}.`,
            'Modifier celui-ci', 'Garder l\'autre', true)) return;
    }
    convertToDraft();
}

// ─── Les étapes du circuit qu'on crée ou modifie (PC) ────────────────────────

/** Le circuit revient-il à son départ (sa dernière étape est la première) ? */
export function isLooped(steps = state.currentCircuit) {
    return steps.length > 2 && getPoiId(steps[0]) === getPoiId(steps[steps.length - 1]);
}

// Les étapes ont changé : gardées, redessinées, annoncées.
function stepsChanged() {
    saveAppState('currentCircuit', state.currentCircuit);
    saveCircuitDraft();
    renderCircuitPanel();
}

/** « Boucler » : ajoute le retour au départ, ou le retire. */
export function toggleLoop() {
    const steps = state.currentCircuit;
    if (isLooped()) steps.pop();
    else if (steps.length >= 2 && steps.length < MAX_CIRCUIT_POINTS) addPoiToCurrentCircuit(steps[0]);
    else return;
    stepsChanged();
}

// Rangé entre deux étapes : on le dit, et un clic le met à la fin (avant le
// retour au départ). Les mêmes mots que sur le téléphone (mobile-map.js).
function sayPlaced(feature, index) {
    const steps = state.currentCircuit;
    showToast(`Ajouté entre ${index} et ${index + 1}.`, 'success', 6000, {
        label: 'Mettre à la fin',
        onClick: () => {
            const from = steps.indexOf(feature);
            if (state.currentCircuit !== steps || from < 0) return; // un autre circuit entre-temps
            steps.splice(from, 1);
            addPoiToCurrentCircuit(feature, isLooped() ? steps.length - 1 : steps.length);
            stepsChanged();
        },
    });
}

/**
 * Un lieu cliqué rejoint le circuit, là où il allonge le moins la marche
 * (step-place.js). Recliquer le départ boucle ; un autre lieu déjà présent va à
 * la fin : c'est un second passage, voulu.
 */
export function addPoiToCircuit(feature) {
    // 1. Sécurité : circuit chargé en lecture seule.
    // Exception : admin en mode édition (state.editingMode === true).
    if (state.activeCircuitId && !state.editingMode) {
        showToast("Mode lecture seule. Cliquez sur 'Modifier' pour changer ce circuit.", "info");
        return false;
    }
    
    // 2. Sécurités habituelles
    const loop = isLooped();
    const steps = loop ? state.currentCircuit.slice(0, -1) : state.currentCircuit;
    const id = getPoiId(feature);
    if (steps.length > 0 && id === getPoiId(steps[steps.length - 1])) return false;
    if (loop && id === getPoiId(steps[0])) return false; // on y revient déjà
    if (state.currentCircuit.length >= MAX_CIRCUIT_POINTS) {
        showToast(`Maximum de ${MAX_CIRCUIT_POINTS} points atteint.`, 'warning');
        return false;
    }

    // 3. Ajout, à sa place
    const again = steps.some(f => getPoiId(f) === id);
    const place = again || steps.length < 2 ? null : bestPlace(steps, feature, loop);
    addPoiToCurrentCircuit(feature, place ? place.index : steps.length);
    stepsChanged();
    if (place && !place.atEnd) sayPlaced(feature, place.index);
    return true;
}

// ─── Hero photo du panneau Circuit (PC) ─────────────────────────────────────
// Cherche la première photo dispo parmi les POIs du circuit (URL publiée ou
// blob local admin/user) et l'applique en background du .circuit-cover, avec
// badge compteur + pills (zone + nb étapes). Fallback motif topo + icône si
// aucun POI n'a de photo.
let activeCoverObjectUrl = null;

function revokeCoverObjectUrl() {
    if (activeCoverObjectUrl) {
        URL.revokeObjectURL(activeCoverObjectUrl);
        activeCoverObjectUrl = null;
    }
}

// Galerie agrégée du circuit : toutes les photos de tous les POIs, dans l'ordre
// des étapes. Réutilise collectPoiPhotoUrls (même collecte publiées/draft/blobs
// que le viewer d'un POI), concatène, puis ouvre le viewer plein écran. Les
// objectURL des blobs sont révoqués à la fermeture (revoke de chaque POI).
async function openCircuitGallery() {
    const circuit = state.currentCircuit;
    if (!circuit || circuit.length === 0) return;

    const { urls, revoke } = await collectCircuitPhotoUrls(circuit);
    if (urls.length === 0) { revoke(); return; }

    const { openPhotoViewer } = await import('./ui-photo-viewer.js');
    openPhotoViewer(urls, 0).finally(revoke);
}

/**
 * Les photos de toutes les étapes, dans leur ordre : celles de la galerie du
 * circuit. Sorti d'openCircuitGallery à la PR 4 de la carte du téléphone, pour
 * les vignettes de l'écran d'un circuit (circuit-screen.js).
 * @param {object[]} features les étapes
 * @returns {Promise<{urls: string[], revoke: () => void}>} revoke libère les
 *   photos lues sur l'appareil
 */
export async function collectCircuitPhotoUrls(features) {
    const allUrls = [];
    const revokers = [];
    for (const poi of features || []) {
        const poiId = getPoiId(poi);
        if (!poiId) continue;
        const { urls, revoke } = await collectPoiPhotoUrls(poiId);
        if (urls.length) allUrls.push(...urls);
        revokers.push(revoke);
    }
    return { urls: allUrls, revoke: () => revokers.forEach(r => r()) };
}

// Active/désactive l'affordance « cliquer le cover → galerie ». Idempotent
// (onclick/onkeydown sont des propriétés, pas d'empilement de listeners au
// re-render). Désactivé quand le cover est vide (aucune photo).
function setCoverClickable(cover, on) {
    if (on) {
        cover.classList.add('is-clickable');
        cover.setAttribute('role', 'button');
        cover.setAttribute('tabindex', '0');
        cover.setAttribute('aria-label', 'Voir les photos du circuit');
        cover.onclick = openCircuitGallery;
        cover.onkeydown = (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCircuitGallery(); }
        };
    } else {
        cover.classList.remove('is-clickable');
        cover.removeAttribute('role');
        cover.removeAttribute('tabindex');
        cover.removeAttribute('aria-label');
        cover.onclick = null;
        cover.onkeydown = null;
    }
}

async function applyCircuitHero() {
    const cover = document.getElementById('circuit-cover');
    if (!cover) return;

    revokeCoverObjectUrl();
    cover.innerHTML = '';
    cover.style.removeProperty('--circuit-hero-bg');
    cover.style.backgroundImage = '';
    delete cover.dataset.bg;
    cover.classList.add('is-empty');
    setCoverClickable(cover, false);

    const circuit = state.currentCircuit;

    // Cover sans photo : plaque de papier gravé (façon hero de fiche POI) +
    // libellé. La métadonnée (zone · étapes · km) vit dans le cartel sous la
    // photo (eyebrow), pas en doublon ici — décision Option A (redondance).
    const renderEmptyCover = (label) => {
        cover.innerHTML =
            `<div class="empty-plate"><div class="empty-icon"><i data-lucide="route"></i></div>`
            + `<div class="empty-label">${label}</div></div>`;
        createIcons({ icons: appIcons, root: cover });
    };

    if (!circuit || circuit.length === 0) {
        renderEmptyCover('Aucune étape');
        return;
    }

    let heroUrl = null;
    let heroFocus = null; // cadrage de la photo publiée retenue (photo-focus.js)
    let totalPhotoCount = 0;

    // Passe 1 : photos (getPoiProp = overlay userData prioritaire). Compte aussi le
    // total. Lire properties.photos brut ratait les photos curées via l'overlay
    // (ajout par URL au CC) tant que le geojson n'était pas republié+rechargé.
    for (const poi of circuit) {
        const published = getPoiProp(poi, 'photos');
        if (Array.isArray(published) && published.length > 0) {
            totalPhotoCount += published.length;
            if (!heroUrl) { heroUrl = published[0]; heroFocus = getPhotoFocus(poi, heroUrl); }
        }
    }

    // Passe 2 : fallback blob local (seulement si aucune URL publiée trouvée).
    const mapId = state.currentMapId;
    if (!heroUrl && mapId) {
        for (const poi of circuit) {
            const poiId = getPoiId(poi);
            if (!poiId) continue;
            const items = state.isAdmin
                ? await getPendingAdminPhotos(mapId, poiId)
                : await getPoiPhotos(mapId, poiId);
            if (items && items.length > 0 && items[0]?.blob) {
                // Le panel a pu être re-rendu pendant l'await : si le cover
                // n'est plus dans le DOM courant ou si state.currentCircuit
                // a changé, on abandonne silencieusement.
                if (document.getElementById('circuit-cover') !== cover) return;
                if (state.currentCircuit !== circuit) return;
                activeCoverObjectUrl = URL.createObjectURL(items[0].blob);
                heroUrl = activeCoverObjectUrl;
                totalPhotoCount += items.length;
                break;
            }
        }
    }

    if (!heroUrl) {
        renderEmptyCover('Ajouter une photo');
        return;
    }

    // Photo trouvée : applique le background + badge compteur (« N photos »).
    // La zone/le nombre d'étapes ne sont PAS répétés ici (cartel/eyebrow dessous).
    // On set à la fois la CSS var (lisibilité/debug) ET le backgroundImage en
    // inline-style. Le backgroundImage inline est ce qui est utilisé par le
    // rendu : les URL en inline-style sont résolues contre le document, alors
    // qu'en passant par var() depuis une feuille CSS bundlée (assets/main-HASH.css)
    // le navigateur résout l'URL contre la feuille → `assets/photos/…` 404.
    // Même pattern que applyHeroBackground() de ui-details.js pour le POI hero.
    cover.classList.remove('is-empty');
    cover.dataset.bg = 'true';
    setCoverClickable(cover, true);
    setHeroPhoto(cover, heroUrl, {
        gradient: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.35))',
        cssVar: '--circuit-hero-bg',
        focusY: heroFocus,
    });

    const badge = document.createElement('span');
    badge.className = 'cartel-hero-count';
    badge.innerHTML = `<span class="cartel-chip cartel-chip--muted"><i data-lucide="image"></i>${totalPhotoCount} ${totalPhotoCount > 1 ? 'photos' : 'photo'}</span>`;
    cover.appendChild(badge);

    createIcons({ icons: appIcons, root: cover });
}

// circuit.js
export function renderCircuitPanel() {
    const points = state.currentCircuit;

    // Détermine si le circuit est officiel (pour masquer les actions d'édition)
    const isOfficial = state.officialCircuits && state.activeCircuitId
        ? state.officialCircuits.some(c => c.id === state.activeCircuitId)
        : false;

    View.renderCircuitList(points, {
        onAction: (action, index) => handleCircuitAction(action, index),
        onDetails: (feature, index) => {
            const featureId = state.loadedFeatures.indexOf(feature);
            openDetailsPanel(featureId, index);
        },
        // Drag-reorder Sortable.js (circuit-view.js:initTimelineDrag) appelle
        // ce callback à la fin du drop, après que state.currentCircuit a été
        // réordonné. Évite à circuit-view de réimporter dynamiquement circuit.js
        // (source du cycle madge fermé).
        onReorder: async () => {
            await saveCircuitDraft();
            renderCircuitPanel();
        },
    }, isOfficial);

    updateCircuitMetadata();
    notifyCircuitChanged(); // Cette fonction va maintenant choisir la bonne ligne !

    // Hero photo du circuit (PR 1 chantier mobile design — feature transverse
    // PC + mobile). Fire-and-forget : la fonction await en interne, le DOM est
    // mis à jour quand la photo (publiée ou blob) est trouvée.
    applyCircuitHero();
}

/** Une fiche a changé : le circuit ouvert suit (étapes, et titre s'il en vient). */
export function refreshCircuitNames() {
    if (View.refreshStepTexts(state.currentCircuit)) updateCircuitMetadata();
}

/**
 * Titre du circuit courant — SOURCE UNIQUE pour l'en-tête, l'enregistrement
 * et l'export GPX.
 *
 * Priorité : titre enregistré (consultation) > titre saisi dans le brouillon >
 * nom auto. En édition (state.editingMode), le titre enregistré est ignoré :
 * nom auto sauf renommage explicite — Q2, décision Stefan 03/05/2026, maintenue
 * le 12/09/2026.
 *
 * Ne jamais relire le titre dans le DOM : l'édition inline remplace l'élément
 * affiché, et une référence gardée pointe alors sur un nœud détaché. C'est ainsi
 * qu'un renommage a été perdu à la sauvegarde (16/09/2026, l'ancien nom est
 * parti à la publication).
 * @param {object|null} [activeCircuitData] Circuit actif (défaut : résolu).
 * @returns {string}
 */
export function getCircuitTitle(activeCircuitData = getActiveCircuit()) {
    const saved = activeCircuitData?.name;
    if (saved && !saved.startsWith('Nouveau Circuit') && !state.editingMode) return saved;
    return state.customDraftName || generateCircuitName();
}

// Distance et D+ de l'en-tête. Étapes changées depuis le tracé : sa longueur et son
// D+ ne valent plus rien, ceux du tracé provisoire les remplacent.
function routeFigures(circuit) {
    const stale = !!state.editingMode && state.routeBasisKey != null && currentPoiKey() !== state.routeBasisKey;
    if (circuit?.realTrack && !stale) {
        const { ascend } = circuit;
        return { distanceText: formatKm(getRealDistance(circuit)), ascend: Number.isFinite(ascend) && ascend > 0 ? ascend : null };
    }
    const preview = state.routePreview ? routePreview() : null;
    if (preview?.status === 'busy') return { distanceText: 'calcul du tracé…', ascend: null };
    if (preview?.status === 'ready') return { distanceText: formatKm(preview.result.distanceKm * 1000), ascend: preview.result.ascend };
    // Les mêmes mots que sur le téléphone (Stefan, 25/12/2026).
    return {
        distanceText: state.currentCircuit.length > 1 ? `${formatKm(getOrthodromicDistance(state.currentCircuit))} à vol d'oiseau` : '',
        ascend: null,
    };
}

/** Le tracé provisoire a changé : ses chiffres seuls (un texte en cours de saisie reste ouvert). */
export function updateCircuitFigures() {
    View.updateCircuitFigures(routeFigures(getActiveCircuit()));
}

export function updateCircuitMetadata(updateTitle = true) {

    // Résolution centralisée (circuit-lookup) : cherche dans myCircuits ET
    // officialCircuits. Avant, la recherche ne portait que sur myCircuits — or un
    // officiel en est retiré au boot (app-startup le fusionne dans officialCircuits),
    // donc `activeCircuitData` était TOUJOURS undefined pour un officiel. Quatre
    // conséquences, toutes corrigées par cette seule ligne : distance retombant en
    // vol d'oiseau, titre enregistré jamais utilisé (le panneau régénérait le nom
    // auto), description enregistrée jamais affichée, et D+ qui avait dû être
    // rustiné plus bas en `activeCircuitData || getActiveCircuit()`.
    const activeCircuitData = getActiveCircuit();

    const title = getCircuitTitle(activeCircuitData);

    // Détermine si le circuit actif est officiel et testé (pour le badge desktop)
    const isOfficialActive = state.officialCircuits && state.activeCircuitId
        ? state.officialCircuits.some(c => c.id === state.activeCircuitId)
        : false;
    const isTestedActive = isOfficialActive ? isCircuitTested(state.activeCircuitId) : false;

    // V2 : zone calculée depuis le 1er POI (pour le breadcrumb)
    let zoneName = '';
    if (state.currentCircuit.length > 0) {
        const firstPoi = state.currentCircuit[0];
        const coords = firstPoi?.geometry?.coordinates;
        if (coords && coords.length >= 2) {
            const [lng, lat] = coords;
            zoneName = getZoneFromCoords(lat, lng) || '';
        }
    }

    // V2 : description du circuit actif (consultation) ou du brouillon (création)
    // Texte de l'auteur seul : une signature (ancienne copie locale, index ancien)
    // ne compte pas comme une description — sans texte, rien ne s'affiche.
    let description = '';
    if (activeCircuitData && stripCircuitSignature(activeCircuitData.description)) {
        description = stripCircuitSignature(activeCircuitData.description);
    } else if (DOM.circuitDescription && DOM.circuitDescription.value) {
        description = stripCircuitSignature(DOM.circuitDescription.value);
    }

    // 2. ENVOI À LA VUE (On ne touche plus au DOM ici)
    View.updateCircuitHeader({
        countText: `${state.currentCircuit.length}/${MAX_CIRCUIT_POINTS}`,
        ...routeFigures(activeCircuitData),
        title: title,
        isOfficial: isOfficialActive,
        isTested: isTestedActive,
        circuitId: state.activeCircuitId,
        // V2
        zoneName,
        description,
        canEditDescription: canEditCircuitInPlace(state.activeCircuitId),
        hasChanges: hasUnsavedSteps(),
        looped: isLooped(),
    });
}

// Une étape retirée : « Annuler » la remet à sa place.
function sayRemoved(feature, index) {
    const steps = state.currentCircuit;
    showToast(`« ${getPatrimonialName(feature)} » retiré du circuit.`, 'success', 5000, {
        label: 'Annuler',
        onClick: () => {
            if (state.currentCircuit !== steps || steps.length >= MAX_CIRCUIT_POINTS) return;
            addPoiToCurrentCircuit(feature, Math.min(index, steps.length));
            stepsChanged();
        },
    });
}

/**
 * On modifie un circuit enregistré : ses étapes ou son nom diffèrent-ils de ce
 * qui est enregistré ?
 */
function hasUnsavedSteps() {
    const saved = state.editingMode ? getActiveCircuit() : null;
    if (!saved) return false;
    return (saved.poiIds || []).join('|') !== currentPoiKey()
        || (!!state.customDraftName && state.customDraftName !== saved.name);
}

function handleCircuitAction(action, index) {
    if (action === 'up' && index > 0) {
        [state.currentCircuit[index], state.currentCircuit[index - 1]] = [state.currentCircuit[index - 1], state.currentCircuit[index]];
    } else if (action === 'down' && index < state.currentCircuit.length - 1) {
        [state.currentCircuit[index], state.currentCircuit[index + 1]] = [state.currentCircuit[index + 1], state.currentCircuit[index]];
    } else if (action === 'remove') {
        const removedFeature = state.currentCircuit[index];
        state.currentCircuit.splice(index, 1);
        sayRemoved(removedFeature, index);

        if (state.currentFeatureId !== null && getPoiId(state.loadedFeatures[state.currentFeatureId]) === getPoiId(removedFeature)) {
            setCurrentFeatureId(null);
            setCurrentCircuitIndex(null);

            if (document.querySelector('#details-panel.active')) {
                if (state.currentCircuit.length > 0) {
                    const firstFeatureId = state.loadedFeatures.indexOf(state.currentCircuit[0]);
                    openDetailsPanel(firstFeatureId, 0);
                } else {
                    switchSidebarTab('circuit');
                }
            }
        }
    }
    saveCircuitDraft();
    renderCircuitPanel();
}

export function generateCircuitName() {
    return autoCircuitNameFor(state.currentCircuit, state.activeCircuitId);
}

/**
 * Le nom automatique de ces étapes (celles du circuit ouvert, ou de « Mon
 * circuit » sur le téléphone).
 * @param {object[]} circuit les lieux, dans l'ordre ; une boucle finit par son départ
 * @param {string|null} [selfId] le circuit qui porte ce nom ; null pour un nouveau
 */
export function autoCircuitNameFor(circuit, selfId = null) {
    if (circuit.length === 0) return "Nouveau Circuit";
    if (circuit.length === 1) return `Départ ${withDe(getPoiName(circuit[0]))}`;

    // Nom auto = extrémités LITTÉRALES du parcours (1ʳᵉ → dernière étape), quel
    // que soit leur type. Deux simplifications successives :
    //  - 03/06/2026 : retrait du « via [milieu] » (milieu purement positionnel,
    //    déjà listé dans la fiche, sans valeur dans le nom).
    //  - 07/06/2026 : retrait de l'exclusion des restaurants. Le nom doit décrire
    //    où va RÉELLEMENT la balade : finir à un resto est une extrémité légitime
    //    et informative. L'exclure nommait le circuit d'après une étape du milieu
    //    (ex. « à El Haddada » alors qu'on finit à Chez Adel) → trompeur.
    const startPoi = getPoiName(circuit[0]);
    const endPoi = getPoiName(circuit[circuit.length - 1]);

    const base = autoCircuitBaseName(startPoi, endPoi,
        getPoiId(circuit[0]) === getPoiId(circuit[circuit.length - 1]));
    // Nom déjà pris par un AUTRE circuit de la destination (12/11/2026) : on ajoute
    // « via <lieu du milieu> » à celui-ci, jamais à l'autre (cf. circuit-name.js).
    // Le circuit en cours (édité) est exclu par son id ; une création n'en a pas.
    const taken = takenCircuitNames(getAllCircuits(), selfId);
    return uniqueAutoCircuitName(base, circuit.map(getPoiName), taken);
}

/** Ce nom est-il le nom automatique de ces étapes, et non un nom choisi ? */
export function isAutoNameOf(circuit, name) {
    if (circuit.length < 2) return false;
    const [first, last] = [circuit[0], circuit[circuit.length - 1]];
    return isAutoCircuitName(name, getPoiName(first), getPoiName(last), getPoiId(first) === getPoiId(last));
}

// Des drapeaux d'accès glissés (admin), pas encore enregistrés : fermer les
// abandonne (teardownAllFlags), la question le dit.
function lostFlags() {
    const n = getDirtyCount();
    if (!n) return '';
    return n > 1 ? ` ${n} déplacements de drapeau non enregistrés seront perdus.`
        : ' 1 déplacement de drapeau non enregistré sera perdu.';
}

// --- FONCTION POUR VIDER LE BROUILLON (Version Majordome + UI) ---
/** @returns {Promise<boolean>} false si l'utilisateur a renoncé */
export async function clearCircuit(withConfirmation = true, { keepDraft = false } = {}) {
    // Un circuit qu'on regarde ne touche pas au brouillon qui attend.
    const dropDraft = ownsDraft() && !(keepDraft && getPendingDraft());

    // CAS 1 : On consulte un circuit enregistré (Mode Consultation)
    if (state.activeCircuitId) {
        // Des étapes changées et pas enregistrées : on demande. Sinon on "ferme" juste la vue.
        if (withConfirmation && hasUnsavedSteps() && !await showConfirm('Abandonner les changements ?',
            'Le circuit enregistré reste comme il est.' + lostFlags(), 'Abandonner', 'Continuer', true)) return false;
        eventBus.emit('circuit:toggle-selection-mode', { force: false }); // Cette fonction ferme déjà le panneau et nettoie la carte
        resetCurrentCircuit();
        setActiveCircuitId(null);
    }
    else {
        // CAS 2 : On est en mode Brouillon (Modification en cours)
        const hasPoints = state.currentCircuit.length > 0;
        if (withConfirmation && hasPoints) {
            const n = new Set(state.currentCircuit.map(getPoiId)).size;
            if (!await showConfirm('Supprimer ce brouillon ?',
                `Sa liste (${n} lieu${n > 1 ? 'x' : ''}) sera effacée. Les lieux restent sur la carte.` + lostFlags(),
                'Supprimer', 'Garder', true)) return false;
        }
        resetCurrentCircuit();
        setActiveCircuitId(null);
        // Fix PR1 (15/05/2026) : on sort explicitement du mode création quand
        // on vide un brouillon. Sans ça, state.isSelectionModeActive restait à
        // true et le bouton (+) de la sidebar « Mes Circuits » devenait inerte
        // (cf. guard desktopMode.js). Cohérent avec la sémantique « gomme =
        // abandon de la création ». Le polymorphisme du drapeau sera nettoyé
        // dans une PR refactor dédiée.
        eventBus.emit('circuit:toggle-selection-mode', { force: false });
    }

    // NETTOYAGE COMMUN (IMPORTANT pour éviter les fantômes)
    eventBus.emit('circuit:editing-ended'); // calques GPX de comparaison (circuit-reference-layer.js)
    // Transport compris : le brouillon suivant le reprenait du circuit d'avant.
    View.updateCircuitForm({ name: 'Nouveau Circuit' });
    
    setCustomDraftName(null);

    // On vide le brouillon persistant
    if (dropDraft) await writeCircuitDraft(null);
    await saveAppState('currentCircuit', []);

    renderCircuitPanel();
    notifyCircuitChanged();
    return true;
}

export function navigatePoiDetails(direction) {
    if (state.currentCircuitIndex === null) return;

    const newIndex = state.currentCircuitIndex + direction;

    if (newIndex >= 0 && newIndex < state.currentCircuit.length) {
        const newFeature = state.currentCircuit[newIndex];
        const newFeatureId = state.loadedFeatures.indexOf(newFeature);
        openDetailsPanel(newFeatureId, newIndex);
    }
}

/**
 * Après une synchro qui a modifié le circuit OUVERT (22/11/2026, essai de Stefan :
 * Edge gardait l'ancien tracé à l'écran jusqu'à rouvrir le circuit) : il est
 * rechargé. Pas pendant le panneau Itinéraire (l'auteur est en train de tracer).
 * Pendant le suivi sur téléphone : on prévient, sans couper la marche (la
 * marque du suivi de la carte, mobile-state.js ; avant le 08/12/2026, la classe
 * body.follow-active de l'ancien suivi, que le suivi de la carte ne posait pas).
 * @param {Array<string>} ids circuits modifiés par la synchro
 */
export async function refreshActiveCircuitAfterSync(ids = []) {
    const id = state.activeCircuitId;
    if (!id || !ids.map(String).includes(String(id))) return;
    if (state.routePanelOpen) return;
    if (isFollowActive()) {
        showToast("Ce circuit a été modifié sur un autre appareil. Il sera à jour la prochaine fois que vous l'ouvrirez.", 'info', 8000);
        return;
    }
    await loadCircuitById(id);
}

export function initCircuitListeners() {
    eventBus.on('poi:navigate', (direction) => navigatePoiDetails(direction));
    // Synchro Google : le circuit ouvert a été modifié sur un autre appareil.
    eventBus.on('sync:circuits-changed', ({ ids } = {}) => { void refreshActiveCircuitAfterSync(ids); });
    // initCircuitPageEvents() est appelé directement depuis main.js avec un
    // import statique — pas de cycle car ui-circuit-page-events.js → circuit.js
    // est désormais le seul sens (circuit.js → ui-circuit-page-events.js retiré).
}

// circuit.js

/**
 * Clé ordonnée des poiIds du circuit courant. Sert à détecter qu'un tracé est
 * PÉRIMÉ : si la séquence change depuis qu'il a été posé, on garde le tracé mais
 * on affiche le badge « à re-tracer » (cf. updateTraceBlock).
 */
export function currentPoiKey() {
    return (state.currentCircuit || []).map(getPoiId).join('|');
}

/**
 * Bascule un circuit chargé en mode édition.
 *
 * Deux comportements selon le circuit et l'acteur :
 *  - ÉDITION EN PLACE — son propre circuit (tout le monde) ou un officiel
 *    (admin) : préserve l'ID et CONSERVE la trace réelle, retire le statut
 *    « Vérifié » si présent → la sauvegarde met à jour le circuit existant.
 *  - COPIE — un officiel édité par un non-admin : oublie l'ID, ajoute
 *    « (modifié) » au titre → la sauvegarde crée un circuit perso, l'officiel
 *    (patrimoine partagé) n'est pas touché.
 *
 * Décisions Stefan :
 *  - 03/05/2026 (Q3) : statut "Vérifié" retiré automatiquement à l'édition.
 *    Remplacé le 18/09/2026 : le retrait se décide à la PUBLICATION, selon les
 *    étapes (tested-sync.js). Ici, il ne se faisait qu'en mémoire — le badge
 *    revenait au rechargement, ou partait en ligne via « Tout publier ».
 *  - 05/06/2026 : le tracé réel est CONSERVÉ en édition (avant : realTrack=null,
 *    réflexe hérité de l'ère GPX Studio). Routing in-app oblige : éditer ne jette
 *    plus le tracé ; il devient « à re-tracer » seulement si la séquence change.
 *  - 12/09/2026 (audit du cycle circuits, C1) : un user modifie SON circuit en
 *    place. Avant, la copie valait pour tout non-admin, y compris sur ses propres
 *    circuits — chaque modification en créait un nouveau à côté de l'original.
 */
export function convertToDraft() {
    if (!state.activeCircuitId) return;

    const id = state.activeCircuitId;
    const isOfficial = (state.officialCircuits || []).some(c => String(c.id) === String(id));
    const editInPlace = !isOfficial || state.isAdmin;

    if (editInPlace) {
        // Routing in-app : on CONSERVE le tracé réel à l'édition (avant on le
        // forçait à null → vol d'oiseau, réflexe GPX Studio). On mémorise la
        // séquence de POIs actuelle comme « base » : si elle change ensuite,
        // updateTraceBlock affiche le badge « à re-tracer » (le tracé reste mais
        // devient périmé). Si le circuit n'a pas de tracé, pas de base.
        const hasTrack = [(state.officialCircuits || []), (state.myCircuits || [])]
            .some(list => { const c = list.find(x => x.id === id); return !!(c && Array.isArray(c.realTrack) && c.realTrack.length >= 2); });
        state.routeBasisKey = hasTrack ? currentPoiKey() : null;
        // Active le flag : applyCircuitMode forcera 'create' tant qu'il est true
        // (et sera reset automatiquement au prochain setActiveCircuitId).
        // PR 4/5 chantier drapeaux v2 : snapshot des POI préexistants AVANT
        // d'entrer en édition (règle cadenas — leurs drapeaux seront rouges
        // non-draggables, à modifier depuis la fiche POI).
        noteEditingStarted();
        markEditingStart(state.currentCircuit || []);
        setEditingMode(true);
        // Fix bug pré-existant (signalé par Stefan post #715) : en édition admin,
        // cliquer un POI ouvrait la fiche au lieu de l'ajouter au circuit. Cause :
        // map.js handleMarkerClick teste `state.isCircuitCreationMode && inEditMode`
        // mais convertToDraft ne posait QUE editingMode=true (commentaire map.js:294
        // « pas encore »). On active explicitement le flag de création pour que le
        // clic POI ajoute au circuit comme en création vierge.
        setCircuitCreationMode(true);
    } else {
        // Copie (officiel chez un non-admin) : oublie ID + ajoute "(modifié)" au nom.
        // /!\ Capturer le nom AVANT setActiveCircuitId — et passer par
        // setCustomDraftName plutôt que de muter textContent directement :
        // renderCircuitPanel() ré-écrit le titre depuis state.customDraftName
        // || generateCircuitName() (cf. ligne 414), donc l'ancien append à
        // textContent était immédiatement écrasé (= le "(modifié)" disparaissait).
        // Bug 2 chantier aide fiche lieu, fixé le 07/06/2026.
        const originalName = getCircuitTitle();
        const original = findCircuitById(id);
        setActiveCircuitId(null);
        followCopied(original);
        setCustomDraftName(originalName + " (modifié)");
        // Mode création, comme la branche en place : sans lui, le bloc tracé
        // (ui-circuit-routing, inCreation) restait vide — pas de tracé — et un clic
        // sur un lieu n'ajoutait rien (map.js).
        // Constaté par Stefan le 13/09/2026 ; seul un F5 (restauration du
        // brouillon) débloquait. Pas de markEditingStart : la copie est un
        // circuit NEUF, aucun drapeau n'est verrouillé (cadenas = editingMode).
        setCircuitCreationMode(true);
    }

    showToast("Mode édition activé. Vous pouvez maintenant modifier ce circuit.", "info");

    renderCircuitPanel();
    notifyCircuitChanged(); // Redessine le tracé (conservé) + rafraîchit le bloc tracé
    // Brouillon écrit dès l'entrée en édition (avec l'id en mode admin) : un F5
    // juste après « Modifier » rouvre l'édition au lieu de la perdre.
    saveCircuitDraft();
}

// La copie part du tracé de l'officiel : seuls les passages changés se calculent.
function followCopied(circuit) {
    state.copiedCircuitId = String(circuit.id);
    state.routeBasisKey = (circuit.poiIds || []).join('|');
}

// Garde anti-course (bug 03/06/2026) : loadCircuitById fait un fetch GPX lent
// pour les circuits officiels (lazy-load de la trace). Si l'utilisateur lance
// une création (bouton +) — ou un autre chargement — PENDANT ce fetch, la fin
// de loadCircuitById se ré-exécutait APRÈS le reset et réimposait l'état du
// circuit consulté (nom + POIs + activeCircuitId qui revenaient). Chaque
// chargement prend un jeton ; on abandonne sa fin si un autre l'a supplanté.
let pendingCircuitLoadSeq = 0;
export function cancelPendingCircuitLoad() { pendingCircuitLoadSeq++; }

// Un circuit officiel a un fichier .gpx ; son tracé réel n'est chargé qu'à la
// demande (lazy-load), puis gardé en mémoire.
function needsOfficialTrace(circuit) {
    return !!circuit?.file && !(circuit.realTrack?.length > 0);
}

// Télécharge le .gpx d'un circuit officiel et pose son tracé sur l'objet de
// l'ÉTAT (la carte le relit). Renvoie false si le serveur n'a pas le fichier ;
// lève une erreur si le réseau échoue (hors-ligne sans copie gardée par le
// service worker, route `circuit-traces`).
async function loadOfficialTrace(source) {
    // Correction URL : encodage pour gérer les espaces et apostrophes
    const safeUrl = `./circuits/${source.file.split('/').map(encodeURIComponent).join('/')}`;
    const response = await fetchWithTimeout(safeUrl);
    if (!response.ok) return false;

    const text = await response.text();
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(text, "text/xml");
    const trkpts = xmlDoc.getElementsByTagName("trkpt");
    const coordinates = [];
    for (let i = 0; i < trkpts.length; i++) {
        const lat = parseFloat(trkpts[i].getAttribute("lat"));
        const lon = parseFloat(trkpts[i].getAttribute("lon"));
        coordinates.push([lat, lon]);
    }

    if (coordinates.length > 0) {
        // Tracé en MÉMOIRE SEULEMENT. Deux choses retirées le 12/09/2026 (audit
        // du cycle circuits) :
        //  - la copie « shadow » ajoutée à myCircuits : une édition allait
        //    dans la copie, la publication prenait l'officiel resté ancien
        //    → commits « MAJ » à +0 −0 ;
        //  - l'écriture IndexedDB : avec un mapId, elle figerait chez
        //    CHAQUE visiteur la version consultée, qui primerait ensuite
        //    sur l'index publié au boot. Seule une vraie modification
        //    écrit (circuit-store).
        source.realTrack = coordinates;
        // Référence du diff (Centre de contrôle) : c'est le tracé PUBLIÉ.
        rememberPublishedTrack(source.id, coordinates);
    }

    // Description : un index ancien ne portait qu'une constante, le texte
    // de l'auteur ne vivait que dans le <trk><desc> du GPX (14/09/2026).
    // On le reprend, signatures retirées, SEULEMENT si l'objet n'a pas
    // de vraie description — en mémoire, jamais écrit : le CC le voit
    // alors en « MODIFIÉ », et sa publication met l'index à jour.
    if (!stripCircuitSignature(source.description)) {
        const trkDesc = stripCircuitSignature(xmlDoc.querySelector('trk > desc')?.textContent);
        if (trkDesc) source.description = trkDesc;
    }
    return true;
}

/**
 * Le tracé d'un circuit, chargé au besoin (un officiel : son GPX, gardé ensuite
 * en mémoire sur l'objet de l'état). « À traiter » s'en sert pour placer un lieu
 * de terrain dans son circuit (PR C2, 19/12/2026). null si le circuit n'en a
 * pas ou s'il n'a pas pu être lu (pas de réseau).
 * @param {object} circuit l'objet de l'état (findCircuitById)
 * @returns {Promise<number[][]|null>}
 */
export async function ensureCircuitTrace(circuit) {
    if (needsOfficialTrace(circuit)) {
        try { await loadOfficialTrace(circuit); } catch (e) {
            console.warn('[Circuit] tracé illisible :', circuit.file, e.message);
        }
    }
    return Array.isArray(circuit?.realTrack) && circuit.realTrack.length >= 2 ? circuit.realTrack : null;
}

// Retour du réseau (network-status.js) : le circuit affiché est un officiel
// dont le tracé n'a pas pu être chargé — ouvert hors-ligne, jamais ouvert en
// ligne sur cet appareil. On télécharge son tracé et on le dessine, sans geste
// ni message. Avant (mesuré le 19/10/2026), le vol d'oiseau restait, suivi
// compris, tant qu'on ne fermait pas puis rouvrait le circuit. Échec (réseau
// pas encore utilisable) : rien ne change, rouvrir le circuit reste possible.
export async function reloadMissingTraceOnReconnect() {
    const circuit = getActiveCircuit();
    if (!needsOfficialTrace(circuit)) return;
    const id = state.activeCircuitId;
    try {
        if (!(await loadOfficialTrace(circuit))) return;
    } catch (e) {
        console.warn('[Circuit] Tracé toujours indisponible au retour du réseau :', e.message);
        return;
    }
    // Un autre circuit a pu être ouvert pendant le téléchargement : le tracé est
    // posé sur SON circuit, mais on ne redessine pas celui affiché.
    if (state.activeCircuitId !== id || !circuit.realTrack?.length) return;

    if (!isMobileView()) {
        renderCircuitPanel(); // panneau (distance réelle) + carte
        return;
    }
    notifyCircuitChanged(); // carte, suivi compris (listener 'circuit:updated' de map.js)
}
onNetworkBack(reloadMissingTraceOnReconnect);

async function leaveForAnotherCircuit() {
    if (ownsDraft()) await saveCircuitDraft();
    await clearCircuit(false, { keepDraft: true });
}

export async function loadCircuitById(id) {
    const loadToken = ++pendingCircuitLoadSeq;
    // Sanitization: Ensure ID is a string for strict equality checks
    id = String(id);

    const source = findCircuitById(id);
    if (!source) return;

    // --- LAZY LOADING DE LA TRACE (OFFICIAL CIRCUITS) ---
    if (needsOfficialTrace(source)) {
        try {
            if (!(await loadOfficialTrace(source))) {
                console.warn(`[Circuit] Fichier GPX introuvable : ${source.file}`);
                showToast("Tracé GPX indisponible — circuit affiché sans trace.", "warning");
            }
        } catch (e) {
            console.error(`[Circuit] Erreur chargement trace :`, e);
            // Une demande qui échoue sans réponse = pas de réseau (un fichier
            // absent répond, lui : cas « introuvable » au-dessus). Pas une panne :
            // le tracé revient seul au retour du réseau (reloadMissingTraceOnReconnect).
            // Texte validé par Stefan le 24/11/2026 (test hors-ligne, S25).
            showToast("Pas de réseau : le tracé de ce circuit n'est pas encore sur ce téléphone. Les étapes sont reliées en ligne droite ; le vrai tracé s'affichera au retour du réseau.", "info", 7000);
        }
    }
    // Copie de travail pour l'affichage (tracé compris) ; la source reste l'objet
    // de l'état.
    const circuitToLoad = { ...source };

    // Garde anti-course : si une création (ou un autre chargement) est survenue
    // pendant le fetch GPX ci-dessus, on abandonne — sinon on écraserait l'état
    // fraîchement réinitialisé avec le circuit consulté.
    if (loadToken !== pendingCircuitLoadSeq) return;

    // 1. Nettoyage de l'ancien état. Le circuit qu'on créait ou modifiait reste
    // en brouillon : « Continuer » y ramène.
    await leaveForAnotherCircuit();

    // 2. Mise à jour de l'état
    setActiveCircuitId(id);
    setCurrentCircuit(
        circuitToLoad.poiIds
            .map(poiId => state.loadedFeatures.find(f => getPoiId(f) === poiId))
            .filter(Boolean)
    );

    // 3. Délégation à la VUE (On sort le HTML d'ici !)
    View.updateCircuitForm(circuitToLoad);

    // 4. L'affichage, sur PC. Sur le téléphone, l'écran du circuit sur la
    // carte (mobile-map.js) se dessine lui-même une fois le circuit chargé.
    if (!isMobileView()) {
        // Refactor PR2 (15/05/2026) : on est en CONSULTATION d'un circuit (pas
        // en création). Auparavant, on activait abusivement isSelectionModeActive
        // pour bénéficier des effets de bord (switchSidebarTab + renderCircuitPanel)
        // — drapeau polymorphe qui causait le bug du bouton (+) inerte.
        // On appelle désormais directement ces fonctions sans toucher au mode.
        switchSidebarTab('circuit');
        renderCircuitPanel();
        applyFilters();

        // 5. Centrage Intelligent de la carte
        if (state.currentCircuit.length > 0 || circuitToLoad.realTrack) {
            const pointsToFit = (circuitToLoad.realTrack && circuitToLoad.realTrack.length > 0)
                ? circuitToLoad.realTrack
                : state.currentCircuit.map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
            eventBus.emit('map:fit-bounds-to-points', {
                points: pointsToFit,
                options: { padding: [50, 50], maxZoom: 16 }
            });
        }
    }

    // On force un dernier rafraîchissement des lignes pour être sûr
    notifyCircuitChanged();

    // Fix A7 (15/05/2026) : refresh des boutons d'action de la fiche circuit
    // (Marqué fait, Cacher/Réafficher) quand l'user bascule entre 2 circuits.
    // Sans cet emit, updateMarkDoneState / updateMaskListingState ne sont jamais
    // appelés au switch — les boutons gardaient l'état du circuit précédent.
    // Bug pré-existant découvert pendant le chantier Mon Espace V2 (audit
    // Niveau 2 sur circuit:list-updated, 15/05/2026).
    eventBus.emit('circuit:list-updated');

    // Photos des étapes gardées pour le hors-ligne (arrière-plan, sans message).
    keepCircuitPhotosOffline(state.currentCircuit);
}

export async function loadCircuitFromIds(inputString, importedName = null) {
    if (!inputString) return;

    let idsStr = '';

    // 1. Parsing intelligent (URL vs Legacy hw:)
    if (inputString.includes('import=')) {
        // Format URL : http://.../?import=ID1,ID2
        try {
            // Astuce : on utilise une base fictive si l'URL est relative ou partielle, juste pour parser les params
            const urlObj = new URL(inputString.startsWith('http') ? inputString : 'https://dummy/' + inputString);
            idsStr = urlObj.searchParams.get('import');

            // Si le nom n'a pas été passé explicitement, on tente de le récupérer dans l'URL
            if (!importedName && urlObj.searchParams.has('name')) {
                importedName = urlObj.searchParams.get('name');
            }
        } catch (e) {
            // Fallback manuel si l'URL est malformée
            const match = inputString.match(/import=([^&]*)/);
            if (match) idsStr = match[1];
        }
    } else if (inputString.startsWith('hw:')) {
        // Format Legacy : hw:ID1,ID2
        idsStr = inputString.replace('hw:', '');
    } else {
        // Format Brut (Fallback)
        idsStr = inputString;
    }

    if (!idsStr) {
        showToast("Format de circuit invalide", "error");
        return;
    }

    const ids = idsStr.split(',').filter(Boolean);
    if (ids.length === 0) {
        showToast("Données de circuit vides", "warning");
        return;
    }

    // 2. Reconstruction et Résolution des POIs
    let foundCount = 0;
    const resolvedFeatures = ids.map(id => {
        const feature = state.loadedFeatures.find(f => getPoiId(f) === id);
        if (feature) foundCount++;
        return feature;
    }).filter(Boolean);

    if (resolvedFeatures.length === 0) {
        showToast("Aucune étape correspondante trouvée dans la base", "warning");
        return;
    }

    // 2 bis. Déjà présent ? (audit avant publication, test 5 sur S25, 26/11/2026)
    // Le QR ne porte que la liste des étapes : scanner un circuit OFFICIEL
    // créait une copie perso du même nom, sans le vrai tracé (lignes droites,
    // suivi indisponible), et chaque nouveau scan en ajoutait une. Mêmes étapes
    // dans le même ordre qu'un circuit déjà là (officiel d'abord, puis perso
    // hors corbeille) → on ouvre celui-là au lieu de copier.
    const stepsKey = resolvedFeatures.map(getPoiId).join(',');
    const sameSteps = (c) => !c.isDeleted && (c.poiIds || []).map(String).join(',') === stepsKey;
    const existing = (state.officialCircuits || []).find(sameSteps)
        || (state.myCircuits || []).find(sameSteps);
    if (existing) {
        if (isMobileView()) {
            // L'écran du circuit, sur la carte (PR 8).
            eventBus.emit('mobile:open-circuit', existing.id);
        } else {
            await loadCircuitById(existing.id);
        }
        showToast('Ce circuit est déjà dans Heripia : il est ouvert.', 'info');
        return;
    }

    // 3. SAUVEGARDE EN BASE (Persistence)
    // On crée un vrai objet Circuit pour qu'il apparaisse dans la liste
    const newCircuitId = `circuit-${Date.now()}`;
    const newCircuit = {
        id: newCircuitId,
        mapId: getActiveMapId(),
        name: importedName ? decodeURIComponent(importedName) : `Circuit Importé (${new Date().toLocaleDateString()})`,
        description: '', // pas de texte factice : sans description, rien ne s'affiche
        poiIds: resolvedFeatures.map(getPoiId),
        realTrack: null,
        transport: { allerTemps: '', allerCout: '', retourTemps: '', retourCout: '' }
    };

    try {
        await persistCircuit(newCircuit); // IDB puis mémoire (circuit-store)
        eventBus.emit('circuit:list-updated'); // Mise à jour UI
    } catch (err) {
        console.error("Erreur sauvegarde circuit importé:", err);
        showToast("Erreur lors de la sauvegarde du circuit", "error");
        return;
    }

    // 4. CHARGEMENT (Activer le circuit nouvellement créé)
    await leaveForAnotherCircuit();

    setActiveCircuitId(newCircuitId);
    setCurrentCircuit(resolvedFeatures);

    // 5. Mise à jour de l'affichage
    if (isMobileView()) {
        // L'écran du nouveau circuit, sur la carte (test 5, S25, 26/11/2026 :
        // on restait sur la liste ; PR 8 : la carte).
        eventBus.emit('mobile:open-circuit', newCircuitId);
    } else {
        // Refactor PR2 (15/05/2026) : loadCircuitFromIds (import QR) charge un
        // circuit en CONSULTATION. On appelle directement les helpers UI au
        // lieu d'activer abusivement isSelectionModeActive — cf. note PR2 dans
        // loadCircuitById.
        renderCircuitPanel();
        switchSidebarTab('circuit');
        applyFilters();

        if (state.currentCircuit.length > 0) {
            const points = state.currentCircuit.map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
            eventBus.emit('map:fit-bounds-to-points', {
                points,
                options: { padding: [50, 50] }
            });
        }
    }

    notifyCircuitChanged();
    showToast(`Circuit importé et sauvegardé : ${foundCount} étapes`, "success");
}

