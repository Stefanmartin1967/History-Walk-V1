// ui-circuit-list.js
// Onglet "Mes Circuits" V2 Lot 2 (refonte Claude Design — variante A sobre).
//
// Toolbar 4 boutons : recherche / filtres (avec badge n) / nouveau / fermer.
// Panneau filtres : dropdown ancré dans le panneau, sections empilées :
//   - Type de circuit (3 checkboxes : Officiels / Vérifiés / Avec resto)
//   - Distance maximum (slider 0-20 km)
//   - Tri (segmented control : Proximité / Distance / Vérifiés)
//   - Mon parcours (checkbox : À faire uniquement)
// Cartes Variante A : ruban gauche coloré + flag textuel monospace en pied.
//
// Logique métier :
//   - Cocher "Vérifiés" auto-coche "Officiels" (Vérifiés ⊂ Officiels)
//   - Sort 'verified_first' : tri base proximité puis reorder vérifiés en tête
//   - Slider distance : applique aux _dist (en mètres)
//   - Recherche : matche nom de circuit OU nom d'un POI du circuit

import { state, setActiveFilters } from './state.js';
import { isCircuitTested } from './circuit.js';
import { escapeXml } from './utils.js';
import { eventBus } from './events.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { getProcessedCircuits, formatUnseenLabel } from './circuit-list-service.js';
import { getEffectiveCircuitSort, getBaseCircuitSort } from './circuit-sort.js';
import { handleCircuitVisitedToggle } from './circuit-actions.js';
import { applyFilters, getPoiId, getPatrimonialName, getSearchableNames } from './data.js';
import { foldForSearch } from './text-search.js';
import { openStartPointModal, getStartPointLabel } from './start-point.js';
import { switchSidebarTab } from './ui-sidebar.js';
import { isMobileView } from './mobile-state.js';
import { configureHelp, helpButton } from './help-popover.js';
import { GUIDE_CIRCUIT, GUIDE_MES_CIRCUITS } from './help-content.js';
import { getZoneAroundKm } from './zone-around.js';
import { fullZoneName } from './zones.js';
import { selectZone } from './filter-panel.js';
import { getPendingDraft } from './circuit-draft.js';
import { openCircuitTrash, getTrashedCount } from './circuit-trash-ui.js';

// Aide « ? » : le patron rend l'icône circle-help via createIcons. Idempotent
// (déjà appelé par ui-photo-batch.js) → aucun effet de doublon.
configureHelp({ renderIcons: (root) => createIcons({ icons: appIcons, root }) });

// ─── État local ───────────────────────────────────────────────────────────
const DIST_MAX_KM = 20;
let currentSort = 'proximity_asc'; // 'proximity_asc' | 'dist_asc' | 'verified_first'
let filterTypeOfficial = false;
let filterTypeVerified = false;
let filterTypeResto    = false;
let filterCompletion   = 'all'; // 'all' | 'todo' | 'done'
// Visibilité (refonte Mon Espace V2 PR2, 14/05/2026) :
//   - 'visible' (défaut) : exclut les circuits dans state.hiddenCircuitIds
//   - 'hidden'           : affiche uniquement les circuits cachés (mode revue)
//   - 'all'              : ignore la blacklist (tout afficher)
let filterVisibility   = 'visible';
let filterMinKm        = 0;
let filterMaxKm        = DIST_MAX_KM;
let searchQuery        = '';
let filterOpen         = false;
let explorerPoiFilterActive = true;
let explorerLastPoiId = null;

// ─── Init ─────────────────────────────────────────────────────────────────
export function initCircuitListUI() {
    eventBus.on('circuit:list-updated', () => {
        if (document.getElementById('explorer-list')) renderAll();
    });
    eventBus.on('admin:mode-toggled', () => {
        if (document.getElementById('explorer-list')) renderAll();
    });
    eventBus.on('data:filtered', () => {
        if (document.getElementById('explorer-list')) renderAll();
    });
    eventBus.on('ui:render-explorer-list', () => renderAll());
    // Le bouton seul : redessiner la barre ferait perdre la recherche en cours.
    eventBus.on('circuit:draft-changed', () => {
        const btn = document.getElementById('mc-btn-new');
        if (btn) fillNewButton(btn);
    });

    // Click extérieur ferme le panneau filtres
    document.addEventListener('click', (e) => {
        if (!filterOpen) return;
        if (e.target.closest('#mc-filter-pop')) return;
        if (e.target.closest('#mc-btn-filters')) return;
        closeFilterPanel();
    });

    // Échap ferme aussi
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && filterOpen) closeFilterPanel();
    });

    renderAll();
}

function renderAll() {
    renderToolbar();
    renderFilterPanel();
    renderExplorerList();
}

