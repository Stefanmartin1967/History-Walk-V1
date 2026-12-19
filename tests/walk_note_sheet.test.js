// @vitest-environment jsdom
// walk_note_sheet.test.js — la feuille « Nouvelle note » (PR B1, 19/12/2026) :
// le texte de l'endroit, et la feuille qui grandit avec le texte.

import { describe, it, expect, vi } from 'vitest';

vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));

const { placeLabel, openWalkNoteSheet, isWalkNoteSheetOpen, closeWalkNoteSheet } = await import('../src/walk-note-sheet.js');

describe('placeLabel', () => {
    it('une position et sa précision', () => {
        expect(placeLabel({ latLng: [1, 2], accuracy: 6.4 }, false)).toBe('Endroit noté (± 6 m)');
        expect(placeLabel({ latLng: [1, 2], accuracy: 0.2 }, false)).toBe('Endroit noté (± 1 m)');
    });
    it('une position sans précision', () => {
        expect(placeLabel({ latLng: [1, 2] }, false)).toBe('Endroit noté');
    });
    it('pas encore de position : on la cherche, ou il n\'y en aura pas', () => {
        expect(placeLabel(null, true)).toBe('Recherche de l\'endroit…');
        expect(placeLabel(null, false)).toBe('Sans endroit (pas de position)');
    });
});

describe('openWalkNoteSheet', () => {
    it('la position trouvée après l\'ouverture remplace « Recherche de l\'endroit… » et part avec la note', async () => {
        document.body.innerHTML = '<div id="host"></div>';
        let found;
        const locate = () => new Promise((r) => { found = r; });
        const done = openWalkNoteSheet(document.getElementById('host'), { locate });
        const meta = () => document.querySelector('.wn-meta').textContent;
        expect(meta()).toContain('Recherche de l\'endroit…');
        found({ latLng: [33.8, 10.9], accuracy: 12 });
        await new Promise((r) => setTimeout(r, 0));
        expect(meta()).toContain('Endroit noté (± 12 m)');
        const area = document.querySelector('.wn-text');
        area.value = 'Un mot';
        area.dispatchEvent(new Event('input'));
        document.querySelector('[data-save]').click();
        expect(await done).toEqual({ text: 'Un mot', position: { latLng: [33.8, 10.9], accuracy: 12 } });
        expect(isWalkNoteSheetOpen()).toBe(false);
    });

    it('fermée de l\'extérieur (Retour) : rien', async () => {
        document.body.innerHTML = '<div id="host"></div>';
        const done = openWalkNoteSheet(document.getElementById('host'), {});
        expect(isWalkNoteSheetOpen()).toBe(true);
        closeWalkNoteSheet();
        expect(await done).toBeNull();
        expect(document.querySelector('.wn-layer')).toBeNull();
    });
});
