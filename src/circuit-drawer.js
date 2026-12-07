// circuit-drawer.js — le tiroir des circuits, en bas de la carte d'essai du
// téléphone (mobile-map.js). PR 3 du chantier « carte du téléphone » (plan
// validé par Stefan le 07/12/2026 : « Oui, on part ») ; maquette de Claude
// Design, planches 01 à 03.
//
// Trois hauteurs :
//   - baissé : une bande, « 12 circuits ici » ;
//   - à mi-hauteur (à l'ouverture de la carte) : la liste ;
//   - remonté : « Circuits · 12 ici », le bouton « Carte », le bouton des
//     filtres et leurs puces, puis la liste.
// On change de hauteur en tirant la poignée (ou la ligne du titre), ou en
// touchant la poignée. La liste reprend les cartes de « Mes Circuits »
// (circuit-cards.js), avec ses filtres et son tri (circuit-filters.js).
//
// Le tiroir ne connaît ni la carte ni l'historique : il dessine ce qu'on lui
// donne et dit ce que le doigt demande (onRequestHeight). mobile-map.js décide :
// le tiroir remonté a sa propre entrée d'historique, que le Back referme.

import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';
import { circuitCardHtml, bindCircuitCards } from './circuit-cards.js';

const HEIGHTS = ['low', 'mid', 'high'];
const DRAG_SLOP = 6;      // px : en deçà, c'est un toucher, pas un glissement
const FLING = 0.5;        // px/ms : un geste vif va à la hauteur suivante
const CLICK_AFTER_DRAG_MS = 400; // le clic qui suit un glissement à la souris ne compte pas
const PEEK_FALLBACK = 64; // --drawer-peek-h
const MID_FALLBACK = 0.46; // --drawer-mid-h

/**
 * Hauteur la plus proche au lâcher ; un geste vif va à la suivante dans son sens.
 * @param {{low: number, mid: number, high: number}} px hauteurs en pixels
 * @param {number} h hauteur au lâcher
 * @param {number} velocity px/ms, positive vers le haut
 * @returns {'low'|'mid'|'high'}
 */
export function snapDrawerHeight(px, h, velocity) {
    if (velocity > FLING) return HEIGHTS.find((name) => px[name] > h + 1) || 'high';
    if (velocity < -FLING) return [...HEIGHTS].reverse().find((name) => px[name] < h - 1) || 'low';
    return HEIGHTS.reduce((best, name) => (Math.abs(px[name] - h) < Math.abs(px[best] - h) ? name : best), 'low');
}

/**
 * « 12 circuits ici ».
 * @param {number} n
 * @returns {string}
 */
export function hereLabel(n) {
    if (n === 0) return 'Aucun circuit ici';
    return n === 1 ? '1 circuit ici' : `${n} circuits ici`;
}

/**
 * Monte le tiroir.
 * @param {HTMLElement} host où il se monte (sous l'icône de position)
 * @param {object} opts
 * @param {() => {screen: number, below: number, above: number}} opts.space la
 *   hauteur de l'écran, ce qui est dessous (le dock) et l'espace à garder
 *   au-dessus du tiroir remonté
 * @param {(height: 'low'|'mid'|'high') => void} opts.onRequestHeight
 * @param {(id: string) => void} opts.onOpen un circuit touché
 * @param {() => void} opts.onToggled la coche « fait » a changé
 * @param {() => void} opts.onFilters le bouton des filtres
 * @param {(id: string) => void} opts.onRemoveFilter une puce touchée
 * @param {() => void} opts.onResetFilters « Tout réinitialiser », « Tout afficher »
 */
