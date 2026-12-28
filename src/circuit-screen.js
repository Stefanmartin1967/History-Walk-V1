// circuit-screen.js — l'écran d'un circuit, sur la carte d'essai du téléphone
// (mobile-map.js). PR 4 du chantier « carte du téléphone » (plan validé par
// Stefan le 07/12/2026 : « Oui, on part ») ; maquette de Claude Design,
// planches 07a à 07c.
//
// Le circuit s'ouvre sur la carte, sans la quitter :
//   - sur la carte, son tracé (liseré blanc), ses lieux numérotés (rond vert
//     pour un lieu visité) et le drapeau de son départ (createCircuitLayer). Sans
//     tracé (copie d'un QR), ses lieux reliés en pointillé ;
//   - en bas, son tiroir (mountCircuitScreen), aux trois hauteurs du tiroir
//     des circuits (drawer-gesture.js) :
//       baissé : le nom et un « Suivre » compact ;
//       à mi-hauteur : « Bou Melel · 9 lieux · 6,9 km · départ à 2,3 km »,
//         le nom, « Officiel », « Suivre ce circuit », les icônes de la page
//         d'aujourd'hui (QR, GPX, fait, cacher, supprimer), puis les étapes ;
//       remonté : la même tête avec le bouton « Carte », puis les photos des
//         étapes (trois, et leur nombre), la description et les étapes.
//   Sous les étapes, pour un visiteur : « Mes notes de cette balade », s'il en
//   a pris en suivant ce circuit (PR B2, walk-notes-ui.js).
//
// Le tiroir ne connaît ni la carte ni l'historique : il dessine le circuit
// qu'on lui donne, fait les actions d'aujourd'hui, et dit ce que le doigt
// demande. mobile-map.js décide du reste.

import L from 'leaflet';
import { trackRenderer } from './map.js';
import { state } from './state.js';
import { getPatrimonialName, isCategoryInName } from './data.js';
import { getStepCategoryDisplay } from './poi-icons.js';
import { createIcons, appIcons } from './lucide-icons.js';
import {
    escapeHtml, getPoiId, getPoiProp, getZoneFromCoords, getRealDistance, getOrthodromicDistance,
} from './utils.js';
import { isCircuitCompleted, isCircuitTested, collectCircuitPhotoUrls } from './circuit.js';
import { circuitHasTrace } from './circuit-lookup.js';
import { stripCircuitSignature } from './circuit-description.js';
import { createDrawerSheet } from './drawer-gesture.js';
import { startFlagMarker } from './circuit-starts.js';
import { generateCircuitQR } from './ui-circuit-editor.js';
import { openDirections } from './directions.js';
import {
    handleCircuitVisitedToggle, setCircuitHidden, performCircuitDeletion, isOfficialCircuitId,
} from './circuit-actions.js';
import { showToast } from './toast.js';
import { showConfirm } from './modal.js';
import { restoreDeletedCircuit } from './circuit-trash-ui.js';
import { notesOfCircuit, noteRowHtml, bindNoteActions } from './walk-notes-ui.js';
import { eventBus } from './events.js';
import { stepNumHtml, stepMarkerIcon } from './step-number.js';

const PHOTO_THUMBS = 3; // vignettes du tiroir remonté (planche 07b)

/**
 * « 6,9 » : les km avec une virgule, comme la maquette et le PC.
 * @param {number} meters
 * @returns {string}
 */
export function formatKm(meters) {
    return (meters / 1000).toFixed(1).replace('.', ',');
}

/**
 * « 350 m », « 2,3 km » : la distance au départ, à vol d'oiseau.
 * @param {number} meters
 * @returns {string}
 */
export function formatStartDistance(meters) {
    if (meters < 1000) return `${Math.max(10, Math.round(meters / 10) * 10)} m`;
    return `${formatKm(meters)} km`;
}

/**
 * La ligne du haut : « Bou Melel · 9 lieux · 6,9 km », avec le D+ quand il est
 * connu. La zone est celle du premier lieu ; la distance, celle du tracé, ou
 * des lieux à vol d'oiseau sans tracé (comme la page d'aujourd'hui).
 * @param {object} circuit
 * @param {object[]} steps les étapes
 * @returns {string}
 */
