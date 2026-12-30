// ui-circuit-routing.js — UI du routing in-app (BRouter) dans le panneau circuit.
//
// Rend le « bloc tracé » (#circuit-trace-block) selon l'état du circuit en
// création/édition. UN seul bouton d'itinéraire contextuel (fusion validée
// 05/06/2026) :
//   • 1 lieu              → « Boucler » et « Tracer », éteints
//   • ≥ 2 lieux, pas tracé → « Boucler » et « Tracer » (auto-route BRouter)
//   • tracé réel présent  → carte d'état + « Itinéraire »
//   • étapes changées     → le tracé suit tout seul (route-follow.js) : seuls les
//                           passages changés se calculent ; provisoire jusqu'à
//                           « Enregistrer » (30/12/2026, avant : « Retracer »)
// « Boucler » est à côté du bouton d'itinéraire dans tous ces états. Le menu ⋮
// ne vient que s'il a quelque chose à dire : étapes changées, ou juste après un
// re-tracé (Stefan, 25/12/2026).
//
// « Tracer » et « Itinéraire » ouvrent le même panneau (circuit-compare.js) :
// variantes calculées SEGMENT PAR SEGMENT, points de passage et drapeaux
// d'accès réglés au même endroit, puis « Enregistrer avec … » pose le realTrack
// et sauvegarde (en restant en création). Rouvrir recalcule les variantes
// (décision de Stefan, 13/11/2026). Un segment non routable retombe en ligne
// droite (échec partiel) → note furet + segment pointillé.
// Handoff Claude Design 04/06/2026 + modèle cycle de vie du tracé 05/06/2026 ;
// panneau unique 13/11/2026 (la barre « Édition du tracé » est retirée).
import { state, MAX_CIRCUIT_POINTS } from './state.js';
import { anchorOf, normalizeRouting, engineLabel, ROUTING_VARIANTS } from './circuit-routing.js';
import { followSteps, pauseFollowing, stopFollowing, retryFollowing } from './route-follow.js';
import { routePreview } from './route-preview.js';
import { refreshFailOverlay, clearFailOverlay } from './route-fail-overlay.js';
import { revertDraggedFlags, resyncFlags } from './circuit-flags.js';
import { openRouteCompare, updateCompareSteps, isComparing, cancelRouteCompare } from './circuit-compare.js';
import { referenceLayers, removeReferenceLayer, toggleReferenceLayerVisible } from './circuit-reference-layer.js';
import { saveAndExportCircuit } from './circuit-actions.js';
import { renderCircuitPanel, currentPoiKey, isLooped, toggleLoop, updateCircuitFigures } from './circuit.js';
import { updatePolylines } from './map.js';
import { showToast } from './toast.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { configureHelp, helpInline } from './help-popover.js';
import { HELP_TRACER, HELP_CALQUE, HELP_STALE, HELP_WAYPOINT } from './help-content.js';
import { getActiveCircuit } from './circuit-lookup.js';
import { getPoiId } from './data.js';
import { getRealDistance } from './utils.js';
import { trackFingerprint } from './track-fingerprint.js';
import { circuitWaypointsFor, savedToBySeg, storedWaypoints, draftToSaved } from './circuit-waypoints.js';
import { wayTypesView, retryWayTypes } from './circuit-way-types.js';
import { WAY_CATEGORIES, formatKm, wayTypesStatus } from './way-types.js';
import { openSaveModal } from './save-modal-ui.js';
import { getLinkedAccount } from './google-account.js';
import { isMobileView } from './mobile-state.js';
import { onNetworkBack } from './network-status.js';
import { eventBus } from './events.js';

// Aide « ? » inline du bloc tracé : le patron rend l'icône via createIcons
// (idempotent — déjà configuré par ui-circuit-list / ui-photo-batch).
configureHelp({ renderIcons: (root) => createIcons({ icons: appIcons, root }) });

const BLOCK_ID = 'circuit-trace-block';
let tracing = false; // calcul BRouter en cours (évite les doubles clics)
// Dernier re-tracé, pour « Revenir au tracé précédent » : un re-tracé s'enregistre
// aussitôt, ceci est le seul retour en arrière hors Centre de contrôle. Session
// seulement. { circuitId, prevTrack, prevAscend, prevRouting, prevBasisKey, prevSegments, newFp }
let lastRetrace = null;
// Séquence de lieux au moment d'ouvrir le comparateur : si elle change pendant
// la comparaison, les variantes ne valent plus rien → la comparaison se ferme.
let compareKey = null;
let compareCircuitId = null; // le circuit pour lequel le panneau est ouvert

