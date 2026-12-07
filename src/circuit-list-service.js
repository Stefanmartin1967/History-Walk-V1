import { state } from './state.js';
import { getPoiId } from './data.js';
import { isCircuitCompleted } from './circuit.js';
import { getZoneFromCoords, getRealDistance, getOrthodromicDistance, getPoiProp } from './utils.js';
import L from 'leaflet';

/**
 * Nombre de lieux DISTINCTS non visités d'un circuit.
 * @param {object[]} pois Features du circuit (un lieu peut revenir, ex. boucle).
 * @returns {number}
 */
export function countUnseenPois(pois) {
    const unseen = new Set();
    for (const f of pois || []) {
        if (!f?.properties?.userData?.vu) unseen.add(getPoiId(f));
    }
    return unseen.size;
}

/**
 * Libellé « N lieux non vus » des cartes de circuit. Ne s'affiche que sur un
 * circuit marqué « fait » qui garde des lieux jamais vus (étape sautée, lieu
 * ajouté après la marche, lieu décoché) : sur un circuit à faire, presque tout
 * est non vu, le compteur ne serait que du bruit. Rien pour 0.
 * @param {object} circuit Circuit enrichi (getProcessedCircuits).
 * @returns {string} '' si rien à afficher.
 */
export function formatUnseenLabel(circuit) {
    const n = circuit?._unseenCount || 0;
    if (!circuit?._isCompleted || n <= 0) return '';
    return n === 1 ? '1 lieu non vu' : `${n} lieux non vus`;
}

/**
 * Returns a processed list of circuits ready for display (Merged, Filtered, Sorted, Enriched).
 * Used by both PC (Sidebar) and Mobile (Full View) to ensure consistency.
 *
 * @param {string} sortMode - 'date_desc', 'date_asc', 'dist_asc', 'dist_desc', 'proximity_asc'
 *                            proximity_asc : distance depuis state.homeLocation au premier POI du circuit.
 *                            Si homeLocation non défini, fallback silencieux en 'date_desc'.
 * @param {boolean} filterTodo - If true, only show uncompleted circuits
 * @param {string|null} filterZone - If provided, only show circuits in this zone
 * @param {string|null} filterPoiId - If provided, only show circuits containing this POI
 * @param {string} visibility - 'visible' (défaut, exclut hiddenCircuitIds) | 'hidden' (seulement
 *                              les cachés) | 'all' (tout, ignore la blacklist). Refonte V2 PR2.
 * @returns {Array} List of enriched circuit objects
 */