export function circuitLine(circuit, steps) {
    const first = steps[0]?.geometry?.coordinates;
    const zone = first ? (getZoneFromCoords(first[1], first[0]) || '') : '';
    const meters = circuit?.realTrack?.length ? getRealDistance(circuit) : getOrthodromicDistance(steps);
    const ascend = Number.isFinite(circuit?.ascend) && circuit.ascend > 0 ? circuit.ascend : null;
    const n = steps.length;
    return [zone, `${n}\u00A0lieu${n > 1 ? 'x' : ''}`, `${formatKm(meters)} km`, ascend ? `D+ ${ascend} m` : '']
        .filter(Boolean)
        .join(' · ');
}

/**
 * Le trait du circuit sur la carte : son tracé, ou ses lieux reliés en
 * pointillé quand il n'en a pas (encore).
 * @param {object} circuit
 * @param {object[]} steps
 * @returns {{kind: 'trace'|'link', latlngs: [number, number][]}}
 */
export function circuitPath(circuit, steps) {
    if (Array.isArray(circuit?.realTrack) && circuit.realTrack.length > 1) {
        return { kind: 'trace', latlngs: circuit.realTrack };
    }
    return {
        kind: 'link',
        latlngs: steps
            .map((f) => f?.geometry?.coordinates)
            .filter(Boolean)
            .map((c) => [c[1], c[0]]),
    };
}

// « Officiel », « Officiel · Vérifié », ou rien pour un circuit à soi.
function flagOf(circuit) {
    if (!circuit?.isOfficial) return null;
    return isCircuitTested(circuit.id)
        ? { flag: 'verified', text: 'Officiel · Vérifié' }
        : { flag: 'official', text: 'Officiel' };
}

// ─── SUR LA CARTE ─────────────────────────────────────────────────────────────

/**
 * Le tracé, les lieux numérotés et le drapeau du départ d'un circuit.
 * @param {L.Map} map
 * @param {(index: number) => void} onStep un lieu touché
 * @returns {{ draw: (circuit: object, steps: object[]) => [number, number][],
 *   startAt: (latlng: [number, number]|null) => void, remove: () => void }}
 *   draw rend les points à cadrer ; startAt déplace le drapeau là où la marche
 *   commence (« Commencer ici »), ou le rend au départ du circuit
 */
export function createCircuitLayer(map, onStep) {
    const group = L.layerGroup().addTo(map);
    let start = null;   // le départ du circuit
    let walkFrom = null; // là où la marche a commencé, si c'est ailleurs
    let flag = null;
    function plantFlag() {
        if (flag) group.removeLayer(flag);
        const at = walkFrom || start;
        flag = at ? startFlagMarker(map, at, { onPoint: !!walkFrom }) : null;
        flag?.addTo(group);
    }
    return {
        startAt(latlng) {
            walkFrom = latlng;
            plantFlag();
        },
        draw(circuit, steps) {
            group.clearLayers();
            flag = null;
            const path = circuitPath(circuit, steps);
            if (path.latlngs.length > 1) {
                // Renderer SVG : la carte est en preferCanvas, et un trait
                // dessiné en canvas ignore sa classe CSS (map.js, trackRenderer).
                const line = (className) => L.polyline(path.latlngs, {
                    className, interactive: false, renderer: trackRenderer(),
                }).addTo(group);
                if (path.kind === 'trace') {
                    line('mmap-cs-halo');
                    line('mmap-cs-trace');
                } else {
                    line('mmap-cs-link');
                }
            }
            const points = [...path.latlngs];
            steps.forEach((feature, i) => {
                const c = feature?.geometry?.coordinates;
                if (!c) return;
                const marker = L.marker([c[1], c[0]], {
                    icon: stepMarkerIcon(i + 1, !!getPoiProp(feature, 'vu')),
                    title: getPatrimonialName(feature),
                    // Une boucle repasse par son départ : le 1 reste dessus.
                    zIndexOffset: (steps.length - i) * 10,
                });
                marker.on('click', () => onStep(i));
                marker.addTo(group);
                points.push([c[1], c[0]]);
            });
            const first = steps[0]?.geometry?.coordinates;
            start = first ? [first[1], first[0]] : path.latlngs[0];
            plantFlag();
            return points;
        },
        remove() {
            group.remove();
        },
    };
}

