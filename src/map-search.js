// map-search.js — la recherche en haut de la nouvelle carte du téléphone (en essai).
//
// PR 2 du chantier « carte du téléphone » (note de conception, § 3 et § 11 ;
// plan validé par Stefan le 07/12/2026 : « Oui, on part ») :
//   - fermée : une barre « Rechercher à Djerba » en haut de la carte ;
//   - ouverte, champ vide : la grille des catégories d'aujourd'hui, rangée sous
//     les six groupes du PC (maquette, planche 04a). Le clavier ne s'ouvre pas
//     tout seul : on touche le champ pour taper (décision de Stefan du
//     14/05/2026, comme l'écran « Rech. ») ;
//   - un mot tapé : les circuits, trois au plus, puis « Voir les N circuits »
//     (20 des 24 circuits officiels de Djerba ont « Mosquée » dans leur nom),
//     puis les lieux (planche 04b) ;
//   - depuis le 28/12/2026, les mêmes règles que sur PC (place-search.js,
//     coords-paste.js) : les mots dans n'importe quel ordre, les zones d'abord,
//     et des coordonnées ou un code de Google Maps mènent à leur position.
//
// Ce module ne connaît ni la carte ni l'historique : mobile-map.js décide de ce
// que font un lieu, une catégorie ou un circuit choisis, et tient l'entrée
// d'historique #recherche. La grille et les résultats reprennent les classes de
// l'écran « Rech. » d'aujourd'hui (style/mobile.css), qui reste pour les
// visiteurs jusqu'à la bascule (PR 8).

import { state } from './state.js';
import { MAX_PLACES, highlightQuery, queryWords, searchPlaces, searchZones } from './place-search.js';
import { typedPosition } from './coords-paste.js';
import { getZonesData } from './circuit-actions.js';
import { getPatrimonialName } from './data.js';
import { getProcessedCircuits } from './circuit-list-service.js';
import { getCategoryCounts } from './filter-panel.js';
import { getGroups, getGroupForCategory } from './taxonomy.js';
import { getIconHtml, getIconForFeature } from './poi-icons.js';
import { foldForSearch } from './text-search.js';
import { escapeHtml, getPoiId, getPoiProp, getZoneFromCoords } from './utils.js';
import { fullZoneName } from './zones.js';
import { createIcons, appIcons } from './lucide-icons.js';

/** Circuits montrés avant « Voir les N circuits » (Stefan, 07/12/2026). */
export const CIRCUITS_SHOWN = 3;

// « Rechercher à Djerba », « à Hammamet » ; une région se dit avec « en ».
const REGIONS = new Set(['Wallonie']);

/**
 * Texte de la barre fermée : « Rechercher à <b>Djerba</b> » (planche 05).
 * @param {string} destName nom de la destination
 * @returns {string} HTML
 */
export function searchBarLabelHtml(destName) {
    if (!destName) return 'Rechercher';
    return `Rechercher ${REGIONS.has(destName) ? 'en' : 'à'} <b>${escapeHtml(destName)}</b>`;
}

/**
 * Les catégories de la grille, rangées sous les groupes du PC (taxonomy.js),
 * dans leur ordre. Un groupe sans lieu ne s'affiche pas ; une catégorie hors
 * des groupes (« A définir ») va dans « Autres », en dernier, comme dans le
 * panneau du PC. Dans un groupe, la catégorie la plus fournie d'abord.
 * @param {Object<string, number>} counts catégorie → nombre de lieux
 * @returns {{ group: string, cats: { cat: string, count: number }[] }[]}
 */
export function categoryGroups(counts) {
    const groups = getGroups();
    const buckets = new Map(groups.map((g) => [g, []]));
    const others = [];
    Object.entries(counts || {}).forEach(([cat, count]) => {
        if (!cat || !(count > 0)) return;
        const g = getGroupForCategory(cat);
        (g && buckets.has(g) ? buckets.get(g) : others).push({ cat, count });
    });
    const byCount = (a, b) => b.count - a.count || a.cat.localeCompare(b.cat, 'fr');
    const out = groups
        .map((g) => ({ group: g, cats: buckets.get(g).sort(byCount) }))
        .filter((g) => g.cats.length > 0);
    if (others.length > 0) out.push({ group: 'Autres', cats: others.sort(byCount) });
    return out;
}

/** Nom d'un circuit sans « Circuit de » ni « Boucle de », comme sur sa carte de la liste. */
export function circuitDisplayName(name) {
    return String(name || '').replace(/^(Circuit de |Boucle de )/i, '');
}

