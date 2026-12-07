// mobile-circuits.js
// Vue Mes Circuits mobile (refonte chantier mobile design — handoff Claude Design).
// Structure : .m-top header + .mc-search-row + .mc-list scrollable de .mc-card.
// Plus de pagination « 1/n » : la liste est scrollable. Toolbar 5-boutons remplacée
// par le bouton filtres (sliders icon) qui ouvre un bottom sheet aligné PC :
//   Sections : Type de circuit / Distance / Tri / Zone / Mon parcours.
// Mode instant : chaque clic applique immédiatement (la liste se met à jour
// derrière, visible quand le sheet est refermé via X / scrim).
//
// Variables module-locales (réplique PC ui-circuit-list.js) :
//   filterTypeOfficial / filterTypeVerified / filterTypeResto
//   filterMinKm / filterMaxKm
//   filterCompletion ('all' | 'todo' | 'done')
// Le sort 'verified_first' est géré comme sur PC (base proximity_asc + reorder).
// Pont vers state.filterCompleted pour préserver le shortcut "dock Filtre" mobile.

import { state, setActiveFilter, setFilterCompleted } from './state.js';
import { getPoiId, getPatrimonialName, getSearchableNames } from './data.js';
import { foldForSearch } from './text-search.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, sanitizeHTML, getZoneFromCoords } from './utils.js';
import { isCircuitTested, loadCircuitById } from './circuit.js';
import { handleCircuitVisitedToggle } from './circuit-actions.js';
import { getProcessedCircuits, formatUnseenLabel } from './circuit-list-service.js';
import { getEffectiveCircuitSort, getBaseCircuitSort } from './circuit-sort.js';
import { openStartPointModal } from './start-point.js';
import {
    getMobileSort, setMobileSort, DEFAULT_MOBILE_SORT,
    setCurrentView, setAllCircuitsOrdered, getAllCircuitsOrdered,
    pushMobileLevel, replaceMobileLevel,
    setMobileHeaderSlot,
    clearMobileViewFooter,
    setMobileFilterStrip,
} from './mobile-state.js';
import { eventBus } from './events.js';

export function initMobileCircuitsListeners() {
    eventBus.on('mobile:render-circuits-list', () => renderMobileCircuitsList());
    // Circuit scanné ou reçu par lien (circuit.js, loadCircuitFromIds) : sa
    // fiche s'ouvre, comme un toucher sur sa carte (test 5, S25, 26/11/2026 :
    // « déjà dans Heripia », mais on restait sur la liste).
    eventBus.on('mobile:open-circuit', (arg) => {
        // Circuit choisi dans la recherche de la carte d'essai (mobile-map.js) :
        // { id, replaceLevel } — sa page remplace l'entrée #recherche.
        if (arg && typeof arg === 'object') openMobileCircuit(arg.id, { replaceLevel: arg.replaceLevel });
        else openMobileCircuit(arg);
    });
}

// Fiche d'un circuit (niveau 2 au-dessus de la liste, Back → la liste).
async function openMobileCircuit(id, { replaceLevel = false } = {}) {
    if (replaceLevel) replaceMobileLevel('c');
    else pushMobileLevel('c'); // Proactif C7 : pousser entrée avant descente
    setCurrentView('circuit-details'); // Autorise renderMobilePoiList
    await loadCircuitById(id);
}

// ─── État local filtres (réplique PC) ────────────────────────────────────────
const DIST_MAX_KM = 20;
let filterTypeOfficial = false;
let filterTypeVerified = false;
let filterTypeResto    = false;
let filterMinKm        = 0;
let filterMaxKm        = DIST_MAX_KM;
let filterCompletion   = 'all'; // 'all' | 'todo' | 'done'
let filterVisibility   = 'visible'; // 'visible' | 'hidden' | 'all' (Phase 1c — réplique PC)

// Recherche texte dans Mes Circuits (filtre par nom de circuit OU nom d'un POI
// du circuit, comme PC). PR A post-merge followup : la barre de recherche
// mobile était un placeholder visuel jusqu'ici. Maintenant câblée fonctionnellement.
let searchQuery       = '';

// Détection mutation externe de state.filterCompleted (bouton « Filtre » du dock).
// Quand le dock toggle, on reflète dans filterCompletion (binaire only, pas de 'done').
let lastSeenStateFilterCompleted = false;

// Filtre POI clearable via chip (même logique que ui-circuit-list.js).
let mobilePoiFilterActive = true;
let mobileLastPoiId = null;

// Bottom sheet handles
let sheetOpen = false;
let sheetEl = null;

