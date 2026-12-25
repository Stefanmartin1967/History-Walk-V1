// events-global.js
// Listeners DOM globaux (desktop + mobile) qui ne rentrent ni dans le bus
// événementiel ni dans les setups spécifiques mobile/desktop. Aujourd'hui :
// les deux boutons de la barre circuit en haut de carte (vider, fermer).

import { clearCircuit } from './circuit.js';
import { state } from './state.js';
import { toggleCircuitCreationMode } from './ui-circuit-editor.js';
import { showConfirm } from './modal.js';
import { switchSidebarTab } from './ui-sidebar.js';

export function setupGlobalEventListeners() {
    const btnClear = document.getElementById('btn-clear-circuit');
    if (btnClear) btnClear.addEventListener('click', async () => {
        // Le circuit fermé, son onglet n'a plus rien à montrer (Stefan, 25/12/2026).
        if (await clearCircuit(true)) switchSidebarTab('explorer');
    });

    const btnClose = document.getElementById('close-circuit-panel-button');
    if (btnClose) {
        btnClose.addEventListener('click', async () => {
            if (state.currentCircuit.length > 0) {
                if (await showConfirm("Fermeture", "Voulez-vous vraiment fermer et effacer le brouillon du circuit ?", "Fermer", "Annuler", true)) {
                    await clearCircuit(false);
                    toggleCircuitCreationMode(false);
                }
            } else {
                toggleCircuitCreationMode(false);
            }
        });
    }
}
