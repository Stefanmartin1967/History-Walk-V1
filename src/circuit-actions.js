
// circuit-actions.js
import { state, setActiveCircuitId, setHasUnexportedChanges, setOfficialCircuits, setHiddenCircuitIds, setHiddenCircuitIdsUpdatedAt, setCircuitCreationMode, setEditingMode, getActiveMapId} from './state.js';
import { setOfficialCircuitDeleted, withoutServerDeletedCircuits } from './circuit-deletion-state.js';
import { fetchRepoFile } from './repo-read.js';
import { softDeleteCircuit, getAppState, saveAppState } from './database.js';
import { findCircuitById, getAllCircuits, canEditCircuitInPlace } from './circuit-lookup.js';
import { circuitWaypointsFor, storedWaypoints } from './circuit-waypoints.js';
import { findCircuitWithSameName } from './circuit-name.js';
import { stripCircuitSignature } from './circuit-description.js';
import { persistCircuit } from './circuit-store.js';
import { writeCircuitDraft } from './circuit-draft.js';
import { clearCircuit, setCircuitVisitedState, getCircuitTitle, saveCircuitDraft } from './circuit.js';
import { applyFilters, getPoiId, passesUserFilters, passesStructuralFilters, buildPlannedPoiSet } from './data.js';
import { isMobileView } from './mobile-state.js';
import { showConfirm, openHwModal, closeHwModal } from './modal.js';
import { showToast } from './toast.js';
import { generateHWID, getDerivedZone } from './utils.js';
import { getStoredToken } from './github-sync.js';
import { GITHUB_PATHS } from './config.js';
import { recordModification } from './backup-auto-local.js';
import { schedulePush } from './gist-sync.js';
import { eventBus } from './events.js';

/**
 * Mutation partagée « cacher / réafficher » un circuit (Mon Espace V2,
 * blacklist hiddenCircuitIds). Utilisée par la page circuit (PC) et la liste
 * mobile (Phase 1c). Persiste, programme la sync Gist, notifie la liste et
 * réapplique les filtres. La couche UI gère son propre toast/undo.
 * @param {string|number} id - ID du circuit
 * @param {boolean} hidden - true = cacher, false = réafficher
 * @returns {Promise<string[]>} la nouvelle blacklist
 */
export async function setCircuitHidden(id, hidden) {
    const sid = String(id);
    const current = [...(state.hiddenCircuitIds || [])];
    const next = hidden
        ? (current.includes(sid) ? current : [...current, sid])
        : current.filter(x => x !== sid);
    setHiddenCircuitIds(next);
    // Date du geste : entre appareils, le plus récent gagne (sync-stamps.js).
    const stamps = { ...(state.hiddenCircuitIdsUpdatedAt || {}), [sid]: Date.now() };
    setHiddenCircuitIdsUpdatedAt(stamps);
    try {
        await saveAppState('hiddenCircuitIds', next);
        await saveAppState('hiddenCircuitIdsUpdatedAt', stamps);
    } catch (err) {
        console.error('[circuit-actions] saveAppState (hiddenCircuitIds) a échoué', err);
    }
    schedulePush();
    eventBus.emit('circuit:list-updated');
    applyFilters();
    return next;
}

/**
 * B1 — Détection de doublon à la source : compare la signature `poiIds` du
 * circuit local à celle des circuits déjà publiés (circuits.json sur GitHub).
 *
 * Signature retenue = `poiIds.join('|')` SEUL. La distance n'est pas un
 * critère fiable car elle peut être calculée différemment (orthodromique
 * live vs valeur stockée à la publication).
 *
 * Skippe silencieusement si pas de token, pas de POIs, fichier manquant ou
 * réseau indisponible — la détection ne doit jamais bloquer une sauvegarde.
 *
 * @param {string[]} poiIds - Séquence d'IDs du circuit local à vérifier
 * @param {string} [excludeId] - ID du circuit en cours d'édition (à ignorer)
 * @returns {Promise<Object|null>} - Circuit remote dupliqué, ou null
 */
