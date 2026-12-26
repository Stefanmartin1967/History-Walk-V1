// filter-panel.js
// Panneau de filtres unifié — refonte Claude Design.
// PR 1 (foundation) : structure + section Localisation câblée.
// PR 2 (cette PR)   : Catégories + Mon parcours (3-states + incontournables) +
//                     État de la fiche (non vérifiés / sans photo / sans description).
// La topbar actuelle reste intacte — l'ouverture du panneau se fait via une
// entrée temporaire dans le menu Outils. PR 3 fera la bascule visuelle.

import L from 'leaflet';
import { state, setActiveFilters, POI_CATEGORIES } from './state.js';
import { getGroups, getGroupForCategory } from './taxonomy.js';
import { applyFilters, getFilteredFeatures } from './data.js';
import { getZonesData } from './circuit-actions.js';
import { zoneGaugeHtml, bindZoneGauge, keepGaugeFocus } from './zone-gauge.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { eventBus } from './events.js';

const PANEL_ID = 'hw-filter-panel';
// Aussi la fenêtre « Filtres » de la nouvelle carte du téléphone (map-filters.js).
export const VISIT_OPTIONS = [
    { value: 'all',  label: 'Tous'     },
    { value: 'hide', label: 'Masquer'  },
    { value: 'only', label: 'Afficher' },
];

// État d'ouverture des groupes de « Type de lieu » — repliés par défaut.
// Set module-level : persiste entre les re-rendus de la section.
const expandedGroups = new Set();

// ─── Rendu HTML (squelette) ───────────────────────────────────────────────

function buildPanelHtml() {
    return `
        <div class="hw-fp-header">
            <span class="hw-fp-header-icon"><i data-lucide="filter"></i></span>
            <div class="hw-fp-header-text">
                <h2 class="hw-fp-title">Filtres</h2>
                <div class="hw-fp-subtitle" id="hw-fp-subtitle">Aucun filtre actif</div>
            </div>
            <button class="hw-fp-close" id="hw-fp-close" title="Fermer" aria-label="Fermer">
                <i data-lucide="x"></i>
            </button>
        </div>

        <div class="hw-fp-body">
            ${buildSection('localisation', 'Localisation', `
                <button class="hw-fp-select" id="hw-fp-zone-select">
                    <span class="hw-fp-select-icon"><i data-lucide="map-pin"></i></span>
                    <span class="hw-fp-select-value" id="hw-fp-zone-value">Toutes les zones</span>
                    <span class="hw-fp-select-icon"><i data-lucide="chevron-down"></i></span>
                </button>
                <div class="hw-fp-zones-list" id="hw-fp-zones-list"></div>
                <div class="hw-fp-zone-around" id="hw-fp-zone-around"></div>
            `, { collapsed: true })}

            ${buildSection('categories', 'Type de lieu', `
                <div class="hw-fp-checklist" id="hw-fp-categories-list"></div>
            `)}

            ${buildSection('parcours', 'Mon parcours', `
                <div id="hw-fp-parcours-content"></div>
            `, { collapsed: true })}

            ${buildSection('fiche', 'État de la fiche', `
                <div id="hw-fp-fiche-content"></div>
            `, { collapsed: true })}
        </div>

        <div class="hw-fp-footer">
            <span class="hw-fp-footer-status">Mise à jour temps réel</span>
            <button class="hw-fp-reset-btn" id="hw-fp-reset" disabled>Tout réinitialiser</button>
        </div>
    `;
}

function buildSection(id, title, content, { collapsed = false, active = false } = {}) {
    const classes = ['hw-fp-section'];
    if (collapsed) classes.push('is-collapsed');
    if (active) classes.push('is-active');
    return `
        <div class="${classes.join(' ')}" data-section="${id}">
            <button class="hw-fp-section-header" data-section-toggle="${id}">
                <span class="hw-fp-chevron"><i data-lucide="chevron-down"></i></span>
                <span class="hw-fp-section-title">${title}</span>
                <span class="hw-fp-section-badges" id="hw-fp-badges-${id}"></span>
            </button>
            <div class="hw-fp-section-content">${content}</div>
        </div>
    `;
}

