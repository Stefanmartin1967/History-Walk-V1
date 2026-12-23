/**
 * ui-circuit-page-events.js
 * Handlers V2 pour l'onglet Circuit (consultation + création).
 * Branchés au boot via initCircuitPageEvents().
 *
 * Couvre :
 * - Toggle mode sélection (crosshair button + dismiss banner + empty state CTA)
 * - Marquer fait (consultation)
 * - Cacher / Réafficher le circuit (toggle eye-off/eye)
 * - Télécharger GPX (consultation)
 * - Bascule modifier (consultation perso → création)
 * - Transport accordion (toggle + summary auto)
 * - Édition inline titre (double-clic + bouton crayon)
 * - Édition inline description (placeholder + double-clic)
 */

import { state, setCustomDraftName } from './state.js';
import { DOM } from './ui-dom.js';
import { saveCircuitDraft, isCircuitCompleted } from './circuit.js';
import { updateTransportSummary } from './circuit-view.js';
import { handleCircuitVisitedToggle, warnIfNameTaken } from './circuit-actions.js';
import { persistCircuit } from './circuit-store.js';
import { getPoiId } from './data.js';
import { setCircuitHidden } from './circuit-actions.js';
import { generateAndDownloadGPX } from './gpx.js';
import { showToast } from './toast.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { eventBus } from './events.js';
import { getActiveCircuit, findCircuitById, canEditCircuitInPlace } from './circuit-lookup.js';
import { stripCircuitSignature } from './circuit-description.js';

let inited = false;

export function initCircuitPageEvents() {
    if (inited) return;
    inited = true;

    initMarkDone();
    initMaskListing();
    initDownloadGpx();
    initGpxStudioConsultVisibility();
    // initModifyCircuit() : déjà branché par ui-circuit-editor.js via convertToDraft()
    initTransportAccordion();
    initTitleEdit();
    initDescriptionEdit();
    initEmptyStateCTA();

    // Sync de l'UI quand l'état change. Note : les anciens listeners
    // `circuit:changed` ont été retirés 15/05/2026 (event jamais émis nulle
    // part dans le code — listener fantôme). Le refresh des boutons passe
    // exclusivement par `circuit:list-updated`, qui est largement émis
    // (chargement de circuit, modification, suppression, mark-done, etc.).
    eventBus.on('circuit:list-updated', updateMarkDoneState);
    eventBus.on('circuit:list-updated', updateMaskListingState);
    // Bouton « Ouvrir dans GPX Studio » consult : à toggler dès qu'un circuit
    // change d'état (réel ↔ vol d'oiseau). circuit:updated est aussi émis sur
    // chaque ajout/retrait de POI mais c'est OK (lecture cheap d'un attribut).
    eventBus.on('circuit:list-updated', updateGpxStudioConsultVisibility);
    window.addEventListener('circuit:updated', updateGpxStudioConsultVisibility);
}

/* ============================================================
   (Section "Toggle trace visible/masquée" retirée 15/05/2026 : btn-toggle-trace
   émettait `circuit:toggle-trace-visibility` mais aucun listener n'écoutait
   cet event — le clic n'avait aucun effet observable malgré l'apparence d'un
   bouton câblé. Feature jugée sans utilité par Stefan, supprimée intégralement
   HTML + handler en cleanup A6.)
   ============================================================ */

/* ============================================================
   3. MARQUER FAIT (consultation)
   ============================================================ */

function initMarkDone() {
    const btn = document.getElementById('btn-mark-done');
    if (!btn) return;

    btn.addEventListener('click', async (e) => {
        e.preventDefault();
        if (!state.activeCircuitId) return;

        // État « fait » de l'UTILISATEUR (isCircuitCompleted), pas le badge « testé »
        // posé par l'admin : un visiteur qui cochait voyait le bouton rester sur
        // « Marquer comme fait » et se faisait reproposer de tout cocher (11/11/2026).
        const isDone = isCircuitCompleted(getActiveCircuit());
        const result = await handleCircuitVisitedToggle(state.activeCircuitId, isDone);

        if (result.success) {
            updateMarkDoneState();
            eventBus.emit('circuit:list-updated');
        }
    });

    updateMarkDoneState();
}

function updateMarkDoneState() {
    const btn = document.getElementById('btn-mark-done');
    if (!btn) return;

    if (!state.activeCircuitId) {
        btn.classList.remove('is-done');
        return;
    }

    const done = isCircuitCompleted(getActiveCircuit());
    btn.classList.toggle('is-done', done);
    btn.title = done ? 'Marquer comme non fait' : 'Marquer comme fait';
}

/* ============================================================
   3bis. CACHER / RÉAFFICHER LE CIRCUIT (consultation, toggle PR3)
   ============================================================ */