/**
 * Ligne sous le nom d'un circuit : « Bou Melel · 9 lieux · 6,9 km », avec les
 * valeurs de sa carte dans la liste (circuit-list-service.js).
 * @param {object} circuit circuit enrichi (getProcessedCircuits)
 * @returns {string}
 */
export function circuitMeta(circuit) {
    const n = circuit._poiCount || 0;
    return [circuit._zoneName, `${n}\u00A0lieu${n > 1 ? 'x' : ''}`, circuit._distDisplay]
        .filter(Boolean)
        .join(' · ');
}

/**
 * Les circuits dont le nom et la zone contiennent les mots tapés, dans n'importe
 * quel ordre (accents, casse et séparateurs ignorés), triés par nom.
 * @param {string} term
 * @param {object[]} circuits circuits enrichis
 * @returns {object[]}
 */
export function matchCircuits(term, circuits) {
    if (!foldForSearch(term)) return [];
    const words = queryWords(term);
    return (circuits || [])
        .filter((c) => {
            const texts = [foldForSearch(c.name), foldForSearch(fullZoneName(c._zoneName))];
            return words.every((w) => texts.some((t) => t.includes(w)));
        })
        .sort((a, b) => circuitDisplayName(a.name)
            .localeCompare(circuitDisplayName(b.name), 'fr', { sensitivity: 'base' }));
}

// ─── LA BARRE ET LE VOLET ─────────────────────────────────────────────────────

let _btn = null;          // la barre fermée
let _field = null;        // la barre ouverte : flèche, champ, croix
let _input = null;
let _clear = null;
let _pane = null;         // le volet, entre la barre et le dock
let _body = null;
let _handlers = {};
let _vvHandler = null;
// Le mot tapé et la liste dépliée restent tant que la recherche n'est pas
// refermée : la liste revient au Back depuis l'aperçu d'un lieu choisi, même
// quand une fiche s'est ouverte entre-temps (la carte a été refaite).
let _term = '';
let _allCircuits = false;

/**
 * Pose la barre (en tête de `head`) et le volet (dans `host`).
 * @param {HTMLElement} head
 * @param {HTMLElement} host
 * @param {object} handlers
 * @param {string} handlers.destName
 * @param {Function} handlers.onOpen la barre fermée est touchée
 * @param {Function} handlers.onClose la flèche de la barre ouverte est touchée
 * @param {Function} handlers.onPlace un lieu choisi (sa feature)
 * @param {Function} handlers.onCategory une catégorie choisie (son nom)
 * @param {Function} handlers.onCircuit un circuit choisi (son id)
 * @param {Function} handlers.onZone une zone choisie (la valeur du filtre Zone)
 * @param {Function} handlers.onPosition des coordonnées ou un code choisis ({ lat, lng, note })
 * @param {Function} handlers.center le centre de la carte, pour un code sans ville connue
 */
export function mountMapSearch(head, host, handlers = {}) {
    _handlers = handlers;
    head.insertAdjacentHTML('afterbegin', `
        <button type="button" class="mmap-search-btn" id="mmap-search-btn">
            <i data-lucide="search"></i><span>${searchBarLabelHtml(handlers.destName)}</span>
        </button>
        <div class="mmap-search-field" id="mmap-search-field" hidden>
            <button type="button" class="mmap-search-back" id="mmap-search-back" aria-label="Fermer la recherche">
                <i data-lucide="arrow-left"></i>
            </button>
            <input type="search" id="mmap-search-input" placeholder="Lieu, circuit, zone…"
                   autocomplete="off" enterkeyhint="search" aria-label="Rechercher un lieu ou un circuit">
            <button type="button" class="mmap-search-clear" id="mmap-search-clear" aria-label="Effacer la recherche" hidden>
                <i data-lucide="x"></i>
            </button>
        </div>`);
    host.insertAdjacentHTML('beforeend', `
        <div class="mmap-search-pane" id="mmap-search-pane" hidden>
            <div class="mmap-search-body" id="mmap-search-body"></div>
        </div>`);
    _btn = head.querySelector('#mmap-search-btn');
    _field = head.querySelector('#mmap-search-field');
    _input = head.querySelector('#mmap-search-input');
    _clear = head.querySelector('#mmap-search-clear');
    _pane = host.querySelector('#mmap-search-pane');
    _body = host.querySelector('#mmap-search-body');
    createIcons({ icons: appIcons, root: head });

    _btn.addEventListener('click', () => _handlers.onOpen?.());
    head.querySelector('#mmap-search-back').addEventListener('click', () => _handlers.onClose?.());
    _input.addEventListener('input', () => {
        _term = _input.value;
        _allCircuits = false;
        renderBody();
    });
    // « Rechercher » du clavier : il se baisse, la liste se voit en entier. Une
    // position n'a qu'une réponse : on y va.
    _input.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        _input.blur();
        _body.querySelector('[data-position]')?.click();
    });
    _clear.addEventListener('click', () => {
        _input.value = '';
        _term = '';
        _allCircuits = false;
        renderBody();
        _input.focus();
    });
    _body.addEventListener('click', onBodyClick);
}