// ─── LE TIROIR ────────────────────────────────────────────────────────────────

/**
 * Monte le tiroir d'un circuit.
 * @param {HTMLElement} host où il se monte (sous l'icône de position)
 * @param {object} opts
 * @param {() => {screen: number, below: number, above: number}} opts.space
 * @param {(height: 'low'|'mid'|'high') => void} opts.onRequestHeight
 * @param {() => void} opts.onFollow « Suivre ce circuit »
 * @param {() => void} opts.onEdit « Modifier », pour un circuit à soi
 * @param {(index: number) => void} opts.onStep une étape touchée
 * @param {() => void} opts.onChanged fait ou caché : la liste des circuits suit
 * @param {() => void} opts.onDeleted le circuit est supprimé
 * @param {(note: object) => void} [opts.onSeeNote] « Voir sur la carte » d'une note de balade
 */
export function mountCircuitScreen(host, opts) {
    const el = document.createElement('section');
    el.className = 'mmap-drawer mmap-cs';
    el.setAttribute('aria-label', 'Circuit');
    el.innerHTML = `
        <div class="mmap-dr-grip">
            <button type="button" class="mmap-dr-handle"><span></span></button>
            <div class="mmap-cs-peek">
                <h2 class="mmap-cs-peek-name" dir="auto"></h2>
                <button type="button" class="mmap-cs-cta is-sm" data-follow><i data-lucide="navigation"></i><span>Suivre</span></button>
            </div>
            <div class="mmap-cs-head">
                <div class="mmap-cs-line-row">
                    <p class="mmap-cs-line"><span class="mmap-cs-facts"></span><span class="mmap-cs-start"></span></p>
                    <button type="button" class="mmap-dr-map"><i data-lucide="map"></i><span>Carte</span></button>
                </div>
                <h2 class="mmap-cs-name" dir="auto"></h2>
                <span class="cc-flag"><span class="dot"></span><span class="mmap-cs-flag-txt"></span></span>
                <div class="mmap-cs-main">
                    <button type="button" class="mmap-cs-cta" data-follow><i data-lucide="navigation"></i><span>Suivre ce circuit</span></button>
                    <button type="button" class="cn-sec" data-edit><i data-lucide="pencil"></i>Modifier</button>
                </div>
                <div class="no-trace mmap-cs-notrace">
                    <i data-lucide="info"></i>
                    <span>Pas de trace GPS pour ce circuit — le suivi en marchant n'est pas disponible.</span>
                </div>
            </div>
        </div>
        <div class="mmap-cs-body">
            <div class="cc-actions mmap-cs-acts"></div>
            <div class="mmap-cs-photos"></div>
            <p class="mmap-cs-desc"></p>
            <div class="mmap-cs-steps"></div>
            <section class="mmap-cs-notes" hidden></section>
        </div>
    `;
    host.appendChild(el);
    createIcons({ icons: appIcons, root: el });

    const $ = (sel) => el.querySelector(sel);
    const grip = $('.mmap-dr-grip');
    const handle = $('.mmap-dr-handle');
    const peek = $('.mmap-cs-peek');
    const head = $('.mmap-cs-head');
    const body = $('.mmap-cs-body');
    const mapBtn = $('.mmap-dr-map');
    const acts = $('.mmap-cs-acts');
    const photosEl = $('.mmap-cs-photos');
    const descEl = $('.mmap-cs-desc');
    const stepsEl = $('.mmap-cs-steps');
    const notesEl = $('.mmap-cs-notes');

    let circuit = null;
    let steps = [];
    let photos = { urls: [], revoke: () => {} };
    let photoSeq = 0;
    let removed = false;
    let notes = [];
    let noteSeq = 0;

    const sheet = createDrawerSheet({
        el, grip, handle, host,
        space: opts.space,
        onRequestHeight: opts.onRequestHeight,
        labels: { expand: 'Agrandir la fiche du circuit', collapse: 'Réduire la fiche du circuit' },
        onHeight: () => showForHeight(),
    });
    const afterDrag = sheet.afterDrag;

    // Ce qui se voit à chaque hauteur (planches 07a à 07c).
    function showForHeight() {
        const height = sheet.height;
        peek.hidden = height !== 'low';
        head.hidden = height === 'low';
        body.hidden = height === 'low';
        mapBtn.hidden = height !== 'high';
        photosEl.hidden = height !== 'high' || photos.urls.length === 0;
        descEl.hidden = height !== 'high' || !descEl.textContent;
    }

    function renderHead() {
        const name = circuit.name || 'Circuit';
        $('.mmap-cs-peek-name').textContent = name;
        $('.mmap-cs-name').textContent = name;
        $('.mmap-cs-facts').textContent = circuitLine(circuit, steps);
        const flag = flagOf(circuit);
        const flagEl = $('.cc-flag');
        flagEl.hidden = !flag;
        if (flag) {
            flagEl.dataset.flag = flag.flag;
            $('.mmap-cs-flag-txt').textContent = flag.text;
        }
        const canFollow = circuitHasTrace(circuit);
        el.querySelectorAll('[data-follow]').forEach((b) => { b.hidden = !canFollow; });
        $('.mmap-cs-notrace').hidden = canFollow;
        $('[data-edit]').hidden = isOfficialCircuitId(circuit.id);
        $('.mmap-cs-main').hidden = !canFollow && isOfficialCircuitId(circuit.id);
        descEl.textContent = stripCircuitSignature(circuit.description) || '';
    }

    // Les icônes de l'ancienne page d'un circuit : QR, GPX (les officiels ont
    // un fichier), fait, cacher, et supprimer pour un circuit à soi. En tête,
    // l'itinéraire en voiture vers le départ (essai du 18/12/2026).
    function renderActions() {
        const done = isCircuitCompleted(circuit);
        const hidden = (state.hiddenCircuitIds || []).includes(String(circuit.id));
        const gpxFile = state.officialCircuits?.find((c) => c.id === circuit.id)?.file;
        const doneLabel = done ? 'Marquer comme non fait' : 'Marquer comme fait';
        const hideLabel = hidden ? 'Réafficher ce circuit' : 'Cacher ce circuit';
        const route = startPoint() ? '<button type="button" class="cc-act" data-act="route" aria-label="Itinéraire vers le départ" title="Itinéraire vers le départ"><i data-lucide="car"></i></button>' : '';
        acts.innerHTML = `
            ${route}
            <button type="button" class="cc-act" data-act="share" aria-label="Partager le circuit" title="Partager le circuit"><i data-lucide="qr-code"></i></button>
            ${gpxFile
                ? `<a class="cc-act" href="./circuits/${escapeHtml(gpxFile)}" download aria-label="Télécharger GPX" title="Télécharger GPX"><i data-lucide="download"></i></a>`
                : '<button type="button" class="cc-act" disabled aria-label="GPX non disponible" title="GPX non disponible pour les circuits perso"><i data-lucide="download"></i></button>'}
            <button type="button" class="cc-act${done ? ' is-done' : ''}" data-act="done" aria-label="${doneLabel}" title="${doneLabel}"><i data-lucide="${done ? 'check-circle' : 'circle'}"></i></button>
            <button type="button" class="cc-act${hidden ? ' is-hidden-circuit' : ''}" data-act="hide" aria-label="${hideLabel}" title="${hideLabel}"><i data-lucide="${hidden ? 'eye' : 'eye-off'}"></i></button>
            ${isOfficialCircuitId(circuit.id) ? '' : '<button type="button" class="cc-act is-delete" data-act="delete" aria-label="Supprimer ce circuit" title="Supprimer ce circuit"><i data-lucide="trash-2"></i></button>'}
        `;
        createIcons({ icons: appIcons, root: acts });
    }

    // Les étapes : les mini-cartels de la page d'aujourd'hui.
    function renderSteps() {
        stepsEl.innerHTML = steps.map((feature, i) => {
            const cat = getStepCategoryDisplay(feature);
            const visited = !!getPoiProp(feature, 'vu');
            const showCat = !isCategoryInName(feature, cat.label);
            return `
                <button type="button" class="cartel-step${visited ? ' is-done' : ''}" data-step="${i}">
                    ${stepNumHtml(i + 1, visited)}
                    <span class="cartel-step-body">
                        <span class="cartel-step-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</span>
                        ${showCat ? `<span class="cartel-step-cat">${escapeHtml(cat.label)}</span>` : ''}
                    </span>
                    <span class="cartel-step-chev"><i data-lucide="chevron-right"></i></span>
                </button>`;
        }).join('');
        createIcons({ icons: appIcons, root: stepsEl });
    }

    // « Mes notes de cette balade » (visiteurs) : rien s'il n'y en a pas.
    async function loadNotes() {
        const seq = ++noteSeq;
        const id = circuit?.id;
        const found = await notesOfCircuit(id).catch(() => []);
        if (removed || seq !== noteSeq || circuit?.id !== id) return;
        notes = found;
        notesEl.hidden = notes.length === 0;
        notesEl.innerHTML = notes.length ? `
            <h3 class="wnl-group-title">Mes notes de cette balade · ${notes.length}</h3>
            <ul class="wnl-notes">${notes.map(n => noteRowHtml(n, { withDay: true })).join('')}</ul>` : '';
        createIcons({ icons: appIcons, root: notesEl });
    }

    // Les photos des étapes, celles de la galerie du circuit : trois vignettes
    // (2:1:1) et leur nombre ; rien sans photo (planche 07b).
    async function loadPhotos() {
        const seq = ++photoSeq;
        const ids = steps.map(getPoiId).join(',');
        const found = await collectCircuitPhotoUrls(steps);
        if (removed || seq !== photoSeq || ids !== steps.map(getPoiId).join(',')) {
            found.revoke();
            return;
        }
        photos.revoke();
        photos = found;
        renderPhotos();
    }

    function renderPhotos() {
        const { urls } = photos;
        const shown = urls.slice(0, PHOTO_THUMBS);
        photosEl.innerHTML = shown.map((url, i) => (
            `<button type="button" class="mmap-cs-ph" data-photo="${i}" aria-label="Voir les photos du circuit">`
            + `<img src="${escapeHtml(url)}" alt="" loading="lazy">`
            + (i === shown.length - 1 ? `<span class="mmap-cs-ph-count"><i data-lucide="image"></i>${urls.length}</span>` : '')
            + '</button>'
        )).join('');
        createIcons({ icons: appIcons, root: photosEl });
        showForHeight();
    }

    async function openPhotos(index) {
        if (!photos.urls.length) return;
        const { openPhotoViewer } = await import('./ui-photo-viewer.js');
        openPhotoViewer(photos.urls, index);
    }

    // ─── Toucher ──────────────────────────────────────────────────────────────

    el.querySelectorAll('[data-follow]').forEach((b) => b.addEventListener('click', () => {
        if (!afterDrag()) opts.onFollow();
    }));
    $('[data-edit]').addEventListener('click', () => { if (!afterDrag()) opts.onEdit(); });
    // Baissé, la bande se touche : le tiroir remonte à mi-hauteur.
    peek.addEventListener('click', (e) => {
        if (afterDrag() || e.target.closest('button')) return;
        opts.onRequestHeight('mid');
    });
    mapBtn.addEventListener('click', () => {
        if (!afterDrag()) opts.onRequestHeight('mid');
    });
    stepsEl.addEventListener('click', (e) => {
        const step = e.target.closest('[data-step]');
        if (step) opts.onStep(Number(step.dataset.step));
    });
    bindNoteActions(notesEl, {
        notes: () => notes,
        onSee: (note) => opts.onSeeNote?.(note),
        afterDelete: (done) => { if (done) void loadNotes(); },
    });
    // Une note prise ou arrivée d'un autre appareil (synchro Google).
    const onNotesChanged = () => { if (circuit) void loadNotes(); };
    eventBus.on('walknotes:changed', onNotesChanged);
    photosEl.addEventListener('click', (e) => {
        const ph = e.target.closest('[data-photo]');
        if (ph) openPhotos(Number(ph.dataset.photo));
    });
    acts.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-act]');
        if (!btn || btn.disabled) return;
        const act = btn.dataset.act;
        if (act === 'route') openDirections(startPoint(), circuit.name || '');
        else if (act === 'share') generateCircuitQR();
        else if (act === 'done') toggleDone();
        else if (act === 'hide') toggleHidden();
        else if (act === 'delete') deleteCircuit();
    });

    // Le départ : le début du tracé (là où le suivi mène), sinon le 1er lieu.
    function startPoint() {
        const t = circuit?.realTrack;
        if (Array.isArray(t) && t.length >= 2 && Number.isFinite(t[0]?.[0])) return [t[0][0], t[0][1]];
        const c = steps[0]?.geometry?.coordinates;
        return c ? [c[1], c[0]] : null;
    }

    async function toggleDone() {
        const result = await handleCircuitVisitedToggle(circuit.id, isCircuitCompleted(circuit));
        if (result?.success !== false) opts.onChanged();
    }

    async function toggleHidden() {
        const c = circuit;
        const wasHidden = (state.hiddenCircuitIds || []).includes(String(c.id));
        await setCircuitHidden(c.id, !wasHidden);
        if (wasHidden) {
            showToast('Circuit réaffiché dans la liste.', 'success', 2500);
        } else {
            showToast(`« ${c.name} » caché de la liste.`, 'success', 5000, {
                label: 'Annuler',
                onClick: async () => { await setCircuitHidden(c.id, false); opts.onChanged(); },
            });
        }
        opts.onChanged();
    }

    // Écran 72 de la page d'aujourd'hui : confirmation, puis la carte. Le
    // téléphone n'a pas la Corbeille : « Annuler », dans le message (24/12/2026).
    async function deleteCircuit() {
        const c = circuit;
        const ok = await showConfirm(
            'Supprimer le circuit',
            escapeHtml(`« ${c.name} » disparaîtra de vos circuits.`),
            'Supprimer', 'Annuler', true,
        );
        if (!ok) return;
        const result = await performCircuitDeletion(c.id);
        if (!result.success) {
            showToast(result.message, 'error');
            return;
        }
        if (!c.isOfficial) {
            showToast('Circuit supprimé.', 'success', 6000, {
                label: 'Annuler',
                onClick: async () => {
                    await restoreDeletedCircuit(c.id);
                    eventBus.emit('circuit:list-updated');
                },
            });
        }
        opts.onDeleted();
    }

    sheet.setHeight('mid', { animate: false });

    return {
        get height() { return sheet.height; },
        heightPx: sheet.heightPx,
        setHeight: sheet.setHeight,
        /**
         * Dessine le circuit ; ses photos se lisent quand ses étapes changent.
         * @param {object} next le circuit
         * @param {object[]} nextSteps ses étapes
         */
        render(next, nextSteps) {
            const changed = !circuit || circuit.id !== next.id
                || steps.map(getPoiId).join(',') !== nextSteps.map(getPoiId).join(',');
            circuit = next;
            steps = nextSteps;
            renderHead();
            renderActions();
            renderSteps();
            if (changed) void loadNotes();
            if (changed) {
                photos.revoke();
                photos = { urls: [], revoke: () => {} };
                renderPhotos();
                loadPhotos();
            }
            showForHeight();
        },
        /**
         * « départ à 2,3 km », au bout de la ligne du haut : rien ne bouge
         * quand elle arrive (règle du 05/12/2026).
         * @param {string} text '' pour rien
         */
        setStart(text) {
            $('.mmap-cs-start').innerHTML = text ? ` · <b>départ à ${escapeHtml(text)}</b>` : '';
        },
        remove() {
            removed = true;
            eventBus.off('walknotes:changed', onNotesChanged);
            photos.revoke();
            el.remove();
            delete host.dataset.drawer;
        },
    };
}