export function renderMobileCircuitsList() {
    const container = document.getElementById('mobile-main-container');

    // Capture l'état du focus + caret de la searchbar avant rerender.
    // setMobileHeaderSlot() remplace le DOM du header → l'input est recréé →
    // focus perdu. On le restaure à la fin si le user tapait.
    const activeId = document.activeElement?.id;
    const searchHadFocus = activeId === 'mobile-mc-search-input';
    const searchCaretPos = searchHadFocus ? document.activeElement.selectionStart : null;

    // Vue Mes Circuits : pas de footer custom → clear le view-footer pour
    // restaurer le dock.
    clearMobileViewFooter();

    // Sync depuis state.filterCompleted (dock button mobile) — préserve 'done'
    // sauf si le dock a explicitement remis à false.
    if (state.filterCompleted !== lastSeenStateFilterCompleted) {
        filterCompletion = state.filterCompleted ? 'todo' : 'all';
        lastSeenStateFilterCompleted = state.filterCompleted;
    }

    // Filtre POI courant (si on revient d'une fiche POI avec un POI sélectionné)
    let filterPoiId = null;
    let currentPoiFeature = null;
    let currentPoiId = null;
    if (state.currentFeatureId !== null && state.loadedFeatures[state.currentFeatureId]) {
        currentPoiFeature = state.loadedFeatures[state.currentFeatureId];
        currentPoiId = getPoiId(currentPoiFeature);
    }
    if (currentPoiId !== mobileLastPoiId) {
        mobilePoiFilterActive = true;
        mobileLastPoiId = currentPoiId;
    }
    if (currentPoiId && mobilePoiFilterActive) {
        filterPoiId = currentPoiId;
    }

    // Sort : 'verified_first' → délégué au service en 'proximity_asc' puis reorder.
    const sortMode = getEffectiveSort();
    const baseSortMode = getBaseCircuitSort(sortMode);
    const legacyFilterTodo = filterCompletion === 'todo';

    let circuitsToDisplay = getProcessedCircuits(
        baseSortMode,
        legacyFilterTodo,
        state.activeFilters.zone || null,
        filterPoiId,
        filterVisibility
    );

    // Filtre completion 'done' : circuits déjà marqués fait (post-service)
    if (filterCompletion === 'done') {
        circuitsToDisplay = circuitsToDisplay.filter(c => c._isCompleted);
    }

    // Recherche : matche dans le circuit (nom, zone, POIs). Placeholder
    // « Rechercher dans les circuits… » couvre les 3 cas de façon implicite.
    // PC a un bug pré-existant (ne matche pas par zone) qu'on n'introduit pas
    // côté mobile. Cf. PR ultérieure pour fix côté PC (ui-circuit-list.js).
    const q = foldForSearch(searchQuery);
    if (q) {
        circuitsToDisplay = circuitsToDisplay.filter(c => {
            if (foldForSearch(c.name).includes(q)) return true;
            if (foldForSearch(c._zoneName).includes(q)) return true;
            if (Array.isArray(c.poiIds)) {
                return c.poiIds.some(id => {
                    const f = state.loadedFeatures.find(g => getPoiId(g) === id);
                    if (!f) return false;
                    return getSearchableNames(f).some(n => foldForSearch(n).includes(q));
                });
            }
            return false;
        });
    }

    // Filtres type (post-service, comme PC)
    if (filterTypeOfficial) circuitsToDisplay = circuitsToDisplay.filter(c => c.isOfficial);
    if (filterTypeVerified) circuitsToDisplay = circuitsToDisplay.filter(c => c.isOfficial && isCircuitTested(c.id));
    if (filterTypeResto)    circuitsToDisplay = circuitsToDisplay.filter(c => c._hasRestaurant);

    // Filtre distance (range min → max, en mètres : c._dist)
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) {
        const minM = filterMinKm * 1000;
        const maxM = filterMaxKm * 1000;
        circuitsToDisplay = circuitsToDisplay.filter(c => {
            const d = c._dist || 0;
            return d >= minM && d <= maxM;
        });
    }

    // Tri 'verified_first' — vérifiés en tête, le reste conserve l'ordre
    if (sortMode === 'verified_first') {
        circuitsToDisplay = [
            ...circuitsToDisplay.filter(c => c.isOfficial && isCircuitTested(c.id)),
            ...circuitsToDisplay.filter(c => !(c.isOfficial && isCircuitTested(c.id))),
        ];
    }

    setAllCircuitsOrdered(circuitsToDisplay); // Mémorise pour le swipe entre circuits

    // Met à jour le compteur live du bouton « Voir X circuits » de la sheet
    // si elle est ouverte (sinon no-op).
    updateSheetApplyCount();

    // ─── Header slot : .m-top + .mc-search-row ────────────────────────────────
    // Bouton filtres affiche un badge n quand au moins un filtre est actif.
    const n = countActiveFilters();
    const headerHtml = `
        <div class="m-top">
            <div class="m-top-trail"></div>
            <div class="m-top-title">Mes Circuits</div>
            <div class="m-top-trail"></div>
        </div>
        <div class="mc-search-row">
            <label class="mc-search" role="search">
                <i data-lucide="search"></i>
                <input type="search" id="mobile-mc-search-input" placeholder="Rechercher dans les circuits…" value="${escapeHtml(searchQuery)}" autocomplete="off">
                <button type="button" class="mc-search-clear ${searchQuery ? '' : 'is-hidden'}" id="mobile-mc-search-clear" aria-label="Effacer la recherche">
                    <i data-lucide="x"></i>
                </button>
            </label>
            <button class="mc-icon-btn" id="mobile-mc-filter-btn" aria-label="Filtres">
                <i data-lucide="sliders-horizontal"></i>
                ${n > 0 ? `<span class="badge-n">${n}</span>` : ''}
            </button>
        </div>
    `;
    setMobileHeaderSlot(sanitizeHTML(headerHtml));
    bindFilterStrip();
    renderFilterStrip();
    syncDockFilterButton();

    // ─── Body : liste des cartes circuit ──────────────────────────────────────
    let html = `<div class="mobile-list-container" id="mobile-circuits-list">`;

    // Chip « Filtré par : [POI] ✕ » au-dessus de la liste
    if (filterPoiId && currentPoiFeature) {
        const poiName = getPatrimonialName(currentPoiFeature);
        html += `
            <div class="explorer-poi-filter-chip" id="mobile-poi-filter-chip">
                <i data-lucide="map-pin" class="icon-16"></i>
                <span class="explorer-poi-filter-chip-label">Filtré par : <strong dir="auto">${escapeHtml(poiName)}</strong></span>
                <button type="button" class="explorer-poi-filter-chip-clear" id="mobile-poi-filter-chip-clear" title="Retirer le filtre" aria-label="Retirer le filtre">
                    <i data-lucide="x" class="icon-16"></i>
                </button>
            </div>
        `;
    }

    const hasAnyCircuits = (state.officialCircuits?.length || 0) + (state.myCircuits?.length || 0) > 0;

    if (!hasAnyCircuits) {
        html += `<p class="mobile-empty-state">
            Aucun circuit enregistré.<br>
            Pour charger une sauvegarde : <b>Menu &gt; Sauvegarder</b>, puis « Restaurer ».
        </p>`;
    } else if (circuitsToDisplay.length === 0) {
        html += `<div class="mobile-finished-state">
            <i data-lucide="check-circle" class="mobile-check-icon-large"></i>
            <p>${pickEmptyHint()}</p>
            <button id="btn-reset-filter-inline" class="mobile-reset-filter-btn">
                Tout afficher
            </button>
        </div>`;
    } else {
        html += `<div class="mc-list">`;
        circuitsToDisplay.forEach(circuit => {
            const displayName = circuit.name
                .replace(/^(Circuit de |Boucle de )/i, '');
            const isDone = circuit._isCompleted;
            const isActive = state.activeCircuitId === circuit.id;
            const isTested = circuit.isOfficial && isCircuitTested(circuit.id);
            const flag = circuit.isOfficial
                ? (isTested ? 'verified' : 'official')
                : 'none';
            const flagText = flag === 'verified' ? 'OFFICIEL · VÉRIFIÉ'
                          : flag === 'official' ? 'OFFICIEL'
                          : '';
            const kmNum = (circuit._distDisplay || '').replace(/\s*km\s*$/i, '');

            html += `
                <article class="mc-card${isDone ? ' is-done' : ''}${isActive ? ' is-active' : ''}" data-flag="${flag}" data-id="${circuit.id}" role="button" tabindex="0">
                    <div class="mc-line1">
                        <h3 class="mc-title">${escapeHtml(displayName)}</h3>
                        <button type="button" class="mc-done mobile-toggle-visited" data-id="${circuit.id}" data-visited="${isDone}" aria-label="${isDone ? 'Marquer comme non fait' : 'Marquer comme fait'}" title="${isDone ? 'Marquer comme non fait' : 'Marquer comme fait'}">
                            <i data-lucide="${isDone ? 'check-circle' : 'circle'}"></i>
                        </button>
                    </div>
                    <div class="mc-meta">
                        <span class="mc-stat"><b>${circuit._poiCount}</b> lieu${circuit._poiCount > 1 ? 'x' : ''}</span>
                        <span class="mc-stat"><b>${kmNum}</b> km</span>
                        ${circuit._zoneName ? `<span class="mc-zone">${escapeHtml(circuit._zoneName)}</span>` : ''}
                        ${circuit._hasRestaurant ? `<span class="mc-resto"><i data-lucide="utensils"></i>Resto</span>` : ''}
                        ${formatUnseenLabel(circuit) ? `<span class="mc-unseen">${formatUnseenLabel(circuit)}</span>` : ''}
                    </div>
                    ${flagText ? `<div class="mc-flag"><span class="dot"></span>${flagText}</div>` : ''}
                </article>
            `;
        });
        html += `</div>`;
    }

    html += `</div>`;
    container.innerHTML = sanitizeHTML(html);

    // ─── Icons + event listeners ──────────────────────────────────────────────
    const headerSlot = document.getElementById('mobile-header-slot');
    if (headerSlot) createIcons({ icons: appIcons, root: headerSlot });
    createIcons({ icons: appIcons, root: container });

    // Input recherche : filtre par nom de circuit OU nom d'un POI (réplique PC).
    // Pas d'autofocus (cf. PR #563 — autofocus déclenche le clavier mobile au
    // mount, indésirable). Le focus est restauré dans renderMobileCircuitsList
    // si le user était en train de taper (sinon perte de focus à chaque frappe
    // car setMobileHeaderSlot remplace le DOM du header).
    const searchInput = document.getElementById('mobile-mc-search-input');
    const searchClear = document.getElementById('mobile-mc-search-clear');
    if (searchInput) {
        searchInput.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            if (searchClear) searchClear.classList.toggle('is-hidden', !searchQuery);
            renderMobileCircuitsList();
        });
    }
    if (searchClear) {
        searchClear.addEventListener('click', (e) => {
            e.stopPropagation();
            searchQuery = '';
            if (searchInput) searchInput.value = '';
            searchClear.classList.add('is-hidden');
            renderMobileCircuitsList();
            // Re-focus l'input après rerender (sinon clavier mobile se ferme).
            document.getElementById('mobile-mc-search-input')?.focus();
        });
    }

    // Bouton filtres : ouvre le bottom sheet aligné PC.
    const filterBtn = document.getElementById('mobile-mc-filter-btn');
    if (filterBtn) filterBtn.addEventListener('click', () => openMobileFiltersSheet());

    // Chip POI : clear
    const chipClearBtn = document.getElementById('mobile-poi-filter-chip-clear');
    if (chipClearBtn) {
        chipClearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            mobilePoiFilterActive = false;
            renderMobileCircuitsList();
        });
    }

    // Bouton « Tout afficher » de l'état « tout terminé » / vide
    const resetBtn = document.getElementById('btn-reset-filter-inline');
    if (resetBtn) {
        resetBtn.addEventListener('click', () => {
            resetAllMobileFilters();
        });
    }

    // Clic sur une carte : ouvre le circuit (sauf clic sur le toggle « fait »)
    container.querySelectorAll('.mc-card').forEach(card => {
        card.addEventListener('click', async (e) => {
            const toggleBtn = e.target.closest('.mobile-toggle-visited');
            if (toggleBtn) {
                e.stopPropagation();
                const id = toggleBtn.dataset.id;
                const isVisited = toggleBtn.dataset.visited === 'true';
                const result = await handleCircuitVisitedToggle(id, isVisited);
                if (result.success) {
                    renderMobileCircuitsList();
                }
                return;
            }
            if (e.target.closest('a')) return;
            await openMobileCircuit(card.dataset.id);
        });
        // La carte porte role="button" mais n'avait pas de handler clavier
        // (audit AC8 — patron à moitié câblé) : Enter/Espace = clic.
        card.addEventListener('keydown', (e) => {
            // Seulement si le focus est sur la carte elle-même : un Enter sur
            // le toggle « fait » interne doit garder son activation native.
            if (e.target !== card) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                card.click();
            }
        });
    });

    // Restaure le focus searchbar (et la position du caret) si le user tapait.
    // setMobileHeaderSlot a recréé l'input → focus naturellement perdu.
    if (searchHadFocus) {
        const newInput = document.getElementById('mobile-mc-search-input');
        if (newInput) {
            newInput.focus();
            if (searchCaretPos !== null) {
                try { newInput.setSelectionRange(searchCaretPos, searchCaretPos); } catch { /* iOS edge */ }
            }
        }
    }
}