// ─── Toolbar ──────────────────────────────────────────────────────────────
function renderToolbar() {
    const toolbar = document.getElementById('mc-toolbar');
    if (!toolbar) return;

    const n = countActiveFilters();
    const filtersBtnClass = filterOpen ? 'is-active' : '';
    const trashCount = getTrashedCount();

    toolbar.innerHTML = `
        <label class="mc-search">
            <i data-lucide="search"></i>
            <input type="text" id="mc-search-input" placeholder="Circuit ou lieu…" aria-label="Rechercher un circuit ou un lieu" value="${escapeXml(searchQuery)}">
            <button type="button" class="mc-search-clear ${searchQuery ? '' : 'is-hidden'}" id="mc-search-clear" title="Effacer" aria-label="Effacer la recherche">
                <i data-lucide="x"></i>
            </button>
        </label>
        <button class="mc-tool-btn ${filtersBtnClass}" id="mc-btn-filters" title="Filtres" aria-label="Filtres">
            <i data-lucide="sliders-horizontal"></i>
            ${n > 0 ? `<span class="badge-n">${n}</span>` : ''}
        </button>
        <button class="mc-tool-btn mc-tool-btn--new" id="mc-btn-new"></button>
        ${trashCount > 0 ? `
        <button class="mc-tool-btn" id="mc-btn-trash" title="Corbeille (${trashCount})" aria-label="Corbeille (${trashCount} circuit${trashCount > 1 ? 's' : ''} supprimé${trashCount > 1 ? 's' : ''})">
            <i data-lucide="trash-2"></i>
            <span class="badge-n">${trashCount}</span>
        </button>` : ''}
        ${isMobileView() ? `
        <button class="mc-tool-btn" id="mc-btn-close" title="Cacher le panneau" aria-label="Cacher le panneau">
            <i data-lucide="x"></i>
        </button>` : ''}
    `;
    fillNewButton(document.getElementById('mc-btn-new'));
    createIcons({ icons: appIcons, root: toolbar });

    // Aide « ? » : deux portes distinctes (cf. discussion 06/06/2026, contre l'option onglets).
    // - À côté de « Créer » → guide ACTION « Créer un circuit » (GUIDE_CIRCUIT).
    // - À l'extrême droite de la toolbar → guide LECTURE/GESTION « Utiliser Mes circuits »
    //   (GUIDE_MES_CIRCUITS). Position extrême pour minimiser le bruit visuel du double « ? ».
    // La toolbar est re-rendue à chaque appel → on ré-insère les boutons à chaque fois.
    const newBtnForHelp = document.getElementById('mc-btn-new');
    if (newBtnForHelp) {
        newBtnForHelp.insertAdjacentElement('afterend', helpButton(GUIDE_CIRCUIT, { label: 'Aide : créer un circuit' }));
    }
    const generalHelpBtn = helpButton(GUIDE_MES_CIRCUITS, { label: 'Aide : utiliser Mes circuits' });
    // Placé en TÊTE de toolbar : la Search prend l'espace flex au milieu, donc
    // « ? général » se retrouve à l'extrême gauche, séparé du « ? créer un circuit »
    // (à droite, collé à « Créer ») par toute la largeur de la search. Évite le
    // double « ? » collé — cf. discussion 06/06/2026.
    toolbar.insertBefore(generalHelpBtn, toolbar.firstChild);

    // Recherche temps réel
    const input = document.getElementById('mc-search-input');
    const clear = document.getElementById('mc-search-clear');
    if (input) {
        input.addEventListener('input', (e) => {
            searchQuery = e.target.value;
            if (clear) clear.classList.toggle('is-hidden', !searchQuery);
            renderExplorerList();
        });
    }
    if (clear) {
        clear.addEventListener('click', () => {
            searchQuery = '';
            if (input) { input.value = ''; input.focus(); }
            clear.classList.add('is-hidden');
            renderExplorerList();
        });
    }

    document.getElementById('mc-btn-filters')?.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleFilterPanel();
    });
    document.getElementById('mc-btn-new')?.addEventListener('click', () => {
        // Découplage UI-UI : on n'appelle plus le bouton legacy #btn-mode-selection
        // via un click programmatique (couplage DOM fragile). À la place, on émet
        // un event que desktopMode écoute pour entrer en mode création.
        eventBus.emit('circuit:create-new');
    });
    document.getElementById('mc-btn-trash')?.addEventListener('click', () => openCircuitTrash());
    document.getElementById('mc-btn-close')?.addEventListener('click', () => {
        const sidebar = document.getElementById('right-sidebar');
        if (sidebar) sidebar.style.display = 'none';
        document.body.classList.remove('sidebar-open');
    });
}

