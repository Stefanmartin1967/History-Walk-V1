import { state, getActiveMapId, getDestinationLabel, DEFAULT_MAP_ID} from './state.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { getStoredToken, getStoredUsername, saveToken, validateToken, uploadFileToGitHub } from './github-sync.js';
import { hasOverpassKey, testOverpassKey } from './osm-overpass.js';
import { saveOverpassKey } from './overpass-key.js';
import { showToast } from './toast.js';
// PR 3 — shell custom (admin-cc-overlay), plus de dépendance à openHwModal/closeHwModal.
// Les imports legacy sont retirés volontairement ; tout passe par openControlCenterModal/closeCCModal.
import { renderMaintenanceTab } from './admin-maintenance.js';
import { setTopbarSubtabs } from './admin-cc-topbar.js';
import { GITHUB_OWNER, GITHUB_REPO, GITHUB_PATHS } from './config.js';
import { escapeXml, isCandidate, getPoiId } from './utils.js';
import L from 'leaflet';
import { isMobileView } from './mobile-state.js';
import { mergeTexts } from './text-merge.js';
import { renderSentences, syncSentenceBoxes, applySentenceBox } from './sentence-picker.js';
import { syncAllNotes, notesInConflict } from './note-sync.js';
import { listPhotosToMove, movePhotosToRepo } from './photos-move.js';
import { countATraiter, summaryText } from './a-traiter.js';

// Ce fichier gère l'affichage (HTML, CSS, Interactions UI) du panneau d'administration

// Compteur de publication (source UNIQUE) — somme des 5 deltas du diff : POI modifiés
// + circuits modifiés + photos admin en attente + circuits « Fait » non publiés + rejets
// de candidats en attente (02/11/2026, plus poussés un par un). Pilote
// le badge nav ET l'état actif/inactif du bouton « Tout publier ». Factorisé pour éviter
// la dérive badge↔bouton (formule auparavant copiée à 3 endroits).
function computePublishCount(stats = {}) {
    return (stats.poisModified || 0)
         + (stats.circuitsModified || 0)
         + (stats.pendingPhotoCount || 0)
         + (stats.testedChanged || 0)
         + (stats.rejectedPending || 0);
}

// B2 — État du sub-router de l'onglet Modifications.
// 3 sous-vues : Lieux (POI texte/coords) / Photos (grille pending) / Circuits.
// Persistant entre les renders du même onglet, reset implicite à 'lieux' au prochain
// boot (variable module-level non sérialisée).
let _changesSubView = 'lieux';

// Conflits à la publication (18/11/2026) : fiche dont l'écran « Résoudre » est
// ouvert dans l'onglet Modifications (null : la liste), et sa petite carte.
let _conflictPoiId = null;
let _conflictMap = null;

// C2 — Track des blob URLs créées par renderPendingPhotoGrid pour pouvoir les
// revoke (URL.revokeObjectURL) lors du re-render de la grille ou de la
// fermeture du modal CC. Évite la fuite mémoire qui s'accumulait sinon à
// chaque bascule de vue ou ouverture/fermeture du CC avec des photos pending.
const _activeBlobUrls = new Set();

function _trackBlobUrl(url) {
    _activeBlobUrls.add(url);
    return url;
}

/**
 * Revoke toutes les blob URLs trackées et vide le Set.
 * Exporté pour être appelé au close modal et avant un re-render de la grille.
 */
export function revokeAllPendingBlobUrls() {
    for (const url of _activeBlobUrls) {
        try { URL.revokeObjectURL(url); }
        catch (e) { /* tolérant : URL déjà revoked ou contexte fermé */ }
    }
    _activeBlobUrls.clear();
}

/** Test-only : retourne le nombre de blob URLs trackées. */
export function _getActiveBlobUrlCountForTests() {
    return _activeBlobUrls.size;
}

export function setChangesSubView(view) {
    if (['lieux', 'photos', 'circuits'].includes(view)) {
        _changesSubView = view;
    }
}

export function getChangesSubView() {
    return _changesSubView;
}

// — Shell PR 3 — référence à l'overlay actuellement ouvert.
// Permet à closeCCModal d'identifier l'overlay même si plusieurs modales
// s'ouvrent en cascade (ex: confirm imbriqué → still need to close root CC).
let _ccModalOverlay = null;
let _ccEscHandler = null;

const TAB_LABELS = {
    dashboard:   { title: 'Tableau de bord', sub: "vue d'ensemble" },
    changes:     { title: 'Modifications',   sub: '' },
    tools:       { title: 'Outils',          sub: '' },
    maintenance: { title: 'Nettoyage',       sub: 'archive et serveur' },
    settings:    { title: 'Configuration',   sub: '' },
};

function updateTopbarTitle(tab, opts = {}) {
    const titleEl = _ccModalOverlay?.querySelector('.cc-topbar-title');
    if (!titleEl) return;
    const { title, sub } = TAB_LABELS[tab] || { title: 'Centre de Contrôle', sub: '' };
    const subText = opts.subOverride !== undefined ? opts.subOverride : sub;
    titleEl.innerHTML = subText
        ? `${title} <small>· ${subText}</small>`
        : title;
}

/**
 * Synchronise le footer (état + compteur de « Tout publier ») et le badge de
 * l'onglet Modifications avec un `diffData` fraîchement calculé.
 *
 * Exporté (05/09/2026) pour le recalcul déclenché par une suppression serveur
 * depuis l'onglet Nettoyage : ce chemin ne re-rend pas d'onglet (la liste se
 * rafraîchit toute seule), il n'y a donc pas de passage par renderTab() pour
 * remettre le footer à jour. No-op tant que la modale n'est pas ouverte.
 */
export function syncFooterAndNavCount(diffData) {
    const overlay = _ccModalOverlay;
    if (!overlay) return;

    // testedChanged = CIRCUITS officiels que l'admin a coché "Fait" mais dont
    // le statut local diverge de tested.json côté serveur (publié pour les users
    // publics). Avec l'auto-publish (`tested-sync.js`), ce delta est normalement
    // à 0 — il ne réapparaît que si le push auto a échoué (network, rate limit).
    // Inclus dans le total et affiché en sub-text de la carte CIRCUITS.
    const stats = (diffData && diffData.stats) || {};
    const totalCount = computePublishCount(stats);

    // Conflits à la publication (18/11/2026) : « Tout publier » bloqué tant qu'un
    // conflit n'est pas résolu (choix validé par Stefan).
    const conflictPois = stats.conflictPois || 0;

    const btn = overlay.querySelector('#btn-cc-publish');
    if (btn) {
        btn.disabled = (totalCount === 0);
        let countSpan = btn.querySelector('.cc-cta-count');
        if (totalCount > 0) {
            if (countSpan) countSpan.textContent = String(totalCount);
            else btn.insertAdjacentHTML('beforeend', ` <span class="cc-cta-count">${totalCount}</span>`);
        } else if (countSpan) {
            countSpan.remove();
        }
    }

    const info = overlay.querySelector('.cc-footer-info');
    if (info) {
        info.textContent = conflictPois > 0
            ? `${conflictPois} conflit${conflictPois > 1 ? 's' : ''} à résoudre`
            : totalCount > 0
                ? 'Brouillon local · sauvegardé automatiquement'
                : 'Aucune modification locale';
        info.classList.toggle('cc-footer-info--conflict', conflictPois > 0);
    }

    const navChanges = overlay.querySelector('.cc-nav-item[data-tab="changes"]');
    if (navChanges) {
        let navCount = navChanges.querySelector('.cc-nav-count');
        if (totalCount > 0) {
            if (navCount) navCount.textContent = String(totalCount);
            else navChanges.insertAdjacentHTML('beforeend', `<span class="cc-nav-count">${totalCount}</span>`);
        } else if (navCount) {
            navCount.remove();
        }
    }
}

/**
 * Ferme le shell CC custom (PR 3+). Révoque les blob URLs des photos pending
 * avant suppression du DOM pour éviter les fuites mémoire.
 */
export function closeCCModal() {
    if (!_ccModalOverlay) return;
    revokeAllPendingBlobUrls();
    _conflictPoiId = null; // à la réouverture, l'onglet repart de la liste
    destroyConflictMap();
    _ccModalOverlay.classList.remove('is-active');
    if (_ccEscHandler) {
        document.removeEventListener('keydown', _ccEscHandler);
        _ccEscHandler = null;
    }
    const overlay = _ccModalOverlay;
    _ccModalOverlay = null;
    setTimeout(() => {
        if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    }, 250);
}

export function openControlCenterModal(diffData, callbacks) {
    // PR 3 — Custom shell (sidebar 220px + main avec topbar 56px + panel
    // scrollable + footer 64px). Dimensions stables 1100×min(90vh,880px),
    // indépendantes du contenu de l'onglet actif. Plein écran sous 768px.

    // Onglet Configuration masqué tant que le token est valide — accessible
    // via le bouton tokenchip dans le footer de la sidebar.
    const settingsTabHidden = !!getStoredToken() ? ' cc-tab-hidden' : '';
    const tokenOk = !!getStoredToken();
    const username = getStoredUsername();

    const stats = diffData.stats || {};
    const totalCount = computePublishCount(stats);
    const changesCountHtml = totalCount > 0
        ? `<span class="cc-nav-count">${totalCount}</span>`
        : '';

    const overlay = document.createElement('div');
    overlay.className = 'admin-cc-overlay';
    overlay.innerHTML = `
        <div class="admin-cc-modal" role="dialog" aria-modal="true" aria-label="Centre de contrôle Admin">
            <aside class="cc-sidebar">
                <div class="cc-brand">
                    <div class="cc-brand-mark">HW</div>
                    <div class="cc-brand-text">Control Center<small>Admin</small></div>
                </div>
                <nav class="cc-nav" role="tablist">
                    <button class="cc-nav-item is-active" type="button" role="tab" data-tab="dashboard">
                        <i data-lucide="layout-grid"></i> Tableau de bord
                    </button>
                    <button class="cc-nav-item" type="button" role="tab" data-tab="changes">
                        <i data-lucide="list-checks"></i> Modifications
                        ${changesCountHtml}
                    </button>
                    <!-- Outils (23/11/2026, maquette écran 63) : sortis du tableau de bord. -->
                    <button class="cc-nav-item" type="button" role="tab" data-tab="tools">
                        <i data-lucide="wrench"></i> Outils
                    </button>
                    <button class="cc-nav-item" type="button" role="tab" data-tab="maintenance">
                        <i data-lucide="server"></i> Nettoyage
                    </button>
                    <button class="cc-nav-item${settingsTabHidden}" type="button" role="tab" data-tab="settings">
                        <i data-lucide="settings"></i> Configuration
                        ${!tokenOk ? '<span class="cc-nav-warn-dot" aria-label="Token manquant"></span>' : ''}
                    </button>
                </nav>
                <footer class="cc-sidebar-foot">
                    ${tokenOk
                        ? `<button class="cc-tokenchip is-ok" type="button" id="btn-cc-token-chip" title="${username ? `Connecté @${username}` : 'Token configuré'} — modifier">
                            <span class="dot"></span>${username ? `@${username}` : 'Token ok'}
                          </button>`
                        : `<button class="cc-tokenchip is-missing" type="button" id="btn-cc-token-chip" title="Token GitHub manquant — configurer">
                            <span class="dot"></span>Token manquant
                          </button>`
                    }
                    <a class="cc-repo-link" href="https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}" target="_blank" rel="noopener" title="Ouvrir le dépôt sur GitHub">
                        <i data-lucide="github"></i>${GITHUB_OWNER}/${GITHUB_REPO}
                    </a>
                </footer>
            </aside>
            <main class="cc-main">
                <header class="cc-topbar" id="cc-topbar">
                    <div class="cc-topbar-row">
                        <h2 class="cc-topbar-title">Tableau de bord <small>· vue d'ensemble</small></h2>
                        <button class="cc-close" type="button" id="btn-cc-close" aria-label="Fermer">
                            <i data-lucide="x"></i>
                        </button>
                    </div>
                    <div class="cc-subtabs" id="cc-topbar-subtabs" role="tablist"></div>
                </header>
                <section class="cc-panel" id="admin-cc-content" role="tabpanel">
                    <div class="cc-loading-state">
                        <i data-lucide="loader-2" class="spin cc-loading-icon"></i>
                        <div class="cc-loading-label">Analyse des modifications en cours…</div>
                    </div>
                </section>
                <footer class="cc-footer">
                    <span class="cc-footer-info">${totalCount > 0 ? 'Brouillon local · sauvegardé automatiquement' : 'Aucune modification locale'}</span>
                    <div class="cc-footer-actions">
                        <button class="cc-btn-ghost" type="button" id="btn-cc-close-foot">Fermer</button>
                        <button class="cc-btn-cta" type="button" id="btn-cc-publish" ${totalCount === 0 ? 'disabled' : ''} title="Publier toutes les modifications">
                            <i data-lucide="upload-cloud"></i>
                            Tout publier${totalCount > 0 ? ` <span class="cc-cta-count">${totalCount}</span>` : ''}
                        </button>
                    </div>
                </footer>
            </main>
        </div>
    `;

    document.body.appendChild(overlay);
    _ccModalOverlay = overlay;

    // Trigger CSS transition (paint avant ajout de la classe is-active)
    requestAnimationFrame(() => overlay.classList.add('is-active'));

    // Bind events après mise en DOM (un tick pour laisser les éléments
    // enfants être référençables par getElementById)
    setTimeout(() => {
        // — Sidebar nav (switch tab) —
        const navItems = overlay.querySelectorAll('.cc-nav-item');
        navItems.forEach(item => {
            item.addEventListener('click', () => {
                navItems.forEach(x => x.classList.remove('is-active'));
                item.classList.add('is-active');
                const tab = item.dataset.tab;
                updateTopbarTitle(tab);
                renderTab(tab, diffData, callbacks);
            });
        });

        // — Close handlers (topbar X + footer Fermer) —
        document.getElementById('btn-cc-close')?.addEventListener('click', closeCCModal);
        document.getElementById('btn-cc-close-foot')?.addEventListener('click', closeCCModal);

        // — Escape key ferme la modale (bonus a11y) —
        _ccEscHandler = (e) => {
            if (e.key === 'Escape') closeCCModal();
        };
        document.addEventListener('keydown', _ccEscHandler);

        // — Tokenchip → ouvre l'onglet Configuration (révèle s'il était
        //   masqué via cc-tab-hidden quand le token était valide) —
        document.getElementById('btn-cc-token-chip')?.addEventListener('click', () => {
            const settingsTabBtn = overlay.querySelector('.cc-nav-item[data-tab="settings"]');
            if (settingsTabBtn) {
                settingsTabBtn.classList.remove('cc-tab-hidden');
                settingsTabBtn.click();
            }
        });

        // — Bouton Publier (footer) —
        const btnPublish = document.getElementById('btn-cc-publish');
        if (btnPublish && callbacks.publishChanges) btnPublish.onclick = callbacks.publishChanges;

        // — Event delegation interne (clicks/changes dans #admin-cc-content) —
        bindCCEventDelegation(diffData, callbacks);

        // — Render initial tab —
        renderTab('dashboard', diffData, callbacks);

        // — Lucide icons (toute la modale, sidebar + topbar + footer compris) —
        createIcons({ icons: appIcons, root: overlay });
    }, 30);

    return overlay;
}

