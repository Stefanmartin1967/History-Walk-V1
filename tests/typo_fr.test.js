import { describe, it, expect } from 'vitest';
import { nbspFr } from '../src/typo-fr.mjs';
import { renderDescriptionHtml } from '../src/description-format.mjs';

const show = (s) => nbspFr(s).replace(/\u00A0/g, '_');

describe('nbspFr — espaces insécables à l\'affichage', () => {
    it.each([
        ['la liberté ; il s\'est', 'la liberté_; il s\'est'],
        ['nouveau nom : « Musée Mémorial »', 'nouveau nom_: «_Musée Mémorial_»'],
        ['Vraiment ? Oui !', 'Vraiment_? Oui_!'],
        ['adulte 5 €, groupe 4 € par personne', 'adulte 5_€, groupe 4_€ par personne'],
        ['de 10 h 30 à 12 h', 'de 10_h_30 à 12_h'],
        ['au n° 3, à 8 km et 74 m', 'au n°_3, à 8_km et 74_m'],
    ])('%s', (input, expected) => expect(show(input)).toBe(expected));

    it('ne colle pas les mots ordinaires', () => {
        for (const s of ['11 officiers et 46 gradés', '10 hôpitaux, 3 mètres, 2 minutes', 'fait, puis (voir) : rien'.replace(' :', ',')]) {
            expect(show(s)).toBe(s);
        }
    });

    it('vide ou absent → chaîne vide', () => {
        expect(nbspFr(null)).toBe('');
        expect(nbspFr(undefined)).toBe('');
    });

    it('description : texte et gras corrigés, adresse du lien intacte', () => {
        const html = renderDescriptionHtml('**Tarif : 3 €** ; voir https://ex.be/a;b', (s) => s, 'noopener');
        expect(html).toContain('<strong>Tarif\u00A0: 3\u00A0€</strong>\u00A0; voir');
        expect(html).toContain('href="https://ex.be/a;b"');
    });
});
