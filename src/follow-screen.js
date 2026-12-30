// follow-screen.js — l'écran du suivi, sur la nouvelle carte du téléphone
// (mobile-map.js). PR 5 du chantier « carte du téléphone » (plan validé par
// Stefan le 07/12/2026 : « Oui, on part ») ; maquette de Claude Design,
// planche 08.
//
// L'écran du suivi d'aujourd'hui garde sa forme (décidé le 05/12) : en haut, la
// carte du titre (SUIVI · zone, le nom du circuit, la croix, « Écran maintenu
// allumé ») et son tableau de marche ; l'encadré sans position (« Comment
// faire ? », « Réessayer ») ; « Recherche du signal GPS… ». Mêmes classes, même
// dessin que l'ancien suivi (style/mobile-follow.css), retiré à la PR 8b.
//
// Ce qui change : avant d'avoir rejoint le tracé, le tableau vise le départ
// (« Départ à 2,1 km, vers l'est », décidé le 06/12), et un pointillé relie la
// position au départ (planche 08).
//
// Après l'essai de la Belle-Motte (décidé par Stefan le 18/12/2026) : sous
// « Départ à… », « Commencer ici » quand on est sur le tracé loin du départ,
// et « Itinéraire » (en voiture, vers le départ) quand il est loin.
//
// En marche, la carte du titre se replie sur son tableau (demande de Stefan,
// 27/12/2026) : le nom ne sert qu'au départ. Un toucher la déplie ou la replie.
//
// Le prochain lieu passe en premier, sa distance en grand, sans la parenthèse de
// son nom (Stefan, 28/12/2026) ; le « ? » ouvre l'aide « Pendant la balade ».
//
// Ce module dessine ; mobile-map.js tient la position, la carte et l'historique.

import L from 'leaflet';
import { trackRenderer } from './map.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml } from './utils.js';
import { formatDistance } from './walk-progress.js';

// Au-delà, le départ se rejoint plutôt en voiture : « Itinéraire » s'affiche.
export const CAR_FROM_M = 1000;
// Marché sur le tracé, au-delà : le nom du circuit se replie.
export const FOLD_FROM_M = 50;
import { arrowPositions, metersPerPixel } from './follow-arrows.js';
import { pointsBetween } from './blocked-way.js';
import { inAppGeoSentence } from './geo-permission.js';

const ARROW_SPACING_PX = 90; // écart entre deux flèches, constant à l'écran (comme le suivi)

/**
 * Le nom du circuit dans la carte du titre, sans « Circuit de » (comme le suivi).
 * @param {string} name
 * @returns {string}
 */