function bindCCEventDelegation(diffData, callbacks) {
    // Event Delegation for Admin Control Center
    const container = document.getElementById('admin-cc-content');
    if (container) {
        container.addEventListener('click', (e) => {
            // Close modal (PR 3 : custom shell, closeCCModal gère revoke + transition)
            if (e.target.closest('[data-action="close-modal"]')) {
                closeCCModal();
                return;
            }
            // Toggle Details
            const toggleBtn = e.target.closest('[data-action="toggle-details"]');
            if (toggleBtn) {
                const id = toggleBtn.dataset.id;
                if (callbacks.toggleDiffDetails) callbacks.toggleDiffDetails(id);
                return;
            }
            // Diff Actions
            const refuseBtn = e.target.closest('[data-action="refuse"]');
            if (refuseBtn) {
                const id = refuseBtn.dataset.id;
                // B2 — `data-scope` indique si on annule un POI (texte+coords),
                // les photos pending d'un POI, ou un circuit. Default = 'poi'
                // pour rétrocompat.
                const scope = refuseBtn.dataset.scope || 'poi';
                if (callbacks.processDecision) callbacks.processDecision(id, 'refuse', scope);
                return;
            }
            // B2 — Sub-router : changement de vue dans l'onglet Modifications
            const subPill = e.target.closest('[data-action="changes-subview"]');
            if (subPill) {
                const view = subPill.dataset.view;
                setChangesSubView(view);
                renderTab('changes', diffData, callbacks);
                return;
            }
            // B3 — Suppression unitaire d'une photo pending (corbeille)
            const removePhotoBtn = e.target.closest('[data-action="remove-photo"]');
            if (removePhotoBtn) {
                const poiId = removePhotoBtn.dataset.poiId;
                const photoId = removePhotoBtn.dataset.photoId;
                if (callbacks.removeAdminPhoto) callbacks.removeAdminPhoto(poiId, photoId);
                return;
            }
            // B3 — Action en lot : tout cocher / tout décocher
            const bulkBtn = e.target.closest('[data-action="bulk-photo-skip"]');
            if (bulkBtn) {
                const poiId = bulkBtn.dataset.poiId;
                const skipPublish = bulkBtn.dataset.skip === 'true';
                if (callbacks.bulkSetPhotoSkip) callbacks.bulkSetPhotoSkip(poiId, skipPublish);
                return;
            }
            // B3 — Repli/déplie d'une section photo (à publier / gardées en local)
            const sectionHeader = e.target.closest('[data-action="toggle-photo-section"]');
            if (sectionHeader) {
                const section = sectionHeader.closest('.cc-photo-section');
                if (section) {
                    section.classList.toggle('is-collapsed');
                    const isCollapsed = section.classList.contains('is-collapsed');
                    sectionHeader.setAttribute('aria-expanded', String(!isCollapsed));
                }
                return;
            }
            // Conflits à la publication (18/11/2026)
            const resolveBtn = e.target.closest('[data-action="resolve-conflict"]');
            if (resolveBtn) {
                _conflictPoiId = resolveBtn.dataset.id;
                renderTab('changes', diffData, callbacks);
                container.scrollTop = 0;
                return;
            }
            if (e.target.closest('[data-action="conflict-back"]')) {
                _conflictPoiId = null;
                renderTab('changes', diffData, callbacks);
                return;
            }
            const takeAll = e.target.closest('[data-action="conflict-take-all"]');
            if (takeAll) {
                const ta = conflictTextarea(container, takeAll.dataset.key);
                const src = takeAll.dataset.side === 'online' ? 'online' : 'local';
                const item = (diffData.pois || []).find(p => p.id === _conflictPoiId);
                const c = item?.conflicts?.find(x => x.key === takeAll.dataset.key);
                if (ta && c) {
                    ta.value = String(c[src] ?? '');
                    syncSentenceBoxes(ta.closest('.cc-conflict-field'), ta);
                }
                return;
            }
            if (e.target.closest('[data-action="conflict-apply"]')) {
                const id = _conflictPoiId;
                const choices = collectConflictChoices(container, diffData, id);
                _conflictPoiId = null;
                if (choices.length > 0 && callbacks.resolveConflicts) callbacks.resolveConflicts(id, choices);
                else renderTab('changes', diffData, callbacks);
                return;
            }

            const editorBtn = e.target.closest('[data-action="open-editor"]');
            if (editorBtn) {
                const id = editorBtn.dataset.id;
                if (callbacks.openEditorForPoi) callbacks.openEditorForPoi(id);
                return;
            }
        });

        // Version finale retouchée à la main : les cases suivent ce qu'elle contient.
        container.addEventListener('input', (e) => {
            if (e.target.matches('textarea[data-conflict-key]')) syncSentenceBoxes(e.target.closest('.cc-conflict-field'), e.target);
        });

        container.addEventListener('change', (e) => {
            // Écran « Résoudre », texte : une case par phrase (maquette validée
            // le 18/11/2026). Cocher ajoute la phrase à la fin de la version
            // finale, décocher la retire ; rien d'autre n'y bouge.
            if (e.target.matches('input.cc-conflict-sentence')) {
                const field = e.target.closest('.cc-conflict-field');
                const ta = field && conflictTextarea(field, field.dataset.key);
                if (ta) {
                    applySentenceBox(e.target, ta);
                    syncSentenceBoxes(field, ta);
                }
                return;
            }
            // Écran « Résoudre » : la carte cochée est mise en avant.
            if (e.target.matches('.cc-conflict-choice input[type="radio"]')) {
                const group = e.target.closest('.cc-conflict-field');
                group?.querySelectorAll('.cc-conflict-choice').forEach(l => {
                    l.classList.toggle('is-checked', !!l.querySelector('input:checked'));
                });
                return;
            }
            // (« update-draft » retiré le 14/09/2026 : écouteur sans émetteur — aucun
            // rendu ne produisait data-action="update-draft".)
            // Toggle skipPublish sur une photo pending. La fonction côté admin
            // déclenche un re-render complet (B3) pour déplacer la photo entre
            // les sections "À publier" et "Gardées en local". Pas de manipulation
            // DOM locale ici — un seul chemin de vérité.
            if (e.target.matches('[data-action="toggle-photo-skip"]')) {
                const poiId   = e.target.dataset.poiId;
                const photoId = e.target.dataset.photoId;
                const skipPublish = !e.target.checked;
                if (callbacks.togglePhotoSkip) callbacks.togglePhotoSkip(poiId, photoId, skipPublish);
            }
        });
    }

    // Icons rendered on the modal root (sidebar + topbar + footer + initial body)
    // PR 3 — `.hw-modal` n'existe plus (shell custom), on cible `.admin-cc-modal`.
    const modalRoot = document.querySelector('.admin-cc-modal');
    if (modalRoot) createIcons({ icons: appIcons, root: modalRoot });
}

/**
 * Rend une grille de vignettes photo pending pour un item POI (PR B3).
 *
 * 2 sections distinctes :
 *   - "À publier"      : skipPublish=false, sera uploadée au prochain Publier.
 *   - "Gardées en local" : skipPublish=true, ne sera jamais publiée. Repliable.
 *
 * Chaque vignette a :
 *   - case à cocher (toggle skipPublish individuel — comportement Chantier 2)
 *   - bouton corbeille (suppression unitaire — B3)
 *
 * Boutons en lot en haut de la grille :
 *   - "Tout cocher"   : toutes en "à publier" (skipPublish=false)
 *   - "Tout décocher" : toutes en "local" (skipPublish=true)
 *
 * @param {Object} item - Élément diffData.pois avec `pendingPhotos` et `id`.
 * @returns {string} HTML de la grille (ou chaîne vide si pas de photos pending).
 */
function renderPendingPhotoGrid(item) {
    if (!item.hasPendingPhotos || !Array.isArray(item.pendingPhotos) || item.pendingPhotos.length === 0) {
        return '';
    }

    const total = item.pendingPhotos.length;
    const toPublish = item.pendingPhotos.filter(p => !p.skipPublish);
    const keptLocal = item.pendingPhotos.filter(p => p.skipPublish);

    const renderCell = (photo) => {
        // Blob URL pour la miniature. Trackée via _trackBlobUrl pour revoke
        // explicite (PR C2) au close modal ou au re-render de la grille.
        // Évite la fuite qui s'accumulait à chaque bascule de vue.
        const url = _trackBlobUrl(URL.createObjectURL(photo.blob));
        const checked = !photo.skipPublish;
        const localClass = photo.skipPublish ? ' is-local' : '';
        const cellTitle = checked
            ? 'Décocher pour garder cette photo uniquement en local (ne pas publier)'
            : 'Cocher pour publier cette photo sur GitHub';
        return `
            <div class="cc-photo-cell-wrap">
                <label class="cc-photo-cell${localClass}" title="${cellTitle}">
                    <input type="checkbox"
                           class="cc-photo-checkbox"
                           data-action="toggle-photo-skip"
                           data-poi-id="${item.id}"
                           data-photo-id="${photo.id}"
                           ${checked ? 'checked' : ''}>
                    <img src="${url}" alt="" loading="lazy">
                    <span class="cc-photo-badge-local" aria-hidden="true">🔒 local</span>
                </label>
                <button class="cc-photo-remove-btn"
                        type="button"
                        data-action="remove-photo"
                        data-poi-id="${item.id}"
                        data-photo-id="${photo.id}"
                        title="Supprimer cette photo du brouillon"
                        aria-label="Supprimer cette photo">
                    <i data-lucide="trash-2"></i>
                </button>
            </div>
        `;
    };

    const renderSection = (label, items, sectionType, collapsed = false) => {
        if (items.length === 0) return '';
        const cells = items.map(renderCell).join('');
        const stateClass = collapsed ? ' is-collapsed' : '';
        return `
            <div class="cc-photo-section${stateClass}" data-section="${sectionType}">
                <button class="cc-photo-section-header"
                        type="button"
                        data-action="toggle-photo-section"
                        data-section="${sectionType}"
                        aria-expanded="${!collapsed}">
                    <i data-lucide="chevron-down" class="cc-photo-section-chevron"></i>
                    <span class="cc-photo-section-label">${label}</span>
                    <span class="cc-photo-section-count">${items.length}</span>
                </button>
                <div class="cc-photo-section-cells">${cells}</div>
            </div>
        `;
    };

    return `
        <div class="cc-photo-grid">
            <div class="cc-photo-grid-header">
                <div class="cc-photo-grid-title">
                    <i data-lucide="camera"></i>
                    <span>Photos</span>
                    <span class="cc-photo-grid-count">${toPublish.length}/${total} à publier</span>
                </div>
                <div class="cc-photo-grid-actions">
                    <button class="cc-photo-bulk-btn"
                            type="button"
                            data-action="bulk-photo-skip"
                            data-poi-id="${item.id}"
                            data-skip="false"
                            title="Marquer toutes les photos comme à publier">
                        <i data-lucide="check-square"></i> Tout cocher
                    </button>
                    <button class="cc-photo-bulk-btn"
                            type="button"
                            data-action="bulk-photo-skip"
                            data-poi-id="${item.id}"
                            data-skip="true"
                            title="Marquer toutes les photos comme gardées en local">
                        <i data-lucide="square"></i> Tout décocher
                    </button>
                </div>
            </div>
            ${renderSection('À publier',        toPublish, 'to-publish', false)}
            ${renderSection('Gardées en local', keptLocal, 'kept-local', true)}
        </div>
    `;
}

