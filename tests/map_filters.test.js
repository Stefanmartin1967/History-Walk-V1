// @vitest-environment jsdom

// map-filters.js — la fenêtre « Filtres » de la nouvelle carte du téléphone
// (PR 7 du chantier « carte du téléphone », plan validé le 07/12/2026). Son
// ouverture depuis le dock et le tiroir, et le Back : mobile_map.test.js.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const g = vi.hoisted(() => ({
    state: { activeFilters: {}, isAdmin: false },
    listeners: {},
    zones: null,
    groups: [],
    counts: {},
    fiche: [],
    placeFilters: [],
    circuitFilters: [],
    circuitsChange: null, // l'onChange donné au contenu des circuits monté
    applyFilters: null,
    resetAll: null,
    resetCircuitFilters: null,
    mount: null,
    unmount: null,
    refreshCircuits: null,
}));

vi.mock('../src/state.js', () => ({
    state: g.state,
    setActiveFilters: (f) => { g.state.activeFilters = f; },
}));
vi.mock('../src/events.js', () => ({
    eventBus: {
        on: (evt, fn) => { g.listeners[evt] = fn; },
        off: (evt, fn) => { if (g.listeners[evt] === fn) delete g.listeners[evt]; },
    },
}));
vi.mock('../src/data.js', () => ({ applyFilters: (...a) => g.applyFilters(...a) }));
vi.mock('../src/circuit-actions.js', () => ({ getZonesData: () => g.zones }));
vi.mock('../src/filter-panel.js', () => ({
    getActiveFilters: () => g.placeFilters,
    getCategoryCounts: () => g.counts,
    getCategoryGroups: () => g.groups,
    getFicheFilterRows: () => g.fiche,
    resetAll: (...a) => g.resetAll(...a),
    VISIT_OPTIONS: [
        { value: 'all', label: 'Tous' },
        { value: 'hide', label: 'Masquer' },
        { value: 'only', label: 'Afficher' },
    ],
    A_VOIR_ONLY_LABEL: 'Afficher uniquement les lieux à voir',
}));
vi.mock('../src/circuit-filters.js', () => ({
    getActiveCircuitFilters: () => g.circuitFilters,
    resetCircuitFilters: (...a) => g.resetCircuitFilters(...a),
    mountCircuitFilters: (el, opts) => { g.circuitsChange = opts.onChange; g.mount(el, opts); },
    unmountCircuitFilters: (...a) => g.unmount(...a),
    refreshCircuitFiltersSheet: (...a) => g.refreshCircuits(...a),
}));
vi.mock('../src/poi-icons.js', () => ({ getIconHtml: (c) => `<svg data-cat-icon="${c}"></svg>` }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));

import { openMapFilters, closeMapFilters, isMapFiltersOpen } from '../src/map-filters.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const text = (el) => el.textContent.replace(/\s+/g, ' ').trim();
// Le nom et le nombre d'une ligne, séparés.
const row = (el, name, n) => [el.querySelector(name).textContent.trim(), el.querySelector(n)?.textContent];
// Les groupes dépliés le restent d'une ouverture à l'autre : on fixe celui qu'on veut.
function setOpen(group, on) {
    const btn = document.querySelector(`[data-expand="${group}"]`);
    if ((btn.getAttribute('aria-expanded') === 'true') !== on) btn.click();
}

let opts;
function open(extra = {}) {
    opts = {
        placesCount: vi.fn(() => 312),
        circuitsCount: vi.fn(() => 12),
        onCircuitsChange: vi.fn(),
        onRequestClose: vi.fn(),
        ...extra,
    };
    openMapFilters(opts);
}

Element.prototype.scrollIntoView = vi.fn(); // absent de jsdom

beforeEach(() => {
    document.body.innerHTML = '';
    g.state.activeFilters = {};
    g.state.isAdmin = false;
    g.listeners = {};
    g.zones = { totalVisible: 312, zoneCounts: { Midoun: 40, 'Houmt Souk': 90 }, sortedZones: ['Houmt Souk', 'Midoun'] };
    g.groups = [
        { group: 'Lieux de culte', cats: ['Mosquée', 'Église', 'Synagogue'] },
        { group: 'Manger & boire', cats: ['Café'] },
    ];
    g.counts = { 'Mosquée': 54, 'Église': 2, 'Synagogue': 1, 'Café': 9 };
    g.fiche = [{ key: 'verified', label: 'Lieux vérifiés' }, { key: 'photo', label: 'Lieux avec photo' }];
    g.placeFilters = [];
    g.circuitFilters = [];
    g.circuitsChange = null;
    g.applyFilters = vi.fn(() => g.listeners['data:filtered']?.());
    g.resetAll = vi.fn();
    g.resetCircuitFilters = vi.fn();
    g.mount = vi.fn();
    g.unmount = vi.fn();
    g.refreshCircuits = vi.fn();
});

