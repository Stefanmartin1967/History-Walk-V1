// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { calculateStats, rankTitle, showRankTable, WALKER_RANKS, EXPLORER_RANKS } from '../src/statistics.js';
import { openHwModal } from '../src/modal.js';
import { state } from '../src/state.js';
import { setZonesData } from '../src/zones.js';
import { medalDefsMarkup } from '../src/carnet-medal.js';

// Mock dependencies
vi.mock('../src/utils.js', () => ({
    getRealDistance: vi.fn(),
    getOrthodromicDistance: vi.fn(() => 0),
    // Lus par la vraie règle « lieu montré » (poi-visibility.js).
    getPoiId: (f) => f.properties.HW_ID,
    getPoiProp: (f, k) => f.properties.userData?.[k] ?? f.properties[k],
    isCandidate: (f) => !!f.properties.candidate,
    getDerivedZone: (f) => f.properties.Zone || '',
    escapeHtml: (s) => String(s),
}));

vi.mock('../src/state.js', () => {
    return {
        state: {
            loadedFeatures: [],
            userData: {},
            officialCircuits: [],
            officialCircuitsStatus: {},
            myCircuits: [],
            hiddenCircuitIds: [],
            currentMapId: null,
        },
        POI_CATEGORIES: [],
        getActiveDestinationName: () => '',
    };
});

vi.mock('../src/data.js', () => ({
    getPoiId: vi.fn(f => f.properties.HW_ID)
}));

vi.mock('../src/modal.js', () => ({
    showAlert: vi.fn(),
    openHwModal: vi.fn(() => new Promise(() => {})),
}));

/** n lieux p0..p(n-1), les `seen` premiers cochés « vu », dans la zone donnée. */
function places(n, seen = 0, zone = 'Z') {
    state.loadedFeatures = Array.from({ length: n }, (_, i) => ({
        properties: { HW_ID: `p${i}`, Zone: zone }
    }));
    for (let i = 0; i < seen; i++) state.userData[`p${i}`] = { vu: true };
}

