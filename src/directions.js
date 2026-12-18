// directions.js — « Itinéraire » : rejoindre en voiture le départ d'un circuit
// avec l'appli de navigation du téléphone (demandé par Stefan après l'essai de
// la Belle-Motte, 18/12/2026).
//
// Android : un lien geo:, qui laisse choisir l'appli (Maps, OsmAnd, Waze…),
// comme l'appli des marches ADEPS ; si une appli a été retenue « toujours »,
// Android l'ouvre d'office. iPhone : geo: n'y existe pas, Plans d'Apple en
// itinéraire. Ailleurs (PC) : Google Maps en itinéraire.

import { isIOS } from './install-pwa-banner.js';

/**
 * @param {Navigator} [nav]
 * @returns {'android'|'ios'|'other'}
 */
export function directionsPlatform(nav = window.navigator) {
    if (isIOS(nav)) return 'ios';
    if (/Android/i.test(nav.userAgent || '')) return 'android';
    return 'other';
}

/**
 * Le lien de l'itinéraire vers un point.
 * @param {number} lat
 * @param {number} lng
 * @param {string} [label] le nom montré par l'appli (Android)
 * @param {'android'|'ios'|'other'} [platform]
 * @returns {string}
 */
export function directionsUrl(lat, lng, label = '', platform = directionsPlatform()) {
    const ll = `${Number(lat).toFixed(6)},${Number(lng).toFixed(6)}`;
    if (platform === 'android') {
        // Parenthèses du libellé : encodées, elles fermeraient le libellé.
        const name = label ? `(${encodeURIComponent(label).replace(/\(/g, '%28').replace(/\)/g, '%29')})` : '';
        return `geo:${ll}?q=${ll}${name}`;
    }
    if (platform === 'ios') return `https://maps.apple.com/?daddr=${ll}&dirflg=d`;
    return `https://www.google.com/maps/dir/?api=1&destination=${ll}&travelmode=driving`;
}

/**
 * Ouvre l'itinéraire vers un point dans l'appli de navigation.
 * @param {number[]} point [lat, lng]
 * @param {string} [label]
 */
export function openDirections(point, label = '') {
    if (!Array.isArray(point) || !Number.isFinite(point[0]) || !Number.isFinite(point[1])) return;
    const platform = directionsPlatform();
    const url = directionsUrl(point[0], point[1], label, platform);
    // geo: n'ouvre pas d'onglet : le téléphone passe la main à l'appli choisie.
    if (platform === 'android') window.location.href = url;
    else window.open(url, '_blank', 'noopener,noreferrer');
}