function inCreation() {
    return state.isCircuitCreationMode || state.editingMode;
}
function activeCircuit() {
    // Résolution centralisée (circuit-lookup) : actif dans les 2 listes. Un
    // officiel édité (convertToDraft) reste accessible côté tracé même s'il
    // n'est pas (encore) dans myCircuits.
    return getActiveCircuit();
}
function hasRealTrack() {
    const c = activeCircuit();
    return !!(c && Array.isArray(c.realTrack) && c.realTrack.length >= 2);
}
// Segments en échec connus de la SESSION courante (Tracer / panneau Itinéraire). Vide sur un
// circuit simplement chargé (l'état d'échec n'est pas persisté → « trace finale seule »).
function failedCount() {
    const segs = state.routeSegments;
    return Array.isArray(segs) ? segs.filter(s => s && !s.ok).length : 0;
}
// « Revenir au tracé précédent » n'a de sens que tant que le circuit affiché
// porte encore le tracé issu du dernier re-tracé (pas d'édition du tracé, pas
// d'autre circuit chargé entre-temps), et que ses étapes sont les mêmes : le
// tracé d'avant une étape ajoutée ne correspond plus à la liste.
function canUndoRetrace() {
    const c = activeCircuit();
    return !!(lastRetrace && c && !isComparing()
        && String(state.activeCircuitId) === lastRetrace.circuitId
        && (lastRetrace.prevBasisKey == null || lastRetrace.prevBasisKey === currentPoiKey())
        && trackFingerprint(c.realTrack) === lastRetrace.newFp);
}
// Tracé PÉRIMÉ : il existe mais la séquence de POIs a changé depuis qu'il a été
// posé (state.routeBasisKey, posé au Tracer / à l'entrée en édition).
function isStale() {
    return hasRealTrack() && state.routeBasisKey != null && currentPoiKey() !== state.routeBasisKey;
}

export function updateTraceBlock() {
    const el = document.getElementById(BLOCK_ID);
    if (!el) return;

    // Le bloc tracé n'a de sens qu'en création / édition.
    if (!inCreation()) { el.innerHTML = ''; return; }

    // Les calques chargés s'affichent dans TOUS les états ; on en ajoute dans le
    // panneau « Itinéraire » seulement (Stefan, 25/12/2026).
    const chip = referenceChipHtml();

    if (isComparing()) {
        // Le panneau « Itinéraire » est ouvert à gauche de la carte.
        el.innerHTML = `
            <div class="trace-status">
                <div class="trace-status-head">
                    <div class="trace-status-ico"><i data-lucide="route"></i></div>
                    <div class="trace-status-txt">
                        <h4>Itinéraire en cours <span class="trace-pill">3 variantes</span></h4>
                        <p>Posez vos points, comparez, puis enregistrez.</p>
                    </div>
                </div>
            </div>` + chip;
    } else if (tracing) {
        el.innerHTML = `
            <button class="btn-trace" disabled>
                <span class="spin"></span><span>BRouter calcule l'itinéraire…</span>
            </button>` + chip;
    } else if (hasRealTrack()) {
        el.innerHTML = traceStatusHtml() + chip;
    } else if (stepCount() >= 1) {
        const ready = stepCount() >= 2;
        el.innerHTML = `
            <div class="trace-actions">
                ${loopHtml()}
                <button class="btn-trace" id="btn-trace" type="button"${ready ? '' : ' disabled'}>
                    <i data-lucide="route"></i><span>Tracer</span>
                </button>
            </div>
            <p class="trace-hint">
                <i data-lucide="info"></i>
                <span>${ready ? "BRouter suit les chemins piétons pour transformer le vol d'oiseau en trace marchable."
        : 'Ajoutez un deuxième lieu pour pouvoir tracer.'}</span>
            </p>` + chip;
    } else {
        el.innerHTML = chip; // pas de lieu : juste le calque s'il est chargé
    }
    createIcons({ icons: appIcons, root: el });
    attachTraceHelp(el);
}

const stepCount = () => state.currentCircuit?.length || 0;

