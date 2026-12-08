// Aides — pas de vocabulaire interne dans un texte destiné à tous (notes de
// test 4 et 5, 03/10/2026). « POI » est du jargon : on dit « lieu », et le
// groupe de photos sans lieu s'appelle « Sans lieu » (validé par Stefan le
// 11/10/2026). Une mention « Admin : … » n'a rien à faire dans une aide lue
// par un visiteur.
import { describe, it, expect } from 'vitest';
import * as help from '../src/help-content.js';

// Tout le texte d'une aide (titre, html, sections imbriquées), balises retirées.
const textOf = (v) => {
    if (typeof v === 'string') return v.replace(/<[^>]+>/g, ' ');
    if (Array.isArray(v)) return v.map(textOf).join(' ');
    if (v && typeof v === 'object') return Object.values(v).map(textOf).join(' ');
    return '';
};

const entries = Object.entries(help).filter(([, v]) => v && typeof v === 'object');

describe('aides — vocabulaire', () => {
    it('le module exporte bien des aides à vérifier', () => {
        expect(entries.length).toBeGreaterThan(10);
    });

    it.each(entries)('%s : ni « POI », ni mention « Admin »', (_, value) => {
        const text = textOf(value);
        expect(text).not.toMatch(/\bPOIs?\b/);
        expect(text).not.toMatch(/\(Admin\b/);
    });

    it.each(entries)('%s : plus de « visite guidée » (bouton « Que faire ? », 11/10/2026)', (_, value) => {
        const text = textOf(value);
        expect(text).not.toMatch(/visite guidée/i);
        expect(text).not.toMatch(/Importer photos GPS/);
    });
});

// La carte du téléphone (PR 8c, textes validés par Stefan le 08/12/2026) :
// l'aide décrit la carte d'ouverture, le bouton « Suivre ce circuit » et le
// guidage vers le départ ; plus la carte à part du bouton « Carte ».
describe('aide « Utiliser Mes circuits » — le téléphone', () => {
    const phone = () => textOf(help.GUIDE_MES_CIRCUITS.sections[5]).replace(/\s+/g, ' ');

    it('la carte d\'ouverture, « Suivre ce circuit », le départ, l\'icône de position', () => {
        const t = phone();
        expect(t).toContain('Sur téléphone, Heripia s\'ouvre sur la carte');
        expect(t).toContain('« Suivre ce circuit »');
        expect(t).toContain('« Départ à 2,1 km, vers l\'est »');
        expect(t).toContain('icône de position');
    });

    it('plus de bouton « Carte » ni de « carte plein écran »', () => {
        const t = phone();
        expect(t).not.toContain('« Carte »');
        expect(t).not.toContain('plein écran');
    });
});