export function renderTab(tab, diffData, callbacks) {
    const container = document.getElementById('admin-cc-content');
    if (!container) return;

    // C2 — Révoque les blob URLs des anciennes miniatures avant chaque rendu.
    // Évite l'accumulation lors des bascules entre sous-vues / onglets.
    revokeAllPendingBlobUrls();

    // PR 5 — Reset des sub-tabs du topbar à chaque switch d'onglet. Les onglets
    // qui en ont besoin (changes, maintenance) les re-définiront eux-mêmes.
    setTopbarSubtabs('');

    // Sync footer + nav count avec le diffData courant. Sans ça, le bouton
    // "Tout publier" reste grisé après que prepareDiffData ait résolu (le
    // footer n'est construit qu'une fois à l'ouverture, avec diffData vide).
    syncFooterAndNavCount(diffData);

    // Tableau de bord et Outils partagent le calcul et les branchements (les
    // éléments absents de l'onglet affiché sont ignorés par bindCardAction).
    if (tab === 'dashboard' || tab === 'tools') {
        // PR 4 — Refonte Dashboard : hero (pending/synced/no-token) + 4 stats
        // cliquables + outils. La hiérarchie répond d'abord à "qu'est-ce qui
        // m'attend ?" (hero) avant "que puis-je faire ?" (outils).
        const stats = diffData.stats || {};
        const poisModified      = stats.poisModified      || 0;
        const circuitsModified  = stats.circuitsModified  || 0;
        const pendingPhotoCount = stats.pendingPhotoCount || 0;
        const testedChanged     = stats.testedChanged     || 0;
        const rejectedPending   = stats.rejectedPending   || 0;
        // testedChanged compte les CIRCUITS officiels coché "Fait" en attente
        // de publication serveur. Avec l'auto-publish (tested-sync.js), normalement
        // toujours 0 — n'apparaît que si le push auto a échoué (filet de sécurité).
        // Inclus dans le total ; sub-text affiché dans la carte CIRCUITS (pas Lieux).
        const totalCount = computePublishCount(stats);
        const hasToken = !!getStoredToken();
        const mapId = getActiveMapId();
        const mapLabel = getDestinationLabel(mapId);

        // — Hero variant —
        let heroHtml = '';
        if (!hasToken) {
            heroHtml = `
                <div class="cc-hero cc-hero--no-token">
                    <div class="cc-hero-mark"><i data-lucide="shield-x"></i></div>
                    <div class="cc-hero-text">
                        <div class="cc-hero-eyebrow">Configuration requise</div>
                        <h3 class="cc-hero-title">Token GitHub manquant</h3>
                        <p class="cc-hero-sub">Connecte ton Personal Access Token pour activer la publication.</p>
                    </div>
                    <button class="cc-btn-cta cc-btn-cta--inline" id="btn-cc-hero-config" type="button">
                        <i data-lucide="key-round"></i> Configurer
                    </button>
                </div>
            `;
        } else if (totalCount === 0) {
            // Empty state : hero apaisé (« tout synchronisé »), pas de stats
            // (toutes à 0, redondant avec le message), MAIS les outils restent
            // visibles via le flux principal — l'admin doit pouvoir accéder à
            // DM / Scout / Export / Import même quand le brouillon est vide.
            // Bug signalé 20/05/2026 : avant, return early ici masquait OUTILS.
            // Le bouton « Publier un circuit » du hero a été retiré : doublon
            // avec la card OUTILS « Publier un circuit » désormais visible.
            heroHtml = `
                <div class="cc-empty">
                    <div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div>
                    <h3 class="cc-empty-title">Tout est synchronisé.</h3>
                    <p class="cc-empty-sub">Aucune modification locale à publier sur ${mapLabel}. Continue sur le terrain — les nouvelles modifications apparaîtront ici.</p>
                </div>
            `;
        } else {
            // Pending state hero
            const breakdown = [];
            if (poisModified > 0)      breakdown.push(`${poisModified} lieu${poisModified > 1 ? 'x' : ''} modifié${poisModified > 1 ? 's' : ''}`);
            if (pendingPhotoCount > 0) breakdown.push(`${pendingPhotoCount} photo${pendingPhotoCount > 1 ? 's' : ''}`);
            if (circuitsModified > 0)  breakdown.push(`${circuitsModified} circuit${circuitsModified > 1 ? 's' : ''}`);
            if (testedChanged > 0)     breakdown.push(`${testedChanged} statut${testedChanged > 1 ? 's' : ''} testé${testedChanged > 1 ? 's' : ''}`);
            if (rejectedPending > 0)   breakdown.push(`${rejectedPending} rejet${rejectedPending > 1 ? 's' : ''} de candidats`);
            const subText = breakdown.join(' · ') || 'Modifications locales';
            // Pas de CTA inline dans le hero pending : doublon avec le bouton
            // "Tout publier" du footer (canonique, visible sur les 3 écrans).
            // Décision validée Stefan suite au feedback test PR #502.
            heroHtml = `
                <div class="cc-hero cc-hero--pending">
                    <div class="cc-hero-mark"><i data-lucide="upload-cloud"></i></div>
                    <div class="cc-hero-text">
                        <div class="cc-hero-eyebrow">À publier</div>
                        <h3 class="cc-hero-title">${totalCount} changement${totalCount > 1 ? 's' : ''} en attente sur ${mapLabel}</h3>
                        <p class="cc-hero-sub">${subText}</p>
                    </div>
                </div>
            `;
        }

        // — Stats grid (4 colonnes) —
        const statsHtml = `
            <div class="cc-stats">
                <button class="cc-stat${poisModified > 0 ? ' is-warn' : ''}" type="button" data-action="goto-changes" data-target-subview="lieux" title="Voir les lieux modifiés">
                    <span class="cc-stat-head"><i data-lucide="map-pin"></i> Lieux</span>
                    <span class="cc-stat-val">${poisModified}</span>
                    <span class="cc-stat-trend">${poisModified > 0 ? `${poisModified} en attente` : 'Aucun changement'}</span>
                </button>
                <button class="cc-stat${pendingPhotoCount > 0 ? ' is-warn' : ''}" type="button" data-action="goto-changes" data-target-subview="photos" title="Photos locales en attente d'upload">
                    <span class="cc-stat-head"><i data-lucide="camera"></i> Photos</span>
                    <span class="cc-stat-val">${pendingPhotoCount}</span>
                    <span class="cc-stat-trend">${pendingPhotoCount > 0 ? 'à publier' : 'Aucune photo'}</span>
                </button>
                <button class="cc-stat${(circuitsModified + testedChanged) > 0 ? ' is-warn' : ''}" type="button" data-action="goto-changes" data-target-subview="circuits" title="Voir les circuits modifiés">
                    <span class="cc-stat-head"><i data-lucide="route"></i> Circuits</span>
                    <span class="cc-stat-val">${circuitsModified}</span>
                    <span class="cc-stat-trend">${
                        circuitsModified > 0 && testedChanged > 0
                            ? `${circuitsModified} modifié${circuitsModified > 1 ? 's' : ''} · ${testedChanged} testé${testedChanged > 1 ? 's' : ''}`
                            : circuitsModified > 0
                                ? `${circuitsModified} en attente`
                                : testedChanged > 0
                                    ? `${testedChanged} statut${testedChanged > 1 ? 's' : ''} testé${testedChanged > 1 ? 's' : ''}`
                                    : 'Aucun changement'
                    }</span>
                </button>
            </div>
        `;

        // — Outils (cards, secondaires) —
        // Refactor 15/05/2026 : section élargie pour centraliser les outils admin
        // dans le CC admin (remplace l'ancien menu admin, devenu le bouton « Admin »).
        // MODÈLE C — cartes d'une destination NON publiée (brouillon GitHub) :
        // « Rendre publique » (bascule status:draft → published) et « Supprimer »
        // (deleteDraftGhCardHtml, plus bas). Plus de carte legacy « brouillon local »
        // (Option A retirée). Un brouillon modèle C a status:'draft' et pas de flag custom.
        const activeDest = state.destinations?.maps?.[state.currentMapId];
        const isDraftDest = !!activeDest && activeDest.status !== 'published';
        const makePublicCardHtml = isDraftDest ? `
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-publish-public" aria-label="Rendre cette destination publique (visible de tous)">
                <div class="cc-card-ico"><i data-lucide="globe"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Rendre publique</div>
                    <div class="cc-card-sub">Brouillon → visible de tous</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>` : '';

        // MODÈLE C (PR-4b-1) — suppression d'un brouillon GitHub : visible sur un
        // brouillon modèle C (status≠published && !custom, exclusion mutuelle avec la
        // carte legacy ci-dessus). Supprime sur GitHub (deleteDraftFromGitHub : entrée
        // retirée EN PREMIER) PUIS purge locale (deleteLocalDraftDestination). Réservé
        // aux brouillons — une dest publiée n'est pas supprimable (D1). Style danger, en dernier.
        const deleteDraftGhCardHtml = isDraftDest ? `
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-delete-dest-gh" aria-label="Supprimer ce brouillon de destination (définitif, GitHub + local)">
                <div class="cc-card-ico cc-card-ico--danger"><i data-lucide="trash-2"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Supprimer cette destination</div>
                    <div class="cc-card-sub">Brouillon — suppression définitive (GitHub + cet appareil)</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>` : '';

        // Dépôt de photos par destination (chantier 02/11/2026) : visible tant que la
        // destination active a un `photosRepo` ET des photos encore dans le dépôt
        // principal (photos-move.js). Disparaît une fois tout déménagé et publié.
        const photosToMove = activeDest?.photosRepo
            ? listPhotosToMove().reduce((n, p) => n + p.paths.length, 0)
            : 0;
        const movePhotosCardHtml = photosToMove > 0 ? `
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-move-photos" aria-label="Déménager les photos de cette destination vers son dépôt de photos">
                <div class="cc-card-ico"><i data-lucide="image-up"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Déménager les photos</div>
                    <div class="cc-card-sub">${photosToMove} photo(s) encore dans le dépôt principal → ${escapeXml(activeDest.photosRepo)}</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>` : '';

        // Onglet Outils (23/11/2026, maquette écran 63 validée par Stefan) : rangés
        // par groupe. « Exporter Master GeoJSON » et « Importer une carte (GeoJSON) »
        // retirés (plus d'utilité ; l'import datait d'avant les destinations).
        // Corbeille des rejets : sous-onglet « Lieux rejetés » de Nettoyage (écran 64).
        const toolsHtml = `
            <h4 class="cc-section-title">Terrain</h4>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-a-traiter" aria-label="À traiter : notes de balade et lieux créés sur le terrain">
                <div class="cc-card-ico"><i data-lucide="notebook-pen"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">À traiter</div>
                    <div class="cc-card-sub">Notes de balade et lieux créés sur le terrain</div>
                </div>
                <div class="cc-card-meta"><span class="cc-at-count" data-at-count hidden></span><i data-lucide="chevron-right"></i></div>
            </div>
            <h4 class="cc-section-title">Lieux</h4>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-mode-donnees" aria-label="Mode Données — éditer les lieux sur la vraie carte">
                <div class="cc-card-ico"><i data-lucide="sliders-horizontal"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Mode Données</div>
                    <div class="cc-card-sub">Éditer les lieux sur la vraie carte (liste + carte)</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-scout" aria-label="Scout — capturer une zone OSM sur la vraie carte">
                <div class="cc-card-ico"><i data-lucide="scan-eye"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Scout (Overpass)</div>
                    <div class="cc-card-sub">Capturer une zone sur la carte (OpenStreetMap)</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-osm-pass" aria-label="Passe drapeaux OSM — revue des POI off-route">
                <div class="cc-card-ico"><i data-lucide="flag"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Passe drapeaux OSM</div>
                    <div class="cc-card-sub">Revue des POI off-route + pré-pose Overpass</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            <h4 class="cc-section-title">Circuits</h4>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-upload-circuit-card" aria-label="Publier un circuit depuis un fichier GPX">
                <div class="cc-card-ico"><i data-lucide="upload-cloud"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Publier un circuit</div>
                    <div class="cc-card-sub">Depuis un fichier GPX</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            <h4 class="cc-section-title">Destination</h4>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-recalc-zones" aria-label="Compléter les quartiers (zones) de cette destination">
                <div class="cc-card-ico"><i data-lucide="layers"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Compléter les quartiers</div>
                    <div class="cc-card-sub">Récupérer + pousser les quartiers OSM (re-zonage auto des lieux)</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            <div class="cc-card cc-card--row" role="button" tabindex="0" id="btn-cc-tool-subdivide-zone" aria-label="Subdiviser un quartier en ses anciennes communes">
                <div class="cc-card-ico"><i data-lucide="layout-grid"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">Subdiviser un quartier</div>
                    <div class="cc-card-sub">Découper un quartier trop peuplé en ses subdivisions OSM (anciennes communes)</div>
                </div>
                <div class="cc-card-meta"><i data-lucide="chevron-right"></i></div>
            </div>
            ${makePublicCardHtml}
            ${movePhotosCardHtml}
            ${deleteDraftGhCardHtml}
        `;

        // « N lieux à vérifier » (23/11/2026, écrans 61-62) : captures Scout pas
        // encore validées. Pas une modification à publier (une capture ne part
        // jamais tant qu'elle n'est pas validée) → ne touche ni le message ni
        // « Tout publier ». Même compte que « Rendre publique » (sans les supprimés).
        const toVerify = (state.loadedFeatures || []).filter(
            (f) => isCandidate(f) && !(state.hiddenPoiIds || []).includes(getPoiId(f))
        ).length;
        const verifyHtml = toVerify === 0 ? '' : `
            <div class="cc-card cc-card--row cc-card--todo" role="button" tabindex="0" id="btn-cc-to-verify" aria-label="Voir sur la carte les lieux à valider">
                <div class="cc-card-ico"><i data-lucide="scan-eye"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">${toVerify} lieu${toVerify > 1 ? 'x' : ''} à valider sur ${mapLabel}</div>
                    <div class="cc-card-sub">Capturés par le Scout · ils ne seront pas publiés tant que vous ne les avez pas validés</div>
                </div>
                <div class="cc-card-meta">Voir sur la carte <i data-lucide="chevron-right"></i></div>
            </div>`;

        // Stats omises en empty state (totalCount=0) : 4 compteurs à 0 sont
        // redondants avec le hero « tout synchronisé ». Les outils ont leur onglet.
        // Notes privées en conflit (18/11/2026) : elles se règlent dans la fiche,
        // on les signale ici pour ne pas passer à côté.
        const noteConflicts = notesInConflict();
        const notesHtml = noteConflicts.length === 0 ? '' : `
            <div class="cc-conflict-banner" role="status">
                <i data-lucide="alert-triangle"></i>
                <span><strong>${noteConflicts.length} note${noteConflicts.length > 1 ? 's' : ''} en conflit</strong> : ${noteConflicts.map(n => escapeXml(n.name)).join(', ')}. Ouvre la fiche pour la résoudre.</span>
            </div>`;
        container.innerHTML = tab === 'tools'
            ? toolsHtml
            : notesHtml + heroHtml + (totalCount > 0 ? statsHtml : '') + '<div id="cc-a-traiter-slot"></div>' + verifyHtml;

        setTimeout(() => {
            // Hero CTA — uniquement no-token (variant pending n'a plus de bouton
            // inline, le footer "Tout publier" sert de CTA canonique).
            document.getElementById('btn-cc-hero-config')?.addEventListener('click', () => {
                const settingsTabBtn = document.querySelector('.cc-nav-item[data-tab="settings"]');
                if (settingsTabBtn) {
                    settingsTabBtn.classList.remove('cc-tab-hidden');
                    settingsTabBtn.click();
                }
            });

            // Outils — Publier un circuit
            const triggerUploadPanel = () => renderUploadCircuitPanel(diffData, callbacks);
            const uploadCard = document.getElementById('btn-cc-upload-circuit-card');
            if (uploadCard) {
                uploadCard.addEventListener('click', triggerUploadPanel);
                uploadCard.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        triggerUploadPanel();
                    }
                });
            }

            // Outils — Helper générique pour rendre une card cliquable au clavier
            const bindCardAction = (id, handler) => {
                const card = document.getElementById(id);
                if (!card) return;
                card.addEventListener('click', handler);
                card.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handler();
                    }
                });
            };

            // « À traiter » (« Saisie sur le terrain », PR C1, 19/12/2026) : sa
            // carte dans Outils ; sur le tableau de bord, une carte quand il y a
            // quelque chose (les notes après une lecture du dépôt privé).
            // Chargé à la demande (comme le Scout) : l'écran tire la carte.
            const aTraiter = () => import('./a-traiter-ui.js');
            const openATraiter = async (origin) => (await aTraiter()).renderATraiterPanel(container, {
                backLabel: origin === 'tools' ? 'Outils' : 'Tableau de bord',
                // Un lieu ajouté à son circuit : « Modifications » le montre au retour.
                onBack: async (changed) => {
                    const data = changed && callbacks?.refreshChanges ? await callbacks.refreshChanges() : diffData;
                    renderTab(origin, data, callbacks);
                },
                close: closeCCModal,
            });
            bindCardAction('btn-cc-tool-a-traiter', () => { void openATraiter('tools'); });
            void countATraiter().then(({ places, toJoin, notes }) => {
                const total = places + toJoin + (notes || 0);
                const count = container.querySelector('[data-at-count]');
                if (count) { count.hidden = !total; count.textContent = total ? String(total) : ''; }
                const slot = container.querySelector('#cc-a-traiter-slot');
                if (!slot || !total) return;
                slot.innerHTML = `
                    <div class="cc-card cc-card--row cc-card--todo" role="button" tabindex="0" id="btn-cc-a-traiter" aria-label="À traiter, de retour du terrain">
                        <div class="cc-card-ico"><i data-lucide="notebook-pen"></i></div>
                        <div class="cc-card-text">
                            <div class="cc-card-title">À traiter · de retour du terrain</div>
                            <div class="cc-card-sub">${escapeXml(summaryText(places, notes || 0, toJoin))}</div>
                        </div>
                        <div class="cc-card-meta">Voir <i data-lucide="chevron-right"></i></div>
                    </div>`;
                createIcons({ icons: appIcons, root: slot });
                bindCardAction('btn-cc-a-traiter', () => { void openATraiter('dashboard'); });
            }).catch((e) => console.warn('[À traiter] compte indisponible :', e));

            // « N lieux à vérifier » → la carte n'affiche que ces lieux.
            bindCardAction('btn-cc-to-verify', async () => {
                closeCCModal();
                const { showOnlyCandidates } = await import('./filter-panel.js');
                showOnlyCandidates();
            });

            // Outils — Scout (réunif Lot B) : mode plein-écran in-app (boîte bbox
            // sur la vraie carte + moisson Overpass). Remplace l'ancien onglet
            // séparé tools/scout.html (supprimé en Lot C).
            bindCardAction('btn-cc-tool-scout', async () => {
                closeCCModal();
                const { startScout } = await import('./scout.js');
                startScout();
            });

            // Outils — Compléter les quartiers (dégel de Zone). Récupère les quartiers
            // OSM sur l'étendue RÉELLE des POIs et complète le fichier {id}-zones.geojson
            // (brouillon LOCAL → IndexedDB ; dest GitHub / publiée → push GitHub). Ne
            // touche AUCUN POI : la Zone se dérive désormais à la volée de ce fichier
            // (getDerivedZone), donc compléter+pousser le fichier re-zone tout le monde
            // automatiquement au prochain chargement, sans « Tout publier ».
            bindCardAction('btn-cc-tool-recalc-zones', async () => {
                const mapId = state.currentMapId;
                const dest = state.destinations?.maps?.[mapId];
                if (!dest) {
                    showToast('Aucune destination active.', 'warning', 3500);
                    return;
                }
                if (!(state.loadedFeatures || []).length) {
                    showToast('Cette destination ne contient aucun lieu.', 'warning', 3500);
                    return;
                }
                const isLocalDraft = dest.custom === true;
                // Dest GitHub / publiée → push du fichier de zones → token requis. Un
                // brouillon local persiste ses zones en IndexedDB → pas de token.
                if (!isLocalDraft && !getStoredToken()) {
                    showToast('Connecte ton token GitHub (onglet Connexion) pour pousser les quartiers.', 'warning', 4500);
                    return;
                }
                const { hwConfirm, hwAlert } = await import('./modal.js');
                closeCCModal();
                const pushNote = isLocalDraft
                    ? '<p>Les quartiers seront enregistrés sur cet appareil (brouillon local).</p>'
                    : '<p>Le fichier des quartiers sera poussé sur GitHub. Au prochain chargement, les lieux retrouveront leur quartier <strong>automatiquement</strong> (plus besoin de « Tout publier »).</p>';
                // Destination à territoire : les quartiers = les communes du territoire
                // (les autres sont retirés), requête plus longue (~1 min pour la Wallonie).
                const sourceNote = dest.territoryOsmId
                    ? '<p>Heripia récupère toutes les communes OpenStreetMap du territoire de la destination (environ une minute) et retire les quartiers qui sont en dehors. La zone de chaque lieu se recalcule alors toute seule.</p>'
                    : '<p>Heripia récupère les quartiers OpenStreetMap sur l\'étendue réelle des lieux et complète ceux qui manquaient. La zone de chaque lieu se recalcule alors toute seule.</p>';
                const ok = await hwConfirm({
                    title: 'Compléter les quartiers',
                    body: `<p>Compléter les quartiers de <strong>${escapeXml(dest.name || mapId)}</strong> ?</p>`
                        + sourceNote
                        + pushNote,
                    confirmLabel: 'Compléter',
                    cancelLabel: 'Annuler',
                });
                if (!ok) return;
                try {
                    showToast('Récupération des quartiers OpenStreetMap…', 'info', 4000);
                    const { completeDestinationZones } = await import('./recalc-zones.js');
                    const res = await completeDestinationZones();

                    // Push du fichier de zones UNIQUEMENT si le jeu a changé (quartiers ajoutés,
                    // ou retirés hors territoire) : re-compléter une dest déjà complète ne doit
                    // pas créer un commit identique.
                    // Un brouillon LOCAL a déjà persisté ses zones dans completeDestinationZones.
                    const changed = res.zonesAdded > 0 || res.zonesRemoved > 0;
                    let pushedNote = '';
                    if (res.isLocalDraft) {
                        pushedNote = '<p>Quartiers enregistrés sur cet appareil ✓</p>';
                    } else if (changed) {
                        const { pushDestinationZones } = await import('./publish-destination.js');
                        await pushDestinationZones(res.mapId, res.zones, (msg) => showToast(msg, 'info', 2500));
                        pushedNote = '<p>Fichier des quartiers poussé sur GitHub ✓</p>';
                    } else {
                        pushedNote = '<p>Aucun nouveau quartier à ajouter (jeu déjà complet).</p>';
                    }

                    const finalNote = res.isLocalDraft
                        ? ''
                        : (changed
                            ? '<p>Recharge l\'app après le déploiement GitHub Pages (~1-2 min) pour voir le re-zonage.</p>'
                            : '');
                    const removedNote = res.zonesRemoved > 0
                        ? ` ; <strong>${res.zonesRemoved}</strong> retiré(s), hors du territoire`
                        : '';
                    await hwAlert({
                        title: 'Quartiers complétés ✓',
                        body: `<p><strong>${res.zonesAdded}</strong> quartier(s) ajouté(s)${removedNote} (${res.zonesTotal} au total).</p>`
                            + '<p>La zone des lieux est recalculée à la volée — carte et filtre sont déjà à jour ici.</p>'
                            + pushedNote
                            + finalNote,
                    });
                } catch (e) {
                    await hwAlert({
                        title: 'Échec',
                        body: `<p>La récupération des quartiers n'a pas abouti :</p><p><em>${escapeXml(e.message)}</em></p>`
                            + '<p>Rien n\'a été publié — tu peux réessayer.</p>',
                    });
                }
            });

            // Outils — Subdiviser un quartier (29/10/2026, Charleroi : 124 lieux dans une
            // seule commune). Remplace une zone par ses subdivisions OSM (anciennes
            // communes, admin_level juste en dessous) puis pousse {id}-zones.geojson.
            // Comme « Compléter les quartiers », ne touche aucun POI : la zone se dérive.
            bindCardAction('btn-cc-tool-subdivide-zone', async () => {
                const mapId = state.currentMapId;
                const dest = state.destinations?.maps?.[mapId];
                if (!dest) {
                    showToast('Aucune destination active.', 'warning', 3500);
                    return;
                }
                const isLocalDraft = dest.custom === true;
                if (!isLocalDraft && !getStoredToken()) {
                    showToast('Connecte ton token GitHub (onglet Connexion) pour pousser les quartiers.', 'warning', 4500);
                    return;
                }
                const { zonesWithCounts, subdivideZone, restoreZones } = await import('./recalc-zones.js');
                const zones = zonesWithCounts();
                if (!zones.length) {
                    showToast('Aucun quartier OSM chargé pour cette destination.', 'warning', 4000);
                    return;
                }
                const { hwSelect, hwConfirm, hwAlert } = await import('./modal.js');
                closeCCModal();
                const choice = await hwSelect({
                    title: 'Subdiviser un quartier',
                    body: `<p>Quel quartier de <strong>${escapeXml(dest.name || mapId)}</strong> découper ? Les plus peuplés sont en tête.</p>`,
                    options: zones.map(z => ({ value: String(z.osmId), label: `${z.name} — ${z.count} lieu${z.count > 1 ? 'x' : ''}` })),
                    confirmLabel: 'Choisir',
                });
                if (choice === null) return;
                const zone = zones.find(z => String(z.osmId) === choice);
                const ok = await hwConfirm({
                    title: 'Subdiviser un quartier',
                    body: `<p>Remplacer <strong>${escapeXml(zone.name)}</strong> par ses subdivisions OpenStreetMap (anciennes communes) ?</p>`
                        + '<p>La zone de chaque lieu se recalcule alors toute seule. « Compléter les quartiers » ne remettra pas le quartier d\'origine par-dessus.</p>'
                        + (isLocalDraft
                            ? '<p>Les quartiers seront enregistrés sur cet appareil (brouillon local).</p>'
                            : '<p>Le fichier des quartiers sera poussé sur GitHub.</p>'),
                    confirmLabel: 'Subdiviser',
                    cancelLabel: 'Annuler',
                });
                if (!ok) return;
                let res = null;
                try {
                    showToast('Récupération des subdivisions OpenStreetMap…', 'info', 4000);
                    res = await subdivideZone(zone.osmId);
                    let pushedNote = '<p>Quartiers enregistrés sur cet appareil ✓</p>';
                    if (!res.isLocalDraft) {
                        const { pushDestinationZones } = await import('./publish-destination.js');
                        await pushDestinationZones(res.mapId, res.zones, (msg) => showToast(msg, 'info', 2500),
                            `chore(zones): subdivise « ${res.parentName} » (${res.mapId})`);
                        pushedNote = '<p>Fichier des quartiers poussé sur GitHub ✓</p>'
                            + '<p>Recharge l\'app après le déploiement GitHub Pages (~1-2 min) sur tes autres appareils.</p>';
                    }
                    await hwAlert({
                        title: 'Quartier subdivisé ✓',
                        body: `<p><strong>${escapeXml(res.parentName)}</strong> est remplacé par <strong>${res.subNames.length}</strong> quartiers :</p>`
                            + `<p>${res.subNames.map(n => escapeXml(n)).sort((a, b) => a.localeCompare(b, 'fr')).join(', ')}.</p>`
                            + '<p>La zone des lieux est recalculée — carte et filtre sont déjà à jour ici.</p>'
                            + pushedNote,
                    });
                } catch (e) {
                    // Subdivision faite ici mais pas poussée : on remet les quartiers
                    // d'avant, pour que cet appareil ne diverge pas de GitHub.
                    if (res && !res.isLocalDraft) restoreZones(res.previous);
                    await hwAlert({
                        title: 'Échec',
                        body: `<p>La subdivision n'a pas abouti :</p><p><em>${escapeXml(e.message)}</em></p>`
                            + '<p>Rien n\'a été publié — tu peux réessayer.</p>',
                    });
                }
            });

            // Outils — « Rendre publique » (MODÈLE C) : bascule status:draft → published
            // (setDestinationPublished, un micro-push de destinations.json). Visible sur
            // toute destination non publiée. La curation a déjà été poussée par « Tout
            // publier » ; ici on ne fait que la rendre visible de tous.
            bindCardAction('btn-cc-tool-publish-public', async () => {
                const mapId = state.currentMapId;
                const dest = state.destinations?.maps?.[mapId];
                if (!dest || dest.status === 'published') {
                    showToast('Cette destination est déjà publique.', 'warning', 3500);
                    return;
                }
                // Même générateur que le push : le compte affiché = le compte publié.
                // keepCandidates:false → seuls les lieux CURÉS comptent (candidats écartés).
                const { generateMasterGeoJSONData } = await import('./admin-geojson.js');
                const { isCandidate, getPoiId } = await import('./utils.js');
                const n = generateMasterGeoJSONData([], { keepCandidates: false })?.features?.length || 0;
                // Garde hiddenPoiIds (comme le filtre, data.js:435) : un candidat SUPPRIMÉ
                // (masqué via hiddenPoiIds par deletePoi sans être retiré de loadedFeatures)
                // ne doit PAS compter dans « lieux à curer ».
                const candCount = (state.loadedFeatures || []).filter(
                    (f) => isCandidate(f) && !(state.hiddenPoiIds || []).includes(getPoiId(f))
                ).length;
                if (n === 0) {
                    showToast('Aucun lieu curé à publier — valide au moins un lieu (« Valider ») d\'abord.', 'warning', 4500);
                    return;
                }
                const { hwConfirm, hwAlert } = await import('./modal.js');
                closeCCModal(); // fermer le CC avant les modales (évite l'empilement)
                const candNote = candCount > 0
                    ? `<p><strong>${candCount} lieu(x) encore à valider</strong> resteront privés (gardés en local pour les valider plus tard).</p>`
                    : '';
                const ok = await hwConfirm({
                    title: 'Rendre publique',
                    body: `<p>Rendre <strong>${escapeXml(dest.name || mapId)}</strong> <em>visible de tous</em> ?</p>`
                        + `<p>${n} lieu(x) curé(s) seront publiés.</p>`
                        + candNote
                        + `<p>Astuce : fais « Tout publier » avant si tu veux aussi publier circuits et photos.</p>`,
                    confirmLabel: 'Rendre publique',
                    cancelLabel: 'Annuler',
                });
                if (!ok) return;
                try {
                    const { setDestinationPublished } = await import('./publish-destination.js');
                    const res = await setDestinationPublished(mapId, (msg) => showToast(msg, 'info', 2500));
                    const keptNote = res.candidatesKept > 0
                        ? `<p>${res.candidatesKept} lieu(x) à valider gardé(s) en local (non publics).</p>`
                        : '';
                    await hwAlert({
                        title: 'Destination publiée ✓',
                        body: `<p><strong>${escapeXml(res.name)}</strong> est désormais publique (${res.pois} lieu(x)).</p>`
                            + keptNote
                            + `<p>Visible de tous d'ici 1 à 2 min (déploiement GitHub Pages).</p>`,
                    });
                } catch (e) {
                    await hwAlert({
                        title: 'Échec de la publication',
                        body: `<p>La publication n'a pas abouti :</p><p><em>${escapeXml(e.message)}</em></p>`
                            + `<p>Rien n'a changé — tu peux réessayer.</p>`,
                    });
                }
            });

            // Outils — « Déménager les photos » (dépôt de photos par destination) :
            // copie les photos encore dans le dépôt principal vers le dépôt de la
            // destination, puis change leurs adresses dans les données locales. La
            // publication reste celle de « Tout publier », relue par l'admin.
            bindCardAction('btn-cc-tool-move-photos', async () => {
                const mapId = state.currentMapId;
                const dest = state.destinations?.maps?.[mapId];
                const places = listPhotosToMove();
                const count = places.reduce((n, p) => n + p.paths.length, 0);
                if (!dest?.photosRepo || count === 0) {
                    showToast('Aucune photo à déménager.', 'info', 3500);
                    return;
                }
                const { hwConfirm, hwAlert } = await import('./modal.js');
                closeCCModal();
                const ok = await hwConfirm({
                    title: 'Déménager les photos',
                    body: `<p>Copier <strong>${count} photo(s)</strong> de ${places.length} lieu(x) dans <strong>${escapeXml(dest.photosRepo)}</strong>, puis changer leurs adresses.</p>`
                        + `<p>Les fichiers sont copiés tels quels. Rien n'est effacé du dépôt principal.</p>`
                        + `<p>Compter une à deux minutes : il faut attendre que les photos soient en ligne. Ensuite, relis les lieux modifiés et fais « Tout publier ».</p>`,
                    confirmLabel: 'Déménager',
                    cancelLabel: 'Annuler',
                });
                if (!ok) return;
                try {
                    const res = await movePhotosToRepo(mapId, (msg) => showToast(msg, 'info', 2500));
                    const problems = [
                        ...res.failed.map((f) => `<li>${escapeXml(f.path)} : ${escapeXml(f.error)}</li>`),
                        ...res.notOnline.map((url) => `<li>${escapeXml(url.split('/').pop())} : pas encore en ligne</li>`),
                    ];
                    await hwAlert({
                        title: problems.length ? 'Déménagement incomplet' : 'Photos déménagées ✓',
                        body: `<p>${res.copied} photo(s) copiée(s)${res.alreadyThere ? `, ${res.alreadyThere} déjà présente(s)` : ''}. Adresses changées pour ${res.places} lieu(x).</p>`
                            + (problems.length
                                ? `<p>Restées à leur ancienne adresse :</p><ul>${problems.join('')}</ul><p>Tu peux relancer l'outil : ce qui est fait ne sera pas refait.</p>`
                                : '')
                            + (res.places ? `<p>Ouvre le Centre de Contrôle, relis les lieux modifiés et fais « Tout publier ».</p>` : ''),
                    });
                } catch (e) {
                    await hwAlert({
                        title: 'Échec du déménagement',
                        body: `<p>${escapeXml(e.message)}</p><p>Aucune adresse n'a changé.</p>`,
                    });
                }
            });

            // Outils — « Supprimer cette destination » (MODÈLE C, PR-4b-1) : brouillon
            // GitHub. Supprime sur GitHub (deleteDraftFromGitHub : entrée EN PREMIER, puis
            // fichiers) PUIS purge les données LOCALES (deleteLocalDraftDestination), puis
            // bascule sur la dest publiée par défaut + reload. Réservé aux brouillons (D1).
            bindCardAction('btn-cc-tool-delete-dest-gh', async () => {
                const mapId = state.currentMapId;
                const dest = state.destinations?.maps?.[mapId];
                if (!dest || dest.status === 'published') {
                    showToast('Une destination publiée ne peut pas être supprimée ici.', 'warning', 3500);
                    return;
                }
                const name = dest.name || mapId;
                // Volontairement `activeMapId` et NON getActiveMapId() : on cherche la
                // destination par DÉFAUT vers laquelle retomber, or la destination
                // COURANTE est potentiellement celle qu'on est en train de supprimer.
                const fallback = state.destinations?.activeMapId || DEFAULT_MAP_ID;
                const { hwConfirm, hwAlert } = await import('./modal.js');
                closeCCModal();
                const ok = await hwConfirm({
                    title: 'Supprimer la destination',
                    body: `<p>Supprimer définitivement le brouillon <strong>${escapeXml(name)}</strong> ?</p>`
                        + `<p>La destination sera <strong>retirée de GitHub</strong> (elle disparaît pour tous) et <strong>toutes ses données locales</strong> (lieux scoutés/curés, circuits, photos, zones) seront effacées. <strong>Action irréversible.</strong></p>`
                        + `<p>Astuce : fais d'abord une <em>Sauvegarde</em> si tu veux pouvoir le restaurer.</p>`,
                    confirmLabel: 'Supprimer',
                    cancelLabel: 'Annuler',
                });
                if (!ok) return;
                try {
                    const { deleteDraftFromGitHub } = await import('./publish-destination.js');
                    await deleteDraftFromGitHub(mapId, (msg) => showToast(msg, 'info', 2500));
                    // Purge locale (customPois, userData, circuits, photos, zones, scan box).
                    const { deleteLocalDraftDestination } = await import('./local-destinations.js');
                    await deleteLocalDraftDestination(mapId);
                    try { localStorage.setItem('hw_active_dest', fallback); } catch (_) {}
                    showToast(`Brouillon « ${name} » supprimé.`, 'success', 2500);
                    setTimeout(() => { location.href = `${location.pathname}?map=${encodeURIComponent(fallback)}`; }, 700);
                } catch (e) {
                    await hwAlert({
                        title: 'Échec de la suppression',
                        body: `<p>La suppression n'a pas abouti :</p><p><em>${escapeXml(e.message)}</em></p>`
                            + `<p>Rien (ou peu) n'a été supprimé — tu peux réessayer.</p>`,
                    });
                }
            });

            // Outils — Passe drapeaux OSM (PR 3/5 chantier point d'accès v2)
            // Ferme le CC puis lance le mode plein-écran (panneau gauche + carte
            // + barre d'action). La sidebar HW V2 est masquée le temps de la
            // session via body.osm-pass-active.
            bindCardAction('btn-cc-tool-osm-pass', async () => {
                closeCCModal();
                const { startOsmPass } = await import('./osm-pass.js');
                startOsmPass();
            });

            // Outils — Mode Données (réunif A3a) : mode plein-écran admin (liste +
            // vraie carte ; RichEditor en tiroir = A3b, filtres/destination = A3c).
            bindCardAction('btn-cc-tool-mode-donnees', async () => {
                closeCCModal();
                const { startModeDonnees } = await import('./mode-donnees.js');
                startModeDonnees();
            });

            // Stat-cards → goto changes sub-view
            const goChanges = (targetSubview) => {
                if (targetSubview) setChangesSubView(targetSubview);
                document.querySelector('.cc-nav-item[data-tab="changes"]')?.click();
            };
            document.querySelectorAll('[data-action="goto-changes"]').forEach(el => {
                el.onclick = () => goChanges(el.dataset.targetSubview);
            });

        }, 0);
    } else if (tab === 'changes') {
        // PR 5 — Sub-router intégré au topbar (.cc-subtabs), groupes typés
        // par couleur sémantique, diff cards sans clipping (multi-ligne).
        const subviewItems = computeChangesSubviewItems(diffData);
        const totalCount = subviewItems.lieux.length + subviewItems.photos.length + subviewItems.circuits.length;

        // Rejets de candidats en attente (02/11/2026) : comptés dans le badge et dans
        // « Tout publier », mais sans sous-vue (leur liste est la corbeille des rejets).
        // On les nomme ici, sinon le badge disait 1 et l'onglet « Aucune modification ».
        const rejectedPending = diffData?.stats?.rejectedPending || 0;
        const rejectedLabel = `${rejectedPending} rejet${rejectedPending > 1 ? 's' : ''} de candidats`;

        // Topbar title : indique le total à publier
        const pendingCand = subviewItems.pendingCandidates.length;
        const subParts = [];
        if (totalCount > 0) subParts.push(`${totalCount} en attente`);
        if (pendingCand > 0) subParts.push(`${pendingCand} candidat${pendingCand > 1 ? 's' : ''} à valider`);
        if (rejectedPending > 0) subParts.push(rejectedLabel);
        updateTopbarTitle('changes', { subOverride: subParts.join(' · ') });

        if (totalCount === 0 && rejectedPending > 0 && pendingCand === 0) {
            container.innerHTML = `
                <div class="cc-empty">
                    <div class="cc-empty-mark"><i data-lucide="trash-2"></i></div>
                    <h3 class="cc-empty-title">${rejectedLabel} en attente.</h3>
                    <p class="cc-empty-sub">${rejectedPending > 1 ? 'Ils partiront' : 'Il partira'} avec « Tout publier », en une fois. La liste est dans Nettoyage → Lieux rejetés.</p>
                </div>
            `;
            createIcons({ icons: appIcons, root: container });
            return;
        }

        if (totalCount === 0 && pendingCand === 0) {
            container.innerHTML = `
                <div class="cc-empty">
                    <div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div>
                    <h3 class="cc-empty-title">Aucune modification en attente.</h3>
                    <p class="cc-empty-sub">Toutes les modifications locales ont été publiées ou annulées.</p>
                </div>
            `;
            createIcons({ icons: appIcons, root: container });
            return;
        }

        // — Sub-tabs dans le topbar (Lieux / Photos / Circuits) —
        // Intégrés à la barre du panneau plutôt que sous forme de pills internes
        // (un seul paradigme de nav plutôt que deux comme avant).
        const subtabsHtml = renderChangesSubtabs(subviewItems, _changesSubView);
        setTopbarSubtabs(subtabsHtml, (view) => {
            setChangesSubView(view);
            renderTab('changes', diffData, callbacks);
        });

        // — Body : la sous-vue active uniquement —
        let bodyHtml = '';
        const conflictItem = _conflictPoiId
            ? subviewItems.lieux.find(p => p.id === _conflictPoiId && p.conflicts?.length)
            : null;
        if (!conflictItem) _conflictPoiId = null;
        destroyConflictMap();
        if (_changesSubView === 'lieux' && conflictItem) {
            container.innerHTML = renderConflictView(conflictItem);
            initConflictMap(container, conflictItem);
            createIcons({ icons: appIcons, root: container });
            return;
        } else if (_changesSubView === 'lieux') {
            bodyHtml = renderLieuxView(subviewItems.lieux, subviewItems.pendingCandidates);
        } else if (_changesSubView === 'photos') {
            bodyHtml = renderPhotosView(subviewItems.photos);
        } else if (_changesSubView === 'circuits') {
            bodyHtml = renderCircuitsView(subviewItems.circuits);
        }
        container.innerHTML = bodyHtml;

    } else if (tab === 'settings') {
        // PR 7 — Refonte Config : carte connexion GitHub (avatar + scopes badges
        // si token connecté), input PAT avec aide contextuelle, carte dépôt.
        // Layout centré max-width 680px pour la lisibilité.
        const token = getStoredToken() || '';
        const username = getStoredUsername();
        const tokenOk = !!token;

        // — Section Connexion GitHub —
        let connectionHtml = '';
        if (tokenOk) {
            const avatarUrl = username
                ? `https://github.com/${encodeURIComponent(username)}.png?size=96`
                : '';
            connectionHtml = `
                <h4 class="cc-section-title">Connexion GitHub</h4>
                <div class="cc-card cc-card--row cc-card--config">
                    ${avatarUrl ? `<img class="cc-config-avatar" src="${avatarUrl}" alt="" loading="lazy">` : '<div class="cc-card-ico"><i data-lucide="github"></i></div>'}
                    <div class="cc-card-text">
                        <div class="cc-card-title">${username ? `@${username}` : 'Token configuré'}</div>
                        <div class="cc-config-badges">
                            <span class="status-badge sb-ok"><span class="dot"></span>repo</span>
                            <span class="status-badge sb-ok"><span class="dot"></span>gist</span>
                        </div>
                    </div>
                    <div class="cc-card-meta">
                        <button class="cc-diff-btn cc-diff-btn--danger" type="button" id="btn-cc-disconnect" title="Supprimer le token">
                            <i data-lucide="log-out"></i> Déconnecter
                        </button>
                    </div>
                </div>
            `;
        } else {
            connectionHtml = `
                <h4 class="cc-section-title">Connexion GitHub</h4>
                <div class="cc-card cc-card--row cc-card--config">
                    <div class="cc-card-ico cc-card-ico--danger">
                        <i data-lucide="github"></i>
                    </div>
                    <div class="cc-card-text">
                        <div class="cc-card-title">Aucun token configuré</div>
                        <div class="cc-card-sub">Connecte ton compte GitHub pour publier les modifications.</div>
                    </div>
                </div>
            `;
        }

        // — Section Personal Access Token (input) —
        const patHtml = `
            <h4 class="cc-section-title">Personal Access Token</h4>
            <div class="cc-card cc-card--padded cc-card--block">
                <div class="cc-config-pat-header">
                    <p class="cc-card-hint">
                        Token stocké localement sur cet appareil.
                    </p>
                    <a href="https://github.com/settings/tokens?type=beta" target="_blank" rel="noopener" class="cc-config-help" id="link-cc-pat-help">
                        <i data-lucide="external-link"></i> Comment créer un PAT&nbsp;?
                    </a>
                </div>
                <input type="password" id="cc-token-input" value="${token}" class="cc-config-input" placeholder="ghp_••••••••••••••••••••••••" autocomplete="off" spellcheck="false">
                <button id="btn-save-token" class="cc-btn-cta cc-btn-cta--full">
                    <i data-lucide="save"></i> Sauvegarder
                </button>
                <div class="cc-config-scopes-note">
                    <strong>Scopes requis :</strong>
                    <code>repo</code> (publier les modifications)
                    · <code>gist</code> (sync inter-devices admin)
                </div>
            </div>
        `;

        // — Section Serveur Overpass (28/10/2026) — clé overpass.ch par appareil,
        //   pour Scout, zones d'une nouvelle destination et drapeaux. Sans clé :
        //   overpass-api.de seul, serveur public souvent saturé. —
        const overpassKeyOk = hasOverpassKey();
        const overpassHtml = `
            <h4 class="cc-section-title">Serveur Overpass</h4>
            <div class="cc-card cc-card--padded cc-card--block">
                <div class="cc-config-pat-header">
                    <p class="cc-card-hint">
                        ${overpassKeyOk
                            ? 'Clé overpass.ch enregistrée sur cet appareil. Secours : overpass-api.de.'
                            : 'Aucune clé : Scout, quartiers et drapeaux passent par overpass-api.de, serveur public souvent saturé.'}
                    </p>
                </div>
                <input type="password" id="cc-overpass-key-input" class="cc-config-input" placeholder="${overpassKeyOk ? 'Nouvelle clé (laisser vide pour supprimer)' : 'Clé overpass.ch'}" autocomplete="off" spellcheck="false">
                <button id="btn-save-overpass-key" class="cc-btn-cta cc-btn-cta--full">
                    <i data-lucide="save"></i> ${overpassKeyOk ? 'Remplacer ou supprimer la clé' : 'Sauvegarder'}
                </button>
            </div>
        `;

        // — Section Dépôt GitHub —
        const repoHtml = `
            <h4 class="cc-section-title">Dépôt GitHub</h4>
            <div class="cc-card cc-card--row">
                <div class="cc-card-ico"><i data-lucide="github"></i></div>
                <div class="cc-card-text">
                    <div class="cc-card-title">${GITHUB_OWNER} / ${GITHUB_REPO}</div>
                    <div class="cc-card-sub">Branche <code>main</code> · destination de publication</div>
                </div>
                <div class="cc-card-meta">
                    <a class="cc-diff-btn" href="https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}" target="_blank" rel="noopener" title="Ouvrir le dépôt sur GitHub">
                        <i data-lucide="external-link"></i> Ouvrir
                    </a>
                </div>
            </div>
        `;

        // — Section Notes privées (18/11/2026) — remplace « Migrer mes notes »
        // (10/08/2026), qui envoyait toutes les notes locales en ÉCRASANT celles
        // du dépôt. La synchronisation par version (note-sync.js) tourne seule au
        // démarrage et au retour du réseau ; ce bouton la lance à la demande.
        const migrateNotesHtml = tokenOk ? `
            <h4 class="cc-section-title">Notes privées</h4>
            <div class="cc-card cc-card--padded cc-card--block">
                <p class="cc-card-hint">
                    Tes notes se synchronisent seules avec heripia-travail, au démarrage
                    et au retour du réseau. Une note changée sur les deux appareils
                    n'est jamais écrasée : la fiche te propose de la résoudre.
                </p>
                <button id="btn-migrate-notes" class="cc-btn-cta cc-btn-cta--full">
                    <i data-lucide="refresh-cw"></i> Synchroniser mes notes maintenant
                </button>
            </div>
        ` : '';

        container.innerHTML = `
            <div class="cc-config-layout">
                ${connectionHtml}
                ${patHtml}
                ${overpassHtml}
                ${repoHtml}
                ${migrateNotesHtml}
            </div>
        `;

        setTimeout(() => {
            const btnSave = document.getElementById('btn-save-token');
            if (btnSave) btnSave.onclick = async () => {
                const val = document.getElementById('cc-token-input').value.trim();
                if (!val) {
                    saveToken('');
                    showToast('Token supprimé', 'info');
                    renderTab('settings', diffData, callbacks);
                    return;
                }
                btnSave.disabled = true;
                const originalHTML = btnSave.innerHTML;
                btnSave.textContent = 'Vérification…';
                try {
                    const result = await validateToken(val);
                    if (!result.ok) {
                        showToast(`Token rejeté : ${result.error}`, 'error', 5000);
                        return;
                    }
                    saveToken(val, result.username);
                    if (result.missingScopes && result.missingScopes.length > 0) {
                        showToast(
                            `Connecté @${result.username} — scopes manquants : ${result.missingScopes.join(', ')}`,
                            'warning',
                            6000
                        );
                    } else {
                        showToast(`Connecté @${result.username}`, 'success');
                    }
                    renderTab('settings', diffData, callbacks);
                } finally {
                    btnSave.disabled = false;
                    btnSave.innerHTML = originalHTML;
                    createIcons({ icons: appIcons, root: btnSave });
                }
            };

            // — Clé overpass.ch : vérifiée avant d'être retenue ; vide = suppression —
            const btnOverpass = document.getElementById('btn-save-overpass-key');
            if (btnOverpass) btnOverpass.onclick = async () => {
                const val = document.getElementById('cc-overpass-key-input').value.trim();
                if (!val) {
                    if (hasOverpassKey()) {
                        saveOverpassKey('');
                        showToast('Clé overpass.ch supprimée', 'info');
                        renderTab('settings', diffData, callbacks);
                    }
                    return;
                }
                btnOverpass.disabled = true;
                const originalHTML = btnOverpass.innerHTML;
                btnOverpass.textContent = 'Vérification…';
                try {
                    const result = await testOverpassKey(val);
                    if (!result.ok) {
                        showToast(`Clé non retenue : ${result.error}`, 'error', 5000);
                        return;
                    }
                    saveOverpassKey(val);
                    showToast('Clé overpass.ch enregistrée sur cet appareil', 'success');
                    renderTab('settings', diffData, callbacks);
                } finally {
                    btnOverpass.disabled = false;
                    btnOverpass.innerHTML = originalHTML;
                    createIcons({ icons: appIcons, root: btnOverpass });
                }
            };

            // — Déconnecter —
            document.getElementById('btn-cc-disconnect')?.addEventListener('click', () => {
                saveToken('');
                showToast('Déconnecté de GitHub', 'info');
                renderTab('settings', diffData, callbacks);
            });

            // — Synchronisation des notes à la demande —
            const btnMigrate = document.getElementById('btn-migrate-notes');
            if (btnMigrate) btnMigrate.onclick = async () => {
                btnMigrate.disabled = true;
                const originalHTML = btnMigrate.innerHTML;
                btnMigrate.textContent = 'Synchronisation…';
                try {
                    const r = await syncAllNotes();
                    if (r.failed) {
                        showToast("Synchronisation impossible pour l'instant (réseau ou jeton).", 'warning', 5000);
                    } else {
                        const parts = [];
                        if (r.changed) parts.push(`${r.changed} note(s) mise(s) à jour`);
                        if (r.conflicts) parts.push(`${r.conflicts} en conflit (à résoudre dans la fiche)`);
                        if (r.errors) parts.push(`${r.errors} en attente (réseau)`);
                        showToast(parts.length ? parts.join(' · ') : 'Notes déjà à jour.', r.conflicts || r.errors ? 'warning' : 'success', 5000);
                    }
                } catch (e) {
                    showToast('Synchronisation impossible : ' + (e.message || e), 'error', 5000);
                } finally {
                    btnMigrate.disabled = false;
                    btnMigrate.innerHTML = originalHTML;
                    createIcons({ icons: appIcons, root: btnMigrate });
                }
            };
        }, 0);
    } else if (tab === 'maintenance') {
        renderMaintenanceTab(container);
    }

    createIcons({ icons: appIcons, root: container });
}