// « Créer », ou « Continuer » tant qu'un circuit est en cours (Stefan, 26/12/2026).
function fillNewButton(btn) {
    const draft = getPendingDraft();
    const label = draft ? 'Continuer le circuit en cours' : 'Créer un circuit';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    btn.innerHTML = draft ? '<i data-lucide="pencil"></i><span>Continuer</span>' : '<i data-lucide="plus"></i><span>Créer</span>';
    createIcons({ icons: appIcons, root: btn });
}

// ─── Panneau filtres ──────────────────────────────────────────────────────
function renderFilterPanel() {
    const pop = document.getElementById('mc-filter-pop');
    if (!pop) return;

    const n = countActiveFilters();
    // Bouton de tri allumé = tri réellement appliqué (« Court » tant qu'il n'y a
    // pas de point de départ), comme sur mobile.
    const shownSort = getEffectiveCircuitSort(currentSort);
    const minPct = (filterMinKm / DIST_MAX_KM) * 100;
    const maxPct = (filterMaxKm / DIST_MAX_KM) * 100;
    const distLabel = (filterMinKm === 0 && filterMaxKm === DIST_MAX_KM)
        ? `${DIST_MAX_KM} km (tous)`
        : `${filterMinKm} → ${filterMaxKm} km`;

    pop.innerHTML = `
        <div class="filter-pop-head">
            <div class="ttl">
                <i data-lucide="sliders-horizontal"></i>
                Filtres
                ${n > 0 ? `<span class="badge-n">${n}</span>` : ''}
            </div>
            <button class="x" id="mc-fp-close" title="Fermer" aria-label="Fermer"><i data-lucide="x"></i></button>
        </div>

        <div class="filter-section">
            <div class="lbl">Type de circuit</div>
            <button class="fchk ${filterTypeOfficial ? 'is-on' : ''}" data-fchk="official">
                <span class="ico-leading brand"><i data-lucide="badge-check"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Officiels uniquement</span>
                    <span class="lab-hint">Circuits édités par l'équipe Heripia</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
            <button class="fchk ${filterTypeVerified ? 'is-on' : ''}" data-fchk="verified">
                <span class="ico-leading ok"><i data-lucide="shield-check"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Vérifiés sur le terrain</span>
                    <span class="lab-hint">Sous-ensemble des officiels, testés à pied</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
            <button class="fchk ${filterTypeResto ? 'is-on' : ''}" data-fchk="resto">
                <span class="ico-leading amber"><i data-lucide="utensils"></i></span>
                <span class="lab-text">
                    <span class="lab-main">Avec restaurant en fin</span>
                </span>
                <span class="box"><i data-lucide="check"></i></span>
            </button>
        </div>

        <div class="filter-section">
            <div class="lbl"><span>Distance</span><span class="v" id="mc-fslider-value">${distLabel}</span></div>
            <div class="fslider">
                <div class="fslider-track-wrap" id="mc-fslider">
                    <div class="fslider-track"></div>
                    <div class="fslider-fill" id="mc-fslider-fill"></div>
                    <div class="fslider-handle" id="mc-fslider-handle-min" data-handle="min">
                        <div class="fslider-bubble" id="mc-fslider-bubble-min">${filterMinKm} km</div>
                    </div>
                    <div class="fslider-handle" id="mc-fslider-handle-max" data-handle="max">
                        <div class="fslider-bubble" id="mc-fslider-bubble-max">${filterMaxKm} km</div>
                    </div>
                </div>
                <div class="fslider-scale"><span>0 km</span><span>10 km</span><span>${DIST_MAX_KM} km</span></div>
            </div>
        </div>

        <div class="filter-section">
            <div class="lbl">Tri</div>
            <div class="fseg" id="mc-fseg">
                <button class="${shownSort === 'proximity_asc' ? 'is-on' : ''}" data-sort="proximity_asc" title="Proximité depuis ton point de départ">
                    <i data-lucide="home"></i>Proximité
                </button>
                <button class="${shownSort === 'dist_asc' ? 'is-on' : ''}" data-sort="dist_asc" title="Du plus court au plus long">
                    <i data-lucide="arrow-down-0-1"></i>Court
                </button>
                <button class="${shownSort === 'dist_desc' ? 'is-on' : ''}" data-sort="dist_desc" title="Du plus long au plus court">
                    <i data-lucide="arrow-up-1-0"></i>Long
                </button>
                <button class="${shownSort === 'verified_first' ? 'is-on' : ''}" data-sort="verified_first" title="Vérifiés d'abord">
                    <i data-lucide="shield-check"></i>Vérifiés
                </button>
            </div>
            ${state.homeLocation && shownSort === 'proximity_asc' ? `
            <div class="sp-hint">
                <i data-lucide="locate-fixed"></i>
                <span>Depuis <strong dir="auto">${escapeXml(getStartPointLabel() || 'lieu défini')}</strong></span>
                <button type="button" class="sp-edit" id="mc-sp-edit">modifier</button>
            </div>` : ''}
        </div>

        <div class="filter-section">
            <div class="lbl">Mon parcours</div>
            <div class="fseg" id="mc-fseg-completion">
                <button class="${filterCompletion === 'all' ? 'is-on' : ''}" data-completion="all">
                    Tout
                </button>
                <button class="${filterCompletion === 'todo' ? 'is-on' : ''}" data-completion="todo">
                    <i data-lucide="list-todo"></i>À faire
                </button>
                <button class="${filterCompletion === 'done' ? 'is-on' : ''}" data-completion="done">
                    <i data-lucide="check"></i>Fait
                </button>
            </div>
        </div>

        <div class="filter-section">
            <div class="lbl">Visibilité</div>
            <div class="fseg" id="mc-fseg-visibility">
                <button class="${filterVisibility === 'visible' ? 'is-on' : ''}" data-visibility="visible" title="Cacher les circuits que tu as masqués (défaut)">
                    <i data-lucide="eye"></i>Visibles
                </button>
                <button class="${filterVisibility === 'hidden' ? 'is-on' : ''}" data-visibility="hidden" title="Voir uniquement les circuits cachés pour les restaurer">
                    <i data-lucide="eye-off"></i>Cachés
                </button>
                <button class="${filterVisibility === 'all' ? 'is-on' : ''}" data-visibility="all" title="Tout afficher, cachés inclus">
                    Tout
                </button>
            </div>
        </div>

        <div class="filter-pop-foot">
            <button class="filter-reset" id="mc-fp-reset" type="button">
                <i data-lucide="rotate-ccw"></i>Tout réinitialiser
            </button>
        </div>
    `;
    createIcons({ icons: appIcons, root: pop });

    // Listeners checkboxes
    pop.querySelectorAll('.fchk').forEach(btn => {
        btn.addEventListener('click', () => {
            const key = btn.dataset.fchk;
            handleFchkToggle(key);
        });
    });

    // Listener segmented Tri (data-sort)
    pop.querySelectorAll('.fseg button[data-sort]').forEach(btn => {
        btn.addEventListener('click', async () => {
            const v = btn.dataset.sort;
            if (v === 'proximity_asc' && !state.homeLocation) {
                // Pas de point de départ → on le fait définir (GPS ou lieu de l'app).
                const home = await openStartPointModal();
                if (!home) return; // annulé → on ne change pas le tri
            }
            currentSort = v;
            renderFilterPanel();
            renderExplorerList();
            renderToolbar();
        });
    });

    // Lien « modifier » du point de départ (affiché sous le tri Proximité).
    const spEditBtn = pop.querySelector('#mc-sp-edit');
    if (spEditBtn) {
        spEditBtn.addEventListener('click', async () => {
            await openStartPointModal();
            renderFilterPanel();
            renderExplorerList();
            renderToolbar();
        });
    }

    // Listener segmented Mon parcours (data-completion)
    pop.querySelectorAll('.fseg button[data-completion]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterCompletion = btn.dataset.completion;
            renderFilterPanel();
            renderExplorerList();
            renderToolbar();
        });
    });

    // Listener segmented Visibilité (data-visibility) — refonte V2 PR2
    pop.querySelectorAll('.fseg button[data-visibility]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterVisibility = btn.dataset.visibility;
            renderFilterPanel();
            renderExplorerList();
            renderToolbar();
        });
    });

    // Slider distance
    const slider = document.getElementById('mc-fslider');
    if (slider) setupSlider(slider);

    // Close + reset
    document.getElementById('mc-fp-close')?.addEventListener('click', closeFilterPanel);
    document.getElementById('mc-fp-reset')?.addEventListener('click', resetAllFilters);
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
    syncFiltersBadge();
    renderExplorerList();
}

