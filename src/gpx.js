// gpx.js
import { APP_VERSION } from './state.js';
import { withCircuitSignature } from './circuit-description.js';
import { gpxStepsOf } from './gpx-steps.js';
import { showToast } from './toast.js';
import { downloadFile, escapeXml, getAccessPoint } from './utils.js';

// ─── GÉNÉRATION GPX ──────────────────────────────────────────────────────────

/**
 * Ancre de tracé d'un POI pour les <trkpt> du « vol d'oiseau » (Cas B).
 * Renvoie le POINT D'ACCÈS au tracé (`accessPoint`, [lon, lat]) s'il est défini
 * et valide, sinon les coordonnées réelles du POI. Le point d'accès est un champ
 * public OPTIONNEL posé par l'admin sur la voie la plus proche, pour les POI
 * « hors voie » (bâtiment isolé) : GPX Studio peut alors router jusqu'à un point
 * réellement sur une route, sans ignorer le POI. Le <wpt> (marqueur), lui, reste
 * TOUJOURS sur les vraies coordonnées du POI.
 */
function trackAnchorOf(feature) {
    return getAccessPoint(feature) || feature.geometry.coordinates; // [lon, lat]
}

/**
 * Génère la chaîne GPX.
 *  - Cas A (realTrack fourni) : <trkpt> = trace réelle (importée de GPX Studio).
 *  - Cas B (pas de realTrack) : <trkpt> = ancre de tracé de chaque POI
 *    (cf. trackAnchorOf : point d'accès si défini, sinon coords réelles). Lignes
 *    droites « vol d'oiseau » qu'on affine ensuite dans GPX Studio. Pas de
 *    pré-snap routier (l'ancien snap OSRM voiture décalait l'ancre hors du POI et
 *    faisait ignorer le POI par GPX Studio).
 */
export function generateGPXString(circuit, id, name, description, realTrack = null) {
    // <wpt> : toujours les coordonnées réelles du POI (repère visuel fidèle).
    // Nom, « info GPX » (<desc>, visible côté Wikiloc / GPX Studio) et lien
    // Source : une seule définition, partagée avec le Centre de contrôle qui
    // compare ces étapes à celles du GPX publié (gpx-steps.js).
    const waypointsXML = gpxStepsOf(circuit).map(step => {
        const linkXML = step.link ? `
      <link href="${escapeXml(step.link)}">
        <text>Lien vers le site</text>
      </link>` : '';
        return `
    <wpt lat="${step.lat}" lon="${step.lon}">
      <name>${escapeXml(step.name)}</name>
      <desc>${escapeXml(step.desc)}</desc>${linkXML}
    </wpt>`;
    }).join('');

    // Pas de <ele> : l'app ne connaît pas l'altitude des points (le D+ vient de
    // BRouter et vit dans l'index, `ascend`). Un <ele>0</ele> ferait croire à
    // un circuit plat aux logiciels qui lisent les altitudes ; <ele> est
    // facultatif dans le format GPX.
    let trackpointsXML = '';

    if (realTrack && realTrack.length > 0) {
        // Cas A : Trace réelle importée → format [lat, lon]
        trackpointsXML = realTrack.map(coord =>
            `<trkpt lat="${coord[0]}" lon="${coord[1]}"/>`
        ).join('\n      ');
    } else {
        // Cas B : Tracé direct POI→POI. Ancre de chaque POI = son point d'accès
        // au tracé s'il existe, sinon ses coords réelles (cf. trackAnchorOf).
        const coords = circuit.map(f => trackAnchorOf(f)); // [lon, lat]
        trackpointsXML = coords.map(([lon, lat]) =>
            `<trkpt lat="${lat}" lon="${lon}"/>`
        ).join('\n      ');
    }

    // NOUVELLE STRUCTURE V5 : ID dans <link><text> pour persistance GPX Studio
    const metadataXML = `
    <metadata>
        <name>${escapeXml(name)}</name>
        <desc>Circuit généré par Heripia — heripia.com</desc>
        <link href="https://heripia.com/">
            <text>Heripia [HW-ID:${id}]</text>
        </link>
    </metadata>`;

    return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Heripia ${APP_VERSION}" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">${metadataXML}${waypointsXML}<trk><name>${escapeXml(name)}</name><desc><![CDATA[${withCircuitSignature(description)}]]></desc><trkseg>${trackpointsXML}</trkseg></trk></gpx>`;
}

export async function generateAndDownloadGPX(circuit, id, name, description, realTrack = null) {
    const gpxContent = generateGPXString(circuit, id, name, description, realTrack);
    downloadFile(`${name}.gpx`, gpxContent, 'application/gpx+xml');
    showToast('GPX exporté ✓', 'success', 2500);
}