export async function checkCircuitDuplicate(poiIds, excludeId = null) {
    const token = getStoredToken();
    if (!token || !poiIds || poiIds.length === 0) return null;

    const mapId = getActiveMapId();
    try {
        const res = await fetchRepoFile(GITHUB_PATHS.circuits(mapId));
        if (!res.ok) return null;
        // Filtré : sinon, juste après avoir supprimé un circuit, une relecture en
        // retard le signalerait comme « doublon » et empêcherait d'en recréer un
        // sur le même parcours. Cf. circuit-deletion-state.
        const remote = withoutServerDeletedCircuits(await res.json());
        const sig = poiIds.join('|');
        return remote.find(c =>
            String(c.id) !== String(excludeId) &&
            (c.poiIds || []).join('|') === sig
        ) || null;
    } catch (e) {
        return null;
    }
}

// Comparaison normalisée : les ids officiels sont stringifiés au chargement
// (app-startup.js), l'appelant peut passer un number.
export function isOfficialCircuitId(id) {
    return !!state.officialCircuits && state.officialCircuits.some(c => String(c.id) === String(id));
}

/**
 * Textes de la confirmation « Supprimer » (validés par Stefan le 14/09/2026).
 * Son propre circuit part dans la Corbeille (restaurable) ; un officiel (admin)
 * reste en ligne jusqu'à la publication, restaurable depuis le CC.
 * Texte brut : l'appelant l'échappe avant showConfirm, qui injecte du HTML.
 */
export function getCircuitDeletionPrompt(id) {
    const name = findCircuitById(id)?.name;
    const subject = name ? `« ${name} »` : 'Ce circuit';
    if (isOfficialCircuitId(id)) {
        return {
            title: 'Supprimer le circuit officiel',
            message: `${subject} disparaît de votre liste, mais reste en ligne jusqu'à la prochaine publication. D'ici là, vous pouvez le restaurer depuis le Centre de contrôle.`
        };
    }
    return {
        title: 'Supprimer le circuit',
        message: `${subject} ira dans la Corbeille de Mes circuits. Vous pourrez le restaurer.`
    };
}

/**
 * Logique métier pour supprimer un circuit
 * Gère la base de données, l'état mémoire et les calculs GPX
 */
export async function performCircuitDeletion(id) {
    try {
        // 0. Gestion suppression (Officiel vs Local)
        const isOfficial = isOfficialCircuitId(id);

        if (isOfficial) {
            if (!state.isAdmin) {
                return { success: false, message: "Impossible de supprimer un circuit officiel." };
            }
            // ADMIN : retrait mémoire + intention PERSISTÉE (cf.
            // setOfficialCircuitDeleted). Le CC détecte ensuite l'écart avec
            // l'index distant et propose la suppression à la publication, qui
            // efface le GPX ET l'entrée d'index.
            // On ne touche pas à softDeleteCircuit (DB) car ils n'y sont pas.
            setOfficialCircuits(state.officialCircuits.filter(c => String(c.id) !== String(id)));
            await setOfficialCircuitDeleted(id, true);
        } else {
            // STANDARD : Suppression logique (Corbeille)
            const trashUpdatedAt = await softDeleteCircuit(id);

            // Mise à jour de la mémoire (state) pour les locaux
            const circuit = state.myCircuits.find(c => c.id === id);
            if (circuit) {
                circuit.isDeleted = true;
                if (trashUpdatedAt) circuit.trashUpdatedAt = trashUpdatedAt;
            }
        }
        
        // FLAG CHANGEMENT
        setHasUnexportedChanges(true);

        // [USER] Compte la suppression de circuit pour l'auto-backup local.
        void recordModification();
        // Synchro Google des users : la Corbeille suit sur les autres appareils.
        eventBus.emit('sync:local-change');

        // 3. Si c'était le circuit actif, on nettoie l'affichage
        if (state.activeCircuitId === id) {
            await clearCircuit(false);
        }

        // 4. Mise à jour des filtres (uniquement sur Desktop)
        // Le compteur planifié est calculé à la volée par computePlanifieCounter (data.js)
        if (!isMobileView()) {
            applyFilters();
        }
        
        // 6. Succès : On renvoie l'info ET le texte à afficher. Un officiel ne va
        // pas dans la Corbeille : sa suppression n'a lieu qu'à la publication.
        return {
            success: true,
            message: isOfficial ? 'Suppression en attente de publication.' : 'Circuit placé dans la Corbeille.'
        };

    } catch (error) {
        // En cas de panne technique (ex: base de données verrouillée)
        console.error("Erreur technique lors de la suppression:", error);
        return { 
            success: false, 
            message: "Erreur technique : impossible de supprimer le circuit." 
        };
    }
}

