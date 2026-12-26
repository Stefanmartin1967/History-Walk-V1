// place-sheet.js — l'aperçu d'un lieu, sur une carte du téléphone.
//
// Sorti de l'ancien suivi (mobile-follow.js, retiré à la PR 8b) le 06/12/2026
// (PR 1 de la nouvelle carte du téléphone, mobile-map.js). L'aperçu
// est celui d'aujourd'hui (variante A : compact, photo à gauche) : photo du lieu
// (règle de la fiche, place-photo.js), nom, début de la description, « Visité »,
// « Fiche ».
//
// La carte qui l'ouvre donne l'élément où il se monte, la ligne du haut
// (« ÉTAPE 2 / 5 », « À 350 M »…) et ce que font « Fiche » et un changement de
// « Visité » sur ses marqueurs. L'aperçu pose une entrée d'historique à sa
// première ouverture (un autre lieu touché ensuite change seulement son
// contenu) : la poignée revient en arrière, et la carte, qui reçoit le Back,
// appelle closePlaceSheet.
//
// La nouvelle carte (PR 6 du chantier, plan validé par Stefan le 07/12/2026 :
// « Oui, on part ») en fait le début de la fiche (option `pull`) :
//   - on le tire vers le haut : il suit le doigt, et lâché assez haut (ou d'un
//     geste vif) il monte jusqu'en haut, puis la fiche s'ouvre ; vers le bas,
//     il se ferme ;
//   - la poignée, la photo et le nom touchés ouvrent la fiche (planche 06a) ;
//   - son bouton suit le moment (option `action`) : « Visité » sur
//     place, « À voir » quand on prépare (l'étoile de la fiche).
// Les autres cartes gardent l'aperçu d'avant.
//
// Pendant qu'on prépare un circuit (option `compose`, 24/12/2026, revue le 25) :
// « Ajouter », et ce que le circuit y gagnerait ; ou « Dans le circuit » et la
// poubelle. À la place de
// « Visité », qui n'est plus qu'une mention près de la catégorie.
//
// Le haut-parleur (26/12/2026, essai de Farciennes) lit la description sans
// ouvrir la fiche ni quitter l'itinéraire. La voix suit le lieu, jusque dans sa
// fiche et au retour ; un autre lieu, ou l'aperçu fermé, l'arrête (tts.js).
//
// Un seul aperçu à la fois : les deux cartes ne sont jamais ouvertes ensemble.

import { updatePoiData, getPatrimonialName } from './data.js';
import { publishedPhotos, unpublishedPhoto } from './place-photo.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getPoiId, getPoiProp, calculateDistance } from './utils.js';
import { pushMobileLevel } from './mobile-state.js';
import { isDescriptionVisible } from './description-visibility.js';
import { speakText, followPlace } from './tts.js';

const DRAG_SLOP = 6;       // px : en deçà, c'est un toucher, pas un glissement
const FLING = 0.5;         // px/ms : un geste vif décide seul
const OPEN_SHARE = 0.3;    // tiré de 30 % de la place au-dessus : la fiche s'ouvre
const CLOSE_SHARE = 0.35;  // baissé de 35 % de sa hauteur : il se ferme
const TOP_GAP = 8;         // px gardés en haut quand il monte jusqu'en haut
const SETTLE_MS = 240;     // la fin de sa montée, ou de sa descente
const CLICK_AFTER_DRAG_MS = 400; // le clic qui suit un glissement ne compte pas

let _el = null;      // l'aperçu (null = fermé)
let _host = null;    // l'élément de la carte où il est monté
let _poiId = null;   // lieu affiché
let _openFiche = null; // ouvre la fiche du lieu affiché (le geste, posé une fois, suit le lieu)
let _objUrl = null;  // objectURL d'une photo de l'appareil (à révoquer)
let _settleTimer = null;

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

// Le bouton de l'aperçu : « Visité » (le champ `vu`), ou « À voir »
// (l'étoile de la fiche, le champ `incontournable`, étoile pleine une fois
// marqué).
function actionField(action) {
    return action === 'aVoir' ? 'incontournable' : 'vu';
}

