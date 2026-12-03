import { state, updateMyCircuit, setCustomDraftName, getActiveMapId } from './state.js';
import { DOM } from './ui-dom.js';
import { switchSidebarTab } from './ui-sidebar.js';
import { applyFilters } from './data.js';
import { saveCircuit } from './database.js';
import { generateAndDownloadGPX } from './gpx.js';
import { isMobileView } from './mobile-state.js';
import { showToast } from './toast.js';
import { showConfirm, openHwModal } from './modal.js';
import { performCircuitDeletion, getCircuitDeletionPrompt } from './circuit-actions.js';
import { eventBus } from './events.js';
import { escapeHtml } from './utils.js';
import { getActiveCircuit } from './circuit-lookup.js';
import { getCircuitShortLinkUrl } from './circuit-short-link.js';

import {
    setCircuitCreationMode,
    MAX_CIRCUIT_POINTS
} from './state.js';

import {
    saveCircuitDraft,
    addPoiToCircuit,
    clearCircuit,
    convertToDraft,
    generateCircuitName,
    getCircuitTitle,
    updateCircuitMetadata,
    renderCircuitPanel
} from './circuit.js';

import { getPoiId } from './data.js';

// --- LE BOUTON QUI APPELLE LE MAJORDOME ET GÈRE L'AFFICHAGE ---
// Refactor PR2 (15/05/2026) : renommé depuis toggleSelectionMode. Sémantique
// stricte : active/désactive le mode CRÉATION de circuit (pas un mode
// « sélection » générique).
export function toggleCircuitCreationMode(forceValue) {
    // 1. Le Majordome gère la donnée (L'État)
    if (typeof forceValue === 'boolean') {
        setCircuitCreationMode(forceValue);
    } else {
        setCircuitCreationMode(!state.isCircuitCreationMode);
    }

    // 2. Gestion de l'Interface (Panneaux et Lignes)
    if (state.isCircuitCreationMode) {
        switchSidebarTab('circuit');
        renderCircuitPanel();
    } else {
        if (state.orthodromicPolyline) state.orthodromicPolyline.remove();
        if (state.realTrackPolyline) state.realTrackPolyline.remove();
    }

    applyFilters();
}

// --- GÉNÉRATION QR CODE ET PARTAGE (UI) ---

