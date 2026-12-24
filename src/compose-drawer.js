// compose-drawer.js — le tiroir « Mon circuit » : le circuit qu'on prépare sur
// la carte du téléphone (mobile-map.js).
//
// Chantier « Créer un circuit sur le téléphone », PR 1 (24/12/2026). Maquette de
// Claude Design, planches 1B à 2F ; quatre choix retenus par Stefan le même jour.
//
//   - baissé : « Mon circuit · 3 lieux » et « Circuits », qui rend la liste des
//     circuits ; sans aucun lieu, « Touchez un premier lieu sur la carte » ;
//   - à mi-hauteur et remonté : les étapes. La poignée de droite les déplace ;
//     une étape touchée montre « Monter », « Descendre », « Retirer ». En bas,
//     « Boucler » et « Tracer » (le tracé vient à la PR 2).
//
// Comme les autres tiroirs, il ne connaît ni la carte ni l'historique, ni le
// brouillon : il dessine ce qu'on lui donne et dit ce que le doigt demande.

import L from 'leaflet';
import Sortable from 'sortablejs';
import { trackRenderer } from './map.js';
import { getPatrimonialName, isCategoryInName } from './data.js';
import { getStepCategoryDisplay } from './poi-icons.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getPoiId } from './utils.js';
import { createDrawerSheet } from './drawer-gesture.js';

/**
 * « 1 lieu », « 5 lieux ».
 * @param {number} n
 * @returns {string}
 */
export function placesLabel(n) {
    return `${n} lieu${n > 1 ? 'x' : ''}`;
}

/**
 * « commencé hier », pour un circuit repris à l'ouverture de Heripia.
 * @param {number|null} at
 * @param {Date} [now]
 * @returns {string} '' si la date manque
 */
export function startedLabel(at, now = new Date()) {
    const d = at ? new Date(at) : null;
    if (!d || Number.isNaN(d.getTime())) return '';
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const days = Math.round((day(now) - day(d)) / 86400000);
    if (days <= 0) return "commencé aujourd'hui";
    if (days === 1) return 'commencé hier';
    return `commencé le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`;
}

/**
 * Le circuit qu'on prépare, sur la carte : ses lieux numérotés par-dessus les
 * autres, reliés en pointillé dans l'ordre.
 * @param {L.Map} map
 * @param {(feature: object) => void} onPlace un lieu touché
 */
export function createComposeLayer(map, onPlace) {
    const group = L.layerGroup().addTo(map);
    return {
        draw(steps, loop) {
            group.clearLayers();
            const points = steps.map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
            if (points.length > 1) {
                L.polyline(loop ? [...points, points[0]] : points, {
                    className: 'mmap-cs-link', interactive: false, renderer: trackRenderer(),
                }).addTo(group);
            }
            steps.forEach((feature, i) => {
                L.marker(points[i], {
                    icon: L.divIcon({ className: 'mmap-cs-mk', html: `<span>${i + 1}</span>`, iconSize: [28, 28] }),
                    title: `${i + 1}. ${getPatrimonialName(feature)}`,
                    zIndexOffset: 600 + (steps.length - i),
                }).on('click', () => onPlace(feature)).addTo(group);
            });
        },
        remove() {
            group.remove();
        },
    };
}

/**
 * Monte le tiroir.
 * @param {HTMLElement} host où il se monte (sous l'icône de position)
 * @param {object} opts
 * @param {() => {screen: number, below: number, above: number}} opts.space
 * @param {(height: 'low'|'mid'|'high') => void} opts.onRequestHeight
 * @param {() => void} opts.onCircuits « Circuits »
 * @param {() => void} opts.onQuit la croix (aucun lieu)
 * @param {() => void} opts.onAbandon « Abandonner ce circuit »
 * @param {(from: number, to: number) => void} opts.onMove
 * @param {(id: string) => void} opts.onRemove
 * @param {(on: boolean) => void} opts.onLoop
 */
