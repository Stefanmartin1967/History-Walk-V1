// destination-frame.js — le cadre d'une destination, calculé à partir de ses lieux.
//
// Décision de Stefan (06/12/2026, « Oui, calculé ») : le cadre suit les lieux au
// lieu d'être tenu à la main dans destinations.json. Le cadre enregistré de la
// Wallonie couvrait 25 km sur 25 autour de Charleroi, quand ses lieux validés
// s'étendent déjà sur 55 km d'ouest en est ; celui de Hammamet laissait 37 lieux
// sur 155 dehors. Calculé, il suit de lui-même quand une destination grandit.
//
// Il sert à la vue de départ du PC et à « Recentrer la vue » (map.js), et à la
// nouvelle carte du téléphone (mobile-map.js) : sa vue de départ, et le message
// « loin » quand la position est à plus de 10 km du cadre (décision du
// 06/12/2026), qui donne la distance au lieu le plus proche. Le cadre enregistré
// (`bounds`) reste pour Scout, qui cherche au-delà des lieux qu'on a, et pour une
// destination encore vide.
//
// Lieux comptés : ceux qu'un visiteur voit, c'est-à-dire ceux du fichier de la
// destination, sauf :
//   - les lieux « Existence à confirmer », qui lui sont masqués ;
//   - les lieux du Scout à valider : la publication d'une destination publiée les
//     écarte (admin-geojson.js) et un brouillon n'est ouvert qu'à l'admin, donc un
//     visiteur ne les voit jamais. En Wallonie (brouillon), 2 606 lieux sur 2 702
//     le sont encore le 06/12/2026 : le cadre suit ses 95 lieux validés.
// Valeurs du fichier, pas celles de l'appareil : le cadre est le même pour tous,
// au démarrage comme après. Les lieux créés sur l'appareil ne comptent pas non
// plus. Aucun tri des lieux isolés : un lieu mal placé élargit le cadre, ce qui le
// montre tout de suite.
//
// Module feuille (state + utils).
import { state } from './state.js';
import { getPoiId, calculateDistance } from './utils.js';

// Un lieu du cadre : un point aux coordonnées valides, ni « Existence à
// confirmer » ni lieu du Scout à valider (valeurs du fichier).
function isFramePlace(feature) {
    if (feature?.geometry?.type !== 'Point') return false;
    if (feature.properties?.introuvableCarte || feature.properties?.candidate) return false;
    const [lng, lat] = feature.geometry.coordinates || [];
    return Number.isFinite(lat) && Number.isFinite(lng);
}

/**
 * Cadre [[sud, ouest], [nord, est]] des lieux donnés, ou null s'il n'y en a
 * aucun. Ne compte que les points, sans les lieux « Existence à confirmer » ni
 * les lieux du Scout à valider (valeurs du fichier : ce que voit un visiteur).
 * @param {Array<object>} features
 * @returns {[[number, number], [number, number]] | null}
 */
export function computeDestinationFrame(features) {
    let south = Infinity;
    let west = Infinity;
    let north = -Infinity;
    let east = -Infinity;
    for (const feature of features || []) {
        if (!isFramePlace(feature)) continue;
        const [lng, lat] = feature.geometry.coordinates;
        south = Math.min(south, lat);
        north = Math.max(north, lat);
        west = Math.min(west, lng);
        east = Math.max(east, lng);
    }
    return Number.isFinite(south) ? [[south, west], [north, east]] : null;
}

/**
 * Les lieux qui font le cadre de la destination active : ses lieux chargés,
 * sans ceux créés sur cet appareil.
 * @returns {Array<object>}
 */
export function currentDestinationPlaces() {
    const localIds = new Set((state.customFeatures || []).map(getPoiId));
    return (state.loadedFeatures || []).filter(f => !localIds.has(getPoiId(f)) && isFramePlace(f));
}

/**
 * Cadre de la destination active : ses lieux chargés, sans ceux créés sur cet
 * appareil.
 * @returns {[[number, number], [number, number]] | null}
 */
export function currentDestinationFrame() {
    return computeDestinationFrame(currentDestinationPlaces());
}

/**
 * Distance en mètres d'un point au cadre : jusqu'à son bord le plus proche, 0
 * dedans.
 * @param {[number, number]} latLng [lat, lng]
 * @param {[[number, number], [number, number]] | null} frame
 * @returns {number}
 */
export function distanceToFrame([lat, lng], frame) {
    if (!frame) return 0;
    const [[south, west], [north, east]] = frame;
    const edgeLat = Math.min(north, Math.max(south, lat));
    const edgeLng = Math.min(east, Math.max(west, lng));
    return calculateDistance(lat, lng, edgeLat, edgeLng);
}

/**
 * Distance en mètres d'un point au lieu le plus proche parmi `places`
 * (Infinity sans lieu).
 * @param {[number, number]} latLng [lat, lng]
 * @param {Array<object>} places
 * @returns {number}
 */
export function nearestPlaceDistance([lat, lng], places) {
    let best = Infinity;
    for (const place of places || []) {
        const [placeLng, placeLat] = place.geometry.coordinates;
        best = Math.min(best, calculateDistance(lat, lng, placeLat, placeLng));
    }
    return best;
}
