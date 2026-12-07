// map-filters.js — la fenêtre « Filtres » de la nouvelle carte du téléphone
// (mobile-map.js). PR 7 du chantier « carte du téléphone » (plan validé par
// Stefan le 07/12/2026 : « Oui, on part ») ; décisions du 05/12 (§ 3 de la note
// de conception).
//
// Une seule fenêtre, en bas, deux onglets en tête :
//   - Lieux : les filtres du PC, avec ses mots (filter-panel.js) : la zone
//     (repliée comme sur PC : 24 zones à Djerba prendraient tout l'écran), le
//     type de lieu sous les six groupes (repliés, « 2/5 » sur un groupe replié
//     où l'on a coché), « Mon parcours », « État de la fiche » ; les lignes de
//     l'admin pour lui seul ;
//   - Circuits : la fenêtre de « Mes Circuits » telle quelle (circuit-filters.js).
// La zone est un seul filtre pour les lieux et les circuits
// (state.activeFilters.zone) : elle est dans les deux onglets, chacun avec ses
// nombres. Chaque toucher s'applique tout de suite ; la carte suit derrière.
// « Tout réinitialiser » vide l'onglet ouvert ; « Voir 312 lieux » ou « Voir 12
// circuits » ferme la fenêtre.
//
// La fenêtre ne connaît ni la carte ni l'historique : mobile-map.js l'ouvre sur
// sa propre entrée (#filtres) et la ferme au Back (onRequestClose).

import { state, setActiveFilters } from './state.js';
import { eventBus } from './events.js';
import { applyFilters } from './data.js';
import { getZonesData } from './circuit-actions.js';
import {
    getActiveFilters, getCategoryCounts, getCategoryGroups, getFicheFilterRows,
    resetAll, VISIT_OPTIONS, A_VOIR_ONLY_LABEL,
} from './filter-panel.js';
import {
    getActiveCircuitFilters, resetCircuitFilters,
    mountCircuitFilters, unmountCircuitFilters, refreshCircuitFiltersSheet,
} from './circuit-filters.js';
import { getIconHtml } from './poi-icons.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';

const CLOSE_MS = 240;

// Les groupes de « Type de lieu » dépliés ; repliés par défaut, comme sur PC.
// Ils le restent d'une ouverture à l'autre.
const expandedGroups = new Set();

let win = null; // { el, tab, opts, onFiltered, onKey }
let lastZone = null; // la zone vue en dernier : la changer passe par applyFilters
let zonesOpen = false; // la liste des zones de l'onglet Lieux est dépliée

/** @returns {boolean} */
export function isMapFiltersOpen() {
    return !!win;
}

/**
 * Ouvre la fenêtre.
 * @param {object} opts
 * @param {'places'|'circuits'} [opts.tab] l'onglet ouvert : Lieux depuis le
 *   dock, Circuits depuis le bouton des filtres du tiroir
 * @param {() => number} opts.placesCount les lieux de « Voir 312 lieux »
 * @param {() => number} opts.circuitsCount les circuits de « Voir 12 circuits »
 * @param {() => void} opts.onCircuitsChange un filtre des circuits a changé
 *   (la zone mise à part : elle passe par applyFilters, comme les lieux)
 * @param {() => void} opts.onRequestClose la croix, le fond, « Voir … » ou
 *   Échap : celui qui l'a ouverte la ferme (closeMapFilters), au Back
 */