// « Boucler » : enfoncé tant que le circuit revient à son départ.
function loopHtml() {
    const on = isLooped();
    const off = !on && (stepCount() < 2 || stepCount() >= MAX_CIRCUIT_POINTS);
    return `<button class="btn-loop" id="btn-loop-circuit" type="button" aria-pressed="${on}"${off ? ' disabled' : ''}>
                    <i data-lucide="repeat"></i> Boucler
                </button>`;
}

// Pose les « ? » contextuels du bloc tracé selon l'état rendu : chaque ancre
// n'apparaît que si son élément est présent. Ré-appelé à chaque updateTraceBlock
// (le bloc est re-rendu par innerHTML → les boutons sont recréés à chaque fois).
function attachTraceHelp(el) {
    const hint = el.querySelector('.trace-hint');
    if (hint && stepCount() >= 2) hint.appendChild(helpInline(HELP_TRACER, { size: 'sm' }));

    const stalePill = el.querySelector('[data-stale-pill]');
    if (stalePill) stalePill.insertAdjacentElement('afterend', helpInline(HELP_STALE, { size: 'sm' }));

    const failH5 = el.querySelector('.fail-note h5');
    if (failH5) failH5.appendChild(helpInline(HELP_WAYPOINT, { size: 'sm' }));

    const lcTxt = el.querySelector('.layer-chip .lc-head');
    if (lcTxt) lcTxt.appendChild(helpInline(HELP_CALQUE, { size: 'sm' }));
}

// Menu « Plus » (⋮) — items = [{act,icon,t,d}] ; aucun, pas de menu.
function morePopHtml(items) {
    if (!items.length) return '';
    const rows = items.map(it => `<button class="mp-item" type="button" data-act="${it.act}"><i data-lucide="${it.icon}"></i>` +
          `<span><span class="mp-t">${it.t}</span><span class="mp-d">${it.d}</span></span></button>`).join('');
    return `
        <div class="trace-more">
            <button class="btn-more" id="btn-more" type="button" title="Plus d'actions"><i data-lucide="more-vertical"></i></button>
            <div class="more-pop" id="more-pop">${rows}</div>
        </div>`;
}

// Étapes changées : le panneau, en plus du tracé qui suit. Il recalcule tous les
// passages.
const MP_OPEN = { act: 'open', icon: 'route', t: 'Itinéraire', d: 'Recalcule tous les passages : variantes, points de passage' };
const MP_UNDO = { act: 'undo', icon: 'rotate-ccw', t: 'Revenir au tracé précédent', d: 'Annule le dernier re-tracé' };
// Seulement juste après un re-tracé.
function undoItems() {
    return canUndoRetrace() ? [MP_UNDO] : [];
}