afterEach(() => {
    closeMapFilters();
    vi.useRealTimers();
});

describe('la fenêtre et ses deux onglets', () => {
    it('depuis le dock : l\'onglet Lieux ; « Voir 312 lieux »', () => {
        open();
        expect(isMapFiltersOpen()).toBe(true);
        expect(text($('#mf-title'))).toBe('Filtres');
        expect($$('[data-tab]').map(text)).toEqual(['Lieux', 'Circuits']);
        expect($('[data-tab="places"]').getAttribute('aria-selected')).toBe('true');
        expect($('[data-body="places"]').hidden).toBe(false);
        expect($('[data-body="circuits"]').hidden).toBe(true);
        expect(text($('[data-apply]'))).toBe('Voir 312 lieux');
    });

    it('depuis le tiroir : l\'onglet Circuits, avec le contenu de « Mes Circuits »', () => {
        open({ tab: 'circuits' });
        expect($('[data-body="circuits"]').hidden).toBe(false);
        expect(g.mount).toHaveBeenCalledWith($('[data-body="circuits"]'), expect.any(Object));
        expect(text($('[data-apply]'))).toBe('Voir 12 circuits');
    });

    it('un onglet touché : son contenu, son « Voir … »', () => {
        open();
        $('[data-tab="circuits"]').click();
        expect($('[data-body="places"]').hidden).toBe(true);
        expect(text($('[data-apply]'))).toBe('Voir 12 circuits');
        $('[data-tab="places"]').click();
        expect(text($('[data-apply]'))).toBe('Voir 312 lieux');
    });

    it('un seul lieu, un seul circuit : sans pluriel', () => {
        open({ placesCount: () => 1, circuitsCount: () => 1 });
        expect(text($('[data-apply]'))).toBe('Voir 1 lieu');
        $('[data-tab="circuits"]').click();
        expect(text($('[data-apply]'))).toBe('Voir 1 circuit');
    });

    it('les nombres des onglets : leurs filtres actifs ; « Tout réinitialiser » grisé sans filtre', () => {
        g.circuitFilters = [{ id: 'official', label: 'Officiels' }];
        open();
        expect($('[data-tab="places"] .mf-tab-n').hidden).toBe(true);
        expect($('[data-tab="circuits"] .mf-tab-n').textContent).toBe('1');
        expect($('[data-reset]').disabled).toBe(true);
        $('[data-tab="circuits"]').click();
        expect($('[data-reset]').disabled).toBe(false);
    });

    it('la croix, le fond, « Voir … » et Échap demandent la fermeture', () => {
        open();
        $('[data-close]').click();
        $('.mf-scrim').click();
        $('[data-apply]').click();
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
        expect(opts.onRequestClose).toHaveBeenCalledTimes(4);
        $('[data-body="places"]').click(); // l'intérieur ne ferme pas
        expect(opts.onRequestClose).toHaveBeenCalledTimes(4);
    });

    it('fermée : démontée, plus à l\'écoute des filtres', () => {
        vi.useFakeTimers();
        open();
        closeMapFilters();
        expect(isMapFiltersOpen()).toBe(false);
        expect(g.unmount).toHaveBeenCalledTimes(1);
        expect(g.listeners['data:filtered']).toBeUndefined();
        vi.advanceTimersByTime(300);
        expect($('.mf-scrim')).toBeNull();
    });
});