/** La carte se ferme : son écran part avec elle. Le mot tapé reste (resetSearch l'efface). */
export function unmountMapSearch() {
    unbindKeyboard();
    _btn = _field = _input = _clear = _pane = _body = null;
    _handlers = {};
}

/** Oublie le mot tapé : la prochaine ouverture montre la grille. */
export function resetSearch() {
    _term = '';
    _allCircuits = false;
    if (_input) _input.value = '';
    if (_body) _body.innerHTML = '';
}

/** Un circuit supprimé, ou rendu : les résultats gardés suivent. */
export function refreshSearch() {
    if (_term) renderBody();
}

/** Ouvre le volet : champ vide et grille, ou le mot gardé et ses résultats. */
export function showSearchPane() {
    if (!_pane) return;
    _btn.hidden = true;
    _field.hidden = false;
    _input.value = _term;
    _pane.hidden = false;
    // La liste gardée (Back depuis un aperçu) revient telle quelle, à sa place.
    if (!_body.firstElementChild) renderBody();
    else _clear.hidden = !_term;
    bindKeyboard();
}

/** Cache le volet ; le mot tapé et la liste restent, pour un retour. */
export function hideSearchPane() {
    if (!_pane) return;
    _pane.hidden = true;
    _field.hidden = true;
    _btn.hidden = false;
    _input.blur();
    unbindKeyboard();
}

function renderBody() {
    if (!_body) return;
    _clear.hidden = !_term;
    if (!_term) { renderGrid(); return; }
    // Sous deux caractères, pas encore de recherche (comme l'écran « Rech. ») :
    // la grille s'efface pour dire qu'on tape.
    if (_term.length < 2) { _body.innerHTML = ''; return; }
    renderResults(_term);
}

// Les compteurs du menu « Type de lieu » du PC : ce que la carte montre, tous
// les filtres appliqués sauf la catégorie (décision de Stefan du 07/09/2026).
function renderGrid() {
    const groups = categoryGroups(getCategoryCounts());
    _body.innerHTML = `<div class="mmap-sr-grid">${groups.map(({ group, cats }) => `
        <section class="mmap-sr-group">
            <div class="search-section-title">${escapeHtml(group)}</div>
            <div class="search-cat-grid">${cats.map(({ cat, count }) => `
                <button type="button" class="search-cat" data-cat="${escapeHtml(cat)}">
                    <div class="search-cat-ico">${getIconHtml(cat)}</div>
                    <div>
                        <div class="search-cat-label">${escapeHtml(cat)}</div>
                        <div class="search-cat-count">${count} lieu${count > 1 ? 'x' : ''}</div>
                    </div>
                </button>`).join('')}
            </div>
        </section>`).join('')}
    </div>`;
}

const position = () => typedPosition(_term, _handlers.center?.() || null);

function renderResults(term) {
    const pos = position();
    if (pos) {
        _body.innerHTML = `<div class="mmap-sr-results">${row('data-position', '<i data-lucide="locate-fixed"></i>',
            'Voir cette position', `${pos.lat.toFixed(5)}, ${pos.lng.toFixed(5)}`)}
            ${pos.note ? `<p class="mmap-sr-note">${escapeHtml(pos.note)}</p>` : ''}</div>`;
        createIcons({ icons: appIcons, root: _body });
        return;
    }
    const zones = searchZones(term, getZonesData()?.zoneCounts || {});
    // Les circuits que la liste montre (sans les cachés), tous filtres ignorés,
    // comme les lieux : la recherche trouve aussi ce qu'un filtre cache.
    const circuits = matchCircuits(term, getProcessedCircuits());
    const places = searchPlaces(term);
    if (zones.length === 0 && circuits.length === 0 && places.length === 0) {
        _body.innerHTML = `<div class="search-no-result"><p>Aucun résultat pour « ${escapeHtml(term)} »</p></div>`;
        return;
    }
    let html = '<div class="mmap-sr-results">';
    if (zones.length > 0) {
        html += `<div class="search-section-title">Zone${zones.length > 1 ? 's' : ''}</div>`;
        html += zones.map((z) => zoneRow(z, term)).join('');
    }
    if (circuits.length > 0) {
        const shown = _allCircuits ? circuits : circuits.slice(0, CIRCUITS_SHOWN);
        html += '<div class="search-section-title">Circuits</div>';
        html += shown.map((c) => circuitRow(c, term)).join('');
        if (shown.length < circuits.length) {
            html += `<button type="button" class="mmap-sr-more" data-more>Voir les ${circuits.length} circuits</button>`;
        }
    }
    if (places.length > 0) {
        html += '<div class="search-section-title">Lieux</div>';
        html += places.slice(0, MAX_PLACES).map((f) => placeRow(f, term)).join('');
        if (places.length > MAX_PLACES) {
            html += `<p class="mmap-sr-note">Les ${MAX_PLACES} premiers lieux sur ${places.length}. Ajoutez un mot pour préciser, par exemple la localité.</p>`;
        }
    }
    _body.innerHTML = `${html}</div>`;
    createIcons({ icons: appIcons, root: _body });
}