// ─── Filtres actifs : une entrée par filtre ──────────────────────────────────
// Source unique du badge n (bouton réglages) et de la bande de puces au-dessus
// du dock (handoff Claude Design « écran bas », lot 2, 12/11/2026). Libellés
// repris du panneau de filtres.
const SORT_LABELS = { proximity_asc: 'Proximité', dist_asc: 'Court', dist_desc: 'Long', verified_first: 'Vérifiés d\'abord' };

export function getActiveMobileFilters() {
    const out = [];
    if (filterTypeOfficial) out.push({ id: 'official', label: 'Officiels' });
    if (filterTypeVerified) out.push({ id: 'verified', label: 'Vérifiés' });
    if (filterTypeResto)    out.push({ id: 'resto', label: 'Avec resto' });
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) {
        out.push({ id: 'distance', label: `${filterMinKm} → ${filterMaxKm} km` });
    }
    if (state.activeFilters?.zone) out.push({ id: 'zone', label: state.activeFilters.zone });
    if (filterCompletion !== 'all') {
        out.push({ id: 'completion', label: filterCompletion === 'todo' ? 'À faire' : 'Faits' });
    }
    if (filterVisibility !== 'visible') {
        out.push({ id: 'visibility', label: filterVisibility === 'hidden' ? 'Cachés' : 'Cachés compris' });
    }
    // Le tri ne compte que s'il diverge du tri par défaut, comparés tous deux
    // tels qu'appliqués : sans point de départ, choisir « Court » revient au défaut.
    const sort = getEffectiveSort();
    if (sort !== getEffectiveSort(DEFAULT_MOBILE_SORT)) {
        out.push({ id: 'sort', label: `Tri : ${SORT_LABELS[sort] || sort}` });
    }
    return out;
}

