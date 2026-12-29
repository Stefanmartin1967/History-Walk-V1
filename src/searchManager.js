// searchManager.js
import { DOM } from './ui-dom.js';
import { openDetailsPanel } from './ui-details.js';
import { state } from './state.js';
import { getFilteredFeatures, getPatrimonialName, getPoiId } from './data.js';
import { map, focusPlace } from './map.js';
import { MAX_PLACES, highlightQuery, searchPlaces, searchZones } from './place-search.js';
import { getZonesData } from './circuit-actions.js';
import { selectZone } from './filter-panel.js';
import { getProcessedCircuits } from './circuit-list-service.js';
import { addPoiToCircuit } from './circuit.js';
import { canAddPlace, isPickingPlaces } from './cluster-fan.js';
import { formatDistance } from './walk-progress.js';
import { getIconForFeature } from './poi-icons.js';
import { typedPosition } from './coords-paste.js';
import { showPositionPin } from './position-pin.js';
import { showToast } from './toast.js';
import { calculateDistance, escapeXml, getDerivedZone, getPoiProp } from './utils.js';
import { createIcons, appIcons } from './lucide-icons.js';

// Au-delà, à vol d'oiseau de l'étape la plus proche, le détour se compte en
// kilomètres : la distance passe en orange.
const FAR_M = 2000;
let _found = []; // les lieux de la liste, dans l'ordre des lignes

function closeResults() {
    _found = [];
    DOM.searchResults.innerHTML = '';
    DOM.searchResults.classList.add('is-hidden');
    DOM.searchInput.setAttribute('aria-expanded', 'false');
    DOM.searchInput.removeAttribute('aria-activedescendant');
}

// ─── Pendant la création d'un circuit : « + Ajouter » et la distance ─────────

/** Peut-on ajouter ? Comme un clic sur la carte (handleMarkerClick). */
const canAdd = canAddPlace;

/** Son numéro dans le circuit en cours, ou 0. */
const stepNumber = (feature) => {
    const id = getPoiId(feature);
    return (state.currentCircuit || []).findIndex((f) => getPoiId(f) === id) + 1;
};

/** Mètres à vol d'oiseau jusqu'à l'étape la plus proche ; null sans étape. */
function metersToCircuit(feature) {
    const [lng, lat] = feature.geometry.coordinates;
    const all = (state.currentCircuit || []).map(({ geometry: { coordinates: [x, y] } }) => calculateDistance(lat, lng, y, x));
    return all.length ? Math.min(...all) : null;
}

/** Les plus proches du circuit d'abord ; ses étapes, déjà prises, à la fin. */
function nearestFirst(features) {
    if (!state.currentCircuit?.length) return features;
    return features
        .map((feature) => ({ feature, m: stepNumber(feature) ? Infinity : metersToCircuit(feature) }))
        .sort((a, b) => (a.m === b.m ? 0 : a.m - b.m))
        .map((r) => r.feature);
}

/** « Trazegnies · Église · dans 1 circuit », et si les filtres le cachent. */
function placeLine(feature, circuits, visible) {
    const id = getPoiId(feature);
    const n = circuits.filter((c) => c.poiIds?.includes(id)).length;
    return [
        getDerivedZone(feature),
        getPoiProp(feature, 'Catégorie'),
        n ? `dans\u00A0${n}\u00A0circuit${n > 1 ? 's' : ''}` : '',
        visible.has(feature) ? '' : 'caché par vos filtres',
    ].filter(Boolean).join(' · ');
}