function initMaskListing() {
    const btn = document.getElementById('btn-mask-listing');
    if (!btn) return;

    btn.addEventListener('click', async () => {
        if (!state.activeCircuitId) return;
        const id = String(state.activeCircuitId);
        const isCurrentlyHidden = (state.hiddenCircuitIds || []).includes(id);

        if (isCurrentlyHidden) {
            await setCircuitHidden(id, false);
            showToast('Circuit réaffiché dans la liste.', 'success', 2500);
        } else {
            const circuit = getActiveCircuit();
            const name = circuit?.name || 'circuit';

            await setCircuitHidden(id, true);
            showToast(`« ${name} » caché de la liste.`, 'success', 5000, {
                label: 'Annuler',
                onClick: () => setCircuitHidden(id, false)
            });
        }
    });

    updateMaskListingState();
}

function updateMaskListingState() {
    const btn = document.getElementById('btn-mask-listing');
    if (!btn) return;

    const id = state.activeCircuitId ? String(state.activeCircuitId) : null;
    const isHidden = id ? (state.hiddenCircuitIds || []).includes(id) : false;

    btn.classList.toggle('is-hidden-circuit', isHidden);
    btn.title = isHidden ? 'Réafficher ce circuit' : 'Cacher ce circuit';

    const icon = btn.querySelector('i[data-lucide]');
    if (icon) {
        // PR4 (15/05/2026) : paire eye-off (cacher) / eye (réafficher) — plus
        // sémantique que la paire bookmark-x / bookmark utilisée en PR3 qui
        // évoquait un favori plutôt qu'une action d'affichage.
        icon.setAttribute('data-lucide', isHidden ? 'eye' : 'eye-off');
        createIcons({ icons: appIcons, root: btn });
    }
}

/* ============================================================
   3ter. TÉLÉCHARGER GPX (consultation, A3 — 15/05/2026)
   Câble btn-download-gpx précédemment orphelin. Réutilise
   generateAndDownloadGPX(gpx.js) qui gère :
   - Le cas avec realTrack chargé (officiel après loadCircuitById, ou perso)
   - Le cas « vol d'oiseau » si realTrack absent (rare en consultation car la
     fiche a chargé la trace via loadCircuitById) : <trkpt> aux vraies coords
     des POIs, GPX Studio route ensuite (plus de pré-snap routier)
   ============================================================ */

function initDownloadGpx() {
    const btn = document.getElementById('btn-download-gpx');
    if (!btn) return;

    btn.addEventListener('click', async () => {
        if (!state.activeCircuitId) return;

        const circuit = getActiveCircuit();
        if (!circuit) {
            showToast('Circuit introuvable.', 'error');
            return;
        }

        // Reconstruit l'array de features POIs (même ordre que circuit.poiIds)
        const features = (circuit.poiIds || [])
            .map(pid => state.loadedFeatures.find(f => getPoiId(f) === pid))
            .filter(Boolean);

        if (features.length === 0) {
            showToast('Aucun lieu trouvé pour ce circuit.', 'error');
            return;
        }

        try {
            await generateAndDownloadGPX(
                features,
                circuit.id,
                circuit.name || 'Circuit',
                circuit.description || '',
                circuit.realTrack
            );
        } catch (err) {
            console.error('[circuit-page-events] generateAndDownloadGPX failed', err);
            showToast('Erreur lors du téléchargement du GPX.', 'error');
        }
    });
}

/* ============================================================
   3quater. OUVRIR DANS GPX STUDIO (consultation, conditionnel vol d'oiseau)
   PR 5/5 chantier drapeaux v2 — remet le lien disparu d'une refonte
   antérieure (cf. reference_no_gpx_studio_link). Visible UNIQUEMENT si le
   circuit en consultation n'a pas de realTrack (= vol d'oiseau à router).
   Le bouton est un <a href="https://gpx.studio/fr/app" target="_blank">,
   pas besoin de handler click — juste toggle de visibilité.

   GPX Studio reste un outil EXTERNE (pas d'intégration logicielle, cf.
   reference_no_gpx_studio_link). L'admin télécharge son GPX via le bouton
   voisin « Télécharger GPX » puis le drag-and-drop dans GPX Studio.
   ============================================================ */

function initGpxStudioConsultVisibility() {
    // Setup initial : caché par défaut (is-hidden dans le HTML).
    updateGpxStudioConsultVisibility();
}

