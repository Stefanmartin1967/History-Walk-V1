// walk-note-sheet.js — la feuille « Nouvelle note » (« Saisie sur le terrain »,
// PR B1 ; Design 1C choisi par Stefan le 19/12/2026).
//
// Une feuille qui monte du bas, sur la carte (pendant le suivi ou non) : le
// texte, puis l'endroit, l'heure et le circuit suivi, ajoutés tout seuls ;
// Annuler / Enregistrer. Elle grandit avec le texte, jusqu'en haut de l'écran
// si besoin, sans bouton « agrandir » (décidé le 19/12).
//
// Clavier : sur Android, il couvre le bas de la page sans la raccourcir. La
// feuille remonte au-dessus de lui (visualViewport, comme la recherche de la
// carte, map-search.js).
//
// Ce module ne fait que la saisie : l'enregistrement et l'envoi sont dans
// walk-notes.js, le branchement (boutons, Retour) dans mobile-map.js.

import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';

let _el = null;
let _finish = null;
let _vvHandler = null;

export const isWalkNoteSheetOpen = () => !!_el;

function timeLabel(now) {
    return now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function dayLabel(now) {
    return now.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

/** Le texte de l'endroit, selon la position connue. */
export function placeLabel(position, searching) {
    if (position?.latLng) {
        return Number.isFinite(position.accuracy)
            ? `Endroit noté (± ${Math.max(1, Math.round(position.accuracy))} m)`
            : 'Endroit noté';
    }
    return searching ? 'Recherche de l\'endroit…' : 'Sans endroit (pas de position)';
}

/**
 * Ouvre la feuille.
 * @param {HTMLElement} host  la carte mobile (son calque d'interface)
 * @param {{circuitName?: string|null, position?: {latLng: number[], accuracy?: number}|null,
 *          locate?: () => Promise<{latLng: number[], accuracy?: number}|null>,
 *          now?: Date}} opts
 * @returns {Promise<{text: string, position: object|null}|null>} null : annulée
 */
export function openWalkNoteSheet(host, { circuitName = null, position = null, locate = null, now = new Date() } = {}) {
    closeWalkNoteSheet();
    return new Promise((resolve) => {
        let pos = position?.latLng ? position : null;
        let searching = !pos && typeof locate === 'function';

        const el = document.createElement('div');
        el.className = 'wn-layer';
        el.innerHTML = `
            <div class="wn-scrim" data-scrim></div>
            <div class="wn-sheet" role="dialog" aria-modal="true" aria-labelledby="wn-title">
                <div class="wn-grip" aria-hidden="true"></div>
                <label class="wn-title" id="wn-title" for="wn-text"><i data-lucide="notebook-pen"></i>Nouvelle note</label>
                <textarea class="wn-text" id="wn-text" rows="3" enterkeyhint="enter"
                    placeholder="Un passage barré, un lieu à ajouter au circuit…"></textarea>
                <div class="wn-meta">
                    <span><i data-lucide="map-pin"></i><span data-place></span></span>
                    <span><i data-lucide="clock"></i>${escapeHtml(timeLabel(now))}</span>
                    <span><i data-lucide="route"></i>${circuitName
                        ? escapeHtml(circuitName)
                        : `Sans circuit · ${escapeHtml(dayLabel(now))}`}</span>
                </div>
                <div class="wn-acts">
                    <button type="button" class="wn-btn" data-cancel>Annuler</button>
                    <button type="button" class="wn-btn is-primary" data-save disabled>Enregistrer</button>
                </div>
            </div>
        `;
        host.appendChild(el);
        createIcons({ icons: appIcons, root: el });
        _el = el;

        const text = el.querySelector('.wn-text');
        const save = el.querySelector('[data-save]');
        const place = el.querySelector('[data-place]');
        const sheet = el.querySelector('.wn-sheet');
        const showPlace = () => { place.textContent = placeLabel(pos, searching); };
        showPlace();

        // La feuille grandit avec le texte ; au-delà de la hauteur visible, le
        // texte défile dans son champ.
        const grow = () => {
            text.style.height = 'auto';
            text.style.height = `${text.scrollHeight}px`;
        };
        text.addEventListener('input', () => {
            save.disabled = !text.value.trim();
            grow();
        });

        _finish = (value) => {
            if (!_el) return;
            unbindKeyboard();
            _el.remove();
            _el = null;
            _finish = null;
            resolve(value);
        };
        el.querySelector('[data-cancel]').addEventListener('click', () => _finish?.(null));
        // Un toucher à côté ne jette pas un texte commencé.
        el.querySelector('[data-scrim]').addEventListener('click', () => {
            if (!text.value.trim()) _finish?.(null);
        });
        save.addEventListener('click', () => {
            const value = text.value.trim();
            if (value) _finish?.({ text: value, position: pos });
        });

        bindKeyboard(sheet);
        text.focus();

        if (searching) {
            locate().then((found) => {
                if (!_el || _el !== el) return;
                searching = false;
                if (found?.latLng) pos = found;
                showPlace();
            }, () => {
                if (!_el || _el !== el) return;
                searching = false;
                showPlace();
            });
        }
    });
}

/** Ferme la feuille sans rien garder (Retour, fin de la carte). */
export function closeWalkNoteSheet() {
    _finish?.(null);
}

function bindKeyboard(sheet) {
    const vv = window.visualViewport;
    if (!vv) return;
    _vvHandler = () => {
        const layer = sheet.parentElement;
        if (!layer) return;
        const box = layer.getBoundingClientRect();
        const hidden = Math.max(0, box.bottom - (vv.offsetTop + vv.height));
        sheet.style.bottom = hidden ? `${Math.round(hidden)}px` : '';
        sheet.style.maxHeight = `${Math.round(Math.min(box.height, vv.height) - 12)}px`;
    };
    vv.addEventListener('resize', _vvHandler);
    vv.addEventListener('scroll', _vvHandler);
    _vvHandler();
}

function unbindKeyboard() {
    const vv = window.visualViewport;
    if (vv && _vvHandler) {
        vv.removeEventListener('resize', _vvHandler);
        vv.removeEventListener('scroll', _vvHandler);
    }
    _vvHandler = null;
}
