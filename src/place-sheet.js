// place-sheet.js — l'aperçu d'un lieu, sur une carte du téléphone.
//
// Sorti de mobile-follow.js le 06/12/2026 (PR 1 de la nouvelle carte du
// téléphone) pour servir aux deux cartes : celle du suivi et d'« Autour de moi »
// (mobile-follow.js), et la nouvelle carte, en essai (mobile-map.js). L'aperçu
// est celui d'aujourd'hui (variante A : compact, photo à gauche) : photo du lieu
// (règle de la fiche, place-photo.js), nom, début de la description, « Marquer
// visité », « Fiche ».
//
// La carte qui l'ouvre donne l'élément où il se monte, la ligne du haut
// (« ÉTAPE 2 / 5 », « À 350 M »…) et ce que font « Fiche » et un changement de
// « Visité » sur ses marqueurs. L'aperçu pose une entrée d'historique à sa
// première ouverture (un autre lieu touché ensuite change seulement son
// contenu) : la poignée revient en arrière, et la carte, qui reçoit le Back,
// appelle closePlaceSheet.
//
// Un seul aperçu à la fois : les deux cartes ne sont jamais ouvertes ensemble.

import { updatePoiData, getPatrimonialName } from './data.js';
import { publishedPhotos, unpublishedPhoto } from './place-photo.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getPoiId, getPoiProp, calculateDistance } from './utils.js';
import { pushMobileLevel } from './mobile-state.js';

let _el = null;      // l'aperçu (null = fermé)
let _host = null;    // l'élément de la carte où il est monté
let _poiId = null;   // lieu affiché
let _objUrl = null;  // objectURL d'une photo de l'appareil (à révoquer)

export function isPlaceSheetOpen() {
    return !!_el;
}

export function placeSheetPoiId() {
    return _poiId;
}

function revokeObjUrl() {
    if (_objUrl) { URL.revokeObjectURL(_objUrl); _objUrl = null; }
}

// « À 350 M » / « À 1,2 KM » : distance à vol d'oiseau.
function formatDistance(meters) {
    if (meters < 1000) return `À ${Math.round(meters / 10) * 10} M`;
    return `À ${(meters / 1000).toFixed(1).replace('.', ',')} KM`;
}

/**
 * Ligne du haut de l'aperçu quand la position est connue : la distance au lieu.
 * @param {[number, number] | null} fromLatLng dernière position [lat, lng]
 * @param {object} feature
 * @returns {string} '' sans position
 */
export function distanceLead(fromLatLng, feature) {
    if (!fromLatLng) return '';
    const c = feature.geometry.coordinates;
    return formatDistance(calculateDistance(fromLatLng[0], fromLatLng[1], c[1], c[0]));
}

