// compose-drawer.js — le tiroir « Mon circuit » : le circuit qu'on prépare sur
// la carte du téléphone (mobile-map.js).
//
// Chantier « Créer un circuit sur le téléphone », PR 1 (24/12/2026). Maquette de
// Claude Design, planches 1B à 2F ; quatre choix retenus par Stefan le même jour.
//
//   - baissé : « Mon circuit », le nombre de lieux et la distance ; sans aucun
//     lieu, « Touchez un premier lieu sur la carte ». La croix met en pause ;
//   - à mi-hauteur et remonté : les étapes. La poignée de gauche les déplace, la
//     poubelle de droite les retire, comme sur PC ; une étape touchée montre
//     « Monter » et « Descendre ». En bas, « Boucler » et « Tracer » ;
//   - le tracé (PR 2, planches 3A à 4C) prend la place des étapes : l'attente,
//     qu'on annule ; un empêchement, avec « Réessayer » ; puis « Chemins » ou
//     « Direct », le nom et « Enregistrer ». Il a deux hauteurs, celle de son
//     contenu et baissé, pour voir le tracé.
//
// Comme les autres tiroirs, il ne connaît ni la carte ni l'historique, ni le
// brouillon : il dessine ce qu'on lui donne et dit ce que le doigt demande.

import L from 'leaflet';
import Sortable from 'sortablejs';
import { trackRenderer } from './map.js';
import { getPatrimonialName, isCategoryInName } from './data.js';
import { getStepCategoryDisplay } from './poi-icons.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeHtml, getPoiId, getPoiProp } from './utils.js';
import { stepNumHtml, stepMarkerIcon } from './step-number.js';
import { createDrawerSheet } from './drawer-gesture.js';

const VARIANTS = [
    { id: 'chemins', label: 'Chemins', hint: 'Moins de routes' },
    { id: 'direct', label: 'Direct', hint: 'Au plus court' },
    // Proposée seulement pour un circuit tracé ainsi sur PC (panneau Itinéraire).
    { id: 'rues', label: 'Rues', hint: 'Moins de chemins' },
];

// Ce qui empêche de tracer. « Votre brouillon est gardé » : rien n'est perdu.
const KEPT = '<b>Votre brouillon est gardé</b>';
const FAILURES = {
    offline: { icon: 'wifi-off', title: 'Pas de réseau', text: `Le tracé a besoin d'une connexion. ${KEPT} : réessayez quand elle revient.` },
    busy: { icon: 'hourglass', title: 'Trop de demandes', text: `Le service qui trace les circuits est occupé. ${KEPT} : réessayez dans un moment.` },
    silent: { icon: 'cloud-off', title: 'Pas de réponse', text: `Le service qui trace les circuits ne répond pas. ${KEPT} : réessayez dans un moment.` },
    refused: { icon: 'map-pin-off', title: 'Pas de chemin trouvé', text: `Aucun chemin à pied connu entre ces lieux. ${KEPT} : retirez un lieu ou changez l'ordre.` },
};

/** « 4,2 km ». */
export const kmLabel = (meters) => `${(meters / 1000).toFixed(1).replace('.', ',')} km`;

/**
 * Les passages restés en ligne droite : « Entre 3 et 4, pas de chemin connu… ».
 * @param {number[]} failed rangs des passages, de 0
 * @param {number} places nombre de lieux ; le dernier passage d'une boucle revient au 1
 * @returns {string} '' si tout est tracé
 */
export function straightNote(failed, places) {
    if (!failed?.length) return '';
    const pairs = failed.map((i) => `${i + 1} et ${i + 1 < places ? i + 2 : 1}`);
    const where = pairs.length > 1 ? `${pairs.slice(0, -1).join(', ')}, puis ${pairs.at(-1)}` : pairs[0];
    return `Entre ${where}, pas de chemin connu : le trait est droit. À vérifier sur place.`;
}

/**
 * « 1 lieu », « 5 lieux ».
 * @param {number} n
 * @returns {string}
 */
export function placesLabel(n) {
    return `${n} lieu${n > 1 ? 'x' : ''}`;
}