export function openMapFilters(opts) {
    if (win) return;
    const el = document.createElement('div');
    el.className = 'filter-sheet-scrim mf-scrim';
    el.innerHTML = `
        <div class="filter-sheet mf-sheet" role="dialog" aria-modal="true" aria-labelledby="mf-title">
            <div class="filter-sheet-handle"></div>
            <div class="filter-sheet-head">
                <div class="ttl" id="mf-title"><i data-lucide="sliders-horizontal"></i>Filtres</div>
                <button type="button" class="x" data-close aria-label="Fermer"><i data-lucide="x"></i></button>
            </div>
            <div class="mf-tabs" role="tablist">
                <button type="button" role="tab" class="mf-tab" data-tab="places" id="mf-tab-places" aria-controls="mf-body-places">
                    Lieux<span class="mf-tab-n" hidden></span>
                </button>
                <button type="button" role="tab" class="mf-tab" data-tab="circuits" id="mf-tab-circuits" aria-controls="mf-body-circuits">
                    Circuits<span class="mf-tab-n" hidden></span>
                </button>
            </div>
            <div class="filter-sheet-body mf-body" data-body="places" id="mf-body-places" role="tabpanel" aria-labelledby="mf-tab-places"></div>
            <div class="filter-sheet-body mf-body" data-body="circuits" id="mf-body-circuits" role="tabpanel" aria-labelledby="mf-tab-circuits"></div>
            <div class="filter-sheet-foot">
                <button type="button" class="filter-reset" data-reset><i data-lucide="rotate-ccw"></i>Tout réinitialiser</button>
                <button type="button" class="filter-sheet-apply" data-apply></button>
            </div>
        </div>
    `;
    document.body.appendChild(el);
    createIcons({ icons: appIcons, root: el });

    win = { el, tab: opts.tab === 'circuits' ? 'circuits' : 'places', opts, onFiltered: null, onKey: null };
    lastZone = state.activeFilters?.zone || null;
    zonesOpen = false;

    const placesBody = el.querySelector('[data-body="places"]');
    const circuitsBody = el.querySelector('[data-body="circuits"]');
    renderPlaces();
    mountCircuitFilters(circuitsBody, { onChange: circuitsChanged });
    showTab(win.tab);

    el.addEventListener('click', (e) => {
        if (e.target === el || e.target.closest('[data-close], [data-apply]')) { requestClose(); return; }
        const tab = e.target.closest('[data-tab]');
        if (tab) { showTab(tab.dataset.tab); return; }
        if (e.target.closest('[data-reset]')) resetTab();
    });
    placesBody.addEventListener('click', onPlacesClick);

    // Les filtres changent, ici ou ailleurs (une puce retirée de la bande) :
    // les deux onglets suivent (la zone est dans les deux).
    win.onFiltered = () => {
        lastZone = state.activeFilters?.zone || null;
        renderPlaces();
        refreshCircuitFiltersSheet();
        refreshMeta();
    };
    eventBus.on('data:filtered', win.onFiltered);
    win.onKey = (e) => { if (e.key === 'Escape') requestClose(); };
    document.addEventListener('keydown', win.onKey);

    requestAnimationFrame(() => el.classList.add('is-open'));
}

/** Ferme la fenêtre, si elle est ouverte. */
export function closeMapFilters() {
    if (!win) return;
    const { el, onFiltered, onKey } = win;
    win = null;
    eventBus.off('data:filtered', onFiltered);
    document.removeEventListener('keydown', onKey);
    unmountCircuitFilters();
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), CLOSE_MS);
}

function requestClose() {
    if (win) win.opts.onRequestClose();
}

function showTab(tab) {
    if (!win) return;
    win.tab = tab;
    win.el.querySelectorAll('[data-tab]').forEach((btn) => {
        const on = btn.dataset.tab === tab;
        btn.classList.toggle('is-on', on);
        btn.setAttribute('aria-selected', String(on));
    });
    win.el.querySelectorAll('[data-body]').forEach((body) => {
        body.hidden = body.dataset.body !== tab;
    });
    refreshMeta();
}

// Les nombres des onglets, « Tout réinitialiser » et « Voir … ».
function refreshMeta() {
    if (!win) return;
    const counts = { places: getActiveFilters().length, circuits: getActiveCircuitFilters().length };
    win.el.querySelectorAll('[data-tab]').forEach((btn) => {
        const n = counts[btn.dataset.tab];
        const badge = btn.querySelector('.mf-tab-n');
        badge.hidden = n === 0;
        badge.textContent = n ? String(n) : '';
    });
    win.el.querySelector('[data-reset]').disabled = counts[win.tab] === 0;
    const apply = win.el.querySelector('[data-apply]');
    if (win.tab === 'places') {
        const n = win.opts.placesCount();
        apply.textContent = `Voir ${n} lieu${n > 1 ? 'x' : ''}`;
    } else {
        const n = win.opts.circuitsCount();
        apply.textContent = `Voir ${n} circuit${n > 1 ? 's' : ''}`;
    }
}

