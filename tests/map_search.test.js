// @vitest-environment jsdom

// La recherche en haut de la nouvelle carte du téléphone (map-search.js) : PR 2
// du chantier « carte du téléphone », plan validé par Stefan le 07/12/2026
// (« Oui, on part »). La barre fermée, la grille des catégories sous les six
// groupes du PC, les circuits (trois, puis « Voir les N circuits ») et les lieux.

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const h = vi.hoisted(() => ({
    state: { loadedFeatures: [] },
    counts: {},
    circuits: [],
    places: [],
    zones: [],
    zone: 'Midoun',
}));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/place-search.js', async () => ({
    ...await vi.importActual('../src/place-search.js'), searchPlaces: () => h.places, searchZones: () => h.zones,
}));
vi.mock('../src/circuit-actions.js', () => ({ getZonesData: () => null }));
vi.mock('../src/data.js', () => ({ getPatrimonialName: (f) => f.properties.name, getSearchableNames: (f) => [f.properties.name] }));
vi.mock('../src/circuit-list-service.js', () => ({ getProcessedCircuits: () => h.circuits }));
vi.mock('../src/filter-panel.js', () => ({ getCategoryCounts: () => h.counts }));
vi.mock('../src/poi-icons.js', () => ({
    getIconHtml: (cat) => `<svg data-ico="${cat}"></svg>`,
    getIconForFeature: () => '<svg data-ico="lieu"></svg>',
}));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', async () => {
    const real = await vi.importActual('../src/utils.js');
    return { ...real, getZoneFromCoords: () => h.zone };
});

import {
    CIRCUITS_SHOWN, searchBarLabelHtml, categoryGroups,
    circuitDisplayName, circuitMeta, matchCircuits,
    mountMapSearch, unmountMapSearch, resetSearch, refreshSearch, showSearchPane, hideSearchPane,
} from '../src/map-search.js';

const circuit = (id, name, zone, n = 4, dist = '3.0 km') => ({
    id, name, _zoneName: zone, _poiCount: n, _distDisplay: dist,
});
const poi = (id, name, cat = 'Mosquée') => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [10.95, 33.80] },
    properties: { HW_ID: id, name, 'Catégorie': cat },
});

describe('searchBarLabelHtml : le texte de la barre fermée', () => {
    it('« Rechercher à Djerba », le nom en gras', () => {
        expect(searchBarLabelHtml('Djerba')).toBe('Rechercher à <b>Djerba</b>');
        expect(searchBarLabelHtml('Hammamet')).toBe('Rechercher à <b>Hammamet</b>');
    });

    it('une région se dit avec « en »', () => {
        expect(searchBarLabelHtml('Wallonie')).toBe('Rechercher en <b>Wallonie</b>');
    });

    it('sans destination : « Rechercher » ; le nom est échappé', () => {
        expect(searchBarLabelHtml('')).toBe('Rechercher');
        expect(searchBarLabelHtml('<i>X</i>')).toBe('Rechercher à <b>&lt;i&gt;X&lt;/i&gt;</b>');
    });
});

describe('categoryGroups : la grille sous les six groupes du PC', () => {
    const counts = {
        'Synagogue': 3, 'Mosquée': 120, 'Église': 0,
        'Restaurant': 5, 'Café': 5,
        'Menzel': 7, 'Musée': 1,
        'A définir': 2, 'Inconnue': 1,
    };

    it('les groupes dans l\'ordre du PC ; un groupe sans lieu ne s\'affiche pas', () => {
        expect(categoryGroups(counts).map((g) => g.group)).toEqual([
            'Lieux de culte', 'Architecture traditionnelle', 'Culture & découvertes', 'Manger & boire', 'Autres',
        ]);
    });

    it('la catégorie la plus fournie d\'abord ; à égalité, par nom ; une catégorie sans lieu disparaît', () => {
        const groups = categoryGroups(counts);
        expect(groups[0].cats).toEqual([{ cat: 'Mosquée', count: 120 }, { cat: 'Synagogue', count: 3 }]);
        expect(groups[3].cats.map((c) => c.cat)).toEqual(['Café', 'Restaurant']);
    });

    it('« A définir » et les catégories hors des groupes vont dans « Autres », en dernier', () => {
        const last = categoryGroups(counts).at(-1);
        expect(last).toEqual({ group: 'Autres', cats: [{ cat: 'A définir', count: 2 }, { cat: 'Inconnue', count: 1 }] });
    });

    it('rien à montrer : aucun groupe', () => {
        expect(categoryGroups({})).toEqual([]);
        expect(categoryGroups(null)).toEqual([]);
    });
});

