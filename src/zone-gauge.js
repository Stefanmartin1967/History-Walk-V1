// zone-gauge.js — la jauge « Et autour » (0 à 10 km, zone-around.js), la même à
// deux endroits : sous la zone dans le panneau Filtres, là où on la cherche
// (Stefan, 26/12/2026), et dans la bande « Filtres actifs » panneau fermé.
//
// Chacune se redessine à data:filtered : ce qu'on règle à l'une se lit à l'autre.

import { state } from './state.js';
import { applyFilters, getFilteredFeatures } from './data.js';
import { AROUND_MAX_KM, getZoneAroundKm, hasZoneOutline, setZoneAroundKm } from './zone-around.js';
import { escapeXml } from './utils.js';

const aroundText = (km, count) => `${String(km).replace('.', ',')} km · ${count} ${count > 1 ? 'lieux' : 'lieu'}`;

/** La jauge, ou rien sans zone choisie (ou sans limite connue). */
export function zoneGaugeHtml(count) {
    const zone = state.activeFilters?.zone;
    if (!hasZoneOutline(zone)) return '';
    const km = getZoneAroundKm();
    return `<label class="hw-zone-around" title="Montrer aussi les lieux proches de la limite de la zone">
        <span>Et autour</span>
        <input type="range" data-around min="0" max="${AROUND_MAX_KM}" step="0.5" value="${km}"
               aria-label="Et autour de ${escapeXml(zone)}" aria-valuetext="${aroundText(km, count)}">
        <output>${aroundText(km, count)}</output>
    </label>`;
}

/** Redessine `el` par `draw` ; les flèches du clavier restent sur sa jauge. */
export function keepGaugeFocus(el, draw) {
    const onGauge = el.contains(document.activeElement) && document.activeElement.matches('[data-around]');
    draw();
    if (onGauge) el.querySelector('[data-around]')?.focus();
}

/** À poser une fois sur l'élément qui contient la jauge. */
export function bindZoneGauge(el) {
    // On glisse : le nombre de lieux suit. On lâche : la carte suit.
    el.addEventListener('input', (e) => {
        if (!e.target.matches('[data-around]')) return;
        const km = Number(e.target.value);
        setZoneAroundKm(km);
        const text = aroundText(km, getFilteredFeatures().length);
        e.target.setAttribute('aria-valuetext', text);
        el.querySelector('.hw-zone-around output').textContent = text;
    });
    el.addEventListener('change', (e) => {
        if (!e.target.matches('[data-around]')) return;
        setZoneAroundKm(Number(e.target.value));
        applyFilters();
    });
}
