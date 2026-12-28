// zone-list.js — la liste des zones, rangée par commune : chaque commune se
// déplie sur ses localités (Stefan, 28/12/2026). On choisit toute la commune
// (« Charleroi ») ou une seule localité (« Jumet »). La même au téléphone
// (map-filters.js, circuit-filters.js) et sur PC (zone-picker.js). Une
// destination sans communes (Djerba) garde sa liste simple.

import { communeOfZone, wholeCommune } from './zones.js';
import { escapeHtml } from './utils.js';
import { foldForSearch } from './text-search.js';

export const ZONE_FIELD_FROM = 10; // une liste courte se lit d'un coup d'œil, sans champ pour taper

const byLabel = (a, b) => a.label.localeCompare(b.label, 'fr');

/**
 * @param {Object<string, number>} counts nombre de lieux (ou de circuits) par zone
 * @returns {{value: string, label: string, count: number, places: {value: string, label: string, count: number}[]}[]}
 *   une ligne par commune ou zone ; `places` : ses localités, vide si rien à déplier
 */
export function groupZones(counts) {
    const communes = new Map();
    const rows = [];
    Object.entries(counts).forEach(([zone, count]) => {
        const commune = communeOfZone(zone);
        if (!commune) { rows.push({ value: zone, label: zone, count, places: [] }); return; }
        if (!communes.has(commune)) communes.set(commune, []);
        // « Saint-Denis (Mons) » sous Mons : « Saint-Denis ».
        communes.get(commune).push({ value: zone, label: zone.replace(` (${commune})`, ''), count });
    });
    communes.forEach((places, commune) => {
        // Rien que la localité du même nom : une ligne suffit.
        if (places.length === 1 && places[0].label === commune) { rows.push({ ...places[0], places: [] }); return; }
        rows.push({
            value: wholeCommune(commune),
            label: commune,
            count: places.reduce((n, p) => n + p.count, 0),
            places: places.sort(byLabel),
        });
    });
    return rows.sort(byLabel);
}

/**
 * Les zones dont le nom contient ce qu'on tape : les communes et les localités,
 * celles-ci suivies de leur commune (`hint`). Ce qui commence par ces lettres
 * d'abord ; la commune avant sa localité du même nom.
 */
export function findZones(groups, typed) {
    const q = foldForSearch(typed);
    const starts = (z) => foldForSearch(z.label).startsWith(q);
    return groups.flatMap((g) => [
        { ...g, hint: g.places.length ? 'commune' : '' },
        ...g.places.map((p) => ({ ...p, hint: g.label })),
    ]).filter((z) => foldForSearch(z.label).includes(q))
        .sort((a, b) => starts(b) - starts(a) || byLabel(a, b));
}

/** Les communes dépliées dans `host`, à redonner après un nouveau dessin. */
export function openCommunes(host) {
    return [...host.querySelectorAll('[data-unfold][aria-expanded="true"]')].map((b) => b.dataset.unfold);
}

/** Le bouton touché déplie ou replie sa commune. false si ce n'en est pas un. */
export function toggleCommune(target) {
    const btn = target.closest('[data-unfold]');
    if (!btn) return false;
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    btn.closest('.zone-commune').nextElementSibling.hidden = !open;
    return true;
}

/**
 * Les lignes. `row(entry, isOn)` dessine le bouton d'une zone, au téléphone ou
 * sur PC ; la commune de la zone choisie est dépliée d'office.
 */
export function zoneRowsHtml(groups, current, open, row) {
    return groups.map((g) => {
        if (!g.places.length) return row(g, g.value === current);
        const unfolded = open.includes(g.label) || g.places.some((p) => p.value === current);
        return `<div class="zone-commune">${row(g, g.value === current)}<button type="button" class="zone-unfold"
                data-unfold="${escapeHtml(g.label)}" aria-expanded="${unfolded}" aria-label="Localités de ${escapeHtml(g.label)}"><i data-lucide="chevron-down"></i></button></div>
            <div class="zone-places"${unfolded ? '' : ' hidden'}>${g.places.map((p) => row(p, p.value === current)).join('')}</div>`;
    }).join('');
}

/** Une ligne au téléphone (onglets Lieux et Circuits). */
export const phoneZoneRow = ({ value, label, count, hint }, isOn, icon = 'map-pin') => (
    `<button type="button" class="ms-zone-item${isOn ? ' is-on' : ''}" data-zone="${escapeHtml(value)}">`
    + `<span class="ms-zone-label"><i data-lucide="${icon}"></i><span>${escapeHtml(label)}${hint ? ` <small>${escapeHtml(hint)}</small>` : ''}</span></span>`
    + (count != null ? `<span class="ms-zone-count">${count}</span>` : '')
    + '</button>'
);
