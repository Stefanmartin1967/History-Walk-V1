import { state, getActiveMapId} from './state.js';
import { fetchRepoFile, listRepoDir, repoFileSha, fetchRepoBlobJson } from './repo-read.js';
import { BASE_KEY, findConflicts, pruneStamps } from './overlay-base.js';
import { getDerivedZone, getPoiId, getPoiName, isCandidate, isDestinationPublished } from './utils.js';
import { candidateChanges, ORIG_KEY } from './candidate-edits.js';
import { GITHUB_PATHS, PERSONAL_KEYS } from './config.js';
import { getAllPendingAdminPhotos, removePoiDataKeys } from './database.js';
import { withoutServerDeletedCircuits } from './circuit-deletion-state.js';
import { getAllCircuits, publishedAscend } from './circuit-lookup.js';
import { publishedRouting, routingLabel } from './circuit-routing.js';
import { publishedWaypoints, sameWaypoints, waypointCount } from './circuit-waypoints.js';
import { findCircuitWithSameName, normalizeCircuitName, takenCircuitNames, uniqueAutoCircuitName } from './circuit-name.js';
import { countFramed } from './photo-focus.js';
import { stripCircuitSignature } from './circuit-description.js';
import { pendingRejectedCount } from './rejected.js';
import { trackFingerprint, fingerprintPointCount, publishedTrackFingerprint, rememberPublishedTrack, parseGpxTrack } from './track-fingerprint.js';
import {
    gpxStepsOf, parseGpxSteps, stepsFingerprint, describeStepChanges, publishedStepsFingerprint,
    autoCircuitBaseName, isAutoCircuitName, isLooseAutoCircuitName,
} from './gpx-steps.js';

// --- MOTEUR DE DIFFÉRENCE (DIFF ENGINE) ---
// Ce fichier concentre exclusivement la logique complexe de comparaison
// entre les données locales (modifiées par l'utilisateur) et les données du serveur (officielles).

export let diffData = {
    pois: [],
    circuits: [],
    testedChanges: { additions: [], removals: [], hasChanges: false, snapshot: {} },
    // { [poiId]: [{id, blob, skipPublish}] } — blobs locaux en attente d'upload.
    // Format enrichi (vs juste un compteur) pour que l'UI puisse afficher la
    // grille de miniatures avec cases à cocher avant publication.
    pendingPhotos: {},
    stats: { poisModified: 0, photosAdded: 0, circuitsModified: 0, testedChanged: 0, pendingPhotoCount: 0, contentLosses: 0 },
    // Snapshot du patrimoine remote (peuplé par prepareDiffData) — utilisé par
    // purgeOrphanPendingPois pour comparer les userData aux valeurs patrimoine.
    originalFeatures: [],
    // true si le fetch remote (geojson/circuits/tested) a échoué dans prepareDiffData.
    // purgeOrphanPendingPois s'appuie là-dessus pour ne PAS confondre « échec réseau »
    // et « confirmé absent du dépôt » — un originalFeatures vide par échec de fetch ne
    // doit jamais faire passer une suppression légitime pour un fantôme.
    fetchFailed: false
};

/**
 * Réconcilie les changements locaux (créations, modifications, suppressions)
 * avec le brouillon actuel de publication (`adminDraft`).
 */
export function reconcileLocalChanges(adminDraft, saveDraftCallback, updateBadgeCallback) {
    let changed = false;

    // 1. Réconciliation des CRÉATIONS (Lieux ajoutés manuellement)
    if (state.customFeatures && state.customFeatures.length > 0) {
        state.customFeatures.forEach(f => {
            // Réunif C1 : un candidat Scout (« à curer ») n'est PAS publiable tant
            // qu'il n'a pas été validé → jamais au brouillon. isCandidate lit l'overlay
            // (curation = userData.candidate=false) pour couvrir un candidat porté par une feature de base.
            if (isCandidate(f)) return;
            const id = getPoiId(f);
            if (!adminDraft.pendingPois[id]) {
                adminDraft.pendingPois[id] = { type: 'creation', timestamp: Date.now() };
                changed = true;
            }
        });
    }

    // 2. Réconciliation des MODIFICATIONS (via userData)
    if (state.userData) {
        Object.keys(state.userData).forEach(id => {
            const data = state.userData[id];

            // Si déjà pisté, on passe
            if (adminDraft.pendingPois[id]) return;

            // On filtre pour ne pas pister les simples visites/favoris
            // On cherche des modifications structurelles (lat, lng, _deleted, ou propriétés de contenu)
            // Champs personnels (Gist sync privé) — ne doivent jamais apparaître dans le CC.
            const meaningfulKeys = Object.keys(data).filter(k => !PERSONAL_KEYS.includes(k) && k !== BASE_KEY);

            if (meaningfulKeys.length > 0) {
                 // Est-ce une création déjà gérée ?
                 const isCreation = state.customFeatures && state.customFeatures.some(f => getPoiId(f) === id);

                 if (!isCreation) {
                      const type = data._deleted ? 'delete' : 'update';
                      adminDraft.pendingPois[id] = { type: type, timestamp: Date.now() };
                      changed = true;
                 }
            }
        });
    }

    // 3. Réconciliation des CIRCUITS (Suppression des fantômes)
    const pendingCircuits = Object.keys(adminDraft.pendingCircuits);
    if (pendingCircuits.length > 0) {
        pendingCircuits.forEach(id => {
            const exists = state.myCircuits.find(c => String(c.id) === String(id));

            // Si le circuit n'existe plus localement, ou est supprimé, ou n'a pas de trace réelle
            // => On le retire du brouillon de publication
            if (!exists || exists.isDeleted || (!exists.realTrack || exists.realTrack.length === 0)) {
                delete adminDraft.pendingCircuits[id];
                changed = true;
            }
        });
    }

    if (changed) {
        if (saveDraftCallback) saveDraftCallback(adminDraft);
        if (updateBadgeCallback) updateBadgeCallback();
    }

    return changed;
}

// Empreinte du tracé PUBLIÉ d'un circuit de l'index, ou null si inconnue.
// Ordre : ce que la session sait du publié (GPX lu au chargement, ou notre propre
// publication — plus sûr qu'une relecture en retard), puis `trackHash` de
// l'index, puis, pour un circuit publié avant ce champ, son GPX relu sur le
// serveur. Ce dernier cas ne concerne qu'une copie locale d'officiel (sinon le
// tracé local vient lui-même du GPX publié et l'empreinte est déjà connue).
/**
 * Ajoute une ligne « Nom en double » si le nom du circuit (= son fichier GPX) est
 * déjà porté par un autre circuit, local ou publié. La publication le refusera
 * (admin-control-center.js) : on le dit AVANT, dans la liste des modifications.
 */