// ============================================================================
// B2 — Sub-router de l'onglet Modifications : Lieux / Photos / Circuits
// ============================================================================

/**
 * Sépare le contenu de `diffData` en 3 ensembles correspondant aux 3 sous-vues.
 * Pure function — pas d'effet de bord, testable sans DOM.
 *
 * @param {Object} diffData - Sortie du diff engine
 * @returns {{ lieux: Array, photos: Array, circuits: Array }}
 */
export function computeChangesSubviewItems(diffData) {
    const pois = diffData.pois || [];
    const circuits = diffData.circuits || [];

    // Lieux : POI avec changements meaningful (texte/coords) OU statut spécial.
    // Exclut les POI qui ont uniquement des photos pending (changes vide,
    // pas creation/deletion/migration).
    const lieux = pois.filter(p =>
        (Array.isArray(p.changes) && p.changes.length > 0) ||
        p.isCreation || p.isDeletion || p.isMigration
    );

    // Photos : POI avec photos en attente (qu'ils aient ou non des changes texte).
    const photos = pois.filter(p => p.hasPendingPhotos);

    // Candidats Scout modifiés sur une destination publiée (18/11/2026) : montrés
    // dans Lieux, à part, NON comptés (ils ne partent qu'une fois validés).
    const pendingCandidates = diffData.pendingCandidates || [];

    return { lieux, photos, circuits, pendingCandidates };
}