/**
 * « Circuit non fait » : que deviennent ses lieux ? Un circuit retracé n'est plus
 * fait, mais les lieux déjà vus l'ont bien été (Stefan, 30/12/2026).
 * @returns {Promise<'keep'|'uncheck'|null>} null = annulé
 */
async function askUncheckCircuit() {
    const done = openHwModal({
        size: 'md',
        title: 'Circuit non fait',
        body: '<p>Garder comme visités les lieux que vous avez vus sur ce circuit ?</p>',
        footer: `
            <button class="btn btn-ghost" type="button" data-uncheck="">Annuler</button>
            <button class="btn btn-secondary" type="button" data-uncheck="uncheck">Tout décocher</button>
            <button class="btn btn-primary" type="button" data-uncheck="keep">Garder les lieux vus</button>`,
    });
    document.querySelectorAll('[data-uncheck]').forEach(b =>
        b.addEventListener('click', () => closeHwModal(b.dataset.uncheck || null)));
    const answer = await done;
    return answer === 'keep' || answer === 'uncheck' ? answer : null;
}

/**
 * Gère l'action utilisateur de bascule du statut "Fait" d'un circuit avec dialogues de confirmation.
 * @param {string} circuitId
 * @param {boolean} currentStatus - Le statut actuel (avant le clic) : true = Déjà fait (on veut décocher), false = Pas fait (on veut cocher)
 * @returns {Promise<{success: boolean, newState?: boolean}>}
 */
export async function handleCircuitVisitedToggle(circuitId, currentStatus) {
    try {
        if (currentStatus) {
             // Il est coché, on veut le décocher
             const answer = await askUncheckCircuit();
             if (answer) {
                 await setCircuitVisitedState(circuitId, false, { keepPlaces: answer === 'keep' });
                 return { success: true, newState: false };
             }
        } else {
             // Il n'est pas coché, on veut le cocher
             if (await showConfirm("Circuit fait", "Bravo ! Marquer tous les lieux de ce circuit comme visités ?", "Tout cocher", "Annuler")) {
                 await setCircuitVisitedState(circuitId, true);
                 return { success: true, newState: true };
             }
        }
        // Annulation par l'utilisateur
        return { success: false };

    } catch (error) {
        console.error("Erreur toggle circuit visited:", error);
        return { success: false };
    }
}


/**
 * Prépare les données des zones : filtre les POI (mêmes règles personnelles +
 * filtre catégorie multi que getFilteredFeatures) et compte les occurrences par
 * zone. Le filtre Zone lui-même est volontairement ignoré (skipZone:true) pour
 * que chaque zone affiche son compte propre, indépendamment de la zone
 * actuellement sélectionnée.
 */
export function getZonesData() {
    if (!state.loadedFeatures || state.loadedFeatures.length === 0) return null;

    // Set planifiés construit UNE fois pour la passe (P4), seulement si actif.
    const pf = state.activeFilters.planifies;
    const plannedSet = (pf === 'hide' || pf === 'only') ? buildPlannedPoiSet() : null;
    const preFilteredFeatures = state.loadedFeatures.filter(f =>
        passesStructuralFilters(f, { skipZone: true }) && passesUserFilters(f, plannedSet)
    );

    const zoneCounts = preFilteredFeatures.reduce((acc, feature) => {
        // Dégel de Zone : on COMPTE la zone DÉRIVÉE à la volée (getDerivedZone),
        // cohérent avec passesStructuralFilters qui filtre désormais sur la même
        // dérivation. Compléter le fichier de quartiers re-zone le compteur sans
        // toucher aux POIs.
        const zone = getDerivedZone(feature);
        if (zone) acc[zone] = (acc[zone] || 0) + 1;
        return acc;
    }, {});

    return {
        totalVisible: preFilteredFeatures.length,
        zoneCounts: zoneCounts,
        sortedZones: Object.keys(zoneCounts).sort()
    };
}