function noteNameClash(changes, local, localCircuits, remoteCircuits) {
    const other = findCircuitWithSameName(local.name, localCircuits, local.id)
        || (remoteCircuits || []).find(r => String(r.id) !== String(local.id)
            && normalizeCircuitName(r.name) === normalizeCircuitName(local.name));
    if (other) {
        changes.push({ key: 'Nom en double', old: `déjà pris par « ${other.name} »`, new: 'à renommer avant publication' });
    }
}

async function publishedFingerprintFor(remote) {
    const known = publishedTrackFingerprint(remote.id) || remote.trackHash;
    if (known) return known;
    const gpx = await readPublishedGpx(remote);
    if (!gpx || gpx.coords.length === 0) return null;
    rememberPublishedTrack(remote.id, gpx.coords);
    return trackFingerprint(gpx.coords);
}

// Lignes produites par checkPublishedSteps (fiches corrigées depuis la publication).
const STEP_CHANGE_KEYS = new Set(['Étape renommée', 'Étapes du GPX']);

// GPX publiés lus pendant la session (tracé + étapes), par circuit et fichier.
// Une lecture suffit : le contenu ne change que par une publication, après
// laquelle on se fie aux empreintes de notre propre écriture. Un échec n'est
// pas retenu (on relira au prochain calcul).
const publishedGpx = new Map();

async function readPublishedGpx(remote) {
    if (!remote || !remote.file) return null;
    const key = `${remote.id}|${remote.file}`;
    if (!publishedGpx.has(key)) {
        publishedGpx.set(key, (async () => {
            try {
                const path = `public/circuits/${String(remote.file).split('/').map(encodeURIComponent).join('/')}`;
                const resp = await fetchRepoFile(path);
                if (!resp.ok) return null;
                const text = await resp.text();
                return { coords: parseGpxTrack(text), steps: parseGpxSteps(text) };
            } catch (e) {
                // GPX illisible : pas de comparaison plutôt qu'un faux « modifié ».
                console.warn('[Diff] GPX publié illisible :', remote.file, e);
                return null;
            }
        })());
    }
    const gpx = await publishedGpx.get(key);
    if (!gpx) publishedGpx.delete(key);
    return gpx;
}

/**
 * Tracé du GPX publié d'un circuit de l'index ([[lat, lon], …]) ou null. La
 * publication s'en sert pour republier un officiel jamais ouvert sur ce poste
 * (pas de tracé en mémoire) dont seules les étapes ont vieilli.
 */
export async function publishedTrackFor(remote) {
    let gpx = await readPublishedGpx(remote);
    // Republié pendant cette session : la copie retenue est l'ancien tracé.
    if (gpx && remote.trackHash && trackFingerprint(gpx.coords) !== remote.trackHash) {
        publishedGpx.delete(`${remote.id}|${remote.file}`);
        gpx = await readPublishedGpx(remote);
    }
    return gpx && gpx.coords.length > 0 ? gpx.coords : null;
}

/**
 * Étapes du GPX publié comparées à celles qu'on écrirait aujourd'hui (nom,
 * position, description et lien de chaque fiche, gpx-steps.js). Ajoute les lignes
 * à `changes` et renvoie les extrémités du GPX publié quand il a fallu le
 * lire (pour reconnaître un nom automatique, freshAutoName).
 *
 * Pourquoi (17/11/2026) : une fiche corrigée ne changeait ni le nom, ni la
 * liste des lieux, ni le tracé de ses circuits — leurs GPX n'étaient jamais
 * republiés (12 sur 24 périmés à Djerba). Le nom du circuit restait aussi
 * l'ancien (« un pansement, pas une vraie méthode », Stefan, 20/10/2026).
 * @returns {Promise<[string, string]|null>} extrémités publiées, ou null
 */
async function checkPublishedSteps(local, remote, changes) {
    const ids = local.poiIds || [];
    if (ids.length === 0) return null;
    const features = ids.map(pid => state.loadedFeatures.find(f => getPoiId(f) === pid));
    if (features.some(f => !f)) return null; // fiche introuvable : rien à comparer
    const steps = gpxStepsOf(features);
    const localFp = stepsFingerprint(steps);

    let published = null;
    let publishedFp = publishedStepsFingerprint(remote.id) || remote.stepsHash || null;
    if (!publishedFp) {
        const gpx = await readPublishedGpx(remote);
        if (!gpx || gpx.steps.length === 0) return null;
        published = gpx.steps;
        publishedFp = stepsFingerprint(published);
    }
    if (localFp === publishedFp) return null;
    if (!published) published = (await readPublishedGpx(remote))?.steps || null;

    const d = published ? describeStepChanges(published, steps) : null;
    if (!d) {
        changes.push({ key: 'Étapes du GPX', old: 'GPX publié', new: 'à mettre à jour' });
    } else {
        d.renamed.forEach(r => changes.push({ key: 'Étape renommée', old: r.from, new: r.to }));
        if (d.countChanged) {
            changes.push({ key: 'Étapes du GPX', old: `${published.length} étapes`, new: `${steps.length} étapes` });
        }
        if (d.others > 0) {
            changes.push({
                key: 'Étapes du GPX', old: 'GPX publié',
                new: `${d.others > 1 ? `${d.others} étapes` : '1 étape'} : position, description ou lien`,
            });
        }
        if (!d.renamed.length && !d.countChanged && !d.others) {
            changes.push({ key: 'Étapes du GPX', old: 'GPX publié', new: 'à mettre à jour' });
        }
    }

    // Extrémités du GPX publié, pour reconnaître un nom automatique (freshAutoName).
    if (!published || published.length < 2) return null;
    return [published[0].name, published[published.length - 1].name];
}

/**
 * Nom automatique à jour d'un circuit dont le nom est automatique mais calculé
 * avec d'anciens noms d'extrémités ; null s'il est à jour, ou tapé à la main.
 *
 * Le nom est reconnu comme automatique s'il correspond (casse, accents, traits
 * d'union et espaces ignorés, gpx-steps.js) aux extrémités du GPX publié, à
 * celles des fiches publiées, ou aux extrémités actuelles. Avant le 19/12/2026,
 * seules les extrémités du GPX publié comptaient : une extrémité renommée dans
 * la même publication que le circuit retracé laissait l'ancien nom pour
 * toujours (« Boucle autour de Cimetière français de belle motte » : le GPX
 * publié portait déjà « Belle-Motte », le nom du circuit ne ressemblait plus à
 * rien de connu).
 * @param {object} local circuit local
 * @param {{name: string}[]} steps étapes actuelles (gpxStepsOf)
 * @param {Array<[string, string]|null>} formerEnds autres paires d'extrémités connues
 * @param {object[]} allCircuits circuits de la destination (noms pris)
 * @returns {string|null}
 */