function updateGpxStudioConsultVisibility() {
    const btn = document.getElementById('btn-open-gpx-studio-consult');
    if (!btn) return;

    // Visible UNIQUEMENT en consultation d'un circuit actif sans realTrack.
    // Hors consultation, data-show="consult" + le CSS du panneau circuit
    // gèrent déjà le hiding via data-mode. Mais on garantit is-hidden si
    // realTrack présent (cas où data-show="consult" serait actif).
    let shouldHide = true;
    if (state.activeCircuitId) {
        const circuit = getActiveCircuit();
        // Vol d'oiseau = realTrack absent ou vide → on AFFICHE le bouton.
        if (circuit && (!circuit.realTrack || circuit.realTrack.length === 0)) {
            shouldHide = false;
        }
    }
    btn.classList.toggle('is-hidden', shouldHide);
}

/* ============================================================
   4. (Modifier) — déjà géré par ui-circuit-editor.js via convertToDraft()
   ============================================================ */

/* ============================================================
   5. TRANSPORT ACCORDION
   ============================================================ */

function initTransportAccordion() {
    const head = document.getElementById('transport-toggle');
    const transport = document.getElementById('circuit-transport');
    if (!head || !transport) return;

    head.addEventListener('click', (e) => {
        e.preventDefault();
        const open = transport.getAttribute('data-open') === 'true';
        transport.setAttribute('data-open', open ? 'false' : 'true');
    });

    // Update summary quand les inputs changent
    const ids = ['transport-aller-temps', 'transport-aller-cout', 'transport-retour-temps', 'transport-retour-cout'];
    ids.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => {
                updateTransportSummary();
                saveCircuitDraft();
            });
        }
    });

    updateTransportSummary();
}

/* ============================================================
   6. ÉDITION INLINE TITRE (double-clic + bouton crayon)
   ============================================================ */

// Renomme un circuit DÉJÀ CHARGÉ (consultation) en préservant son ID, via le
// point d'écriture unique (bonne liste + IDB + mapId), puis rafraîchit la liste.
// La trace réelle reste intacte (on ne passe pas par convertToDraft) → le CC
// Admin détecte le changement de nom et peut le publier sans re-tracer.
async function renameLoadedCircuit(id, name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return; // un circuit chargé garde toujours un nom

    const circuit = findCircuitById(id);
    if (!circuit) return;
    await persistCircuit({ ...circuit, name: trimmed });
    eventBus.emit('circuit:list-updated');
    // Nom en double : le toast d'avertissement remplace la confirmation.
    if (!warnIfNameTaken(trimmed, id)) showToast('Circuit renommé.', 'success', 1500);
}

function initTitleEdit() {
    const editBtn = document.getElementById('cp-title-edit-btn');
    if (!document.getElementById('circuit-title-text')) return;

    const enterEdit = (e) => {
        if (e) e.preventDefault();
        // Élément COURANT, relu à chaque ouverture : l'édition remplace le titre
        // par un <input> puis par un nouveau <h2>. Une référence prise à l'init
        // désignait ensuite un nœud détaché — le 2ᵉ renommage ne s'ouvrait plus.
        const titleEl = document.getElementById('circuit-title-text');
        if (!titleEl) return;
        const panel = document.getElementById('circuit-panel');
        const mode = panel?.getAttribute('data-mode');
        // Édition autorisée : en création (brouillon), OU en consultation pour
        // l'admin (renommage inline d'un officiel/perso chargé, sans re-tracer).
        const isCreate = mode === 'create';
        const isAdminConsult = mode === 'consult' && state.isAdmin && !!state.activeCircuitId;
        if (!isCreate && !isAdminConsult) return;
        if (titleEl.tagName === 'INPUT') return; // Déjà en édition

        const currentText = titleEl.classList.contains('is-empty') ? '' : titleEl.textContent;
        const input = document.createElement('input');
        input.type = 'text';
        input.value = currentText;
        input.placeholder = 'Titre du circuit…';
        input.className = 'cp-title-input';
        input.id = 'circuit-title-text';
        titleEl.replaceWith(input);
        input.focus();
        input.select();

        // Une seule sortie par ouverture : retirer l'<input> du DOM déclenche son
        // `blur`, qui rappelait finish après Entrée ou Échap. Le second appel
        // appliquait la saisie malgré Échap et créait un <h2> jamais affiché.
        let finished = false;
        const finish = (cancel = false) => {
            if (finished) return;
            finished = true;
            let newValue = cancel ? currentText : input.value.trim();
            // En consultation, un nom vide n'est pas autorisé (le circuit chargé
            // garde son nom) → on retombe sur l'ancien.
            if (!isCreate && !newValue) newValue = currentText;

            const h2 = document.createElement('h2');
            h2.id = 'circuit-title-text';
            h2.className = 'cp-title' + (newValue ? '' : ' is-empty');
            h2.textContent = newValue || 'Sans titre';
            h2.title = newValue || 'Sans titre';
            input.replaceWith(h2);
            // Le cache DOM (renderCircuitPanel écrit le titre par lui) et le
            // double-clic suivent le nouvel élément ; sinon l'en-tête cesse
            // d'être mis à jour après un premier renommage.
            DOM.circuitTitleText = h2;
            h2.addEventListener('dblclick', enterEdit);

            if (!cancel && newValue !== currentText) {
                if (isCreate) {
                    setCustomDraftName(newValue || null);
                    saveCircuitDraft();
                    // En création/édition, le nom n'entre dans le circuit qu'à
                    // l'enregistrement ; on prévient dès la saisie s'il est pris.
                    if (newValue) warnIfNameTaken(newValue, state.activeCircuitId);
                } else {
                    // Consultation admin : renommage du circuit chargé (même ID).
                    renameLoadedCircuit(state.activeCircuitId, newValue);
                }
            }
        };

        input.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter') { ev.preventDefault(); finish(false); }
            else if (ev.key === 'Escape') { ev.preventDefault(); finish(true); }
        });
        input.addEventListener('blur', () => finish(false));
    };

    document.getElementById('circuit-title-text').addEventListener('dblclick', enterEdit);
    if (editBtn) editBtn.addEventListener('click', enterEdit);
}

