// @vitest-environment jsdom
// Un lieu renommé suit dans le circuit ouvert (Stefan, 26/12/2026).
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../src/ui-details.js', () => ({ openDetailsPanel: vi.fn() }));
vi.mock('../src/modal.js', () => ({}));

import { DOM } from '../src/ui-dom.js';
import { refreshStepTexts } from '../src/circuit-view.js';

const place = (name, cat) => ({ properties: { 'Nom du site FR': name, 'Catégorie': cat }, geometry: { coordinates: [4, 50] } });
const row = (i, name, cat) => `<a class="cartel-step" data-index="${i}"><span class="cartel-step-num">${i + 1}</span>
    <span class="cartel-step-body"><span class="cartel-step-name">${name}</span>${cat ? `<span class="cartel-step-cat">${cat}</span>` : ''}</span></a>`;
const texts = () => [...DOM.circuitStepsList.querySelectorAll('.cartel-step-body')].map((b) => [...b.children].map((c) => c.textContent));

beforeEach(() => {
    document.body.innerHTML = `<div id="l">${row(0, 'Mosquée Braa')}${row(1, 'Sainte-Cathérine', 'Monument')}</div>`;
    DOM.circuitStepsList = document.getElementById('l');
});

describe('les étapes affichées suivent la fiche', () => {
    it('nom et catégorie changent, sans redessiner la liste', () => {
        const rows = [...DOM.circuitStepsList.children];
        const points = [place('Mosquée Braa', 'Mosquée'), place('Ancien puits <b>', 'Musée')];
        expect(refreshStepTexts(points)).toBe(true);
        expect(texts()).toEqual([['Mosquée Braa'], ['Ancien puits <b>', 'Musée']]);
        expect([...DOM.circuitStepsList.children]).toEqual(rows);
        expect(refreshStepTexts(points)).toBe(false); // rien de plus à changer
    });

    it('la catégorie disparaît quand le nom la dit', () => {
        refreshStepTexts([place('Mosquée Braa', 'Mosquée'), place('Musée Sainte-Catherine', 'Musée')]);
        expect(texts()[1]).toEqual(['Musée Sainte-Catherine']);
    });

    it('la zone est sous le nom, avant la catégorie', () => {
        const inZone = (name, cat, zone) => { const f = place(name, cat); f.properties.Zone = zone; return f; };
        refreshStepTexts([inZone('Église Saint-Pierre', 'Église', 'Montignies-sur-Sambre'), inZone('Kiosque Coton', 'Curiosité', 'Charleroi')]);
        expect(texts()).toEqual([['Église Saint-Pierre', 'Montignies-sur-Sambre'], ['Kiosque Coton', 'Charleroi · Curiosité']]);
        refreshStepTexts([inZone('Église Saint-Pierre', 'Église', 'Hors zone'), inZone('Kiosque Coton', 'Curiosité', 'A définir')]);
        expect(texts()).toEqual([['Église Saint-Pierre'], ['Kiosque Coton', 'Curiosité']]);
    });

    it('pas de circuit, pas de panneau : rien ne casse', () => {
        expect(refreshStepTexts([])).toBe(false);
        DOM.circuitStepsList = null;
        expect(refreshStepTexts([place('X', 'Musée')])).toBe(false);
    });
});
