// mobile-menu.js
// Menu mobile refondu (PR 4 chantier design — handoff Claude Design).
// Pattern : 4 sections groupées (Mon parcours / Outils / Préférences / Soutenir
// & à propos), section admin optionnelle. Chaque item a un sous-titre contextuel
// dynamique (Option C validée Stefan : tout dynamique — compteurs réels pour
// Mon Carnet, thème courant pour Préférences). Variants visuels : danger
// (rouge), love (cœur rose pour Buy Me a Coffee), brand-emph (CC plein brand).

import { state, APP_VERSION, getActiveDestinationFacebook } from './state.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';
import { showConfirm } from './modal.js';
import { showLegalNoticeModal } from './legal-modal.js';
import { deleteDatabase } from './database.js';
import { startGenericScanner } from './sync.js';
import { showStatisticsModal } from './statistics.js';
import { showAdminLoginModal, logoutAdmin } from './admin.js';
import { openControlCenter } from './admin-control-center.js';
import { openDestinationSheet } from './mobile-destinations.js';
import { hasTrialAccess } from './trial-access.js';
import { openSaveModal } from './save-modal-ui.js';
import { cycleTheme, getCurrentTheme, THEME_LABELS } from './theme.js';
import { getCurrentPatrimonialLang, setPatrimonialLang } from './patrimonial-names.js';
import { eventBus } from './events.js';
import { getCurrentView, isMobileView, setMobileHeaderSlot, clearMobileViewFooter } from './mobile-state.js';
import { isShownToUser } from './poi-visibility.js';
import { listOfficialUpdates } from './official-updates.js';
import { openOfficialUpdatesList } from './official-update-ui.js';
import { syncConflictCount, openSyncConflictsList } from './google-sync-ui.js';
import { backupMenuHint } from './sync-reminders.js';
import { installEntryVisible, installEntrySub, startInstallFromMenu } from './install-pwa-banner.js';
import { peekBackupState } from './backup-auto-local.js';
import { walkNoteCount } from './walk-notes.js';
import { isUpdateReady, applyUpdate } from './app-update.js';

// ─── Sous-titres dynamiques ──────────────────────────────────────────────────
// Compteurs réels lus de state pour donner du contexte à chaque action.
function computeSubtitles() {
    // Lieux montrés seulement (isShownToUser) : un lieu supprimé ne compte plus.
    const visitedPois = (state.loadedFeatures || []).filter(f => f?.properties?.userData?.vu && isShownToUser(f)).length;
    const officialCompleted = (state.officialCircuits || []).filter(c => state.officialCircuitsStatus?.[c.id] === true).length;
    const myCompleted = (state.myCircuits || []).filter(c => c.isCompleted === true).length;
    const completedCircuits = officialCompleted + myCompleted;
    const currentThemeLabel = THEME_LABELS[getCurrentTheme()] || 'Maritime';
    const currentNamesLabel = getCurrentPatrimonialLang() === 'ar' ? 'Arabe' : 'Français';

    const activeDestName = state.destinations?.maps?.[state.currentMapId]?.name || state.currentMapId || '—';

    const plural = (n, s, p) => `${n} ${n === 1 || n === 0 ? s : p}`;
    return {
        carnet: `${plural(visitedPois, 'lieu visité', 'lieux visités')} · ${plural(completedCircuits, 'circuit fait', 'circuits faits')}`,
        backup: backupMenuHint(peekBackupState()) || 'Mes données ou mes photos',
        scan: 'QR code partagé par un autre voyageur',
        reset: 'Supprime carnet & circuits hors-ligne',
        theme: `Actuel : ${currentThemeLabel}`,
        names: `Actuel : ${currentNamesLabel}`,
        bmc: 'Offrir un café sur Buy Me a Coffee',
        cc: 'Tableau de bord opérations',
        destSwitch: `Active : ${activeDestName}`,
        officialCount: listOfficialUpdates().length,
        chooseCount: syncConflictCount(),
        // Notes de balade d'un visiteur (PR B2) ; l'admin lit les siennes dans « À traiter ».
        walkNotes: state.isAdmin ? 0 : walkNoteCount(state.currentMapId),
    };
}

