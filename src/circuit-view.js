// circuit-view.js — V2 Onglet Circuit (consultation + création)
import { DOM } from './ui-dom.js';
import { openDetailsPanel } from './ui-details.js';
import { getPatrimonialName, getPoiId, isCategoryInName } from './data.js';
import { state, setCurrentCircuit } from './state.js';
import { getActiveDestinationCurrency } from './countries.js';
import { sanitizeHTML, escapeXml, getPoiProp } from './utils.js';
import { stripCircuitSignature } from './circuit-description.js';
import { showToast } from './toast.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { getStepCategoryDisplay } from './poi-icons.js';
import { draftStatusText } from './circuit-draft.js';
import { stepNumHtml } from './step-number.js';
import Sortable from 'sortablejs';

// Catégorie d'étape : label via getStepCategoryDisplay (poi-icons.js), même
// source que la carte et la légende (sous-types inclus). Affichée en eyebrow
// sépia (.cartel-step-cat) SEULEMENT si absente du nom (isCategoryInName) — donc
// un circuit de mosquées n'écrit pas « Mosquée » sur chaque « Mosquée X ».

/** Le nom d'une étape, et sa catégorie quand le nom ne la dit pas. */
function stepTexts(feature) {
    const cat = getStepCategoryDisplay(feature);
    // Catégorie affichée SEULEMENT si absente du nom (cf. isCategoryInName) : un
    // circuit de mosquées n'affiche pas « Mosquée » sur chaque « Mosquée X ».
    return { name: getPatrimonialName(feature), cat: isCategoryInName(feature, cat.label) ? '' : cat.label };
}

function stepBodyHtml({ name, cat }) {
    return `<span class="cartel-step-name" dir="auto">${escapeXml(name)}</span>`
        + (cat ? `<span class="cartel-step-cat">${escapeXml(cat)}</span>` : '');
}

/**
 * Les étapes déjà affichées suivent une fiche renommée ou changée de catégorie,
 * sans redessiner la liste (Stefan, 26/12/2026 : l'ancien nom y restait).
 * @returns {boolean} true si une étape a changé
 */
export function refreshStepTexts(points) {
    let changed = false;
    DOM.circuitStepsList?.querySelectorAll('.cartel-step[data-index]').forEach((step) => {
        const feature = points?.[Number(step.dataset.index)];
        const body = step.querySelector('.cartel-step-body');
        if (!feature || !body) return;
        const texts = stepTexts(feature);
        if (body.querySelector('.cartel-step-name')?.textContent === String(texts.name)
            && (body.querySelector('.cartel-step-cat')?.textContent || '') === texts.cat) return;
        body.innerHTML = sanitizeHTML(stepBodyHtml(texts));
        changed = true;
    });
    return changed;
}

/**
 * Génère une étape de timeline V2.
 * En consultation : juste num + body + cat (read-only)
 * En création : handle + num + body + cat + actions (chevrons + remove)
 */
function createStepElement(feature, index, totalPoints, callbacks, isOfficial) {
    const isVisited = getPoiProp(feature, 'vu');
    // Mode édition (poignée + boutons) UNIQUEMENT si :
    //  - brouillon en cours (pas d'activeCircuitId), OU
    //  - on a cliqué "Modifier" (state.editingMode).
    // Doit rester ALIGNÉ avec applyCircuitMode (isConsult = activeCircuitId &&
    // !editingMode) : sinon un perso enregistré rend 4 éléments dans une grille
    // de consultation à 2 colonnes → nom en mot-par-mot + boutons mal placés.
    // Un perso simplement consulté s'affiche donc épuré, comme un officiel ;
    // on l'édite via le bouton "Modifier le circuit".
    const isCreate = !state.activeCircuitId
        || state.editingMode;

    const a = document.createElement('a');
    a.className = 'cartel-step' + (isVisited ? ' is-done' : '');
    a.href = '#';
    a.dataset.index = String(index);

    let html = '';

    if (isCreate) {
        html += `<span class="step-handle" title="Faire glisser pour réordonner"><i data-lucide="grip-vertical"></i></span>`;
    }

    html += stepNumHtml(index + 1, isVisited);
    html += `<span class="cartel-step-body">${stepBodyHtml(stepTexts(feature))}</span>`;

    if (isCreate) {
        const upDisabled = index === 0 ? 'is-disabled' : '';
        const downDisabled = index === totalPoints - 1 ? 'is-disabled' : '';
        html += `<div class="step-actions">
            <span class="sa-moves">
            <button class="sa-btn ${upDisabled}" data-action="up" title="Monter" aria-label="Monter"><i data-lucide="chevron-up"></i></button>
            <button class="sa-btn ${downDisabled}" data-action="down" title="Descendre" aria-label="Descendre"><i data-lucide="chevron-down"></i></button>
            </span>
            <button class="sa-btn danger" data-action="remove" title="Retirer du circuit" aria-label="Retirer du circuit"><i data-lucide="trash-2"></i></button>
        </div>`;
    }

    a.innerHTML = sanitizeHTML(html);

    // Listeners
    a.addEventListener('click', (e) => {
        // Ignore les clics sur les boutons d'action et le handle
        if (e.target.closest('.step-actions') || e.target.closest('.step-handle')) return;
        e.preventDefault();
        callbacks.onDetails(feature, index);
    });

    if (isCreate) {
        const actionsEl = a.querySelector('.step-actions');
        if (actionsEl) {
            actionsEl.addEventListener('click', (e) => {
                const btn = e.target.closest('.sa-btn');
                if (!btn || btn.classList.contains('is-disabled')) return;
                e.preventDefault();
                e.stopPropagation();
                callbacks.onAction(btn.dataset.action, index);
            });
        }
    }

    return a;
}