export function getProcessedCircuits(sortMode = 'date_desc', filterTodo = false, filterZone = null, filterPoiId = null, visibility = 'visible') {
    // 1. Data Prep : Fusion des circuits officiels et utilisateur (Sans doublons)
    // Filtre Mon Espace V2 (refonte 14/05/2026) : blacklist `hiddenCircuitIds`
    // applique aux deux types (officiels ET perso).
    //   - 'visible' (défaut)  : on exclut les cachés
    //   - 'hidden'            : on garde uniquement les cachés (mode revue)
    //   - 'all'               : on ignore la blacklist (tout afficher)
    const hidden = state.hiddenCircuitIds || [];
    const isHidden = (c) => hidden.includes(String(c.id));
    let passesVisibility;
    if (visibility === 'all') {
        passesVisibility = () => true;
    } else if (visibility === 'hidden') {
        passesVisibility = isHidden;
    } else {
        passesVisibility = (c) => !isHidden(c);
    }

    const officialCircuits = (state.officialCircuits || []).filter(passesVisibility);
    const localCircuits = (state.myCircuits || []).filter(c => {
        if (c.isDeleted) return false;

        // FILTRE DE SÉCURITÉ : On cache les "Fantômes" (Officiels en double ou Vides)
        if (c.isOfficial) return false; // Un local ne devrait jamais être 'official' (doublon DB)

        // Filtre visibilité (blacklist Mon Espace V2)
        if (!passesVisibility(c)) return false;

        // Version officielle du même id déjà listée → on ne double pas.
        // Par id SEULEMENT (décision Stefan, audit du 12/09/2026) : la comparaison
        // par nom masquait un circuit perso légitime dès qu'il portait le nom d'un
        // officiel — fréquent avec les noms auto « Circuit de A à B ».
        return !officialCircuits.some(off => String(off.id) === String(c.id));
    });

    const allCircuits = [...officialCircuits, ...localCircuits];

    // 2. Enrichment
    let enrichedCircuits = allCircuits.map(c => {
        // Validation des POIs
        const validPois = (c.poiIds || [])
            .map(id => state.loadedFeatures.find(f => getPoiId(f) === id))
            .filter(Boolean);

        // --- DISTANCE CALCULATION (Unified Logic) ---
        let distance = 0;

        // Priority 1: Real Track Geometry — la valeur la PLUS à jour, y compris
        // pour une édition admin pas encore publiée. Cet ordre était inversé :
        // la chaîne `distance` de l'index passait devant, si bien qu'une carte
        // pouvait annoncer 5,7 km quand le panneau du même circuit — qui, lui,
        // recalcule toujours depuis le tracé — affichait 7,7 (mesuré 12/09/2026).
        if (c.realTrack && c.realTrack.length > 0) {
            distance = getRealDistance(c);
        }

        // Priority 2: Official Distance String (e.g. "3.8 km") — indispensable
        // pour un officiel jamais ouvert : son realTrack est chargé en LAZY par
        // loadCircuitById (fetch du GPX), donc absent tant qu'on n'a pas consulté
        // la fiche. C'est le seul cas où l'index reste la meilleure source.
        if (distance === 0 && c.distance && typeof c.distance === 'string') {
            const parsed = parseFloat(c.distance.replace(',', '.').replace(/[^\d.]/g, ''));
            if (!isNaN(parsed) && parsed > 0) distance = parsed * 1000;
        }

        // Priority 3: Orthodromic (As the crow flies)
        if (distance === 0) {
            distance = getOrthodromicDistance(validPois);
        }

        // --- METADATA ---
        // Convention userData overlay : une recat admin (userData) prime sur la
        // catégorie patrimoine, via getPoiProp.
        const hasRestaurant = validPois.some(f => getPoiProp(f, 'Catégorie') === 'Restaurant');

        const isCompleted = isCircuitCompleted(c);

        // --- ZONE CALCULATION ---
        let zoneName = c.zone || "Inconnue"; // Default or stored
        if (validPois.length > 0) {
             const firstPoi = validPois[0];
             const [lng, lat] = firstPoi.geometry.coordinates;
             const computedZone = getZoneFromCoords(lat, lng);
             if (computedZone) zoneName = computedZone;
        } else if (c.realTrack && c.realTrack.length > 0) {
             const [lat, lng] = c.realTrack[0];
             const computedZone = getZoneFromCoords(lat, lng);
             if (computedZone) zoneName = computedZone;
        }

        // --- ICON DETERMINATION ---
        let iconName = 'bird';
        if ((c.realTrack && c.realTrack.length > 0) || c.hasRealTrack) {
            iconName = 'footprints';
        }

        // --- PROXIMITY FROM HOME (au premier POI du circuit) ---
        // Infinity = calcul impossible (home non défini ou pas de POI valide)
        // → ces circuits glissent en fin de liste quand on trie par proximité.
        let proximity = Infinity;
        const home = state.homeLocation;
        if (home && typeof home.lat === 'number' && typeof home.lng === 'number') {
            let startCoords = null;
            if (validPois.length > 0) {
                const [lng, lat] = validPois[0].geometry.coordinates;
                startCoords = { lat, lng };
            } else if (c.realTrack && c.realTrack.length > 0) {
                const [lat, lng] = c.realTrack[0];
                startCoords = { lat, lng };
            }
            if (startCoords) {
                proximity = L.latLng(home.lat, home.lng)
                    .distanceTo(L.latLng(startCoords.lat, startCoords.lng));
            }
        }

        return {
            ...c,
            _validPois: validPois,
            _dist: distance,
            // Virgule, comme le PC et la maquette de la carte du téléphone
            // (PR 4, 07/12/2026).
            _distDisplay: (distance / 1000).toFixed(1).replace('.', ',') + ' km',
            _hasRestaurant: hasRestaurant,
            _isCompleted: isCompleted,
            _zoneName: zoneName,
            _iconName: iconName,
            _poiCount: validPois.length,
            // Visited Count
            _visitedCount: validPois.filter(f => f.properties.userData?.vu).length,
            // Lieux distincts non vus (une boucle repasse par son départ) —
            // affiché sur les cartes des circuits « fait » (cf. formatUnseenLabel).
            _unseenCount: countUnseenPois(validPois),
            _proximityFromHome: proximity
        };
    });

    // 3. Filtering
    if (filterTodo) {
        enrichedCircuits = enrichedCircuits.filter(c => !c._isCompleted);
    }

    if (filterZone) {
        enrichedCircuits = enrichedCircuits.filter(c => c._zoneName === filterZone);
    }

    if (filterPoiId) {
        enrichedCircuits = enrichedCircuits.filter(c => c.poiIds && c.poiIds.includes(filterPoiId));
    }

    // 4. Sorting
    if (sortMode === 'proximity_asc') {
        // Tri par distance depuis le lieu de résidence (premier POI).
        // Circuits sans proximité calculable (_proximityFromHome = Infinity) vont en queue.
        // Si homeLocation n'est pas défini, TOUS sont Infinity → ordre d'entrée préservé
        // (l'UI doit dans ce cas afficher un message / rediriger vers Mon Espace).
        enrichedCircuits.sort((a, b) => a._proximityFromHome - b._proximityFromHome);
    } else if (sortMode === 'date_desc') {
        // Legacy: array reverse (officiels : ordre inverse du geojson, locaux : plus récents en premier).
        enrichedCircuits.reverse();
    } else if (sortMode === 'date_asc') {
        // Keep order
    } else if (sortMode === 'dist_asc') {
        enrichedCircuits.sort((a, b) => a._dist - b._dist);
    } else if (sortMode === 'dist_desc') {
        enrichedCircuits.sort((a, b) => b._dist - a._dist);
    }

    return enrichedCircuits;
}

