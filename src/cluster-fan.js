// cluster-fan.js — les petits ronds s'ouvrent sur place, pendant la création
// d'un circuit, sur PC (remarque de Stefan, 26/12/2026 : le clic sépare les
// lieux, « mais zoome sur cette mini zone »).
//
// Peu de lieux, proches les uns des autres : ils s'écartent en éventail autour
// du rond, la carte ne bouge pas, et on les ajoute l'un après l'autre. Un
// groupe plus gros, ou étalé vu de loin : le zoom, comme en consultation. Le
// panneau « Itinéraire » garde aussi le zoom quand on y pose des points précis.

import { state } from './state.js';

const FAN_MAX_PLACES = 8;     // au-delà, l'éventail devient une spirale illisible
const FAN_MAX_METERS = 1000;  // plus étalé : zoomer dit mieux où sont les lieux
const FAN_SPREAD = 1.8;       // les icônes font 44 px : à 1, elles se chevauchent

/** Un clic sur un lieu l'ajoute-t-il au circuit ? (brouillon, ou circuit qu'on modifie) */
export function isPickingPlaces() {
    return !!state.isCircuitCreationMode && (!state.activeCircuitId || !!state.editingMode);
}

/** … tout de suite ? Panneau « Itinéraire » ouvert : avec « Ajouter un lieu » seulement. */
export function canAddPlace() {
    return isPickingPlaces() && (!state.routePanelOpen || !!state.routeAddPlace);
}

/** Ce rond s'ouvre-t-il sur place ? */
export function fansOut(cluster) {
    if (!canAddPlace()) return false;
    if (cluster.getChildCount() > FAN_MAX_PLACES) return false;
    const b = cluster.getBounds();
    return b.getSouthWest().distanceTo(b.getNorthEast()) <= FAN_MAX_METERS;
}

/**
 * À brancher AVANT d'ajouter le groupe à la carte : markercluster y pose son
 * propre clic, qui lit ses options juste après.
 */
export function bindClusterFan(group) {
    group.on('clusterclick clusterkeypress', (e) => {
        if (e.type === 'clusterkeypress' && e.originalEvent?.keyCode !== 13) return;
        const fan = fansOut(e.layer);
        group.options.zoomToBoundsOnClick = !fan;
        group.options.spiderfyDistanceMultiplier = fan ? FAN_SPREAD : 1;
        if (fan) e.layer.spiderfy();
    });
    return group;
}