// ─── Définition des sections (data) ──────────────────────────────────────────
function buildSections(subs) {
    const sections = [
        {
            label: 'Mon parcours',
            items: [
                { id: 'mob-action-stats', ico: 'trophy', label: 'Mon Carnet de Voyage', sub: subs.carnet },
                // Notes de balade (« Saisie sur le terrain », PR B2, 19/12/2026) :
                // seulement s'il y en a.
                ...(subs.walkNotes > 0
                    ? [{ id: 'mob-action-walk-notes', ico: 'notebook-pen', label: 'Mes notes de balade', sub: `${subs.walkNotes} note${subs.walkNotes > 1 ? 's' : ''}` }]
                    : []),
                // Fiches officielles mises à jour depuis une modification du user
                // (20/11/2026, maquette écran 25) : seulement s'il en reste à revoir.
                ...(subs.officialCount > 0
                    ? [{ id: 'mob-action-official-updates', ico: 'refresh-cw', label: 'Fiches mises à jour', sub: `${subs.officialCount} fiche${subs.officialCount > 1 ? 's' : ''} à revoir`, variant: 'attention', badge: subs.officialCount }]
                    : []),
                // Textes modifiés sur deux appareils (synchro Google, 20/11/2026,
                // maquette écran 39) : seulement s'il en reste à choisir.
                ...(subs.chooseCount > 0
                    ? [{ id: 'mob-action-sync-conflicts', ico: 'split', label: 'À choisir', sub: 'Modifié sur deux appareils', variant: 'choose', badge: subs.chooseCount }]
                    : []),
            ],
        },
        {
            label: 'Outils',
            items: [
                // Une nouvelle version attend (25/12/2026) : l'annonce ne dure que 10 s.
                ...(isUpdateReady()
                    ? [{ id: 'mob-action-update', ico: 'refresh-cw', label: 'Mettre à jour', sub: 'Une nouvelle version est prête', variant: 'attention' }]
                    : []),
                // Lien d'essai : les destinations pas encore publiées, sans être admin.
                ...(!state.isAdmin && hasTrialAccess()
                    ? [{ id: 'mob-action-switch-dest', ico: 'map', label: 'Changer de destination', sub: subs.destSwitch }]
                    : []),
                { id: 'mob-action-scan', ico: 'scan-line', label: 'Scanner un circuit', sub: subs.scan },
                { id: 'mob-action-backup', ico: 'hard-drive', label: 'Sauvegarder', sub: subs.backup },
                // Installer Heripia (23/11/2026, maquette écran 59)
                ...(installEntryVisible()
                    ? [{ id: 'mob-action-install', ico: 'download', label: 'Installer Heripia', sub: installEntrySub(true) }]
                    : []),
                { id: 'mob-action-reset', ico: 'trash-2', label: 'Vider les données locales', sub: subs.reset, variant: 'danger' },
            ],
        },
        {
            label: 'Préférences',
            items: [
                { id: 'mob-action-theme', ico: 'palette', label: 'Changer Thème', sub: subs.theme },
                { id: 'mob-action-names', ico: 'languages', label: 'Langue des noms', sub: subs.names },
            ],
        },
        {
            label: 'Soutenir & à propos',
            items: [
                { id: 'mob-action-bmc', ico: 'coffee', label: 'Soutenir le projet', sub: subs.bmc, variant: 'love' },
                // Une page Facebook par destination ; aucune entrée si la
                // destination active n'en a pas (Hammamet).
                ...(getActiveDestinationFacebook()
                    ? [{ id: 'mob-action-facebook', ico: 'facebook', label: 'Page Facebook' }]
                    : []),
                { id: 'mob-action-legal-notice', ico: 'scale', label: 'Mentions légales' },
            ],
        },
    ];

    if (state.isAdmin) {
        // Section admin réduite à 2 items (followup #5 post-chantier mobile) :
        // Publier modifs / Data Manager / Scout / Token étaient redondants car
        // déjà accessibles via le Centre de Contrôle (CC) ou outils PC-only.
        // Le CC reste le point d'entrée brand-emph vers tout.
        sections.push({
            label: 'Outils admin',
            items: [
                { id: 'mob-action-switch-dest', ico: 'map', label: 'Changer de destination', sub: subs.destSwitch },
                { id: 'mob-action-admin-login', ico: 'log-out', label: 'Déconnexion Admin', variant: 'danger' },
                { id: 'mob-action-admin-control-center', ico: 'layout-dashboard', label: 'Centre de Contrôle', sub: subs.cc, variant: 'brand-emph' },
            ],
        });
    }

    return sections;
}

