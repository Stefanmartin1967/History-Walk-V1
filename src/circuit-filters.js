// circuit-filters.js — les filtres et le tri des circuits sur le téléphone.
//
// Ceux du tiroir de la carte du téléphone (circuit-drawer.js, mobile-map.js).
// Sortis de la page « Mes Circuits » à la PR 3 du chantier « carte du
// téléphone » (07/12/2026) ; la page est partie à la PR 8b (08/12/2026).
//
// Réplique du PC (ui-circuit-list.js) :
//   filterTypeOfficial / filterTypeVerified / filterTypeResto
//   filterMinKm / filterMaxKm
//   filterCompletion ('all' | 'todo' | 'done')
//   filterVisibility ('visible' | 'hidden' | 'all')
//   la zone (state.activeFilters.zone) et le tri (getMobileSort).
// Le tri 'verified_first' est géré comme sur PC (base proximity_asc + reorder).
//
// Le contenu des filtres (aligné PC) : Type de circuit / Distance / Tri / Zone /
// Mon parcours / Visibilité. Il se monte dans la partie « Circuits » de la
// fenêtre « Filtres » de la carte (mountCircuitFilters, map-filters.js, PR 7).
// Mode instant : chaque toucher applique tout de suite ; la carte redessine sa
// liste (onChange). La fenêtre à elle, celle de « Mes Circuits », est partie
// avec la page (PR 8b).

import { state, setActiveFilter } from './state.js';
import { getPoiId } from './data.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getZoneFromCoords } from './utils.js';
import { isCircuitTested } from './circuit.js';
import { getProcessedCircuits } from './circuit-list-service.js';
import { getEffectiveCircuitSort, getBaseCircuitSort } from './circuit-sort.js';
import { openStartPointModal } from './start-point.js';
import { getMobileSort, setMobileSort, DEFAULT_MOBILE_SORT } from './mobile-state.js';

// ─── État des filtres (réplique PC) ──────────────────────────────────────────
const DIST_MAX_KM = 20;
let filterTypeOfficial = false;
let filterTypeVerified = false;
let filterTypeResto    = false;
let filterMinKm        = 0;
let filterMaxKm        = DIST_MAX_KM;
let filterCompletion   = 'all'; // 'all' | 'todo' | 'done'
let filterVisibility   = 'visible'; // 'visible' | 'hidden' | 'all' (Phase 1c — réplique PC)

// Le contenu monté : { el, body, onChange }.
let sheet = null;

// Tri réellement appliqué (règle partagée avec le PC, cf. circuit-sort.js).
function getEffectiveSort(sort = getMobileSort()) {
    return getEffectiveCircuitSort(sort);
}

/**
 * Les circuits de la destination, filtrés et triés (le tiroir de la carte).
 * @returns {object[]} circuits enrichis (getProcessedCircuits)
 */
export function filterCircuits() {
    // Tri : 'verified_first' → délégué au service en 'proximity_asc' puis reorder.
    const sortMode = getEffectiveSort();
    const baseSortMode = getBaseCircuitSort(sortMode);
    const legacyFilterTodo = filterCompletion === 'todo';

    let circuits = getProcessedCircuits(
        baseSortMode,
        legacyFilterTodo,
        state.activeFilters.zone || null,
        null,
        filterVisibility
    );

    // Filtre completion 'done' : circuits déjà marqués fait (post-service)
    if (filterCompletion === 'done') {
        circuits = circuits.filter(c => c._isCompleted);
    }

    // Filtres type (post-service, comme PC)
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

    // Tri 'verified_first' — vérifiés en tête, le reste conserve l'ordre
    if (sortMode === 'verified_first') {
        circuits = [
            ...circuits.filter(c => c.isOfficial && isCircuitTested(c.id)),
            ...circuits.filter(c => !(c.isOfficial && isCircuitTested(c.id))),
        ];
    }
    return circuits;
}

// ─── Filtres actifs : une entrée par filtre ──────────────────────────────────
// Source unique des puces du tiroir remonté et du compte des filtres de la
// carte (son bouton Filtre, la fenêtre « Filtres »). Libellés repris du panneau
// de filtres.
const SORT_LABELS = { proximity_asc: 'Proximité', dist_asc: 'Court', dist_desc: 'Long', verified_first: 'Vérifiés d\'abord' };