describe('les circuits trouvés', () => {
    it('circuitDisplayName : sans « Circuit de » ni « Boucle de », comme sur leur carte', () => {
        expect(circuitDisplayName('Circuit de Guellala')).toBe('Guellala');
        expect(circuitDisplayName('Boucle de Midoun')).toBe('Midoun');
        expect(circuitDisplayName('Mosquées du sud')).toBe('Mosquées du sud');
        expect(circuitDisplayName(null)).toBe('');
    });

    it('circuitMeta : zone, nombre de lieux, distance', () => {
        expect(circuitMeta(circuit('a', 'X', 'Bou Melel', 9, '6.9 km'))).toBe('Bou Melel · 9\u00A0lieux · 6.9 km');
        expect(circuitMeta(circuit('a', 'X', '', 1, '2.0 km'))).toBe('1\u00A0lieu · 2.0 km');
    });

    it('matchCircuits : par le nom ou la zone, accents et casse ignorés, triés par nom', () => {
        const list = [
            circuit('c1', 'Circuit de Tlêt', 'Midoun'),
            circuit('c2', 'Boucle de Mosquée Fadhloun', 'Midoun'),
            circuit('c3', 'Circuit de Houmt Souk', 'Houmt Souk'),
            circuit('c4', 'Circuit de Arkou', 'Midoun'),
        ];
        expect(matchCircuits('midoun', list).map((c) => c.id)).toEqual(['c4', 'c2', 'c1']);
        expect(matchCircuits('MOSQUEE', list).map((c) => c.id)).toEqual(['c2']);
        expect(matchCircuits('tlet', list).map((c) => c.id)).toEqual(['c1']);
        expect(matchCircuits('  ', list)).toEqual([]);
    });
});