describe('l\'onglet Lieux : les filtres du PC', () => {
    it('au moins dix zones : un champ pour taper ; Entrée prend la première', () => {
        const names = ['Andenne', 'Beaumont', 'Charleroi', 'Courcelles', 'Dinant', 'Farciennes', 'Fleurus', 'Namur', 'Thuin', 'Walcourt'];
        g.zones = { totalVisible: 100, zoneCounts: Object.fromEntries(names.map((n) => [n, 10])), sortedZones: names };
        open();
        $('[data-zones]').click();
        const field = $('[data-body="places"] .mf-zone-field');
        const type = (v) => { field.value = v; field.dispatchEvent(new Event('input', { bubbles: true })); };
        type('zzz');
        expect($('.mf-zone-none')).not.toBeNull();
        type('farc');
        expect($$('[data-body="places"] [data-zone]').map((el) => el.dataset.zone)).toEqual(['Farciennes']);
        g.state.activeFilters = { zoneAround: { zone: 'Dinant', km: 3 } };
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        expect(g.state.activeFilters).toMatchObject({ zone: 'Farciennes', zoneAround: null });
        expect($('.mf-zone-field')).toBeNull(); // repliée sur son choix
    });

    it('peu de zones : pas de champ', () => {
        open();
        $('[data-zones]').click();
        expect($('.mf-zone-field')).toBeNull();
    });

    it('la zone, repliée comme sur PC : touchée, « Toutes les zones » puis chacune, avec ses lieux', () => {
        open();
        expect($('[data-zones]').textContent.trim()).toBe('Toutes les zones');
        expect($$('[data-body="places"] [data-zone]')).toHaveLength(0);
        $('[data-zones]').click();
        expect($('[data-zones]').getAttribute('aria-expanded')).toBe('true');
        const items = $$('[data-body="places"] [data-zone]');
        expect(items.map((el) => row(el, '.ms-zone-label', '.ms-zone-count'))).toEqual([
            ['Toutes les zones', '312'], ['Houmt Souk', '90'], ['Midoun', '40'],
        ]);
        expect(items[0].classList.contains('is-on')).toBe(true);
        items[2].click();
        expect(g.state.activeFilters.zone).toBe('Midoun');
        expect(g.applyFilters).toHaveBeenCalledTimes(1);
        expect($('[data-zones]').textContent.trim()).toBe('Midoun'); // repliée sur son choix
        expect($('[data-zones]').classList.contains('is-on')).toBe(true);
        $('[data-zones]').click();
        expect($('[data-zone="Midoun"]').classList.contains('is-on')).toBe(true);
        $('[data-zone=""]').click();
        expect(g.state.activeFilters.zone).toBeNull();
    });

    it('le type de lieu : les groupes repliés, leur nombre de catégories', () => {
        open();
        setOpen('Lieux de culte', false);
        const groups = $$('.mf-group');
        expect(groups.map((el) => row(el, '.mf-group-name', '.mf-group-n'))).toEqual([['Lieux de culte', '3'], ['Manger & boire', '1']]);
        expect(groups[0].querySelector('.mf-group-cats').hidden).toBe(true);
    });

    it('un groupe déplié : ses catégories, leur icône et leurs lieux ; il le reste', () => {
        open();
        setOpen('Lieux de culte', true);
        const cats = $$('.mf-group.is-open .mf-cat');
        expect(cats.map((el) => row(el, '.lab-main', '.mf-cat-n'))).toEqual([['Mosquée', '54'], ['Église', '2'], ['Synagogue', '1']]);
        expect(cats[0].querySelector('[data-cat-icon="Mosquée"]')).not.toBeNull();
        closeMapFilters();
        open();
        expect($('[data-expand="Lieux de culte"]').getAttribute('aria-expanded')).toBe('true');
    });

    it('une catégorie cochée, puis décochée ; replié, le groupe dit « 1/3 »', () => {
        open();
        setOpen('Lieux de culte', true);
        $('[data-cat="Église"]').click();
        expect(g.state.activeFilters.categories).toEqual(['Église']);
        expect($('[data-cat="Église"]').classList.contains('is-on')).toBe(true);
        expect($('[data-group="Lieux de culte"]').classList.contains('is-mixed')).toBe(true);
        setOpen('Lieux de culte', false);
        expect($('[data-expand="Lieux de culte"] .mf-group-n').textContent).toBe('1/3');
        setOpen('Lieux de culte', true);
        $('[data-cat="Église"]').click();
        expect(g.state.activeFilters.categories).toEqual([]);
    });

    it('la case d\'un groupe : tout le groupe, puis plus rien ; les autres restent', () => {
        g.state.activeFilters = { categories: ['Café', 'Mosquée'] };
        open();
        $('[data-group="Lieux de culte"]').click();
        expect(g.state.activeFilters.categories).toEqual(['Café', 'Mosquée', 'Église', 'Synagogue']);
        expect($('[data-group="Lieux de culte"]').classList.contains('is-on')).toBe(true);
        expect($('[data-group="Lieux de culte"]').getAttribute('aria-label')).toBe('Tout décocher — Lieux de culte');
        $('[data-group="Lieux de culte"]').click();
        expect(g.state.activeFilters.categories).toEqual(['Café']);
    });

    it('Mon parcours : visités et planifiés en trois états ; « uniquement les lieux à voir »', () => {
        open();
        const rows = $$('[data-body="places"] .mf-seg-row');
        expect(rows.slice(0, 2).map((r) => text(r.querySelector('.mf-seg-label')))).toEqual(['Lieux visités', 'Lieux planifiés']);
        expect([...rows[0].querySelectorAll('button')].map(text)).toEqual(['Tous', 'Masquer', 'Afficher']);
        $('[data-seg="vus"][data-value="hide"]').click();
        expect(g.state.activeFilters.vus).toBe('hide');
        expect($('[data-seg="vus"][data-value="hide"]').getAttribute('aria-checked')).toBe('true');
        expect(text($('[data-avoir]'))).toBe('Afficher uniquement les lieux à voir');
        $('[data-avoir]').click();
        expect(g.state.activeFilters.incontournablesOnly).toBe(true);
        expect($('[data-avoir]').classList.contains('is-on')).toBe(true);
        $('[data-avoir]').click();
        expect(g.state.activeFilters.incontournablesOnly).toBe(false);
    });

    it('État de la fiche : les lignes du PC (celles de l\'admin, filter-panel les donne)', () => {
        open();
        const labels = $$('[data-body="places"] .mf-seg-label').map(text);
        expect(labels).toEqual(['Lieux visités', 'Lieux planifiés', 'Lieux vérifiés', 'Lieux avec photo']);
        $('[data-seg="photo"][data-value="only"]').click();
        expect(g.state.activeFilters.photo).toBe('only');
    });

    it('« Tout réinitialiser » : les filtres des lieux (resetAll du PC)', () => {
        g.placeFilters = [{ id: 'vus', section: 'parcours', label: 'Lieux visités : masqués' }];
        open();
        expect($('[data-tab="places"] .mf-tab-n').textContent).toBe('1');
        $('[data-reset]').click();
        expect(g.resetAll).toHaveBeenCalledTimes(1);
        expect(g.resetCircuitFilters).not.toHaveBeenCalled();
    });

    it('les filtres changent ailleurs (une puce retirée) : les deux onglets suivent', () => {
        open();
        g.state.activeFilters = { zone: 'Midoun' };
        g.placeFilters = [{ id: 'zone', section: 'localisation', label: 'Zone : Midoun' }];
        g.listeners['data:filtered']();
        expect($('[data-zones]').textContent.trim()).toBe('Midoun');
        expect(g.refreshCircuits).toHaveBeenCalledTimes(1);
        expect($('[data-tab="places"] .mf-tab-n').textContent).toBe('1');
    });
});

