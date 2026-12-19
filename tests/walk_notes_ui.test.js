// @vitest-environment jsdom

// walk_notes_ui.test.js — un visiteur relit ses notes de balade (« Saisie sur
// le terrain », PR B2, 19/12/2026) : rangement par jour et par circuit, la
// fenêtre « Mes notes de balade », « Voir sur la carte » et « Supprimer ».
// La section de l'écran d'un circuit : circuit_screen.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    state: { isAdmin: false, currentMapId: 'djerba' },
    notes: [],
    confirm: vi.fn(async () => true),
    del: vi.fn(async () => true),
    toast: vi.fn(),
    open: vi.fn(),
    close: vi.fn(),
}));

vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/toast.js', () => ({ showToast: h.toast }));
vi.mock('../src/modal.js', () => ({
    showConfirm: h.confirm,
    openHwModal: (o) => {
        h.open(o);
        document.body.insertAdjacentHTML('beforeend', `<div class="hw-modal-overlay">${o.body}<footer>${o.footer}</footer></div>`);
        return new Promise(() => {});
    },
    closeHwModal: () => { h.close(); document.querySelectorAll('.hw-modal-overlay').forEach(e => e.remove()); },
}));
vi.mock('../src/walk-notes.js', () => ({
    listWalkNotes: async (mapId) => h.notes.filter(n => !mapId || n.mapId === mapId),
    deleteWalkNote: h.del,
}));

const ui = await import('../src/walk-notes-ui.js');

const settle = () => new Promise((r) => { setTimeout(r, 0); });
const wnote = (id, at, over = {}) => ({ id, mapId: 'djerba', text: `Note ${id}`, at, lat: 50.4, lng: 4.4, ...over });

beforeEach(() => {
    document.body.innerHTML = '';
    h.notes = [];
    [h.confirm, h.del, h.toast, h.open, h.close].forEach(f => f.mockClear());
    h.confirm.mockImplementation(async () => true);
    h.del.mockImplementation(async (id) => { h.notes = h.notes.filter(n => n.id !== id); return true; });
});

describe('groupNotes', () => {
    it('par jour (le plus récent d\'abord), puis par circuit ; dans un groupe, par heure', () => {
        const groups = ui.groupNotes([
            wnote('a', '2026-12-16T14:03:00'),
            wnote('c', '2026-12-18T11:15:00', { circuitId: 'c1', circuit: 'Belle-Motte' }),
            wnote('b', '2026-12-18T10:42:00', { circuitId: 'c1', circuit: 'Belle-Motte' }),
            wnote('d', '2026-12-18T12:00:00'),
        ]);
        expect(groups.map(g => [g.day, g.circuit, g.notes.map(n => n.id)])).toEqual([
            ['2026-12-18', 'Belle-Motte', ['b', 'c']],
            ['2026-12-18', null, ['d']],
            ['2026-12-16', null, ['a']],
        ]);
    });
});

describe('noteRowHtml', () => {
    it('le texte échappé ; « Voir sur la carte » seulement si l\'endroit est connu', () => {
        const el = document.createElement('ul');
        el.innerHTML = ui.noteRowHtml(wnote('x', '2026-12-18T10:42:00', { text: '<b>barré</b>' }))
            + ui.noteRowHtml(wnote('y', '2026-12-18T10:50:00', { lat: undefined, lng: undefined }));
        expect(el.querySelector('.wnl-text').textContent).toBe('<b>barré</b>');
        expect(el.querySelectorAll('[data-wn-see]')).toHaveLength(1);
        expect(el.querySelectorAll('[data-wn-del]')).toHaveLength(2);
    });
});

describe('confirmDeleteNote', () => {
    it('le texte de la note est échappé dans la question (le message est du HTML)', async () => {
        await ui.confirmDeleteNote(wnote('x', '1', { text: '<img src=x onerror=alert(1)>' }));
        expect(h.confirm.mock.calls[0][1]).toContain('&lt;img');
        expect(h.del).toHaveBeenCalledWith('x');
    });

    it('annulé : rien n\'est supprimé', async () => {
        h.confirm.mockImplementation(async () => false);
        expect(await ui.confirmDeleteNote(wnote('x', '1'))).toBe(false);
        expect(h.del).not.toHaveBeenCalled();
    });
});

describe('openWalkNotesList (menu)', () => {
    it('aucune note : un message, pas de fenêtre', async () => {
        await ui.openWalkNotesList({ onSee: vi.fn() });
        expect(h.open).not.toHaveBeenCalled();
        expect(h.toast).toHaveBeenCalled();
    });

    it('les notes de la destination, rangées ; « sans circuit » pour les autres', async () => {
        h.notes = [
            wnote('a', '2026-12-16T14:03:00'),
            wnote('b', '2026-12-18T10:42:00', { circuitId: 'c1', circuit: 'Belle-Motte' }),
            wnote('z', '2026-12-18T10:42:00', { mapId: 'charleroi' }),
        ];
        await ui.openWalkNotesList({ onSee: vi.fn() });
        expect(h.open).toHaveBeenCalledWith(expect.objectContaining({ title: 'Mes notes de balade' }));
        const titles = [...document.querySelectorAll('.wnl-group-title')].map(e => e.textContent);
        expect(titles).toHaveLength(2);
        expect(titles[0]).toContain('Belle-Motte');
        expect(titles[1]).toContain('sans circuit');
        expect(document.querySelectorAll('.wnl-note')).toHaveLength(2);
    });

    it('« Voir sur la carte » : la fenêtre se ferme, la note part à la carte', async () => {
        h.notes = [wnote('a', '2026-12-16T14:03:00')];
        const onSee = vi.fn();
        await ui.openWalkNotesList({ onSee });
        document.querySelector('[data-wn-see]').click();
        await settle();
        expect(h.close).toHaveBeenCalled();
        expect(onSee).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
    });

    it('« Supprimer » : la liste se rouvre s\'il reste des notes', async () => {
        h.notes = [wnote('a', '2026-12-16T14:03:00'), wnote('b', '2026-12-17T09:00:00')];
        await ui.openWalkNotesList({ onSee: vi.fn() });
        document.querySelector('[data-wn-del="a"]').click();
        await settle(); await settle();
        expect(h.del).toHaveBeenCalledWith('a');
        expect(h.open).toHaveBeenCalledTimes(2);
        expect(document.querySelectorAll('.hw-modal-overlay:last-of-type .wnl-note')).toHaveLength(1);
    });
});
