// circuit-starts.js — les drapeaux de départ des circuits, sur la carte d'essai
// du téléphone (mobile-map.js). PR 3 du chantier « carte du téléphone » (plan
// validé par Stefan le 07/12/2026 : « Oui, on part ») ; maquette de Claude
// Design, planches 01 et 02.
//
// Un drapeau terre cuite au départ de chaque circuit, c'est-à-dire à sa
// première étape : le lieu dont Heripia tire déjà sa zone et le tri
// « Proximité » (circuit-list-service.js). Ils se regroupent comme les
// pastilles des lieux, avec leur nombre : au zoom de l'île, 11 des 23 départs
// de Djerba en chevaucheraient un autre. Un groupe touché zoome ; des circuits
// qui partent du même lieu (deux à Djerba) s'écartent comme les lieux d'une
// pastille. Un drapeau seul touché ouvre son circuit.

import L from 'leaflet';

// Volet Leaflet des drapeaux, au-dessus des lieux (style/mobile-map.css).
const PANE = 'mmapStarts';

// Icône « flag » de Lucide (lucide 0.562), en ligne : le repère d'un drapeau
// se dessine sans passer par createIcons.
const FLAG_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"'
    + ' stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"'
    + ' aria-hidden="true"><path d="M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.333 2q2 0 3.067-.8'
    + 'A1 1 0 0 1 20 4v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 16c-3 0-5-2-8-2a6 6 0 0 0-4 1.528"/></svg>';

/**
 * Le départ d'un circuit : sa première étape ; à défaut, le début de son tracé.
 * @param {object} circuit circuit enrichi (getProcessedCircuits)
 * @returns {[number, number]|null} [lat, lng]
 */
export function circuitStart(circuit) {
    const first = circuit?._validPois?.[0]?.geometry?.coordinates;
    if (first) return [first[1], first[0]];
    const track = circuit?.realTrack?.[0];
    return track ? [track[0], track[1]] : null;
}

/**
 * Au moins un des lieux du circuit est dans cette partie de la carte.
 * @param {object} circuit circuit enrichi
 * @param {L.LatLngBounds} bounds
 * @returns {boolean}
 */
export function circuitPassesIn(circuit, bounds) {
    return (circuit?._validPois || []).some((f) => {
        const c = f?.geometry?.coordinates;
        return !!c && bounds.contains([c[1], c[0]]);
    });
}

/**
 * Le repère d'un drapeau, ou d'un groupe de drapeaux avec leur nombre. Il est
 * planté au-dessus de l'icône du lieu de départ, qui reste visible dessous.
 * @param {number} count
 * @param {boolean} [onPoint] le pied sur le point, sans lieu dessous
 */
export function startFlagIcon(count, onPoint = false) {
    const n = count > 1 ? `<b>${count}</b>` : '';
    return L.divIcon({
        className: onPoint ? 'mmap-start is-on-point' : 'mmap-start',
        html: `<span class="mmap-start-in"><span class="mmap-start-flag">${FLAG_SVG}${n}</span>`
            + '<span class="mmap-start-pole"></span></span>',
        // Repère sans taille, posé sur le point : le drapeau, de largeur
        // variable avec son nombre, se place en CSS au-dessus de lui.
        iconSize: [0, 0],
        iconAnchor: [0, 0],
    });
}

/**
 * Le drapeau du départ d'un seul circuit, sur son écran (circuit-screen.js,
 * PR 4) : le même repère, qu'on ne touche pas.
 * @param {L.Map} map
 * @param {[number, number]} latlng
 * @param {{onPoint?: boolean}} [opts] onPoint : planté sur le point lui-même,
 *   sans lieu dessous (« Commencer ici »)
 * @returns {L.Marker} à ajouter à un calque
 */
export function startFlagMarker(map, latlng, { onPoint = false } = {}) {
    if (!map.getPane(PANE)) map.createPane(PANE);
    return L.marker(latlng, {
        icon: startFlagIcon(1, onPoint),
        pane: PANE,
        interactive: false,
        keyboard: false,
    });
}

/**
 * La couche des drapeaux sur la carte.
 * @param {L.Map} map
 * @param {(id: string) => void} onCircuit un drapeau seul touché
 * @returns {{ show: (circuits: object[]) => void, setVisible: (on: boolean) => void, remove: () => void }}
 */
export function createStartLayer(map, onCircuit) {
    if (!map.getPane(PANE)) map.createPane(PANE);
    // Mêmes réglages que les pastilles des lieux (mobile-map.js, buildPlaces).
    const group = L.markerClusterGroup({
        clusterPane: PANE,
        spiderfyOnMaxZoom: true,
        showCoverageOnHover: false,
        maxClusterRadius: 50,
        iconCreateFunction: (cluster) => startFlagIcon(cluster.getChildCount()),
    }).addTo(map);
    return {
        show(circuits) {
            group.clearLayers();
            const markers = [];
            (circuits || []).forEach((circuit) => {
                const start = circuitStart(circuit);
                if (!start) return;
                const marker = L.marker(start, {
                    icon: startFlagIcon(1),
                    pane: PANE,
                    title: circuit.name,
                });
                marker.on('click', () => onCircuit(circuit.id));
                markers.push(marker);
            });
            group.addLayers(markers);
        },
        /** L'écran d'un circuit cache les drapeaux des autres (PR 4). */
        setVisible(on) {
            if (on) group.addTo(map);
            else group.remove();
        },
        remove() {
            group.remove();
        },
    };
}
