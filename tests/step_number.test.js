// @vitest-environment jsdom
// Un lieu visité garde son numéro, dans un rond vert (step-number.js, 25/12/2026).
import { describe, it, expect, vi } from 'vitest';

vi.mock('leaflet', () => ({ default: { divIcon: (o) => o } }));

import { stepNumHtml, stepMarkerIcon, refreshStepsVisited } from '../src/step-number.js';

describe('le numéro d\'une étape', () => {
    it('visité : le numéro reste, et le mot se lit à voix haute', () => {
        document.body.innerHTML = stepNumHtml(3, true) + stepNumHtml(4, false);
        const [seen, other] = document.querySelectorAll('.cartel-step-num');
        expect([seen.textContent, seen.getAttribute('aria-label')]).toEqual(['3', '3, visité']);
        expect([other.textContent, other.hasAttribute('aria-label')]).toEqual(['4', false]);
    });

    it('sur la carte : vert, avec son numéro', () => {
        expect(stepMarkerIcon(3, true)).toMatchObject({ className: 'mmap-cs-mk is-done', html: '<span>3</span>' });
        expect(stepMarkerIcon(3, false).className).toBe('mmap-cs-mk');
    });

    it('une liste affichée suit un changement, dans les deux sens, sans être redessinée', () => {
        document.body.innerHTML = `<div id="l">${[0, 1].map((i) => `<a class="cartel-step" data-index="${i}">${stepNumHtml(i + 1, false)}</a>`).join('')}</div>`;
        const list = document.getElementById('l');
        const rows = [...list.children];
        refreshStepsVisited(list, (i) => i === 1);
        expect(rows.map((r) => r.classList.contains('is-done'))).toEqual([false, true]);
        expect(rows[1].textContent).toBe('2');
        expect(rows[1].firstChild.getAttribute('title')).toBe('Visité');
        refreshStepsVisited(list, () => undefined);
        expect(rows[1].classList.contains('is-done')).toBe(false);
        expect(rows[1].firstChild.hasAttribute('title')).toBe(false);
        expect([...list.children]).toEqual(rows);
        expect(() => refreshStepsVisited(null, () => true)).not.toThrow();
    });
});