function freshAutoName(local, steps, formerEnds, allCircuits) {
    const ids = local.poiIds || [];
    if (ids.length < 2 || steps.length < 2) return null;
    const isLoop = String(ids[0]) === String(ids[ids.length - 1]);
    const first = steps[0].name, last = steps[steps.length - 1].name;
    // Déjà le nom automatique des extrémités actuelles, à la lettre (variantes
    // « via … » et « (n) » d'un nom rendu unique comprises) : rien à proposer.
    // Sans ce garde-fou, un nom rendu unique serait recalculé à chaque diff.
    if (isAutoCircuitName(local.name, first, last, isLoop)) return null;
    const ends = [...formerEnds, [first, last]].filter(e => e && e[0] && e[1]);
    if (!ends.some(([f, l]) => isLooseAutoCircuitName(local.name, f, l, isLoop))) return null;
    const base = autoCircuitBaseName(first, last, isLoop);
    const proposed = uniqueAutoCircuitName(base, steps.map(s => s.name), takenCircuitNames(allCircuits, local.id));
    return proposed === local.name ? null : proposed;
}

/**
 * Extrémités d'un circuit telles que les fiches PUBLIÉES les nomment (une
 * fiche renommée sur ce poste garde ici son ancien nom), ou null.
 */
function publishedEnds(local, originalFeatures) {
    const ids = local.poiIds || [];
    if (ids.length < 2) return null;
    const name = (pid) => {
        const f = originalFeatures.find(x => getPoiId(x) === pid);
        return f ? getPoiName(f) : null;
    };
    return [name(ids[0]), name(ids[ids.length - 1])];
}

/**
 * Extrémités telles qu'on les nommait avant le 31/12/2026, zone entre
 * parenthèses : « Église Saint-Pierre (Montignies-sur-Sambre) ». Les fiches ont
 * perdu cette parenthèse, les circuits qui l'avaient reprise la gardaient.
 */
function endsWithZone(features) {
    if (features.length < 2) return [];
    const [first, last] = [features[0], features[features.length - 1]];
    const zoned = (f) => `${getPoiName(f)} (${getDerivedZone(f)})`;
    return [
        [zoned(first), getPoiName(last)],
        [getPoiName(first), zoned(last)],
        [zoned(first), zoned(last)],
    ];
}

/**
 * Prépare et calcule toutes les différences entre l'état local (`state` + `adminDraft`)
 * et les fichiers sources hébergés sur GitHub (`.geojson` et `circuits.json`).
 * Le résultat met à jour la variable globale `diffData` exportée par ce module.
 */