function countActiveFilters() {
    return getActiveMobileFilters().length;
}

// Retire UN filtre (id d'une entrée de getActiveMobileFilters) : il repasse à
// son défaut, comme le ferait le panneau.
export function removeMobileFilter(id) {
    if (id === 'official') filterTypeOfficial = false;
    else if (id === 'verified') filterTypeVerified = false;
    else if (id === 'resto') filterTypeResto = false;
    else if (id === 'distance') { filterMinKm = 0; filterMaxKm = DIST_MAX_KM; }
    else if (id === 'zone') setActiveFilter('zone', null);
    else if (id === 'completion') {
        filterCompletion = 'all';
        setFilterCompleted(false);
        lastSeenStateFilterCompleted = false;
    }
    else if (id === 'visibility') filterVisibility = 'visible';
    else if (id === 'sort') setMobileSort(DEFAULT_MOBILE_SORT);
    else return;
    renderMobileCircuitsList();
    if (sheetOpen) renderFilterSheetBody();
}

function renderFilterStrip() {
    const filters = getActiveMobileFilters();
    if (filters.length === 0) { setMobileFilterStrip(''); return; }
    setMobileFilterStrip(`
        ${filters.map(({ id, label }) => `
            <button type="button" class="m-chip" data-remove="${escapeHtml(id)}"
                    aria-label="Retirer le filtre ${escapeHtml(label)}">
                <span>${escapeHtml(label)}</span><i data-lucide="x"></i>
            </button>`).join('')}
        <button type="button" class="m-chip-reset" data-clear>Tout réinitialiser</button>`);
    const strip = document.getElementById('mobile-filter-strip');
    if (strip) createIcons({ icons: appIcons, root: strip });
}