const escHtml = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Calques de référence (sous la carte d'état) : une ligne par GPX guide chargé,
// à sa couleur, avec « afficher / masquer » et « retirer » (17/11/2026).
function referenceChipHtml() {
    const layers = referenceLayers();
    if (layers.length === 0) return '';
    const rows = layers.map(l => `
            <li class="lc-row${l.visible ? '' : ' is-off'}">
                <span class="lc-dot lc-dot--${l.color}" aria-hidden="true"></span>
                <span class="lc-name" title="${escHtml(l.name)}">${escHtml(l.name)}</span>
                <button class="lc-btn" type="button" data-ref-toggle="${l.id}" aria-pressed="${l.visible}"
                    title="${l.visible ? 'Masquer' : 'Afficher'} « ${escHtml(l.name)} »"><i data-lucide="${l.visible ? 'eye' : 'eye-off'}"></i></button>
                <button class="lc-btn lc-remove" type="button" data-ref-remove="${l.id}"
                    title="Retirer « ${escHtml(l.name)} »"><i data-lucide="x"></i></button>
            </li>`).join('');
    return `
        <div class="layer-chip">
            <div class="lc-head">${layers.length > 1 ? 'Calques de référence' : 'Calque de référence'}<small>guides visuels, hors tracé</small></div>
            <ul class="lc-list">${rows}</ul>
        </div>`;
}

// Carte d'état du tracé, selon 3 cas : périmé / échec partiel / OK.
function traceStatusHtml() {
    const distTxt = (document.getElementById('circuit-distance')?.textContent || '').trim();

    // ① Étapes changées : le tracé provisoire, à enregistrer.
    if (isStale()) return previewHtml(distTxt);

    // ② Échec partiel (un/des segment(s) en ligne droite) · ③ Tracé OK.
    const nFail = failedCount();
    const warn = nFail > 0;
    const failTxt = segmentsText(nFail);
    return `
        <div class="trace-status${warn ? ' is-warn' : ''}">
            <div class="trace-status-head">
                <div class="trace-status-ico"><i data-lucide="${warn ? 'info' : 'check-circle-2'}"></i></div>
                <div class="trace-status-txt">
                    <h4>${warn ? 'Tracé presque complet' : 'Itinéraire tracé'}
                        <span class="trace-pill">${warn ? failTxt : 'Tracé réel'}</span></h4>
                    ${distTxt ? `<p>${distTxt}</p>` : ''}
                    ${wayTypesHtml()}
                    ${variantLineHtml()}
                </div>
            </div>
            <div class="trace-status-actions">
                ${loopHtml()}
                <button class="btn-adjust" id="btn-adjust" type="button">
                    <i data-lucide="route"></i> Itinéraire
                </button>
                ${morePopHtml(undoItems())}
            </div>
        </div>
        ${warn ? failNote() : ''}${phoneHintHtml()}`;
}

// Le tracé provisoire, dans ses états : en calcul, prêt, en échec. Le bouton
// « Enregistrer » reste à sa place, éteint tant qu'il n'y a rien à enregistrer.
function previewHtml(distTxt) {
    const p = routePreview();
    const ready = p?.status === 'ready';
    const error = p?.status === 'error';
    const nFail = ready ? p.result.failedSegments.length : 0;
    let icon = 'route', title = 'Nouveau tracé', text = distTxt;
    if (stepCount() < 2) text = 'Ajoutez un deuxième lieu pour pouvoir tracer.';
    else if (error) [icon, title, text] = ['alert-triangle', 'Tracé incomplet', p.message || "Le tracé n'a pas pu être calculé."];
    else if (!ready) text = 'Calcul des passages modifiés…';
    const main = error
        ? '<button class="btn-adjust" id="btn-retry-trace" type="button"><i data-lucide="rotate-cw"></i> Réessayer</button>'
        : `<button class="btn-trace" id="btn-save-trace" type="button"${ready ? '' : ' disabled'}><i data-lucide="save"></i><span>Enregistrer</span></button>`;
    return `
        <div class="trace-status${error || nFail ? ' is-warn' : ''}">
            <div class="trace-status-head">
                <div class="trace-status-ico"><i data-lucide="${icon}"></i></div>
                <div class="trace-status-txt" aria-live="polite">
                    <h4>${title} <span class="trace-pill" data-stale-pill>${nFail ? segmentsText(nFail) : error ? 'non enregistré' : 'à enregistrer'}</span></h4>
                    <p>${escHtml(text)}</p>
                    ${ready ? wayTypesHtml() : ''}
                </div>
            </div>
            <div class="trace-status-actions">
                ${loopHtml()}
                ${main}
                ${morePopHtml(stepCount() < 2 ? [] : [MP_OPEN])}
            </div>
        </div>
        ${nFail ? failNote() : ''}`;
}

const segmentsText = (n) => (n > 1 ? `${n} segments droits` : '1 segment droit');

// Ligne « variante · réglages · moteur » sous les types de voie (handoff Claude
// Design « Choisir l'itinéraire », 12/11/2026) : une ligne sobre, rien pour un
// circuit tracé avant que la variante soit mémorisée.
function variantLineHtml() {
    const saved = activeCircuit()?.routing;
    if (!saved || !ROUTING_VARIANTS[saved.variant]) return '';
    const r = normalizeRouting(saved);
    const parts = [`<b>${ROUTING_VARIANTS[r.variant].label}</b>`];
    if (r.variant === 'chemins') parts.push(`force ${String(r.force).replace('.', ',')}`);
    if (r.avoid) parts.push('éviter de repasser');
    if (saved.engine) parts.push(engineLabel(saved.engine));
    return `<p class="trace-variant">${parts.join('<span class="trace-variant-dot" aria-hidden="true"></span>')}</p>`;
}

// Rappel sous la carte d'état, pour un circuit de l'utilisateur : il n'existe que
// sur cet appareil. Constat du 10/11/2026 (parcours visiteur) : rien ne le disait,
// et le téléphone n'affichait pas le circuit créé sur PC. Le trajet « Sauvegarder »
// (légère) puis « Restaurer » sur le téléphone a été rejoué et fonctionne. Pas pour
// un circuit officiel : il est publié, tous les appareils l'ont. Ni pour un user
// relié à son compte Google (22/11/2026) : ses circuits suivent tout seuls,
// la phrase serait fausse. L'admin, lui, le publie : c'est ce que la phrase dit
// (Stefan, 29/12/2026).
function phoneHintHtml() {
    const c = activeCircuit();
    if (!c || c.isOfficial) return '';
    if (state.isAdmin) {
        return `
        <p class="trace-phone">
            <i data-lucide="smartphone"></i>
            <span>Ce circuit n'est pas encore publié : il est sur cet appareil seulement. Publiez-le pour le rendre public.</span>
        </p>`;
    }
    if (getLinkedAccount()) return '';
    return `
        <p class="trace-phone">
            <i data-lucide="smartphone"></i>
            <span>Ce circuit est enregistré sur cet appareil seulement. Pour le suivre sur votre téléphone :
            <button class="trace-ways-retry" id="btn-phone-save" type="button">Sauvegarder</button>, puis « Restaurer » sur le téléphone.</span>
        </p>`;
}

// Ligne de résumé des types de voie (création, PC) : une entrée par catégorie
// présente, puis l'état de la requête Overpass (l'échec : admin seulement, cf.
// wayTypesStatus). Les passages restés en ligne droite ont leur propre entrée. Vide tant qu'aucun tracé n'est coloré.
const WAY_SUMMARY = [...WAY_CATEGORIES, { key: 'droite', label: 'Ligne droite' }];
const WAY_MIN_M = 50; // en dessous, « 0,0 km » : on n'affiche pas

function wayTypesHtml() {
    const v = wayTypesView();
    if (!v) return '';
    const m = v.meters;
    const typed = WAY_CATEGORIES.some(c => (m[c.key] || 0) > 0);
    const items = typed ? WAY_SUMMARY.filter(c => (m[c.key] || 0) >= WAY_MIN_M) : [];
    const list = items.length
        ? `<ul class="trace-ways-list" aria-label="Types de voie">${items.map(c => `
            <li class="trace-way"><span class="trace-way-sw trace-way-sw--${c.key}" aria-hidden="true"></span>${c.label} <b>${formatKm(m[c.key])}</b></li>`).join('')}
        </ul>`
        : '';
    let msg = '';
    const status = wayTypesStatus(v, state.isAdmin);
    if (status === 'loading') {
        msg = `<p class="trace-ways-msg"><i data-lucide="loader-circle" class="trace-ways-spin"></i>
            ${typed ? 'Types du passage modifié en cours de chargement…' : 'Types de voie en cours de chargement…'}</p>`;
    } else if (status === 'error') {
        msg = `<p class="trace-ways-msg"><i data-lucide="cloud-off"></i>
            ${typed ? 'Types du passage modifié indisponibles' : 'Types de voie indisponibles'}
            <button class="trace-ways-retry" id="btn-ways-retry" type="button"><i data-lucide="rotate-cw"></i> Réessayer</button></p>`;
    }
    return list || msg ? `<div class="trace-ways" aria-live="polite">${list}${msg}</div>` : '';
}

// Note furet « un passage est resté en ligne droite » (échec partiel).
function failNote() {
    return `
        <div class="fail-note">
            <img class="furet-mini" src="icons/icon-512-maskable.png" alt="">
            <div class="fn-body">
                <h5>Un passage est resté en ligne droite</h5>
                <p>BRouter n'a pas pu tracer un segment — il reste en ligne droite. Ajoutez un point de passage dans « Itinéraire » pour le guider.</p>
                <div class="fn-actions">
                    <button class="fn-link" type="button" data-act="fix"><i data-lucide="waypoints"></i> Ajouter un point de passage</button>
                </div>
            </div>
        </div>`;
}

// Tracé précédent exploitable par le re-tracé partiel : la séquence qu'il a
// routée (state.routeBasisKey, posé au Tracer / à Terminer / à l'entrée en
// édition), ses lieux, le realTrack enregistré et les segments de la session.
// null si inconnu (1ᵉʳ tracé) ou si un lieu de cette séquence n'existe plus.
function previousRoute(prevTrack) {
    if (!prevTrack || !state.routeBasisKey) return null;
    const ids = state.routeBasisKey.split('|');
    const features = ids.map(id => state.loadedFeatures.find(f => getPoiId(f) === id));
    if (features.some(f => !f)) return null;
    return { ids, features, realTrack: prevTrack, segments: state.routeSegments };
}

// Tracé en place avant un calcul : de quoi revenir en arrière (« Revenir au tracé
// précédent »).
function traceContext() {
    // Copie de l'ANCIEN tracé, prise AVANT qu'il soit écrasé.
    const prevCircuit = activeCircuit();
    const prevTrack = (prevCircuit && Array.isArray(prevCircuit.realTrack) && prevCircuit.realTrack.length >= 2)
        ? prevCircuit.realTrack.slice() : null;
    // De quoi revenir en arrière (« Revenir au tracé précédent ») si ce re-tracé
    // ne convient pas : il s'enregistre dès qu'il est calculé.
    const undo = prevTrack ? {
        circuitId: String(state.activeCircuitId),
        prevTrack,
        prevAscend: Number.isFinite(prevCircuit.ascend) ? prevCircuit.ascend : null,
        prevRouting: prevCircuit.routing || null,
        prevWaypoints: prevCircuit.waypoints || null,
        prevBasisKey: state.routeBasisKey,
        prevSegments: state.routeSegments,
    } : null;
    // Points de passage enregistrés, reportés sur la séquence actuelle des
    // lieux (lieu retiré : fusion ; lieu ajouté : répartition) — Tracer, le
    // comparateur et le re-tracé passent par eux.
    const ids = state.currentCircuit.map(getPoiId);
    const passages = circuitWaypointsFor(prevCircuit, state.currentCircuit);
    const waypoints = { bySeg: savedToBySeg(passages, ids), stored: storedWaypoints(passages, ids) };
    return { prevCircuit, prevTrack, undo, waypoints };
}

// « Tracer », « Itinéraire » : le panneau s'ouvre.
function runTrace() {
    if (tracing || isComparing()) return;
    if (!state.currentCircuit || state.currentCircuit.length < 2) {
        showToast('Ajoutez au moins 2 lieux pour tracer un itinéraire.', 'warning');
        return;
    }
    startCompare(traceContext());
}

// Les étapes ne sont plus celles du tracé enregistré : il suit tout seul, avec la
// variante du circuit (« éviter de repasser » demande tout le circuit : panneau
// « Itinéraire »). Étapes d'origine, circuit fermé ou enregistré : plus rien à suivre.
function followRoute() {
    if (tracing || isComparing() || isMobileView()) return;
    if (!inCreation() || !isStale() || stepCount() < 2) {
        const had = !!state.routePreview;
        stopFollowing();
        if (had && inCreation()) redrawRoute();
        return;
    }
    const ctx = traceContext();
    const features = state.currentCircuit.slice();
    followSteps({
        circuitId: String(state.activeCircuitId), key: currentPoiKey(),
        features, ids: features.map(getPoiId), anchors: features.map(anchorOf),
        prev: previousRoute(ctx.prevTrack),
        routing: normalizeRouting(ctx.prevCircuit?.routing),
        waypointsBySeg: ctx.waypoints.bySeg,
        local: state.isAdmin,
        onChange: redrawRoute,
    });
}

// Carte, chiffres de l'en-tête et bloc tracé, d'après le tracé provisoire.
function redrawRoute() {
    updatePolylines();
    refreshFailOverlay();
    updateCircuitFigures();
    updateTraceBlock();
}

// « Enregistrer » : le tracé provisoire devient celui du circuit.
async function savePreview() {
    const p = routePreview();
    if (tracing || isComparing() || p?.status !== 'ready') return;
    const ctx = traceContext();
    tracing = true;
    try {
        await applyTraceResult(ctx, { result: p.result, routing: p.routing, engine: p.engine, prev: true });
    } catch (e) {
        traceFailed(e);
    }
}

function traceFailed(e) {
    tracing = false;
    console.error('[routing] tracé échoué :', e);
    showToast(e && e.message ? e.message : "BRouter n'a pas pu tracer l'itinéraire.", 'error');
    updatePolylines();
    refreshFailOverlay();
    updateTraceBlock(); // restaure le bouton
}

// Ouvre le panneau « Itinéraire » : le tracé en place (et ses passages droits)
// s'efface le temps de la comparaison, les variantes le remplacent. Les
// drapeaux d'accès se déverrouillent tant qu'il est ouvert (circuit-flags).
function startCompare(ctx) {
    pauseFollowing(); // le panneau calcule ses variantes ; repris à sa fermeture
    compareKey = currentPoiKey();
    compareCircuitId = state.activeCircuitId;
    state.realTrackPolyline?.remove();
    state.orthodromicPolyline?.remove();
    clearFailOverlay();
    openRouteCompare({
        features: state.currentCircuit,
        // Variante mémorisée sur le circuit, sinon Chemins (décision de Stefan, 12/11/2026).
        initial: ctx.prevCircuit?.routing || { variant: 'chemins' },
        waypointsBySeg: ctx.waypoints.bySeg,
        saved: savedRoute(ctx),
        onApply: async ({ result, routing, engine, points }) => {
            tracing = true;
            updateTraceBlock();
            // Points posés ou retirés dans le panneau : ce sont eux qu'on enregistre.
            const ids = state.currentCircuit.map(getPoiId);
            const waypoints = storedWaypoints(draftToSaved(points, ids), ids);
            try {
                // Enregistre aussi les drapeaux glissés (commitDirtyFlags dans
                // saveAndExportCircuit) AVANT de les re-verrouiller.
                await applyTraceResult(ctx, { result, routing, engine, prev: null, waypoints });
            } catch (e) {
                revertDraggedFlags();
                traceFailed(e);
            }
            resyncFlags();
        },
        onCancel: () => {
            // Rien n'a changé : drapeaux remis en place, le tracé d'avant revient
            // tel quel (ou rien au 1er tracé).
            revertDraggedFlags();
            resyncFlags();
            redrawRoute();
            followRoute();
        },
    });
    resyncFlags(); // déverrouille les drapeaux (state.routePanelOpen posé par le panneau)
    updateTraceBlock();
}

// Ce qui est enregistré, pour la ligne « Enregistré : » et « Rien à
// enregistrer » : seulement si le tracé correspond aux lieux actuels et que sa
// variante est connue (circuits tracés depuis le 12/11/2026).
function savedRoute(ctx) {
    const c = ctx.prevCircuit;
    if (!ctx.prevTrack || !c?.routing || !ROUTING_VARIANTS[c.routing.variant] || isStale()) return null;
    return { routing: c.routing, distanceKm: getRealDistance(c) / 1000, realTrack: ctx.prevTrack };
}

// Enregistre un tracé calculé (variante retenue au comparateur, ou tracé
// provisoire) et remet la carte et le panneau à jour.
async function applyTraceResult({ undo, waypoints: ctxWaypoints }, { result, routing, engine, prev, waypoints }) {
    const { realTrack, segments } = result;
    // D+ inconnu (null) si un passage conservé n'a pas d'altitude (re-découpé du tracé
    // enregistré) : celui de l'ancien tracé ne vaut plus rien, les étapes ont changé.
    // « Itinéraire », qui recalcule tout, le rend.
    const { ascend } = result;
    // Sauvegarde le circuit AVEC son tracé réel + son D+ BRouter, en création.
    const saved = await saveAndExportCircuit(realTrack, {
        stayInCreation: true, ascend, routing: { ...routing, engine: engine.key },
        // Panneau Itinéraire : ses points ; tracé provisoire : ceux du circuit, reportés.
        waypoints: waypoints !== undefined ? waypoints : ctxWaypoints.stored,
    });
    tracing = false;
    if (!saved) { // renoncé (circuit en double) ou échec, déjà dit : rien n'a changé
        revertDraggedFlags();
        redrawRoute();
        followRoute();
        return;
    }
    state.routeSegments = segments; // mémorise le découpage (passages gardés + échec partiel)
    // Base de péremption posée APRÈS la sauvegarde : sur un 1er tracé,
    // saveAndExportCircuit crée le circuit et appelle setActiveCircuitId(), qui
    // remet routeBasisKey à null (state.js:212). La poser AVANT la rendait
    // inopérante → des étapes changées après coup ne se voyaient
    // jamais.
    state.routeBasisKey = currentPoiKey(); // le tracé correspond à cette séquence
    lastRetrace = undo ? { ...undo, newFp: trackFingerprint(realTrack) } : null;
    stopFollowing();
    updatePolylines();    // dessine le tracé bleu (real-track-polyline)
    refreshFailOverlay(); // segments en échec en pointillé (le cas échéant)
    renderCircuitPanel(); // breadcrumb (distance réelle) + déclenche updateTraceBlock via 'circuit:updated'
    const nFail = failedCount();
    if (nFail > 0) showToast(`Tracé calculé — ${nFail > 1 ? nFail + ' passages' : '1 passage'} en ligne droite`, 'info');
    else if (!prev) showToast('Itinéraire tracé ✓', 'success');
}

// Rétablit le tracé d'avant le dernier re-tracé, tel quel (points de passage et
// retouches compris), avec son D+, sa séquence de référence et son découpage.
async function undoRetrace() {
    if (!canUndoRetrace()) return;
    const u = lastRetrace;
    lastRetrace = null;
    try {
        await saveAndExportCircuit(u.prevTrack, {
            stayInCreation: true, ascend: u.prevAscend, routing: u.prevRouting, waypoints: u.prevWaypoints,
        });
    } catch (e) {
        console.error('[routing] retour au tracé précédent échoué :', e);
        showToast("Impossible de rétablir le tracé précédent.", 'error');
        return;
    }
    state.routeBasisKey = u.prevBasisKey;
    state.routeSegments = u.prevSegments;
    updatePolylines();
    refreshFailOverlay();
    renderCircuitPanel();
    showToast('Tracé précédent rétabli', 'success');
}

// Calques ajoutés, masqués ou retirés : leurs lignes se redessinent (écouteur
// posé dans initCircuitRoutingUI), et le panneau Itinéraire remesure le suivi.
const refreshAfterLayers = () => window.dispatchEvent(new CustomEvent('reference-layers:changed'));

function closeMorePop() {
    document.getElementById('more-pop')?.classList.remove('open');
}

export function initCircuitRoutingUI() {
    const el = document.getElementById(BLOCK_ID);
    if (el) {
        // Délégation : le conteneur est stable, seul son innerHTML est re-rendu.
        el.addEventListener('click', (e) => {
            if (e.target.closest('#btn-loop-circuit')) { toggleLoop(); return; }
            if (e.target.closest('#btn-trace')) { runTrace(); return; }
            if (e.target.closest('#btn-adjust')) { runTrace(); return; }
            if (e.target.closest('#btn-save-trace')) { void savePreview(); return; }
            if (e.target.closest('#btn-retry-trace')) { retryFollowing(); return; }
            if (e.target.closest('#btn-ways-retry')) { retryWayTypes(); return; }
            if (e.target.closest('#btn-phone-save')) { openSaveModal(); return; }
            if (e.target.closest('#btn-more')) {
                e.stopPropagation();
                document.getElementById('more-pop')?.classList.toggle('open');
                return;
            }
            const refToggle = e.target.closest('[data-ref-toggle]');
            if (refToggle) { toggleReferenceLayerVisible(refToggle.dataset.refToggle, refreshAfterLayers); return; }
            const refRemove = e.target.closest('[data-ref-remove]');
            if (refRemove) { removeReferenceLayer(refRemove.dataset.refRemove, refreshAfterLayers); return; }
            const mp = e.target.closest('.mp-item');
            if (mp) {
                closeMorePop();
                const act = mp.dataset.act;
                if (act === 'open') runTrace();
                else if (act === 'undo') undoRetrace();
                return;
            }
            const fn = e.target.closest('.fn-link');
            if (fn) runTrace();
        });
    }
    // Ferme le menu « Plus » au clic extérieur.
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.trace-more')) closeMorePop();
    });
    // Re-render à chaque changement du circuit (ajout/retrait POI, chargement,
    // tracé). notifyCircuitChanged() émet 'circuit:updated' sur window.
    window.addEventListener('circuit:updated', updateTraceBlock);
    // Panneau ouvert : une étape ajoutée, retirée ou déplacée, il suit. Autre
    // circuit ouvert ou sortie de la création : il se ferme sans rien changer.
    window.addEventListener('circuit:updated', () => {
        if (!isComparing()) return;
        const key = currentPoiKey();
        if (inCreation() && key === compareKey) return;
        const before = new Set(compareKey.split('|'));
        const same = inCreation() && state.activeCircuitId === compareCircuitId && stepCount() >= 2
            && state.currentCircuit.some(f => before.has(getPoiId(f)));
        if (!same) { cancelRouteCompare(); return; }
        compareKey = key;
        updateCompareSteps(state.currentCircuit);
    });
    // Étapes changées, panneau fermé : le tracé suit.
    window.addEventListener('circuit:updated', followRoute);
    eventBus.on('circuit:editing-ended', () => { if (!inCreation()) stopFollowing(); });
    onNetworkBack(retryFollowing);
    window.addEventListener('circuit:way-types', updateTraceBlock); // types de voie arrivés / échec
    window.addEventListener('reference-layers:changed', updateTraceBlock); // calque ajouté, masqué ou retiré
    updateTraceBlock();
}