export async function prepareDiffData(adminDraft) {
    let originalFeatures = [];
    let onlineGeojsonSha = null;
    let remoteCircuits = [];
    let remoteTested = {};
    const mapId = getActiveMapId();

    // 1. Fetch Remote Data (POIs + Circuits + Tested)
    try {
        const [respGeo, respCirc, respTested] = await Promise.all([
            // Lecture fraîche (API) avec le jeton : RAW peut rendre une version
            // vieille de 5 minutes, le `?t=` n'y change rien (cf. repo-read.js).
            fetchRepoFile(GITHUB_PATHS.geojson(mapId)),
            fetchRepoFile(GITHUB_PATHS.circuits(mapId)),
            fetchRepoFile(GITHUB_PATHS.tested(mapId))
        ]);

        if (respGeo.ok) {
            const json = await respGeo.json();
            originalFeatures = json.features;
            onlineGeojsonSha = repoFileSha(respGeo);
        }
        if (respCirc.ok) {
            remoteCircuits = await respCirc.json();
        }
        // tested.json : 404 attendu avant 1re publication → fallback objet vide
        if (respTested.ok) {
            remoteTested = await respTested.json() || {};
        }
        diffData.fetchFailed = false;
    } catch (e) {
        console.error("Erreur fetch original data", e);
        // originalFeatures reste [] : sans cette distinction, purgeOrphanPendingPois
        // traiterait ce [] comme « le dépôt est vide » et purgerait à tort toute
        // suppression en attente (cf. commentaire sur diffData.fetchFailed plus haut).
        diffData.fetchFailed = true;
    }

    // Une relecture en retard listerait encore un circuit que l'app vient de
    // supprimer du serveur → « SUPPRESSION » fantôme. Cf. circuit-deletion-state.
    remoteCircuits = withoutServerDeletedCircuits(remoteCircuits);

    diffData.pois = [];
    diffData.circuits = [];
    diffData.testedChanges = { additions: [], removals: [], hasChanges: false, snapshot: {} };
    diffData.pendingPhotos = {};
    diffData.originalFeatures = originalFeatures;
    diffData.onlineGeojsonSha = onlineGeojsonSha;
    diffData.pendingCandidates = [];
    diffData.stats = { pendingCandidates: 0, conflictPois: 0, poisModified: 0, photosAdded: 0, circuitsModified: 0, testedChanged: 0, pendingPhotoCount: 0, contentLosses: 0, rejectedPending: 0 };

    // --- A. ANALYSE DES POIS (Via adminDraft + Comparaison directe) ---
    const pendingIds = Object.keys(adminDraft.pendingPois);

    // Candidats Scout (18/11/2026, point 2) : sur une destination BROUILLON, ils
    // sont dans le fichier publié et partent à chaque « Tout publier » → leurs
    // modifications sont listées comme les autres. Sur une destination PUBLIÉE,
    // ils restent sur l'appareil jusqu'à validation → section « En attente de
    // validation », non comptée. Même règle que la publication (keepCandidates).
    const activeDest = state.destinations?.maps?.[mapId];
    const keepCandidates = !!activeDest && !isDestinationPublished(activeDest);

    // Conflits à la publication (18/11/2026, overlay-base.js) : relire chaque
    // ancienne version de la carte sur laquelle un champ en attente a été
    // modifié. Version illisible → undefined : aucun conflit n'est conclu.
    const baseVersions = new Map();
    if (onlineGeojsonSha) {
        const shas = new Set();
        pendingIds.forEach(id => {
            Object.values(state.userData?.[id]?.[BASE_KEY] || {}).forEach(sha => {
                if (sha && sha !== onlineGeojsonSha) shas.add(sha);
            });
        });
        for (const sha of shas) {
            const json = await fetchRepoBlobJson(sha);
            baseVersions.set(sha, Array.isArray(json?.features)
                ? new Map(json.features.map(f => [getPoiId(f), f]))
                : undefined);
        }
    }
    const baseOfFor = (id) => (sha) => {
        const version = baseVersions.get(sha);
        return version === undefined ? undefined : (version.get(id) || null);
    };

    pendingIds.forEach(id => {
        const current = state.loadedFeatures.find(f => getPoiId(f) === id);
        const original = originalFeatures.find(f => getPoiId(f) === id);

        // Réunif C1 : ceinture+bretelles — un candidat « à curer » ne part JAMAIS
        // dans le diff/publication, même s'il s'est retrouvé dans pendingPois.
        if (current && isCandidate(current) && !keepCandidates) return;

        // Cas spécial : Suppression
        if (adminDraft.pendingPois[id].type === 'delete') {
            // Une suppression n'a de sens que si le POI existe SUR GITHUB
            // (originalFeatures). Un POI jamais publié (candidat scout supprimé au
            // tri, custom local non gradué) n'a rien à supprimer côté dépôt →
            // entrée fantôme : on l'ignore (sinon « SUPPRESSION / Inconnu » pollue
            // le CC). purgeOrphanPendingPois retire ensuite l'entrée pour de bon.
            if (!original) return;
            diffData.pois.push({
                id: id,
                name: current ? getPoiName(current) : getPoiName(original),
                changes: [{ key: 'STATUT', old: 'Actif', new: 'SUPPRESSION' }],
                isDeletion: true
            });
            diffData.stats.poisModified++;
            return;
        }

        // Cas spécial : Création (Nouveau POI)
        if (!original && current && adminDraft.pendingPois[id].type === 'creation') {
             diffData.pois.push({
                id: id,
                name: getPoiName(current),
                changes: [{ key: 'STATUT', old: 'Inexistant', new: 'NOUVEAU' }],
                isCreation: true
            });
            diffData.stats.poisModified++;
            return;
        }

        // Cas spécial : Migration d'ID
        if (adminDraft.pendingPois[id].type === 'migration') {
            const oldId = adminDraft.pendingPois[id].oldId;
            diffData.pois.push({
                id: id,
                name: current ? getPoiName(current) : 'Lieu migré',
                changes: [{ key: 'IDENTIFIANT', old: oldId || 'Legacy', new: id }],
                isMigration: true
            });
            diffData.stats.poisModified++;
            return;
        }

        if (!current) return;

        const userData = current.properties.userData || {};
        const changes = [];

        // Geometry Check — compare TOUJOURS local vs remote.
        // (Auparavant, la présence de userData.lat/lng suffisait à signaler un
        //  changement, même si remote avait déjà été publié aux mêmes valeurs.)
        const userLat = userData.lat;
        const userLng = userData.lng;

        if (userLat !== undefined && userLng !== undefined && original) {
            // Surcharge explicite : comparer à original.geometry
            const [oLng, oLat] = original.geometry.coordinates;
            const localLatStr = parseFloat(userLat).toFixed(5);
            const localLngStr = parseFloat(userLng).toFixed(5);
            const remoteLatStr = oLat.toFixed(5);
            const remoteLngStr = oLng.toFixed(5);
            if (localLatStr !== remoteLatStr || localLngStr !== remoteLngStr) {
                changes.push({
                    key: 'Position',
                    old: `${remoteLatStr}, ${remoteLngStr}`,
                    new: `${localLatStr}, ${localLngStr}`
                });
            }
        } else if (userLat !== undefined && userLng !== undefined && !original) {
            // Cas rare : surcharge mais pas d'original (POI créé local ?)
            changes.push({
                key: 'Position',
                old: 'Inconnu',
                new: `${parseFloat(userLat).toFixed(5)}, ${parseFloat(userLng).toFixed(5)}`
            });
        } else if (original) {
            // Fallback : diff direct sur feature.geometry
            const [oLng, oLat] = original.geometry.coordinates;
            const [cLng, cLat] = current.geometry.coordinates;
            if (oLng.toFixed(5) !== cLng.toFixed(5) || oLat.toFixed(5) !== cLat.toFixed(5)) {
                changes.push({
                    key: 'Position',
                    old: `${oLat.toFixed(5)}, ${oLng.toFixed(5)}`,
                    new: `${cLat.toFixed(5)}, ${cLng.toFixed(5)}`
                });
            }
        }

        // Property Checks (Check ALL relevant keys)
        const allKeys = new Set([...Object.keys(current.properties), ...Object.keys(userData)]);

        // Clés structurelles (comparées séparément) + clés perso (jamais affichées dans le diff).
        const skipKeys = new Set(['lat', 'lng', 'userData', BASE_KEY, ORIG_KEY, ...PERSONAL_KEYS]);
        allKeys.forEach(key => {
            if (skipKeys.has(key)) return;

            let oldVal = original ? original.properties[key] : undefined;
            let newVal = userData[key] !== undefined ? userData[key] : current.properties[key];

            // --- USER FRIENDLY LABELS ---
            let displayKey = key;
            if (key === 'Temps_minutes') displayKey = 'Durée (min)';
            if (key === 'Prix_TND') displayKey = 'Prix'; // la clé garde « TND », la valeur est dans la devise de la destination
            if (key === 'description') displayKey = 'Description';
            if (key === 'osm_ref') displayKey = 'Objet OSM';

            if (key === 'photos') {
                const oldLen = (oldVal || []).length;
                const newLen = (newVal || []).length;
                if (oldLen !== newLen) {
                    changes.push({
                        key: 'Photos',
                        old: `${oldLen} photo(s)`,
                        new: `${newLen} photo(s)`,
                    });
                    if (newLen > oldLen) diffData.stats.photosAdded += (newLen - oldLen);
                } else if (JSON.stringify(oldVal || []) !== JSON.stringify(newVal || [])) {
                    // Même nombre, adresses ou ordre différents : photos déménagées
                    // vers un dépôt de photos (photos-move.js), ou réordonnées. Sans
                    // ce cas, le changement était invisible et purgeOrphanPendingPois
                    // retirait le lieu des modifications en attente.
                    const changed = (newVal || []).filter((p) => !(oldVal || []).includes(p)).length;
                    changes.push({
                        key: 'Photos',
                        old: `${oldLen} photo(s)`,
                        new: changed > 0
                            ? `${newLen} photo(s), ${changed} adresse(s) changée(s)`
                            : `${newLen} photo(s), ordre changé`,
                    });
                }
                return;
            }

            // Point d'accès au tracé : affichage lisible (lat, lon) ou « — » si
            // absent/retiré. Détecte pose / déplacement / retrait.
            if (key === 'accessPoint') {
                const fmt = (v) => (Array.isArray(v) && v.length === 2 && Number.isFinite(v[0]) && Number.isFinite(v[1]))
                    ? `${v[1].toFixed(5)}, ${v[0].toFixed(5)}` // [lon,lat] → affiché (lat, lon)
                    : '—';
                const oldF = fmt(oldVal);
                const newF = fmt(newVal);
                if (oldF !== newF) {
                    changes.push({ key: 'Point d\'accès', old: oldF, new: newF });
                }
                return;
            }

            // Cadrage des photos d'en-tête (photo-focus.js) : objet { fichier: % }.
            // Le test générique String(a) !== String(b) donnerait « [object Object] »
            // des deux côtés et ne verrait aucun changement.
            if (key === 'photoFocus') {
                const norm = (v) => (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length > 0)
                    ? JSON.stringify(Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))))
                    : '';
                if (norm(oldVal) !== norm(newVal)) {
                    const fmt = (v) => {
                        const n = countFramed(v);
                        return n > 0 ? `${n} photo(s) cadrée(s)` : '—';
                    };
                    changes.push({ key: 'Cadrage photo', rawKey: key, old: fmt(oldVal), new: fmt(newVal) });
                }
                return;
            }

            // Curation Scout (réunif) : un candidat porté par une feature de base, validé,
            // porte userData.candidate=false sur un patrimoine candidate:true. On compte
            // bien la modification (sinon purgeOrphanPendingPois la purgerait → « rien à
            // publier ») mais on l'affiche en clair plutôt qu'en `candidate: true → false`.
            if (key === 'candidate') {
                if (oldVal && !newVal) {
                    changes.push({ key: 'Curation', old: 'À valider', new: 'Validé' });
                }
                return;
            }

            // Simple equality check — ignore undefined→0/null/"" (champs vides par défaut)
            // `false` aussi (18/11/2026) : l'éditeur écrit verified/mapsChecked… à false
            // à l'enregistrement d'un candidat ; ce n'est pas une modification.
            const isDefaultEmpty = oldVal === undefined && (newVal === "" || newVal === 0 || newVal === "0" || newVal === null || newVal === false);
            if (String(oldVal) !== String(newVal) && !isDefaultEmpty) {
                changes.push({
                    key: displayKey, // Use friendly name
                    rawKey: key,     // Keep raw key for editing logic
                    old: oldVal !== undefined ? oldVal : '—',
                    new: newVal
                });
            }
        });

        if (changes.length > 0) {
            annotateLosses(changes);
            const conflicts = findConflicts({ userData, online: original, onlineSha: onlineGeojsonSha, baseOf: baseOfFor(id) });
            diffData.pois.push({
                id: id,
                name: getPoiName(current),
                changes: changes,
                ...(isCandidate(current) ? { isCandidate: true } : {}),
                // Candidat capturé resté sur l'appareil (customPois) : « Annuler » le
                // supprimerait → jamais proposé (18/11/2026, « Calvaire Monom »).
                ...(isCandidate(current) && (state.customFeatures || []).some(f => getPoiId(f) === id) ? { isLocalCandidate: true } : {}),
                ...(conflicts.length > 0 ? { conflicts } : {})
            });
            diffData.stats.poisModified++;
            if (conflicts.length > 0) diffData.stats.conflictPois++;
        }
    });

    // --- A bis. CANDIDATS SCOUT GARDÉS SUR L'APPAREIL, MODIFIÉS (18/11/2026) ---
    // Leurs modifications sont écrites dans le lieu : on compare aux valeurs
    // notées à la capture (candidate-edits.js). « Annuler » n'est pas proposé :
    // pour un lieu local, il le supprimerait.
    (state.customFeatures || []).forEach(f => {
        if (!isCandidate(f)) return;
        const id = getPoiId(f);
        const current = state.loadedFeatures.find(x => getPoiId(x) === id) || f;
        const changes = candidateChanges(current);
        if (changes.length === 0) return;
        const item = { id, name: getPoiName(current), changes, isCandidate: true, isLocalCandidate: true };
        if (keepCandidates) {
            if (diffData.pois.some(p => p.id === id)) return;
            diffData.pois.push(item);
            diffData.stats.poisModified++;
        } else {
            diffData.pendingCandidates.push(item);
            diffData.stats.pendingCandidates++;
        }
    });

    // --- B. ANALYSE DES CIRCUITS (Comparaison State vs Remote) ---
    // On combine les Officiels et les Personnels (candidats), UNE entrée par id :
    // même source que la publication (getAllCircuits), sinon le diff peut voir
    // une version que l'écrivain ne publiera pas.
    const localCircuits = getAllCircuits();

    // Fichiers GPX réellement présents (une requête). null = inconnu : on ne
    // signale alors aucun fichier manquant plutôt qu'un faux positif.
    const publishedFiles = remoteCircuits.length > 0
        ? await listRepoDir(`public/circuits/${encodeURIComponent(mapId)}`)
        : null;

    // 1. Nouveaux & Modifiés
    // Noms déjà pris (locaux et publiés), pour un nom automatique proposé.
    const namedCircuits = [...localCircuits, ...remoteCircuits];
    // Étapes publiées à lire dans le GPX (index sans `stepsHash`) : lues en
    // parallèle d'abord, la boucle les trouve ensuite en mémoire.
    await Promise.all(remoteCircuits
        .filter(r => !r.stepsHash && !publishedStepsFingerprint(r.id))
        .map(r => readPublishedGpx(r)));

    // Nom automatique resté sur d'anciens noms d'extrémités (freshAutoName) :
    // ligne « Nom » (ancienne ligne remplacée s'il y en a une), nouveau nom renvoyé.
    const renameIfStale = (local, formerEnds, changes, publishedName = local.name) => {
        const features = (local.poiIds || []).map(pid => state.loadedFeatures.find(f => getPoiId(f) === pid));
        if (features.some(f => !f)) return null;
        const ends = [...formerEnds, publishedEnds(local, originalFeatures), ...endsWithZone(features)];
        const proposed = freshAutoName(local, gpxStepsOf(features), ends, namedCircuits);
        if (!proposed) return null;
        const line = changes.find(ch => ch.key === 'Nom');
        if (line) line.new = proposed;
        else changes.push({ key: 'Nom', old: publishedName, new: proposed });
        return proposed;
    };

    for (const local of localCircuits) {
        // --- FILTRE STRICT : PAS DE PUBLICATION SANS TRACE RÉELLE NI POUR LES SUPPRIMÉS ---
        if (local.isDeleted) continue; // Ignorer la corbeille locale

        // On normalise l'ID (parfois string vs number)
        const remote = remoteCircuits.find(r => String(r.id) === String(local.id));

        if (!local.realTrack || local.realTrack.length === 0) {
            // Pas de tracé en mémoire : brouillon à vol d'oiseau (jamais publié),
            // ou officiel jamais ouvert sur ce poste. Pour ce dernier, seules
            // ses étapes peuvent avoir vieilli (fiches corrigées) : on les
            // compare, et la publication reprendra le tracé du GPX publié.
            if (!remote) continue;
            const changes = [];
            const gpxEnds = await checkPublishedSteps(local, remote, changes);
            const renameTo = renameIfStale(local, [gpxEnds], changes);
            if (changes.length > 0) {
                diffData.circuits.push({ id: local.id, name: local.name, changes, renameTo: renameTo || undefined, renameFrom: renameTo ? local.name : undefined, fromSteps: true });
            }
            continue;
        }

        if (!remote) {
            // Copie locale d'un OFFICIEL absente de l'index : ce n'est jamais un
            // nouveau circuit. Soit il a été supprimé du serveur (copie orpheline
            // restée en base — fantôme « NOUVEAU » vu le 13/09/2026, republié au
            // « Tout publier » suivant), soit l'index n'a pas pu être lu. Un circuit
            // réellement neuf ne porte pas `isOfficial` : circuit-store ne le pose
            // que sur un id déjà présent parmi les officiels.
            if (local.isOfficial) {
                console.info('[Diff] copie officielle absente de l\'index ignorée (pas « NOUVEAU ») :', local.id);
                continue;
            }
            // Cas : Nouveau Circuit (Validé avec trace réelle)
            const changes = [{ key: 'STATUT', old: 'Inexistant', new: 'NOUVEAU' }];
            const renameTo = renameIfStale(local, [], changes);
            if (!renameTo) noteNameClash(changes, local, localCircuits, remoteCircuits);
            diffData.circuits.push({
                id: local.id,
                name: local.name,
                changes,
                renameTo: renameTo || undefined,
                renameFrom: renameTo ? local.name : undefined,
                isCreation: true
            });
        } else {
            // Cas : Modification potentielle
            const changes = [];

            // Comparaison simple des champs clés
            if (local.name !== remote.name) changes.push({ key: 'Nom', old: remote.name, new: local.name });

            // Description : comparée SIGNATURES RETIRÉES des deux côtés. Désactivée
            // du 21/05 au 14/09/2026 : l'index portait une constante et la
            // description locale une signature collée — jamais égales, d'où un faux
            // « modifié » permanent. Depuis que l'index publie le texte de l'auteur
            // (circuit-description.js), la comparaison a de nouveau un sens ; un
            // index ancien (constante) se lit '' et ne signale rien tant que le
            // texte local est vide lui aussi.
            const localDesc = stripCircuitSignature(local.description);
            const remoteDesc = stripCircuitSignature(remote.description);
            if (localDesc !== remoteDesc) {
                changes.push({ key: 'Description', old: remoteDesc || '—', new: localDesc || '—' });
            }

            // Comparaison des étapes (ordre + contenu), séquences COMPLÈTES.
            // Depuis le 12/11/2026, l'index garde les répétitions (retour d'une
            // boucle), écrit par l'app comme régénéré par generate-circuit-index.js.
            // Avant (#624, 21/05/2026), on dédoublonnait des deux côtés : le diff
            // ne voyait donc jamais qu'une boucle publiée avait perdu son retour.
            // Une boucle publiée avant le correctif (retour absent de l'index)
            // ressort ici en « Étapes » : la republier rétablit le retour.
            const localIds = (local.poiIds || []).join(',');
            const remoteIds = (remote.poiIds || []).join(',');

            let gpxEnds = null;
            if (localIds !== remoteIds) {
                changes.push({
                    key: 'Étapes',
                    old: `${(remote.poiIds || []).length} étapes`,
                    new: `${(local.poiIds || []).length} étapes`
                });
            } else {
                // Mêmes lieux : leurs fiches ont-elles changé depuis le GPX publié ?
                gpxEnds = await checkPublishedSteps(local, remote, changes);
            }
            const renameTo = renameIfStale(local, [gpxEnds], changes, remote.name);

            // Tracé : comparé par EMPREINTE à celui du GPX publié. L'index ne
            // contient aucun tracé ; l'ancienne comparaison attendait un
            // `remote.realTrack` qui n'existe jamais → une retouche du seul tracé
            // (points de passage) n'était ni publiable ni annulable (30/10/2026).
            const publishedFp = await publishedFingerprintFor(remote);
            if (publishedFp && trackFingerprint(local.realTrack) !== publishedFp) {
                changes.push({
                    key: 'Tracé',
                    old: `${fingerprintPointCount(publishedFp)} pts`,
                    new: `${local.realTrack.length} pts`
                });
            }

            // Dénivelé (D+) : publié dans l'index depuis le 13/11/2026. Signalé
            // seulement quand le local EN A UN, différent : un circuit publié avant
            // ressort une fois ici et sa republication emmène le D+ ; une copie
            // locale sans D+ ne propose jamais de le retirer.
            const localAscend = publishedAscend(local.ascend);
            const remoteAscend = publishedAscend(remote.ascend);
            if (localAscend !== undefined && localAscend !== remoteAscend) {
                changes.push({
                    key: 'Dénivelé',
                    old: remoteAscend !== undefined ? `D+ ${remoteAscend} m` : '—',
                    new: `D+ ${localAscend} m`
                });
            }

            // Variante et points de passage : publiés depuis le 13/11/2026. Comme
            // le D+, signalés seulement quand la copie locale porte le champ (un
            // circuit publié avant ressort une fois ; sa republication les emmène).
            // Points retirés : la copie locale porte `null` → « aucun ».
            if (local.routing) {
                const l = publishedRouting(local.routing);
                const r = publishedRouting(remote.routing);
                if (!r || routingLabel(l) !== routingLabel(r)) {
                    changes.push({ key: 'Variante', old: r ? routingLabel(r) : '—', new: routingLabel(l) });
                }
            }
            if (local.waypoints !== undefined && !sameWaypoints(local.waypoints, remote.waypoints)) {
                const fmt = (w) => {
                    const n = waypointCount(publishedWaypoints(w));
                    return n ? `${n} point${n > 1 ? 's' : ''}` : 'aucun';
                };
                const oldTxt = fmt(remote.waypoints), newTxt = fmt(local.waypoints);
                changes.push({ key: 'Points de passage', old: oldTxt, new: newTxt === oldTxt ? `${newTxt} (déplacés)` : newTxt });
            }

            // GPX publié introuvable alors que l'index le cite (12/11/2026 : supprimé
            // par le renommage d'un circuit homonyme). Le republier le réécrit.
            const remoteFile = remote.file ? String(remote.file).split('/').pop() : null;
            if (publishedFiles && remoteFile && !publishedFiles.has(remoteFile)) {
                changes.push({ key: 'Fichier GPX', old: 'absent du dépôt', new: 'republié' });
            }

            if (changes.length > 0) {
                if (!renameTo) noteNameClash(changes, local, localCircuits, remoteCircuits);
                diffData.circuits.push({
                    id: local.id,
                    name: local.name,
                    changes: changes,
                    renameTo: renameTo || undefined,
                    renameFrom: renameTo ? local.name : undefined,
                    // Seulement des fiches corrigées depuis la publication : rien
                    // de local à annuler (admin-control-ui le dit sur la carte).
                    fromSteps: changes.every(ch => STEP_CHANGE_KEYS.has(ch.key) || (renameTo && ch.key === 'Nom')) || undefined,
                });
            }
        }
    }

    // 2. Supprimés
    remoteCircuits.forEach(remote => {
        // On considère un circuit supprimé s'il est absent localement OU marqué deleted
        const localMatch = localCircuits.find(l => String(l.id) === String(remote.id));

        if (!localMatch || localMatch.isDeleted) {
            diffData.circuits.push({
                id: remote.id,
                name: remote.name,
                changes: [{ key: 'STATUT', old: 'Actif', new: 'SUPPRESSION' }],
                isDeletion: true
            });
        }
    });

    diffData.stats.circuitsModified = diffData.circuits.length;

    // --- C. ANALYSE DES CIRCUITS VÉRIFIÉS (testedCircuits local vs tested.json remote) ---
    // Règle : admin qui coche "fait" sur un circuit officiel → testedCircuits[id] = true.
    // Au push CC, on publie l'ensemble courant → les users voient le bouclier vert.
    const localTested = state.testedCircuits || {};
    const localIds = new Set(Object.keys(localTested).filter(k => localTested[k] === true));
    const remoteIds = new Set(Object.keys(remoteTested).filter(k => remoteTested[k] === true));

    // Résolveur de nom pour affichage CC
    const allCircuits = [...(state.officialCircuits || []), ...(state.myCircuits || [])];
    const resolveName = (cid) => {
        const c = allCircuits.find(x => String(x.id) === String(cid));
        return c ? c.name : cid;
    };

    localIds.forEach(id => {
        if (!remoteIds.has(id)) {
            diffData.testedChanges.additions.push({ id, name: resolveName(id) });
        }
    });
    remoteIds.forEach(id => {
        if (!localIds.has(id)) {
            diffData.testedChanges.removals.push({ id, name: resolveName(id) });
        }
    });

    diffData.testedChanges.hasChanges =
        diffData.testedChanges.additions.length > 0 ||
        diffData.testedChanges.removals.length > 0;

    // Snapshot du payload exact à publier (utilisé par publishChanges)
    diffData.testedChanges.snapshot = { ...localTested };

    diffData.stats.testedChanged =
        diffData.testedChanges.additions.length + diffData.testedChanges.removals.length;

    // --- C bis. REJETS DE CANDIDATS EN ATTENTE (02/11/2026) ---
    // Plus poussés un par un (rejected-store.js) : ils partent à « Tout publier » et
    // comptent donc comme une modification. Un candidat n'est jamais dans `pois` ;
    // sans ce compteur, rejeter seul laissait « Tout est synchronisé ».
    diffData.stats.rejectedPending = pendingRejectedCount();

    // --- D. PHOTOS EN ATTENTE (blobs locaux admin, pas encore uploadés) ---
    // Chaque entrée pendingAdminPhotos[poiId] = [{id, blob, skipPublish?}, ...].
    // On expose les entrées complètes (pas juste un compteur) pour que l'UI
    // affiche une grille de miniatures avec cases à cocher (Chantier 2).
    // - skipPublish=true : photo conservée localement mais PAS poussée sur GitHub
    //   (usage : photos personnelles, admin veut les voir dans l'app seulement).
    // - Le compteur stats.pendingPhotoCount reflète uniquement les photos qui
    //   seront effectivement publiées au prochain Publier (skipPublish=false).
    const pendingPhotosMap = await getAllPendingAdminPhotos(mapId);
    for (const poiId of Object.keys(pendingPhotosMap)) {
        const list = pendingPhotosMap[poiId] || [];
        if (list.length === 0) continue;

        const entries = list.map(p => ({
            id: p.id,
            blob: p.blob,
            skipPublish: !!p.skipPublish
        }));
        diffData.pendingPhotos[poiId] = entries;

        const publishableCount = entries.filter(e => !e.skipPublish).length;
        diffData.stats.pendingPhotoCount += publishableCount;

        const current = state.loadedFeatures.find(f => getPoiId(f) === poiId);
        const name = current ? getPoiName(current) : poiId;

        // L'UI affiche la grille à partir de `pendingPhotos` sur l'item POI,
        // donc on n'ajoute PAS de ligne texte dans `changes[]` (évite le
        // doublon "Photos — N en attente" + grille).
        const existing = diffData.pois.find(p => p.id === poiId);
        if (existing) {
            existing.pendingPhotos = entries;
            existing.hasPendingPhotos = true;
        } else {
            diffData.pois.push({
                id: poiId,
                name,
                changes: [],
                pendingPhotos: entries,
                hasPendingPhotos: true,
            });
            diffData.stats.poisModified++;
        }
    }

    return diffData;
}

