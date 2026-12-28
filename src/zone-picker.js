// zone-picker.js — la liste des zones et son champ pour taper, la même dans le
// panneau Filtres et dans la bande « Filtres actifs » (Stefan, 26/12/2026 : il
// fallait rouvrir les filtres pour changer de zone). 87 communes à Charleroi :
// « Far » va plus vite que faire défiler.

import { state } from './state.js';
import { getZonesData } from './circuit-actions.js';
import { foldForSearch } from './text-search.js';
import { escapeXml } from './utils.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { groupZones, openCommunes, toggleCommune, zoneRowsHtml } from './zone-list.js';

const FIELD_FROM = 10; // une liste courte se lit d'un coup d'œil, sans champ

/**
 * Dessine la liste dans `host`. `onPick(zone)` reçoit null pour « Toutes les
 * zones ». Entrée choisit la première zone trouvée. `keep` : la liste est déjà
 * ouverte, ses comptes changent ; ce qui est tapé reste, le focus ne bouge pas.
 */
export function renderZonePicker(host, onPick, { keep = false } = {}) {
    const kept = keep ? host.querySelector('.hw-fp-zone-field')?.value : '';
    const data = getZonesData();
    if (!data || data.sortedZones.length === 0) {
        host.innerHTML = '<button class="hw-fp-zone-btn" disabled>Aucune zone visible</button>';
        return;
    }
    const current = state.activeFilters.zone || null;
    const groups = groupZones(data.zoneCounts);
    // Ce qu'on peut taper : les communes et les localités, celles-ci suivies de
    // leur commune, en gris. La commune d'abord quand les deux ont le même nom.
    const all = groups.flatMap((g) => [
        { ...g, hint: g.places.length ? 'commune' : '' },
        ...g.places.map((p) => ({ ...p, hint: g.label })),
    ]);
    const open = keep ? openCommunes(host) : [];
    host.innerHTML = all.length < FIELD_FROM ? '' : `<input type="search" class="hw-fp-zone-field"
        placeholder="Taper une zone…" aria-label="Chercher une zone" autocomplete="off">`;

    const items = document.createElement('div');
    host.appendChild(items);
    const field = host.querySelector('.hw-fp-zone-field');

    if (field && kept) field.value = kept;

    const button = ({ value, label, count, hint }, isOn) => `<button type="button" class="hw-fp-zone-btn${isOn ? ' is-current' : ''}"
        ${value === null ? 'data-all' : `data-zone="${escapeXml(value)}"`}><span>${escapeXml(label)}${hint ? ` <small>${escapeXml(hint)}</small>` : ''}</span><span class="hw-fp-zone-count">${count}</span></button>`;
    const draw = () => {
        const typed = foldForSearch(field?.value || '');
        const found = typed ? all.filter((z) => foldForSearch(z.label).includes(typed)) : [];
        // Ce qui commence par les lettres tapées d'abord.
        found.sort((a, b) => foldForSearch(b.label).startsWith(typed) - foldForSearch(a.label).startsWith(typed)
            || a.label.localeCompare(b.label, 'fr'));
        items.innerHTML = typed
            ? found.map((z) => button(z, z.value === current)).join('') || '<p class="hw-fp-zone-none">Aucune zone à ce nom.</p>'
            : button({ value: null, label: 'Toutes les zones', count: data.totalVisible }, !current)
                + zoneRowsHtml(groups, current, open, button);
        createIcons({ icons: appIcons, root: items });
    };
    draw();

    field?.addEventListener('input', draw);
    field?.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || !field.value.trim()) return;
        e.preventDefault();
        items.querySelector('[data-zone]')?.click();
    });
    items.addEventListener('click', (e) => {
        if (toggleCommune(e.target)) return;
        const btn = e.target.closest('.hw-fp-zone-btn');
        if (btn) onPick(btn.dataset.zone ?? null);
    });
    if (!keep) field?.focus({ preventScroll: true });
}
