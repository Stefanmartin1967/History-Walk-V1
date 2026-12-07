// gps-puck.js — le point bleu de la position, sur une carte du téléphone.
//
// Sorti de mobile-follow.js le 06/12/2026 pour servir aussi à la nouvelle carte
// (mobile-map.js). Dessin : style/mobile-follow.css (§ 5), couleur « position de
// l'appareil » volontairement hors thème, qui se détache du tracé.
import L from 'leaflet';

/** divIcon centré sur la position : boîte de 84 px, halo, pulsation, point. */
export function gpsPuckIcon() {
    return L.divIcon({
        className: 'gps-marker',
        html: '<div class="gps-puck"><div class="gps-halo"></div><div class="gps-pulse"></div><div class="gps-dot"></div></div>',
        iconSize: [84, 84],
        iconAnchor: [42, 42],
    });
}