describe('l\'onglet Circuits : la fenêtre de « Mes Circuits »', () => {
    it('un filtre changé : les circuits de la carte suivent, et « Voir … »', () => {
        open({ tab: 'circuits' });
        opts.circuitsCount.mockReturnValue(4);
        g.circuitFilters = [{ id: 'official', label: 'Officiels' }];
        g.circuitsChange();
        expect(opts.onCircuitsChange).toHaveBeenCalledTimes(1);
        expect(g.applyFilters).not.toHaveBeenCalled();
        expect(text($('[data-apply]'))).toBe('Voir 4 circuits');
        expect($('[data-tab="circuits"] .mf-tab-n').textContent).toBe('1');
    });

    it('la zone changée ici vaut aussi pour les lieux : applyFilters', () => {
        open({ tab: 'circuits' });
        g.state.activeFilters = { zone: 'Midoun' };
        g.circuitsChange();
        expect(g.applyFilters).toHaveBeenCalledTimes(1);
        expect(opts.onCircuitsChange).not.toHaveBeenCalled();
        expect($('[data-zones]').textContent.trim()).toBe('Midoun'); // l'onglet Lieux suit
    });

    it('« Tout réinitialiser » : les filtres des circuits seulement', () => {
        g.circuitFilters = [{ id: 'official', label: 'Officiels' }];
        open({ tab: 'circuits' });
        $('[data-reset]').click();
        expect(g.resetCircuitFilters).toHaveBeenCalledTimes(1);
        expect(g.resetAll).not.toHaveBeenCalled();
        expect(opts.onCircuitsChange).toHaveBeenCalledTimes(1);
    });

    it('« Tout réinitialiser » avec une zone : elle part aussi pour les lieux', () => {
        g.state.activeFilters = { zone: 'Midoun' };
        g.circuitFilters = [{ id: 'zone', label: 'Midoun' }];
        g.resetCircuitFilters = vi.fn(() => { g.state.activeFilters = { zone: null }; });
        open({ tab: 'circuits' });
        $('[data-reset]').click();
        expect(g.applyFilters).toHaveBeenCalledTimes(1);
    });
});