/**
 * Purge les entries orphelines de `adminDraft.pendingPois` — i.e. les POIs
 * pistés comme « modifiés » mais dont le diff réel est vide (changes.length===0).
 *
 * Cause typique : jusqu'au 18/10/2026, richEditor sauvegardait tous les champs
 * dans userData, même ceux qui matchent le patrimoine (il n'écrit plus que les
 * champs modifiés ; les overlays déjà remplis restent). `reconcileLocalChanges` voit alors une
 * userData « non vide » et crée une entry pendingPois. Mais `prepareDiffData`
 * compare valeur par valeur et n'incrémente pas stats → le badge dit 1 et le
 * dashboard dit « Tout est synchronisé ». Bug observé 20/05/2026 par Stefan,
 * blocait aussi le DM via le flag localStorage `hw_has_unpublished_changes`.
 *
 * Cette fonction :
 *  - Identifie les pendingPois sans représentation dans diffData.pois
 *    (en ignorant les types `creation`/`delete`/`migration` qui ont une
 *    sémantique indépendante du diff de valeurs)
 *  - Retire l'entry de pendingPois
 *  - Nettoie `state.userData[id]` : supprime les clés non-PERSONAL dont la
 *    valeur matche le patrimoine (sinon le prochain reconcile recrée l'entry).
 *    Persiste via savePoiData / deletePoiData.
 *  - Retourne la liste des IDs purgés (vide si rien à faire).
 *
 * À appeler APRÈS `prepareDiffData` (qui peuple diffData.originalFeatures).
 */
