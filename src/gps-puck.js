// gps-puck.js — le point bleu de la position, sur une carte du téléphone.
//
// Sorti de mobile-follow.js le 06/12/2026 pour servir aussi à la nouvelle carte
// (mobile-map.js). Dessin : style/mobile-follow.css (§ 5), couleur « position de
// l'appareil » volontairement hors thème, qui se détache du tracé.
import L from 'leaflet';
import { turnBetween } from './walk-course.js';

/** divIcon centré sur la position : boîte de 84 px, halo, pulsation, point. */
export function gpsPuckIcon() {
    return L.divIcon({
        className: 'gps-marker',
        html: '<div class="gps-puck"><div class="gps-halo"></div><div class="gps-beam"></div><div class="gps-way"><svg viewBox="0 0 20 14" aria-hidden="true"><path d="M10 1.5 L18 12.5 Q10 9 2 12.5 Z"/></svg></div><div class="gps-pulse"></div><div class="gps-dot"></div></div>',
        iconSize: [84, 84],
        iconAnchor: [42, 42],
    });
}

/**
 * Le sens, autour du point : un faisceau (vers où le téléphone est tourné) ou
 * une flèche (le sens de la marche). Compté depuis le nord de la carte : il
 * tourne avec elle.
 * @param {HTMLElement|null|undefined} el l'élément du marqueur
 * @param {{kind: 'beam'|'walk', deg: number, half?: number}|null} way
 */
export function setPuckWay(el, way) {
    const puck = el?.querySelector('.gps-puck');
    if (!puck) return;
    puck.classList.toggle('has-beam', way?.kind === 'beam');
    puck.classList.toggle('has-way', way?.kind === 'walk');
    if (!way) return;
    // Sans retour à zéro : de 350 à 10, il tourne de 20, pas de 340.
    const before = parseFloat(puck.style.getPropertyValue('--way')) || 0;
    const deg = before + turnBetween(((before % 360) + 360) % 360, way.deg);
    if (Math.abs(deg - before) >= 1) puck.style.setProperty('--way', `${Math.round(deg)}deg`);
    if (way.half) puck.style.setProperty('--half', `${Math.round(way.half / 4) * 4}deg`);
}