/** Les lignes de `_found`, dans leur ordre. */
function rowsHtml(query) {
    const circuits = getProcessedCircuits();
    const visible = new Set(getFilteredFeatures());
    const adding = canAdd();
    return _found.map((feature, i) => {
        const step = adding ? stepNumber(feature) : 0;
        const m = adding && !step ? metersToCircuit(feature) : null;
        const distance = m === null ? '' : `<span class="sr-dist${m > FAR_M ? ' is-far' : ''}" title="À vol d'oiseau de l'étape la plus proche">à\u00A0${formatDistance(m).replace(' ', '\u00A0')}</span> · `;
        const action = step ? `<span class="sr-step">Étape\u00A0${step}</span>`
            : adding ? '<button type="button" class="sr-add" tabindex="-1">+\u00A0Ajouter</button>' : '';
        return `
            <div class="sr-row" id="sr-${i}" role="option" aria-selected="false" data-row="${i}"${adding ? ' title="Voir sur la carte"' : ''}>
                <span class="sr-ico">${getIconForFeature(feature)}</span>
                <span class="sr-main">
                    <span class="sr-name" dir="auto">${highlightQuery(getPatrimonialName(feature), query)}</span>
                    <span class="sr-line">${distance}${escapeXml(placeLine(feature, circuits, visible))}</span>
                </span>
                ${action}
            </div>`;
    }).join('');
}

/** Les zones trouvées, au-dessus des lieux : « Trazegnies, Localité de Courcelles · 17 lieux ». */
function zonesHtml(zones, query) {
    return zones.map(({ value, label, count, kind, exact }, i) => `
            <div class="sr-row sr-zone" id="sr-z${i}" role="option" aria-selected="false" data-zone="${escapeXml(value)}"${exact ? ' data-exact' : ''} title="N'afficher que cette zone">
                <span class="sr-ico"><i data-lucide="map-pin"></i></span>
                <span class="sr-main">
                    <span class="sr-name">${highlightQuery(label, query)}</span>
                    <span class="sr-line">${kind === 'Zone' ? '' : `${escapeXml(kind)} · `}${count}\u00A0lieu${count > 1 ? 'x' : ''}</span>
                </span>
                <span class="sr-step">Zone</span>
            </div>`).join('');
}

/** Ajoute au circuit et garde la liste ouverte, dans le même ordre, pour le suivant. */
function addFromSearch(feature) {
    if (!addPoiToCircuit(feature)) return;
    const list = DOM.searchResults;
    const { scrollTop } = list;
    const selected = list.querySelector('[aria-selected="true"]')?.id;
    list.querySelector('.sr-places').innerHTML = rowsHtml(DOM.searchInput.value.trim());
    if (selected) document.getElementById(selected)?.setAttribute('aria-selected', 'true');
    list.scrollTop = scrollTop;
    DOM.searchInput.focus();
    DOM.searchInput.select(); // le nom suivant se tape directement
}

export function setupSearch() {
    const query = DOM.searchInput.value.trim();
    closeResults();
    if (!query) return;

    const note = (text) => `<p class="sr-note" role="status">${text}</p>`;
    const position = typedPosition(query, map?.getCenter());
    const found = position ? [] : searchPlaces(query);
    const zones = position ? [] : searchZones(query, getZonesData()?.zoneCounts || {});
    let html;
    if (position) {
        html = note(`Appuyez sur Entrée pour aller à ${position.isCode ? 'ce code de Google Maps' : 'ces coordonnées'}.`)
            + (position.note ? note(escapeXml(position.note)) : '');
    } else if (!found.length && !zones.length) {
        html = note(`Aucun lieu ni zone trouvé pour «\u00A0${escapeXml(query)}\u00A0».`);
    } else {
        _found = (canAdd() ? nearestFirst(found) : found).slice(0, MAX_PLACES);
        html = `${zonesHtml(zones, query)}<div class="sr-places" role="presentation">${rowsHtml(query)}</div>`;
        if (found.length > MAX_PLACES) {
            html += note(`Les ${MAX_PLACES} premiers lieux sur ${found.length}. Ajoutez un mot pour préciser, par exemple la localité.`);
        }
    }
    DOM.searchResults.innerHTML = html;
    if (zones.length) createIcons({ icons: appIcons, root: DOM.searchResults });
    DOM.searchResults.scrollTop = 0;
    DOM.searchResults.classList.remove('is-hidden');
    DOM.searchInput.setAttribute('aria-expanded', 'true');
}

/** Une zone choisie : le filtre Zone, avec sa jauge « Et autour ». */
function chooseZone(zone) {
    DOM.searchInput.value = '';
    closeResults();
    selectZone(zone);
}

