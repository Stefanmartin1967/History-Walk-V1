// destination-frame.js — le cadre d'une destination, calculé à partir de ses lieux.
//
// Décision de Stefan (06/12/2026, « Oui, calculé ») : le cadre suit les lieux au
// lieu d'être tenu à la main dans destinations.json. Le cadre enregistré de la
// Wallonie couvrait 25 km sur 25 autour de Charleroi, quand ses lieux en couvrent
// 75 sur 75 ; celui de Hammamet laissait 37 lieux sur 155 dehors. Calculé, il suit
// de lui-même quand une destination grandit.
//
// Il sert à la vue de départ du PC et à « Recentrer la vue » (map.js), puis à la
// future carte du téléphone. Le cadre enregistré (`bounds`) reste pour Scout, qui
// cherche au-delà des lieux qu'on a, et pour une destination encore vide.
//
// Lieux comptés : ceux qu'un visiteur voit, c'est-à-dire ceux du fichier de la
// destination, sauf les lieux « Existence à confirmer », qui lui sont masqués.
// Les lieux créés sur l'appareil n'en font pas partie : le cadre est le même pour
// tous. Aucun tri des lieux isolés : un lieu mal placé élargit le cadre, ce qui le
// montre tout de suite.
//
// Module feuille (state + utils).
import { state } from './state.js';
import { getPoiId } from './utils.js';

/**
 * Cadre [[sud, ouest], [nord, est]] des lieux donnés, ou null s'il n'y en a
 * aucun. Ne compte que les points, sans les lieux « Existence à confirmer »
 * (valeur du fichier : c'est ce que voit un visiteur).
 * @param {Array<object>} features
 * @returns {[[number, number], [number, number]] | null}
 */
export function computeDestinationFrame(features) {
    let south = Infinity;
    let west = Infinity;
    let north = -Infinity;
    let east = -Infinity;
    for (const feature of features || []) {
        if (feature?.geometry?.type !== 'Point') continue;
        if (feature.properties?.introuvableCarte) continue;
        const [lng, lat] = feature.geometry.coordinates || [];
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        south = Math.min(south, lat);
        north = Math.max(north, lat);
        west = Math.min(west, lng);
        east = Math.max(east, lng);
    }
    return Number.isFinite(south) ? [[south, west], [north, east]] : null;
}

/**
 * Cadre de la destination active : ses lieux chargés, sans ceux créés sur cet
 * appareil.
 * @returns {[[number, number], [number, number]] | null}
 */
export function currentDestinationFrame() {
    const localIds = new Set((state.customFeatures || []).map(getPoiId));
    return computeDestinationFrame((state.loadedFeatures || []).filter(f => !localIds.has(getPoiId(f))));
}