/**
 * Rendu complet de la timeline POIs.
 * En empty state (mode création + 0 POI), affiche le placeholder "crosshair + CTA".
 */
export function renderCircuitList(points, callbacks, isOfficial = false) {
    if (!DOM.circuitStepsList) return;
    DOM.circuitStepsList.innerHTML = '';

    // Conserve les callbacks pour initTimelineDrag (notamment onReorder, qui
    // appelle saveCircuitDraft + renderCircuitPanel sans réimporter circuit.js).
    _currentCallbacks = callbacks;

    const isCreateMode = !state.activeCircuitId;

    if (points.length === 0) {
        if (isCreateMode) {
            // Empty state V2 : icône route + invitation à cliquer un POI sur la carte.
            // En mode création, isCircuitCreationMode est ON donc le clic AJOUTE
            // directement le POI au circuit (cf. map.js:handleMarkerClick).
            DOM.circuitStepsList.innerHTML = sanitizeHTML(`
                <div class="timeline-empty">
                    <div class="ico-bubble"><i data-lucide="route"></i></div>
                    <h4>Commençons par le premier lieu</h4>
                    <p>Cliquez sur un lieu de la carte pour l'ajouter au circuit. Vous pourrez réordonner les étapes par glisser-déposer.</p>
                </div>
            `);
        } else {
            DOM.circuitStepsList.innerHTML = `<p class="empty-list-info">Aucun lieu dans ce circuit.</p>`;
        }
    } else {
        // Plus d'en-tête « Étapes » : le compteur vit dans l'eyebrow du cartel
        // (zone · N lieux · km) et la liste numérotée se suffit à elle-même.
        points.forEach((feature, index) => {
            const stepEl = createStepElement(feature, index, points.length, callbacks, isOfficial);
            DOM.circuitStepsList.appendChild(stepEl);
        });
    }

    createIcons({ icons: appIcons });

    // Drag and drop (Sortable.js) en mode création uniquement
    initTimelineDrag();
}

let _sortableInstance = null;
let _currentCallbacks = null;

function initTimelineDrag() {
    // Mode création OU mode édition admin (state.editingMode).
    // En consultation seule (activeCircuitId set ET pas d'editingMode), drag désactivé.
    if (state.activeCircuitId && !state.editingMode) {
        if (_sortableInstance) {
            _sortableInstance.destroy();
            _sortableInstance = null;
        }
        return;
    }
    if (!DOM.circuitStepsList) return;

    // Détruire l'instance précédente avant de re-créer (chaque renderCircuitList crée
    // un nouveau DOM, l'ancienne instance pointe sur des nodes obsolètes)
    if (_sortableInstance) {
        try { _sortableInstance.destroy(); } catch (e) {}
        _sortableInstance = null;
    }

    _sortableInstance = Sortable.create(DOM.circuitStepsList, {
        handle: '.step-handle',
        animation: 180,
        chosenClass: 'is-dragging',
        ghostClass: 'sortable-ghost',
        dragClass: 'sortable-drag',
        // Empêche le drag sur l'empty state (la liste ne contient que des étapes)
        filter: '.timeline-empty',
        preventOnFilter: false,
        onEnd: async (evt) => {
            const oldIdx = evt.oldIndex;
            const newIdx = evt.newIndex;
            if (oldIdx === undefined || newIdx === undefined || oldIdx === newIdx) return;

            // La liste ne contient plus que des étapes (en-tête « Étapes »
            // retiré) → les index Sortable correspondent directement au circuit.
            const arr = [...state.currentCircuit];
            const [moved] = arr.splice(oldIdx, 1);
            arr.splice(newIdx, 0, moved);
            setCurrentCircuit(arr);

            // Sauvegarde brouillon + re-render (renumérote les steps) via le
            // callback passé par circuit.js — évite un import dynamique qui
            // casserait la propriété "0 cycle madge".
            if (_currentCallbacks?.onReorder) {
                await _currentCallbacks.onReorder();
            }
        },
    });
}