// ─── Section Localisation ─────────────────────────────────────────────────

function refreshZonesList() {
    const list = document.getElementById('hw-fp-zones-list');
    const valueEl = document.getElementById('hw-fp-zone-value');
    if (!list || !valueEl) return;

    const data = getZonesData();
    const currentZone = state.activeFilters.zone;

    list.innerHTML = '';
    if (!data || data.sortedZones.length === 0) {
        list.innerHTML = '<button class="hw-fp-zone-btn" disabled>Aucune zone visible</button>';
        valueEl.textContent = 'Toutes les zones';
        return;
    }

    const allBtn = document.createElement('button');
    allBtn.className = 'hw-fp-zone-btn' + (currentZone === null ? ' is-current' : '');
    allBtn.innerHTML = `<span>Toutes les zones</span><span class="hw-fp-zone-count">${data.totalVisible}</span>`;
    allBtn.addEventListener('click', () => selectZone(null));
    list.appendChild(allBtn);

    data.sortedZones.forEach(zone => {
        const btn = document.createElement('button');
        btn.className = 'hw-fp-zone-btn' + (currentZone === zone ? ' is-current' : '');
        btn.innerHTML = `<span>${escapeHtml(zone)}</span><span class="hw-fp-zone-count">${data.zoneCounts[zone]}</span>`;
        btn.addEventListener('click', () => selectZone(zone));
        list.appendChild(btn);
    });

    valueEl.textContent = currentZone || 'Toutes les zones';
}

// « Et autour », sous la zone choisie (zone-gauge.js).
function refreshZoneGauge() {
    const host = document.getElementById('hw-fp-zone-around');
    if (host) keepGaugeFocus(host, () => { host.innerHTML = zoneGaugeHtml(getFilteredFeatures().length); });
}

function selectZone(zone) {
    setActiveFilters({ ...state.activeFilters, zone, zoneAround: null });
    applyFilters();
    refreshZonesList();
    closeZonesList();
    refreshAllMeta();
}

function toggleZonesList() {
    const list = document.getElementById('hw-fp-zones-list');
    if (!list) return;
    list.classList.toggle('is-open');
    if (list.classList.contains('is-open')) refreshZonesList();
}

function closeZonesList() {
    document.getElementById('hw-fp-zones-list')?.classList.remove('is-open');
}

// ─── Section Catégories ───────────────────────────────────────────────────

// Helper : retourne la catégorie effective d'un POI en respectant les modifs
// admin via userData (cohérent avec passesStructuralFilters dans data.js qui
// merge { ...properties, ...userData }). Sans ce merge, les compteurs et la
// liste des catégories ne reflètent pas les changements faits via richEditor.
function effectiveCategory(feature) {
    const userCat = feature.properties.userData?.['Catégorie'];
    return userCat || feature.properties['Catégorie'];
}

function getAvailableCategories() {
    if (state.loadedFeatures && state.loadedFeatures.length > 0) {
        const cats = new Set(
            state.loadedFeatures
                .map(effectiveCategory)
                .filter(c => c && c.trim() !== '')
        );
        return Array.from(cats).sort();
    }
    return POI_CATEGORIES;
}

