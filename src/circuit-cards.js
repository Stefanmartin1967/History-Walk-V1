// circuit-cards.js — la carte d'un circuit dans une liste du téléphone : la
// page « Mes Circuits » (mobile-circuits.js) et le tiroir de la carte d'essai
// (circuit-drawer.js). Sortie de mobile-circuits.js à la PR 3 du chantier
// « carte du téléphone » (07/12/2026), sans rien changer à la page.

import { state } from './state.js';
import { escapeHtml } from './utils.js';
import { isCircuitTested } from './circuit.js';
import { handleCircuitVisitedToggle } from './circuit-actions.js';
import { formatUnseenLabel } from './circuit-list-service.js';

/**
 * La carte d'un circuit : son nom, la coche « fait », ses lieux, ses km, sa
 * zone, le resto, les lieux non vus d'un circuit fait, « Officiel ».
 * @param {object} circuit circuit enrichi (getProcessedCircuits)
 * @returns {string}
 */
export function circuitCardHtml(circuit) {
    const displayName = circuit.name
        .replace(/^(Circuit de |Boucle de )/i, '');
    const isDone = circuit._isCompleted;
    const isActive = state.activeCircuitId === circuit.id;
    const isTested = circuit.isOfficial && isCircuitTested(circuit.id);
    const flag = circuit.isOfficial
        ? (isTested ? 'verified' : 'official')
        : 'none';
    const flagText = flag === 'verified' ? 'OFFICIEL · VÉRIFIÉ'
                  : flag === 'official' ? 'OFFICIEL'
                  : '';
    const kmNum = (circuit._distDisplay || '').replace(/\s*km\s*$/i, '');

    return `
                <article class="mc-card${isDone ? ' is-done' : ''}${isActive ? ' is-active' : ''}" data-flag="${flag}" data-id="${circuit.id}" role="button" tabindex="0">
                    <div class="mc-line1">
                        <h3 class="mc-title">${escapeHtml(displayName)}</h3>
                        <button type="button" class="mc-done mobile-toggle-visited" data-id="${circuit.id}" data-visited="${isDone}" aria-label="${isDone ? 'Marquer comme non fait' : 'Marquer comme fait'}" title="${isDone ? 'Marquer comme non fait' : 'Marquer comme fait'}">
                            <i data-lucide="${isDone ? 'check-circle' : 'circle'}"></i>
                        </button>
                    </div>
                    <div class="mc-meta">
                        <span class="mc-stat"><b>${circuit._poiCount}</b> lieu${circuit._poiCount > 1 ? 'x' : ''}</span>
                        <span class="mc-stat"><b>${kmNum}</b> km</span>
                        ${circuit._zoneName ? `<span class="mc-zone">${escapeHtml(circuit._zoneName)}</span>` : ''}
                        ${circuit._hasRestaurant ? `<span class="mc-resto"><i data-lucide="utensils"></i>Resto</span>` : ''}
                        ${formatUnseenLabel(circuit) ? `<span class="mc-unseen">${formatUnseenLabel(circuit)}</span>` : ''}
                    </div>
                    ${flagText ? `<div class="mc-flag"><span class="dot"></span>${flagText}</div>` : ''}
                </article>
            `;
}

/**
 * Les cartes d'une liste : un toucher ouvre le circuit ; la coche « fait » le
 * marque fait ou non fait, après confirmation ; Entrée ou Espace sur la carte
 * valent un toucher.
 * @param {HTMLElement} root
 * @param {object} handlers
 * @param {(id: string) => (void|Promise<void>)} handlers.onOpen
 * @param {() => void} handlers.onToggled la coche a changé : la liste se redessine
 */
export function bindCircuitCards(root, { onOpen, onToggled }) {
    root.querySelectorAll('.mc-card').forEach(card => {
        card.addEventListener('click', async (e) => {
            const toggleBtn = e.target.closest('.mobile-toggle-visited');
            if (toggleBtn) {
                e.stopPropagation();
                const id = toggleBtn.dataset.id;
                const isVisited = toggleBtn.dataset.visited === 'true';
                const result = await handleCircuitVisitedToggle(id, isVisited);
                if (result.success) {
                    onToggled();
                }
                return;
            }
            if (e.target.closest('a')) return;
            await onOpen(card.dataset.id);
        });
        // La carte porte role="button" mais n'avait pas de handler clavier
        // (audit AC8 — patron à moitié câblé) : Enter/Espace = clic.
        card.addEventListener('keydown', (e) => {
            // Seulement si le focus est sur la carte elle-même : un Enter sur
            // le toggle « fait » interne doit garder son activation native.
            if (e.target !== card) return;
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                card.click();
            }
        });
    });
}