function syncFchkClasses() {
    document.querySelector('.fchk[data-fchk="official"]')?.classList.toggle('is-on', filterTypeOfficial);
    document.querySelector('.fchk[data-fchk="verified"]')?.classList.toggle('is-on', filterTypeVerified);
    document.querySelector('.fchk[data-fchk="resto"]')?.classList.toggle('is-on', filterTypeResto);
}

function syncFiltersBadge() {
    // Met à jour le badge n du bouton Filtres (toolbar) + de l'en-tête du panneau
    const n = countActiveFilters();
    const btn = document.getElementById('mc-btn-filters');
    if (btn) {
        let badge = btn.querySelector('.badge-n');
        if (n > 0) {
            if (!badge) {
                badge = document.createElement('span');
                badge.className = 'badge-n';
                btn.appendChild(badge);
            }
            badge.textContent = String(n);
        } else if (badge) {
            badge.remove();
        }
    }
    const popBadge = document.querySelector('.filter-pop-head .badge-n');
    if (popBadge) {
        if (n > 0) popBadge.textContent = String(n);
        else popBadge.remove();
    } else if (n > 0) {
        const ttl = document.querySelector('.filter-pop-head .ttl');
        if (ttl) {
            const b = document.createElement('span');
            b.className = 'badge-n';
            b.textContent = String(n);
            ttl.appendChild(b);
        }
    }
}