// Compteurs du menu « Type de lieu ». Décision Stefan du 07/09/2026 : ils doivent
// refléter ce qui est VISIBLE sur la carte, comme le font déjà les compteurs de zone.
//
// Avant, ils comptaient `state.loadedFeatures`, c'est-à-dire la totalité des POI
// chargés, sans appliquer le moindre filtre : ils ne bougeaient donc jamais — ni sous
// un filtre d'état de la fiche (symptôme signalé le 18/08 avec « OSM vérifié »), ni
// sous un filtre de zone. Deux compteurs voisins dans le même panneau, deux
// sémantiques opposées.
//
// `skipCategories` : on applique tous les filtres SAUF la catégorie, sinon le menu
// s'auto-annule — cocher « Mosquée » mettrait « Café » à 0 et on ne pourrait plus
// l'ajouter à la sélection. Exactement le `skipZone` du menu Zone.
export function getCategoryCounts() {
    const counts = {};
    if (!state.loadedFeatures) return counts;
    // Toutes les catégories affichées démarrent à 0 : depuis que les compteurs sont
    // filtrés, une catégorie peut n'avoir AUCUN POI visible. Sans cette amorce elle
    // resterait `undefined`, et `renderCheckbox` (`if (count != null)`) n'afficherait
    // alors AUCUN badge — ce qui se lit « inconnu » là où la réponse est « zéro ».
    getAvailableCategories().forEach(cat => { counts[cat] = 0; });
    getFilteredFeatures({ skipCategories: true }).forEach(f => {
        const cat = effectiveCategory(f);
        if (cat && cat.trim() !== '') {
            counts[cat] = (counts[cat] || 0) + 1;
        }
    });
    return counts;
}

/**
 * Les catégories disponibles, rangées par groupe (ordre du référentiel
 * taxonomy.js) ; une catégorie hors référentiel tombe dans « Autres ». Un groupe
 * sans catégorie n'y est pas. Source unique : ce panneau et la fenêtre
 * « Filtres » de la nouvelle carte du téléphone (map-filters.js).
 * @returns {{group: string, cats: string[]}[]}
 */
export function getCategoryGroups() {
    const groups = getGroups();
    const buckets = new Map(groups.map(g => [g, []]));
    const orphans = [];
    getAvailableCategories().forEach(cat => {
        const g = getGroupForCategory(cat);
        if (g && buckets.has(g)) buckets.get(g).push(cat);
        else orphans.push(cat);
    });
    const out = groups.map(group => ({ group, cats: buckets.get(group) })).filter(({ cats }) => cats.length > 0);
    if (orphans.length > 0) out.push({ group: 'Autres', cats: orphans });
    return out;
}

function populateCategoriesSection() {
    const list = document.getElementById('hw-fp-categories-list');
    if (!list) return;

    const counts = getCategoryCounts();
    const selected = state.activeFilters.categories || [];

    list.innerHTML = '';
    getCategoryGroups().forEach(({ group, cats }) => renderCategoryGroup(list, group, cats, counts, selected));
}

// Applique une nouvelle sélection de catégories puis re-rend la section :
// les états des en-têtes de groupe (coché / indéterminé) en dépendent.
function applyCategoriesFilter(nextCategories) {
    setActiveFilters({ ...state.activeFilters, categories: nextCategories });
    applyFilters();
    populateCategoriesSection();
    refreshAllMeta();
    createIcons({ icons: appIcons });
}

function renderCategoryGroup(list, groupe, cats, counts, selected) {
    if (!cats || cats.length === 0) return;
    const checkedCount = cats.filter(c => selected.includes(c)).length;
    const isOpen = expandedGroups.has(groupe);

    const block = document.createElement('div');
    block.className = 'hw-fp-cat-group'
        + (isOpen ? ' is-open' : '')
        + (checkedCount > 0 ? ' is-active' : '');

    block.appendChild(renderGroupHeader(groupe, cats, counts, selected));

    // Catégories : toujours dans le DOM, masquées par CSS si le groupe est replié.
    const catsWrap = document.createElement('div');
    catsWrap.className = 'hw-fp-cat-group-cats';
    cats.forEach(cat => {
        catsWrap.appendChild(renderCheckbox({
            label: cat,
            count: counts[cat],
            checked: selected.includes(cat),
            onChange: (isChecked) => {
                const current = state.activeFilters.categories || [];
                const next = isChecked
                    ? [...current, cat]
                    : current.filter(c => c !== cat);
                applyCategoriesFilter(next);
            },
        }));
    });
    block.appendChild(catsWrap);
    list.appendChild(block);
}

