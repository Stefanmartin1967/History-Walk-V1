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
// touchant la poignée (drawer-gesture.js, partagé avec l'écran d'un circuit
// depuis la PR 4). La liste reprend les cartes de « Mes Circuits »
// (circuit-cards.js), avec ses filtres et son tri (circuit-filters.js).
//
// Le tiroir ne connaît ni la carte ni l'historique : il dessine ce qu'on lui
// donne et dit ce que le doigt demande (onRequestHeight). mobile-map.js décide :
// le tiroir remonté a sa propre entrée d'historique, que le Back referme.

import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';
import { circuitCardHtml, bindCircuitCards } from './circuit-cards.js';
import { createDrawerSheet } from './drawer-gesture.js';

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
 * @param {() => void} [opts.onMine] « Créer un circuit », ou « Mon circuit »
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
                <button type="button" class="mmap-dr-map cn-pill mmap-dr-mine" hidden><i data-lucide="route"></i><span></span></button>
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
    const mapBtn = el.querySelector('.mmap-dr-map:not(.mmap-dr-mine)');
    const mineBtn = el.querySelector('.mmap-dr-mine');
    const tools = el.querySelector('.mmap-dr-tools');
    const list = el.querySelector('.mmap-dr-list');

    let data = { circuits: [], total: 0, hasAny: false, filters: [], emptyHint: '' };
    let listHtml = null;
    let mineLabel = ''; // '' : pas de bouton

    const sheet = createDrawerSheet({
        el, grip, handle, host,
        space: opts.space,
        onRequestHeight: opts.onRequestHeight,
        labels: { expand: 'Agrandir la liste', collapse: 'Réduire la liste' },
        onHeight: (name) => {
            renderHead();
            renderTools();
            list.hidden = name === 'low';
        },
    });
    const afterDrag = sheet.afterDrag;

    function renderHead() {
        const height = sheet.height;
        const n = data.circuits.length;
        title.innerHTML = height === 'high'
            ? `Circuits<small>${n} ici</small>`
            : escapeHtml(hereLabel(n));
        el.querySelector('.mmap-dr-chev')?.toggleAttribute('hidden', height !== 'low' || !!mineLabel);
        mapBtn.hidden = height !== 'high';
        // Remonté, « Carte » prend cette place.
        mineBtn.hidden = height === 'high' || !mineLabel;
        mineBtn.querySelector('span').textContent = mineLabel;
    }

    // Tiroir remonté : le bouton des filtres, une puce par filtre et « Tout
    // réinitialiser », comme la bande de « Mes Circuits » (planche 03).
    function renderTools() {
        tools.hidden = sheet.height !== 'high';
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

    // Baissé, toute la bande se touche (planche 02 : son chevron).
    el.querySelector('.mmap-dr-head').addEventListener('click', (e) => {
        if (afterDrag() || sheet.height !== 'low' || e.target.closest('button')) return;
        opts.onRequestHeight('mid');
    });
    mapBtn.addEventListener('click', () => {
        if (afterDrag()) return;
        opts.onRequestHeight('mid');
    });
    mineBtn.addEventListener('click', () => {
        if (!afterDrag()) opts.onMine?.();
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

    sheet.setHeight('mid', { animate: false });

    return {
        get height() { return sheet.height; },
        heightPx: sheet.heightPx,
        setHeight: sheet.setHeight,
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
        /**
         * Le bouton du circuit qu'on prépare (24/12/2026).
         * @param {string} label « Créer un circuit », « Mon circuit », ou '' : aucun
         */
        setMine(label) {
            mineLabel = label;
            renderHead();
        },
        /**
         * L'écran d'un circuit prend sa place (PR 4) : caché, il garde sa
         * liste et où on l'a fait défiler ; rendu, il reprend sa hauteur.
         * @param {boolean} on
         */
        setHidden(on) {
            el.hidden = on;
            if (!on) sheet.setHeight(sheet.height, { animate: false });
        },
        remove() {
            el.remove();
            delete host.dataset.drawer;
        },
    };
}
