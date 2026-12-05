// @vitest-environment node

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { markFacebookAndroid } from '../src/in-app-browser.js';

// ============================================================================
// Dock dans le navigateur de Facebook sous Android (essai de Stefan du
// 05/12/2026, captures mesurées au pixel). env(safe-area-inset-bottom) y vaut
// la hauteur des boutons d'Android (~49 px), alors que la page s'arrête
// au-dessus d'eux. Le dock la comptait deux fois (#mobile-nav et #mobile-dock),
// d'où un vide d'environ 100 px sous ses boutons. Avec la classe posée au
// démarrage, il garde ses 4 px, comme dans Chrome.
// ============================================================================

const css = readFileSync(resolve(__dirname, '..', 'style/base.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({
    selectors: m[1].split(',').map(s => s.trim()),
    decls: m[2],
}));
const ruleFor = (selector) => rules.filter(r => r.selectors.includes(selector));
const paddingBottom = (decls) => decls.match(/(?:^|;)\s*padding-bottom\s*:\s*([^;]+)/)?.[1].trim();

describe('dock — navigateur de Facebook sous Android', () => {
    it('la classe posée par le JS est celle que lit le CSS', () => {
        const toggled = [];
        markFacebookAndroid({ classList: { toggle: (name, on) => toggled.push([name, on]) } }, { facebookAndroid: true });
        expect(toggled).toEqual([['hw-fb-android', true]]);
    });

    it('#mobile-dock : 4 px en bas, sans la marge annoncée', () => {
        const own = ruleFor('html.hw-fb-android #mobile-dock');
        expect(own.map(r => paddingBottom(r.decls))).toEqual(['4px !important']);
    });

    it('#mobile-nav : 4 px en bas, sans la marge annoncée', () => {
        const own = ruleFor('html.hw-fb-android #mobile-nav');
        expect(own.map(r => paddingBottom(r.decls))).toEqual(['4px']);
    });

    it("ailleurs, les deux règles d'origine gardent la marge (iPhone, Chrome plein écran)", () => {
        expect(ruleFor('#mobile-dock').map(r => paddingBottom(r.decls)).filter(Boolean))
            .toContain('calc(4px + env(safe-area-inset-bottom)) !important');
        expect(ruleFor('#mobile-nav').some(r => /env\(safe-area-inset-bottom\)/.test(r.decls))).toBe(true);
    });
});