// En-tête de groupe à double action :
//  - zone A (label) : checkbox tri-état → coche/décoche tout le groupe.
//  - zone B (bouton) : reste de la ligne → replie/déplie le groupe.
// Les deux zones sont des éléments frères : aucun conflit de clic.
function renderGroupHeader(groupe, cats, counts, selected) {
    const checkedCount = cats.filter(c => selected.includes(c)).length;
    const allChecked = checkedCount === cats.length;
    const noneChecked = checkedCount === 0;
    const isOpen = expandedGroups.has(groupe);

    const row = document.createElement('div');
    row.className = 'hw-fp-cat-group-header'
        + (allChecked ? ' is-checked' : (noneChecked ? '' : ' is-indeterminate'));

    // Zone A — checkbox tri-état
    const check = document.createElement('label');
    check.className = 'hw-fp-cat-group-check';
    check.title = allChecked ? `Tout décocher — ${groupe}` : `Tout cocher — ${groupe}`;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = allChecked;
    input.indeterminate = !allChecked && !noneChecked;
    input.addEventListener('change', () => {
        const current = state.activeFilters.categories || [];
        const next = input.checked
            ? [...new Set([...current, ...cats])]
            : current.filter(c => !cats.includes(c));
        applyCategoriesFilter(next);
    });
    const box = document.createElement('span');
    box.className = 'hw-fp-checkbox-box';
    box.innerHTML = '<i data-lucide="check"></i>';
    check.appendChild(input);
    check.appendChild(box);

    // Zone B — bouton « replier / déplier »
    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.className = 'hw-fp-cat-group-expand';
    expandBtn.setAttribute('aria-expanded', String(isOpen));

    const labelEl = document.createElement('span');
    labelEl.className = 'hw-fp-cat-group-label';
    labelEl.textContent = groupe;
    expandBtn.appendChild(labelEl);

    // Compteur : groupe replié + sélection → « n/total » teinté (le filtre actif
    // reste visible sans déplier) ; sinon → nombre de catégories, neutre.
    const total = cats.length;
    const countEl = document.createElement('span');
    if (checkedCount > 0 && !isOpen) {
        countEl.className = 'hw-fp-cat-group-count is-active';
        countEl.textContent = `${checkedCount}/${total}`;
    } else {
        countEl.className = 'hw-fp-cat-group-count';
        countEl.textContent = String(total);
    }
    expandBtn.appendChild(countEl);

    const chevron = document.createElement('span');
    chevron.className = 'hw-fp-cat-group-chevron';
    chevron.innerHTML = '<i data-lucide="chevron-down"></i>';
    expandBtn.appendChild(chevron);

    expandBtn.addEventListener('click', () => {
        if (expandedGroups.has(groupe)) expandedGroups.delete(groupe);
        else expandedGroups.add(groupe);
        populateCategoriesSection();
        createIcons({ icons: appIcons });
    });

    row.appendChild(check);
    row.appendChild(expandBtn);
    return row;
}

// ─── Section Mon parcours ─────────────────────────────────────────────────

function populateParcoursSection() {
    const wrap = document.getElementById('hw-fp-parcours-content');
    if (!wrap) return;
    wrap.innerHTML = '';

    wrap.appendChild(renderRadioGroup({
        label: 'Lieux visités',
        value: state.activeFilters.vus || 'all',
        options: VISIT_OPTIONS,
        onChange: (val) => {
            setActiveFilters({ ...state.activeFilters, vus: val });
            applyFilters();
            populateParcoursSection();
            refreshAllMeta();
        },
    }));

    wrap.appendChild(renderRadioGroup({
        label: 'Lieux planifiés',
        value: state.activeFilters.planifies || 'all',
        options: VISIT_OPTIONS,
        onChange: (val) => {
            setActiveFilters({ ...state.activeFilters, planifies: val });
            applyFilters();
            populateParcoursSection();
            refreshAllMeta();
        },
    }));

    wrap.appendChild(renderIncontournableToggle({
        checked: !!state.activeFilters.incontournablesOnly,
        onChange: (isChecked) => {
            setActiveFilters({ ...state.activeFilters, incontournablesOnly: isChecked });
            applyFilters();
            populateParcoursSection();
            refreshAllMeta();
        },
    }));
}