// Seuil de « raccourcissement significatif » : en dessous, c'est une reformulation
// ou une coquille corrigée, pas une perte. 20 caractères ≈ une demi-phrase.
const LOSS_SHRINK_CHARS = 20;

/**
 * Marque les changements qui FONT PERDRE du contenu déjà publié, pour qu'ils ne
 * ressemblent plus visuellement à une correction voulue.
 *
 * Pourquoi : le diff affiche fidèlement tous les champs modifiés, mais un champ
 * revenu en arrière (état local périmé, champ vidé par mégarde) s'affiche comme
 * n'importe quelle autre modification — perte silencieuse observée le 26/07 sur
 * « Mosquée de Midoun » (description raccourcie + Source vidée, publiées sans
 * être vues). On ne peut pas DEVINER l'intention de l'admin ; on peut en
 * revanche isoler les deux cas où du contenu disparaît :
 *   - `cleared`   : un champ rempli devient vide
 *   - `shortened` : le texte perd au moins LOSS_SHRINK_CHARS caractères
 * Une correction de même longueur (« مدنين » → « ميدون ») ne déclenche RIEN,
 * un enrichissement non plus → le signal reste rare, donc lisible.
 *
 * Mute `changes` (ajoute `loss`) et incrémente diffData.stats.contentLosses.
 * @param {Array<{key:string, old:*, new:*}>} changes
 */