// Un seul écouteur (la bande est un élément fixe d'index.html, son contenu
// est remplacé à chaque rendu). Au clavier, le focus passe à la première puce
// restante, sinon au bouton réglages de l'en-tête.
let filterStripBound = false;
function bindFilterStrip() {
    const strip = document.getElementById('mobile-filter-strip');
    if (!strip || filterStripBound) return;
    filterStripBound = true;
    strip.addEventListener('click', (e) => {
        const remove = e.target.closest('[data-remove]');
        const clear = e.target.closest('[data-clear]');
        if (!remove && !clear) return;
        const byKeyboard = e.detail === 0;
        if (remove) removeMobileFilter(remove.dataset.remove);
        else resetAllMobileFilters();
        if (byKeyboard) {
            const next = strip.hidden ? document.getElementById('mobile-mc-filter-btn')
                : strip.querySelector('.m-chip, .m-chip-reset');
            next?.focus();
        }
    });
}

// Le bouton « Filtre » du dock bascule Tout / À faire (mobile-nav.js) et
// n'était mis à jour qu'à son propre clic : retirer « À faire » depuis une
// puce ou tout réinitialiser le laissait allumé. Resynchronisé à chaque rendu.
function syncDockFilterButton() {
    const btn = document.getElementById('btn-mobile-filter');
    if (!btn) return;
    const on = Boolean(state.filterCompleted);
    if (btn.classList.contains('is-filter-active') === on) return;
    btn.classList.toggle('is-filter-active', on);
    btn.innerHTML = `<i data-lucide="${on ? 'list-checks' : 'list'}"></i><span>${on ? 'A faire' : 'Tout'}</span>`;
    createIcons({ icons: appIcons, root: btn });
}

// Tri réellement appliqué (règle partagée avec le PC, cf. circuit-sort.js).
function getEffectiveSort(sort = getMobileSort()) {
    return getEffectiveCircuitSort(sort);
}

function pickEmptyHint() {
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) {
        return `Aucun circuit entre ${filterMinKm} et ${filterMaxKm} km. Élargis la fourchette ou réinitialise.`;
    }
    if (filterTypeVerified) return 'Aucun circuit vérifié pour ces critères. Décoche "Vérifiés" pour élargir.';
    if (filterTypeOfficial) return 'Aucun officiel pour ces critères. Décoche "Officiels" pour voir aussi tes circuits perso.';
    if (filterTypeResto)    return 'Aucun circuit avec resto pour ces critères.';
    if (filterCompletion === 'todo') return 'Bravo ! Tous les circuits sont faits.';
    if (filterCompletion === 'done') return 'Aucun circuit n\'a encore été marqué « fait ».';
    if (state.activeFilters?.zone) return `Aucun circuit dans la zone « ${state.activeFilters.zone} ».`;
    return 'Aucun circuit avec ces filtres. Réinitialise pour tout voir.';
}

// ─── Reset global ────────────────────────────────────────────────────────────
function resetAllMobileFilters() {
    filterTypeOfficial = false;
    filterTypeVerified = false;
    filterTypeResto    = false;
    filterMinKm        = 0;
    filterMaxKm        = DIST_MAX_KM;
    filterCompletion   = 'all';
    filterVisibility   = 'visible';
    setFilterCompleted(false);
    lastSeenStateFilterCompleted = false;
    setMobileSort(DEFAULT_MOBILE_SORT);
    setActiveFilter('zone', null);
    renderMobileCircuitsList();
    if (sheetOpen) renderFilterSheetBody();
}

// ─── Bottom sheet — overlay aligné PC ────────────────────────────────────────
function openMobileFiltersSheet() {
    if (sheetOpen) return;
    sheetOpen = true;

    const overlay = document.createElement('div');
    overlay.className = 'filter-sheet-scrim';
    overlay.id = 'filter-sheet-scrim';
    overlay.innerHTML = `
        <div class="filter-sheet" role="dialog" aria-modal="true" aria-labelledby="filter-sheet-title">
            <div class="filter-sheet-handle"></div>
            <div class="filter-sheet-head">
                <div class="ttl" id="filter-sheet-title">
                    <i data-lucide="sliders-horizontal"></i>
                    Filtres
                    <span class="badge-n filter-sheet-badge" id="filter-sheet-badge" hidden></span>
                </div>
                <button class="x" id="filter-sheet-close" aria-label="Fermer">
                    <i data-lucide="x"></i>
                </button>
            </div>
            <div class="filter-sheet-body" id="filter-sheet-body"></div>
            <div class="filter-sheet-foot">
                <button class="filter-reset" id="filter-sheet-reset" type="button">
                    <i data-lucide="rotate-ccw"></i>Tout réinitialiser
                </button>
                <button class="filter-sheet-apply" id="filter-sheet-apply" type="button">
                    Voir <span id="filter-sheet-apply-count">${getAllCircuitsOrdered().length}</span> circuit<span id="filter-sheet-apply-plural">${getAllCircuitsOrdered().length > 1 ? 's' : ''}</span>
                </button>
            </div>
        </div>
    `;
    document.body.appendChild(overlay);
    sheetEl = overlay;

    renderFilterSheetBody();

    // Listeners globaux
    overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeMobileFiltersSheet();
    });
    overlay.querySelector('#filter-sheet-close')?.addEventListener('click', closeMobileFiltersSheet);
    overlay.querySelector('#filter-sheet-reset')?.addEventListener('click', () => {
        resetAllMobileFilters();
    });
    // Bouton « Voir X circuits » → ferme la sheet (filtres déjà appliqués en
    // temps réel pendant la sélection, donc rien d'autre à faire ici).
    overlay.querySelector('#filter-sheet-apply')?.addEventListener('click', closeMobileFiltersSheet);

    // Esc ferme aussi
    document.addEventListener('keydown', onEscClose);

    // Animation d'entrée (next frame)
    requestAnimationFrame(() => overlay.classList.add('is-open'));
}