/**
 * PR 5 — Subtabs format pour le topbar (sub-router intégré).
 * Remplace l'ancien `renderChangesSubnav` (pills internes au panneau).
 */
function renderChangesSubtabs(subviewItems, activeView) {
    const tab = (view, label, count) => `
        <button class="cc-subtab${activeView === view ? ' is-active' : ''}"
                type="button" role="tab"
                aria-selected="${activeView === view}"
                data-sub="${view}">
            ${label}<span class="cc-subtab-count">${count}</span>
        </button>
    `;
    return tab('lieux',    'Lieux',    subviewItems.lieux.length)
         + tab('photos',   'Photos',   subviewItems.photos.length)
         + tab('circuits', 'Circuits', subviewItems.circuits.length);
}

function renderLieuxView(items, pendingCandidates = []) {
    if (items.length === 0 && pendingCandidates.length === 0) {
        return `<div class="cc-empty"><div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div><h3 class="cc-empty-title">Aucun lieu modifié.</h3></div>`;
    }
    const groups = {
        conf: items.filter(p => p.conflicts?.length),
        new: items.filter(p => p.isCreation),
        mod: items.filter(p => !p.isCreation && !p.isDeletion && !p.isMigration && !p.conflicts?.length),
        del: items.filter(p => p.isDeletion),
        mig: items.filter(p => p.isMigration),
    };
    let html = '';
    if (groups.conf.length > 0) {
        const n = groups.conf.length;
        html += `<div class="cc-conflict-banner" role="status">
            <i data-lucide="alert-triangle"></i>
            <span><strong>${n} conflit${n > 1 ? 's' : ''} à résoudre.</strong> Ces champs ont été publiés depuis un autre appareil après que tu les as modifiés ici. Choisis quelle version garder. Tu peux aussi publier le reste : ${n > 1 ? 'ces champs garderont' : 'ce champ gardera'} la version en ligne.</span>
        </div>`;
        html += renderConflictGroup(groups.conf);
    }
    html += renderItemGroup('Nouveau',   groups.new, 'new', { showEdit: true,  showPhotoGrid: false, scope: 'poi' });
    html += renderItemGroup('Modifié',   groups.mod, 'mod', { showEdit: true,  showPhotoGrid: false, scope: 'poi' });
    html += renderItemGroup('Supprimé',  groups.del, 'del', { showEdit: false, showPhotoGrid: false, scope: 'poi' });
    html += renderItemGroup('Migré',     groups.mig, 'mig', { showEdit: false, showPhotoGrid: false, scope: 'poi' });
    html += renderPendingCandidates(pendingCandidates);
    return html;
}