export function followTitle(name) {
    return (name || 'Circuit').replace(/^(Circuit de |Circuit d'|Boucle de |Boucle autour du )/i, '');
}

/**
 * Les noms des étapes pendant la marche, sans leur parenthèse finale (« Église
 * Saint-Pierre (Montignies-sur-Sambre) ») : on est sur place. Elle reste quand
 * deux lieux du circuit ne se distinguent que par elle.
 * @param {string[]} names
 * @returns {string[]}
 */
export function stepNames(names) {
    const short = names.map((n) => n.replace(/\s*\([^()]*\)\s*$/, '') || n);
    return names.map((n, i) => (names.some((m, j) => m !== n && short[j] === short[i]) ? n : short[i]));
}

/**
 * Monte l'écran du suivi.
 * @param {HTMLElement} host l'écran de la carte (.mmap-ui)
 * @param {object} opts
 * @param {string} opts.name le nom du circuit
 * @param {string} opts.zone la zone de son départ
 * @param {() => void} opts.onClose la croix
 * @param {() => void} opts.onGuide le « ? » : l'aide « Pendant la balade »
 * @param {() => void} opts.onShow la ligne de la carte dégagée touchée : tout revient
 * @param {() => void} opts.onHelp « Comment faire ? »
 * @param {() => void} opts.onRetry « Réessayer »
 * @param {() => void} opts.onStartHere « Commencer ici »
 * @param {() => void} opts.onReverse « Oui, dans ce sens » : parti à l'envers
 * @param {() => void} opts.onKeepWay « Non » : le circuit garde son sens
 * @param {() => void} opts.onStartCar « Itinéraire », vers le départ
 * @param {() => void} opts.onDetourGo « Suivre le détour »
 * @param {() => void} opts.onDetourSkip « Passer ce lieu » : le détour vise le suivant
 * @param {() => void} opts.onDetourRetry « Réessayer » le détour
 * @param {() => void} opts.onDetourClose retirer le détour
 * @param {() => void} opts.onMute le son hors du tracé coupé, jusqu'au retour sur le tracé
 */
export function mountFollowScreen(host, opts) {
    const top = document.createElement('div');
    top.className = 'follow-top mmap-follow';
    top.innerHTML = `
        <div class="follow-title-card">
            <div class="follow-head">
                <div class="follow-head-txt">
                    <div class="follow-eyebrow"><i data-lucide="route"></i><span>${opts.zone ? `SUIVI · ${escapeHtml(opts.zone.toUpperCase())}` : 'SUIVI'}</span></div>
                    <div class="follow-title">${escapeHtml(followTitle(opts.name))}</div>
                </div>
                <button type="button" class="follow-close" data-close aria-label="Arrêter le suivi">
                    <i data-lucide="x"></i>
                </button>
            </div>
            <div class="follow-sub">
                <div class="wake-chip" data-wake hidden><i data-lucide="sun"></i> Écran maintenu allumé</div>
                <button type="button" class="follow-guide" data-guide aria-label="Aide : pendant la balade"><i data-lucide="circle-help"></i></button>
            </div>
            <div class="walk-board" data-board hidden aria-live="polite">
                <div class="wb-start" data-start hidden>
                    <i data-lucide="flag"></i>
                    <span><b>Départ à <span data-start-m></span></b>, vers <span data-start-dir></span></span>
                </div>
                <div class="wb-start-acts" data-start-acts hidden>
                    <button type="button" class="wb-start-btn is-primary" data-start-here><i data-lucide="footprints"></i><span>Commencer ici</span></button>
                    <button type="button" class="wb-start-btn" data-start-car><i data-lucide="car"></i><span>Itinéraire</span></button>
                </div>
                <div class="wb-reverse" data-reverse hidden>
                    <span><b>Vous marchez dans l'autre sens.</b> Faire le circuit dans ce sens ?</span>
                    <div class="wb-start-acts">
                        <button type="button" class="wb-start-btn is-primary" data-reverse-yes><span>Oui, dans ce sens</span></button>
                        <button type="button" class="wb-start-btn" data-reverse-no><span>Non</span></button>
                    </div>
                </div>
                <div class="wb-next" data-next hidden>
                    <b class="wb-in" data-in></b>
                    <span class="wb-num" data-num></span>
                    <span class="wb-name" data-name></span>
                </div>
                <div class="wb-end" data-end hidden><i data-lucide="flag"></i> Tous les lieux sont passés</div>
                <div class="wb-off" data-off hidden>
                    <i data-lucide="alert-triangle"></i>
                    <span><b data-off-t>Hors du tracé</b> · à <span data-off-m></span>, vers <span data-off-dir></span></span>
                    <button type="button" class="wb-mute" data-mute aria-label="Couper le son jusqu'au retour sur le tracé"><i data-lucide="volume-2"></i><i data-lucide="volume-x"></i></button>
                </div>
                <div class="wb-detour" data-detour hidden>
                    <div class="wb-detour-row">
                        <i data-lucide="split"></i>
                        <span data-detour-t></span>
                        <button type="button" class="wb-detour-x" data-detour-close aria-label="Retirer le détour"><i data-lucide="x"></i></button>
                    </div>
                    <div class="wb-start-acts" data-detour-acts>
                        <button type="button" class="wb-start-btn is-primary" data-detour-go><span>Suivre le détour</span></button>
                        <button type="button" class="wb-start-btn" data-detour-retry><span>Réessayer</span></button>
                        <button type="button" class="wb-start-btn" data-detour-skip><span>Passer ce lieu</span></button>
                    </div>
                </div>
                <div class="wb-bar" aria-hidden="true"><span data-bar></span></div>
                <div class="wb-row">
                    <span class="wb-done" data-done></span><span class="wb-lbl">faits</span>
                    <span class="wb-left">reste <b data-left></b></span>
                </div>
            </div>
        </div>
    `;
    const acq = document.createElement('div');
    acq.className = 'acq-toast mmap-follow-acq';
    acq.hidden = true;
    acq.innerHTML = '<span class="acq-spin"></span> Recherche du signal GPS…';
    const invite = document.createElement('div');
    invite.className = 'gps-invite mmap-follow-invite';
    invite.hidden = true;
    invite.innerHTML = `
        <div class="gps-invite-ico"><i data-lucide="map-pin-off"></i></div>
        <div class="gps-invite-body">
            <div class="gps-invite-t" data-invite-t></div>
            <div class="gps-invite-s" data-invite-s></div>
        </div>
        <button type="button" class="gps-invite-btn" data-invite-btn></button>
        <button type="button" class="gps-invite-btn is-secondary" data-invite-retry>Réessayer</button>
    `;
    // Le Back qui arrêterait le suivi pose d'abord la question (essai de
    // terrain du 18/12/2026 : un geste Retour involontaire coupait la marche et
    // ses kilomètres). Même encadré que celui de la position.
    const ask = document.createElement('div');
    ask.className = 'gps-invite mmap-follow-invite mmap-follow-ask';
    ask.hidden = true;
    ask.setAttribute('role', 'alertdialog');
    ask.setAttribute('aria-labelledby', 'mmap-ask-t');
    ask.innerHTML = `
        <div class="gps-invite-ico"><i data-lucide="flag"></i></div>
        <div class="gps-invite-body">
            <div class="gps-invite-t" id="mmap-ask-t">Arrêter le suivi ?</div>
            <div class="gps-invite-s" data-ask-s></div>
        </div>
        <button type="button" class="gps-invite-btn" data-ask-continue>Continuer le suivi</button>
        <button type="button" class="gps-invite-btn is-secondary" data-ask-stop>Arrêter</button>
    `;
    host.append(top, acq, invite, ask);
    [top, invite, ask].forEach((root) => createIcons({ icons: appIcons, root }));
    let askHandlers = null;
    ask.querySelector('[data-ask-continue]').addEventListener('click', () => askHandlers?.onContinue());
    ask.querySelector('[data-ask-stop]').addEventListener('click', () => askHandlers?.onStop());

    const $ = (sel) => top.querySelector(sel);
    const board = $('[data-board]');
    let inviteHelp = false; // le bouton principal de l'encadré ouvre l'aide
    const card = $('.follow-title-card');
    let folded = false;     // le nom replié
    let foldChosen = false; // déjà replié une fois, ou réglé d'un toucher : plus rien d'automatique

    // Sans tableau (pas de position), il ne resterait que la croix : le nom reste.
    function syncFold() {
        card.classList.toggle('is-folded', folded && !board.hidden);
    }
    function fold(on) {
        folded = on;
        foldChosen = true;
        syncFold();
    }
    card.addEventListener('click', (e) => {
        if (board.hidden || e.target.closest('button')) return;
        if (host.classList.contains('is-clear')) opts.onShow();
        else fold(!folded);
    });

    $('[data-guide]').addEventListener('click', opts.onGuide);
    top.querySelector('[data-close]').addEventListener('click', opts.onClose);
    $('[data-start-here]').addEventListener('click', opts.onStartHere);
    $('[data-reverse-yes]').addEventListener('click', opts.onReverse);
    $('[data-reverse-no]').addEventListener('click', opts.onKeepWay);
    $('[data-start-car]').addEventListener('click', opts.onStartCar);
    $('[data-mute]').addEventListener('click', opts.onMute);
    $('[data-detour-close]').addEventListener('click', opts.onDetourClose);
    $('[data-detour-go]').addEventListener('click', opts.onDetourGo);
    $('[data-detour-retry]').addEventListener('click', opts.onDetourRetry);
    $('[data-detour-skip]').addEventListener('click', opts.onDetourSkip);
    invite.querySelector('[data-invite-btn]').addEventListener('click', () => {
        if (inviteHelp) opts.onHelp();
        else opts.onRetry();
    });
    invite.querySelector('[data-invite-retry]').addEventListener('click', opts.onRetry);

    // L'encadré sans position, comme le suivi (fillInvite) : bloquée, les deux
    // réglages ; introuvable, « Réessayer » seul ; navigateur d'une appli, le
    // geste qui ouvre Heripia dans son navigateur.
    function fillInvite(blocked) {
        const lead = 'Le tracé reste affiché.';
        const inApp = inAppGeoSentence();
        inviteHelp = blocked || !!inApp;
        invite.querySelector('[data-invite-t]').textContent = inviteHelp ? 'Position indisponible' : 'Position introuvable';
        invite.querySelector('[data-invite-s]').textContent = inApp
            ? `${lead} ${inApp}`
            : blocked
                ? `${lead} Pour vous voir avancer, vérifiez que la localisation du téléphone est activée et que la position est autorisée pour Heripia.`
                : `${lead} Vérifiez que la localisation du téléphone est activée.`;
        invite.querySelector('[data-invite-btn]').textContent = inviteHelp ? 'Comment faire ?' : 'Réessayer';
        invite.querySelector('[data-invite-retry]').hidden = !blocked || !!inApp;
    }

    return {
        /** La carte du titre, pour cadrer la carte sous elle. */
        el: top,
        /**
         * Le tableau de marche (walk-progress.js), ou rien encore.
         * « faits » : les mètres marchés (s.walked, walk-odometer.js), pas la
         * place sur le circuit (s.done) ; la barre et « reste » suivent le circuit.
         * Sur un détour (s.detour), le prochain lieu est dit par la ligne du
         * détour ; « Hors du détour » remplace « Hors du tracé ».
         * @param {object|null} s l'état du tableau
         * @param {(index: number) => string} placeName le nom d'un lieu du circuit
         */
        setBoard(s, placeName) {
            if (!s) { board.hidden = true; syncFold(); return; }
            board.hidden = false;
            const guiding = !!s.toStart;
            if (!foldChosen && !guiding && !s.off && s.done >= FOLD_FROM_M) fold(true);
            else syncFold();
            board.classList.toggle('is-off', s.off && !guiding);
            $('[data-done]').textContent = formatDistance(s.walked ?? s.done);
            $('[data-left]').textContent = formatDistance(s.left);
            // Largeur posée par le CSSOM (la CSP de prod refuse les attributs style).
            $('[data-bar]').style.width = `${Math.round(Math.min(1, s.share) * 100)}%`;
            const next = s.next;
            $('[data-start]').hidden = !guiding;
            const asking = !!s.askReverse && !s.off;
            $('[data-reverse]').hidden = !asking;
            $('[data-next]').hidden = guiding || s.off || s.detour || asking || !next;
            $('[data-end]').hidden = guiding || s.off || s.detour || asking || !!next || s.done === 0;
            $('[data-off]').hidden = guiding || !s.off;
            const here = guiding && !!s.canStartHere;
            const car = guiding && s.toStart.m >= CAR_FROM_M;
            $('[data-start-acts]').hidden = !here && !car;
            $('[data-start-here]').hidden = !here;
            $('[data-start-car]').hidden = !car;
            if (guiding) {
                $('[data-start-m]').textContent = formatDistance(s.toStart.m);
                $('[data-start-dir]').textContent = s.toStart.direction;
            } else if (s.off) {
                $('[data-off-t]').textContent = s.detour ? 'Hors du détour' : 'Hors du tracé';
                $('[data-off-m]').textContent = formatDistance(s.offM);
                $('[data-off-dir]').textContent = s.direction;
            } else if (next) {
                $('[data-num]').textContent = String(next.index + 1);
                $('[data-name]').textContent = placeName(next.index);
                $('[data-in]').textContent = formatDistance(next.inM);
            }
        },
        /**
         * Le détour d'un passage bloqué, sous le tableau, ou rien.
         * @param {{text: string, go?: boolean, retry?: boolean, skip?: boolean}|null} d
         */
        setDetour(d) {
            $('[data-detour]').hidden = !d;
            if (!d) return;
            $('[data-detour-t]').textContent = d.text;
            $('[data-detour-go]').hidden = !d.go;
            $('[data-detour-retry]').hidden = !d.retry;
            $('[data-detour-skip]').hidden = !d.skip;
            $('[data-detour-acts]').hidden = !d.go && !d.retry && !d.skip;
        },
        /**
         * L'état de la position : 'acquiring' | 'live' | 'blocked' (bloquée) |
         * 'unavailable' (introuvable).
         * @param {string} name
         */
        setGps(name) {
            const noPosition = name === 'blocked' || name === 'unavailable';
            acq.hidden = name !== 'acquiring';
            invite.hidden = !noPosition;
            if (noPosition) {
                fillInvite(name === 'blocked');
                // Sans position, le tableau n'a plus rien à dire de vrai.
                board.hidden = true;
                syncFold();
            }
            host.classList.toggle('has-invite', noPosition);
        },
        /**
         * Le son hors du tracé coupé (jusqu'au retour sur le tracé), ou non.
         * @param {boolean} on
         */
        setMuted(on) {
            const btn = $('[data-mute]');
            btn.classList.toggle('is-muted', on);
            btn.disabled = on;
            btn.setAttribute('aria-label', on ? 'Son coupé jusqu\'au retour sur le tracé' : 'Couper le son jusqu\'au retour sur le tracé');
        },
        /** @param {boolean} on l'écran reste allumé */
        setWake(on) {
            $('[data-wake]').hidden = !on;
        },
        /**
         * « Arrêter le suivi ? », avec « Continuer le suivi » et « Arrêter ».
         * @param {object} q
         * @param {number} q.done les mètres marchés (0 : rien n'est dit)
         * @param {() => void} q.onContinue
         * @param {() => void} q.onStop
         */
        askStop(q) {
            askHandlers = q;
            const s = ask.querySelector('[data-ask-s]');
            s.textContent = q.done >= 10 ? `Les ${formatDistance(q.done)} faits ne seront pas gardés.` : '';
            s.hidden = !s.textContent;
            ask.hidden = false;
            host.classList.add('has-ask');
            ask.querySelector('[data-ask-continue]').focus();
        },
        closeAsk() {
            askHandlers = null;
            ask.hidden = true;
            host.classList.remove('has-ask');
        },
        /** @returns {boolean} le tableau est affiché */
        hasBoard() {
            return !board.hidden;
        },
        /** @returns {boolean} la question est posée */
        isAsking() {
            return !ask.hidden;
        },
        remove() {
            top.remove();
            acq.remove();
            invite.remove();
            ask.remove();
            host.classList.remove('has-invite', 'has-ask');
        },
    };
}

/**
 * Les flèches de sens sur le tracé, comme le suivi (décision du 06/11/2026) :
 * un écart constant à l'écran, recalculé à chaque zoom, sous les lieux.
 * @param {L.Map} map
 * @param {number[][]|null} track [[lat, lng], …]
 * @returns {{passed: (along: number) => void, remove: () => void}}
 */
export function createFollowArrows(map, track) {
    const group = L.layerGroup().addTo(map);
    const usable = Array.isArray(track) && track.length >= 2;
    let arrows = [];
    let from = 0; // où l'on en est : les flèches d'avant s'en vont
    function show() {
        arrows.forEach(({ marker, along }) => {
            if (along < from) group.removeLayer(marker);
            else marker.addTo(group);
        });
    }
    function draw() {
        group.clearLayers();
        arrows = [];
        if (!usable) return;
        const spacingM = ARROW_SPACING_PX * metersPerPixel(map.getCenter().lat, map.getZoom());
        arrows = arrowPositions(track, spacingM).map(({ lat, lng, bearing, along }) => ({
            along,
            marker: L.marker([lat, lng], {
                icon: arrowIcon(bearing),
                interactive: false,
                keyboard: false,
                zIndexOffset: -1000, // sous les lieux et le point bleu
            }),
        }));
        show();
    }
    map.on('zoomend', draw);
    draw();
    return {
        passed(along) {
            if (along === from) return;
            from = along;
            show();
        },
        remove() {
            map.off('zoomend', draw);
            group.remove();
        },
    };
}

function arrowIcon(bearing) {
    const el = document.createElement('div');
    el.className = 'follow-arrow';
    el.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7"/><path d="M6 4.5 L10 8 L6 11.5"/></svg>';
    // CSSOM (permis par la CSP de prod). Le chevron dessiné pointe vers l'est.
    el.style.transform = `rotate(${Math.round(bearing - 90)}deg)`;
    return L.divIcon({ className: 'follow-arrow-icon', html: el, iconSize: [18, 18], iconAnchor: [9, 9] });
}

/**
 * Le pointillé de la position : vers le départ, avant le tracé (planche 08) ;
 * vers le point le plus proche du tracé, quand on s'en est écarté (comme le
 * suivi). Rendu SVG (trackRenderer) : la carte peint en canvas, où les classes
 * CSS ne s'appliquent pas.
 * @param {L.Map} map
 * @returns {{toStart: Function, offTrack: Function, clear: Function, remove: Function}}
 */
export function createGuideLine(map) {
    const group = L.layerGroup().addTo(map);
    const line = (from, to, className) => L.polyline([from, to], {
        className, interactive: false, renderer: trackRenderer(),
    }).addTo(group);
    return {
        /** @param {number[]} from @param {number[]} to */
        toStart(from, to) {
            group.clearLayers();
            line(from, to, 'mmap-fw-link');
        },
        /** @param {number[]} from @param {number[]} to */
        offTrack(from, to) {
            group.clearLayers();
            line(from, to, 'follow-off-line');
            L.circleMarker(to, {
                className: 'follow-off-dot', radius: 5, interactive: false, renderer: trackRenderer(),
            }).addTo(group);
        },
        clear() {
            group.clearLayers();
        },
        remove() {
            group.remove();
        },
    };
}

const NEXT_M = 100;      // les prochains mètres, en trait épais
const REDRAW_M = 2;      // en deçà, rien ne se voit

/**
 * La marche sur le tracé (28/12/2026) : ce qui est fait plus pâle, et les 100
 * prochains mètres plus épais, pour voir par où continuer. Le reste à faire est
 * redessiné sur le pâle : là où le circuit repasse, il garde sa couleur.
 * @param {L.Map} map
 * @returns {{show: Function, clear: Function, remove: Function}}
 */
export function createWalkedLine(map) {
    const group = L.layerGroup().addTo(map);
    // Posés une fois, dans cet ordre, puis déplacés : redessinés, ils passeraient
    // sur le détour et le pointillé.
    const line = (className) => L.polyline([], {
        className, interactive: false, renderer: trackRenderer(),
    }).addTo(group);
    const done = line('mmap-fw-done');
    const left = line('mmap-cs-trace');
    const aheadHalo = line('mmap-fw-next-halo');
    const ahead = line('mmap-fw-next');
    let shown = null;
    return {
        /**
         * @param {object} prep le tracé de la marche (tracker.course().prep)
         * @param {number} along où l'on en est (m)
         * @param {boolean} next montrer les prochains mètres (pas sur un détour)
         */
        show(prep, along, next) {
            if (shown && shown.prep === prep && shown.next === next && Math.abs(shown.along - along) < REDRAW_M) return;
            shown = { prep, along, next };
            const part = (from, to) => pointsBetween(prep, from, Math.min(to, prep.total)) || [];
            done.setLatLngs(part(0, along));
            left.setLatLngs(part(along, prep.total));
            const soon = next ? part(along, along + NEXT_M) : [];
            aheadHalo.setLatLngs(soon);
            ahead.setLatLngs(soon);
        },
        clear() {
            if (!shown) return;
            shown = null;
            [done, left, aheadHalo, ahead].forEach((l) => l.setLatLngs([]));
        },
        remove() {
            group.remove();
        },
    };
}

/**
 * Le détour d'un passage bloqué : son tracé, d'une autre couleur que le
 * circuit, et les endroits signalés. Rendu SVG, comme le pointillé.
 * @param {L.Map} map
 * @returns {{show: (track: number[][]|null, blocks: number[][]) => void, remove: () => void}}
 */
export function createDetourLine(map) {
    const group = L.layerGroup().addTo(map);
    return {
        show(track, blocks) {
            group.clearLayers();
            if (track) {
                ['follow-detour-halo', 'follow-detour-line'].forEach((className) => {
                    L.polyline(track, { className, interactive: false, renderer: trackRenderer() }).addTo(group);
                });
            }
            blocks.forEach((b) => {
                L.circleMarker(b, {
                    className: 'follow-block-dot', radius: 8, interactive: false, renderer: trackRenderer(),
                }).addTo(group);
            });
        },
        remove() {
            group.remove();
        },
    };
}

/**
 * L'écran reste allumé pendant le suivi (Screen Wake Lock), comme aujourd'hui :
 * relâché par le navigateur quand Heripia passe en arrière-plan, repris au
 * retour.
 * @param {(on: boolean) => void} onChange
 * @returns {{start: () => void, stop: () => void}}
 */
export function createWakeLock(onChange) {
    let sentinel = null;
    let wanted = false;
    async function request() {
        if (!('wakeLock' in navigator)) return; // pas pris en charge : pas de puce
        try {
            const s = await navigator.wakeLock.request('screen');
            if (!wanted) { s.release().catch(() => {}); return; }
            sentinel = s;
            s.addEventListener('release', () => { if (sentinel === s) sentinel = null; onChange(false); });
            onChange(true);
        } catch {
            sentinel = null; // refusé (batterie faible…) : on continue sans
            onChange(false);
        }
    }
    const onVisible = () => {
        if (wanted && document.visibilityState === 'visible' && !sentinel) request();
    };
    return {
        start() {
            wanted = true;
            document.addEventListener('visibilitychange', onVisible);
            request();
        },
        stop() {
            wanted = false;
            document.removeEventListener('visibilitychange', onVisible);
            if (sentinel) { sentinel.release().catch(() => {}); sentinel = null; }
            onChange(false);
        },
    };
}
