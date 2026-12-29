// position-pin.js — le repère d'une position cherchée sur PC : des coordonnées,
// ou un code de Google Maps, puis Entrée.
//
// Sa bulle propose d'y créer un lieu. Panneau « Itinéraire » ouvert, elle propose
// d'y faire passer le tracé, entre les deux étapes choisies (Stefan, 29/12/2026 :
// « comment ajouter un drapeau à cet endroit » avec des coordonnées copiées).
// Fermer la bulle, ou cliquer ailleurs sur la carte, retire le repère.

import L from 'leaflet';
import { map } from './map.js';
import { state, setGhostMarker } from './state.js';
import { eventBus } from './events.js';
import { getPatrimonialName } from './data.js';
import { askNearbyBeforeCreate } from './place-twins-ui.js';
import { addPassagePoint, isComparing, passageChoices } from './circuit-compare.js';
import { showToast } from './toast.js';
import { openCoordsOnMap } from './utils.js';
import { createIcons, appIcons } from './lucide-icons.js';

const ZOOM = 18;

/** Va à la position et y pose le repère ; un seul à la fois. */
export function showPositionPin(lat, lng) {
    if (!map) return;
    removePositionPin();
    map.flyTo(clearOfPanel([lat, lng]), ZOOM, { duration: 1.5 });

    const marker = L.marker([lat, lng], { draggable: true, title: 'Déplacez-moi pour ajuster' }).addTo(map);
    setGhostMarker(marker);

    // Passage choisi à la main dans la bulle : gardé si on glisse le repère.
    const chosen = { seg: null };
    // Fonction : la bulle se refait à chaque ouverture, selon le panneau et la position.
    marker.bindPopup(() => (isComparing() ? passageContent(marker, chosen) : placeContent(marker)),
        { minWidth: 200, closeOnClick: false }).openPopup();

    let dragging = false;
    marker.on('dragstart', () => { dragging = true; marker.closePopup(); });
    marker.on('dragend', () => {
        dragging = false;
        setTimeout(() => { if (state.ghostMarker === marker) marker.openPopup(); }, 100);
    });
    // La croix retire aussi le repère. Leaflet ferme la bulle juste avant « dragstart » :
    // on regarde après si c'était un glissé.
    marker.on('popupclose', () => setTimeout(() => { if (!dragging) drop(marker); }, 0));

    const onMapClick = () => drop(marker);
    // Après le clic en cours, qui pourrait encore atteindre la carte.
    setTimeout(() => { if (state.ghostMarker === marker) map.on('click', onMapClick); }, 100);
    marker.on('remove', () => map.off('click', onMapClick));
}

export function removePositionPin() {
    if (state.ghostMarker) drop(state.ghostMarker);
}

function drop(marker) {
    if (state.ghostMarker !== marker) return;
    setGhostMarker(null); // d'abord : retirer le repère ferme sa bulle, qui rappelle ici
    marker.remove();
}

// Le panneau couvre la gauche de la carte : le repère se place au milieu du reste.
function clearOfPanel(latlng) {
    const panel = isComparing() ? map.getContainer().querySelector('.cv-panel') : null;
    if (!panel) return latlng;
    return map.unproject(map.project(latlng, ZOOM).subtract([(panel.offsetLeft + panel.offsetWidth) / 2, 0]), ZOOM);
}

// Panneau ouvert ou fermé pendant que la bulle est là : elle change de question.
eventBus.on('route-panel:toggled', () => {
    if (state.ghostMarker?.isPopupOpen()) state.ghostMarker.getPopup().update();
});

function content(html) {
    const el = document.createElement('div');
    el.className = 'ghost-popup';
    el.innerHTML = html;
    return el;
}

const LINKS = `
    <div class="ghost-popup-links">
        <button type="button" class="ghost-popup-link" data-provider="gmaps"><i data-lucide="map-pin"></i><span>Maps</span></button>
        <button type="button" class="ghost-popup-link" data-provider="osm"><i data-lucide="map"></i><span>OSM</span></button>
    </div>`;

function bindLinks(el, marker) {
    el.querySelectorAll('.ghost-popup-link').forEach((btn) => btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const { lat, lng } = marker.getLatLng(); // là où il est maintenant, glissé ou non
        openCoordsOnMap(lat, lng, btn.dataset.provider);
    }));
    createIcons({ icons: appIcons, root: el });
}

function placeContent(marker) {
    const el = content(`
        <div class="ghost-popup-title">Nouveau lieu ?</div>
        ${LINKS}
        <div class="ghost-popup-hint">Glissez pour ajuster</div>
        <button type="button" id="btn-create-poi-ghost" class="action-btn ghost-popup-btn">Valider cette position</button>`);
    bindLinks(el, marker);
    el.querySelector('#btn-create-poi-ghost').addEventListener('click', async () => {
        const { lat, lng } = marker.getLatLng();
        drop(marker);
        // Un lieu existe déjà tout près ? On demande avant de créer (écran 47).
        if (await askNearbyBeforeCreate(lat, lng) !== 'create') return;
        const { RichEditor } = await import('./richEditor.js');
        RichEditor.openForCreate(lat, lng);
    });
    return el;
}

function passageContent(marker, chosen) {
    const { passages, preferred, nearest } = passageChoices(marker.getLatLng());
    const seg = passages[chosen.seg] ? chosen.seg : preferred;
    const options = passages.map((_, i) => `<option value="${i}"${i === seg ? ' selected' : ''}>${i + 1} → ${i + 2}${i === nearest ? ' (le plus proche)' : ''}</option>`);
    // Sans Maps ni OSM : on arrive ici avec des coordonnées qui en viennent.
    const el = content(`
        <div class="ghost-popup-title">Passer par ici ?</div>
        <label class="ghost-popup-hint" for="ghost-passage">Entre quelles étapes&nbsp;?</label>
        <select id="ghost-passage" class="ghost-popup-select">${options.join('')}</select>
        <div class="ghost-popup-steps" aria-live="polite"></div>
        <div class="ghost-popup-hint">Glissez pour ajuster</div>
        <button type="button" id="btn-ghost-passage" class="action-btn ghost-popup-btn">Poser un point ici</button>`);
    const select = el.querySelector('select');
    // Les noms sous la liste, qui les couperait : ils vont à la ligne.
    const showSteps = () => {
        el.querySelector('.ghost-popup-steps').textContent = passages[select.value].map((f) => getPatrimonialName(f)).join(' → ');
    };
    showSteps();
    select.addEventListener('change', () => { chosen.seg = Number(select.value); showSteps(); });
    el.querySelector('#btn-ghost-passage').addEventListener('click', () => {
        if (addPassagePoint(marker.getLatLng(), Number(select.value))) drop(marker);
        else showToast('Le tracé se calcule encore : réessayez dans un instant.', 'info');
    });
    return el;
}