/* ============================================================
   7. ÉDITION INLINE DESCRIPTION
   ============================================================ */

// Enregistre la description d'un circuit EXISTANT, seule : tracé, étapes, points
// de passage et nom restent tels quels. Avant le 23/12/2026, elle n'entrait dans
// le circuit qu'en enregistrant un tracé (saveAndExportCircuit n'est appelé que
// par le panneau « Itinéraire ») : corriger deux phrases obligeait à re-tracer.
async function saveLoadedDescription(id, text) {
    const circuit = findCircuitById(id);
    if (!circuit) return;
    const description = stripCircuitSignature(text);
    if (description === stripCircuitSignature(circuit.description)) return;
    try {
        await persistCircuit({ ...circuit, description });
    } catch (e) {
        console.error('[circuit] description non enregistrée :', e);
        showToast("La description n'a pas pu être enregistrée.", 'error');
        return;
    }
    eventBus.emit('circuit:list-updated');
    showToast('Description enregistrée.', 'success', 1500);
}

function initDescriptionEdit() {
    const placeholder = document.getElementById('circuit-desc-placeholder');
    const display = document.getElementById('circuit-description-display');
    const textarea = document.getElementById('circuit-description');
    if (!textarea) return;

    // Circuit enregistré dont on modifie la description (null : brouillon d'un
    // nouveau circuit). Retenu à l'ouverture : la sortie du champ peut suivre un
    // changement de circuit.
    let editedId = null;
    let initialText = '';

    const enterEdit = (e) => {
        if (e) e.preventDefault();
        const panel = document.getElementById('circuit-panel');
        const isCreate = panel?.getAttribute('data-mode') === 'create';
        editedId = canEditCircuitInPlace(state.activeCircuitId) ? state.activeCircuitId : null;
        if (!isCreate && editedId === null) return;
        // En consultation, le champ n'est pas tenu à jour par l'affichage.
        if (!isCreate) textarea.value = stripCircuitSignature(findCircuitById(editedId)?.description);
        initialText = textarea.value;

        if (placeholder) placeholder.hidden = true;
        if (display) display.hidden = true;
        textarea.hidden = false;
        textarea.focus();
    };

    const exitEdit = () => {
        const value = textarea.value.trim();
        textarea.hidden = true;
        if (value) {
            if (display) {
                display.textContent = value;
                display.hidden = false;
            }
            if (placeholder) placeholder.hidden = true;
        } else {
            if (display) display.hidden = true;
            if (placeholder) placeholder.hidden = false;
        }
        saveCircuitDraft();
        if (editedId !== null) saveLoadedDescription(editedId, value);
        editedId = null;
    };

    if (placeholder) placeholder.addEventListener('click', enterEdit);
    if (display) {
        display.addEventListener('dblclick', enterEdit);
        // Bug 3 (07/06/2026) : sur mobile, le dblclick n'est pas un geste
        // naturel → on ajoute aussi un simple click. enterEdit vérifie que le
        // circuit est modifiable : sans effet sur l'officiel d'un non-admin.
        display.addEventListener('click', enterEdit);
    }

    textarea.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            // Circuit enregistré : Échap abandonne la saisie, comme pour le titre.
            if (editedId !== null) textarea.value = initialText;
            textarea.blur();
        }
    });
    textarea.addEventListener('blur', exitEdit);
    textarea.addEventListener('input', saveCircuitDraft);
}

/* ============================================================
   8. EMPTY STATE — pas de CTA puisque toggle supprimé
   ============================================================ */

function initEmptyStateCTA() {
    // No-op : le mode sélection est désactivé. L'utilisateur clique un POI sur
    // la carte → ouvre l'onglet Détails → bouton "Ajouter au circuit" dedans.
}