/**
 * Le circuit qu'on prépare, sur la carte : ses lieux numérotés par-dessus les
 * autres, reliés en pointillé dans l'ordre, ou par leur tracé.
 * @param {L.Map} map
 * @param {(feature: object) => void} onPlace un lieu touché
 */
export function createComposeLayer(map, onPlace) {
    const group = L.layerGroup().addTo(map);
    return {
        /**
         * @param {object[]} steps
         * @param {boolean} loop
         * @param {object|null} [route] le tracé (circuit-routing.js) ; un passage sans
         *   chemin reste en pointillé
         */
        draw(steps, loop, route = null) {
            group.clearLayers();
            const points = steps.map((f) => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
            const line = (latlngs, className) => L.polyline(latlngs, {
                className, interactive: false, renderer: trackRenderer(),
            }).addTo(group);
            if (route) {
                const straight = new Set(route.failedSegments);
                const parts = straight.size
                    ? route.segments.filter((_, i) => !straight.has(i)).map((s) => s.coords)
                    : [route.realTrack];
                parts.forEach((p) => line(p, 'mmap-cs-halo'));
                parts.forEach((p) => line(p, 'mmap-cs-trace'));
                straight.forEach((i) => line(route.segments[i].coords, 'mmap-cs-link'));
            } else if (points.length > 1) {
                line(loop ? [...points, points[0]] : points, 'mmap-cs-link');
            }
            steps.forEach((feature, i) => {
                L.marker(points[i], {
                    icon: stepMarkerIcon(i + 1, !!getPoiProp(feature, 'vu')),
                    title: `${i + 1}. ${getPatrimonialName(feature)}`,
                    zIndexOffset: 600 + (steps.length - i),
                }).on('click', () => onPlace(feature)).addTo(group);
            });
        },
        remove() {
            group.remove();
        },
    };
}

/**
 * Monte le tiroir.
 * @param {HTMLElement} host où il se monte (sous l'icône de position)
 * @param {object} opts
 * @param {() => {screen: number, below: number, above: number}} opts.space
 * @param {(height: 'low'|'mid'|'high') => void} opts.onRequestHeight
 * @param {() => void} opts.onPause la croix
 * @param {() => void} opts.onDelete « Supprimer ce brouillon », « Abandonner les changements »
 * @param {(from: number, to: number) => void} opts.onMove
 * @param {(id: string) => void} opts.onRemove
 * @param {(on: boolean) => void} opts.onLoop
 * @param {() => void} opts.onTrace « Tracer », « Retracer » ou « Voir le tracé »
 * @param {(variant: 'chemins'|'direct'|'rues') => void} opts.onVariant une variante, ou « Réessayer »
 * @param {() => void} opts.onSteps « Étapes », ou « Annuler » pendant le calcul
 * @param {(name: string) => void} opts.onName le nom tapé ; '' : le nom automatique
 * @param {() => void} opts.onSave
 */
export function mountComposeDrawer(host, opts) {
    const el = document.createElement('section');
    el.className = 'mmap-drawer cn-drawer';
    el.setAttribute('aria-label', 'Mon circuit');
    el.innerHTML = `
        <div class="mmap-dr-grip">
            <button type="button" class="mmap-dr-handle"><span></span></button>
            <div class="cn-peek">
                <button type="button" class="cn-peek-main"><b></b><small></small></button>
                <button type="button" class="mmap-cs-cta is-sm cn-pill" data-save-mine><i data-lucide="check"></i><span>Enregistrer</span></button>
                <button type="button" class="cn-x" data-pause><i data-lucide="x"></i></button>
            </div>
            <div class="cn-head">
                <h2><span></span><small></small></h2>
                <button type="button" class="mmap-dr-map cn-pill" data-map><i data-lucide="map"></i><span>Carte</span></button>
                <button type="button" class="cn-x" data-pause><i data-lucide="x"></i></button>
            </div>
        </div>
        <div class="cn-body">
            <div class="mmap-cs-steps cn-list"></div>
            <div class="mmap-cs-steps cn-after">
                <div class="cartel-step cn-step cn-return"></div>
                <p class="cn-say"></p>
                <div class="cn-drop"><button type="button" class="cn-txt is-quiet" data-delete></button></div>
            </div>
        </div>
        <div class="cn-foot">
            <button type="button" class="cn-sec" data-loop><i data-lucide="repeat"></i>Boucler</button>
            <button type="button" class="mmap-cs-cta" data-trace><i data-lucide="route"></i><span>Tracer</span></button>
        </div>
        <div class="cn-trace">
            <div class="cn-wait" role="status">
                <h2><span class="cn-ico"></span><span></span></h2>
                <div class="cn-bar"><i></i></div>
                <p></p>
                <div class="cn-row">
                    <button type="button" class="cn-sec" data-steps></button>
                    <button type="button" class="mmap-cs-cta" data-retry><i data-lucide="rotate-cw"></i><span>Réessayer</span></button>
                </div>
            </div>
            <div class="cn-res">
                <div class="cn-km-row">
                    <p class="cn-km"><b></b><span></span></p>
                    <button type="button" class="mmap-dr-map cn-pill" data-steps><i data-lucide="list"></i><span>Étapes</span></button>
                </div>
                <p class="cn-note"><i data-lucide="info"></i><span></span></p>
                <div class="cn-choice" role="radiogroup" aria-label="Itinéraire"></div>
                <label class="cn-name">Nom du circuit<span class="cn-field"><textarea rows="2" enterkeyhint="done" dir="auto"></textarea><i data-lucide="pencil"></i></span></label>
                <button type="button" class="mmap-cs-cta" data-save-mine><i data-lucide="check"></i><span>Enregistrer</span></button>
            </div>
        </div>
    `;
    host.appendChild(el);
    createIcons({ icons: appIcons, root: el });

    const $ = (sel) => el.querySelector(sel);
    const list = $('.cn-list');
    const nameField = $('.cn-name textarea');
    let data = { steps: [], loop: false, canLoop: false, distance: '', editing: '', trace: { status: 'none' }, showTrace: false };
    let openId = null; // l'étape touchée, qui montre « Monter » et « Descendre »

    const sheet = createDrawerSheet({
        el, grip: $('.mmap-dr-grip'), handle: $('.mmap-dr-handle'), host,
        space: opts.space,
        onRequestHeight: opts.onRequestHeight,
        labels: { expand: 'Agrandir la liste des étapes', collapse: 'Réduire la liste des étapes' },
        onHeight: placeParts,
        // Le tracé : la hauteur de son contenu. Baissé, il reste mesurable,
        // caché par le bas du tiroir.
        fit: () => {
            if (!data.showTrace) return null;
            const inner = $('.cn-trace > :not([hidden])').offsetHeight;
            return inner && $('.mmap-dr-handle').offsetHeight + inner;
        },
    });

    function placeParts(name = sheet.height) {
        const low = name === 'low';
        const traced = data.showTrace;
        $('.cn-peek').hidden = !low;
        $('.cn-head').hidden = low || traced;
        $('[data-map]').hidden = name !== 'high';
        $('.cn-body').hidden = low || traced;
        $('.cn-foot').hidden = low || traced;
        $('.cn-trace').hidden = !traced;
        $('.cn-trace').inert = low;
    }

    // Glisser une étape par sa poignée, comme sur PC (circuit-view.js). La liste
    // défile seule quand le doigt arrive à son bord.
    const sortable = Sortable.create(list, {
        handle: '.cn-grip',
        animation: 180,
        ghostClass: 'cn-gap',
        fallbackClass: 'is-lifted',
        forceFallback: true, // le même geste au doigt et à la souris
        scroll: $('.cn-body'),
        scrollSensitivity: 60,
        bubbleScroll: false,
        onEnd: ({ oldIndex, newIndex }) => {
            if (oldIndex !== newIndex) opts.onMove(oldIndex, newIndex);
        },
    });

    function stepHtml(feature, i) {
        const id = String(getPoiId(feature));
        const cat = getStepCategoryDisplay(feature);
        const open = id === openId;
        const last = data.steps.length - 1;
        const visited = !!getPoiProp(feature, 'vu');
        return `
            <div class="cartel-step cn-step${visited ? ' is-done' : ''}${open ? ' is-open' : ''}" data-id="${escapeHtml(id)}">
                <button type="button" class="cn-grip" aria-label="Déplacer l'étape ${i + 1}"><i data-lucide="grip-vertical"></i></button>
                <button type="button" class="cn-main" aria-expanded="${open}">
                    ${stepNumHtml(i + 1, visited)}
                    <span class="cartel-step-body">
                        <span class="cartel-step-name" dir="auto">${escapeHtml(getPatrimonialName(feature))}</span>
                        ${isCategoryInName(feature, cat.label) ? '' : `<span class="cartel-step-cat">${escapeHtml(cat.label)}</span>`}
                    </span>
                </button>
                <button type="button" class="cn-bin" data-act="remove" aria-label="Retirer l'étape ${i + 1}"><i data-lucide="trash-2"></i></button>
                ${open ? `<div class="cn-acts">
                    <button type="button" class="cn-act" data-act="up"${i === 0 ? ' disabled' : ''}><i data-lucide="arrow-up"></i>Monter</button>
                    <button type="button" class="cn-act" data-act="down"${i === last ? ' disabled' : ''}><i data-lucide="arrow-down"></i>Descendre</button>
                </div>` : ''}
            </div>`;
    }

    function renderList() {
        const { steps, loop } = data;
        if (!steps.some((f) => String(getPoiId(f)) === openId)) openId = null;
        list.innerHTML = steps.map(stepHtml).join('');
        createIcons({ icons: appIcons, root: list });
        const back = $('.cn-return');
        back.hidden = !loop;
        const seen = loop && !!getPoiProp(steps[0], 'vu');
        back.classList.toggle('is-done', seen);
        back.innerHTML = loop ? `<div class="cn-main">${stepNumHtml(1, seen)}<span class="cartel-step-body">
            <span class="cartel-step-name" dir="auto">${escapeHtml(getPatrimonialName(steps[0]))}</span>
            <span class="cartel-step-cat">Retour au départ</span></span></div>` : '';
    }

    // ─── Le tracé ─────────────────────────────────────────────────────────────

    const icon = (host, name, cls = '') => {
        host.innerHTML = `<i data-lucide="${name}"${cls ? ` class="${cls}"` : ''}></i>`;
        createIcons({ icons: appIcons, root: host });
    };

    function renderWait() {
        const { status, long, failed, variant } = data.trace;
        const waiting = status === 'wait';
        const failure = FAILURES[failed[variant]] || FAILURES.silent;
        const n = placesLabel(data.steps.length);
        icon($('.cn-ico'), waiting ? 'loader-circle' : failure.icon, waiting ? 'cn-spin' : '');
        $('.cn-wait h2 > :last-child').textContent = !waiting ? failure.title
            : long ? 'Encore un peu de patience' : 'Tracé en cours…';
        $('.cn-bar').hidden = !waiting;
        $('.cn-wait p').innerHTML = !waiting ? failure.text
            : long ? `Le calcul est plus long que d'habitude : il peut prendre une minute. ${KEPT}.`
                : `On cherche le meilleur chemin à pied entre vos ${n}. Quelques secondes, le plus souvent.`;
        $('.cn-wait [data-steps]').textContent = waiting ? 'Annuler' : 'Étapes';
        $('[data-retry]').hidden = waiting;
    }

    function renderResult() {
        const { variant, km, pending, failed, route } = data.trace;
        const n = data.steps.length;
        $('.cn-km b').textContent = kmLabel(km[variant]);
        $('.cn-km span').textContent = `${placesLabel(n)}${data.loop ? ' · en boucle' : ''}`;
        const note = straightNote(route.failedSegments, n)
            || (variant === 'saved' ? 'Le tracé enregistré. Chemins ou Direct en calculent un autre.' : '');
        $('.cn-note').hidden = !note;
        $('.cn-note span').textContent = note;
        $('.cn-choice').innerHTML = VARIANTS.filter(({ id }) => id !== 'rues' || [variant, pending].includes(id) || km[id] || failed[id]).map(({ id, label, hint }) => {
            const small = pending === id ? 'Calcul en cours…' : failed[id] ? 'Échec · Réessayer' : hint;
            return `<button type="button" class="cn-opt" role="radio" data-variant="${id}" aria-checked="${id === variant}">
                <i data-lucide="${id === variant ? 'circle-dot' : 'circle'}"></i>
                <b>${label}${km[id] ? `<span>${kmLabel(km[id])}</span>` : ''}</b><small>${small}</small></button>`;
        }).join('');
        createIcons({ icons: appIcons, root: $('.cn-choice') });
        if (document.activeElement !== nameField) nameField.value = data.name;
        el.querySelectorAll('[data-save-mine]').forEach((b) => { b.disabled = !!data.saving; });
    }

    function renderTrace() {
        const done = data.trace.status === 'done';
        $('.cn-wait').hidden = done;
        $('.cn-res').hidden = !done;
        if (done) renderResult();
        else renderWait();
        const { variant, km } = data.trace;
        $('.cn-peek-main b').textContent = done ? kmLabel(km[variant]) : $('.cn-wait h2').textContent.trim();
        $('.cn-peek-main small').textContent = [
            done && VARIANTS.find((v) => v.id === variant)?.label, placesLabel(data.steps.length),
        ].filter(Boolean).join(' · ');
        $('.cn-peek [data-save-mine]').hidden = !done;
        $('.cn-peek .cn-x').hidden = true;
    }

    function render(next) {
        data = next;
        placeParts();
        if (data.showTrace) {
            renderTrace();
            if (!el.hidden && !el.classList.contains('is-naming')) sheet.setHeight(sheet.height);
            return;
        }
        $('.cn-peek [data-save-mine]').hidden = true;
        const { steps, loop, canLoop, distance, editing } = data;
        const n = steps.length;
        const title = editing ? 'Modifier mon circuit' : 'Mon circuit';
        const size = [placesLabel(n), distance].filter(Boolean).join(' · ');
        $('.cn-peek-main b').textContent = title;
        $('.cn-peek-main small').textContent = n ? size : 'Touchez un premier lieu sur la carte';
        $('.cn-peek .cn-x').hidden = false;
        el.querySelectorAll('[data-pause]').forEach((b) => {
            b.setAttribute('aria-label', n ? 'Mettre en pause, votre brouillon est gardé' : 'Ne plus créer de circuit');
        });
        $('.cn-head h2 span').textContent = title;
        $('.cn-head h2 small').textContent = size;
        $('[data-delete]').textContent = editing ? 'Abandonner les changements' : 'Supprimer ce brouillon';
        renderList();
        const { status } = data.trace;
        const say = n < 2 ? 'Ajoutez un deuxième lieu pour pouvoir tracer.'
            : status === 'stale' ? 'Les étapes ont changé : il faut retracer.'
                : editing ? `Vous modifiez « ${editing} ». Il ne change que si vous enregistrez.` : '';
        $('.cn-say').hidden = !say;
        $('.cn-say').textContent = say;
        $('[data-trace]').disabled = n < 2;
        $('[data-trace] span').textContent = status === 'stale' ? 'Retracer'
            : status === 'done' ? 'Voir le tracé' : 'Tracer';
        const loopBtn = $('[data-loop]');
        loopBtn.setAttribute('aria-pressed', String(loop));
        loopBtn.disabled = !loop && !canLoop;
    }

    // ─── Toucher ──────────────────────────────────────────────────────────────

    const tap = (sel, run) => $(sel).addEventListener('click', () => { if (!sheet.afterDrag()) run(); });
    tap('[data-trace]', opts.onTrace);
    tap('[data-retry]', () => opts.onVariant(data.trace.variant));
    tap('.cn-wait [data-steps]', opts.onSteps);
    tap('.cn-res [data-steps]', opts.onSteps);
    $('.cn-choice').addEventListener('click', (e) => {
        const v = e.target.closest('[data-variant]')?.dataset.variant;
        if (v) opts.onVariant(v);
    });
    el.querySelectorAll('[data-save-mine]').forEach((b) => {
        // Le champ du nom garde le clavier jusqu'au clic : sinon le tiroir
        // redescend sous le doigt et « Enregistrer » n'y est plus.
        b.addEventListener('mousedown', (e) => e.preventDefault());
        b.addEventListener('click', () => {
            if (sheet.afterDrag()) return;
            nameField.blur();
            opts.onSave();
        });
    });

    // Le nom (planche 3G) : pendant qu'on écrit, il ne reste que lui et
    // « Enregistrer », au-dessus du clavier.
    const vv = window.visualViewport;
    let keyboardSeen = false;
    const followKeyboard = () => {
        const bottom = host.getBoundingClientRect().bottom;
        const hidden = vv ? Math.max(0, Math.round(bottom - (vv.offsetTop + vv.height))) : 0;
        el.style.transform = hidden ? `translateY(-${hidden}px)` : '';
        if (hidden) keyboardSeen = true;
        else if (keyboardSeen) nameField.blur(); // clavier refermé par le Retour du téléphone
    };
    nameField.addEventListener('focus', () => {
        keyboardSeen = false;
        el.classList.add('is-naming');
        el.style.height = 'auto';
        vv?.addEventListener('resize', followKeyboard);
        vv?.addEventListener('scroll', followKeyboard);
        followKeyboard();
    });
    nameField.addEventListener('blur', () => {
        vv?.removeEventListener('resize', followKeyboard);
        vv?.removeEventListener('scroll', followKeyboard);
        el.classList.remove('is-naming');
        el.style.transform = '';
        const typed = nameField.value.replace(/\s+/g, ' ').trim();
        if (typed !== data.name) opts.onName(typed);
        else nameField.value = data.name;
        sheet.setHeight(sheet.height, { animate: false });
    });
    nameField.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); nameField.blur(); }
    });

    tap('.cn-peek-main', () => opts.onRequestHeight('mid'));
    el.querySelectorAll('[data-pause]').forEach((b) => {
        b.addEventListener('click', () => { if (!sheet.afterDrag()) opts.onPause(); });
    });
    tap('[data-map]', () => opts.onRequestHeight('mid'));
    tap('[data-delete]', opts.onDelete);
    tap('[data-loop]', () => opts.onLoop(!data.loop));
    list.addEventListener('click', (e) => {
        const row = e.target.closest('.cn-step');
        if (!row) return;
        const { id } = row.dataset;
        const act = e.target.closest('[data-act]')?.dataset.act;
        const i = data.steps.findIndex((f) => String(getPoiId(f)) === id);
        if (act === 'up') opts.onMove(i, i - 1);
        else if (act === 'down') opts.onMove(i, i + 1);
        else if (act === 'remove') opts.onRemove(id);
        else if (e.target.closest('.cn-main')) {
            openId = openId === id ? null : id;
            renderList();
        }
    });

    sheet.setHeight('low', { animate: false });

    return {
        get height() { return sheet.height; },
        heightPx: sheet.heightPx,
        setHeight: sheet.setHeight,
        /**
         * @param {object} next
         * @param {object[]} next.steps les lieux, dans l'ordre
         * @param {boolean} next.loop
         * @param {boolean} next.canLoop « Boucler » se touche
         * @param {string} next.distance « 4,2 km à vol d'oiseau », « 5,8 km » une fois tracé ; '' sous deux lieux
         * @param {object} next.trace où en est le tracé (compose-trace.js, traceStatus)
         * @param {boolean} next.showTrace le tracé, à la place des étapes
         * @param {string} [next.name] le nom du circuit
         * @param {boolean} [next.saving]
         */
        render,
        /** @param {boolean} on */
        setHidden(on) {
            el.hidden = on;
            if (!on) sheet.setHeight(sheet.height, { animate: false });
        },
        remove() {
            vv?.removeEventListener('resize', followKeyboard);
            vv?.removeEventListener('scroll', followKeyboard);
            sortable.destroy();
            el.remove();
            delete host.dataset.drawer;
        },
    };
}
