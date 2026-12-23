import { state, setIsAdmin } from './state.js';
import { eventBus } from './events.js';
import { getPoiId } from './utils.js';
import { showToast } from './toast.js';
import { showAlert, showConfirm } from './modal.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { uploadFileToGitHub, getStoredToken } from './github-sync.js';
import { GITHUB_OWNER, GITHUB_REPO, RAW_BASE, GITHUB_PATHS } from './config.js';
import { initAdminControlCenter, openControlCenter, addToDraft, updateButtonBadge } from './admin-control-center.js';

// ─── Authentification admin ──────────────────────────────────────────────────
// Hash SHA-256 du mot de passe admin. La valeur claire n'est PAS dans le
// source. Un attaquant qui lit le bundle doit inverser SHA-256 → protection
// par résistance pré-image (mot de passe 16 caractères, entropie ~104 bits).
// Pour changer le mdp : node -e "crypto.createHash('sha256').update('NOUVEAU').digest('hex')"
const ADMIN_PASSWORD_HASH = '92f0d12e77f7c551f3c1f57fe8376599a29518275d50978cd51175c8f8f44e03';

/** Hash SHA-256 d'une chaîne, retourne l'hex en minuscules. */
async function sha256Hex(str) {
    const bytes = new TextEncoder().encode(str);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
        .map(b => b.toString(16).padStart(2, '0'))
        .join('');
}

/** Comparaison constant-time de deux chaînes de même longueur. */
function constantTimeEqual(a, b) {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) {
        diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    }
    return diff === 0;
}

/** Vérifie si le mot de passe saisi correspond au hash admin. */
export async function verifyAdminPassword(pwd) {
    try {
        const hash = await sha256Hex(pwd);
        return constantTimeEqual(hash, ADMIN_PASSWORD_HASH);
    } catch {
        return false;
    }
}

export function initAdminMode() {
    // Check for persistent session
    if (localStorage.getItem('admin_session') === 'active') {
        setIsAdmin(true);
    }

    // Initial check
    toggleAdminUI(state.isAdmin);

    eventBus.on('admin:mode-toggled', (isAdmin) => {
        toggleAdminUI(isAdmin);
        // Persist state
        if (isAdmin) {
            localStorage.setItem('admin_session', 'active');
        } else {
            localStorage.removeItem('admin_session');
        }
        updateAdminLoginButton();
    });

    initAdminControlCenter(); // Setup the new Control Center logic
    updateAdminLoginButton(); // Setup/Update the login button
}

function updateAdminLoginButton() {
    const menuContent = document.getElementById('tools-menu-content');
    if (!menuContent) return;

    let separator = document.getElementById('admin-menu-separator');
    let btn = document.getElementById('btn-admin-login-logout');

    if (!state.isAdmin) {
        // Non connecté : aucune trace dans le menu
        if (separator) separator.style.display = 'none';
        if (btn) btn.style.display = 'none';
        return;
    }

    // Connecté : afficher séparateur + bouton Déconnexion
    if (!separator) {
        separator = document.createElement('div');
        separator.id = 'admin-menu-separator';
        separator.className = 'tools-menu-separator';
        menuContent.appendChild(separator);
    }
    separator.style.display = '';

    if (!btn) {
        btn = document.createElement('button');
        btn.id = 'btn-admin-login-logout';
        btn.className = 'tools-menu-item';
        menuContent.appendChild(btn);
    }
    btn.style.display = '';

    const newBtn = btn.cloneNode(true);
    btn.parentNode.replaceChild(newBtn, btn);
    newBtn.innerHTML = `<i data-lucide="log-out"></i> Déconnexion`;
    newBtn.style.color = 'var(--danger)';
    newBtn.addEventListener('click', logoutAdmin);
    createIcons({ icons: appIcons, root: newBtn });
}

export function logoutAdmin() {
    setIsAdmin(false);
    showToast("Déconnexion Admin effectuée.", "info");
    eventBus.emit('admin:mode-toggled', false);
}