// ─── Section État de la fiche ─────────────────────────────────────────────

/**
 * Filtres 3-états de la section « État de la fiche » — SOURCE UNIQUE.
 *
 * Trois consommateurs doivent rester d'accord : le rendu des lignes
 * (populateFicheSection), le calcul « section active » (badge + compteur
 * d'en-tête + bouton Réinitialiser) et « Tout réinitialiser » (resetAll). Les
 * quatre filtres de la checklist livrés par #933 n'avaient été ajoutés qu'au
 * PREMIER : régler « Jalel checké » sur Afficher/Masquer laissait le panneau
 * annoncer « Aucun filtre actif », sans badge et avec le bouton Réinitialiser
 * grisé — un filtre qui tourne sans que rien ne le dise ni ne puisse l'annuler.
 * Toute nouvelle ligne se déclare ICI, pas dans les trois fonctions.
 *
 * `adminOnly` : file de travail admin, sans objet pour un visiteur.
 */
const FICHE_FILTERS = [
    { key: 'verified',         label: 'Lieux vérifiés'          },
    // Réunif C1 : « à curer » = candidats Scout, admin uniquement (les users
    // n'ont pas de candidats ; libellé sans sens pour eux). P8 (renommé
    // 15/08/2026) : « Caché aux visiteurs » = file de revue admin (lieux
    // dont l'existence n'est pas certaine). Masqué par défaut pour un
    // non-admin (state.js) — pas de raison de lui montrer ce filtre non plus.
    { key: 'candidate',        label: 'Lieux à valider',        adminOnly: true },
    { key: 'introuvableCarte', label: 'Caché aux visiteurs',    adminOnly: true },
    // Checklist de vérification (15/08/2026) : file de travail admin,
    // même logique que les deux au-dessus.
    { key: 'osmChecked',       label: 'OSM vérifié',            adminOnly: true },
    { key: 'mapsChecked',      label: 'Maps vérifié',           adminOnly: true },
    { key: 'mapsHasPhoto',     label: 'Photo Maps disponible',  adminOnly: true },
    { key: 'jalelChecked',     label: 'Jalel checké',           adminOnly: true },
    // Photos de travail (16/08/2026) : repères visuels non publiables attachés
    // au lieu. Le bloc du Rich Editor est déjà admin-only.
    { key: 'workPhotos',       label: 'Photos de travail',      adminOnly: true },
    { key: 'photo',            label: 'Lieux avec photo'        },
    { key: 'description',      label: 'Lieux avec description'  },
];

/**
 * Valeur « pas de filtre » d'une ligne — ce que vaut le filtre quand la section
 * est au repos. 'all' partout SAUF « Caché aux visiteurs » chez un visiteur :
 * son défaut est 'hide' (décision #930, un visiteur n'est pas envoyé vers un
 * lieu qui pourrait ne plus exister), et le réinitialiser à 'all' le lui
 * montrerait. Même règle que `setIsAdmin` (state.js).
 */
function ficheFilterDefault(key) {
    if (key === 'introuvableCarte') return state.isAdmin ? 'all' : 'hide';
    return 'all';
}

/**
 * Les lignes « État de la fiche » qu'on montre : celles de l'admin pour lui
 * seul. Aussi la fenêtre « Filtres » de la nouvelle carte (map-filters.js).
 * @returns {{key: string, label: string}[]}
 */
export function getFicheFilterRows() {
    return FICHE_FILTERS.filter(({ adminOnly }) => !adminOnly || state.isAdmin);
}

function populateFicheSection() {
    const wrap = document.getElementById('hw-fp-fiche-content');
    if (!wrap) return;
    wrap.innerHTML = '';

    getFicheFilterRows().forEach(({ key, label }) => {
        wrap.appendChild(renderRadioGroup({
            label,
            value: state.activeFilters[key] || 'all',
            options: VISIT_OPTIONS,
            onChange: (val) => {
                setActiveFilters({ ...state.activeFilters, [key]: val });
                applyFilters();
                populateFicheSection();
                refreshAllMeta();
            },
        }));
    });
}