/** @returns {{id: string, label: string}[]} */
export function getActiveCircuitFilters() {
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

/**
 * Retire UN filtre (id d'une entrée de getActiveCircuitFilters) : il repasse à
 * son défaut, comme le ferait le panneau. Celui qui appelle redessine sa liste.
 * @param {string} id
 * @returns {boolean} faux pour un id inconnu (rien n'a changé)
 */
export function removeCircuitFilter(id) {
    if (id === 'official') filterTypeOfficial = false;
    else if (id === 'verified') filterTypeVerified = false;
    else if (id === 'resto') filterTypeResto = false;
    else if (id === 'distance') { filterMinKm = 0; filterMaxKm = DIST_MAX_KM; }
    else if (id === 'zone') setActiveFilter('zone', null);
    else if (id === 'completion') {
        filterCompletion = 'all';
    }
    else if (id === 'visibility') filterVisibility = 'visible';
    else if (id === 'sort') setMobileSort(DEFAULT_MOBILE_SORT);
    else return false;
    return true;
}

/** Tous les filtres à leur défaut. Celui qui appelle redessine sa liste. */
export function resetCircuitFilters() {
    filterTypeOfficial = false;
    filterTypeVerified = false;
    filterTypeResto    = false;
    filterMinKm        = 0;
    filterMaxKm        = DIST_MAX_KM;
    filterCompletion   = 'all';
    filterVisibility   = 'visible';
    setMobileSort(DEFAULT_MOBILE_SORT);
    setActiveFilter('zone', null);
}

/** La phrase d'une liste vidée par les filtres : le filtre le plus probable d'abord. */
export function circuitsEmptyHint() {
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

// ─── Le contenu des filtres ─────────────────────────────────────────────────

/**
 * Monte le contenu des filtres dans un cadre (la partie « Circuits » de la
 * fenêtre « Filtres » de la carte). Mode instant ; refreshCircuitFiltersSheet le
 * redessine.
 * @param {HTMLElement} container
 * @param {object} opts
 * @param {() => void} opts.onChange un filtre a changé
 */
export function mountCircuitFilters(container, { onChange }) {
    sheet = { el: container, body: container, onChange };
    renderFilterSheetBody();
}

/** Démonte le contenu. */
export function unmountCircuitFilters() {
    sheet = null;
}

/** Les filtres ont changé ailleurs (une puce retirée) : le contenu monté suit. */
export function refreshCircuitFiltersSheet() {
    renderFilterSheetBody();
}

// Un filtre a changé : la carte redessine sa liste.
function changed() {
    if (!sheet) return;
    sheet.onChange();
}

function renderFilterSheetBody() {
    if (!sheet) return;
    const body = sheet.body;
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
            changed();
        });
    });

    // Lien « modifier » du point de départ (affiché sous le tri Proximité).
    const spEditBtn = body.querySelector('#ms-sp-edit');
    if (spEditBtn) {
        spEditBtn.addEventListener('click', async () => {
            await openStartPointModal();
            renderFilterSheetBody();
            changed();
        });
    }

    // Zone list
    body.querySelectorAll('.ms-zone-item').forEach(btn => {
        btn.addEventListener('click', () => {
            const v = btn.dataset.zone || null;
            setActiveFilter('zone', v);
            renderFilterSheetBody();
            changed();
        });
    });

    // Mon parcours (segmented)
    body.querySelectorAll('#ms-fseg-completion button[data-completion]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterCompletion = btn.dataset.completion;
            renderFilterSheetBody();
            changed();
        });
    });

    // Visibilité (segmented) — Phase 1c
    body.querySelectorAll('#ms-fseg-visibility button[data-visibility]').forEach(btn => {
        btn.addEventListener('click', () => {
            filterVisibility = btn.dataset.visibility;
            renderFilterSheetBody();
            changed();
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
    changed();
}

function syncFchkClasses() {
    if (!sheet) return;
    sheet.el.querySelector('.fchk[data-fchk="official"]')?.classList.toggle('is-on', filterTypeOfficial);
    sheet.el.querySelector('.fchk[data-fchk="verified"]')?.classList.toggle('is-on', filterTypeVerified);
    sheet.el.querySelector('.fchk[data-fchk="resto"]')?.classList.toggle('is-on', filterTypeResto);
}

// Slider double-handle (range min/max), pointer events, touch-friendly.
// Réplique du setupSlider PC, adapté au préfixe `ms-` côté mobile.
function setupMobileSlider(track) {
    if (!sheet) return;
    const root = sheet.el;
    const fill = root.querySelector('#ms-fslider-fill');
    const handleMin = root.querySelector('#ms-fslider-handle-min');
    const handleMax = root.querySelector('#ms-fslider-handle-max');
    const bubbleMin = root.querySelector('#ms-fslider-bubble-min');
    const bubbleMax = root.querySelector('#ms-fslider-bubble-max');
    const valueLabel = root.querySelector('#ms-fslider-value');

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
        changed();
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