function closeMobileFiltersSheet() {
    if (!sheetOpen || !sheetEl) return;
    sheetEl.classList.remove('is-open');
    document.removeEventListener('keydown', onEscClose);
    const el = sheetEl;
    setTimeout(() => {
        el.remove();
        if (sheetEl === el) sheetEl = null;
        sheetOpen = false;
    }, 240);
}

function onEscClose(e) {
    if (e.key === 'Escape' && sheetOpen) closeMobileFiltersSheet();
}

function updateSheetBadge() {
    if (!sheetEl) return;
    const badge = sheetEl.querySelector('#filter-sheet-badge');
    if (!badge) return;
    const n = countActiveFilters();
    if (n > 0) {
        badge.textContent = String(n);
        badge.hidden = false;
    } else {
        badge.hidden = true;
    }
}

// Met à jour le compteur live du bouton « Voir X circuits » dans le footer
// de la sheet. À appeler après chaque modif de filtre (le count est lu depuis
// getAllCircuitsOrdered qui a été mis à jour par renderMobileCircuitsList).
function updateSheetApplyCount() {
    if (!sheetEl) return;
    const countEl = sheetEl.querySelector('#filter-sheet-apply-count');
    const pluralEl = sheetEl.querySelector('#filter-sheet-apply-plural');
    if (!countEl) return;
    const count = getAllCircuitsOrdered().length;
    countEl.textContent = String(count);
    if (pluralEl) pluralEl.textContent = count > 1 ? 's' : '';
}