function resetTab() {
    if (!win) return;
    if (win.tab === 'places') {
        resetAll(); // applyFilters → data:filtered : la fenêtre suit
        return;
    }
    const zone = state.activeFilters?.zone || null;
    resetCircuitFilters();
    refreshCircuitFiltersSheet();
    circuitsChanged(zone);
}

// Un filtre des circuits a changé. La zone vaut aussi pour les lieux : elle
// passe par applyFilters (data:filtered), qui redessine la carte, les circuits
// et cette fenêtre. Les autres ne touchent qu'aux circuits.
function circuitsChanged(zoneBefore = lastZone) {
    if (!win) return;
    const zone = state.activeFilters?.zone || null;
    lastZone = zone;
    if (zone !== zoneBefore) {
        applyFilters();
        return;
    }
    win.opts.onCircuitsChange();
    refreshMeta();
}

// ─── Onglet Lieux ─────────────────────────────────────────────────────────────

function setPlaceFilters(patch) {
    setActiveFilters({ ...state.activeFilters, ...patch });
    applyFilters(); // data:filtered : la carte et la fenêtre suivent
}

function onPlacesClick(e) {
    const f = state.activeFilters || {};
    if (e.target.closest('[data-zones]')) {
        zonesOpen = !zonesOpen;
        renderPlaces();
        return;
    }
    const zone = e.target.closest('[data-zone]');
    if (zone) {
        zonesOpen = false;
        setPlaceFilters({ zone: zone.dataset.zone || null });
        return;
    }
    const seg = e.target.closest('[data-seg]');
    if (seg) { setPlaceFilters({ [seg.dataset.seg]: seg.dataset.value }); return; }
    if (e.target.closest('[data-avoir]')) { setPlaceFilters({ incontournablesOnly: !f.incontournablesOnly }); return; }
    const cats = Array.isArray(f.categories) ? f.categories : [];
    const cat = e.target.closest('[data-cat]');
    if (cat) {
        const c = cat.dataset.cat;
        setPlaceFilters({ categories: cats.includes(c) ? cats.filter((x) => x !== c) : [...cats, c] });
        return;
    }
    const group = e.target.closest('[data-group]');
    if (group) {
        const inGroup = getCategoryGroups().find((g) => g.group === group.dataset.group)?.cats || [];
        const all = inGroup.every((c) => cats.includes(c));
        setPlaceFilters({
            categories: all ? cats.filter((c) => !inGroup.includes(c)) : [...new Set([...cats, ...inGroup])],
        });
        return;
    }
    const expand = e.target.closest('[data-expand]');
    if (expand) {
        const g = expand.dataset.expand;
        if (expandedGroups.has(g)) expandedGroups.delete(g);
        else expandedGroups.add(g);
        renderPlaces();
    }
}

function renderPlaces() {
    if (!win) return;
    const body = win.el.querySelector('[data-body="places"]');
    const f = state.activeFilters || {};
    body.innerHTML = zoneSection(f.zone || null)
        + categoriesSection(Array.isArray(f.categories) ? f.categories : [])
        + `<div class="filter-section"><div class="lbl">Mon parcours</div>
            ${segRow('vus', 'Lieux visités', f.vus)}
            ${segRow('planifies', 'Lieux planifiés', f.planifies)}
            <button type="button" class="fchk mf-avoir${f.incontournablesOnly ? ' is-on' : ''}" data-avoir aria-pressed="${!!f.incontournablesOnly}">
                <span class="ico-leading brand"><i data-lucide="star"></i></span>
                <span class="lab-text"><span class="lab-main">${escapeHtml(A_VOIR_ONLY_LABEL)}</span></span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
        </div>`
        + `<div class="filter-section"><div class="lbl">État de la fiche</div>
            ${getFicheFilterRows().map(({ key, label }) => segRow(key, label, f[key])).join('')}
        </div>`;
    createIcons({ icons: appIcons, root: body });
}