// NOTE : Les fonctions computeCircuitCounters() et recalculatePlannedCountersForMap()
// ont été supprimées le 03/05/2026. Le compteur planifié est désormais calculé à la
// volée par computePlanifieCounter() (data.js), évitant les bugs de désynchronisation
// (cf. mémoire project_planifie_counter_definition.md).

// Sauvegarde le circuit courant (brouillon → « Mes Circuits »). Depuis le
// chantier routing in-app (04/06/2026), elle NE télécharge plus de GPX
// automatiquement (l'export est explicite) et accepte un `realTrack` calculé
// par BRouter. `stayInCreation` : appelée par « Tracer » → on reste en mode
// création pour ajuster/re-tracer (sinon on repasse en consultation).
/**
 * Prévient si `name` est déjà porté par un autre circuit de la destination.
 * @returns {boolean} true si le nom est pris
 */
export function warnIfNameTaken(name, selfId) {
    const other = findCircuitWithSameName(name, getAllCircuits(), selfId);
    if (!other) return false;
    showToast(`Un autre circuit s'appelle déjà « ${other.name} ». Changez ce nom : deux circuits au même nom ne peuvent pas être publiés.`, 'warning', 7000);
    return true;
}

// Admin : un circuit publié a exactement les mêmes étapes. false : on renonce.
async function confirmIfDuplicate(poiIds, id) {
    if (!state.isAdmin) return true;
    const dupe = await checkCircuitDuplicate(poiIds, id);
    if (!dupe) return true;
    const proceed = await showConfirm(
        "Circuit similaire détecté",
        `Un circuit avec exactement les mêmes étapes existe déjà : « ${dupe.name} ».\n\nVoulez-vous l'enregistrer quand même ?`,
        "Continuer",
        "Annuler"
    );
    if (!proceed) showToast("Sauvegarde annulée", "info");
    return proceed;
}

/**
 * Enregistre un circuit tracé sur le téléphone (« Mon circuit », mobile-map.js)
 * comme nouveau circuit à soi, ou à la place de celui qu'on modifie, qui garde le
 * reste (description, transport, points de passage). Il ne passe pas par le circuit ouvert ni par le
 * brouillon du PC, contrairement à saveAndExportCircuit.
 * @param {object[]} features les lieux, dans l'ordre ; une boucle finit par son départ
 * @param {{name: string, realTrack: number[][], ascend?: number|null, routing: object,
 *   circuitId?: string|null}} traced circuitId : le circuit modifié ; supprimé
 *   entre-temps, on en crée un nouveau
 * @returns {Promise<string|null>} son id ; null s'il n'est pas enregistré
 */
export async function saveTracedCircuit(features, { name, realTrack, ascend = null, routing, circuitId = null }) {
    const edited = canEditCircuitInPlace(circuitId) ? findCircuitById(circuitId) : null;
    const poiIds = features.map(getPoiId);
    const circuit = {
        ...(edited || { id: generateHWID(), mapId: state.currentMapId, description: '', transport: {} }),
        name,
        poiIds,
        realTrack,
        ascend: Number.isFinite(ascend) ? ascend : null,
        waypoints: edited ? storedWaypoints(circuitWaypointsFor(edited, features), poiIds) : null,
    };
    if (routing) circuit.routing = routing;
    if (!await confirmIfDuplicate(circuit.poiIds, circuit.id)) return null;
    warnIfNameTaken(name, edited ? edited.id : null);
    try {
        await persistCircuit(circuit);
    } catch (error) {
        console.error("Erreur lors de la sauvegarde du circuit :", error);
        showToast("Erreur lors de la sauvegarde du circuit.", 'error');
        return null;
    }
    setHasUnexportedChanges(true);
    applyFilters();
    void recordModification({ kind: 'circuit', name });
    return circuit.id;
}