// QR en SVG, servi en data: URL dans un <img> (même chemin que l'ancien PNG).
function svgDataUrl(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

export async function generateCircuitQR() {
    if (state.currentCircuit.length === 0) return;

    let activeCircuit = state.myCircuits.find(c => c.id === state.activeCircuitId);
    let isOfficial = false;
    let gpxFile = null;

    // Recherche Prioritaire dans les Officiels (Source de Vérité)
    const officialCandidate = state.officialCircuits ? state.officialCircuits.find(c => c.id === state.activeCircuitId) : null;

    if (officialCandidate) {
        // C'est un officiel certifié
        activeCircuit = officialCandidate;
        isOfficial = true;
        gpxFile = officialCandidate.file;
    } else if (!activeCircuit) {
        // Circuit introuvable (ni local ni officiel)
        return;
    } else {
        // C'est un circuit local : On vérifie s'il prétend être officiel
        if (activeCircuit.isOfficial) {
             isOfficial = true;
             gpxFile = activeCircuit.file;
        }
    }

    const circuitName = activeCircuit ? activeCircuit.name : generateCircuitName();
    const displayTitle = circuitName;

    // --- MODE PC: RATIONALISATION DU PARTAGE ---
    // Si c'est un officiel avec fichier GPX, on affiche le lien de téléchargement direct.
    // Sinon, on affiche un message d'information.

    if (isMobileView()) {
        // --- MOBILE: Affichage standard (QR App) ---
        // Génération du lien "Ouvrir dans l'App" (Commun)
        const ids = state.currentCircuit.map(getPoiId).filter(Boolean);
        const baseUrl = window.location.origin + window.location.pathname;
        // Officiel avec un nom court (circuits/liens-courts.json) → heripia.com/c/<nom>/,
        // sinon le lien long. Officiel seulement : une copie perso modifiée n'a
        // plus les étapes de la page courte.
        const shortUrl = isOfficial ? await getCircuitShortLinkUrl(getActiveMapId(), activeCircuit.id) : null;
        const appDataString = shortUrl || `${baseUrl}?import=${ids.join(',')}&name=${encodeURIComponent(circuitName)}`;

        let qrApp;
        try {
            const QRCode = (await import('qrcode')).default;
            // Le lien liste l'id de chaque lieu : ~1 000 caractères à 30 lieux
            // (MAX_CIRCUIT_POINTS). Correction « L » (scan d'écran à écran, pas
            // d'étiquette abîmée) = moins de modules (101 à 30 lieux) ; SVG =
            // vectoriel, net à toute taille et toute densité d'écran (un PNG
            // agrandi ou réduit par le navigateur abîme les modules).
            qrApp = svgDataUrl(await QRCode.toString(appDataString, { type: 'svg', margin: 2, errorCorrectionLevel: 'L' }));
        } catch (e) {
            console.error("Erreur QR App", e);
            showToast("Erreur génération QR", "error");
            return;
        }

        const htmlContent = `
            <div class="circuit-share-container">
                <img src="${qrApp}" class="circuit-qr-img" alt="QR code du circuit">
                <div class="circuit-share-name">${escapeHtml(circuitName)}</div>
            </div>
        `;
        await openHwModal({ size: 'sm', title: '', body: htmlContent, footer: false });

    } else {
        // --- PC: Affichage Compact (GPX Uniquement) ---

        if (isOfficial && gpxFile) {
            // Construction de l'URL absolue vers le fichier public
            const baseUrl = window.location.origin + window.location.pathname;
            const cleanPath = baseUrl.substring(0, baseUrl.lastIndexOf('/') + 1);
            const gpxUrl = `${cleanPath}circuits/${gpxFile}`;

            let qrGpx;
            try {
                const QRCode = (await import('qrcode')).default;
                qrGpx = svgDataUrl(await QRCode.toString(gpxUrl, { type: 'svg', margin: 1 }));
            } catch (e) {
                console.error("Erreur QR GPX", e);
                return;
            }

            const htmlContent = `
                <div class="circuit-share-container">
                    <img src="${qrGpx}" class="circuit-qr-img" alt="QR code du circuit">
                    <div class="circuit-share-name">${escapeHtml(circuitName)}</div>
                </div>
            `;

            await openHwModal({ size: 'sm', title: '', body: htmlContent, footer: false });

        } else {
            // Pas de GPX disponible
             await openHwModal({
                 size: 'sm',
                 title: escapeHtml(displayTitle),
                 body: `<div class="circuit-no-gpx-msg">Ce circuit ne dispose pas de fichier GPX téléchargeable.</div>`,
                 footer: false
             });
        }
    }
}

export function setupCircuitEventListeners() {

    // 0bis. Écoute de l'événement métier → UI (casse le cycle
    // circuit.js → ui-circuit-editor.js qui existait auparavant).
    // Note PR2 (15/05/2026) : le nom de l'event `circuit:toggle-selection-mode`
    // est historique. Le mode qu'il pilote est désormais strictement le mode
    // CRÉATION de circuit (cf. toggleCircuitCreationMode).
    eventBus.on('circuit:toggle-selection-mode', ({ force } = {}) => {
        toggleCircuitCreationMode(force);
    });

    // 0. Bouton PARTAGER
    const btnShare = document.getElementById('btn-share-circuit');
    if (btnShare) {
        btnShare.addEventListener('click', generateCircuitQR);
    }

    // 1. Bouton EXPORTER GPX — téléchargement explicite du circuit courant
    // (tracé réel BRouter si présent, sinon vol d'oiseau). La SAUVEGARDE, elle,
    // se fait via « Tracer l'itinéraire » (modèle routing in-app, 04/06/2026).
    eventBus.on('request-export-gpx', async () => {
        if (state.currentCircuit.length === 0) {
            showToast('Aucun lieu à exporter.', 'warning');
            return;
        }
        // Résolution centralisée : cherche dans myCircuits ET officialCircuits.
        // Avant, un circuit OFFICIEL n'était jamais trouvé → `realTrack` partait à
        // null → generateGPXString basculait en « Cas B » et exportait un GPX en
        // VOL D'OISEAU au lieu de la trace réelle. Invisible juste après une
        // création (le circuit est encore dans myCircuits), visible après un F5.
        const active = getActiveCircuit();
        // Même source que l'en-tête et l'enregistrement — pas le texte du DOM
        // (nœud détaché après un renommage inline, cf. getCircuitTitle).
        const name = getCircuitTitle(active);
        // Description de l'auteur (la signature est ajoutée par generateGPXString).
        // Avant le 14/09/2026, l'export passait une description VIDE : le GPX
        // envoyé sur Wikiloc ne contenait jamais le texte du circuit.
        const description = (active && active.description)
            || (DOM.circuitDescription ? DOM.circuitDescription.value : '');
        try {
            await generateAndDownloadGPX(
                state.currentCircuit,
                state.activeCircuitId || name,
                name,
                description,
                active ? active.realTrack : null
            );
        } catch (e) {
            console.error('[circuit-editor] export GPX failed', e);
            showToast("Erreur lors de l'export GPX.", 'error');
        }
    });

    // 2. Bouton IMPORTER GPX
    if (DOM.btnImportGpx) {
        DOM.btnImportGpx.addEventListener('click', () => {

            if (state.activeCircuitId) {
                // CAS 1 : On est en mode actif -> On veut importer une trace réelle pour CE circuit
                eventBus.emit('circuit:request-import', state.activeCircuitId);
            } else {
                // CAS 2 : On est en mode création -> On ouvre l'import GPX pour créer un nouveau circuit
                if (DOM.gpxImporter) {
                    DOM.gpxImporter.click();
                } else {
                    console.error("Élément DOM gpxImporter introuvable");
                }
            }
        });
    }

    // BOUTON VIDER / FERMER
    if (DOM.btnClearCircuit) {
        DOM.btnClearCircuit.addEventListener('click', () => {
            clearCircuit(true);
        });
    }
    // 3. Bouton BOUCLER
    if (DOM.btnLoopCircuit) {
        DOM.btnLoopCircuit.addEventListener('click', () => {
            if (state.currentCircuit.length > 0 && state.currentCircuit.length < MAX_CIRCUIT_POINTS) {
                // Ajoute le 1er point à la fin pour fermer la boucle
                addPoiToCircuit(state.currentCircuit[0]);
            } else {
                showToast("Impossible de boucler (Circuit vide ou plein)", "warning");
            }
        });
    }

    // 4. Description (Input texte)
    if (DOM.circuitDescription) {
        DOM.circuitDescription.addEventListener('input', saveCircuitDraft);
    }

    // 4bis. Bouton CACHER CE CIRCUIT → toggle Cacher/Réafficher
    // Handler + sync visuelle vivent dans ui-circuit-page-events.js (cohérent
    // avec btn-mark-done qui a le même pattern initXxx + updateXxxState).

    // 5. Bouton SUPPRIMER (Poubelle active)
    const btnDelete = document.getElementById('btn-delete-active-circuit');
    if (btnDelete) {
        btnDelete.addEventListener('click', async () => {
            const id = state.activeCircuitId;
            if (!id) return;
            // Textes selon le cas (son circuit → Corbeille ; officiel admin →
            // en attente de publication) : cf. getCircuitDeletionPrompt.
            const prompt = getCircuitDeletionPrompt(id);
            if (!await showConfirm(prompt.title, escapeHtml(prompt.message), "Supprimer", "Annuler", true)) return;
            const result = await performCircuitDeletion(id);
            if (result.success) {
                await clearCircuit(false);
                eventBus.emit('circuit:list-updated');
                showToast(result.message, 'success');
            } else {
                showToast(result.message, 'error');
            }
        });
    }

    // 6. Édition du Titre
    const btnModify = document.getElementById('btn-modify-circuit');
    if (btnModify) {
        btnModify.addEventListener('click', () => {
            // Édition en place (son circuit, ou un officiel pour l'admin) ou copie
            // « (modifié) » (officiel chez un non-admin) : règle dans convertToDraft.
            convertToDraft();
        });
    }

    // (Renommage du titre : géré par initTitleEdit dans ui-circuit-page-events.js
    // via l'édition inline sur #cp-title-edit-btn. L'ancien handler ici ciblait
    // un id #edit-circuit-title-button inexistant depuis la refonte V2 → mort,
    // retiré 21/05/2026.)
}