function sheetMarkup(feature, lead) {
    const cat = (getPoiProp(feature, 'Catégorie') || 'Lieu').toString();
    const excerpt = (getPoiProp(feature, 'info_gpx')
        || getPoiProp(feature, 'description') || '').toString().trim();
    const isVu = !!getPoiProp(feature, 'vu');
    // La photo du lieu suit la règle de la fiche (place-photo.js) : la photo
    // publiée tout de suite ; à défaut, celle de l'appareil (hydratePhoto).
    // Sans photo, pas de cadre vide : le texte prend la largeur (maquette,
    // planche 06b ; Stefan, 06/12/2026). Le cadre attend caché une photo de
    // l'appareil.
    const photoUrl = publishedPhotos(feature)[0] || null;

    return `
        <button type="button" class="pv-handle-row" id="pv-close" aria-label="Fermer l'aperçu">
            <span class="pv-handle"></span>
        </button>
        <div class="pv-row">
            <div class="pv-photo" id="pv-photo"${photoUrl ? '' : ' hidden'}>
                ${photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy">` : ''}
            </div>
            <div class="pv-body">
                <span class="pv-eyebrow">${lead ? `${lead} · ` : ''}${escapeHtml(cat.toUpperCase())}</span>
                <div class="pv-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</div>
                ${excerpt ? `<p class="pv-excerpt">${escapeHtml(excerpt)}</p>` : ''}
            </div>
        </div>
        <div class="pv-actions">
            <button type="button" class="pv-visited ${isVu ? 'is-done' : ''}" id="pv-visited">
                <i data-lucide="${isVu ? 'check-circle' : 'circle'}"></i>
                <span>${isVu ? 'Visité' : 'Marquer visité'}</span>
            </button>
            <button type="button" class="pv-fiche" id="pv-fiche">
                Fiche <i data-lucide="arrow-right"></i>
            </button>
        </div>
    `;
}

/**
 * Ouvre l'aperçu d'un lieu dans `host`, ou y remplace le lieu affiché.
 * @param {HTMLElement} host élément de la carte où l'aperçu se monte
 * @param {object} feature le lieu
 * @param {object} [opts]
 * @param {string} [opts.lead] ligne du haut, avant la catégorie (« ÉTAPE 2 / 5 », « À 350 M »)
 * @param {(poiId: string) => void} [opts.onFiche] « Fiche » touché
 * @param {(poiId: string, visited: boolean) => void} [opts.onVisitedChange] après un changement de « Visité »
 */
export function openPlaceSheet(host, feature, { lead = '', onFiche, onVisitedChange } = {}) {
    if (!host || !feature) return;
    const poiId = getPoiId(feature);
    _poiId = poiId;
    revokeObjUrl();

    const firstOpen = !_el;
    if (!_el) {
        _el = document.createElement('div');
        _el.className = 'pv-sheet';
        host.appendChild(_el);
        host.classList.add('has-sheet'); // chaque carte décide de ses boutons sous l'aperçu
        _host = host;
    }
    _el.innerHTML = sheetMarkup(feature, lead);
    createIcons({ icons: appIcons, root: _el });

    _el.querySelector('#pv-close').addEventListener('click', () => history.back());
    _el.querySelector('#pv-visited').addEventListener('click', () => toggleVisited(feature, onVisitedChange));
    _el.querySelector('#pv-fiche').addEventListener('click', () => onFiche?.(poiId));

    // Sans photo publiée : la suite de la règle de la fiche, photo pas encore
    // publiée puis, pour l'admin seul, photo de travail (lecture de l'appareil).
    if (!publishedPhotos(feature).length) hydratePhoto(poiId);

    // Une seule entrée d'historique pour l'aperçu (un autre lieu = son contenu change).
    if (firstOpen) pushMobileLevel('sheet');
}

async function hydratePhoto(poiId) {
    let photo = null;
    try { photo = await unpublishedPhoto(poiId); } catch (_) { return; }
    // L'aperçu a pu être fermé ou avoir changé de lieu pendant la lecture.
    if (!photo || !_el || _poiId !== poiId) return;
    const box = _el.querySelector('#pv-photo');
    if (!box) return;
    revokeObjUrl();
    _objUrl = URL.createObjectURL(photo.blob);
    box.hidden = false; // le cadre, caché faute de photo publiée, apparaît avec elle
    if (photo.kind !== 'work') {
        box.innerHTML = `<img src="${_objUrl}" alt="">`;
        return;
    }
    // Photo de travail (admin) : marquée comme dans la fiche, cadre en tirets et
    // puce loupe, à l'échelle de la vignette. « Photo de travail » ne tient pas
    // dans 84 px : la puce dit « Travail » (Stefan, 06/12/2026). Le texte
    // complet passe par l'alt, la puce n'est qu'une marque visuelle.
    box.classList.add('is-work');
    box.innerHTML = `<img src="${_objUrl}" alt="Photo de travail">`
        + '<span class="pv-photo-work" aria-hidden="true"><span class="cartel-chip cartel-chip--warn"><i data-lucide="search"></i>Travail</span></span>';
    createIcons({ icons: appIcons, root: box });
}

async function toggleVisited(feature, onVisitedChange) {
    const poiId = getPoiId(feature);
    const next = !getPoiProp(feature, 'vu');
    await updatePoiData(poiId, 'vu', next); // écrit vuManual + recalcule vu
    // Retour immédiat sur le bouton : pas de fermeture ni de passage au lieu
    // suivant ; le lieu reste sur la carte.
    if (_el && _poiId === poiId) {
        const btn = _el.querySelector('#pv-visited');
        if (btn) {
            btn.classList.toggle('is-done', next);
            btn.innerHTML = `<i data-lucide="${next ? 'check-circle' : 'circle'}"></i><span>${next ? 'Visité' : 'Marquer visité'}</span>`;
            createIcons({ icons: appIcons, root: btn });
        }
    }
    onVisitedChange?.(poiId, next);
}

/** Ferme l'aperçu, sans toucher à l'historique (la carte vient de recevoir le Back). */
export function closePlaceSheet() {
    revokeObjUrl();
    if (_el && _el.parentNode) _el.parentNode.removeChild(_el);
    _el = null;
    _poiId = null;
    if (_host) _host.classList.remove('has-sheet');
    _host = null;
}