export function annotateLosses(changes) {
    const asText = (v) => (v === undefined || v === null || v === '—') ? '' : String(v).trim();
    changes.forEach(c => {
        // `photos` est déjà résumé en « N photo(s) » et les suppressions de
        // photos passent par la grille dédiée → hors périmètre.
        if (c.rawKey === 'photos') return;
        const oldText = asText(c.old);
        const newText = asText(c.new);
        if (!oldText) return;                     // champ vide au départ : rien à perdre
        if (!newText) c.loss = 'cleared';
        else if (oldText.length - newText.length >= LOSS_SHRINK_CHARS) c.loss = 'shortened';
        if (c.loss) diffData.stats.contentLosses++;
    });
}

/**
 * Vrai si la valeur userData est STRICTEMENT identique à la version publiée —
 * seule condition pour la retirer de la base locale. Au moindre doute : false
 * (la valeur est gardée).
 *
 * Plus strict que prepareDiffData, volontairement (14/09/2026) : ce test
 * décide d'une SUPPRESSION réelle en base. Le diff compare les photos à leur
 * seul nombre et les objets en texte ; ici, photos, listes et objets doivent
 * être identiques élément par élément. `lat`/`lng` sont comparés à la géométrie
 * publiée, à 5 décimales comme le diff. Tolère « patrimoine absent + valeur
 * vide » (richEditor sauvegarde les chaînes vides).
 */
