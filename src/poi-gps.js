// poi-gps.js — les deux gestes GPS de la fiche, sur le téléphone : « Mettre à
// jour la position » d'un lieu et « Drapeau à ma position » (admin). La fiche
// (ui-details.js) les demande par le bus d'événements ; ils vivaient dans
// mobile-poi.js, l'ancienne page d'un circuit, retirée à la PR 8b de la carte
// du téléphone (08/12/2026).

import { state } from './state.js';
import { getPoiId, updatePoiCoordinates, applyFilters } from './data.js';
import { showToast } from './toast.js';
import { showConfirm } from './modal.js';
import { setAccessPointAt } from './access-point.js';
import { geoErrorSentence } from './geo-permission.js';
import { eventBus } from './events.js';

export function initPoiGpsListeners() {
    eventBus.on('mobile:update-poi-position', (poiId) => updatePoiPosition(poiId));
    eventBus.on('mobile:set-access-point', (poiId) => setAccessPointToCurrentPosition(poiId));
}

// ─── Mise à jour position GPS d'un POI ───────────────────────────────────────
function updatePoiPosition(poiId) {
    if (!navigator.geolocation) return showToast("GPS non supporté", "error");

    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    if (!feature) return showToast("Lieu introuvable", "error");
    const [prevLng, prevLat] = feature.geometry.coordinates;

    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const { latitude, longitude } = pos.coords;
            await updatePoiCoordinates(poiId, latitude, longitude);
            applyFilters();
            showToast(
                `Position mise à jour : ${latitude.toFixed(5)}, ${longitude.toFixed(5)}`,
                'success',
                8000,
                {
                    label: 'Annuler',
                    onClick: async () => {
                        await updatePoiCoordinates(poiId, prevLat, prevLng);
                        applyFilters();
                        showToast('Position restaurée.', 'info');
                    }
                }
            );
        },
        (err) => showToast(geoErrorSentence(err), "error", 5000),
        { enableHighAccuracy: true, timeout: 10000 }
    );
}

// ─── Pose du drapeau d'accès à la position GPS (admin mobile) ────────────────
// Décision Stefan 19/06 (Option A) : sur mobile, pas d'UI carte de précision —
// l'admin est sur le terrain, on capture sa position GPS et on pose le drapeau
// là. Confirmation AVANT écriture (montre la position + la précision capturées).
function setAccessPointToCurrentPosition(poiId) {
    if (!navigator.geolocation) return showToast("GPS non supporté", "error");
    const feature = state.loadedFeatures.find(f => getPoiId(f) === poiId);
    if (!feature) return showToast("Lieu introuvable", "error");

    navigator.geolocation.getCurrentPosition(
        async (pos) => {
            const { latitude, longitude, accuracy } = pos.coords;
            const acc = Number.isFinite(accuracy) ? ` (précision ±${Math.round(accuracy)} m)` : '';
            const ok = await showConfirm(
                "Poser le drapeau d'accès",
                `À votre position GPS actuelle${acc} : ${latitude.toFixed(5)}, ${longitude.toFixed(5)}. Vous pourrez l'ajuster sur PC ensuite.`,
                "Poser le drapeau", "Annuler", false
            );
            if (!ok) return;
            // setAccessPointAt écrit accessPoint + statut 'moved' (+ toast « Enregistré »).
            await setAccessPointAt(poiId, longitude, latitude);
        },
        (err) => showToast(geoErrorSentence(err), "error", 5000),
        { enableHighAccuracy: true, timeout: 10000 }
    );
}
