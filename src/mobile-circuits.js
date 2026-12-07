// mobile-circuits.js
// Vue Mes Circuits mobile (refonte chantier mobile design — handoff Claude Design).
// Structure : .m-top header + .mc-search-row + .mc-list scrollable de .mc-card.
// Plus de pagination « 1/n » : la liste est scrollable. Toolbar 5-boutons remplacée
// par le bouton filtres (sliders icon) qui ouvre un bottom sheet aligné PC :
//   Sections : Type de circuit / Distance / Tri / Zone / Mon parcours.
// Mode instant : chaque clic applique immédiatement (la liste se met à jour
// derrière, visible quand le sheet est refermé via X / scrim).
//
// Les filtres et leur fenêtre (circuit-filters.js), la carte d'un circuit
// (circuit-cards.js) : sortis d'ici à la PR 3 de la carte du téléphone
// (07/12/2026), le tiroir de la carte d'essai les partage avec cette page.

import { state } from './state.js';
import { getPoiId, getPatrimonialName } from './data.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, sanitizeHTML } from './utils.js';
import { loadCircuitById } from './circuit.js';
import {
    filterCircuits, getActiveCircuitFilters, removeCircuitFilter, resetCircuitFilters,
    circuitsEmptyHint, openCircuitFiltersSheet, refreshCircuitFiltersSheet,
    updateCircuitFiltersSheetCount,
} from './circuit-filters.js';
import { circuitCardHtml, bindCircuitCards } from './circuit-cards.js';
import {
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
        // Circuit choisi sur la carte d'essai (mobile-map.js : sa recherche,
        // son tiroir, un drapeau) : { id, replaceLevel } — avec replaceLevel,
        // sa page remplace l'entrée de la recherche ou de l'aperçu.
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

// Recherche texte dans Mes Circuits (filtre par nom de circuit OU nom d'un POI
// du circuit, comme PC). PR A post-merge followup : la barre de recherche
// mobile était un placeholder visuel jusqu'ici. Maintenant câblée fonctionnellement.
let searchQuery       = '';

// Filtre POI clearable via chip (même logique que ui-circuit-list.js).
let mobilePoiFilterActive = true;
let mobileLastPoiId = null;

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

    // Filtres, tri et recherche (circuit-filters.js), le bouton « Filtre » du
    // dock compris.
    const circuitsToDisplay = filterCircuits({ poiId: filterPoiId, query: searchQuery });

    setAllCircuitsOrdered(circuitsToDisplay); // Mémorise pour le swipe entre circuits

    // Met à jour le compteur live du bouton « Voir X circuits » de la sheet
    // si elle est ouverte (sinon no-op).
    updateCircuitFiltersSheetCount();

    // ─── Header slot : .m-top + .mc-search-row ────────────────────────────────
    // Bouton filtres affiche un badge n quand au moins un filtre est actif.
    const n = getActiveCircuitFilters().length;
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
            <p>${circuitsEmptyHint()}</p>
            <button id="btn-reset-filter-inline" class="mobile-reset-filter-btn">
                Tout afficher
            </button>
        </div>`;
    } else {
        html += `<div class="mc-list">`;
        html += circuitsToDisplay.map(circuitCardHtml).join('');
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
    if (filterBtn) {
        filterBtn.addEventListener('click', () => openCircuitFiltersSheet({
            onChange: renderMobileCircuitsList,
            count: () => getAllCircuitsOrdered().length,
        }));
    }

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
    bindCircuitCards(container, {
        onOpen: (id) => openMobileCircuit(id),
        onToggled: () => renderMobileCircuitsList(),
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

// ─── Filtres actifs : la bande de puces au-dessus du dock ────────────────────
// Une puce par filtre (getActiveCircuitFilters), le même compte que le badge
// du bouton réglages (handoff Claude Design « écran bas », lot 2, 12/11/2026).

// Retire UN filtre depuis sa puce : la liste, et la fenêtre si elle est
// ouverte, suivent.
function removeMobileFilter(id) {
    if (!removeCircuitFilter(id)) return;
    renderMobileCircuitsList();
    refreshCircuitFiltersSheet();
}

function resetAllMobileFilters() {
    resetCircuitFilters();
    renderMobileCircuitsList();
    refreshCircuitFiltersSheet();
}

function renderFilterStrip() {
    const filters = getActiveCircuitFilters();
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
