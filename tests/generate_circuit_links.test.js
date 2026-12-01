// Tests du générateur de liens courts de circuits (scripts/generate-circuit-links.mjs).
// Helpers purs + génération complète dans un dossier temporaire.
import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    validateLinks,
    appUrl,
    frenchDistance,
    circuitSummary,
    renderCircuitLinkPage,
    generate,
} from '../scripts/generate-circuit-links.mjs';

const circuit = {
    id: 'HW-C1',
    name: 'Boucle autour du Rym Beach',
    distance: '8.4 km',
    description: '',
    poiIds: ['HW-A', 'HW-B', 'HW-A'],
};
const step = (id, name, photos = []) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [11, 33.8] },
    properties: { HW_ID: id, 'Nom du site FR': name, photos },
});

describe('validateLinks', () => {
    it('accepte des noms en minuscules, chiffres et tirets', () => {
        expect(() => validateLinks([{ nom: 'rym-beach', destination: 'djerba', circuit: 'HW-C1' }])).not.toThrow();
    });
    it('refuse majuscules, accents, espaces, tiret en bord', () => {
        for (const nom of ['Rym', 'mazraïa', 'rym beach', '-rym', 'rym-', '']) {
            expect(() => validateLinks([{ nom, destination: 'djerba', circuit: 'x' }])).toThrow(/invalide/);
        }
    });
    it('refuse un nom en double', () => {
        const l = { nom: 'rym', destination: 'djerba', circuit: 'x' };
        expect(() => validateLinks([l, { ...l }])).toThrow(/deux fois/);
    });
    it('exige destination et circuit', () => {
        expect(() => validateLinks([{ nom: 'rym', destination: 'djerba' }])).toThrow(/circuit/);
    });
});

describe('appUrl', () => {
    it('donne la destination, les étapes (boucle comprise) et le nom', () => {
        expect(appUrl('djerba', circuit)).toBe(
            '/?map=djerba&import=HW-A,HW-B,HW-A&name=Boucle%20autour%20du%20Rym%20Beach'
        );
    });
});

describe('circuitSummary', () => {
    it('distance à la française, départ d\'une boucle compté une fois', () => {
        expect(frenchDistance('8.4 km')).toBe('8,4 km');
        expect(circuitSummary(circuit, ['Rym Beach', 'Phare', 'Rym Beach']))
            .toBe('Circuit à pied de 8,4 km, 2 étapes : Rym Beach, Phare.');
    });
    it('la description du circuit passe en premier', () => {
        expect(circuitSummary({ ...circuit, description: 'Belle  balade.' }, ['A'])).toBe('Belle balade.');
    });
});

describe('renderCircuitLinkPage', () => {
    const html = renderCircuitLinkPage({
        nom: 'rym-beach', mapId: 'djerba', mapName: 'Djerba', circuit,
        steps: [step('HW-A', 'Rym Beach'), step('HW-B', 'Phare', ['photos/b.jpg'])],
        prelaunch: true,
    });
    it('porte la vignette Facebook (titre, photo de la 1re étape qui en a une, adresse courte)', () => {
        expect(html).toContain('<meta property="og:title" content="Boucle autour du Rym Beach — Djerba">');
        expect(html).toContain('<meta property="og:image" content="https://heripia.com/photos/b.jpg">');
        expect(html).toContain('<meta property="og:url" content="https://heripia.com/c/rym-beach/">');
    });
    it('renvoie vers l\'app et garde un bouton', () => {
        expect(html).toContain('location.replace("/?map=djerba&import=HW-A,HW-B,HW-A&name=Boucle%20autour%20du%20Rym%20Beach")');
        expect(html).toContain('class="cta" href="/?map=djerba&amp;import=HW-A,HW-B,HW-A&amp;name=Boucle%20autour%20du%20Rym%20Beach"');
    });
    it('noindex tant que le site est en prélancement', () => {
        expect(html).toContain('noindex');
    });
    it('échappe un nom de circuit hostile', () => {
        const evil = renderCircuitLinkPage({
            nom: 'x', mapId: 'djerba', mapName: 'Djerba',
            circuit: { ...circuit, name: '</script><b>"x' }, steps: [],
        });
        expect(evil).not.toContain('</script><b>');
        expect(evil).toContain('og-image.png');
    });
});

describe('generate', () => {
    function setup(liens) {
        const root = mkdtempSync(join(tmpdir(), 'hw-links-'));
        const pub = join(root, 'public');
        const dist = join(root, 'dist');
        mkdirSync(join(pub, 'circuits'), { recursive: true });
        mkdirSync(dist);
        writeFileSync(join(pub, 'destinations.json'), JSON.stringify({ maps: {
            djerba: { name: 'Djerba', file: 'djerba.geojson', status: 'published' },
            charleroi: { name: 'Wallonie', file: 'charleroi.geojson', status: 'draft' },
        } }));
        writeFileSync(join(pub, 'djerba.geojson'), JSON.stringify({ features: [step('HW-A', 'Rym Beach'), step('HW-B', 'Phare')] }));
        writeFileSync(join(pub, 'circuits', 'djerba.json'), JSON.stringify([circuit]));
        writeFileSync(join(pub, 'circuits', 'liens-courts.json'), JSON.stringify({ liens }));
        return { pub, dist };
    }
    it('écrit une page par lien valide, saute circuit supprimé et destination brouillon', () => {
        const { pub, dist } = setup([
            { nom: 'rym-beach', destination: 'djerba', circuit: 'HW-C1' },
            { nom: 'disparu', destination: 'djerba', circuit: 'HW-NONE' },
            { nom: 'brouillon', destination: 'charleroi', circuit: 'HW-C1' },
        ]);
        expect(generate({ publicDir: pub, distDir: dist })).toBe(1);
        expect(readFileSync(join(dist, 'c', 'rym-beach', 'index.html'), 'utf8')).toContain('Boucle autour du Rym Beach');
        expect(existsSync(join(dist, 'c', 'disparu'))).toBe(false);
        expect(existsSync(join(dist, 'c', 'brouillon'))).toBe(false);
    });
    it('arrête le build sur un nom mal formé', () => {
        const { pub, dist } = setup([{ nom: 'Rym Beach', destination: 'djerba', circuit: 'HW-C1' }]);
        expect(() => generate({ publicDir: pub, distDir: dist })).toThrow(/invalide/);
    });
});
