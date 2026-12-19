import { describe, it, expect } from 'vitest';
import { renderMedal, medalDefsMarkup } from '../src/carnet-medal.js';

// Le médaillon de « Mon Carnet de Voyage » (PR 2 de la refonte du 19/12/2026).
// Que chaque rang ait son dessin : vérifié dans statistics.test.js (rangs importés là).

describe('le médaillon du Carnet', () => {
    it('frappe l\'animal dans la matière', () => {
        const svg = renderMedal({ animal: 'loup', material: 'argent', label: "Loup d'Argent" });
        expect(svg).toContain('url(#hwm-g-argent-fld)');
        expect(svg).toContain('href="#hwm-an-loup"');
        expect(svg).toContain('aria-label="Loup d\'Argent"');
        expect(svg).not.toContain('<text'); // pas de carats
    });

    it('les carats sur le Diamant', () => {
        const svg = renderMedal({ animal: 'phenix', material: 'diamant', carats: 2 });
        expect(svg).toMatch(/<text[^>]*>2<\/text>/);
        expect(svg).toContain('href="#hwm-facets"');
    });

    it('niveau zéro : le disque en pointillés, aux couleurs du thème', () => {
        const svg = renderMedal({});
        expect(svg).toContain('class="hwm-zero-disc"');
        expect(svg).not.toContain('url(#hwm-g-');
    });

    it('marcheur sans lieu vu : la silhouette seule ; lieux sans circuit : la pièce seule', () => {
        expect(renderMedal({ animal: 'colibri' })).toContain('class="hwm-zero-animal"');
        const coin = renderMedal({ material: 'bois' });
        expect(coin).toContain('url(#hwm-g-bois-fld)');
        expect(coin).not.toContain('hwm-an-');
    });

    it('aucun style="…" (CSP sans unsafe-inline)', () => {
        expect(renderMedal({ animal: 'ours', material: 'emeraude' })).not.toContain('style=');
        expect(renderMedal({})).not.toContain('style=');
        expect(medalDefsMarkup()).not.toContain('style=');
    });
});