/** Une ligne de résultat ; `ico` et `name` sont du HTML, `meta` du texte. */
function row(attr, ico, name, meta, icoClass = '') {
    return `
        <button type="button" class="search-result" ${attr}>
            <div class="search-result-ico${icoClass}">${ico}</div>
            <div class="search-result-main">
                <div class="search-result-name">${name}</div>
                ${meta ? `<div class="search-result-meta">${escapeHtml(meta)}</div>` : ''}
            </div>
            <span class="search-result-chev"><i data-lucide="chevron-right"></i></span>
        </button>`;
}

function zoneRow({ value, label, count, kind }, term) {
    const meta = [kind === 'Zone' ? '' : kind, `${count}\u00A0lieu${count > 1 ? 'x' : ''}`].filter(Boolean).join(' · ');
    return row(`data-zone="${escapeHtml(value)}"`, '<i data-lucide="map-pin"></i>', highlightQuery(label, term), meta);
}

function circuitRow(circuit, term) {
    return row(`data-circuit="${escapeHtml(String(circuit.id))}"`, '<i data-lucide="flag"></i>',
        highlightQuery(circuitDisplayName(circuit.name), term), circuitMeta(circuit), ' mmap-sr-flag');
}

function placeRow(feature, term) {
    // getPoiProp (lit l'overlay) : un lieu recatégorisé montre sa nouvelle
    // catégorie, comme dans la grille.
    const cat = getPoiProp(feature, 'Catégorie') || '';
    const c = feature?.geometry?.coordinates;
    const zone = c && c.length >= 2 ? (getZoneFromCoords(c[1], c[0]) || '') : '';
    return row(`data-id="${escapeHtml(String(getPoiId(feature)))}"`, getIconForFeature(feature),
        highlightQuery(getPatrimonialName(feature), term), [zone, cat].filter(Boolean).join(' · '));
}

function onBodyClick(e) {
    if (e.target.closest('[data-more]')) {
        _allCircuits = true;
        renderBody();
        return;
    }
    const cat = e.target.closest('[data-cat]');
    if (cat) { _handlers.onCategory?.(cat.dataset.cat); return; }
    const zone = e.target.closest('[data-zone]');
    if (zone) { _handlers.onZone?.(zone.dataset.zone); return; }
    if (e.target.closest('[data-position]')) { _handlers.onPosition?.(position()); return; }
    const circuit = e.target.closest('[data-circuit]');
    if (circuit) { _handlers.onCircuit?.(circuit.dataset.circuit); return; }
    const place = e.target.closest('[data-id]');
    if (place) {
        const feature = (state.loadedFeatures || []).find((f) => String(getPoiId(f)) === place.dataset.id);
        if (feature) _handlers.onPlace?.(feature);
    }
}

// Clavier ouvert : sur Android, il couvre le bas de la page sans la
// raccourcir. Le volet garde alors, sous sa liste, la place qu'il cache, pour
// que les derniers résultats remontent au-dessus de lui.
function bindKeyboard() {
    const vv = window.visualViewport;
    if (!vv || _vvHandler) return;
    _vvHandler = () => {
        if (!_pane || !_body) return;
        const hidden = _pane.getBoundingClientRect().bottom - (vv.offsetTop + vv.height);
        _body.style.paddingBottom = hidden > 0 ? `${Math.round(hidden) + 16}px` : '';
    };
    vv.addEventListener('resize', _vvHandler);
    _vvHandler();
}

function unbindKeyboard() {
    if (_vvHandler && window.visualViewport) window.visualViewport.removeEventListener('resize', _vvHandler);
    _vvHandler = null;
    if (_body) _body.style.paddingBottom = '';
}