function renderFilterSheetBody() {
    if (!sheetEl) return;
    const body = sheetEl.querySelector('#filter-sheet-body');
    if (!body) return;

    const distLabel = (filterMinKm === 0 && filterMaxKm === DIST_MAX_KM)
        ? `${DIST_MAX_KM} km (tous)`
        : `${filterMinKm} → ${filterMaxKm} km`;
    const minPct = (filterMinKm / DIST_MAX_KM) * 100;
    const maxPct = (filterMaxKm / DIST_MAX_KM) * 100;

    // Zones disponibles (un compteur par zone visible)
    const zonesMap = {};
    const allCircuits = [...(state.officialCircuits || []), ...(state.myCircuits || [])];
    allCircuits.forEach(c => {
        const validPois = (c.poiIds || [])
            .map(id => state.loadedFeatures.find(f => getPoiId(f) === id))
            .filter(f => f);
        if (validPois.length > 0) {
            const [lng, lat] = validPois[0].geometry.coordinates;
            const z = getZoneFromCoords(lat, lng);
            if (z) zonesMap[z] = (zonesMap[z] || 0) + 1;
        }
    });
    const sortedZones = Object.keys(zonesMap).sort();
    const currentZone = state.activeFilters?.zone || null;
    const currentSort = getEffectiveSort();

    body.innerHTML = `
        <!-- Type de circuit -->
        <div class="filter-section">
            <div class="lbl">Type de circuit</div>
            <button class="fchk ${filterTypeOfficial ? 'is-on' : ''}" data-fchk="official" type="button">
                <span class="ico-leading brand"><i data-lucide="badge-check"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Officiels uniquement</span>
                    <span class="lab-hint">Circuits édités par l'équipe Heripia</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
            <button class="fchk ${filterTypeVerified ? 'is-on' : ''}" data-fchk="verified" type="button">
                <span class="ico-leading ok"><i data-lucide="shield-check"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Vérifiés sur le terrain</span>
                    <span class="lab-hint">Sous-ensemble des officiels, testés à pied</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
            <button class="fchk ${filterTypeResto ? 'is-on' : ''}" data-fchk="resto" type="button">
                <span class="ico-leading amber"><i data-lucide="utensils"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Avec restaurant en fin</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
        </div>

        <!-- Distance -->
        <div class="filter-section">
            <div class="lbl"><span>Distance</span><span class="v" id="ms-fslider-value">${distLabel}</span></div>
            <div class="fslider">
                <div class="fslider-track-wrap" id="ms-fslider">
                    <div class="fslider-track"></div>
                    <div class="fslider-fill" id="ms-fslider-fill" style="left:${minPct}%;width:${maxPct - minPct}%"></div>
                    <div class="fslider-handle" id="ms-fslider-handle-min" data-handle="min" style="left:${minPct}%">
                        <div class="fslider-bubble" id="ms-fslider-bubble-min">${filterMinKm} km</div>
                    </div>
                    <div class="fslider-handle" id="ms-fslider-handle-max" data-handle="max" style="left:${maxPct}%">
                        <div class="fslider-bubble" id="ms-fslider-bubble-max">${filterMaxKm} km</div>
                    </div>
                </div>
                <div class="fslider-scale"><span>0 km</span><span>10 km</span><span>${DIST_MAX_KM} km</span></div>
            </div>
        </div>

        <!-- Tri -->
        <div class="filter-section">
            <div class="lbl">Tri</div>
            <div class="ms-sort-grid" id="ms-sort-grid">
                <button class="ms-sort-btn ${currentSort === 'proximity_asc' ? 'is-on' : ''}" data-sort="proximity_asc" type="button">
                    <i data-lucide="home"></i><span>Proximité</span>
                </button>
                <button class="ms-sort-btn ${currentSort === 'dist_asc' ? 'is-on' : ''}" data-sort="dist_asc" type="button">
                    <i data-lucide="arrow-down-0-1"></i><span>Court</span>
                </button>
                <button class="ms-sort-btn ${currentSort === 'dist_desc' ? 'is-on' : ''}" data-sort="dist_desc" type="button">
                    <i data-lucide="arrow-up-1-0"></i><span>Long</span>
                </button>
                <button class="ms-sort-btn ${currentSort === 'verified_first' ? 'is-on' : ''}" data-sort="verified_first" type="button">
                    <i data-lucide="shield-check"></i><span>Vérifiés</span>
                </button>
            </div>
            ${state.homeLocation && currentSort === 'proximity_asc' ? `
            <div class="sp-hint">
                <i data-lucide="locate-fixed"></i>
                <span>Depuis <strong>${escapeHtml(state.homeLocation.label || 'lieu défini')}</strong></span>
                <button type="button" class="sp-edit" id="ms-sp-edit">modifier</button>
            </div>` : ''}
        </div>

        <!-- Zone -->
        <div class="filter-section">
            <div class="lbl">Zone</div>
            <div class="ms-zone-list" id="ms-zone-list">
                <button class="ms-zone-item ${!currentZone ? 'is-on' : ''}" data-zone="" type="button">
                    <span class="ms-zone-label"><i data-lucide="globe"></i>Toutes les zones</span>
                </button>
                ${sortedZones.map(z => `
                    <button class="ms-zone-item ${currentZone === z ? 'is-on' : ''}" data-zone="${escapeHtml(z)}" type="button">
                        <span class="ms-zone-label"><i data-lucide="map-pin"></i>${escapeHtml(z)}</span>
                        <span class="ms-zone-count">${zonesMap[z]}</span>
                    </button>
                `).join('')}
            </div>
        </div>

        <!-- Mon parcours -->
        <div class="filter-section">
            <div class="lbl">Mon parcours</div>
            <div class="fseg" id="ms-fseg-completion">
                <button class="${filterCompletion === 'all' ? 'is-on' : ''}" data-completion="all" type="button">
                    Tout
                </button>
                <button class="${filterCompletion === 'todo' ? 'is-on' : ''}" data-completion="todo" type="button">
                    <i data-lucide="list-todo"></i>À faire
                </button>
                <button class="${filterCompletion === 'done' ? 'is-on' : ''}" data-completion="done" type="button">
                    <i data-lucide="check"></i>Fait
                </button>
            </div>
        </div>

        <!-- Visibilité (Phase 1c) -->
        <div class="filter-section">
            <div class="lbl">Visibilité</div>
            <div class="fseg" id="ms-fseg-visibility">
                <button class="${filterVisibility === 'visible' ? 'is-on' : ''}" data-visibility="visible" type="button" title="Masquer les circuits que tu as cachés (défaut)">
                    <i data-lucide="eye"></i>Visibles
                </button>
                <button class="${filterVisibility === 'hidden' ? 'is-on' : ''}" data-visibility="hidden" type="button" title="Voir uniquement les circuits cachés pour les réafficher">
                    <i data-lucide="eye-off"></i>Cachés
                </button>
                <button class="${filterVisibility === 'all' ? 'is-on' : ''}" data-visibility="all" type="button">
                    Tout
                </button>
            </div>
        </div>
    `;

    createIcons({ icons: appIcons, root: body });
    updateSheetBadge();

    // ─── Listeners ───────────────────────────────────────────────────────────

    // Type checkboxes (fchk)
    body.querySelectorAll('.fchk').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.fchk;
            handleFchkToggle(key);
        });
    });

    // Sort grid
    body.querySelectorAll('.ms-sort-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const v = btn.dataset.sort;
            if (v === 'proximity_asc' && !state.homeLocation) {
                // Pas de point de départ → on le fait définir (GPS ou lieu de l'app).
                const home = await openStartPointModal();
                if (!home) return; // annulé → on ne change pas le tri
            }
            setMobileSort(v);
            renderFilterSheetBody();
            renderMobileCircuitsList();
        });
    });

    // Lien « modifier » du point de départ (affiché sous le tri Proximité).
    const spEditBtn = body.querySelector('#ms-sp-edit');
    if (spEditBtn) {
        spEditBtn.addEventListener('click', async () => {
            await openStartPointModal();
            renderFilterSheetBody();
            renderMobileCircuitsList();
        });
    }

    // Zone list
    body.querySelectorAll('.ms-zone-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const v = btn.dataset.zone || null;
            setActiveFilter('zone', v);
            renderFilterSheetBody();
            renderMobileCircuitsList();
        });
    });

    // Mon parcours (segmented)
    body.querySelectorAll('#ms-fseg-completion button[data-completion]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterCompletion = btn.dataset.completion;
            setFilterCompleted(filterCompletion === 'todo');
            lastSeenStateFilterCompleted = (filterCompletion === 'todo');
            renderFilterSheetBody();
            renderMobileCircuitsList();
        });
    });

    // Visibilité (segmented) — Phase 1c
    body.querySelectorAll('#ms-fseg-visibility button[data-visibility]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterVisibility = btn.dataset.visibility;
            renderFilterSheetBody();
            renderMobileCircuitsList();
        });
    });

    // Slider (range)
    const slider = body.querySelector('#ms-fslider');
    if (slider) setupMobileSlider(slider);
}