// ─── Atoms : checkbox / radio group / incontournable ──────────────────────

// Aussi la fenêtre « Filtres » de la nouvelle carte du téléphone (map-filters.js).
export const A_VOIR_ONLY_LABEL = 'Afficher uniquement les lieux à voir';

function renderCheckbox({ label, count, checked, onChange }) {
    const row = document.createElement('label');
    row.className = 'hw-fp-checkbox' + (checked ? ' is-checked' : '');

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));

    const box = document.createElement('span');
    box.className = 'hw-fp-checkbox-box';
    box.innerHTML = '<i data-lucide="check"></i>';

    const labelEl = document.createElement('span');
    labelEl.className = 'hw-fp-checkbox-label';
    labelEl.textContent = label;

    row.appendChild(input);
    row.appendChild(box);
    row.appendChild(labelEl);

    if (count != null) {
        const countEl = document.createElement('span');
        countEl.className = 'hw-fp-checkbox-count';
        countEl.textContent = String(count);
        row.appendChild(countEl);
    }

    return row;
}

function renderRadioGroup({ label, value, options, onChange }) {
    const wrapper = document.createElement('div');
    wrapper.className = 'hw-fp-radio-wrapper';

    const labelEl = document.createElement('div');
    labelEl.className = 'hw-fp-radio-label';
    labelEl.textContent = label;
    wrapper.appendChild(labelEl);

    const group = document.createElement('div');
    group.className = 'hw-fp-radio-group';
    group.setAttribute('role', 'radiogroup');
    group.setAttribute('aria-label', label);

    options.forEach(opt => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'hw-fp-radio-btn' + (opt.value === value ? ' is-selected' : '');
        btn.textContent = opt.label;
        btn.dataset.value = opt.value;
        btn.addEventListener('click', () => onChange(opt.value));
        group.appendChild(btn);
    });

    wrapper.appendChild(group);
    return wrapper;
}

function renderIncontournableToggle({ checked, onChange }) {
    const row = document.createElement('label');
    row.className = 'hw-fp-incontournable' + (checked ? ' is-checked' : '');

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = !!checked;
    input.addEventListener('change', () => onChange(input.checked));

    const box = document.createElement('span');
    box.className = 'hw-fp-checkbox-box';
    box.innerHTML = '<i data-lucide="check"></i>';

    const label = document.createElement('span');
    label.className = 'hw-fp-incontournable-label';
    label.innerHTML = `<i data-lucide="star"></i>${A_VOIR_ONLY_LABEL}`;

    row.appendChild(input);
    row.appendChild(box);
    row.appendChild(label);
    return row;
}

// ─── Filtres actifs : SOURCE UNIQUE ───────────────────────────────────────

// État d'une ligne 3 états, tel qu'il s'écrit sur une puce.
const STATE_WORD = { all: 'tous', hide: 'masqués', only: 'seulement' };

/**
 * Filtres actifs, un par entrée `{ id, section, label }` — SOURCE UNIQUE de
 * « actif » (11/10/2026, handoff Claude Design « retouches testeurs », sujet 5) :
 * puces de la bande « Filtres actifs » (active-filters-band.js), compteur
 * « Filtres (n) » de la barre du haut (topbar-v2.js), badges et sous-titre de
 * ce panneau. Avant, trois définitions de « actif » coexistaient et
 * divergeaient : celle de la barre du haut ignorait les filtres admin (OSM,
 * Jalel…), et toutes comptaient des SECTIONS, pas des filtres.
 *
 * « Actif » = différent du défaut de CHAQUE ligne, pas de 'all' en dur : chez
 * un visiteur, « Caché aux visiteurs » vaut 'hide' au repos (ficheFilterDefault)
 * — ce n'est pas un choix, donc pas une puce.
 */