/**
 * Détermine le mode + flag du panneau et pose les data-attrs.
 * Cette fonction est le pivot V2 : elle décide quoi afficher.
 */
export function applyCircuitMode(opts = {}) {
    const panel = document.getElementById('circuit-panel');
    if (!panel) return;

    // Mode : consult (circuit chargé) ou create (brouillon en cours)
    // state.editingMode = true → admin a cliqué "Modifier" sur un officiel : reste en 'create'
    // même si activeCircuitId set (cf. convertToDraft, project_circuit_description_missing.md).
    const isConsult = !!state.activeCircuitId && !opts.forceCreate && !state.editingMode;
    panel.setAttribute('data-mode', isConsult ? 'consult' : 'create');

    // Flag : determine selon le circuit actif
    let flag = 'perso';
    if (isConsult) {
        const isOfficial = state.officialCircuits
            && state.officialCircuits.some(c => c.id === state.activeCircuitId);
        if (isOfficial) {
            const isTested = state.testedCircuits && state.testedCircuits[state.activeCircuitId];
            flag = isTested ? 'verified' : 'official';
        } else {
            flag = 'perso';
        }
    }
    panel.setAttribute('data-flag', flag);
}

/** « Brouillon sauvegardé · circuit à enregistrer », « Modification » ou « Circuit enregistré ». */
export function updateModeTag() {
    const el = document.getElementById('cp-mode-tag-text');
    if (!el) return;
    const isConsult = document.getElementById('circuit-panel')?.getAttribute('data-mode') === 'consult';
    el.textContent = isConsult ? '' : draftStatusText();
}

/** Distance et dénivelé, dans la ligne sous le titre. */
export function updateCircuitFigures(data) {
    if (DOM.circuitDistance) {
        DOM.circuitDistance.textContent = data.distanceText || '';
        const sep = document.getElementById('cp-distance-sep');
        if (sep) sep.hidden = !data.distanceText;
    }
    // Dénivelé positif (D+) — affiché seulement si BRouter l'a renvoyé pour ce
    // circuit (tracé in-app). Sinon masqué (séparateur compris).
    const denivEl = document.getElementById('circuit-denivele');
    const denivSep = document.getElementById('cp-denivele-sep');
    if (denivEl) {
        const a = data.ascend;
        const show = Number.isFinite(a) && a > 0;
        denivEl.textContent = show ? `D+ ${a} m` : '';
        denivEl.hidden = !show;
        if (denivSep) denivSep.hidden = !show;
    }
}

/**
 * Met à jour l'identité du circuit dans l'UI V2 :
 * cp-mode-tag, cp-breadcrumb (zone, n POI, distance, fait), cp-title, cp-flag.
 */
