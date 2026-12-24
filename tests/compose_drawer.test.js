// @vitest-environment jsdom
// Le tiroir « Mon circuit » (compose-drawer.js, 24/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ sortable: null }));
vi.mock('leaflet', () => ({ default: {} }));
vi.mock('sortablejs', () => ({ default: { create: (_el, o) => { h.sortable = o; return { destroy: vi.fn() }; } } }));
vi.mock('../src/map.js', () => ({ trackRenderer: vi.fn() }));
vi.mock('../src/data.js', () => ({ getPatrimonialName: (f) => f.name, isCategoryInName: () => false }));
vi.mock('../src/poi-icons.js', () => ({ getStepCategoryDisplay: () => ({ label: 'Chapelle' }) }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', () => ({ escapeHtml: (s) => String(s), getPoiId: (f) => f.id }));

import { mountComposeDrawer, placesLabel, startedLabel, straightNote } from '../src/compose-drawer.js';

const steps = ['a', 'b', 'c'].map((id) => ({ id, name: `Lieu ${id}` }));
const $ = (s) => document.querySelector(s);
const rows = () => [...document.querySelectorAll('.cn-list .cn-step')];
let opts;
let drawer;

beforeEach(() => {
    document.body.innerHTML = '<div id="host"></div>';
    opts = Object.fromEntries(['onRequestHeight', 'onCircuits', 'onQuit', 'onAbandon', 'onMove', 'onRemove', 'onLoop', 'onTrace', 'onVariant', 'onSteps', 'onName', 'onSave']
        .map((k) => [k, vi.fn()]));
    drawer = mountComposeDrawer($('#host'), { ...opts, space: () => ({ screen: 780, below: 64, above: 8 }) });
    drawer.render({ steps, loop: false, canLoop: true, resumed: '', trace: { status: 'none' }, showTrace: false });
    drawer.setHeight('mid');
});

describe('les mots', () => {
    it('le nombre de lieux', () => {
        expect([placesLabel(1), placesLabel(5)]).toEqual(['1 lieu', '5 lieux']);
    });

    it('la date, au jour près et non à 24 heures près', () => {
        const now = new Date(2026, 11, 24, 0, 30);
        expect(startedLabel(new Date(2026, 11, 24, 0, 5).getTime(), now)).toBe("commencé aujourd'hui");
        expect(startedLabel(new Date(2026, 11, 23, 23, 50).getTime(), now)).toBe('commencé hier');
        expect(startedLabel(new Date(2026, 11, 21, 12).getTime(), now)).toBe('commencé le 21 décembre');
        expect(startedLabel(null, now)).toBe('');
    });
});

describe('passages sans chemin connu', () => {
    it('dit entre quels lieux ; le dernier passage d\'une boucle revient au 1', () => {
        expect(straightNote([], 5)).toBe('');
        expect(straightNote([2], 5)).toBe('Entre 3 et 4, pas de chemin connu : le trait est droit. À vérifier sur place.');
        expect(straightNote([0, 4], 5)).toContain('Entre 1 et 2, puis 5 et 1,');
    });
});

describe('les étapes', () => {
    it('une étape touchée montre ses trois boutons ; touchée encore, elle se referme', () => {
        rows()[1].querySelector('.cn-main').click();
        expect(document.querySelectorAll('.cn-acts')).toHaveLength(1);
        expect(rows()[1].textContent).toMatch(/Monter[\s\S]*Descendre[\s\S]*Retirer/);
        rows()[1].querySelector('.cn-main').click();
        expect($('.cn-acts')).toBeNull();
    });

    it('Monter, Descendre, Retirer ; la première ne monte pas, la dernière ne descend pas', () => {
        rows()[1].querySelector('.cn-main').click();
        $('[data-act="up"]').click();
        $('[data-act="down"]').click();
        $('[data-act="remove"]').click();
        expect(opts.onMove.mock.calls).toEqual([[1, 0], [1, 2]]);
        expect(opts.onRemove).toHaveBeenCalledWith('b');
        rows()[0].querySelector('.cn-main').click();
        expect($('[data-act="up"]').disabled).toBe(true);
        rows()[2].querySelector('.cn-main').click();
        expect($('[data-act="down"]').disabled).toBe(true);
    });

    it('glissée par la poignée ; lâchée à sa place, rien ne change', () => {
        expect(h.sortable.handle).toBe('.cn-grip');
        h.sortable.onEnd({ oldIndex: 1, newIndex: 1 });
        expect(opts.onMove).not.toHaveBeenCalled();
        h.sortable.onEnd({ oldIndex: 2, newIndex: 0 });
        expect(opts.onMove).toHaveBeenCalledWith(2, 0);
    });

    it('bouclé : le départ revient à la fin, hors de la liste qu\'on déplace', () => {
        drawer.render({ steps, loop: true, canLoop: true, resumed: '', trace: { status: 'none' }, showTrace: false });
        expect(rows()).toHaveLength(3);
        expect($('.cn-return').hidden).toBe(false);
        expect($('.cn-return').textContent).toMatch(/Lieu a[\s\S]*Retour au départ/);
        $('[data-loop]').click();
        expect(opts.onLoop).toHaveBeenCalledWith(false);
    });

    it('un seul lieu : ni boucle ni tracé, et la phrase le dit', () => {
        drawer.render({ steps: steps.slice(0, 1), loop: false, canLoop: false, resumed: '', trace: { status: 'none' }, showTrace: false });
        expect($('[data-loop]').disabled).toBe(true);
        expect($('[data-trace]').disabled).toBe(true);
        expect($('.cn-say').textContent).toBe('Ajoutez un deuxième lieu pour pouvoir tracer.');
    });
});