export function getActiveFilters() {
    const f = state.activeFilters || {};
    const out = [];
    if (f.zone) out.push({ id: 'zone', section: 'localisation', label: `Zone : ${f.zone}` });
    (Array.isArray(f.categories) ? f.categories : []).forEach(cat =>
        out.push({ id: `categorie:${cat}`, section: 'categories', label: cat }));
    [['vus', 'Lieux visités'], ['planifies', 'Lieux planifiés']].forEach(([key, label]) => {
        const v = f[key] || 'all';
        if (v !== 'all') out.push({ id: key, section: 'parcours', label: `${label} : ${STATE_WORD[v] || v}` });
    });
    if (f.incontournablesOnly) {
        out.push({ id: 'incontournablesOnly', section: 'parcours', label: 'Lieux à voir seulement' });
    }
    FICHE_FILTERS.forEach(({ key, label }) => {
        const v = f[key] || 'all';
        if (v !== ficheFilterDefault(key)) {
            out.push({ id: key, section: 'fiche', label: `${label} : ${STATE_WORD[v] || v}` });
        }
    });
    return out;
}

/**
 * Retire UN filtre actif (id d'une entrée de getActiveFilters) : la ligne
 * repasse à SON défaut. Puis applyFilters → data:filtered, qui rafraîchit la
 * carte, la bande, le compteur de la barre du haut et ce panneau s'il est ouvert.
 */
// Centre de Contrôle, « N lieux à vérifier » (23/11/2026) : la carte n'affiche
// que les captures Scout (filtre « Lieux à curer : seulement »).
export function showOnlyCandidates() {
    setActiveFilters({ ...state.activeFilters, candidate: 'only' });
    applyFilters();
    refreshAllMeta();
}

export function removeActiveFilter(id) {
    const f = state.activeFilters || {};
    let patch = null;
    if (id === 'zone') patch = { zone: null, zoneAround: null };
    else if (id.startsWith('categorie:')) {
        const cat = id.slice('categorie:'.length);
        patch = { categories: (f.categories || []).filter(c => c !== cat) };
    }
    else if (id === 'vus' || id === 'planifies') patch = { [id]: 'all' };
    else if (id === 'incontournablesOnly') patch = { incontournablesOnly: false };
    else if (FICHE_FILTERS.some(({ key }) => key === id)) patch = { [id]: ficheFilterDefault(id) };
    if (!patch) return;
    setActiveFilters({ ...f, ...patch });
    applyFilters();
}

// ─── Méta : sous-titre + badges sections + reset ──────────────────────────

function isSectionActive(id) {
    return getActiveFilters().some(entry => entry.section === id);
}

function refreshHeaderSubtitle() {
    const sub = document.getElementById('hw-fp-subtitle');
    if (!sub) return;
    // Même compte que le bouton « Filtres (n) » et la bande : des filtres, pas des sections.
    const n = getActiveFilters().length;
    sub.textContent = n === 0
        ? 'Aucun filtre actif'
        : `${n} filtre${n > 1 ? 's' : ''} actif${n > 1 ? 's' : ''}`;
}

function refreshSectionStates() {
    ['localisation', 'categories', 'parcours', 'fiche'].forEach(id => {
        const section = document.querySelector(`[data-section="${id}"]`);
        if (!section) return;
        const active = isSectionActive(id);
        section.classList.toggle('is-active', active);
        const badges = document.getElementById(`hw-fp-badges-${id}`);
        if (badges) {
            badges.innerHTML = active
                ? '<span class="hw-fp-section-badge-active">Actif</span>'
                : '';
        }
    });
}

function refreshResetButton() {
    const btn = document.getElementById('hw-fp-reset');
    if (btn) btn.disabled = getActiveFilters().length === 0;
}

function refreshAllMeta() {
    refreshHeaderSubtitle();
    refreshSectionStates();
    refreshResetButton();
}