// Destination publiée : candidats Scout modifiés sur cet appareil, qui ne
// partiront qu'une fois validés (maquette « candidats Scout modifiés », écran 6).
function renderPendingCandidates(items) {
    if (!items.length) return '';
    const cards = items.map(item => `
        <div class="cc-diff cc-diff--pending" id="cc-diff-item-${item.id}">
            <div class="cc-diff-head">
                <span class="cc-cand-tag">Candidat</span>
                <div class="cc-diff-name">${escapeXml(item.name)}</div>
                <div class="cc-diff-actions">
                    <button class="cc-diff-btn" data-action="open-editor" data-id="${item.id}" title="Ouvrir l'éditeur pour valider ce candidat">
                        <i data-lucide="edit-3"></i> Réviser
                    </button>
                </div>
            </div>
            <div class="cc-diff-body">${renderChangeRows(item.changes)}</div>
        </div>`).join('');
    return `<div class="cc-diff-group cc-diff-group--pending">
        <h4 class="cc-diff-group-typed-title">En attente de validation<span class="cc-diff-group-count">· ${items.length}</span></h4>
        <p class="cc-pending-info"><i data-lucide="info"></i><span>Ces candidats ont été modifiés sur cet appareil. Ils ne partent pas avec « Tout publier » : ils partiront quand tu les valideras (« Valider &amp; enregistrer » dans l'éditeur).</span></p>
        ${cards}
    </div>`;
}