function isNoChangeAgainstOriginal(key, userVal, original) {
    if (key === 'lat' || key === 'lng') {
        const coords = original.geometry && original.geometry.coordinates;
        if (!Array.isArray(coords) || !Number.isFinite(parseFloat(userVal))) return false;
        const pub = key === 'lat' ? coords[1] : coords[0];
        return Number.isFinite(pub) && parseFloat(userVal).toFixed(5) === pub.toFixed(5);
    }
    const origVal = original.properties[key];
    if (Array.isArray(userVal) || Array.isArray(origVal) ||
        (userVal !== null && typeof userVal === 'object') ||
        (origVal !== null && typeof origVal === 'object')) {
        if (origVal === undefined) return Array.isArray(userVal) && userVal.length === 0;
        return JSON.stringify(userVal) === JSON.stringify(origVal);
    }
    const isDefaultEmpty = origVal === undefined &&
        (userVal === '' || userVal === 0 || userVal === '0' || userVal === null);
    if (isDefaultEmpty) return true;
    return String(origVal) === String(userVal);
}

export async function purgeOrphanPendingPois(adminDraft) {
    const purged = [];
    // Échec réseau lors du dernier prepareDiffData : originalFeatures est [] par
    // défaut, pas par confirmation. On ne purge rien tant qu'on n'a pas pu vérifier
    // pour de vrai — sinon toute suppression en attente serait prise pour un fantôme.
    if (diffData.fetchFailed) return purged;
    const originalFeatures = diffData.originalFeatures || [];
    const diffIds = new Set(diffData.pois.map(p => p.id));

    for (const id of Object.keys(adminDraft.pendingPois)) {
        const entry = adminDraft.pendingPois[id];
        // Ne pas toucher aux types qui ont leur propre sémantique sans diff de valeurs.
        if (entry.type === 'creation' || entry.type === 'migration') continue;
        // Suppression : une entrée sans original GitHub est un FANTÔME (POI jamais
        // publié — candidat supprimé au tri, custom local) → rien à supprimer côté
        // dépôt, on la purge. Une suppression d'un POI réellement publié reste
        // légitime → on la garde (prepareDiffData l'a déjà surfacée).
        if (entry.type === 'delete') {
            if (!originalFeatures.find(f => getPoiId(f) === id)) {
                delete adminDraft.pendingPois[id];
                purged.push(id);
            }
            continue;
        }
        // L'entry produit-elle un diff réel selon prepareDiffData ? Si oui, garder.
        if (diffIds.has(id)) continue;

        // Orphan définitif : prepareDiffData a vu 0 diff. On purge TOUJOURS
        // pendingPois (sinon le bug rebondit) + on essaie de nettoyer userData
        // pour empêcher reconcileLocalChanges de recréer l'orphelin au boot suivant.
        const original = originalFeatures.find(f => getPoiId(f) === id);
        const userData = state.userData && state.userData[id];

        if (userData && original) {
            // Clés à retirer : non personnelles ET strictement identiques au publié.
            const toRemove = Object.keys(userData).filter(key =>
                !PERSONAL_KEYS.includes(key) && key !== BASE_KEY &&
                isNoChangeAgainstOriginal(key, userData[key], original));
            if (toRemove.length > 0) {
                // Retrait CIBLÉ en base (relecture + suppression des seules clés
                // identifiées). Avant le 14/09/2026, l'écriture passait par
                // savePoiData, qui fusionne : rien n'était retiré en base, les clés
                // revenaient au boot et le lieu repassait « en attente » à chaque
                // ouverture du CC.
                await removePoiDataKeys(state.currentMapId, id, toRemove);
                // Mémoire alignée EN PLACE (feature.properties.userData pointe sur
                // le même objet).
                toRemove.forEach(key => { delete userData[key]; });
                pruneStamps(userData);
                if (Object.keys(userData).length === 0) delete state.userData[id];
            }
        }

        // TOUJOURS retirer de pendingPois — prepareDiffData a dit « 0 diff »,
        // l'entry n'a aucune raison de subsister. Si on échoue à nettoyer
        // userData (edge case), reconcileLocalChanges recréera l'entry à la
        // prochaine ouverture CC, mais cette purge la retirera à nouveau —
        // pas de blocage permanent comme avec l'ancien continue/suspect.
        delete adminDraft.pendingPois[id];
        purged.push(id);
    }

    return purged;
}

/**
 * Symétrique de purgeOrphanPendingPois, pour les CIRCUITS.
 * Un `pendingCircuits[id]` qui ne produit AUCUN diff réel (absent de
 * diffData.circuits après prepareDiffData) est un orphelin : typiquement un
 * circuit déjà publié mais resté flaggé dans le brouillon (la publication hors
 * « Tout publier » ne réinitialise pas le draft). reconcileLocalChanges ne
 * retire un pendingCircuit que s'il n'existe plus / sans tracé — JAMAIS sur la
 * seule absence de diff. Résultat sans cette purge : le badge du CC reste > 0
 * alors que le tableau de bord affiche « synchronisé » (bug observé 03/06/2026 :
 * badge=1 / CC vide après publication d'un circuit). Les créations et
 * modifications réelles sont, elles, présentes dans diffData.circuits → gardées.
 * Pas de userData à nettoyer : l'état d'un circuit vit dans state.myCircuits.
 * @param {{pendingCircuits?: Object}} adminDraft
 * @returns {string[]} ids des circuits purgés
 */
export function purgeOrphanPendingCircuits(adminDraft) {
    const purged = [];
    if (!adminDraft || !adminDraft.pendingCircuits) return purged;
    const diffIds = new Set((diffData.circuits || []).map(c => String(c.id)));
    for (const id of Object.keys(adminDraft.pendingCircuits)) {
        if (diffIds.has(String(id))) continue; // vrai diff → on garde
        delete adminDraft.pendingCircuits[id];
        purged.push(id);
    }
    return purged;
}