/** @returns {Promise<boolean>} false si rien n'a été enregistré */
export async function saveAndExportCircuit(realTrack = null, { stayInCreation = false, ascend = null, routing, waypoints } = {}) {
    if (state.currentCircuit.length === 0) return false;

    // 1. Nom : même source que l'en-tête (getCircuitTitle), jamais le texte du
    // DOM — l'édition inline remplace l'élément et la référence gardée devenait
    // un nœud détaché : un renommage partait à la publication sous l'ancien nom
    // (16/09/2026).
    const circuitName = getCircuitTitle();

    // Circuit édité (perso OU officiel), null pour une création.
    const existing = state.activeCircuitId ? findCircuitById(state.activeCircuitId) : null;

    // Nom déjà porté par un autre circuit de la destination : seul un nom TAPÉ À
    // LA MAIN peut l'être (le nom automatique est rendu unique, circuit-name.js).
    // On enregistre quand même (local, sans risque) mais on prévient : la
    // publication sera refusée tant que le nom reste en double, car les deux
    // circuits écriraient le même fichier GPX (12/11/2026).
    warnIfNameTaken(circuitName, existing ? existing.id : null);

    // Description et transport viennent du brouillon SEULEMENT s'il concerne ce
    // circuit ; sinon on garde ceux du circuit. Avant le 12/09/2026, faute de
    // brouillon (ouvrir un circuit le vide), « Re-tracer » ou « Éditer
    // l'itinéraire » sans toucher aux étapes remplaçait la description par la
    // seule signature et vidait le transport — y compris dans le GPX publié.
    // Un brouillon ancien sans `circuitId` compte comme celui d'une création.
    const draft = await getAppState(`circuitDraft_${state.currentMapId}`);
    const draftMatches = !!draft && (draft.circuitId ?? null) === (existing ? String(existing.id) : null);
    let description = (draftMatches ? draft.description : existing?.description) || '';
    const transportData = (draftMatches ? draft.transport : existing?.transport) || {};

    // Le circuit ne porte QUE le texte de l'auteur : la signature n'est ajoutée
    // qu'au GPX (circuit-description.js). Avant le 14/09/2026, elle était collée
    // ici dans la description, qui ne pouvait donc ni être publiée ni comparée.
    description = stripCircuitSignature(description);

    const poiIds = state.currentCircuit.map(getPoiId);

    // Copie modifiée du circuit édité, posée en mémoire par persistCircuit
    // seulement une fois écrite. Plus de mutation sur place ni de recherche à la
    // main dans une seule des deux listes (cf. circuit-store).
    const isNew = !existing;
    const circuitToSave = isNew
        ? {
            id: generateHWID(),
            mapId: state.currentMapId,
            name: circuitName,
            description: description,
            poiIds: poiIds,
            realTrack: null,
            transport: transportData
        }
        : { ...existing, name: circuitName, description, poiIds, transport: transportData };

    // Tracé réel calculé par BRouter (routing in-app) : pose / écrase le
    // realTrack du circuit (création comme édition). Sans argument, on garde
    // l'état existant (réimport GPX, ou brouillon vol d'oiseau).
    if (realTrack && realTrack.length > 0) {
        circuitToSave.realTrack = realTrack;
        // D+ (dénivelé positif) BRouter associé à ce tracé. null = BRouter muet
        // ou non fourni → l'affichage masque la métrique. Lié au realTrack : un
        // re-tracé met à jour les deux ; un réimport GPX (realTrack absent) garde
        // l'ascend existant.
        circuitToSave.ascend = Number.isFinite(ascend) ? ascend : null;
        // Variante et moteur qui ont calculé ce tracé ({ variant, force, engine },
        // cf. circuit-routing). Comme le D+, elle accompagne le realTrack. Non
        // fournie (édition d'un passage) : celle du circuit reste ; null (retour
        // au tracé d'avant une variante) : retirée.
        if (routing !== undefined) {
            if (routing) circuitToSave.routing = routing;
            else delete circuitToSave.routing;
        }
        // Points de passage par lesquels ce tracé a été calculé (cf.
        // circuit-waypoints.js). « Aucun point » s'écrit null, pas une absence :
        // sur un circuit officiel, l'absence laisse passer ceux de l'index à la
        // fusion (mergeOfficialWithLocal) et les points retirés reviendraient.
        if (waypoints !== undefined) circuitToSave.waypoints = waypoints || null;
    }

    // B1 — Vérification anti-doublon à la source (admin uniquement, skip silencieux
    // si pas de token / offline). Mieux qu'une détection post-hoc dans Nettoyage :
    // l'admin est alerté AVANT de polluer le repo.
    if (!await confirmIfDuplicate(poiIds, circuitToSave.id)) return false;

    try {
        // Écrit (mapId garanti) PUIS pose en mémoire à sa place unique — cf.
        // circuit-store. L'identité n'est activée qu'une fois le circuit écrit.
        await persistCircuit(circuitToSave);
        if (isNew) setActiveCircuitId(circuitToSave.id);

        // PR 4/5 chantier drapeaux v2 : persiste les drapeaux d'accès déplacés
        // manuellement pendant la session (drag in-place). Aucun effet si pas
        // de drapeau dirty (cas usuel). Import dynamique pour ne pas créer un
        // cycle module ↔ data via state.
        try {
            const { commitDirtyFlags } = await import('./circuit-flags.js');
            await commitDirtyFlags();
        } catch (e) {
            console.error('[circuit-actions] commitDirtyFlags failed:', e);
        }

        setHasUnexportedChanges(true); // FLAG CHANGEMENT

        // Fix UX (post #716) : après une sauvegarde CLASSIQUE, on repasse en
        // consultation pour afficher le bouton « Éditer ». MAIS en mode
        // « Tracer » (stayInCreation), on RESTE en création pour permettre
        // d'ajuster / re-tracer l'itinéraire juste après.
        if (!stayInCreation) {
            setCircuitCreationMode(false);
            setEditingMode(false);
            // Retour en consultation : plus rien à reprendre au boot.
            if (draftMatches) await writeCircuitDraft(null);
            // Re-render le panneau pour que data-mode passe en 'consult'.
            try {
                const { applyCircuitMode } = await import('./circuit-view.js');
                applyCircuitMode();
            } catch (e) {
                console.error('[circuit-actions] applyCircuitMode failed after save:', e);
            }
        } else {
            // Mode « Tracer / Ajuster » : le circuit vient d'être créé/sauvé donc
            // activeCircuitId est posé, MAIS la session de création continue. Sans
            // ça, applyCircuitMode (via le listener 'circuit:updated') bascule en
            // 'consult' et masque le bloc tracé (#circuit-trace-block,
            // data-show="create") → « Ajuster le tracé » devient invisible.
            // editingMode=true garde le panneau en 'create' (même mécanisme que
            // « Modifier ») ; il est reset au prochain setActiveCircuitId.
            setEditingMode(true);
            // Brouillon réécrit AVEC l'id du circuit (tout juste créé ou édité) :
            // un F5 rouvre son édition. Sans ça, un circuit neuf tracé puis
            // rechargé revenait en brouillon anonyme → doublon au tracé suivant.
            await saveCircuitDraft();
            try {
                const { applyCircuitMode } = await import('./circuit-view.js');
                applyCircuitMode();
            } catch (e) {
                console.error('[circuit-actions] applyCircuitMode failed (stayInCreation):', e);
            }
        }

        // Compteur planifié calculé à la volée → applyFilters suffit pour rafraîchir
        applyFilters();
        // Plus de téléchargement GPX automatique (modèle routing in-app, validé
        // 04/06/2026) : l'export GPX est désormais une action explicite.
        showToast(`Circuit "${circuitToSave.name}" sauvegardé !`, 'success');
        // [USER] Compte la création/modif du circuit pour l'auto-backup local.
        void recordModification({ kind: 'circuit', name: circuitToSave.name });
        return true;
    } catch (error) {
        console.error("Erreur lors de la sauvegarde du circuit :", error);
        showToast("Erreur lors de la sauvegarde du circuit.", 'error');
        return false;
    }
}