export function updateCircuitHeader(data) {
    // 1. Pose data-mode/data-flag
    applyCircuitMode();

    const panel = document.getElementById('circuit-panel');
    const isConsult = panel?.getAttribute('data-mode') === 'consult';
    const flag = panel?.getAttribute('data-flag') || 'perso';

    // 2. Étiquette (en consultation, masquée par le CSS)
    updateModeTag();

    // 3. Breadcrumb : zone · n POI · X km
    const zoneText = document.getElementById('cp-zone-text');
    const zoneSep = document.getElementById('cp-zone-sep');
    // En création : « 7 lieux · 4,2 km à vol d'oiseau », sans la zone, comme sur le téléphone.
    const zoneName = isConsult ? data.zoneName || '' : '';
    if (zoneText) {
        zoneText.textContent = zoneName;
        if (zoneSep) zoneSep.hidden = !zoneName;
    }
    if (DOM.circuitPoiCount) {
        // En création, le retour au départ n'est pas un lieu de plus (comme sur le téléphone).
        const n = state.currentCircuit.length - (!isConsult && data.looped ? 1 : 0);
        DOM.circuitPoiCount.textContent = `${n} lieu${n > 1 ? 'x' : ''}`;
    }
    updateCircuitFigures(data);

    // 4. Titre — placeholder "Sans titre" en italique si pas de vrai titre
    if (DOM.circuitTitleText) {
        const isPlaceholder = !data.title || data.title === 'Nouveau Circuit';
        const display = isPlaceholder ? 'Sans titre' : data.title;
        DOM.circuitTitleText.textContent = display;
        DOM.circuitTitleText.title = display;
        DOM.circuitTitleText.classList.toggle('is-empty', isPlaceholder);
    }

    // 5. Flag textuel (Officiel · Vérifié)
    const flagEl = document.getElementById('cp-flag');
    const flagText = document.getElementById('cp-flag-text');
    if (flagEl && flagText) {
        if (flag === 'official') {
            flagText.textContent = 'Officiel';
            flagEl.hidden = false;
        } else if (flag === 'verified') {
            flagText.textContent = 'Officiel · vérifié';
            flagEl.hidden = false;
        } else {
            flagEl.hidden = true;
        }
    }

    // 6. Description : si on a une description en consultation, on l'affiche.
    const descDisplay = document.getElementById('circuit-description-display');
    const descPlaceholder = document.getElementById('circuit-desc-placeholder');
    const descTextarea = document.getElementById('circuit-description');
    if (descDisplay && descPlaceholder && descTextarea) {
        // Texte de l'auteur seul : une signature ne s'affiche jamais comme description.
        const description = stripCircuitSignature(data.description);
        document.getElementById('circuit-desc-wrap')?.classList.toggle('is-editable', !isConsult || !!data.canEditDescription);
        if (isConsult) {
            // Consultation : affiche le <p>, masque le textarea ; sans texte,
            // « Ajouter une description… » pour qui peut l'écrire.
            descDisplay.textContent = description;
            descDisplay.hidden = !description;
            descPlaceholder.hidden = !!description || !data.canEditDescription;
            descTextarea.hidden = true;
        } else {
            // Création : si description vide → placeholder, sinon → desc-text cliquable
            descTextarea.value = description;
            if (description) {
                descDisplay.textContent = description;
                descDisplay.hidden = false;
                descPlaceholder.hidden = true;
            } else {
                descDisplay.hidden = true;
                descPlaceholder.hidden = false;
            }
            descTextarea.hidden = true;
        }
    }

    // 7. Bouton "Supprimer ce circuit" (consultation perso)
    const btnDelete = document.getElementById('btn-delete-active-circuit');
    if (btnDelete) {
        btnDelete.classList.toggle('is-hidden', !state.activeCircuitId);
    }

    // 8. Sous les étapes, en création : de quoi en sortir, en toutes lettres.
    const btnClear = document.getElementById('btn-clear-circuit');
    if (btnClear) {
        btnClear.textContent = state.activeCircuitId
            ? (data.hasChanges ? 'Abandonner les changements' : 'Fermer ce circuit')
            : state.currentCircuit.length ? 'Supprimer ce brouillon' : 'Ne plus créer de circuit';
    }

    createIcons({ icons: appIcons });
}

/**
 * Compat : updateCircuitForm (utilisée pour remplir les inputs en mode édition)
 */
export function updateCircuitForm(data) {
    if (DOM.circuitTitleText) DOM.circuitTitleText.textContent = data.name || 'Sans titre';
    if (DOM.circuitDescription) DOM.circuitDescription.value = stripCircuitSignature(data.description);

    const fields = {
        'transport-aller-temps': data.transport?.allerTemps,
        'transport-aller-cout': data.transport?.allerCout,
        'transport-retour-temps': data.transport?.retourTemps,
        'transport-retour-cout': data.transport?.retourCout
    };

    for (const [id, value] of Object.entries(fields)) {
        const el = document.getElementById(id);
        if (el) el.value = value || '';
    }

    updateTransportSummary();
}

/**
 * Calcule et met à jour le résumé "X min · Y <devise>" en haut de l'accordion transport.
 */
export function updateTransportSummary() {
    const summary = document.getElementById('transport-summary');
    if (!summary) return;

    const get = (id) => Number(document.getElementById(id)?.value) || 0;
    const allerMin = get('transport-aller-temps');
    const retourMin = get('transport-retour-temps');
    const allerCost = get('transport-aller-cout');
    const retourCost = get('transport-retour-cout');

    const totalMin = allerMin + retourMin;
    const totalCost = allerCost + retourCost;

    if (totalMin === 0 && totalCost === 0) {
        summary.classList.add('is-empty');
        summary.textContent = '— non renseigné';
    } else {
        summary.classList.remove('is-empty');
        const currency = getActiveDestinationCurrency();
        const parts = [];
        if (totalMin > 0) parts.push(`${totalMin} min`);
        if (totalCost > 0) parts.push(`${totalCost}${currency ? ' ' + currency : ''}`);
        summary.textContent = parts.join(' · ');
    }
}

/**
 * Met à jour les unités de devise (data-currency-unit) selon la destination.
 * Appelé au boot et quand on change de destination.
 */
export function updateCurrencyUnits() {
    // Vide si la destination n'a pas de devise connue : jamais l'unité d'une
    // autre destination (le « TND » en dur restait affiché en Wallonie).
    const currency = getActiveDestinationCurrency();
    document.querySelectorAll('[data-currency-unit]').forEach(el => {
        el.textContent = currency;
    });
}