export function mountComposeDrawer(host, opts) {
    const el = document.createElement('section');
    el.className = 'mmap-drawer mmap-cs';
    el.setAttribute('aria-label', 'Mon circuit');
    el.innerHTML = `
        <div class="mmap-dr-grip">
            <button type="button" class="mmap-dr-handle"><span></span></button>
            <div class="cn-peek">
                <button type="button" class="cn-peek-main"><b></b><small></small></button>
                <button type="button" class="mmap-dr-map cn-pill" data-circuits><i data-lucide="flag"></i><span>Circuits</span></button>
                <button type="button" class="cn-x" aria-label="Ne plus créer de circuit"><i data-lucide="x"></i></button>
            </div>
            <div class="cn-head">
                <h2>Mon circuit<small></small></h2>
                <button type="button" class="mmap-dr-map cn-pill" data-map><i data-lucide="map"></i><span>Carte</span></button>
            </div>
        </div>
        <div class="cn-body">
            <div class="mmap-cs-steps cn-list"></div>
            <div class="mmap-cs-steps cn-after">
                <div class="cartel-step cn-step cn-return"></div>
                <p class="cn-say"></p>
                <div class="cn-drop"><button type="button" class="cn-txt is-quiet" data-abandon>Abandonner ce circuit</button></div>
            </div>
        </div>
        <div class="cn-foot">
            <button type="button" class="cn-sec" data-loop><i data-lucide="repeat"></i>Boucler</button>
            <button type="button" class="mmap-cs-cta" data-trace disabled><i data-lucide="route"></i><span>Tracer</span></button>
        </div>
    `;
    host.appendChild(el);
    createIcons({ icons: appIcons, root: el });

    const $ = (sel) => el.querySelector(sel);
    const list = $('.cn-list');
    let data = { steps: [], loop: false, canLoop: false, resumed: '' };
    let openId = null; // l'étape touchée, qui montre ses trois boutons

    const sheet = createDrawerSheet({
        el, grip: $('.mmap-dr-grip'), handle: $('.mmap-dr-handle'), host,
        space: opts.space,
        onRequestHeight: opts.onRequestHeight,
        labels: { expand: 'Agrandir la liste des étapes', collapse: 'Réduire la liste des étapes' },
        onHeight: (name) => {
            $('.cn-peek').hidden = name !== 'low';
            $('.cn-head').hidden = name === 'low';
            $('[data-map]').hidden = name !== 'high';
            $('.cn-body').hidden = name === 'low';
            $('.cn-foot').hidden = name === 'low';
        },
    });

    // Glisser une étape par sa poignée, comme sur PC (circuit-view.js). La liste
    // défile seule quand le doigt arrive à son bord.
    const sortable = Sortable.create(list, {
        handle: '.cn-grip',
        animation: 180,
        ghostClass: 'cn-gap',
        fallbackClass: 'is-lifted',
        forceFallback: true, // le même geste au doigt et à la souris
        scroll: $('.cn-body'),
        scrollSensitivity: 60,
        bubbleScroll: false,
        onEnd: ({ oldIndex, newIndex }) => {
            if (oldIndex !== newIndex) opts.onMove(oldIndex, newIndex);
        },
    });

    function stepHtml(feature, i) {
        const id = String(getPoiId(feature));
        const cat = getStepCategoryDisplay(feature);
        const open = id === openId;
        const last = data.steps.length - 1;
        return `
            <div class="cartel-step cn-step${open ? ' is-open' : ''}" data-id="${escapeHtml(id)}">
                <button type="button" class="cn-main" aria-expanded="${open}">
                    <span class="cartel-step-num">${i + 1}</span>
                    <span class="cartel-step-body">
                        <span class="cartel-step-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</span>
                        ${isCategoryInName(feature, cat.label) ? '' : `<span class="cartel-step-cat">${escapeHtml(cat.label)}</span>`}
                    </span>
                </button>
                <button type="button" class="cn-grip" aria-label="Déplacer l'étape ${i + 1}"><i data-lucide="grip-vertical"></i></button>
                ${open ? `<div class="cn-acts">
                    <button type="button" class="cn-act" data-act="up"${i === 0 ? ' disabled' : ''}><i data-lucide="arrow-up"></i>Monter</button>
                    <button type="button" class="cn-act" data-act="down"${i === last ? ' disabled' : ''}><i data-lucide="arrow-down"></i>Descendre</button>
                    <button type="button" class="cn-act" data-act="remove"><i data-lucide="trash-2"></i>Retirer</button>
                </div>` : ''}
            </div>`;
    }

    function renderList() {
        const { steps, loop } = data;
        if (!steps.some((f) => String(getPoiId(f)) === openId)) openId = null;
        list.innerHTML = steps.map(stepHtml).join('');
        createIcons({ icons: appIcons, root: list });
        const back = $('.cn-return');
        back.hidden = !loop;
        back.innerHTML = loop ? `<div class="cn-main"><span class="cartel-step-num">1</span><span class="cartel-step-body">
            <span class="cartel-step-name" dir="auto">${escapeHtml(getPatrimonialName(steps[0]))}</span>
            <span class="cartel-step-cat">Retour au départ</span></span></div>` : '';
    }

    function render(next) {
        data = next;
        const { steps, loop, canLoop, resumed } = data;
        const n = steps.length;
        $('.cn-peek-main b').textContent = resumed ? 'Reprendre mon circuit' : 'Mon circuit';
        $('.cn-peek-main small').textContent = n
            ? [placesLabel(n), resumed].filter(Boolean).join(' · ')
            : 'Touchez un premier lieu sur la carte';
        $('[data-circuits]').hidden = n === 0;
        $('.cn-x').hidden = n > 0;
        $('.cn-head h2 small').textContent = placesLabel(n);
        renderList();
        $('.cn-say').textContent = n < 2
            ? 'Ajoutez un deuxième lieu pour pouvoir tracer.'
            : 'Le tracé arrive dans la prochaine version.';
        const loopBtn = $('[data-loop]');
        loopBtn.setAttribute('aria-pressed', String(loop));
        loopBtn.disabled = !loop && !canLoop;
    }

    // ─── Toucher ──────────────────────────────────────────────────────────────

    const tap = (sel, run) => $(sel).addEventListener('click', () => { if (!sheet.afterDrag()) run(); });
    tap('.cn-peek-main', () => opts.onRequestHeight('mid'));
    tap('[data-circuits]', opts.onCircuits);
    tap('.cn-x', opts.onQuit);
    tap('[data-map]', () => opts.onRequestHeight('mid'));
    tap('[data-abandon]', opts.onAbandon);
    tap('[data-loop]', () => opts.onLoop(!data.loop));
    list.addEventListener('click', (e) => {
        const row = e.target.closest('.cn-step');
        if (!row) return;
        const { id } = row.dataset;
        const act = e.target.closest('[data-act]')?.dataset.act;
        const i = data.steps.findIndex((f) => String(getPoiId(f)) === id);
        if (act === 'up') opts.onMove(i, i - 1);
        else if (act === 'down') opts.onMove(i, i + 1);
        else if (act === 'remove') opts.onRemove(id);
        else if (e.target.closest('.cn-main')) {
            openId = openId === id ? null : id;
            renderList();
        }
    });

    sheet.setHeight('low', { animate: false });

    return {
        get height() { return sheet.height; },
        heightPx: sheet.heightPx,
        setHeight: sheet.setHeight,
        /**
         * @param {object} next
         * @param {object[]} next.steps les lieux, dans l'ordre
         * @param {boolean} next.loop
         * @param {boolean} next.canLoop « Boucler » se touche
         * @param {string} next.resumed « commencé hier » ; '' hors d'une reprise
         */
        render,
        /** @param {boolean} on */
        setHidden(on) {
            el.hidden = on;
            if (!on) sheet.setHeight(sheet.height, { animate: false });
        },
        remove() {
            sortable.destroy();
            el.remove();
            delete host.dataset.drawer;
        },
    };
}