describe('Mon Carnet de Voyage — calcul des rangs (refonte du 19/12/2026)', () => {

    beforeEach(() => {
        state.loadedFeatures = [];
        state.userData = {};
        state.officialCircuits = [];
        state.officialCircuitsStatus = {};
        state.myCircuits = [];
        state.hiddenPoiIds = [];
        state.activeFilters = {};
        state.hiddenCircuitIds = [];
        state.currentMapId = null;
    });

    it('les deux échelles ont 10 rangs sur les mêmes paliers', () => {
        expect(WALKER_RANKS).toHaveLength(10);
        expect(EXPLORER_RANKS).toHaveLength(10);
        expect(WALKER_RANKS.slice(1).map(r => r.min)).toEqual(EXPLORER_RANKS.slice(1).map(r => r.min));
        expect(WALKER_RANKS.map(r => r.min)).toEqual([0, 10, 20, 35, 50, 75, 100, 150, 200, 300]);
        expect(WALKER_RANKS[7].title).toBe('Ours');
        expect(EXPLORER_RANKS[7].title).toBe('Émeraude');
        // Aucune phrase ne parle de « l'île » : elles servent aussi en Wallonie.
        for (const r of [...WALKER_RANKS, ...EXPLORER_RANKS]) expect(r.phrase).not.toMatch(/île/);
    });

    describe('marcheur (km)', () => {
        it('niveau zéro tant qu\'aucun circuit n\'est fait', () => {
            state.officialCircuits = [{ id: 'c1', distance: '6 km' }];
            const { walker, title } = calculateStats();
            expect(walker.rank).toBeNull();
            expect(walker.km).toBe(0);
            expect(walker.next.title).toBe('Colibri');
            expect(title).toBeNull();
        });

        it('le premier circuit fait donne le Colibri, quelle que soit sa longueur', () => {
            state.officialCircuits = [{ id: 'c1', distance: '2,4 km' }];
            state.officialCircuitsStatus = { c1: true };
            const { walker } = calculateStats();
            expect(walker.rank.title).toBe('Colibri');
            expect(walker.km).toBe(2.4);
            expect(walker.next.title).toBe('Hérisson');
            expect(walker.remaining).toBe(7.6);
        });

        it('paliers fixes : 82 km donnent le Loup, encore 18 km pour le Grand Cerf', () => {
            state.officialCircuits = [
                { id: 'c1', distance: '40 km' },
                { id: 'c2', distance: '30 km' },
                { id: 'c3', distance: '99 km' }, // pas fait : ne compte pas
            ];
            state.officialCircuitsStatus = { c1: true, c2: true };
            state.myCircuits = [{ id: 'm1', distance: '12 km', isCompleted: true }];
            const { walker } = calculateStats();
            expect(walker.km).toBe(82);
            expect(walker.ownKm).toBe(12);
            expect(walker.circuitsDone).toBe(3);
            expect(walker.rank.title).toBe('Loup');
            expect(walker.next.title).toBe('Grand Cerf');
            expect(walker.remaining).toBe(18);
            expect(Math.round(walker.progress)).toBe(28); // (82-75)/(100-75)
        });

        it('les circuits perso comptent, pas ceux non faits ni supprimés', () => {
            state.myCircuits = [
                { id: 'm1', distance: '5 km', isCompleted: true },
                { id: 'm2', distance: '7 km', isCompleted: false },
                { id: 'm3', distance: '9 km', isCompleted: true, isDeleted: true },
            ];
            const { walker } = calculateStats();
            expect(walker.km).toBe(5);
            expect(walker.ownKm).toBe(5);
            expect(walker.circuitsDone).toBe(1);
        });

        it('un circuit caché mais fait compte quand même (Cacher un circuit sort du Carnet)', () => {
            state.officialCircuits = [{ id: 'c1', distance: '10 km' }];
            state.officialCircuitsStatus = { c1: true };
            state.hiddenCircuitIds = ['c1'];
            expect(calculateStats().walker.km).toBe(10);
        });

        it('publier un nouveau circuit ne fait plus baisser le rang', () => {
            state.officialCircuits = [{ id: 'c1', distance: '20 km' }];
            state.officialCircuitsStatus = { c1: true };
            const before = calculateStats().walker.rank.title;
            state.officialCircuits.push({ id: 'c2', distance: '50 km' });
            expect(calculateStats().walker.rank.title).toBe(before);
        });

        it('le Phénix est le plus haut rang', () => {
            state.officialCircuits = [{ id: 'c1', distance: '320 km' }];
            state.officialCircuitsStatus = { c1: true };
            const { walker } = calculateStats();
            expect(walker.rank.title).toBe('Phénix');
            expect(walker.next).toBeNull();
        });
    });

    describe('explorateur (lieux)', () => {
        it('niveau zéro tant qu\'aucun lieu n\'est vu', () => {
            places(5);
            const { explorer } = calculateStats();
            expect(explorer.rank).toBeNull();
            expect(explorer.next.title).toBe('Bois');
            expect(explorer.zones).toEqual([]);
        });

        it('paliers fixes : 84 lieux donnent l\'Argent, encore 16 lieux pour l\'Or', () => {
            places(2706, 84);
            const { explorer } = calculateStats();
            expect(explorer.seen).toBe(84);
            expect(explorer.rank.title).toBe('Argent');
            expect(explorer.next.title).toBe('Or');
            expect(explorer.remaining).toBe(16);
        });

        it('Diamant à 300 lieux, puis un carat tous les 300 lieux', () => {
            places(1000, 300);
            let e = calculateStats().explorer;
            expect(e.rank.title).toBe('Diamant');
            expect(e.carats).toBe(0);
            expect(e.next.title).toBe('Diamant · 2 carats');
            expect(e.remaining).toBe(300);

            places(1000, 650);
            e = calculateStats().explorer;
            expect(e.carats).toBe(2);
            expect(e.next.title).toBe('Diamant · 3 carats');
            expect(e.remaining).toBe(250);
        });

        it('les zones : seulement celles avec un lieu vu, chacune avec son %', () => {
            state.loadedFeatures = [
                { properties: { HW_ID: 'a1', Zone: 'Marcinelle' } },
                { properties: { HW_ID: 'a2', Zone: 'Marcinelle' } },
                { properties: { HW_ID: 'a3', Zone: 'Marcinelle' } },
                { properties: { HW_ID: 'b1', Zone: 'Thuin' } },
                { properties: { HW_ID: 'c1', Zone: 'Namur' } },
                { properties: { HW_ID: 'x1' } }, // sans zone : compte dans les lieux, pas dans les zones
            ];
            state.userData = { a1: { vu: true }, b1: { vu: true }, x1: { vu: true } };
            const { explorer } = calculateStats();
            expect(explorer.seen).toBe(3);
            expect(explorer.zones.map(z => [z.name, z.percent])).toEqual([['Thuin', 100], ['Marcinelle', 33]]);
            expect(explorer.completeZones.map(z => z.name)).toEqual(['Thuin']);
        });

        it('en Wallonie, une ligne par commune : ses localités réunies', () => {
            setZonesData({ features: ['Trazegnies', 'Souvret'].map((name) => ({ properties: { name, commune: 'Courcelles' } })) });
            state.loadedFeatures = ['Trazegnies', 'Trazegnies', 'Souvret', 'Farciennes']
                .map((Zone, i) => ({ properties: { HW_ID: `w${i}`, Zone } }));
            state.userData = { w0: { vu: true }, w2: { vu: true }, w3: { vu: true } };
            const { explorer } = calculateStats();
            setZonesData(null);
            expect(explorer.zones.map(z => [z.name, z.seen, z.total])).toEqual([['Farciennes', 1, 1], ['Courcelles', 2, 3]]);
        });

        it('une fiche ajoutée ne fait baisser que le % de sa zone, pas le rang', () => {
            places(10, 10, 'Midoun');
            const before = calculateStats().explorer;
            state.loadedFeatures.push({ properties: { HW_ID: 'new', Zone: 'Midoun' } });
            const after = calculateStats().explorer;
            expect(after.rank.title).toBe(before.rank.title);
            expect(before.zones[0].percent).toBe(100);
            expect(after.zones[0].percent).toBe(90);
            expect(after.completeZones).toEqual([]);
        });

        it('« Hors zone » et « A définir » ne sont pas des zones, mais leurs lieux comptent', () => {
            places(4, 4, 'Hors zone');
            state.loadedFeatures.push({ properties: { HW_ID: 'x', Zone: 'A définir' } });
            state.userData.x = { vu: true };
            const e = calculateStats().explorer;
            expect(e.seen).toBe(5);
            expect(e.zones).toEqual([]);
        });

        it('« % de l\'île » seulement à Djerba', () => {
            places(10, 2);
            state.currentMapId = 'djerba';
            expect(calculateStats().explorer.wholePercent).toBe(20);
            state.currentMapId = 'charleroi';
            expect(calculateStats().explorer.wholePercent).toBeNull();
        });
    });

    describe('titre combiné', () => {
        it('« Loup d\'Argent », « Colibri de Bois », avec les carats', () => {
            const w = (t) => WALKER_RANKS.find(r => r.title === t);
            const e = (t) => EXPLORER_RANKS.find(r => r.title === t);
            expect(rankTitle(w('Loup'), e('Argent'))).toBe("Loup d'Argent");
            expect(rankTitle(w('Colibri'), e('Bois'))).toBe('Colibri de Bois');
            expect(rankTitle(w('Ours'), e('Émeraude'))).toBe("Ours d'Émeraude");
            expect(rankTitle(w('Colibri'), e('Diamant'), 2)).toBe('Colibri de Diamant · 2 carats');
            expect(rankTitle(null, e('Bois'))).toBeNull();
        });
    });

    // Règles « lieu montré », reprises de l'ancien calcul (18/10 et 23/11/2026).
    describe('lieux comptés', () => {
        it('exclut les lieux supprimés du total et des vus', () => {
            places(10, 1);
            state.hiddenPoiIds = ['p8', 'p9'];
            state.userData['p8'] = { vu: true }; // vu puis supprimé : ne compte plus
            const { explorer } = calculateStats();
            expect(explorer.total).toBe(8);
            expect(explorer.seen).toBe(1);
        });

        it('visiteur : les « Caché aux visiteurs » masqués sortent du total', () => {
            state.activeFilters = { introuvableCarte: 'hide' };
            state.loadedFeatures = [
                { properties: { HW_ID: 'p0' } },
                { properties: { HW_ID: 'p1' } },
                { properties: { HW_ID: 'p2', introuvableCarte: true } },
            ];
            state.userData['p0'] = { vu: true };
            expect(calculateStats().explorer.total).toBe(2);
        });

        it('admin qui affiche les « Caché aux visiteurs » : ils restent dans le total', () => {
            state.activeFilters = { introuvableCarte: 'all' };
            state.loadedFeatures = [
                { properties: { HW_ID: 'p0' } },
                { properties: { HW_ID: 'p1', introuvableCarte: true } },
            ];
            expect(calculateStats().explorer.total).toBe(2);
        });

        it('les captures Scout à curer ne comptent pas (ni total, ni vus)', () => {
            state.loadedFeatures = [
                { properties: { HW_ID: 'p0' } },
                { properties: { HW_ID: 'p1' } },
                { properties: { HW_ID: 'c0', candidate: true } },
            ];
            state.userData = { p0: { vu: true }, c0: { vu: true } };
            const { explorer } = calculateStats();
            expect(explorer.total).toBe(2);
            expect(explorer.seen).toBe(1);
        });

        it('un lieu ajouté à un circuit déjà « fait » ne compte pas comme vu', () => {
            places(10);
            state.officialCircuits = [{ id: 'c1', poiIds: ['p0', 'p1', 'p2'] }];
            state.officialCircuitsStatus = { c1: true };
            state.userData = { p0: { vu: true }, p1: { vu: true } };
            expect(calculateStats().explorer.seen).toBe(2);
        });
    });
});