function handleFchkToggle(key) {
    if (key === 'official') {
        filterTypeOfficial = !filterTypeOfficial;
        if (!filterTypeOfficial) filterTypeVerified = false;
    } else if (key === 'verified') {
        filterTypeVerified = !filterTypeVerified;
        if (filterTypeVerified) filterTypeOfficial = true;
    } else if (key === 'resto') {
        filterTypeResto = !filterTypeResto;
    }
    // Toggle in-place les classes is-on (pas de rerender HTML — préserve les
    // listeners et l'identité DOM, plus stable pour clicks rapides successifs).
    syncFchkClasses();
    updateSheetBadge();
    renderMobileCircuitsList();
}

function syncFchkClasses() {
    if (!sheetEl) return;
    sheetEl.querySelector('.fchk[data-fchk="official"]')?.classList.toggle('is-on', filterTypeOfficial);
    sheetEl.querySelector('.fchk[data-fchk="verified"]')?.classList.toggle('is-on', filterTypeVerified);
    sheetEl.querySelector('.fchk[data-fchk="resto"]')?.classList.toggle('is-on', filterTypeResto);
}

// Slider double-handle (range min/max), pointer events, touch-friendly.
// Réplique du setupSlider PC, adapté au préfixe `ms-` côté mobile.
function setupMobileSlider(track) {
    if (!sheetEl) return;
    const fill = sheetEl.querySelector('#ms-fslider-fill');
    const handleMin = sheetEl.querySelector('#ms-fslider-handle-min');
    const handleMax = sheetEl.querySelector('#ms-fslider-handle-max');
    const bubbleMin = sheetEl.querySelector('#ms-fslider-bubble-min');
    const bubbleMax = sheetEl.querySelector('#ms-fslider-bubble-max');
    const valueLabel = sheetEl.querySelector('#ms-fslider-value');

    let activeHandle = null;

    function pickClosestHandle(clientX) {
        const rect = track.getBoundingClientRect();
        const x = clientX - rect.left;
        const minX = (filterMinKm / DIST_MAX_KM) * rect.width;
        const maxX = (filterMaxKm / DIST_MAX_KM) * rect.width;
        return Math.abs(x - minX) <= Math.abs(x - maxX) ? 'min' : 'max';
    }

    function updateFromX(clientX) {
        if (!activeHandle) return;
        const rect = track.getBoundingClientRect();
        const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        let km = Math.round(pct * DIST_MAX_KM);
        if (activeHandle === 'min') {
            km = Math.min(km, filterMaxKm);
            if (km === filterMinKm) return;
            filterMinKm = km;
        } else {
            km = Math.max(km, filterMinKm);
            if (km === filterMaxKm) return;
            filterMaxKm = km;
        }
        applyVisualSlider();
        renderMobileCircuitsList();
        updateSheetBadge();
    }

    function applyVisualSlider() {
        const minPct = (filterMinKm / DIST_MAX_KM) * 100;
        const maxPct = (filterMaxKm / DIST_MAX_KM) * 100;
        if (fill) {
            fill.style.left = minPct + '%';
            fill.style.width = (maxPct - minPct) + '%';
        }
        if (handleMin) handleMin.style.left = minPct + '%';
        if (handleMax) handleMax.style.left = maxPct + '%';
        if (bubbleMin) bubbleMin.textContent = `${filterMinKm} km`;
        if (bubbleMax) bubbleMax.textContent = `${filterMaxKm} km`;
        if (valueLabel) {
            valueLabel.textContent = (filterMinKm === 0 && filterMaxKm === DIST_MAX_KM)
                ? `${DIST_MAX_KM} km (tous)`
                : `${filterMinKm} → ${filterMaxKm} km`;
        }
    }

    track.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        try { track.setPointerCapture(e.pointerId); } catch { /* iOS edge */ }
        const handleHit = e.target.closest('.fslider-handle');
        activeHandle = handleHit ? handleHit.dataset.handle : pickClosestHandle(e.clientX);
        track.classList.add('is-active');
        if (handleMin) handleMin.classList.toggle('is-active', activeHandle === 'min');
        if (handleMax) handleMax.classList.toggle('is-active', activeHandle === 'max');
        updateFromX(e.clientX);
    });
    track.addEventListener('pointermove', (e) => {
        if (track.hasPointerCapture && track.hasPointerCapture(e.pointerId)) {
            updateFromX(e.clientX);
        }
    });
    const endDrag = (e) => {
        try { track.releasePointerCapture(e.pointerId); } catch { /* ok */ }
        track.classList.remove('is-active');
        if (handleMin) handleMin.classList.remove('is-active');
        if (handleMax) handleMax.classList.remove('is-active');
        activeHandle = null;
    };
    track.addEventListener('pointerup', endDrag);
    track.addEventListener('pointercancel', endDrag);
}