function renderChangeRows(changes) {
    return (changes || []).map(c => `
        <div class="cc-diff-key">${escapeXml(c.key)}</div>
        <div class="cc-diff-val">
            ${c.old !== undefined && c.old !== null && c.old !== ''
                ? `<div class="cc-diff-old">${escapeXml(c.old)}</div>` : ''}
            <div class="cc-diff-new">${c.new !== undefined ? escapeXml(c.new) : '—'}</div>
        </div>
    `).join('');
}

function renderPhotosView(items) {
    if (items.length === 0) {
        return `<div class="cc-empty"><div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div><h3 class="cc-empty-title">Aucune photo en attente.</h3></div>`;
    }
    return renderItemGroup('Photos à publier', items, 'photos', { showEdit: false, showPhotoGrid: true, scope: 'photos' });
}

function renderCircuitsView(items) {
    if (items.length === 0) {
        return `<div class="cc-empty"><div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div><h3 class="cc-empty-title">Aucun circuit modifié.</h3></div>`;
    }
    const groups = {
        new: items.filter(c => c.isCreation),
        mod: items.filter(c => !c.isCreation && !c.isDeletion),
        del: items.filter(c => c.isDeletion),
    };
    let html = '';
    html += renderItemGroup('Nouveau',  groups.new, 'new', { showEdit: false, showPhotoGrid: false, scope: 'circuit' });
    html += renderItemGroup('Modifié',  groups.mod, 'mod', { showEdit: false, showPhotoGrid: false, scope: 'circuit' });
    html += renderItemGroup('Supprimé', groups.del, 'del', { showEdit: false, showPhotoGrid: false, scope: 'circuit' });
    return html;
}

// ─── CONFLITS À LA PUBLICATION (18/11/2026, maquette validée) ─────────────────
// Liste : section « Conflit » avant « Modifié », bouton « Résoudre ». Écran
// « Résoudre » : champ simple (deux choix), position (deux choix + petite carte),
// texte (en ligne / ici / version finale modifiable). Sur le téléphone, un texte
// se règle sur le PC. Principe : overlay-base.js ; enregistrement des choix :
// resolveConflicts (admin-control-center.js).

const CONFLICT_LABELS = { position: 'Position', description: 'Description', info_gpx: 'Info GPX', 'Nom du site FR': 'Nom' };
const conflictLabel = (key) => CONFLICT_LABELS[key] || key;

function renderConflictGroup(items) {
    return `<div class="cc-diff-group cc-diff-group--conf">
        <h4 class="cc-diff-group-typed-title">Conflit<span class="cc-diff-group-count">· ${items.length}</span></h4>
        ${items.map(item => `
        <div class="cc-diff cc-diff--conflict" id="cc-diff-item-${item.id}">
            <div class="cc-diff-head">
                <span class="cc-diff-tag tag-del">Conflit</span>
                <div class="cc-diff-name">${escapeXml(item.name)}
                    <span class="cc-conflict-fields">· ${escapeXml(item.conflicts.map(c => conflictLabel(c.key)).join(', '))}</span>
                </div>
                <div class="cc-diff-actions">
                    <button class="cc-diff-btn" type="button" data-action="resolve-conflict" data-id="${item.id}">Résoudre</button>
                </div>
            </div>
        </div>`).join('')}
    </div>`;
}

const fmtLatLng = (ll) => (Array.isArray(ll) ? `${(+ll[0]).toFixed(5)}, ${(+ll[1]).toFixed(5)}` : '—');
const showVal = (v) => (v === undefined || v === null || v === '' ? '(vide)' : String(typeof v === 'object' ? JSON.stringify(v) : v));

function distanceM(a, b) {
    const R = 6371000, toRad = (d) => d * Math.PI / 180;
    const dLat = toRad(b[0] - a[0]), dLng = toRad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a[0])) * Math.cos(toRad(b[0])) * Math.sin(dLng / 2) ** 2;
    return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

function choiceCard(name, value, label, body, checked) {
    return `<label class="cc-conflict-choice${checked ? ' is-checked' : ''}">
        <input type="radio" name="${name}" value="${value}"${checked ? ' checked' : ''}>
        <span class="cc-conflict-choice-text"><span class="cc-conflict-choice-label">${label}</span>${body}</span>
    </label>`;
}

function renderConflictField(c, mobile) {
    const key = escapeXml(c.key);
    const name = `cc-conf-${key}`;
    const label = escapeXml(conflictLabel(c.key));
    if (c.kind === 'position') {
        const d = distanceM(c.online, c.local);
        return `<section class="cc-conflict-field cc-conflict-field--position" data-key="${key}" data-kind="position">
            <div class="cc-conflict-pos-choices">
                <h3 class="cc-conflict-key">${label}</h3>
                <p class="cc-conflict-hint">Les deux points sont à <strong>${d} m</strong> l'un de l'autre.</p>
                ${choiceCard(name, 'online', '<span class="cc-conflict-pin cc-conflict-pin--a">A</span> En ligne · publié depuis un autre appareil', `<strong>${fmtLatLng(c.online)}</strong>`, false)}
                ${choiceCard(name, 'local', '<span class="cc-conflict-pin cc-conflict-pin--b">B</span> Ici · cet appareil', `<strong>${fmtLatLng(c.local)}</strong>`, true)}
            </div>
            <div class="cc-conflict-map" id="cc-conflict-map" role="img" aria-label="Carte : point A en ligne, point B ici, ${d} mètres d'écart"></div>
        </section>`;
    }
    if (c.kind === 'text' && mobile) {
        return `<section class="cc-conflict-field" data-key="${key}" data-kind="text-later">
            <h3 class="cc-conflict-key">${label}</h3>
            <p class="cc-conflict-later"><i data-lucide="monitor"></i> <span>Un texte se règle <strong>sur le PC</strong>. Ta version reste gardée ici, rien n'est perdu.</span></p>
        </section>`;
    }
    if (c.kind === 'text') {
        const merged = mergeTexts(c.base ?? '', c.local ?? '', c.online ?? '');
        return `<section class="cc-conflict-field" data-key="${key}" data-kind="text">
            <h3 class="cc-conflict-key">${label}</h3>
            <div class="cc-conflict-texts">
                <div class="cc-conflict-text">
                    <div class="cc-conflict-text-head"><span class="cc-conflict-swatch cc-conflict-swatch--online"></span>En ligne · publié depuis un autre appareil</div>
                    <p class="cc-conflict-text-body cc-conflict-text-body--online">${renderSentences(c.base, c.online, merged.text)}</p>
                    <button class="cc-diff-btn" type="button" data-action="conflict-take-all" data-side="online" data-key="${key}">Tout reprendre de celle-ci</button>
                </div>
                <div class="cc-conflict-text">
                    <div class="cc-conflict-text-head"><span class="cc-conflict-swatch cc-conflict-swatch--local"></span>Ici · cet appareil</div>
                    <p class="cc-conflict-text-body cc-conflict-text-body--local">${renderSentences(c.base, c.local, merged.text)}</p>
                    <button class="cc-diff-btn" type="button" data-action="conflict-take-all" data-side="local" data-key="${key}">Tout reprendre de celle-ci</button>
                </div>
            </div>
            <div class="cc-conflict-final">
                <label class="cc-conflict-final-label" for="cc-conf-final-${key}">Version finale · sera publiée</label>
                ${merged.clean
                    ? `<div class="cc-conflict-merged" role="status"><i data-lucide="check"></i> Les deux changements ne touchaient pas la même phrase : ils ont été réunis. Relis avant de valider.</div>`
                    : `<p class="cc-conflict-hint">Au départ : les phrases d'« Ici ». Une phrase cochée s'ajoute à la fin ; décochée, elle est retirée. Tes retouches ne bougent pas.</p>`}
                <textarea id="cc-conf-final-${key}" class="cc-conflict-textarea" rows="6" data-conflict-key="${key}">${escapeXml(merged.text)}</textarea>
            </div>
        </section>`;
    }
    return `<section class="cc-conflict-field" data-key="${key}" data-kind="simple">
        <h3 class="cc-conflict-key">${label}</h3>
        <p class="cc-conflict-hint">Avant les deux modifications : ${escapeXml(showVal(c.base))}</p>
        <div class="cc-conflict-choices">
            ${choiceCard(name, 'online', 'En ligne · publié depuis un autre appareil', `<strong>${escapeXml(showVal(c.online))}</strong>`, false)}
            ${choiceCard(name, 'local', 'Ici · cet appareil', `<strong>${escapeXml(showVal(c.local))}</strong>`, true)}
        </div>
    </section>`;
}

function renderConflictView(item) {
    const mobile = isMobileView();
    const fields = item.conflicts.map(c => renderConflictField(c, mobile)).join('');
    const hasText = !mobile && item.conflicts.some(c => c.kind === 'text');
    const n = item.conflicts.length;
    return `<div class="cc-conflict-view">
        <div class="cc-conflict-view-head">
            <button class="cc-conflict-back" type="button" data-action="conflict-back"><i data-lucide="arrow-left"></i> Modifications</button>
            <span class="cc-diff-tag tag-del">Conflit</span>
            <h2 class="cc-conflict-title">${escapeXml(item.name)}</h2>
        </div>
        <p class="cc-conflict-intro">Tu as modifié ${n > 1 ? 'ces champs' : 'ce champ'} ici. Entre-temps, une autre version a été <strong>publiée depuis un autre appareil</strong>. ${n > 1 ? 'Pour chaque champ, choisis' : 'Choisis'} celle à garder.</p>
        ${fields}
        <div class="cc-conflict-actions">
            <span class="cc-conflict-actions-note">${hasText ? 'Ta version finale est gardée' : 'Tes choix sont gardés'} dans le brouillon, rien n'est publié ici.</span>
            <button class="cc-diff-btn" type="button" data-action="conflict-back">Plus tard</button>
            <button class="cc-diff-btn cc-diff-btn--primary" type="button" data-action="conflict-apply">${hasText ? 'Garder la version finale' : 'Garder ces choix'}</button>
        </div>
    </div>`;
}

