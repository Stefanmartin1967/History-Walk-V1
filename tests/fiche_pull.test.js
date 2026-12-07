// @vitest-environment jsdom

// fiche-pull.js — la fiche du téléphone qu'on baisse par son haut, quand elle
// vient de l'aperçu de la nouvelle carte (PR 6 du chantier « carte du
// téléphone », plan validé le 07/12/2026). Le câblage dans la fiche :
// ui_details_mobile_close.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { attachFichePull, detachFichePull } from '../src/fiche-pull.js';

let slot;
let sheet;
let onClose;

// Le doigt part de y = 100 et tire de dy px (vers le bas si positif) en ms
// millisecondes, depuis `from` (le haut de la fiche par défaut).
function drag(dy, { ms = 1500, from } = {}) {
    const target = from || slot.querySelector('.poi-mobile-header');
    const fire = (type, y, t) => {
        const e = new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 5, pointerType: 'touch', clientY: y });
        Object.defineProperty(e, 'timeStamp', { value: t });
        target.dispatchEvent(e);
    };
    fire('pointerdown', 100, 0);
    for (let i = 1; i <= 4; i++) fire('pointermove', 100 + (dy * i) / 4, (ms * i) / 4);
    fire('pointerup', 100 + dy, ms);
}

beforeEach(() => {
    document.body.innerHTML = '<div id="mobile-container"><div id="mobile-header-slot">'
        + '<div class="poi-mobile-header"><h1>Mosquée</h1><button id="details-close-btn">x</button></div>'
        + '</div></div>';
    slot = document.getElementById('mobile-header-slot');
    sheet = document.getElementById('mobile-container');
    onClose = vi.fn();
    attachFichePull(slot, sheet, onClose);
});

describe('attachFichePull', () => {
    it('une poignée en haut de la fiche (planche 06d) ; la toucher rend la carte', () => {
        const grip = slot.querySelector('.fiche-grip');
        expect(grip).not.toBeNull();
        expect(slot.firstElementChild).toBe(grip);
        expect(grip.getAttribute('aria-label')).toBe('Revenir à la carte');
        grip.click();
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('tirée vers le bas : elle suit le doigt, puis la carte revient', () => {
        drag(150);
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(sheet.style.transform).toBe('');
    });

    it('un peu : elle reprend sa place ; d\'un geste vif : la carte', () => {
        drag(40);
        expect(onClose).not.toHaveBeenCalled();
        expect(sheet.classList.contains('is-settling')).toBe(true);
        drag(40, { ms: 40 });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('les boutons du haut gardent leur toucher : un glissement parti de la croix ne tire pas', () => {
        drag(150, { from: document.getElementById('details-close-btn') });
        expect(onClose).not.toHaveBeenCalled();
    });

    it('redessiné pour un autre lieu : la poignée revient, le geste ne se double pas', () => {
        slot.innerHTML = '<div class="poi-mobile-header"><h1>Voisin</h1></div>';
        attachFichePull(slot, sheet, onClose);
        expect(slot.querySelectorAll('.fiche-grip')).toHaveLength(1);
        drag(150);
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('la fiche fermée : plus de poignée ni de geste', () => {
        detachFichePull(slot, sheet);
        expect(slot.querySelector('.fiche-grip')).toBeNull();
        expect(slot.classList.contains('can-pull')).toBe(false);
        drag(150);
        expect(onClose).not.toHaveBeenCalled();
    });
});