function actionInner(action, on) {
    if (action === 'aVoir') return '<i data-lucide="star"></i><span>À voir</span>';
    return `<i data-lucide="${on ? 'check-circle' : 'circle'}"></i><span>Visité</span>`;
}

function sheetMarkup(feature, lead, action, pull, compose) {
    const cat = (getPoiProp(feature, 'Catégorie') || 'Lieu').toString();
    // Une description pas encore publiée ne se montre pas à un visiteur : même
    // règle que la fiche.
    const readable = isDescriptionVisible(feature);
    const excerpt = (getPoiProp(feature, 'info_gpx')
        || (readable && getPoiProp(feature, 'description')) || '').toString().trim();
    const on = !!getPoiProp(feature, actionField(action));
    const seen = compose && !!getPoiProp(feature, 'vu');
    // La photo du lieu suit la règle de la fiche (place-photo.js) : la photo
    // publiée tout de suite ; à défaut, celle de l'appareil (hydratePhoto).
    // Sans photo, pas de cadre vide : le texte prend la largeur (maquette,
    // planche 06b ; Stefan, 06/12/2026). Le cadre attend caché une photo de
    // l'appareil.
    const photoUrl = publishedPhotos(feature)[0] || null;
    const handleLabel = pull ? 'Ouvrir la fiche' : "Fermer l'aperçu";

    return `
        <button type="button" class="pv-handle-row" id="pv-close" aria-label="${handleLabel}">
            <span class="pv-handle"></span>
        </button>
        <div class="pv-row">
            <div class="pv-photo" id="pv-photo"${photoUrl ? '' : ' hidden'}>
                ${photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy">` : ''}
            </div>
            <div class="pv-body">
                <span class="pv-eyebrow">${lead ? `${lead} · ` : ''}${escapeHtml(cat.toUpperCase())}${seen ? ' · <span class="pv-seen">Visité</span>' : ''}</span>
                <div class="pv-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</div>
                ${excerpt ? `<p class="pv-excerpt">${escapeHtml(excerpt)}</p>` : ''}
            </div>
        </div>
        <div class="pv-actions">
            ${compose ? '<div class="pv-compose" id="pv-compose"></div>'
        : `<button type="button" class="pv-visited${action === 'aVoir' ? ' is-star' : ''}${on ? ' is-done' : ''}" id="pv-visited" aria-pressed="${on}">
                ${actionInner(action, on)}
            </button>`}
            ${readable ? '<button type="button" class="pv-speak" id="pv-speak" aria-label="Lire la description à voix haute"><i data-lucide="volume-2"></i></button>' : ''}
            <button type="button" class="pv-fiche" id="pv-fiche">Fiche</button>
        </div>
    `;
}

// « Ajouter », sous la place et la distance ; ou « 3 · Dans le circuit » et la poubelle.
function renderCompose(feature, compose) {
    const slot = _el?.querySelector('#pv-compose');
    if (!slot || !compose) return;
    const { index, full, gain } = compose.state(feature);
    _el.querySelectorAll('.cn-full, .cn-gain').forEach((el) => el.remove());
    if (index >= 0) {
        slot.innerHTML = `<div class="cn-in"><span class="cn-num">${index + 1}</span><span>Dans le circuit</span>`
            + '<button type="button" class="cn-bin" aria-label="Retirer du circuit"><i data-lucide="trash-2"></i></button></div>';
    } else {
        slot.innerHTML = `<button type="button" class="cn-add"${full ? ' disabled' : ''}>`
            + '<i data-lucide="route"></i>Ajouter</button>';
        if (gain && !full) {
            _el.querySelector('.pv-actions').insertAdjacentHTML('beforebegin', `<p class="cn-gain">${escapeHtml(gain)}</p>`);
        }
        if (full) {
            _el.insertAdjacentHTML('beforeend',
                `<p class="cn-full">Votre circuit a déjà le maximum de ${compose.max} étapes.</p>`);
        }
    }
    createIcons({ icons: appIcons, root: slot });
    slot.querySelector('.cn-add')?.addEventListener('click', () => compose.onAdd(feature));
    slot.querySelector('.cn-bin')?.addEventListener('click', () => {
        compose.onRemove(feature);
        renderCompose(feature, compose);
    });
}

/**
 * Ouvre l'aperçu d'un lieu dans `host`, ou y remplace le lieu affiché.
 * @param {HTMLElement} host élément de la carte où l'aperçu se monte
 * @param {object} feature le lieu
 * @param {object} [opts]
 * @param {string} [opts.lead] ligne du haut, avant la catégorie (« ÉTAPE 2 / 5 », « À 350 M »)
 * @param {(poiId: string) => void} [opts.onFiche] « Fiche » touché (et, avec
 *   `pull`, la poignée, la photo, le nom, ou l'aperçu tiré jusqu'en haut)
 * @param {(poiId: string, visited: boolean) => void} [opts.onVisitedChange] après un changement de « Visité »
 * @param {'visited'|'aVoir'} [opts.action] le bouton : « Visité » (par
 *   défaut), ou « À voir »
 * @param {boolean} [opts.pull] l'aperçu, début de la fiche, se tire (nouvelle carte)
 * @param {{state: (feature: object) => {index: number, full: boolean, gain?: string},
 *   onAdd: (feature: object) => void, onRemove: (feature: object) => void, max: number}} [opts.compose]
 *   le circuit qu'on prépare : le rang du lieu (-1 : absent), et ce que font
 *   « Ajouter » et la poubelle ; `gain` : « Entre 2 et 3 · 5,2 km … ». Sans lui, le bouton `action`
 * @param {boolean} [opts.pushLevel] false : son entrée d'historique est déjà là
 *   (retour de sa fiche)
 */
export function openPlaceSheet(host, feature, {
    lead = '', onFiche, onVisitedChange, action = 'visited', pull = false, pushLevel = true,
    compose = null,
} = {}) {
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
    _el.innerHTML = sheetMarkup(feature, lead, action, pull, compose);
    createIcons({ icons: appIcons, root: _el });
    renderCompose(feature, compose);

    const fiche = () => onFiche?.(poiId);
    _openFiche = fiche;
    _el.querySelector('#pv-visited')?.addEventListener('click', () => toggleAction(feature, action, onVisitedChange));
    _el.querySelector('#pv-fiche').addEventListener('click', fiche);
    const speakBtn = _el.querySelector('#pv-speak');
    speakBtn?.addEventListener('click', () => speakText(String(getPoiProp(feature, 'description')).trim(), speakBtn, poiId));
    followPlace(poiId, speakBtn);
    if (pull) {
        // Planche 06a : la poignée « Ouvrir la fiche » ; la photo et le nom aussi.
        // Un clic qui suit un glissement ne compte pas.
        const tap = () => { if (!_drag.afterDrag()) fiche(); };
        _el.querySelector('#pv-close').addEventListener('click', tap);
        _el.querySelector('#pv-photo').addEventListener('click', tap);
        _el.querySelector('.pv-name').addEventListener('click', tap);
        if (firstOpen) bindPull(_el, () => _openFiche?.());
    } else {
        _el.querySelector('#pv-close').addEventListener('click', () => history.back());
    }
    _el.classList.toggle('can-pull', pull);

    // Sans photo publiée : la suite de la règle de la fiche, photo pas encore
    // publiée puis, pour l'admin seul, photo de travail (lecture de l'appareil).
    if (!publishedPhotos(feature).length) hydratePhoto(poiId);

    // Une seule entrée d'historique pour l'aperçu (un autre lieu = son contenu change).
    if (firstOpen && pushLevel) pushMobileLevel('sheet');
}

// ─── L'aperçu qu'on tire (nouvelle carte) ─────────────────────────────────────

let _drag = { afterDrag: () => false };

// Le doigt tire l'aperçu : vers le haut, il grandit ; vers le bas, il glisse.
// Au lâcher, il monte jusqu'en haut et la fiche s'ouvre, il se ferme (le Back,
// que reçoit la carte), ou il reprend sa place.
function bindPull(el, openFiche) {
    let d = null;
    let endedAt = 0;
    _drag = { afterDrag: () => Date.now() - endedAt < CLICK_AFTER_DRAG_MS };

    const room = () => Math.max(0, el.getBoundingClientRect().bottom - TOP_GAP);

    el.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        if (e.target.closest('.pv-actions') || _settleTimer) return;
        const h0 = el.getBoundingClientRect().height;
        d = { id: e.pointerId, y0: e.clientY, h0, max: room(), dy: 0, moved: false, samples: [] };
    });
    el.addEventListener('pointermove', (e) => {
        if (!d || e.pointerId !== d.id) return;
        const dy = d.y0 - e.clientY; // positif vers le haut
        if (!d.moved) {
            if (Math.abs(dy) < DRAG_SLOP) return;
            d.moved = true;
            try { el.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
            el.classList.add('is-dragging');
        }
        d.dy = dy;
        if (dy >= 0) {
            el.style.transform = '';
            el.style.height = `${Math.min(d.max, d.h0 + dy)}px`;
        } else {
            el.style.height = '';
            el.style.transform = `translateY(${-dy}px)`;
        }
        d.samples.push({ y: e.clientY, t: e.timeStamp });
        if (d.samples.length > 5) d.samples.shift();
    });
    const end = (e) => {
        if (!d || e.pointerId !== d.id) return;
        const g = d;
        d = null;
        if (!g.moved) return;
        try { el.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
        el.classList.remove('is-dragging');
        endedAt = Date.now();
        const first = g.samples[0];
        const last = g.samples[g.samples.length - 1];
        const dt = first && last ? last.t - first.t : 0;
        const velocity = dt > 0 ? (first.y - last.y) / dt : 0; // positive vers le haut
        const cancelled = e.type === 'pointercancel';
        if (!cancelled && g.dy > 0 && (velocity > FLING
            || (velocity >= -FLING && g.dy > (g.max - g.h0) * OPEN_SHARE))) {
            settle(el, () => { el.style.height = `${g.max}px`; }, openFiche);
            return;
        }
        if (!cancelled && g.dy < 0 && (velocity < -FLING
            || (velocity <= FLING && -g.dy > g.h0 * CLOSE_SHARE))) {
            settle(el, () => { el.style.transform = 'translateY(100%)'; }, () => history.back());
            return;
        }
        el.style.height = '';
        el.style.transform = '';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
}

// Il finit son mouvement (transition CSS), puis la suite. Rendu à sa place
// ensuite : la fiche le recouvre, ou la carte l'a déjà fermé.
function settle(el, move, next) {
    el.classList.add('is-settling');
    move();
    _settleTimer = setTimeout(() => {
        _settleTimer = null;
        el.classList.remove('is-settling');
        next();
        el.style.height = '';
        el.style.transform = '';
    }, SETTLE_MS);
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

async function toggleAction(feature, action, onVisitedChange) {
    const poiId = getPoiId(feature);
    const field = actionField(action);
    const next = !getPoiProp(feature, field);
    await updatePoiData(poiId, field, next); // `vu` : écrit vuManual + recalcule vu
    // Retour immédiat sur le bouton : pas de fermeture ni de passage au lieu
    // suivant ; le lieu reste sur la carte.
    if (_el && _poiId === poiId) {
        const btn = _el.querySelector('#pv-visited');
        if (btn) {
            btn.classList.toggle('is-done', next);
            btn.setAttribute('aria-pressed', String(next));
            btn.innerHTML = actionInner(action, next);
            createIcons({ icons: appIcons, root: btn });
        }
    }
    if (field === 'vu') onVisitedChange?.(poiId, next);
}

/**
 * Ferme l'aperçu, sans toucher à l'historique (la carte vient de recevoir le Back).
 * @param {{keepVoice?: boolean}} [opts] sa fiche s'ouvre : la lecture continue
 */
export function closePlaceSheet({ keepVoice = false } = {}) {
    if (_el && !keepVoice) followPlace(null);
    revokeObjUrl();
    if (_settleTimer) { clearTimeout(_settleTimer); _settleTimer = null; }
    if (_el && _el.parentNode) _el.parentNode.removeChild(_el);
    _el = null;
    _poiId = null;
    _openFiche = null;
    _drag = { afterDrag: () => false };
    if (_host) _host.classList.remove('has-sheet');
    _host = null;
}
