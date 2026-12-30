// src/typo-fr.mjs
// ============================================================================
// Espaces insécables du français, posées À L'AFFICHAGE seulement : les textes
// saisis gardent leurs espaces simples (recherche, contrôle du Gabarit, export).
// Sans elles, un « ; » ou un « € » pouvait passer seul au début de la ligne
// suivante (constaté par Stefan le 30/12/2026).
//
// Module pur (zéro DOM) : partagé par l'app et scripts/generate-poi-pages.mjs.
// Ne jamais l'appliquer à une URL.
// ============================================================================

const NBSP = '\u00A0';

/**
 * @param {string} text texte brut, avant échappement HTML
 * @returns {string}
 */
export function nbspFr(text) {
    return String(text ?? '')
        .replace(/ +(?=[;:!?»])/g, NBSP)
        .replace(/« +/g, `«${NBSP}`)
        .replace(/(\d) (?=(?:€|%|(?:TND|EUR|km|m|cm|ha|h|min)(?![\p{L}\p{N}])))/gu, `$1${NBSP}`)
        .replace(/(\d\u00A0h) (?=\d)/g, `$1${NBSP}`)
        .replace(/([nN]°) (?=\d)/g, `$1${NBSP}`);
}