/** Choix lus dans l'écran « Résoudre » (un texte « à régler sur le PC » est laissé). */
function collectConflictChoices(container, diffData, poiId) {
    const item = (diffData.pois || []).find(p => p.id === poiId);
    if (!item?.conflicts) return [];
    const out = [];
    container.querySelectorAll('.cc-conflict-field').forEach(sec => {
        const key = sec.dataset.key;
        const kind = sec.dataset.kind;
        if (kind === 'text') {
            const ta = sec.querySelector('textarea');
            if (ta) out.push({ key, choice: 'final', value: ta.value });
        } else if (kind === 'simple' || kind === 'position') {
            const checked = sec.querySelector('input[type="radio"]:checked');
            if (checked) out.push({ key, choice: checked.value === 'online' ? 'online' : 'local' });
        }
    });
    return out;
}

/** Zone « Version finale » d'un champ (clé quelconque, sans sélecteur à échapper). */
function conflictTextarea(container, key) {
    return [...container.querySelectorAll('textarea[data-conflict-key]')].find(t => t.dataset.conflictKey === key) || null;
}

function destroyConflictMap() {
    if (_conflictMap) {
        try { _conflictMap.remove(); } catch { /* déjà détruite avec le DOM */ }
        _conflictMap = null;
    }
}

// Petite carte des deux positions (A en ligne, B ici).
function initConflictMap(container, item) {
    const c = item.conflicts.find(x => x.kind === 'position');
    const el = container.querySelector('#cc-conflict-map');
    if (!c || !el) return;
    try {
        _conflictMap = L.map(el, { zoomControl: true, attributionControl: true, scrollWheelZoom: false });
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19, attribution: '© OpenStreetMap',
        }).addTo(_conflictMap);
        L.polyline([c.online, c.local], { className: 'cc-conflict-line', interactive: false }).addTo(_conflictMap);
        const pin = (ll, letter, cls) => L.marker(ll, {
            interactive: false,
            icon: L.divIcon({ className: '', html: `<span class="cc-conflict-pin ${cls}">${letter}</span>`, iconSize: [24, 24], iconAnchor: [12, 12] }),
        }).addTo(_conflictMap);
        pin(c.online, 'A', 'cc-conflict-pin--a');
        pin(c.local, 'B', 'cc-conflict-pin--b');
        _conflictMap.fitBounds(L.latLngBounds([c.online, c.local]), { padding: [40, 40], maxZoom: 19 });
    } catch (e) {
        console.warn('[CC] carte du conflit indisponible', e);
    }
}

/**
 * PR 5 — Refonte du rendu d'un groupe d'items (Nouveau/Modifié/Supprimé/Migré/Photos).
 *
 * Format : titre groupé avec couleur sémantique + glyph ▸ + compteur, puis liste
 * de `.cc-diff` cards. Chaque card a un header (tag, name, actions) et un body
 * grid 2 colonnes (key/value) sans clipping (multi-ligne libre).
 *
 * @param {string} title — libellé du groupe ("Nouveau", "Modifié", etc.)
 * @param {Array} items — éléments diffData à afficher
 * @param {string} kind — 'new' | 'mod' | 'del' | 'mig' | 'photos' (couleur sémantique)
 * @param {Object} opts — { showEdit, showPhotoGrid, scope }
 */
function renderItemGroup(title, items, kind, opts) {
    if (items.length === 0) return '';

    const tagLabels = {
        new: 'Nouveau', mod: 'Modifié', del: 'Supprimé', mig: 'Migré', photos: 'Photos',
    };
    const tagClass = `tag-${kind === 'photos' ? 'mod' : kind}`;

    let html = `<div class="cc-diff-group cc-diff-group--${kind}">
        <h4 class="cc-diff-group-typed-title">
            ${title}<span class="cc-diff-group-count">· ${items.length}</span>
        </h4>`;

    html += items.map(item => {
        const isCircuit = opts.scope === 'circuit';
        const refuseTitle = item.isDeletion
            ? (isCircuit ? 'Restaurer ce circuit' : 'Restaurer ce lieu')
            : (isCircuit && item.isCreation)
                ? 'Ne pas publier : le circuit va dans la corbeille'
                : (opts.scope === 'photos' ? 'Retirer les photos pending de ce lieu' : 'Effacer cette modification locale');
        const refuseLabel = item.isDeletion ? 'Restaurer' : 'Annuler';
        const refuseIcon  = item.isDeletion ? 'rotate-ccw' : 'x';
        const showEdit    = opts.showEdit && !item.isDeletion && !item.isMigration;

        // Header : tag sémantique + nom + actions
        const headerHtml = `
            <div class="cc-diff-head">
                <span class="cc-diff-tag ${tagClass}">${tagLabels[kind] || tagLabels.mod}</span>
                ${item.isCandidate ? '<span class="cc-cand-tag">Candidat</span>' : ''}
                <div class="cc-diff-name">${escapeXml(item.name)}</div>
                <div class="cc-diff-actions">
                    ${showEdit ? `<button class="cc-diff-btn cc-diff-btn--primary" data-action="open-editor" data-id="${item.id}" title="Ouvrir l'éditeur pour vérifier avant publication">
                        <i data-lucide="edit-3"></i> Réviser
                    </button>` : ''}
                    ${item.fromSteps || item.isLocalCandidate ? '' : `<button class="cc-diff-btn cc-diff-btn--danger" data-action="refuse" data-id="${item.id}" data-scope="${opts.scope}" title="${refuseTitle}">
                        <i data-lucide="${refuseIcon}"></i> ${refuseLabel}
                    </button>`}
                </div>
            </div>
        `;

        // Body : grid key/value 2 colonnes, multi-ligne, sans clipping
        let bodyHtml = '';
        if (item.isDeletion) {
            bodyHtml = `<div class="cc-diff-body">
                <div class="cc-diff-note cc-diff-note--del">
                    <i data-lucide="alert-triangle"></i> ${isCircuit ? 'Sera retiré des circuits officiels' : 'Sera supprimé de la carte officielle'}
                </div>
            </div>`;
        } else if (item.isCreation && (!item.changes || item.changes.length === 0)) {
            bodyHtml = `<div class="cc-diff-body">
                <div class="cc-diff-note cc-diff-note--new">
                    <i data-lucide="sparkles"></i> Nouveau lieu — aucun champ antérieur
                </div>
            </div>`;
        } else if (item.changes && item.changes.length > 0) {
            const rows = item.changes.map(c => `
                <div class="cc-diff-key">${escapeXml(c.key)}</div>
                <div class="cc-diff-val">
                    ${c.old !== undefined && c.old !== null && c.old !== ''
                        ? `<div class="cc-diff-old">${escapeXml(c.old)}</div>` : ''}
                    <div class="cc-diff-new">${c.new !== undefined ? escapeXml(c.new) : '—'}</div>
                </div>
            `).join('');
            // Circuit qui ressort seulement parce que des fiches ont changé depuis
            // sa publication (17/11/2026) : rien d'autre à faire que republier.
            const stepsNote = item.fromSteps
                ? `<div class="cc-diff-note cc-diff-note--new"><i data-lucide="info"></i> Des fiches de ce circuit ont changé depuis sa publication : republier met son GPX à jour.</div>`
                : item.isCandidate
                    ? `<div class="cc-diff-note cc-diff-note--new">Candidat non validé : part avec cette publication, comme le reste de la destination brouillon.</div>`
                    : '';
            bodyHtml = `<div class="cc-diff-body">${rows}${stepsNote}</div>`;
        }

        const photoGrid = opts.showPhotoGrid ? renderPendingPhotoGrid(item) : '';

        return `
        <div class="cc-diff" id="cc-diff-item-${item.id}">
            ${headerHtml}
            ${bodyHtml}
            ${photoGrid}
        </div>`;
    }).join('');

    html += `</div>`;
    return html;
}

// --- UPLOAD CIRCUIT PANEL ---
function renderUploadCircuitPanel(diffData, callbacks) {
    const container = document.getElementById('admin-cc-content');
    if (!container) return;

    container.innerHTML = `
        <div class="cc-subpanel-header">
            <button class="cc-back-btn" id="btn-upload-back">
                <i data-lucide="arrow-left"></i> Dashboard
            </button>
            <span class="cc-subpanel-title">Publier un circuit</span>
        </div>

        <div class="cc-card cc-card--padded cc-card--block">
            <div class="cc-upload-intro">
                <i data-lucide="upload-cloud" class="icon-amber cc-upload-icon"></i>
                <p>Publiez un fichier GPX directement sur GitHub.<br>
                <small class="cc-upload-intro-note">Le serveur mettra à jour l'index automatiquement.</small></p>
            </div>

            <label class="cc-upload-field-label">Nom du circuit <small>(optionnel — extrait du fichier si absent)</small></label>
            <input type="text" id="cc-circuit-name" class="settings-input" placeholder="Ex : Circuit du Patrimoine">

            <label class="cc-upload-field-label cc-upload-field-label--spaced">
                Fichier <span class="cc-format-badge">GPX</span>
            </label>
            <div class="cc-file-drop" id="cc-file-drop">
                <i data-lucide="file-plus"></i>
                <span>Cliquer pour choisir un fichier</span>
                <small>GPX uniquement</small>
            </div>
            <input type="file" id="cc-file-input" accept=".gpx" class="is-hidden">
            <div id="cc-file-pill" class="cc-file-pill is-hidden"></div>

            <div id="cc-upload-status" class="cc-upload-status is-hidden"></div>
        </div>

        <div class="cc-subpanel-footer">
            <button class="btn btn-secondary" id="btn-upload-cancel">Annuler</button>
            <button class="cc-save-btn" id="btn-upload-submit" disabled>
                <i data-lucide="send"></i> Envoyer sur GitHub
            </button>
        </div>
    `;

    createIcons({ icons: appIcons, root: container });

    const backFn = () => { renderTab('dashboard', diffData, callbacks); };
    document.getElementById('btn-upload-back')?.addEventListener('click', backFn);
    document.getElementById('btn-upload-cancel')?.addEventListener('click', backFn);

    const fileInput  = document.getElementById('cc-file-input');
    const filePill   = document.getElementById('cc-file-pill');
    const submitBtn  = document.getElementById('btn-upload-submit');
    const statusDiv  = document.getElementById('cc-upload-status');

    document.getElementById('cc-file-drop')?.addEventListener('click', () => fileInput?.click());

    fileInput?.addEventListener('change', () => {
        const file = fileInput.files[0];
        if (!file) return;
        filePill.innerHTML = `<i data-lucide="paperclip"></i> <strong>${file.name}</strong> <small>(${(file.size / 1024).toFixed(1)} Ko)</small>`;
        filePill.classList.remove('is-hidden');
        submitBtn.disabled = false;
        createIcons({ icons: appIcons, root: filePill });
    });

    document.getElementById('btn-upload-submit')?.addEventListener('click', async () => {
        const file = fileInput?.files[0];
        if (!file) return;

        const token = getStoredToken();
        if (!token) {
            statusDiv.style.display = 'flex';
            statusDiv.className = 'cc-upload-status error';
            statusDiv.innerHTML = `<i data-lucide="alert-triangle"></i> Token manquant — configurez-le dans <strong>Config</strong>`;
            createIcons({ icons: appIcons, root: statusDiv });
            return;
        }

        const circuitName = document.getElementById('cc-circuit-name')?.value.trim();
        const commitMsg = circuitName
            ? `feat(circuit): Ajout "${circuitName}"`
            : `feat(circuit): Ajout "${file.name}"`;
        const mapId = getActiveMapId();
        const path = GITHUB_PATHS.circuitFile(mapId, file.name);

        submitBtn.disabled = true;
        statusDiv.style.display = 'flex';
        statusDiv.className = 'cc-upload-status info';
        statusDiv.innerHTML = `<i data-lucide="loader-2" class="spin"></i> Envoi en cours…`;
        createIcons({ icons: appIcons, root: statusDiv });

        try {
            await uploadFileToGitHub(file, token, GITHUB_OWNER, GITHUB_REPO, path, commitMsg);
            statusDiv.className = 'cc-upload-status success';
            statusDiv.innerHTML = `<i data-lucide="check-circle-2"></i> Circuit envoyé avec succès !`;
            createIcons({ icons: appIcons, root: statusDiv });
            showToast('Circuit envoyé sur GitHub !', 'success');
            setTimeout(backFn, 2500);
        } catch (err) {
            statusDiv.className = 'cc-upload-status error';
            statusDiv.innerHTML = `<i data-lucide="x-circle"></i> Erreur : ${err.message}`;
            createIcons({ icons: appIcons, root: statusDiv });
            submitBtn.disabled = false;
        }
    });
}

// renderDiffDetails — fonction LEGACY supprimée (cleanup post-refonte design).
// Le rendu des diffs passe désormais par `renderItemGroup` (PR 5) qui produit
// directement les `.cc-diff-body` (grid key/value sans clipping). Plus besoin
// d'un rendu de "détails" séparé — la structure neuve est plate.
