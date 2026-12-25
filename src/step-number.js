// step-number.js — le numéro d'une étape, dans les listes et sur la carte.
//
// Un lieu visité garde son numéro, dans un rond vert (idée de Stefan,
// 25/12/2026 : « Le numéro suffit »). Avant, une coche prenait sa place : on ne
// savait plus quelle étape on regardait.

import L from 'leaflet';

/** Une liste déjà affichée suit un lieu marqué « visité », sans être redessinée. */
export function refreshStepsVisited(listEl, isVisited) {
    listEl?.querySelectorAll('.cartel-step[data-index]').forEach((step) => {
        const i = Number(step.dataset.index);
        const visited = !!isVisited(i);
        if (step.classList.contains('is-done') === visited) return;
        step.classList.toggle('is-done', visited);
        const num = step.querySelector('.cartel-step-num');
        if (num) num.outerHTML = stepNumHtml(i + 1, visited);
    });
}

/** Le rond d'une étape dans une liste (vert : `.cartel-step.is-done`, cartel.css). */
export function stepNumHtml(n, visited) {
    // La couleur seule ne se lit pas à voix haute : le mot l'accompagne.
    const said = visited ? ` role="img" aria-label="${n}, visité" title="Visité"` : '';
    return `<span class="cartel-step-num"${said}>${n}</span>`;
}

/** Le même, sur la carte du téléphone (vert : `.mmap-cs-mk.is-done`, mobile-map.css). */
export function stepMarkerIcon(n, visited) {
    return L.divIcon({
        className: `mmap-cs-mk${visited ? ' is-done' : ''}`,
        html: `<span>${n}</span>`,
        iconSize: [28, 28],
    });
}