// Slider double-handle (range min/max), pointer events, touch-friendly
function setupSlider(track) {
    const fill = document.getElementById('mc-fslider-fill');
    const handleMin = document.getElementById('mc-fslider-handle-min');
    const handleMax = document.getElementById('mc-fslider-handle-max');
    const bubbleMin = document.getElementById('mc-fslider-bubble-min');
    const bubbleMax = document.getElementById('mc-fslider-bubble-max');
    const valueLabel = document.getElementById('mc-fslider-value');

    let activeHandle = null; // 'min' | 'max'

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
            km = Math.min(km, filterMaxKm); // min ne peut pas dépasser max
            if (km === filterMinKm) return;
            filterMinKm = km;
        } else {
            km = Math.max(km, filterMinKm); // max ne peut pas être < min
            if (km === filterMaxKm) return;
            filterMaxKm = km;
        }
        applyVisualSlider();
        renderExplorerList();
        // toolbar : badge n peut changer
        syncFiltersBadge();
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
        track.setPointerCapture(e.pointerId);
        // Si on clique directement sur une poignée, c'est elle. Sinon la plus proche.
        const handleHit = e.target.closest('.fslider-handle');
        activeHandle = handleHit ? handleHit.dataset.handle : pickClosestHandle(e.clientX);
        track.classList.add('is-active');
        if (handleMin) handleMin.classList.toggle('is-active', activeHandle === 'min');
        if (handleMax) handleMax.classList.toggle('is-active', activeHandle === 'max');
        updateFromX(e.clientX);
    });
    track.addEventListener('pointermove', (e) => {
        if (track.hasPointerCapture(e.pointerId)) updateFromX(e.clientX);
    });
    track.addEventListener('pointerup', (e) => {
        track.releasePointerCapture(e.pointerId);
        track.classList.remove('is-active');
        if (handleMin) handleMin.classList.remove('is-active');
        if (handleMax) handleMax.classList.remove('is-active');
        activeHandle = null;
    });
    track.addEventListener('pointercancel', () => {
        track.classList.remove('is-active');
        if (handleMin) handleMin.classList.remove('is-active');
        if (handleMax) handleMax.classList.remove('is-active');
        activeHandle = null;
    });

    // Pose initiale via CSSOM (element.style.X = Y) après injection DOM —
    // remplace les style="left:${minPct}%" inline qui étaient bloqués par
    // CSP `style-src 'self'` strict (cf. PR #352).
    applyVisualSlider();
}

// ─── Open / close panneau filtres ────────────────────────────────────────
function openFilterPanel() {
    filterOpen = true;
    document.getElementById('panel-explorer')?.setAttribute('data-filter-open', 'true');
    document.getElementById('mc-btn-filters')?.classList.add('is-active');
}
function closeFilterPanel() {
    filterOpen = false;
    document.getElementById('panel-explorer')?.setAttribute('data-filter-open', 'false');
    document.getElementById('mc-btn-filters')?.classList.remove('is-active');
}
function toggleFilterPanel() {
    filterOpen ? closeFilterPanel() : openFilterPanel();
}

// ─── Reset ────────────────────────────────────────────────────────────────
function resetAllFilters() {
    filterTypeOfficial = false;
    filterTypeVerified = false;
    filterTypeResto    = false;
    filterCompletion   = 'all';
    filterVisibility   = 'visible';
    filterMinKm        = 0;
    filterMaxKm        = DIST_MAX_KM;
    currentSort        = 'proximity_asc';
    searchQuery        = '';
    // Reset aussi le filtre POI (chip "Filtré par X")
    explorerPoiFilterActive = false;
    if (state.activeFilters) {
        setActiveFilters({ ...state.activeFilters, zone: null });
    }
    applyFilters();
    renderAll();
}

// ─── Compteurs ────────────────────────────────────────────────────────────
function countActiveFilters() {
    let n = 0;
    if (filterTypeOfficial) n++;
    if (filterTypeVerified) n++;
    if (filterTypeResto)    n++;
    if (filterCompletion !== 'all') n++;
    if (filterVisibility !== 'visible') n++;
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) n++;
    // Le tri ne compte que s'il diverge du tri par défaut, comparés tous deux
    // tels qu'appliqués : sans point de départ, choisir « Court » revient au défaut.
    if (getEffectiveCircuitSort(currentSort) !== getEffectiveCircuitSort('proximity_asc')) n++;
    return n;
}