export function mountCircuitDrawer(host, opts) {
    const el = document.createElement('section');
    el.className = 'mmap-drawer';
    el.setAttribute('aria-label', 'Circuits');
    el.innerHTML = `
        <div class="mmap-dr-grip">
            <button type="button" class="mmap-dr-handle"><span></span></button>
            <div class="mmap-dr-head">
                <h2 class="mmap-dr-title"></h2>
                <i data-lucide="chevron-up" class="mmap-dr-chev"></i>
                <button type="button" class="mmap-dr-map"><i data-lucide="map"></i><span>Carte</span></button>
            </div>
        </div>
        <div class="mmap-dr-tools"></div>
        <div class="mmap-dr-list"></div>
    `;
    host.appendChild(el);
    createIcons({ icons: appIcons, root: el });

    const grip = el.querySelector('.mmap-dr-grip');
    const handle = el.querySelector('.mmap-dr-handle');
    const title = el.querySelector('.mmap-dr-title');
    const mapBtn = el.querySelector('.mmap-dr-map');
    const tools = el.querySelector('.mmap-dr-tools');
    const list = el.querySelector('.mmap-dr-list');

    let height = 'mid';
    let data = { circuits: [], total: 0, hasAny: false, filters: [], emptyHint: '' };
    let listHtml = null;
    let drag = null;
    let dragEndedAt = 0;

    function tokens() {
        const cs = getComputedStyle(el);
        const peek = parseFloat(cs.getPropertyValue('--drawer-peek-h'));
        const mid = parseFloat(cs.getPropertyValue('--drawer-mid-h'));
        return {
            peek: Number.isFinite(peek) ? peek : PEEK_FALLBACK,
            mid: Number.isFinite(mid) ? mid / 100 : MID_FALLBACK,
        };
    }

    function heights() {
        const { screen, below, above } = opts.space();
        const t = tokens();
        const mid = Math.round(screen * t.mid);
        return {
            low: t.peek,
            mid: Math.max(t.peek, mid),
            high: Math.max(t.peek, mid, screen - below - above),
        };
    }

    function heightPx(name) {
        return heights()[name];
    }

    function setHeight(name, { animate = true } = {}) {
        height = name;
        el.dataset.height = name;
        host.dataset.drawer = name; // remonté, l'icône de position attend (CSS)
        if (!animate) el.classList.add('no-anim');
        el.style.height = `${heightPx(name)}px`;
        if (!animate) {
            void el.offsetHeight; // la hauteur se pose sans glisser
            el.classList.remove('no-anim');
        }
        handle.setAttribute('aria-label', name === 'high' ? 'Réduire la liste' : 'Agrandir la liste');
        handle.setAttribute('aria-expanded', String(name === 'high'));
        renderHead();
        renderTools();
        list.hidden = name === 'low';
    }

    function renderHead() {
        const n = data.circuits.length;
        title.innerHTML = height === 'high'
            ? `Circuits<small>${n} ici</small>`
            : escapeHtml(hereLabel(n));
        el.querySelector('.mmap-dr-chev')?.toggleAttribute('hidden', height !== 'low');
        mapBtn.hidden = height !== 'high';
    }

    // Tiroir remonté : le bouton des filtres, une puce par filtre et « Tout
    // réinitialiser », comme la bande de « Mes Circuits » (planche 03).
    function renderTools() {
        tools.hidden = height !== 'high';
        if (tools.hidden) {
            tools.innerHTML = ''; // pas de bouton caché qui resterait actif
            return;
        }
        const chips = data.filters.map(({ id, label }) => (
            `<button type="button" class="mmap-chip" data-remove="${escapeHtml(id)}"`
            + ` aria-label="Retirer le filtre ${escapeHtml(label)}">`
            + `<span>${escapeHtml(label)}</span><i data-lucide="x"></i></button>`
        )).join('');
        tools.innerHTML = '<button type="button" class="mmap-ctl mmap-dr-filters" data-filters'
            + ' aria-label="Filtres des circuits"><i data-lucide="sliders-horizontal"></i></button>'
            + chips
            + (data.filters.length ? '<button type="button" class="mmap-band-clear" data-clear>Tout réinitialiser</button>' : '');
        createIcons({ icons: appIcons, root: tools });
    }

    function renderList() {
        let html;
        if (!data.hasAny) {
            html = '<p class="mmap-dr-empty">Aucun circuit pour cette destination.</p>';
        } else if (data.total === 0) {
            // Les filtres vident tout : la phrase et le bouton de « Mes Circuits ».
            html = `<div class="mmap-dr-empty"><p>${escapeHtml(data.emptyHint)}</p>`
                + '<button type="button" class="mobile-reset-filter-btn" data-reset-all>Tout afficher</button></div>';
        } else if (data.circuits.length === 0) {
            html = '<p class="mmap-dr-empty">Aucun circuit dans cette partie de la carte.</p>';
        } else {
            html = `<div class="mc-list">${data.circuits.map(circuitCardHtml).join('')}</div>`;
        }
        // Même liste : on ne la redessine pas (elle garde où on l'a fait défiler).
        if (html === listHtml) return;
        listHtml = html;
        list.innerHTML = html;
        createIcons({ icons: appIcons, root: list });
        bindCircuitCards(list, { onOpen: opts.onOpen, onToggled: opts.onToggled });
    }

    // ─── Toucher ──────────────────────────────────────────────────────────────

    const afterDrag = () => Date.now() - dragEndedAt < CLICK_AFTER_DRAG_MS;

    handle.addEventListener('click', () => {
        if (afterDrag()) return;
        opts.onRequestHeight(height === 'low' ? 'mid' : height === 'mid' ? 'high' : 'mid');
    });
    // Baissé, toute la bande se touche (planche 02 : son chevron).
    el.querySelector('.mmap-dr-head').addEventListener('click', (e) => {
        if (afterDrag() || height !== 'low' || e.target.closest('button')) return;
        opts.onRequestHeight('mid');
    });
    mapBtn.addEventListener('click', () => {
        if (afterDrag()) return;
        opts.onRequestHeight('mid');
    });
    tools.addEventListener('click', (e) => {
        if (e.target.closest('[data-filters]')) { opts.onFilters(); return; }
        const chip = e.target.closest('[data-remove]');
        if (chip) { opts.onRemoveFilter(chip.dataset.remove); return; }
        if (e.target.closest('[data-clear]')) opts.onResetFilters();
    });
    list.addEventListener('click', (e) => {
        if (e.target.closest('[data-reset-all]')) opts.onResetFilters();
    });

    // ─── Glissement de la poignée ─────────────────────────────────────────────
    // Le tiroir suit le doigt, puis se pose à la hauteur la plus proche (ou la
    // suivante, sur un geste vif). L'écran de la carte garde ses gestes
    // (mobile-map.js, disableClickPropagation) : la carte ne bouge pas dessous.

    grip.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const h0 = el.getBoundingClientRect().height;
        drag = { id: e.pointerId, y0: e.clientY, h0, h: h0, moved: false, samples: [] };
    });
    grip.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dy = drag.y0 - e.clientY; // positif vers le haut
        if (!drag.moved) {
            if (Math.abs(dy) < DRAG_SLOP) return;
            drag.moved = true;
            try { grip.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
            el.classList.add('is-dragging');
        }
        const px = heights();
        const h = Math.min(px.high, Math.max(px.low, drag.h0 + dy));
        el.style.height = `${h}px`;
        drag.h = h;
        drag.samples.push({ y: e.clientY, t: e.timeStamp });
        if (drag.samples.length > 5) drag.samples.shift();
    });
    const endDrag = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        if (!d.moved) return;
        try { grip.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
        el.classList.remove('is-dragging');
        dragEndedAt = Date.now();
        const first = d.samples[0];
        const last = d.samples[d.samples.length - 1];
        const dt = last && first ? last.t - first.t : 0;
        const velocity = dt > 0 ? (first.y - last.y) / dt : 0;
        // La hauteur où le doigt l'a laissé, et non celle que mesure la page :
        // la transition, rendue au tiroir, partirait de la dernière image
        // dessinée (trouvé en vérifiant la PR 3, le 07/12/2026).
        const target = e.type === 'pointercancel'
            ? height
            : snapDrawerHeight(heights(), d.h, velocity);
        if (target === height) setHeight(height);
        else opts.onRequestHeight(target);
    };
    grip.addEventListener('pointerup', endDrag);
    grip.addEventListener('pointercancel', endDrag);

    setHeight('mid', { animate: false });

    return {
        get height() { return height; },
        heightPx,
        setHeight,
        /**
         * @param {object} next
         * @param {object[]} next.circuits les circuits d'ici, triés
         * @param {number} next.total les circuits qui passent les filtres
         * @param {boolean} next.hasAny la destination a des circuits
         * @param {{id: string, label: string}[]} next.filters les filtres actifs
         * @param {string} next.emptyHint la phrase d'une liste vidée par les filtres
         */
        render(next) {
            data = next;
            renderHead();
            renderTools();
            renderList();
        },
        remove() {
            el.remove();
            delete host.dataset.drawer;
        },
    };
}