export async function showAdminLoginModal() {
    // Migration V2 : utilise openHwModal (sm, icône lock, variante default,
    // banner is-error pour mot de passe invalide).
    const { openHwModal, closeHwModal } = await import('./modal.js');

    const body = `
        <p>Veuillez entrer le mot de passe administrateur.</p>
        <input type="password" id="admin-password-input" placeholder="Mot de passe…" class="hw-input hw-mt-3">
        <div class="hw-banner is-error hw-mt-3" id="login-error-banner" hidden>
            <i data-lucide="alert-circle"></i>
            <div><b>Mot de passe incorrect.</b></div>
        </div>
    `;

    const footer = `
        <button class="btn btn-ghost" data-admin-login-action="cancel">Annuler</button>
        <button class="btn btn-primary" data-admin-login-action="confirm">Connexion</button>
    `;

    openHwModal({
        size: 'sm',
        icon: 'lock',
        title: 'Connexion Admin',
        body,
        footer,
    });

    // Bind après ouverture (DOM prêt)
    setTimeout(() => {
        const input = document.getElementById('admin-password-input');
        const errorBanner = document.getElementById('login-error-banner');
        const btnConfirm = document.querySelector('[data-admin-login-action="confirm"]');
        const btnCancel = document.querySelector('[data-admin-login-action="cancel"]');

        if (input) {
            input.focus();
            input.addEventListener('keydown', (e) => {
                if (e.key === 'Enter') {
                    e.preventDefault();
                    btnConfirm?.click();
                }
            });
        }

        btnCancel?.addEventListener('click', () => closeHwModal());

        btnConfirm?.addEventListener('click', async () => {
            if (!input) return;
            const pwd = input.value.trim();
            const ok = await verifyAdminPassword(pwd);

            if (ok) {
                setIsAdmin(true);
                showToast('Connexion réussie !', 'success');
                eventBus.emit('admin:mode-toggled', true);
                closeHwModal();
            } else {
                if (errorBanner) errorBanner.hidden = false;
                input.value = '';
                input.focus();
            }
        });
    }, 30);
}

function toggleAdminUI(isAdmin) {
    // Expose le mode admin au CSS pour conditionner certains affichages
    // (ex: bouton "Modifier" sur circuits officiels/vérifiés — cf. panels.css).
    document.body.classList.toggle('admin-mode', isAdmin);
    renderAdminButton(isAdmin);
}

// Bouton « Admin » de la barre du haut (20/12/2026, décidé avec Stefan) : il
// ouvre directement le Centre de Contrôle, et porte le nombre de modifications
// en attente. Avant, « GOD MODE » ouvrait un menu qui ne contenait plus que
// « Centre de Contrôle » (« Rangs & XP » parti dans le Carnet le 19/12), et le
// compteur, dans ce menu, ne se voyait qu'en l'ouvrant. Le bouton n'est créé
// qu'en mode admin : rien de lui dans la page d'un visiteur, même chargée sans
// son style (vu par Stefan les 11 et 12/11/2026, « GOD MODE » visible).
function renderAdminButton(isAdmin) {
    const slot = document.getElementById('admin-slot');
    if (!slot) return;
    let btn = document.getElementById('btn-admin');
    if (!isAdmin) {
        if (btn) btn.remove();
        return;
    }
    if (btn) return;
    btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn';
    btn.id = 'btn-admin';
    btn.title = 'Centre de Contrôle';
    btn.setAttribute('aria-label', 'Admin : ouvrir le Centre de Contrôle');
    btn.innerHTML = '<i data-lucide="shield-alert"></i><span class="admin-label">Admin</span><span class="admin-count" data-admin-count hidden></span>';
    btn.addEventListener('click', openControlCenter);
    slot.appendChild(btn);
    createIcons({ icons: appIcons, root: btn });
    updateButtonBadge();
}

// --- GITHUB UPLOAD UI ---

// Fonction showGitHubUploadModal retirée 15/05/2026 — doublon legacy de
// renderUploadCircuitPanel (CC admin > Outils > "Importer un circuit") qui
// offre la même fonctionnalité (upload GPX/JSON sur GitHub) avec une UI
// moderne intégrée. La modale legacy avait été restaurée à l'époque où le
// CC admin ne fonctionnait pas — plus de raison de la garder.