// ─── Liste cartes ─────────────────────────────────────────────────────────
export function renderExplorerList() {
    const listContainer = document.getElementById('explorer-list');
    if (!listContainer) return;

    // Guard : skip render si les POIs ne sont pas encore chargés. Sans ça, on
    // afficherait POI=0 et pas de pastille Resto pour TOUS les circuits (validPois
    // dérivé de loadedFeatures vide). Le boot émet `circuit:list-updated` une
    // 2e fois après chargement complet, qui passera ce guard.
    if (!state.loadedFeatures || state.loadedFeatures.length === 0) return;

    if (!document.getElementById('mc-search-input')) renderToolbar();

    const globalZoneFilter = (state.activeFilters && state.activeFilters.zone) || null;

    // Filtre POI courant (chip dynamique "Filtré par : [POI]")
    let filterPoiId = null;
    let currentPoiFeature = null;
    let currentPoiId = null;
    if (state.currentFeatureId !== null && state.loadedFeatures[state.currentFeatureId]) {
        currentPoiFeature = state.loadedFeatures[state.currentFeatureId];
        currentPoiId = getPoiId(currentPoiFeature);
    }
    if (currentPoiId !== explorerLastPoiId) {
        // Activer le filtre UNIQUEMENT si le changement de POI courant vient
        // de la searchbar (state.poiFilterFromSearch). Un clic carte sur un
        // POI ne doit pas filtrer les circuits — décision Stefan 04/05/2026.
        explorerPoiFilterActive = state.poiFilterFromSearch === true;
        explorerLastPoiId = currentPoiId;
    }
    if (currentPoiId && explorerPoiFilterActive) filterPoiId = currentPoiId;

    // Tri base : verified_first → on délègue 'proximity_asc' au service puis on
    // post-reorder pour mettre les vérifiés en tête.
    // filterTodo (legacy bool du service) : true uniquement si filterCompletion === 'todo'.
    // Le cas 'done' est filtré par nous (post-service) car le service ne le connaît pas.
    const baseSortMode = getBaseCircuitSort(currentSort);
    const legacyFilterTodo = filterCompletion === 'todo';
    let circuits = getProcessedCircuits(baseSortMode, legacyFilterTodo, globalZoneFilter, filterPoiId, filterVisibility, getZoneAroundKm());

    // Filtre completion 'done' : circuits déjà marqués fait
    if (filterCompletion === 'done') {
        circuits = circuits.filter(c => c._isCompleted);
    }

    // Recherche : nom de circuit OU zone OU nom d'un POI du circuit.
    // Le match par zone a été aligné sur le comportement mobile (PR #575) —
    // avant, taper « Arkou » ne retournait qu'un circuit (par hasard, un POI
    // contenait « Arkou » dans son nom), au lieu des 4 circuits effectivement
    // dans la zone Arkou.
    // Repli accents/casse/séparateurs des deux côtés (foldForSearch), comme la
    // recherche de lieux : « erriadh » retrouve « Erriadh », « decouverte » retrouve
    // « Découverte ».
    const q = foldForSearch(searchQuery);
    if (q) {
        circuits = circuits.filter(c => {
            if (foldForSearch(c.name).includes(q)) return true;
            if (foldForSearch(fullZoneName(c._zoneName)).includes(q)) return true;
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

    // Filtres type
    if (filterTypeOfficial) circuits = circuits.filter(c => c.isOfficial);
    if (filterTypeVerified) circuits = circuits.filter(c => c.isOfficial && isCircuitTested(c.id));
    if (filterTypeResto)    circuits = circuits.filter(c => c._hasRestaurant);

    // Filtre distance (range min → max, en mètres : c._dist)
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) {
        const minM = filterMinKm * 1000;
        const maxM = filterMaxKm * 1000;
        circuits = circuits.filter(c => {
            const d = c._dist || 0;
            return d >= minM && d <= maxM;
        });
    }

    // Tri "verified_first" — vérifiés en tête, le reste conserve l'ordre
    if (currentSort === 'verified_first') {
        circuits = [
            ...circuits.filter(c => c.isOfficial && isCircuitTested(c.id)),
            ...circuits.filter(c => !(c.isOfficial && isCircuitTested(c.id))),
        ];
    }

    listContainer.innerHTML = '';

    // Chip POI courant (dismissable)
    if (filterPoiId && currentPoiFeature) {
        const poiName = getPatrimonialName(currentPoiFeature);
        const chip = document.createElement('div');
        chip.className = 'mc-poi-chip';
        chip.innerHTML = `
            <i data-lucide="map-pin"></i>
            <span>Filtré par <strong dir="auto">${escapeXml(poiName)}</strong></span>
            <button type="button" class="clear" title="Retirer" aria-label="Retirer le filtre">
                <i data-lucide="x"></i>
            </button>
        `;
        chip.querySelector('.clear')?.addEventListener('click', (e) => {
            e.stopPropagation();
            explorerPoiFilterActive = false;
            renderExplorerList();
        });
        listContainer.appendChild(chip);
    }

    // Empty state
    if (circuits.length === 0) {
        // hasActiveFilters inclut désormais le filtre POI (chip "Filtré par X")
        // sinon le message "Vous n'avez pas encore de circuit" s'affichait à tort.
        const listFilters = countActiveFilters() > 0 || !!searchQuery.trim();
        const hasActiveFilters = listFilters || !!filterPoiId || !!globalZoneFilter;
        // Le lieu est le seul filtre : sa croix suffit. « Tout réinitialiser » ferait
        // plus que ça sans le dire (tri, zone de la carte ; Stefan, 26/12/2026).
        const onlyPlace = !!filterPoiId && !listFilters && !globalZoneFilter;
        // La zone est le seul filtre : on le dit, et on propose de l'enlever, elle.
        const onlyZone = !!globalZoneFilter && !listFilters && !filterPoiId;
        const km = getZoneAroundKm();
        const zoneHint = globalZoneFilter ? `${km ? `à moins de ${String(km).replace('.', ',')} km de` : 'dans'} la zone <strong>${escapeXml(globalZoneFilter)}</strong>` : '';
        const hint = filterPoiId && currentPoiFeature
            ? `Aucun circuit ne contient <strong>${escapeXml(getPatrimonialName(currentPoiFeature))}</strong>${zoneHint && ` ${zoneHint}`}. Retire le filtre pour tout voir.`
            : onlyZone ? `Aucun circuit ${zoneHint}.` : pickEmptyHint();
        const empty = document.createElement('div');
        empty.className = 'va-empty';
        empty.innerHTML = `
            <div class="icon-wrap"><i data-lucide="map"></i></div>
            <h4>Aucun circuit</h4>
            <p>${hasActiveFilters ? hint : 'Vous n\'avez pas encore de circuit. Créez-en un avec le bouton « Créer ».'}</p>
            ${onlyZone ? `<button class="btn-reset" type="button" id="mc-empty-zones">
                <i data-lucide="globe"></i>Voir toutes les zones
            </button>` : hasActiveFilters && !onlyPlace ? `<button class="btn-reset" type="button" id="mc-empty-reset">
                <i data-lucide="rotate-ccw"></i>Tout réinitialiser
            </button>` : ''}
        `;
        listContainer.appendChild(empty);
        document.getElementById('mc-empty-zones')?.addEventListener('click', () => selectZone(null));
        document.getElementById('mc-empty-reset')?.addEventListener('click', resetAllFilters);
        createIcons({ icons: appIcons, root: listContainer });
        updateExplorerCount(0);
        return;
    }

    circuits.forEach(c => listContainer.appendChild(createCircuitCard(c)));
    createIcons({ icons: appIcons, root: listContainer });

    updateExplorerCount(circuits.length);
}

function updateExplorerCount(n) {
    const el = document.getElementById('tab-count-explorer');
    if (el) el.textContent = String(n);
}

function pickEmptyHint() {
    // Suggestion ciblée selon le filtre le plus restrictif détecté
    if (filterMinKm > 0 || filterMaxKm < DIST_MAX_KM) {
        return `Aucun circuit entre ${filterMinKm} et ${filterMaxKm} km. Élargis la fourchette ou réinitialise.`;
    }
    if (filterTypeVerified) return 'Aucun circuit vérifié pour ces critères. Décoche "Vérifiés" pour élargir.';
    if (filterTypeOfficial) return 'Aucun officiel pour ces critères. Décoche "Officiels" pour voir aussi tes circuits perso.';
    if (filterCompletion === 'todo') return 'Tous les circuits sont déjà marqués "fait". Sélectionne "Tout" ou "Fait".';
    if (filterCompletion === 'done') return 'Aucun circuit n\'a encore été marqué "fait".';
    if (searchQuery) return `Aucun circuit ne correspond à "${escapeXml(searchQuery)}". Efface la recherche pour tout voir.`;
    return 'Aucun circuit avec ces filtres. Réinitialise pour tout voir.';
}

function createCircuitCard(c) {
    let displayName = (c.name || '');
    displayName = displayName.replace(/^(Circuit de |Boucle de )/i, '');

    const isCompleted = c._isCompleted;
    const isOfficial  = !!c.isOfficial;
    const isActive    = state.activeCircuitId === c.id;

    // Statut "vérifié" — cf. mémoire project_verified_status_definition.md (Stefan 03/05/2026) :
    //  - 'verified' : officiel ET testé OU perso ET marqué "Fait" → ruban + dot vert
    //  - 'official' : officiel non testé → ruban + dot bleu
    //  - 'none'     : perso non fait → pas de badge
    // Le label final dépend aussi de isOfficial (cf. plus bas, "Officiel · Vérifié" vs "Vérifié").
    let flag = 'none';
    if ((isOfficial && isCircuitTested(c.id)) || (!isOfficial && isCompleted)) flag = 'verified';
    else if (isOfficial) flag = 'official';

    const card = document.createElement('article');
    card.className = `va-card${isActive ? ' is-active' : ''}${isCompleted ? ' is-done' : ''}`;
    card.dataset.id = c.id;
    card.dataset.flag = flag;
    // Ouvrable au clavier (audit AC8) — idiome maison role="button" + tabindex
    // (cf. cc-card admin, hero fiche POI).
    card.setAttribute('role', 'button');
    card.setAttribute('tabindex', '0');
    card.setAttribute('aria-label', `Ouvrir le circuit ${displayName}`);

    const openCard = (e) => {
        if (e.target.closest('.va-done')) return;
        eventBus.emit('circuit:request-load', c.id);
        switchSidebarTab('circuit');
    };
    card.addEventListener('click', openCard);
    card.addEventListener('keydown', (e) => {
        // Seulement si le focus est sur la carte elle-même : un Enter sur le
        // bouton « fait » interne doit garder son activation native.
        if (e.target !== card) return;
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openCard(e);
        }
    });

    // Ligne 1 — titre + toggle "fait"
    const line1 = document.createElement('div');
    line1.className = 'va-line1';

    const title = document.createElement('h3');
    title.className = 'va-title';
    title.textContent = displayName;
    title.title = c.name || '';
    line1.appendChild(title);

    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'va-done';
    doneBtn.title = isCompleted ? 'Marquer comme non fait' : 'Marquer comme fait';
    doneBtn.setAttribute('aria-label', isCompleted ? 'Marquer comme non fait' : 'Marquer comme fait');
    doneBtn.setAttribute('aria-pressed', isCompleted ? 'true' : 'false');
    doneBtn.dataset.id = c.id;
    const doneIcon = document.createElement('i');
    // Pattern unifié (Apple Reminders / Todoist / Google Tasks) :
    // non fait = cercle vide outline, fait = cercle plein avec V (check-circle-2)
    doneIcon.setAttribute('data-lucide', isCompleted ? 'check-circle-2' : 'circle');
    doneBtn.appendChild(doneIcon);
    doneBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const result = await handleCircuitVisitedToggle(c.id, isCompleted);
        if (result.success) eventBus.emit('circuit:list-updated');
    });
    line1.appendChild(doneBtn);

    card.appendChild(line1);

    // Ligne 2 — méta : POI / km en stack pastille + zone en pastille subtile
    const distKm = ((c._dist || 0) / 1000).toFixed(1).replace('.', ',');
    const metaPieces = [
        `<span class="va-stat"><span class="num">${c._poiCount}</span><span class="unit">lieu${c._poiCount > 1 ? 'x' : ''}</span></span>`,
        `<span class="va-stat"><span class="num">${distKm}</span><span class="unit">km</span></span>`,
    ];
    if (c._zoneName) {
        metaPieces.push(`<span class="va-zone">${escapeXml(c._zoneName)}</span>`);
    }
    const line2 = document.createElement('div');
    line2.className = 'va-meta';
    line2.innerHTML = metaPieces.join('');
    card.appendChild(line2);

    // Pastilles occasionnelles (Resto, lieux non vus) : bloc à part, créé
    // seulement s'il a un contenu. Grand écran : il reste dans la rangée des
    // pastilles (flex-wrap de .va-card). Sous 800 px de haut : il prend sa
    // propre rangée (grille de .va-card, panels.css). Handoff Claude Design
    // « écran bas », 12/11/2026.
    const extraPieces = [];
    if (c._hasRestaurant) {
        extraPieces.push(`<span class="va-resto"><i data-lucide="utensils"></i>Resto</span>`);
    }
    // Circuit « fait » qui garde des lieux jamais vus (cf. formatUnseenLabel).
    const unseenLabel = formatUnseenLabel(c);
    if (unseenLabel) {
        extraPieces.push(`<span class="va-unseen">${unseenLabel}</span>`);
    }
    if (extraPieces.length) {
        const extra = document.createElement('div');
        extra.className = 'va-extra';
        extra.innerHTML = extraPieces.join('');
        card.appendChild(extra);
    }

    // Ligne 3 — flag textuel typographique
    if (flag !== 'none') {
        const flagEl = document.createElement('div');
        flagEl.className = 'va-flag';
        let label = '';
        if (flag === 'verified' && isOfficial) label = 'Officiel · Vérifié';
        else if (flag === 'verified') label = 'Vérifié';  // perso fait
        else if (flag === 'official') label = 'Officiel';
        flagEl.innerHTML = `<span class="dot"></span>${label}`;
        card.appendChild(flagEl);
    }

    return card;
}
