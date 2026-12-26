// events-bus.js
// Listeners du bus événementiel métier (eventBus) — pas de DOM direct ici.
// Relie les événements logiques (data:filtered, circuit:request-*, data:apply-filters)
// à leurs handlers (render map/mobile, load/import circuit).
// La suppression d'un circuit n'y passe pas : le bouton du panneau appelle
// performCircuitDeletion directement (ui-circuit-editor.js).

import { eventBus } from './events.js';
import { isMobileView } from './mobile-state.js';
import { refreshMapMarkers } from './map.js';
import { populateCircuitsMenu } from './ui-filters.js';
import { refreshVisitedFromCircuits } from './visited-state.js';
import { loadCircuitById, clearCircuit, navigatePoiDetails, renderCircuitPanel, refreshCircuitNames } from './circuit.js';
import { state } from './state.js';
import { applyFilters } from './data.js';
import { getPoiProp } from './utils.js';
import { refreshStepsVisited } from './step-number.js';

export function setupEventBusListeners() {
    eventBus.on('data:filtered', (visibleFeatures) => {
        // Mobile : la carte du téléphone écoute elle-même data:filtered
        // (mobile-map.js : ses pastilles, l'écran d'un circuit, ses drapeaux).
        if (!isMobileView()) {
            refreshMapMarkers(visibleFeatures);
            // Un lieu marqué « visité » depuis sa fiche prend son rond vert dans
            // les étapes (avant le 25/12/2026, il fallait rouvrir le circuit).
            refreshStepsVisited(document.getElementById('circuit-panel'),
                (i) => getPoiProp(state.currentCircuit?.[i], 'vu'));
            // Un lieu renommé aussi (26/12/2026).
            refreshCircuitNames();
            // Anciens menus dropdown #zonesMenu / #categoriesMenu retirés en
            // PR 3 (refonte topbar). Le panneau de filtres unifié se rafraîchit
            // tout seul via son propre listener data:filtered.
        }
    });

    // i18n : la langue des noms patrimoniaux a changé → re-peindre les surfaces
    // visiteur qui affichent des noms de POI. La fiche ouverte se re-rend via
    // ui-details ; le segmenté topbar via topbar-v2. applyFilters() couvre les
    // marqueurs (PC) + les listes qui écoutent data:filtered (explorer PC, la
    // carte du téléphone). Reste le panneau circuit du PC (timeline), qui
    // n'écoute PAS data:filtered → on le re-rend explicitement.
    eventBus.on('patrimony:lang-changed', () => {
        applyFilters();
        if (!isMobileView() && state.currentCircuit && state.currentCircuit.length) {
            renderCircuitPanel();
        }
    });

    eventBus.on('circuit:request-load', async (id) => await loadCircuitById(id));
    eventBus.on('circuit:clear', (silent) => clearCircuit(silent));
    eventBus.on('circuit:navigate-poi', (dir) => navigatePoiDetails(dir));
    eventBus.on('circuit:list-updated', () => populateCircuitsMenu());
    // Un circuit supprimé (ou restauré) cesse (ou recommence) de rendre ses lieux
    // « visités » : on recalcule, et on rafraîchit la carte seulement si un lieu
    // a changé (le filtre « visités » en dépend). Cf. visited-state.js.
    eventBus.on('circuit:list-updated', () => {
        if (refreshVisitedFromCircuits()) applyFilters();
    });
    eventBus.on('data:apply-filters', () => applyFilters());
}