// ─── Rendu ───────────────────────────────────────────────────────────────────
export function renderMobileMenu() {
    const container = document.getElementById('mobile-main-container');
    if (!container) return;
    container.style.display = '';
    container.style.flexDirection = '';
    container.style.overflow = '';

    // Vue Menu : pas de footer custom → clear pour restaurer le dock.
    clearMobileViewFooter();

    const subs = computeSubtitles();
    const sections = buildSections(subs);

    // Header dans le slot dédié (cohérent avec le pattern des autres vues).
    const headerHtml = `
        <div class="m-top">
            <div class="m-top-trail"></div>
            <div class="m-top-title">Menu</div>
            <div class="m-top-trail"></div>
        </div>
    `;
    setMobileHeaderSlot(headerHtml);

    // Body : sections groupées
    let html = '<div class="menu-list">';
    sections.forEach(sec => {
        html += `<section class="menu-section">
            <div class="menu-section-label">${escapeHtml(sec.label)}</div>
            <div class="menu-group">`;
        sec.items.forEach(it => {
            const variantCls = it.variant === 'danger' ? ' danger'
                            : it.variant === 'love' ? ' love'
                            : it.variant === 'brand-emph' ? ' brand-emph'
                            : it.variant === 'attention' ? ' attention'
                            : it.variant === 'choose' ? ' choose'
                            : '';
            // L'icône trail : cœur plein pour love (BMC), chevron pour le reste.
            const trailIcon = it.variant === 'love' ? 'heart' : 'chevron-right';
            html += `
                <button type="button" class="menu-item${variantCls}" id="${it.id}">
                    <span class="menu-item-icon"><i data-lucide="${it.ico}"></i></span>
                    <span class="menu-item-text">
                        <div class="menu-item-label">${escapeHtml(it.label)}</div>
                        ${it.sub ? `<div class="menu-item-sub">${escapeHtml(it.sub)}</div>` : ''}
                    </span>
                    ${it.badge ? `<span class="menu-item-badge">${it.badge}</span>` : ''}
                    <span class="menu-item-trail"><i data-lucide="${trailIcon}"></i></span>
                </button>
            `;
        });
        html += '</div></section>';
    });
    html += `<div class="menu-version">Heripia Mobile v${APP_VERSION}</div>`;
    html += '</div>';

    container.innerHTML = html;

    // Icons (header + container)
    createIcons({ icons: appIcons, root: container });
    const headerSlot = document.getElementById('mobile-header-slot');
    if (headerSlot) createIcons({ icons: appIcons, root: headerSlot });

    // ─── Event listeners ─────────────────────────────────────────────────────
    document.getElementById('mob-action-stats')?.addEventListener('click', () => showStatisticsModal());
    document.getElementById('mob-action-backup')?.addEventListener('click', () => openSaveModal());
    document.getElementById('mob-action-update')?.addEventListener('click', applyUpdate);
    document.getElementById('mob-action-install')?.addEventListener('click', () => startInstallFromMenu());
    document.getElementById('mob-action-official-updates')?.addEventListener('click', () => openOfficialUpdatesList());
    document.getElementById('mob-action-walk-notes')?.addEventListener('click', async () => {
        const [{ openWalkNotesList }, { goHomeMap }] = await Promise.all([import('./walk-notes-ui.js'), import('./mobile-map.js')]);
        void openWalkNotesList({ onSee: (note) => goHomeMap({ walkNote: note }) });
    });
    document.getElementById('mob-action-sync-conflicts')?.addEventListener('click', () => openSyncConflictsList());
    document.getElementById('mob-action-scan')?.addEventListener('click', () => startGenericScanner());
    document.getElementById('mob-action-reset')?.addEventListener('click', async () => {
        if (await showConfirm(
            "Danger Zone",
            "ATTENTION : Cela va effacer toutes les données locales (caches, sauvegardes automatiques). Continuez ?",
            "TOUT EFFACER", "Annuler", true
        )) {
            await deleteDatabase();
            location.reload();
        }
    });
    document.getElementById('mob-action-theme')?.addEventListener('click', () => {
        cycleTheme();
        // Re-render pour rafraîchir le sous-titre « Actuel : <thème> ».
        renderMobileMenu();
    });
    document.getElementById('mob-action-names')?.addEventListener('click', () => {
        // FR ⇄ AR (réglage GLOBAL — équivalent mobile du segmenté topbar PC).
        setPatrimonialLang(getCurrentPatrimonialLang() === 'ar' ? 'fr' : 'ar');
        // Re-render pour rafraîchir le sous-titre « Actuel : <langue> ».
        renderMobileMenu();
    });
    document.getElementById('mob-action-bmc')?.addEventListener('click', () => {
        // Ouverture SYNCHRONE, dans la pile d'appel du clic : différée, elle
        // sortirait du geste utilisateur et s'exposerait au blocage de pop-up.
        window.open('https://www.buymeacoffee.com/heripia', '_blank');
    });
    document.getElementById('mob-action-facebook')?.addEventListener('click', () => {
        const url = getActiveDestinationFacebook();
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
    });
    document.getElementById('mob-action-legal-notice')?.addEventListener('click', () => showLegalNoticeModal());

    document.getElementById('mob-action-admin-login')?.addEventListener('click', () => {
        if (state.isAdmin) logoutAdmin();
        else showAdminLoginModal();
    });

    document.getElementById('mob-action-switch-dest')?.addEventListener('click', () => openDestinationSheet());
    if (state.isAdmin) {
        document.getElementById('mob-action-admin-control-center')?.addEventListener('click', openControlCenter);
    }
}

// ─── Listener eventBus — rechargement menu si admin change ───────────────────
eventBus.on('admin:mode-toggled', () => {
    if (getCurrentView() === 'actions' && isMobileView()) {
        renderMobileMenu();
    }
});