function zoneSection(current) {
    const data = getZonesData();
    const zones = data ? data.sortedZones : [];
    const item = (value, label, count, icon) => (
        `<button type="button" class="ms-zone-item${(value || null) === current ? ' is-on' : ''}" data-zone="${escapeHtml(value)}">`
        + `<span class="ms-zone-label"><i data-lucide="${icon}"></i>${escapeHtml(label)}</span>`
        + (count != null ? `<span class="ms-zone-count">${count}</span>` : '')
        + '</button>'
    );
    // Repliée : la zone choisie, qu'on touche pour la liste (le menu du PC).
    const list = zonesOpen
        ? `<div class="ms-zone-list mf-zone-list">
            ${item('', 'Toutes les zones', data ? data.totalVisible : null, 'globe')}
            ${zones.map((z) => item(z, z, data.zoneCounts[z], 'map-pin')).join('')}
        </div>`
        : '';
    return `<div class="filter-section"><div class="lbl">Zone</div>
        <button type="button" class="mf-zone-select${current ? ' is-on' : ''}" data-zones aria-expanded="${zonesOpen}">
            <i data-lucide="${current ? 'map-pin' : 'globe'}"></i>
            <span class="mf-zone-value">${escapeHtml(current || 'Toutes les zones')}</span>
            <i data-lucide="chevron-down" class="mf-zone-chev"></i>
        </button>${list}</div>`;
}

function categoriesSection(selected) {
    const counts = getCategoryCounts();
    const groups = getCategoryGroups().map(({ group, cats }) => {
        const checked = cats.filter((c) => selected.includes(c)).length;
        const open = expandedGroups.has(group);
        const cls = checked === 0 ? '' : (checked === cats.length ? ' is-on' : ' is-mixed');
        const n = checked > 0 && !open ? `${checked}/${cats.length}` : String(cats.length);
        const verb = checked === cats.length ? 'Tout décocher' : 'Tout cocher';
        return `<div class="mf-group${open ? ' is-open' : ''}${checked ? ' is-active' : ''}">
            <div class="mf-group-head">
                <button type="button" class="mf-group-check${cls}" data-group="${escapeHtml(group)}"
                    aria-label="${verb} — ${escapeHtml(group)}"><span class="mf-box"><i data-lucide="${checked && checked < cats.length ? 'minus' : 'check'}"></i></span></button>
                <button type="button" class="mf-group-toggle" data-expand="${escapeHtml(group)}" aria-expanded="${open}">
                    <span class="mf-group-name">${escapeHtml(group)}</span>
                    <span class="mf-group-n${checked > 0 && !open ? ' is-active' : ''}">${n}</span>
                    <i data-lucide="chevron-down"></i>
                </button>
            </div>
            <div class="mf-group-cats"${open ? '' : ' hidden'}>
                ${cats.map((c) => catRow(c, counts[c], selected.includes(c))).join('')}
            </div>
        </div>`;
    }).join('');
    return `<div class="filter-section"><div class="lbl">Type de lieu</div>${groups}</div>`;
}

function catRow(cat, count, on) {
    return `<button type="button" class="fchk mf-cat${on ? ' is-on' : ''}" data-cat="${escapeHtml(cat)}" aria-pressed="${on}">`
        + `<span class="mf-cat-ico">${getIconHtml(cat)}</span>`
        + `<span class="lab-text"><span class="lab-main">${escapeHtml(cat)}</span></span>`
        + (count != null ? `<span class="mf-cat-n">${count}</span>` : '')
        + '<span class="box"><i data-lucide="check"></i></span></button>';
}

// Une ligne à trois états : Tous / Masquer / Afficher, comme sur PC.
function segRow(key, label, value) {
    const v = value || 'all';
    return `<div class="mf-seg-row"><div class="mf-seg-label">${escapeHtml(label)}</div>`
        + `<div class="fseg" role="radiogroup" aria-label="${escapeHtml(label)}">`
        + VISIT_OPTIONS.map((o) => (
            `<button type="button" role="radio" aria-checked="${o.value === v}" class="${o.value === v ? 'is-on' : ''}"`
            + ` data-seg="${escapeHtml(key)}" data-value="${o.value}">${escapeHtml(o.label)}</button>`
        )).join('')
        + '</div></div>';
}
