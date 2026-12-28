// phone-zones.js — la zone dans la fenêtre « Filtres » du téléphone, la même
// dans ses deux onglets (map-filters.js, circuit-filters.js) : la zone choisie,
// qu'on touche pour la liste, avec un champ pour taper, comme sur PC
// (zone-picker.js ; Stefan, 28/12/2026 : plus de 70 communes en Wallonie).

import { state } from './state.js';
import { ZONE_FIELD_FROM, findZones, groupZones, openCommunes, phoneZoneRow, zoneRowsHtml } from './zone-list.js';
import { zoneWithAround } from './zone-around.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';

function rowsHtml({ counts, total }, unfolded, typed = '') {
    const current = state.activeFilters?.zone || null;
    const groups = groupZones(counts);
    if (typed.trim()) {
        return findZones(groups, typed).map((z) => phoneZoneRow(z, z.value === current)).join('')
            || '<p class="mf-zone-none">Aucune zone à ce nom.</p>';
    }
    return phoneZoneRow({ value: '', label: 'Toutes les zones', count: total }, !current, 'globe')
        + zoneRowsHtml(groups, current, unfolded, phoneZoneRow);
}

/**
 * @param {{counts: Object<string, number>, total: number}} data nombres par zone
 * @param {boolean} isOpen la liste est dépliée
 * @param {HTMLElement} host l'onglet, pour garder ses communes dépliées
 */
export function phoneZonesHtml(data, isOpen, host) {
    const current = state.activeFilters?.zone || null;
    const field = Object.keys(data.counts).length < ZONE_FIELD_FROM ? '' : `<input type="search" class="mf-zone-field"
            placeholder="Taper une zone…" aria-label="Chercher une zone" autocomplete="off" enterkeyhint="done">`;
    return `<div class="lbl">Zone</div>
        <button type="button" class="mf-zone-select${current ? ' is-on' : ''}" data-zones aria-expanded="${isOpen}">
            <i data-lucide="${current ? 'map-pin' : 'globe'}"></i>
            <span class="mf-zone-value">${escapeHtml(current ? zoneWithAround(current) : 'Toutes les zones')}</span>
            <i data-lucide="chevron-down" class="mf-zone-chev"></i>
        </button>${isOpen ? `${field}<div class="ms-zone-list mf-zone-list">${rowsHtml(data, openCommunes(host))}</div>` : ''}`;
}

/** Après un toucher : la liste ouverte prend la hauteur, la zone choisie reste visible. */
export function showPhoneZone(host, isOpen) {
    host.querySelector('.mf-zone-select').scrollIntoView({ block: isOpen ? 'start' : 'nearest' });
}

/** À poser une fois sur l'onglet : ce qu'on tape réduit la liste, Entrée prend la première. */
export function bindPhoneZoneField(host, getData) {
    host.addEventListener('input', (e) => {
        if (!e.target.matches('.mf-zone-field')) return;
        const list = host.querySelector('.mf-zone-list');
        list.innerHTML = rowsHtml(getData(), [], e.target.value);
        createIcons({ icons: appIcons, root: list });
    });
    host.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !e.target.matches('.mf-zone-field') || !e.target.value.trim()) return;
        e.preventDefault();
        host.querySelector('.mf-zone-list [data-zone]')?.click();
    });
    // Le clavier prend le bas de l'écran : le champ monte, la liste reste visible.
    host.addEventListener('focusin', (e) => {
        if (e.target.matches('.mf-zone-field')) e.target.scrollIntoView({ block: 'start' });
    });
}
