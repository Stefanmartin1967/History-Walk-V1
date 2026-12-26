// tts.js — Text-To-Speech (lecture vocale d'un texte via window.speechSynthesis).
// Utilisé par le bouton "Lire" de la fiche POI (ui-details.js) et par celui de
// l'aperçu d'un lieu sur le téléphone (place-sheet.js).
//
// La voix suit le lieu (Stefan, 26/12/2026) : passer de l'aperçu à la fiche, ou
// en revenir, ne la coupe pas ; passer à un autre lieu, ou tout fermer, l'arrête.
import { showToast } from './toast.js';

const ICON_READ = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`;
const ICON_STOP = `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`;

let _button = null;  // le bouton qui montre la lecture en cours
let _placeId = null; // le lieu qu'on lit
let _current = null; // la lecture en cours

const setIcon = (icon) => { if (_button) _button.innerHTML = icon; };

/**
 * Lit un texte, ou arrête la lecture en cours.
 * @param {string} text
 * @param {HTMLElement|null} button son icône suit la lecture
 * @param {string|null} [placeId] le lieu décrit (cf. followPlace)
 */
export function speakText(text, button, placeId = null) {
    if (!window.speechSynthesis) {
        showToast("Synthèse vocale non supportée.", "warning");
        return;
    }

    if (window.speechSynthesis.speaking) {
        window.speechSynthesis.cancel();
        _button = button;
        setIcon(ICON_READ);
        _placeId = null;
        return;
    }

    if (!text || text.trim() === '') {
        showToast("Le champ est vide.", "info");
        return;
    }

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'fr-FR';
    _button = button;
    _placeId = placeId;

    // La fin d'une lecture arrêtée peut arriver après le début de la suivante.
    const current = {};
    _current = current;
    const over = () => { if (_current === current) { setIcon(ICON_READ); _placeId = null; } };
    utterance.onstart = () => { if (_current === current) setIcon(ICON_STOP); };
    utterance.onend = over;
    utterance.onerror = over;

    window.speechSynthesis.speak(utterance);
}

/**
 * Un lieu s'affiche (l'aperçu ou la fiche), avec son bouton : la lecture de ce
 * lieu continue et ce bouton la montre ; celle d'un autre lieu s'arrête.
 * @param {string|null} placeId null : plus aucun lieu affiché
 * @param {HTMLElement|null} [button]
 */
export function followPlace(placeId, button = null) {
    if (!window.speechSynthesis?.speaking) return;
    if (placeId === null || _placeId !== placeId) {
        window.speechSynthesis.cancel();
        setIcon(ICON_READ);
        _placeId = null;
        return;
    }
    if (button) {
        _button = button;
        setIcon(ICON_STOP);
    }
}