/**
 * Calculates available zones and their circuit counts from the raw circuit list.
 * This logic mirrors how we enriched circuits above, but specifically for building the filter menu.
 *
 * @returns {Object} { zoneCounts: { "ZoneName": count }, sortedZones: ["ZoneName", ...] }
 */
export function getAvailableZonesFromCircuits() {
    // 1. Get Base List (Official + Local Unique)
    const officialCircuits = state.officialCircuits || [];
    const localCircuits = (state.myCircuits || []).filter(c => {
        if (c.isDeleted) return false;
        if (c.isOfficial) return false;
        // Par id seulement, comme getProcessedCircuits (cf. plus haut).
        return !officialCircuits.some(off => String(off.id) === String(c.id));
    });

    const allCircuits = [...officialCircuits, ...localCircuits];
    const zonesMap = {};

    allCircuits.forEach(c => {
        // Re-calculate zone (or trust stored property if consistent, but re-calc is safer)
        let zoneName = c.zone || null;

        if (!zoneName) {
            const validPois = (c.poiIds || [])
                .map(id => state.loadedFeatures.find(f => getPoiId(f) === id))
                .filter(Boolean);

            if (validPois.length > 0) {
                const firstPoi = validPois[0];
                const [lng, lat] = firstPoi.geometry.coordinates;
                zoneName = getZoneFromCoords(lat, lng);
            } else if (c.realTrack && c.realTrack.length > 0) {
                const [lat, lng] = c.realTrack[0];
                zoneName = getZoneFromCoords(lat, lng);
            }
        }

        if (zoneName) {
            zonesMap[zoneName] = (zonesMap[zoneName] || 0) + 1;
        }
    });

    return {
        zoneCounts: zonesMap,
        sortedZones: Object.keys(zonesMap).sort()
    };
}
