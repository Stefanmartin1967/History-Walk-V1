// @vitest-environment node
// Protection avant de retirer le noindex (décisions de Stefan, 27/12/2026).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stamp } from '../scripts/stamp-data-license.mjs';

const read = (p) => readFileSync(resolve(__dirname, '..', p), 'utf8');

describe('robots.txt', () => {
    const lines = read('public/robots.txt').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
    const split = lines.indexOf('Disallow: /');
    const refused = lines.slice(0, split).map((l) => l.replace('User-agent: ', ''));

    it("refuse les robots d'entraînement", () => {
        for (const bot of ['GPTBot', 'ClaudeBot', 'Google-Extended', 'Applebot-Extended', 'CCBot']) expect(refused).toContain(bot);
    });

    it('laisse la recherche, les citations et les aperçus Facebook', () => {
        for (const bot of ['Googlebot', 'bingbot', 'Applebot', 'facebookexternalhit', 'OAI-SearchBot', 'Claude-SearchBot', 'PerplexityBot', '*']) {
            expect(refused).not.toContain(bot);
        }
        expect(lines.slice(split + 1)).toEqual(['User-agent: *', 'Disallow:']);
    });
});

describe('licence des fichiers de données', () => {
    it.each(['djerba.geojson', 'charleroi.geojson', 'hammamet.geojson', 'djerba-zones.geojson', 'charleroi-zones.geojson', 'hammamet-zones.geojson'])(
        '%s : mention posée, lieux inchangés', (file) => {
            const text = read(`public/${file}`);
            const out = JSON.parse(stamp(text, file));
            expect(out.attribution).toContain('https://www.openstreetmap.org/copyright');
            expect(out.license).toContain('odbl');
            expect(out.features).toEqual(JSON.parse(text).features);
        });

    it('un fichier au début inattendu arrête la construction', () => {
        expect(() => stamp('{"features":[]}', 'x.geojson')).toThrow(/licence/);
    });
});

describe('textes', () => {
    it("OpenStreetMap renvoie à sa page de droits, et plus de « propriété exclusive »", () => {
        for (const f of ['src/legal-modal.js', 'public/conditions.html', 'scripts/generate-poi-pages.mjs']) {
            expect(read(f)).toContain('https://www.openstreetmap.org/copyright');
            expect(read(f)).not.toContain('propriété exclusive');
        }
    });

    it("la politique du site autorise l'adresse de « Plan »", () => {
        expect(read('index.html').split('https://tile.openstreetmap.org').length).toBe(3);
        for (const f of ['src/map.js', 'src/google-sync-ui.js', 'src/admin-control-ui.js']) {
            expect(read(f)).not.toContain('{s}.tile.openstreetmap.org');
        }
    });
});