// « Tout réinitialiser » du panneau et de la bande (même geste, même mot).
export function resetAll() {
    // Toutes les lignes « État de la fiche » repassent à leur défaut, y compris
    // celles de la checklist et les photos de travail : « Tout réinitialiser »
    // doit vider ce que la section affiche, pas un sous-ensemble figé.
    const ficheDefaults = Object.fromEntries(
        FICHE_FILTERS.map(({ key }) => [key, ficheFilterDefault(key)])
    );
    setActiveFilters({
        ...state.activeFilters,
        zone: null,
        zoneAround: null,
        categories: [],
        vus: 'all',
        planifies: 'all',
        ...ficheDefaults,
        incontournablesOnly: false,
    });
    applyFilters();
    refreshZonesList();
    closeZonesList();
    populateCategoriesSection();
    populateParcoursSection();
    populateFicheSection();
    refreshAllMeta();
    createIcons({ icons: appIcons });
}

// ─── Toggle pli sections ──────────────────────────────────────────────────

function toggleSection(id) {
    document.querySelector(`[data-section="${id}"]`)?.classList.toggle('is-collapsed');
}

// ─── Open / Close panel ───────────────────────────────────────────────────

export function openFilterPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    // Un seul ouvert à la fois avec la légende (elle écoute cet avis et se ferme).
    eventBus.emit('topbar:popup-opening', { id: 'filters' });
    panel.classList.add('is-open');
    document.body.classList.add('hw-filter-open'); // décale les contrôles carte (Mode Données, CSS)
    populateCategoriesSection();
    populateParcoursSection();
    populateFicheSection();
    refreshZonesList();
    refreshZoneGauge();
    refreshAllMeta();
    createIcons({ icons: appIcons });
}

export function closeFilterPanel() {
    document.getElementById(PANEL_ID)?.classList.remove('is-open');
    document.body.classList.remove('hw-filter-open');
    closeZonesList();
}

export function toggleFilterPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.classList.contains('is-open') ? closeFilterPanel() : openFilterPanel();
}

// ─── Init ─────────────────────────────────────────────────────────────────

export function setupFilterPanel() {
    // La légende s'ouvre : le panneau se ferme (ils occupent la même place).
    eventBus.on('topbar:popup-opening', ({ id }) => {
        if (id === 'info') closeFilterPanel();
    });
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;

    panel.innerHTML = buildPanelHtml();
    createIcons({ icons: appIcons });

    // Le panneau est un overlay en position:absolute DANS le conteneur Leaflet :
    // sans ça, la molette au-dessus du corps scrollable (.hw-fp-body) ou de la
    // liste des zones (.hw-fp-zones-list) remonte jusqu'à la carte et la
    // zoome/dézoome au lieu de faire défiler la liste. Attaché au panneau racine
    // (les events wheel des enfants y remontent) — survit aux re-rendus de
    // innerHTML car posé sur l'élément stable. Même pattern qu'access-point-editor.
    L.DomEvent.disableScrollPropagation(panel);

    panel.querySelector('#hw-fp-close')?.addEventListener('click', closeFilterPanel);

    panel.querySelectorAll('[data-section-toggle]').forEach(header => {
        header.addEventListener('click', () => {
            toggleSection(header.dataset.sectionToggle);
        });
    });

    panel.querySelector('#hw-fp-zone-select')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleZonesList();
    });

    // Glisser la jauge ne doit pas glisser la carte, dessous.
    const gaugeHost = panel.querySelector('#hw-fp-zone-around');
    L.DomEvent.disableClickPropagation(gaugeHost);
    bindZoneGauge(gaugeHost);

    panel.querySelector('#hw-fp-reset')?.addEventListener('click', resetAll);

    // Si l'état des filtres change ailleurs (ex: anciens boutons topbar),
    // on rafraîchit le panneau si ouvert pour rester en sync.
    eventBus.on('data:filtered', () => {
        if (panel.classList.contains('is-open')) {
            refreshZonesList();
            refreshZoneGauge();
            populateCategoriesSection();
            populateParcoursSection();
            populateFicheSection();
            refreshAllMeta();
            createIcons({ icons: appIcons });
        }
    });
}

function escapeHtml(s) {
    return String(s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