describe('la barre et le volet', () => {
    let head;
    let host;
    let handlers;
    const $ = (sel) => document.querySelector(sel);
    const input = () => $('#mmap-search-input');
    const type = (text) => {
        input().value = text;
        input().dispatchEvent(new Event('input'));
    };
    const titles = () => [...document.querySelectorAll('#mmap-search-body .search-section-title')].map((t) => t.textContent);
    const circuitRows = () => [...document.querySelectorAll('[data-circuit]')];

    beforeEach(() => {
        document.body.innerHTML = '<div id="head"><div id="band"></div></div><div id="host"></div>';
        head = document.getElementById('head');
        host = document.getElementById('host');
        handlers = {
            destName: 'Djerba',
            onOpen: vi.fn(), onClose: vi.fn(), onPlace: vi.fn(), onCategory: vi.fn(), onCircuit: vi.fn(),
            onZone: vi.fn(), onPosition: vi.fn(), center: () => ({ lat: 33.8, lng: 10.9 }),
        };
        h.counts = { 'Mosquée': 120, 'Synagogue': 1, 'Restaurant': 5 };
        h.circuits = [
            circuit('c1', 'Circuit de Mosquées Erriadh', 'Erriadh'),
            circuit('c2', 'Boucle de Mosquées Ajim', 'Ajim'),
            circuit('c3', 'Circuit de Mosquées Cedouikech', 'Cedouikech'),
            circuit('c4', 'Circuit de Mosquées Guellala', 'Guellala'),
            circuit('c5', 'Circuit de Mosquées Midoun', 'Midoun'),
            circuit('c6', 'Circuit de Houmt Souk', 'Houmt Souk'),
        ];
        h.state.loadedFeatures = [poi('P1', 'Mosquée Fadhloun'), poi('P2', 'Synagogue de la Ghriba', 'Synagogue')];
        h.places = [h.state.loadedFeatures[0]];
        h.zones = [];
        resetSearch();
        mountMapSearch(head, host, handlers);
    });

    afterEach(() => {
        unmountMapSearch();
        delete window.visualViewport;
    });

    it('fermée : la barre « Rechercher à Djerba », avant la bande ; champ et volet cachés', () => {
        expect($('#mmap-search-btn').innerHTML).toContain('Rechercher à <b>Djerba</b>');
        expect(head.firstElementChild.id).toBe('mmap-search-btn');
        expect(head.lastElementChild.id).toBe('band');
        expect($('#mmap-search-field').hidden).toBe(true);
        expect($('#mmap-search-pane').hidden).toBe(true);
        expect($('#mmap-search-pane').parentNode).toBe(host);
    });

    it('la barre touchée et la flèche passent la main à la carte', () => {
        $('#mmap-search-btn').click();
        expect(handlers.onOpen).toHaveBeenCalled();
        $('#mmap-search-back').click();
        expect(handlers.onClose).toHaveBeenCalled();
    });

    it('ouverte, champ vide : la grille, sous ses groupes, avec le nombre de lieux', () => {
        showSearchPane();
        expect($('#mmap-search-btn').hidden).toBe(true);
        expect($('#mmap-search-field').hidden).toBe(false);
        expect($('#mmap-search-pane').hidden).toBe(false);
        expect($('#mmap-search-clear').hidden).toBe(true);
        expect(titles()).toEqual(['Lieux de culte', 'Manger & boire']);
        const cats = [...document.querySelectorAll('.search-cat')];
        expect(cats.map((c) => c.dataset.cat)).toEqual(['Mosquée', 'Synagogue', 'Restaurant']);
        expect(cats[0].querySelector('.search-cat-count').textContent).toBe('120 lieux');
        expect(cats[1].querySelector('.search-cat-count').textContent).toBe('1 lieu');
    });

    it('le clavier ne s\'ouvre pas tout seul (décision du 14/05/2026)', () => {
        showSearchPane();
        expect(document.activeElement).not.toBe(input());
    });

    it('une catégorie touchée passe la main à la carte', () => {
        showSearchPane();
        document.querySelector('[data-cat="Synagogue"] .search-cat-label').click();
        expect(handlers.onCategory).toHaveBeenCalledWith('Synagogue');
    });

    it('un seul caractère : la grille s\'efface, pas encore de recherche', () => {
        showSearchPane();
        type('m');
        expect($('#mmap-search-body').innerHTML).toBe('');
        expect($('#mmap-search-clear').hidden).toBe(false);
    });

    it('un mot : trois circuits, « Voir les 5 circuits », puis les lieux, le mot surligné', () => {
        showSearchPane();
        type('mos');
        expect(titles()).toEqual(['Circuits', 'Lieux']);
        expect(CIRCUITS_SHOWN).toBe(3);
        expect(circuitRows().map((r) => r.dataset.circuit)).toEqual(['c2', 'c3', 'c1']);
        expect(circuitRows()[0].querySelector('.search-result-name').innerHTML).toBe('<mark>Mos</mark>quées Ajim');
        expect(circuitRows()[0].querySelector('.search-result-meta').textContent).toBe('Ajim · 4\u00A0lieux · 3.0 km');
        expect($('[data-more]').textContent).toBe('Voir les 5 circuits');
        const place = $('[data-id="P1"]');
        expect(place.querySelector('.search-result-name').innerHTML).toBe('<mark>Mos</mark>quée Fadhloun');
        expect(place.querySelector('.search-result-meta').textContent).toBe('Midoun · Mosquée');
    });

    it('« Voir les 5 circuits » déplie la liste sur place ; un mot changé la replie', () => {
        showSearchPane();
        type('mos');
        $('[data-more]').click();
        expect(circuitRows()).toHaveLength(5);
        expect($('[data-more]')).toBeNull();
        type('mosq');
        expect(circuitRows()).toHaveLength(3);
    });

    it('un circuit supprimé, puis rendu : les résultats gardés suivent', () => {
        showSearchPane();
        type('ajim');
        expect(circuitRows()).toHaveLength(1);
        const all = h.circuits;
        h.circuits = all.filter((c) => c.id !== 'c2');
        refreshSearch();
        expect(circuitRows()).toHaveLength(0);
        h.circuits = all;
        refreshSearch();
        expect(circuitRows()).toHaveLength(1);
    });

    it('trois circuits ou moins : pas de « Voir les N circuits »', () => {
        h.circuits = h.circuits.slice(0, 3);
        showSearchPane();
        type('mos');
        expect(circuitRows()).toHaveLength(3);
        expect($('[data-more]')).toBeNull();
    });

    it('rien trouvé : « Aucun résultat pour … »', () => {
        h.places = [];
        showSearchPane();
        type('zzz');
        expect($('.search-no-result').textContent).toBe('Aucun résultat pour « zzz »');
    });

    it('un circuit ou un lieu touché passe la main à la carte', () => {
        showSearchPane();
        type('mos');
        circuitRows()[1].querySelector('.search-result-name').click();
        expect(handlers.onCircuit).toHaveBeenCalledWith('c3');
        $('[data-id="P1"] .search-result-name').click();
        expect(handlers.onPlace).toHaveBeenCalledWith(h.state.loadedFeatures[0]);
    });

    it('les zones d\'abord ; touchée, elle passe la main à la carte', () => {
        h.zones = [{ value: 'Midoun', label: 'Midoun', count: 40, kind: 'Zone' }];
        showSearchPane();
        type('midoun');
        expect(titles()).toEqual(['Zone', 'Circuits', 'Lieux']);
        $('[data-zone]').click();
        expect(handlers.onZone).toHaveBeenCalledWith('Midoun');
    });

    it('des coordonnées : une seule ligne ; la touche Rechercher y va', () => {
        showSearchPane();
        type('33.8787, 10.8413');
        expect(document.querySelectorAll('.search-result')).toHaveLength(1);
        input().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
        expect(handlers.onPosition).toHaveBeenCalledWith(expect.objectContaining({ lat: 33.8787, lng: 10.8413, note: '' }));
    });

    it('plus de 50 lieux : les 50 premiers, et on le dit', () => {
        h.places = Array.from({ length: 60 }, (_, i) => poi(`X${i}`, `Mosquée ${i}`));
        showSearchPane();
        type('mosquee');
        expect(document.querySelectorAll('[data-id]')).toHaveLength(50);
        expect($('.mmap-sr-note').textContent).toContain('sur 60');
    });

    it('la croix efface le mot : la grille revient, le champ garde la main', () => {
        showSearchPane();
        type('mos');
        $('#mmap-search-clear').click();
        expect(input().value).toBe('');
        expect(titles()).toEqual(['Lieux de culte', 'Manger & boire']);
        expect($('#mmap-search-clear').hidden).toBe(true);
        expect(document.activeElement).toBe(input());
    });

    it('cachée puis rouverte (Back depuis l\'aperçu d\'un lieu) : le mot et la liste dépliée restent', () => {
        showSearchPane();
        type('mos');
        $('[data-more]').click();
        hideSearchPane();
        expect($('#mmap-search-pane').hidden).toBe(true);
        expect($('#mmap-search-btn').hidden).toBe(false);
        showSearchPane();
        expect(input().value).toBe('mos');
        expect(circuitRows()).toHaveLength(5);
        expect($('#mmap-search-clear').hidden).toBe(false);
    });

    it('oubliée (resetSearch) : la prochaine ouverture montre la grille, champ vide', () => {
        showSearchPane();
        type('mos');
        hideSearchPane();
        resetSearch();
        showSearchPane();
        expect(input().value).toBe('');
        expect(titles()).toEqual(['Lieux de culte', 'Manger & boire']);
    });

    it('la carte refaite (retour d\'une fiche) : le mot gardé redonne ses résultats', () => {
        showSearchPane();
        type('mos');
        unmountMapSearch();
        document.body.innerHTML = '<div id="head"></div><div id="host"></div>';
        mountMapSearch(document.getElementById('head'), document.getElementById('host'), handlers);
        showSearchPane();
        expect(input().value).toBe('mos');
        expect(titles()).toEqual(['Circuits', 'Lieux']);
    });

    it('clavier ouvert (Android) : la liste garde sous elle la place qu\'il cache', () => {
        const listeners = {};
        window.visualViewport = {
            offsetTop: 0, height: 400,
            addEventListener: vi.fn((evt, fn) => { listeners[evt] = fn; }),
            removeEventListener: vi.fn((evt) => { delete listeners[evt]; }),
        };
        $('#mmap-search-pane').getBoundingClientRect = () => ({ bottom: 700 });
        showSearchPane();
        expect($('#mmap-search-body').style.paddingBottom).toBe('316px');
        window.visualViewport.height = 700; // clavier refermé
        listeners.resize();
        expect($('#mmap-search-body').style.paddingBottom).toBe('');
        hideSearchPane();
        expect(listeners.resize).toBeUndefined();
    });
});