describe('le médaillon', () => {
    it('chaque animal et chaque matière des échelles a son dessin', () => {
        const defs = medalDefsMarkup();
        for (const r of WALKER_RANKS) expect(defs).toContain(`id="hwm-an-${r.key}"`);
        for (const r of EXPLORER_RANKS) {
            for (const part of ['rim', 'fld', 'an']) expect(defs).toContain(`id="hwm-g-${r.key}-${part}"`);
        }
    });
});

describe('Tous les rangs', () => {
    // Les modales finissent leur mise en place 30 ms plus tard : sans horloge
    // simulée, ce minuteur pouvait sonner une fois la page de test fermée, et
    // rougir le déploiement (25/12/2026).
    afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); });
    beforeEach(() => {
        vi.useFakeTimers();
        state.loadedFeatures = [];
        state.userData = {};
        state.officialCircuits = [];
        state.myCircuits = [];
        state.officialCircuitsStatus = {};
        openHwModal.mockClear();
    });

    /** Le corps du tableau, en DOM, et la ligne d'un rang. */
    function table() {
        showRankTable();
        const root = document.createElement('div');
        root.innerHTML = openHwModal.mock.calls[0][0].body;
        const row = (name) => [...root.querySelectorAll('.ranks-row')]
            .find(li => li.querySelector('.ranks-name').textContent === name);
        return { root, row };
    }

    it('rang atteint, « Ton rang », « encore » sur le suivant seulement', () => {
        places(84, 84);
        const { row } = table();
        expect(row('Acier').querySelector('[aria-label="Atteint"]')).not.toBeNull();
        expect(row('Argent').classList.contains('is-current')).toBe(true);
        expect(row('Argent').textContent).toContain('Ton rang');
        expect(row('Or').textContent).toContain('encore 16 lieux');
        expect(row('Émeraude').querySelector('.ranks-left')).toBeNull();
    });

    it('les seuils et les phrases de chaque échelle', () => {
        const { row } = table();
        expect(row('Colibri').textContent).toContain('au 1er circuit');
        expect(row('Loup').textContent).toContain('dès 75 km');
        expect(row('Bois').textContent).toContain('au 1er lieu');
        expect(row('Or').textContent).toContain('dès 100 lieux');
        expect(row('Phénix').textContent).toContain('Tu renais à chaque départ');
    });

    it('niveau zéro : aucun rang marqué, « encore 1 lieu » pour le Bois', () => {
        places(5, 0);
        const { root, row } = table();
        expect(root.querySelector('.is-current')).toBeNull();
        expect(root.querySelector('[aria-label="Atteint"]')).toBeNull();
        expect(row('Bois').textContent).toContain('encore 1 lieu');
        expect(row('Colibri').querySelector('.ranks-left')).toBeNull();
    });

    it('au-delà du Diamant, les carats dans la note', () => {
        places(650, 650);
        const { root } = table();
        expect(root.querySelector('.ranks-note').textContent).toContain('Tu en as 2 carats ; encore 250 lieux pour le suivant.');
    });
});