/** Un lieu choisi : la carte y va, sa fiche s'ouvre, « Mes Circuits » se filtre. */
function choosePlace(feature) {
    // Un circuit en création : le lieu se montre, on reste sur le circuit. Le
    // texte reste aussi : un clic dans le champ rouvre la liste.
    if (isPickingPlaces()) {
        closeResults();
        focusPlace(getPoiId(feature));
        return;
    }
    DOM.searchInput.value = '';
    closeResults();
    const id = getPoiId(feature);
    focusPlace(id);
    const index = state.loadedFeatures.findIndex((f) => getPoiId(f) === id);
    if (index < 0) return;
    const step = (state.currentCircuit || []).findIndex((f) => getPoiId(f) === id);
    // Le 3e argument (fromSearch) garde poiFilterFromSearch : la liste des
    // circuits affiche « Filtré par : [lieu] ».
    openDetailsPanel(index, step !== -1 ? step : null, true);
}

function moveSelection(by) {
    const rows = [...DOM.searchResults.querySelectorAll('.sr-row')];
    if (!rows.length) return;
    const now = rows.findIndex((r) => r.getAttribute('aria-selected') === 'true');
    const next = now < 0 ? (by > 0 ? 0 : rows.length - 1) : (now + by + rows.length) % rows.length;
    rows.forEach((r, i) => r.setAttribute('aria-selected', String(i === next)));
    rows[next].scrollIntoView({ block: 'nearest' });
    DOM.searchInput.setAttribute('aria-activedescendant', rows[next].id);
}

// Flèches, Entrée (la ligne choisie, sinon la première) et Échap.
function onSearchKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (!DOM.searchResults.querySelector('.sr-row')) setupSearch();
        moveSelection(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Escape') {
        closeResults();
    } else if (e.key === 'Enter' && !typedPosition(DOM.searchInput.value.trim(), map?.getCenter())) {
        if (DOM.searchResults.classList.contains('is-hidden')) setupSearch();
        const rows = [...DOM.searchResults.querySelectorAll('.sr-row')];
        // La ligne choisie ; sinon la zone au nom exact (« courcelles »), puis le
        // premier lieu (« chapelle » n'est pas Chapelle-lez-Herlaimont). En
        // création, Entrée ajoute : le premier qui n'est pas déjà une étape.
        const row = rows.find((r) => r.getAttribute('aria-selected') === 'true')
            || rows.find((r) => 'exact' in r.dataset)
            || rows.find((r) => r.querySelector('.sr-add'))
            || rows.find((r) => r.dataset.row) || rows[0];
        if (!row) return;
        e.preventDefault();
        if (row.dataset.zone) { chooseZone(row.dataset.zone); return; }
        const feature = _found[row.dataset.row];
        if (row.querySelector('.sr-add')) addFromSearch(feature); else choosePlace(feature);
    }
}

export function setupSmartSearch() {
    DOM.searchInput.addEventListener('keydown', onSearchKey);
    DOM.searchResults.addEventListener('click', (e) => {
        const row = e.target.closest('.sr-row');
        if (!row) return;
        if (row.dataset.zone) { chooseZone(row.dataset.zone); return; }
        const feature = _found[row.dataset.row];
        if (!e.target.closest('.sr-add')) { choosePlace(feature); return; }
        e.stopPropagation(); // la ligne se redessine : le clic paraîtrait venir d'ailleurs, et fermerait la liste
        addFromSearch(feature);
    });
    DOM.searchInput.addEventListener('click', () => {
        if (DOM.searchInput.value.trim() && DOM.searchResults.classList.contains('is-hidden')) setupSearch();
    });

    // Des coordonnées (« 33.8787, 10.8413 ») ou un code de Google Maps, puis
    // Entrée : la carte y va, avec un repère (position-pin.js).
    DOM.searchInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const position = typedPosition(DOM.searchInput.value.trim(), map?.getCenter());
        if (!position || !map) return;
        if (position.note) showToast(position.note, 'info');
        closeResults();
        DOM.searchInput.value = '';
        DOM.searchInput.blur(); // Masque le clavier sur mobile
        showPositionPin(position.lat, position.lng);
    });
}
