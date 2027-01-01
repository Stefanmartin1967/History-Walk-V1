// circuit-compare.js — Panneau « Itinéraire » (PC, création de circuit).
//
// Au premier tracé, puis à chaque clic sur « Itinéraire », l'auteur compare deux
// variantes calculées en même temps — Direct (le calcul historique) et Chemins
// (pistes et sentiers préférés, avec une force réglable) — et une troisième, Rues
// (moins de chemins), calculée seulement s'il la choisit. Il pose ses POINTS DE
// PASSAGE dans le même panneau, puis enregistre une variante. C'est le seul
// endroit où l'on règle le tracé (l'ancienne barre « Édition du tracé » est
// retirée, PR B du 14/11/2026). Handoff Claude Design du
// 12/11/2026 (.claude/handoff-comparateur-trace/README.md) ; panneau unique
// (variantes + points) validé par Stefan le 13/11/2026 (maquette « Panneau
// Itinéraire »).
//
// Comme GPX Studio (vidéo de Stefan, 13/11/2026) : des POIGNÉES aux tournants
// du tracé choisi — en glisser une la change en point de passage — et on peut
// APPUYER SUR LE TRACÉ ET TIRER : le point suit la souris, posé au relâché. Un
// geste = UN point (27/12/2026) : les deux poignées voisines étaient épinglées
// aussi, souvent sur le bout qu'un détour quitte, et le tracé y repassait.
//
// Points de passage : « Poser un point » est actif dès l'ouverture. Un point
// posé, glissé ou retiré recalcule son seul passage : tout de suite pour la
// variante choisie ; pour les autres déjà calculées, en arrière-plan avec BRouter de ce PC, à la
// demande avec brouter.de (« Pas à jour » · Recalculer). Avec « éviter de
// repasser », toute la variante est recalculée (chaque passage évite les
// précédents) ; avec brouter.de aussi, en une seule demande (il refuse les
// rafales, 23/12/2026).
//
// BRouter de ce PC lancé après coup : le panneau ouvert le cherche et passe sur
// lui tout seul (watchEngine).
//
// Les DRAPEAUX D'ACCÈS se glissent pendant que le panneau est ouvert
// (circuit-flags.js les déverrouille tant que state.routePanelOpen) : glisser un
// drapeau recalcule les deux passages qui touchent ce lieu, pour les
// variantes calculées, sur sa position glissée.
//
// Rouvert sur un circuit tracé, le panneau rappelle ce qui est enregistré ;
// tant que rien n'a changé (variante, réglages, points, drapeaux), il n'y a
// « Rien à enregistrer » et le tracé enregistré reste tel quel.
//
// LA LISTE DES LIEUX PEUT CHANGER panneau ouvert (28/12/2026) : « Ajouter un
// lieu » (un clic sur la carte, ou la recherche), une étape retirée ou déplacée
// à droite. Les points suivent (compare-steps.js) ; avec BRouter de ce PC, seuls
// les passages touchés sont recalculés.
//
// Ce module ne sauvegarde rien : il calcule, affiche le panneau à gauche de la
// carte, les deux lignes et les points, puis rend la main à l'appelant
// (ui-circuit-routing) via onApply (variante retenue, son résultat et les
// points) ou onCancel (qui remet aussi les drapeaux glissés en place).
import L from 'leaflet';
import { map, trackRenderer } from './map.js';
import { state } from './state.js';
import { eventBus } from './events.js';
import { getPoiId } from './utils.js';
import { getDraggedAnchors } from './circuit-flags.js';
import { showConfirm } from './modal.js';
import { showToast } from './toast.js';
import { carryPoints, keptPassages } from './compare-steps.js';
import {
    routeFor, routeOneSegment, assembleRoute, anchorOf, resolveEngine, normalizeRouting,
    ROUTING_VARIANTS, DEFAULT_FORCE, FORCE_MAX, AVOID_WEIGHTS, DEFAULT_AVOID_WEIGHT,
} from './circuit-routing.js';
import { WAY_KEYS, repassedMeters, compareToDirect, WAY_BETTER, formatKmDelta } from './route-stats.js';
import { WAY_CATEGORIES, formatKm } from './way-types.js';
import { nearestPassage, insertionIndex, pullPoint, turningPoints, tracksDiffer } from './passage-order.js';
import { paintZoneWaysLoading } from './circuit-way-types.js';
import { importReferenceGpx, referenceLayers } from './circuit-reference-layer.js';
import { straightRatio, buildLineIndex, followShare, FORCED_RATIO } from './passage-measure.js';
import { createIcons, appIcons } from './lucide-icons.js';

const VARIANTS = ['direct', 'chemins', 'rues'];
// Calculée seulement quand on la choisit (27/12/2026) : l'ouverture reste aussi rapide.
const ON_DEMAND = 'rues';
// Écart en dessous duquel on affiche « = » (seuils du banc d'essai).
const KM_THRESHOLD_M = 50;
const ASCEND_THRESHOLD_M = 5;
// « Non classé » montré seulement au-delà de 100 m (décision de Stefan, 12/11/2026).
const NON_CLASSE_MIN_M = 100;
// Panneau ouvert sur brouter.de : BRouter de ce PC est cherché à ce rythme.
const ENGINE_WATCH_MS = 5000;

// Sous les outils : ce que fait un clic sur la carte.
const HINTS = {
    target: (seg) => `Les points que vous posez vont entre les étapes ${seg + 1} et ${seg + 2}, même si une autre partie du tracé est plus proche. Cliquez encore ${seg + 1} → ${seg + 2} pour revenir au plus proche.`,
    point: "Cliquez dans la rue voulue, ou tirez le tracé jusqu'à elle : un point s'y pose et le tracé y passe. Pour garder un endroit tel quel, cliquez dessus. Cliquez un point pour le retirer. Toutes les variantes passent par vos points. Pour choisir le passage qui reçoit vos points, cliquez-le dans la liste.",
    place: "Cliquez un lieu sur la carte, ou cherchez-le par son nom : il rejoint le circuit là où il allonge le moins la marche, et le tracé suit. Vos points de passage restent.",
};

let cv = null; // session en cours (une à la fois)
// « Voies » affichées ou non : gardé d'une ouverture à l'autre (session).
let zoneVisible = true;

// Calques ajoutés, masqués ou retirés (panneau Circuit ou bouton « Calque ») :
// le suivi des calques par passage et les morceaux hors calque changent.
if (typeof window !== 'undefined') {
    window.addEventListener('reference-layers:changed', () => {
        if (!cv) return;
        drawOffCalque();
        render();
    });
}

/** Le panneau est-il ouvert ? */
export function isComparing() {
    return !!cv;
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wayLabel = (k) => (WAY_CATEGORIES.find(c => c.key === k) || {}).label || k;
const fmtForce = (f) => String(f).replace('.', ',');
const kmNum = (m) => (m / 1000).toFixed(1).replace('.', ',');
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
let _pid = 0;
const newPointId = () => `cvp_${++_pid}`;

/**
 * Ouvre le panneau et lance les deux calculs.
 * @param {Object} o
 * @param {Object[]} o.features  Lieux du circuit, dans l'ordre (≥ 2).
 * @param {{variant: string, force?: number}} o.initial  Variante présélectionnée et force.
 * @param {Object} [o.waypointsBySeg]  Points de passage enregistrés ({ [passage]: [{lat, lng}] }) :
 *   le panneau part d'eux, les variantes passent par eux (circuit-waypoints.js).
 * @param {{routing: Object, distanceKm: number, ascend: number|null, realTrack: number[][]}|null} [o.saved]  Tracé enregistré qui
 *   correspond aux lieux actuels (variante connue), ou null : premier tracé, tracé
 *   périmé, variante pas mémorisée → toujours quelque chose à enregistrer.
 * @param {(choice: {routing: Object, engine: Object, result: Object,
 *   points: {seg:number, lat:number, lng:number}[]}) => Promise<void>} o.onApply
 * @param {() => void} o.onCancel
 */
export async function openRouteCompare({ features, initial, waypointsBySeg = {}, saved = null, onApply, onCancel }) {
    if (cv || !map) return;
    const init = normalizeRouting(initial);
    cv = {
        features: features.slice(),
        points: Object.keys(waypointsBySeg || {}).map(Number).sort((a, b) => a - b)
            .flatMap(seg => (waypointsBySeg[seg] || []).map(p => ({ id: newPointId(), seg, lat: p.lat, lng: p.lng }))),
        engine: null,
        selected: init.variant,
        // Force mémorisée si le circuit l'a (même s'il est en Direct), sinon 1.
        force: normalizeRouting({ variant: 'chemins', force: initial?.force ?? DEFAULT_FORCE }).force,
        // « Éviter de repasser » (vaut pour toutes les variantes) et son poids.
        avoid: init.avoid === true,
        weight: init.weight || DEFAULT_AVOID_WEIGHT,
        adjustOpen: false,
        // Ce que fait un clic sur la carte : 'point' (« Poser un point », actif dès
        // l'ouverture, décision de Stefan, 13/11/2026), 'place' (« Ajouter un lieu »), ou rien.
        tool: 'point',
        // Passage choisi dans la liste : les points posés y vont ; null = le plus proche.
        target: null,
        hover: null,
        fitted: false,
        runs: Object.fromEntries(VARIANTS.map(v => [v, newRun(v === ON_DEMAND && v !== init.variant ? 'idle' : 'pending')])),
        tok: Object.fromEntries(VARIANTS.map(v => [v, 0])),
        lines: Object.fromEntries(VARIANTS.map(v => [v, null])),
        markers: null,
        handles: null,     // calque des poignées du tracé choisi
        suppressClick: false, // un tracé tiré : le clic qui suit n'est pas un point
        dragCleanup: null,
        zone: null,
        offCalque: null,   // morceaux de la variante choisie loin des calques
        measures: new WeakMap(), // coords d'un passage → { ratio, follow } (cf. passageMeasure)
        calqueIndex: null, // { sig, index } des calques affichés
        onApply, onCancel,
        panel: null,
        applying: false,
        closing: false,       // confirmation « Abandonner ? » ouverte
        saved: saved && saved.routing ? { ...saved, routing: normalizeRouting(saved.routing) } : null,
        initialPoints: '',    // points et lieux à l'ouverture (« Rien à enregistrer »)
        initialIds: '',
        closeKey: '',         // points tant que l'auteur n'y touche pas (« Abandonner ? »)
        base: null,           // liste d'avant les derniers changements (carryPoints)
        flagsMoved: false,    // un drapeau d'accès glissé pendant la session
    };
    cv.initialPoints = cv.closeKey = pointsKey();
    cv.initialIds = stepIds().join('|');
    state.routePanelOpen = true;
    buildPanel();
    cv.handles = L.layerGroup().addTo(map);
    cv.markers = L.layerGroup().addTo(map);
    cv.zone = L.layerGroup().addTo(map);
    cv.offCalque = L.layerGroup().addTo(map);
    map.on('click', onMapClick);
    syncAddMode();
    eventBus.emit('route-panel:toggled');
    drawMarkers();
    cv.engine = await resolveEngine({ local: state.isAdmin });
    if (!cv) return; // annulé pendant la sonde
    renderEngine();
    computeAll();
    watchEngine();
}

/** Ferme sans rien changer ni rien demander (changement de lieux, sortie de la création). */
export function cancelRouteCompare() {
    if (!cv) return;
    const { onCancel } = cv;
    teardown();
    if (typeof onCancel === 'function') onCancel();
}

// Fermeture demandée par l'auteur (Annuler / Fermer, Échap, la croix) : s'il a
// touché aux points ou aux drapeaux, on confirme avant de tout perdre. Changer
// seulement de variante ou de réglage se refait en deux clics : pas de question.
async function requestClose() {
    if (!cv || cv.applying || cv.closing) return;
    if (pointsKey() !== cv.closeKey || cv.flagsMoved) {
        const session = cv;
        session.closing = true;
        const ok = await showConfirm(
            'Abandonner les changements ?',
            "Les points de passage posés, déplacés ou retirés et les drapeaux glissés depuis l'ouverture du panneau seront perdus. Le tracé ne sera pas enregistré. Les étapes du circuit ne changent pas.",
            'Abandonner', 'Continuer', false
        );
        if (cv !== session) return;
        session.closing = false;
        if (!ok) return;
    }
    cancelRouteCompare();
}

// Quelque chose à enregistrer ? Toujours au premier tracé (ou sans variante
// mémorisée) ; sinon dès que la variante, ses réglages, les points ou un drapeau
// diffèrent de ce qui est enregistré, ou que le tracé recalculé suit d'autres voies
// (OpenStreetMap a changé : sentier fermé à Farciennes, 28/12/2026), ou que le
// dénivelé enregistré est absent ou faux (gardé d'un tracé d'avant, 30/12/2026).
function hasChanges() {
    return hasEdits() || retraced() || ascendOff();
}

function ascendOff() {
    const now = cv.saved && cv.runs[cv.saved.routing.variant].stats?.ascend;
    if (!Number.isFinite(now)) return false;
    const { ascend } = cv.saved;
    return !Number.isFinite(ascend) || Math.abs(now - ascend) > Math.max(10, now * 0.15);
}

function retraced() {
    return !!cv.saved && cv.runs[cv.saved.routing.variant].retraced;
}

function hasEdits() {
    const s = cv.saved;
    if (!s) return true;
    if (cv.flagsMoved || pointsKey() !== cv.initialPoints || stepIds().join('|') !== cv.initialIds) return true;
    const r = s.routing;
    if (cv.selected !== r.variant || cv.avoid !== (r.avoid === true)) return true;
    if (cv.avoid && cv.weight !== r.weight) return true;
    return cv.selected === 'chemins' && cv.force !== r.force;
}

// Ancres déplacées (drapeaux glissés, pas encore enregistrés), par position de
// lieu : elles priment sur l'accès enregistré dans les calculs du panneau.
function anchorOverrides() {
    const dragged = getDraggedAnchors();
    const out = {};
    cv.features.forEach((f, idx) => { const id = getPoiId(f); if (dragged[id]) out[idx] = dragged[id]; });
    return out;
}

// Un drapeau d'accès glissé : le lieu d'index idx borde le passage idx-1 (le
// lieu précédent → lui) et le passage idx (lui → le suivant).
eventBus.on('circuit-flag:moved', ({ poiId } = {}) => {
    if (!cv || cv.applying) return;
    const idx = cv.features.findIndex(f => getPoiId(f) === poiId);
    if (idx < 0) return;
    cv.flagsMoved = true;
    const segs = [idx - 1, idx].filter(seg => seg >= 0 && seg < cv.features.length - 1);
    if (segs.length) pointsChanged(segs);
});

function newRun(status = 'pending') {
    // idle : pas encore demandée (Rues).
    // busy : passages en cours de recalcul après un point ; stale : pas recalculée
    // depuis les derniers points (brouter.de, à la demande) ; old : son tracé est
    // celui d'une autre liste de lieux, le temps du recalcul.
    return { status, result: null, stats: null, progress: null, error: null, busy: 0, stale: false, old: false, retraced: false };
}

// --- Points de passage -----------------------------------------------------
function pointsKey() {
    return JSON.stringify(cv.points.map(p => [p.seg, p.lat, p.lng]));
}

function pointsBySeg() {
    const out = {};
    cv.points.forEach(p => { (out[p.seg] = out[p.seg] || []).push({ lat: p.lat, lng: p.lng }); });
    return out;
}

// Signature des points d'un passage : un résultat arrivé après un nouveau
// changement de ce passage est ignoré.
function segKey(seg) {
    return JSON.stringify(cv.points.filter(p => p.seg === seg).map(p => [p.lat, p.lng]));
}

function selectedSegments() {
    const run = cv.runs[cv.selected];
    return run.old ? null : run.result?.segments || null;
}

function onMapClick(e) {
    if (cv && cv.suppressClick) { cv.suppressClick = false; return; }
    if (!cv || cv.tool !== 'point' || cv.applying) return;
    addPassagePoint(e.latlng, cv.target);
}

/**
 * Pose un point de passage. `seg` : le passage voulu, ou null pour le plus proche.
 * Une boucle repasse souvent près de son départ : le plus proche peut être le
 * retour alors qu'on corrige l'aller (Saint-Benoît, 29/12/2026).
 * @returns {boolean} false : rien de calculé encore, rien où poser
 */
export function addPassagePoint({ lat, lng }, seg = null) {
    if (!cv || cv.applying) return false;
    const segs = selectedSegments();
    if (!segs || !segs.length) return false;
    const to = seg ?? nearestPassage(segs, { lat, lng });
    const at = insertionIndex(cv.points, to, segs[to]?.coords || [], { lat, lng });
    cv.points.splice(at, 0, { id: newPointId(), seg: to, lat, lng });
    pointsChanged([to]);
    return true;
}

/**
 * Les passages du circuit pour un point à poser en `latlng`.
 * @returns {{passages: Object[][], preferred: number, nearest: number}} passages :
 *   [lieu de départ, lieu d'arrivée] ; nearest : -1 tant que rien n'est calculé
 */
export function passageChoices(latlng) {
    const segs = selectedSegments();
    const nearest = segs?.length ? nearestPassage(segs, latlng) : -1;
    return {
        passages: cv.features.slice(1).map((to, i) => [cv.features[i], to]),
        preferred: cv.target ?? Math.max(nearest, 0),
        nearest,
    };
}

function removePoint(id) {
    const p = cv.points.find(x => x.id === id);
    if (!p) return;
    cv.points = cv.points.filter(x => x.id !== id);
    pointsChanged([p.seg]);
}

function clearPassage(seg) {
    if (!cv.points.some(p => p.seg === seg)) return;
    cv.points = cv.points.filter(p => p.seg !== seg);
    pointsChanged([seg]);
}

// Points changés sur ces passages : la variante choisie suit tout de suite ;
// les autres déjà calculées en arrière-plan (BRouter de ce PC) ou à la demande (brouter.de).
function pointsChanged(segs) {
    drawMarkers();
    drawHandles();
    updatePassages(cv.selected, segs);
    VARIANTS.filter(v => v !== cv.selected).forEach(other => {
        const o = cv.runs[other];
        // Sans résultat : son calcul complet, en cours ou à venir, prendra ces points.
        if (!o.result) return;
        if (cv.engine && cv.engine.key === 'local') updatePassages(other, segs);
        else o.stale = true;
    });
    render();
}

// Les passages changés d'une variante. Calculée en une seule demande, elle se
// recalcule en une seule demande : ses passages n'ont ni D+ ni voies à eux.
function updatePassages(variant, segs) {
    const run = cv.runs[variant];
    if (run.old) return; // le calcul en cours reprendra ces points à son arrivée
    if (run.result?.whole && run.status !== 'pending') compute(variant);
    else segs.forEach(seg => updatePassage(variant, seg));
}

// --- Liste des lieux changée -----------------------------------------------
const stepIds = (features = cv.features) => features.map(getPoiId);

/**
 * Les lieux du circuit ont changé : le panneau reste ouvert, les points de
 * passage et les passages encore bons sont gardés, le reste est recalculé.
 * @param {Object[]} features  la nouvelle liste, dans l'ordre (≥ 2)
 */
export function updateCompareSteps(features) {
    if (!cv) return;
    const prev = { ids: stepIds(), points: cv.points, segments: selectedSegments() };
    const touched = pointsKey() !== cv.closeKey;
    const base = cv.base && cv.base.after === pointsKey() ? cv.base : prev;
    const next = { ids: stepIds(features), anchors: features.map(anchorOf) };
    const lost = cv.points.length;
    next.points = carryPoints(prev, base, next).map(p => ({ id: newPointId(), ...p }));
    cv.features = features.slice();
    cv.target = null; // les passages ne sont plus les mêmes
    cv.points = next.points;
    cv.base = { ids: base.ids, points: base.points, segments: base.segments, after: pointsKey() };
    // Pas de question en fermant si seule la liste a déplacé les points.
    cv.closeKey = touched ? null : pointsKey();
    const gone = lost - cv.points.length;
    if (gone > 0) showToast(`${plural(gone, 'point de passage retiré', 'points de passage retirés')} : ${gone > 1 ? 'leur passage n\'existe' : 'son passage n\'existe'} plus.`, 'info', 6000);

    const kept = keptPassages(prev, next);
    VARIANTS.forEach(v => stepsChangedFor(v, kept));
    drawMarkers();
    drawHandles();
    drawZone();
    drawOffCalque();
    render();
}

function stepsChangedFor(variant, kept) {
    const run = cv.runs[variant];
    if (run.status === 'idle' || !cv.engine) return; // calculée plus tard, sur la nouvelle liste
    const local = cv.engine.key === 'local';
    // Passages indépendants et à jour : on garde les bons, on calcule les autres.
    if (run.status === 'ready' && !run.old && !run.busy && !run.stale && !run.result.whole && local && !cv.avoid) {
        cv.tok[variant]++;
        const at = anchorOverrides();
        const segments = kept.map((old, seg) => old >= 0 ? run.result.segments[old] : straight(seg, at));
        setResult(variant, assembleRoute(segments));
        kept.forEach((old, seg) => { if (old < 0) updatePassage(variant, seg); });
        return;
    }
    cv.tok[variant]++; // un calcul en cours portait sur l'ancienne liste
    run.busy = 0;
    run.abort?.abort();
    if (run.result) run.old = true;
    // Un premier calcul en cours est toujours relancé ; sinon, avec brouter.de,
    // seulement la variante choisie (les autres à la demande).
    if (local || variant === cv.selected || !run.result) compute(variant);
    else { run.status = 'ready'; run.stale = true; }
}

// Passage pas encore calculé : une ligne droite, le temps du calcul.
function straight(seg, overrides) {
    const [a, b] = [seg, seg + 1].map(i => overrides[i] || anchorOf(cv.features[i]));
    const coords = [[a[1], a[0]], [b[1], b[0]]];
    return { ok: false, coords, distanceKm: meters({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] }) / 1000, durationMin: 0, ascend: null };
}

// Recalcule un passage d'une variante et remet son résultat à jour.
async function updatePassage(variant, seg) {
    const session = cv;
    const run = session.runs[variant];
    // Calcul complet en cours : il reverra les points à son arrivée.
    if (run.status === 'pending' || !run.result) return;
    // « Éviter de repasser » : chaque passage évite les précédents → tout recalculer.
    if (session.avoid) { compute(variant); return; }
    const key = segKey(seg);
    const tok = session.tok[variant];
    run.busy++;
    render();
    let res = null;
    try {
        res = await routeOneSegment(session.features, seg, pointsBySeg(), {
            routing: routingFor(variant), base: session.engine.base, patient: session.engine.key !== 'local',
        }, anchorOverrides());
    } catch (e) {
        console.error('[itinéraire] passage', seg, e);
    }
    // Un calcul complet ou une autre liste de lieux a remis le compte à zéro.
    if (cv !== session || session.tok[variant] !== tok) return;
    run.busy = Math.max(0, run.busy - 1);
    // Ce passage a encore changé entre-temps.
    if (segKey(seg) !== key || !run.result || !res) { render(); return; }
    const segments = run.result.segments.slice();
    segments[seg] = res;
    setResult(variant, assembleRoute(segments));
    render();
}

// Numéro de chaque point dans l'ordre du parcours : passage après passage, et
// dans un passage, l'ordre où le tracé les rencontre (17/11/2026, demande de
// Stefan : on parle de « point 9 » en relisant un tracé ou une marche).
function pointNumbers() {
    const nums = new Map();
    let n = 0;
    const segs = [...new Set(cv.points.map(p => p.seg))].sort((a, b) => a - b);
    segs.forEach(seg => cv.points.filter(p => p.seg === seg).forEach(p => nums.set(p.id, ++n)));
    return nums;
}

function drawMarkers() {
    if (!cv || !cv.markers) return;
    cv.markers.clearLayers();
    const nums = pointNumbers();
    cv.points.forEach(p => {
        const n = nums.get(p.id);
        const m = L.marker([p.lat, p.lng], {
            draggable: true, zIndexOffset: 1300,
            icon: L.divIcon({ className: 'wp-marker', html: `<span class="wp-ring wp-ring--num">${n}</span>`, iconSize: [22, 22], iconAnchor: [11, 11] }),
            title: `Point ${n} · glisser pour ajuster · cliquer pour retirer`,
        });
        m.on('dragend', () => {
            const ll = m.getLatLng();
            p.lat = ll.lat; p.lng = ll.lng;
            pointsChanged([p.seg]);
        });
        m.on('click', () => removePoint(p.id)); // Leaflet annule le click après un glissé
        cv.markers.addLayer(m);
    });
}

// Mètres entre deux {lat, lng} (équirectangulaire, assez précis ici).
function meters(a, b) {
    const kx = 111320 * Math.cos(a.lat * Math.PI / 180);
    return Math.hypot((a.lng - b.lng) * kx, (a.lat - b.lat) * 110540);
}

// Poignées discrètes aux tournants de la variante choisie (passage-order.js),
// pas trop près d'un point déjà posé ; rien sur un passage resté en ligne droite.
function drawHandles() {
    if (!cv || !cv.handles) return;
    cv.handles.clearLayers();
    const segs = selectedSegments();
    if (!segs) return;
    segs.forEach((s, seg) => {
        if (!s || !s.ok) return;
        const pts = cv.points.filter(p => p.seg === seg);
        const hs = turningPoints(s.coords).filter(h => !pts.some(p => meters(p, h) < 40));
        hs.forEach(h => {
            const m = L.marker([h.lat, h.lng], {
                draggable: true, zIndexOffset: 1200, title: 'Glisser pour reprendre le tracé',
                icon: L.divIcon({ className: 'wp-handle', html: '<span class="wp-handle-dot"></span>', iconSize: [14, 14], iconAnchor: [7, 7] }),
            });
            m.on('dragend', () => pullFrom(seg, h, m.getLatLng()));
            cv.handles.addLayer(m);
        });
    });
}

// Reprend le tracé du passage `seg` : un point part de `anchor` (sur le tracé)
// et va en `to`. Lui seul est posé ; pour garder un endroit, on clique dessus.
function pullFrom(seg, anchor, to) {
    const coords = selectedSegments()?.[seg]?.coords;
    if (!coords) return;
    cv.points = pullPoint(cv.points, seg, coords, anchor, { id: newPointId(), lat: to.lat, lng: to.lng });
    pointsChanged([seg]);
}

// Appuyer sur le tracé choisi et tirer : un point suit la souris, posé au
// relâché (pullFrom). Sans mouvement, c'est un simple clic (poser / choisir).
function startLineDrag(variant, start) {
    if (!cv || variant !== cv.selected || cv.applying) return;
    const segs = selectedSegments();
    if (!segs) return;
    // La carte ne bouge pas pendant qu'on tire.
    map.dragging.disable();
    const startPt = map.latLngToContainerPoint(start);
    const ghost = L.marker(start, {
        interactive: false, zIndexOffset: 1400,
        icon: L.divIcon({ className: 'wp-marker', html: '<span class="wp-ring"></span>', iconSize: [18, 18], iconAnchor: [9, 9] }),
    });
    let moved = false;
    const onMove = (ev) => {
        if (!moved && ev.containerPoint.distanceTo(startPt) < 5) return;
        if (!moved) { moved = true; ghost.addTo(map); }
        ghost.setLatLng(ev.latlng);
    };
    const end = () => {
        map.off('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        map.dragging.enable();
        ghost.remove();
        if (cv) cv.dragCleanup = null;
    };
    const onUp = () => {
        end();
        if (!moved || !cv) return;
        cv.suppressClick = true;
        setTimeout(() => { if (cv) cv.suppressClick = false; }, 400);
        const seg = nearestPassage(segs, start);
        pullFrom(seg, { lat: start.lat, lng: start.lng }, ghost.getLatLng());
    };
    map.on('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    cv.dragCleanup = end;
}

function syncAddMode() {
    map.getContainer().classList.toggle('cv-placing', cv?.tool === 'point');
    // Un clic sur un lieu, ou la recherche, l'ajoute au circuit (cluster-fan.js).
    state.routeAddPlace = cv?.tool === 'place';
}

// --- Mesures d'un passage (17/11/2026) -------------------------------------
// Index des calques AFFICHÉS, refait seulement quand ils changent.
function calqueIndex() {
    const visible = referenceLayers().filter(l => l.visible);
    const sig = visible.map(l => l.id).join('|');
    if (!cv.calqueIndex || cv.calqueIndex.sig !== sig) {
        cv.calqueIndex = { sig, index: visible.length ? buildLineIndex(visible.map(l => l.latlngs)) : null, count: visible.length, name: visible[0]?.name || '' };
        cv.measures = new WeakMap(); // le suivi dépend des calques
    }
    return cv.calqueIndex;
}

// Rapport au vol d'oiseau et suivi des calques d'un passage, gardés tant que
// ses coordonnées ne changent pas (le rendu du panneau est fréquent).
function passageMeasure(segment) {
    const coords = segment && segment.ok ? segment.coords : null;
    if (!Array.isArray(coords) || coords.length < 2) return null;
    const ci = calqueIndex();
    let m = cv.measures.get(coords);
    if (!m) {
        m = { ratio: straightRatio(coords), follow: ci.index ? followShare(coords, ci.index) : null };
        cv.measures.set(coords, m);
    }
    return m;
}

// Morceaux de la variante choisie à plus de 30 m de tout calque affiché :
// surlignés sous le tracé, pour voir où le circuit quitte les chemins marchés.
function drawOffCalque() {
    if (!cv || !cv.offCalque) return;
    cv.offCalque.clearLayers();
    const segs = selectedSegments();
    if (!segs || !calqueIndex().index) return;
    segs.forEach(s => {
        const m = passageMeasure(s);
        (m?.follow?.off || []).forEach(run => {
            const line = L.polyline(run, { className: 'cv-off-calque', interactive: false, renderer: trackRenderer() });
            cv.offCalque.addLayer(line);
            line.bringToBack(); // sous les variantes, qui restent lisibles
        });
    });
}

function drawZone() {
    if (!cv || !cv.zone) return;
    cv.zone.clearLayers();
    const segs = selectedSegments();
    if (zoneVisible && segs) paintZoneWaysLoading(cv.zone, segs, () => drawZone());
}

// --- Calcul --------------------------------------------------------------
function routingFor(variant) {
    return normalizeRouting({ variant, force: cv.force, avoid: cv.avoid, weight: cv.weight });
}

// Toutes les variantes déjà demandées ; Rues attend qu'on la choisisse.
function computeAll() {
    if (!cv.engine) return; // moteur pas encore trouvé : l'ouverture s'en charge
    VARIANTS.filter(v => cv.runs[v].status !== 'idle').forEach(v => compute(v));
}

async function compute(variant) {
    const session = cv;
    const run = session.runs[variant];
    const tok = ++session.tok[variant];
    // Le calcul d'avant ne sert plus : sa demande s'arrête, brouter.de refuse les rafales.
    run.abort?.abort();
    const { signal } = run.abort = new AbortController();
    // Un recalcul garde l'ancien résultat affiché, atténué ; un premier calcul attend.
    run.status = run.result ? 'refreshing' : 'pending';
    run.progress = null;
    run.error = null;
    run.stale = false;
    run.busy = 0;
    render();
    const live = () => cv === session && session.tok[variant] === tok;
    // Points au départ du calcul : un passage changé pendant le calcul est repris après.
    const keys = session.features.slice(1).map((_, seg) => segKey(seg));
    let result;
    try {
        result = await routeFor(session.features, pointsBySeg(), {
            routing: routingFor(variant),
            base: session.engine.base,
            signal,
            anchorOverrides: anchorOverrides(),
            onProgress: (done, total) => {
                if (!live()) return;
                run.progress = { done, total };
                render();
            },
        });
    } catch (e) {
        if (!live()) return;
        fail(run, e && e.message);
        render();
        return;
    }
    if (!live()) return;
    // Aucun passage routé : la variante est en échec (serveur muet, débit limité…).
    if (result.segments.every(s => !s.ok)) {
        fail(run, (result.segments.find(s => s.error) || {}).error);
    } else {
        run.status = 'ready';
        setResult(variant, result);
        if (!session.fitted) fitTo(result.realTrack);
        const late = keys.map((_, seg) => seg).filter(seg => segKey(seg) !== keys[seg]);
        if (late.length) updatePassages(variant, late);
    }
    // La variante sélectionnée a échoué alors qu'une autre tient : on y passe, de
    // préférence une à jour des derniers points.
    if (run.status === 'failed' && session.selected === variant) {
        const others = VARIANTS.filter(v => v !== variant && !['failed', 'idle'].includes(session.runs[v].status));
        const other = others.find(v => !session.runs[v].stale) || others[0];
        if (other) { useVariant(other); return; }
    }
    restyleLines();
    render();
}

function setResult(variant, result) {
    const run = cv.runs[variant];
    run.result = result;
    run.old = false;
    run.stats = statsOf(result);
    // Un passage en ligne droite ne dit rien des voies : pas de comparaison.
    run.retraced = variant === cv.saved?.routing.variant && !run.stats.failCount
        && tracksDiffer(cv.saved.realTrack, result.realTrack);
    drawLine(variant);
    restyleLines();
    if (variant === cv.selected) { drawZone(); drawHandles(); drawOffCalque(); }
}

function fail(run, message) {
    run.status = 'failed';
    run.result = null;
    run.stats = null;
    run.stale = false;
    run.old = false;
    run.retraced = false;
    run.error = message || "BRouter n'a pas pu calculer l'itinéraire.";
    if (cv) VARIANTS.forEach(v => { if (cv.runs[v] === run) removeLine(v); });
}

function statsOf(result) {
    return {
        distM: (result.distanceKm || 0) * 1000,
        ascend: Number.isFinite(result.ascend) ? result.ascend : null,
        repassM: repassedMeters(result.realTrack),
        ways: result.ways,
        failCount: (result.failedSegments || []).length,
    };
}

// Tant que le panneau calcule avec brouter.de, BRouter de ce PC est cherché :
// Stefan l'oublie parfois, et devait rafraîchir Heripia après l'avoir lancé
// (23/12/2026). Trouvé, les variantes sont recalculées sur lui ; les points
// et les drapeaux restent. Admin seulement (cf. resolveEngine).
function watchEngine() {
    if (!state.isAdmin) return;
    const session = cv;
    let probing = false;
    session.engineTimer = setInterval(async () => {
        if (probing || session.engine.key === 'local' || session.applying || document.hidden) return;
        probing = true;
        const engine = await resolveEngine();
        probing = false;
        if (cv === session && !session.applying && engine.key !== session.engine.key) switchEngine(engine);
    }, ENGINE_WATCH_MS);
}

function switchEngine(engine) {
    cv.engine = engine;
    renderEngine();
    computeAll();
}

// Réessayer une variante en échec. Si le moteur a changé entre-temps (BRouter de
// ce PC relancé ou arrêté), toutes sont recalculées sur le nouveau.
async function retry(variant) {
    const session = cv;
    const engine = await resolveEngine({ local: state.isAdmin });
    if (cv !== session) return;
    if (engine.key !== session.engine.key) {
        switchEngine(engine);
    } else {
        compute(variant);
    }
}

// --- Carte ---------------------------------------------------------------
function drawLine(variant) {
    removeLine(variant);
    const run = cv.runs[variant];
    if (!run.result || !Array.isArray(run.result.realTrack) || run.result.realTrack.length < 2) return;
    const ll = run.result.realTrack;
    const halo = L.polyline(ll, { className: 'cv-route-halo', interactive: false, renderer: trackRenderer() });
    const line = L.polyline(ll, { className: `cv-route-line cv-route-line--${variant}`, renderer: trackRenderer() });
    // En mode « Poser un point », un clic sur une ligne pose un point (le clic
    // remonte à la carte) ; sinon il choisit la variante.
    line.on('click', () => { if (cv.tool !== 'point') select(variant); });
    line.on('mouseover', () => setHover(variant));
    line.on('mouseout', () => setHover(null));
    const group = L.layerGroup([halo, line]).addTo(map);
    // Tirer le tracé : on prend l'appui dès le « pointerdown » sur la ligne,
    // avant que Leaflet ne commence à faire glisser la carte (il écoute ce même
    // événement sur la carte).
    line.getElement()?.addEventListener('pointerdown', (ev) => {
        if (ev.pointerType !== 'mouse' || ev.button !== 0 || !cv || variant !== cv.selected) return;
        ev.stopPropagation();
        startLineDrag(variant, map.mouseEventToLatLng(ev));
    });
    cv.lines[variant] = { group, halo, line };
}

function removeLine(variant) {
    const l = cv && cv.lines[variant];
    if (l) { l.group.remove(); cv.lines[variant] = null; }
}

// Sélectionnée (ou survolée) : dessus et pleine ; les autres : dessous, plus fines.
function restyleLines() {
    if (!cv) return;
    const strong = cv.lines[cv.hover] ? cv.hover : cv.selected;
    const order = VARIANTS.filter(v => v !== strong).concat(strong);
    order.forEach(v => {
        const l = cv.lines[v];
        if (!l) return;
        const on = v === strong;
        [l.halo, l.line].forEach(p => p.getElement()?.classList.toggle('is-strong', on));
        l.halo.bringToFront();
        l.line.bringToFront();
    });
}

function fitTo(track) {
    cv.fitted = true;
    try {
        map.fitBounds(L.latLngBounds(track), {
            paddingTopLeft: [cv.panel.offsetWidth + 40, 40],
            paddingBottomRight: [40, 40],
        });
    } catch (e) { /* tracé dégénéré : on laisse la vue */ }
}

// --- Panneau -------------------------------------------------------------
function buildPanel() {
    const el = document.createElement('section');
    el.className = 'cv-panel';
    el.setAttribute('aria-labelledby', 'cv-title');
    el.innerHTML = `
        <div class="cv-head">
            <div class="cv-head-ico"><i data-lucide="route"></i></div>
            <div class="cv-head-txt">
                <h3 id="cv-title">Itinéraire</h3>
                <p class="cv-head-sub"></p>
            </div>
            <button class="cv-icon-btn" type="button" data-act="cancel" aria-label="Fermer"><i data-lucide="x"></i></button>
        </div>
        <div class="cv-body">
            <p class="cv-saved" hidden></p>
            <p class="cv-slow cv-retraced" hidden><i data-lucide="route"></i><span>Les voies ont changé depuis l'enregistrement : le nouveau calcul ne passe plus tout à fait au même endroit. Enregistrez pour le garder.</span></p>
            <p class="cv-slow cv-ascend-off" hidden><i data-lucide="route"></i><span>Le dénivelé enregistré manque ou ne correspond pas à ce tracé. Enregistrez pour le corriger.</span></p>
            <div class="cv-cards" role="radiogroup" aria-label="Variantes d'itinéraire"></div>
            <p class="cv-legend" hidden>Écarts avec Direct : <span class="cv-delta cv-delta--mieux">mieux</span><span class="cv-delta cv-delta--moins">moins bien</span></p>
            <p class="cv-slow cv-slow--other" hidden><i data-lucide="clock"></i><span>BRouter de ce PC ne répond pas : chaque point ne recalcule que la variante choisie. Les écarts reviennent quand vous recalculez Direct.</span></p>
            <div class="pp">
                <div class="pp-head"><span class="pp-ring" aria-hidden="true"></span>Points de passage<span class="pp-count"></span></div>
                <div class="pp-body">
                    <div class="pp-tools">
                        <button class="pp-tool" type="button" data-act="add" aria-pressed="true"><i data-lucide="crosshair"></i>Poser un point</button>
                        <button class="pp-tool" type="button" data-act="place" aria-pressed="false"><i data-lucide="map-pin-plus"></i>Ajouter un lieu</button>
                        ${state.isAdmin ? '<button class="pp-tool" type="button" data-act="ways" aria-pressed="true"><i data-lucide="route"></i>Voies</button>' : ''}
                        <button class="pp-tool" type="button" data-act="layer" title="Ajouter un calque de référence (GPX guide)"><i data-lucide="layers"></i>Calque</button>
                    </div>
                    <p class="pp-hint"></p>
                    <ul class="pp-list"></ul>
                </div>
            </div>
            <div class="cv-adjust">
                <button class="cv-adjust-head" type="button" data-act="adjust" aria-expanded="false" aria-controls="cv-adjust-body">
                    <i data-lucide="settings-2"></i>Ajuster<span class="cv-sum"></span><i class="cv-chev" data-lucide="chevron-down"></i>
                </button>
                <div class="cv-adjust-body" id="cv-adjust-body" hidden>
                    <div class="cv-row">
                        <div class="cv-row-top">
                            <label class="cv-row-l" for="cv-force">Force de Chemins</label>
                            <output class="cv-range-val" for="cv-force"></output>
                        </div>
                        <div class="cv-range">
                            <input id="cv-force" type="range" min="0" max="${FORCE_MAX}" step="0.1">
                            <div class="cv-range-ticks" aria-hidden="true">
                                <span class="t0">0<small>sans effet</small></span>
                                <span class="t1">1<small>par défaut</small></span>
                                <span class="t2">2</span>
                                <span class="t3">3<small>très fort</small></span>
                            </div>
                        </div>
                    </div>
                    <div class="cv-row cv-row--sep">
                        <div class="cv-row-top">
                            <label class="cv-row-l" for="cv-avoid">Éviter de repasser</label>
                            <span class="cv-switch"><input id="cv-avoid" type="checkbox" role="switch"><span aria-hidden="true"></span></span>
                        </div>
                        <p class="cv-row-hint">Ne pas revenir par la même voie quand une autre existe. Vaut pour toutes les variantes.</p>
                        <p class="cv-slow cv-slow--avoid" hidden><i data-lucide="clock"></i><span>Plus lent avec brouter.de : chaque passage est demandé à part.</span></p>
                    </div>
                    <div class="cv-row cv-row--weight">
                        <div class="cv-row-top"><span class="cv-row-l" id="cv-weight-l">Poids</span></div>
                        <div class="cv-seg-ctl" role="radiogroup" aria-labelledby="cv-weight-l">
                            ${AVOID_WEIGHTS.map((w, i) => `<button type="button" role="radio" data-act="weight" data-w="${w}">${['Léger', 'Net', 'Fort'][i]}<small>${w}</small></button>`).join('')}
                        </div>
                        <p class="cv-row-hint">Fort : quitte à faire de gros détours. S'il n'y a pas d'autre voie, le tracé repasse quand même.</p>
                    </div>
                    <p class="cv-row-hint">La force recalcule Chemins ; « éviter de repasser » et son poids recalculent toutes les variantes affichées.</p>
                </div>
            </div>
            <p class="cv-engine"></p>
        </div>
        <div class="cv-foot">
            <button class="fb-btn" type="button" data-act="cancel"></button>
            <button class="fb-btn fb-cta" type="button" data-act="apply"></button>
        </div>`;
    cv.panel = el;
    const container = map.getContainer();
    container.appendChild(el);
    container.classList.add('is-comparing');
    // Le panneau vit dans la carte : ni glisser la carte, ni zoomer, ni poser
    // un point, depuis lui.
    L.DomEvent.disableClickPropagation(el);
    L.DomEvent.disableScrollPropagation(el);

    el.addEventListener('click', onPanelClick);
    el.addEventListener('change', onPanelChange);
    el.addEventListener('input', onPanelInput);
    el.addEventListener('mouseover', onPanelHover);
    el.addEventListener('mouseleave', () => setHover(null));
    cv.keyHandler = (e) => { if (e.key === 'Escape' && !e.defaultPrevented) requestClose(); };
    document.addEventListener('keydown', cv.keyHandler);

    const range = el.querySelector('#cv-force');
    range.value = String(cv.force);
    renderSaved();
    syncAdjust();
    createIcons({ icons: appIcons, root: el });
    render();
}

function teardown() {
    if (!cv) return;
    clearInterval(cv.engineTimer);
    VARIANTS.forEach(v => cv.runs[v].abort?.abort());
    VARIANTS.forEach(removeLine);
    map?.off('click', onMapClick);
    if (cv.dragCleanup) cv.dragCleanup();
    cv.handles?.remove();
    cv.markers?.remove();
    cv.zone?.remove();
    cv.offCalque?.remove();
    document.removeEventListener('keydown', cv.keyHandler);
    cv.panel?.remove();
    map?.getContainer().classList.remove('is-comparing', 'cv-placing');
    cv = null;
    state.routePanelOpen = false;
    state.routeAddPlace = false;
    eventBus.emit('route-panel:toggled');
}

function onPanelClick(e) {
    // Le rendu remplace souvent l'élément cliqué (× d'un passage, carte de
    // variante) : Leaflet ne reconnaît plus alors que le clic vient du panneau
    // et le prendrait pour un clic sur la carte — un point serait posé.
    e.stopPropagation();
    const target = e.target.closest('[data-act]');
    const act = target?.dataset.act;
    if (act === 'cancel') { requestClose(); return; }
    if (act === 'apply') { apply(); return; }
    if (act === 'retry') { retry(target.closest('[data-variant]').dataset.variant); return; }
    if (act === 'recompute') { e.preventDefault(); compute(target.closest('[data-variant]').dataset.variant); return; }
    if (act === 'add' || act === 'place') {
        const tool = act === 'add' ? 'point' : 'place';
        cv.tool = cv.tool === tool ? null : tool;
        syncAddMode();
        render();
        return;
    }
    if (act === 'ways') { zoneVisible = !zoneVisible; drawZone(); render(); return; }
    // « Calque » ajoute un GPX guide ; afficher / masquer / retirer chaque calque
    // se fait dans le panneau Circuit, à droite (puces des calques).
    if (act === 'layer') { importReferenceGpx(() => window.dispatchEvent(new CustomEvent('reference-layers:changed'))); return; }
    if (act === 'target') {
        const seg = Number(target.dataset.seg);
        cv.target = cv.target === seg ? null : seg;
        if (cv.target !== null) cv.tool = 'point';
        syncAddMode();
        render();
        return;
    }
    if (act === 'clear-seg') { clearPassage(Number(target.dataset.seg)); return; }
    if (act === 'weight') {
        const w = Number(target.dataset.w);
        if (!cv.avoid || w === cv.weight) return;
        cv.weight = w;
        syncAdjust();
        computeAll();
        return;
    }
    if (act === 'adjust') {
        cv.adjustOpen = !cv.adjustOpen;
        const btn = cv.panel.querySelector('.cv-adjust-head');
        btn.setAttribute('aria-expanded', String(cv.adjustOpen));
        cv.panel.querySelector('.cv-adjust').classList.toggle('is-open', cv.adjustOpen);
        cv.panel.querySelector('#cv-adjust-body').hidden = !cv.adjustOpen;
    }
}

function onPanelChange(e) {
    if (e.target.name === 'cv-variant') { select(e.target.value); return; }
    if (e.target.id === 'cv-force') {
        const f = normalizeRouting({ variant: 'chemins', force: e.target.value }).force;
        if (f === cv.force) return;
        cv.force = f;
        syncAdjust();
        compute('chemins');
        return;
    }
    if (e.target.id === 'cv-avoid') {
        cv.avoid = e.target.checked;
        syncAdjust();
        computeAll();
    }
}

// Pendant le glissé : la valeur et la piste suivent, sans recalcul.
function onPanelInput(e) {
    if (e.target.id !== 'cv-force') return;
    syncAdjust(Number(e.target.value));
}

function onPanelHover(e) {
    const card = e.target.closest('.cv-card[data-variant]');
    setHover(card && cv.runs[card.dataset.variant].status !== 'failed' ? card.dataset.variant : null);
}

function setHover(variant) {
    if (!cv || cv.hover === variant) return;
    cv.hover = variant;
    cv.panel.querySelectorAll('.cv-card[data-variant]').forEach(c => c.classList.toggle('is-hover', c.dataset.variant === variant));
    restyleLines();
}

function select(variant) {
    if (!cv || cv.runs[variant].status === 'failed' || cv.selected === variant) return;
    useVariant(variant);
}

function useVariant(variant) {
    cv.selected = variant;
    const run = cv.runs[variant];
    // Jamais calculée (Rues), ou pas à jour de vos derniers points : on la calcule en
    // la choisissant. Moteur pas encore trouvé : l'ouverture la calculera avec les autres.
    if (run.status === 'idle') run.status = 'pending';
    if (cv.engine && (run.stale || (run.status === 'pending' && !cv.tok[variant]))) compute(variant);
    restyleLines();
    drawZone();
    drawHandles();
    drawOffCalque();
    render();
}

// Contrôles d'« Ajuster » et son résumé : force (valeur et partie remplie de la
// piste), interrupteur, poids (grisé s'il n'y a rien à éviter), note brouter.de.
function syncAdjust(liveForce) {
    const f = Number.isFinite(liveForce) ? liveForce : cv.force;
    const p = cv.panel;
    p.querySelector('#cv-force').style.setProperty('--pct', `${(f / FORCE_MAX) * 100}%`);
    p.querySelector('.cv-range-val').textContent = fmtForce(f);
    p.querySelector('.cv-sum').textContent = `force ${fmtForce(cv.force)} · ${cv.avoid ? 'éviter de repasser' : 'repasser permis'}`;
    p.querySelector('#cv-avoid').checked = cv.avoid;
    p.querySelector('.cv-switch').classList.toggle('is-on', cv.avoid);
    p.querySelector('.cv-row--weight').classList.toggle('is-off', !cv.avoid);
    p.querySelectorAll('[data-act="weight"]').forEach(b => {
        const on = Number(b.dataset.w) === cv.weight;
        b.classList.toggle('is-on', on);
        b.setAttribute('aria-checked', String(on));
        b.disabled = !cv.avoid;
    });
    p.querySelector('.cv-slow--avoid').hidden = !(cv.avoid && cv.engine && cv.engine.key !== 'local');
}

function renderEngine() {
    const p = cv.panel.querySelector('.cv-engine');
    p.innerHTML = cv.engine.key === 'local'
        ? '<i data-lucide="monitor"></i><span>Calculé par <b>BRouter de ce PC</b></span>'
        // « BRouter de ce PC indisponible » : seulement pour l'admin, le seul à
        // pouvoir en avoir un (les users ne le cherchent pas, cf. resolveEngine).
        : `<i data-lucide="globe"></i><span>Calculé par <b>brouter.de</b>${state.isAdmin ? ' · BRouter de ce PC indisponible, repris dès son lancement' : ''}</span>`;
    createIcons({ icons: appIcons, root: p });
    syncAdjust(); // la note « plus lent avec brouter.de » dépend du moteur
}

function render() {
    if (!cv || !cv.panel) return;
    const p = cv.panel;
    const n = cv.features.length;
    const nPts = cv.points.length;
    p.querySelector('.cv-head-sub').textContent =
        `${n} lieux · ${plural(n - 1, 'passage', 'passages')}${nPts ? ` · ${plural(nPts, 'point', 'points')} de passage` : ''}`;

    const cards = p.querySelector('.cv-cards');
    // Le rendu remplace les cartes : on rend le focus clavier au radio sélectionné.
    const hadFocus = cards.contains(document.activeElement);
    cards.innerHTML = VARIANTS.map(cardHtml).join('');
    if (hadFocus) cards.querySelector('input[name="cv-variant"]:checked')?.focus();
    createIcons({ icons: appIcons, root: cards });
    // Largeurs de la barre posées par le CSSOM (la CSP refuse les attributs style).
    cards.querySelectorAll('.cv-seg[data-w]').forEach(s => { s.style.width = `${s.dataset.w}%`; });

    const showDeltas = cv.selected === 'chemins' && cv.runs.direct.stats && !cv.runs.direct.stale && cv.runs.chemins.stats;
    p.querySelector('.cv-legend').hidden = !showDeltas;
    p.querySelector('.cv-slow--other').hidden = !VARIANTS.some(v => v !== cv.selected && cv.runs[v].stale);

    renderPoints();

    const changed = hasChanges();
    p.querySelector('.cv-retraced').hidden = hasEdits() || !retraced();
    p.querySelector('.cv-ascend-off').hidden = hasEdits() || retraced() || !ascendOff();
    p.querySelector('.cv-foot [data-act="cancel"]').textContent = changed ? 'Annuler' : 'Fermer';
    const btn = p.querySelector('[data-act="apply"]');
    const sel = cv.runs[cv.selected];
    const label = ROUTING_VARIANTS[cv.selected].label;
    if (cv.applying) {
        btn.disabled = true;
        btn.textContent = 'Enregistrement…';
    } else if (!changed) {
        btn.disabled = true;
        btn.innerHTML = '<i data-lucide="check"></i><span>Rien à enregistrer</span>';
        createIcons({ icons: appIcons, root: btn });
    } else if (sel.status === 'ready' && !sel.busy && !sel.stale) {
        btn.disabled = false;
        btn.innerHTML = `<i data-lucide="check"></i><span>Enregistrer avec ${label}</span>`;
        createIcons({ icons: appIcons, root: btn });
    } else {
        btn.disabled = true;
        btn.textContent = sel.status === 'failed' ? `Enregistrer avec ${label}` : `${label} se calcule…`;
    }
}

// Ligne « Enregistré : » (rouvert sur un circuit tracé) : variante, réglages,
// points et distance du tracé enregistré.
function renderSaved() {
    const el = cv.panel.querySelector('.cv-saved');
    const s = cv.saved;
    el.hidden = !s;
    if (!s) return;
    const r = s.routing;
    const dot = '<span class="cv-saved-dot" aria-hidden="true"></span>';
    const parts = [`<b>${ROUTING_VARIANTS[r.variant].label}</b>`];
    if (r.variant === 'chemins') parts.push(`force ${fmtForce(r.force)}`);
    if (r.avoid) parts.push('éviter de repasser');
    const n = cv.points.length;
    parts.push(n ? plural(n, 'point', 'points') : 'aucun point');
    if (s.distanceKm > 0) parts.push(`${s.distanceKm.toFixed(1).replace('.', ',')} km`);
    el.innerHTML = `<i data-lucide="save"></i><span>Enregistré :</span>${parts.join(dot)}`;
    createIcons({ icons: appIcons, root: el });
}

function renderPoints() {
    const p = cv.panel;
    const nPts = cv.points.length;
    p.querySelector('.pp-count').textContent = nPts ? plural(nPts, 'point', 'points') : 'aucun';
    const tool = (act, on) => {
        const b = p.querySelector(`[data-act="${act}"]`);
        if (!b) return; // « Voies » : admin seulement
        b.classList.toggle('is-active', on);
        b.setAttribute('aria-pressed', String(on));
    };
    tool('add', cv.tool === 'point');
    tool('place', cv.tool === 'place');
    p.querySelector('.pp-hint').textContent = cv.tool === 'point' && cv.target !== null
        ? HINTS.target(cv.target) : HINTS[cv.tool] || HINTS.point;
    tool('ways', zoneVisible);
    // Numéros des points de chaque passage (ceux de la carte).
    const nums = pointNumbers();
    const bySeg = {};
    cv.points.forEach(pt => { (bySeg[pt.seg] = bySeg[pt.seg] || []).push(nums.get(pt.id)); });
    const segs = selectedSegments() || [];
    const ci = calqueIndex();
    const calqueLabel = ci.count > 1 ? 'les calques' : `« ${esc(ci.name)} »`;
    const list = p.querySelector('.pp-list');
    // Le rendu remplace les lignes : le focus clavier revient sur la même.
    const focused = list.contains(document.activeElement) ? document.activeElement.dataset.seg : null;
    list.innerHTML = cv.features.slice(1).map((_, seg) => {
        const ns = (bySeg[seg] || []).sort((a, b) => a - b);
        const c = ns.length;
        const ends = `<span class="pp-num">${seg + 1}</span><span class="pp-arrow" aria-hidden="true">→</span><span class="pp-num">${seg + 2}</span>`;
        const which = c === 1 ? `point ${ns[0]}` : `points ${ns[0]} à ${ns[c - 1]}`;
        // Longueur et rapport au vol d'oiseau de la variante choisie ; suivi
        // des calques affichés (17/11/2026).
        const m = passageMeasure(segs[seg]);
        let meta = '';
        if (m) {
            const km = (m.ratio.lengthM / 1000).toFixed(1).replace('.', ',');
            const r = m.ratio.ratio;
            const ratio = r == null ? '' : `<span class="pp-ratio${m.ratio.forced ? ' is-forced' : ''}" title="Longueur ÷ vol d'oiseau entre les deux lieux${m.ratio.forced ? ` : au-delà de ×${String(FORCED_RATIO).replace('.', ',')} avec un long détour, le passage est forcé` : ''}">×${r.toFixed(1).replace('.', ',')}</span>`;
            meta = `<span class="pp-meta">${km} km${ratio}</span>`;
        }
        const on = cv.target === seg;
        const pick = `<button class="pp-target" type="button" data-act="target" data-seg="${seg}" aria-pressed="${on}" aria-label="Poser les points entre les étapes ${seg + 1} et ${seg + 2}" title="${on ? 'Revenir au passage le plus proche' : 'Poser les points sur ce passage'}">${ends}${meta}</button>`;
        const follow = m && m.follow
            ? `<span class="pp-follow" title="Part du passage à moins de 30 m d'un calque affiché ; le reste est surligné sur la carte">Suit ${calqueLabel} à ${Math.round(m.follow.share * 100)} %</span>`
            : '';
        return c
            ? `<li>${pick}<span class="pp-pts">${which}</span><button class="pp-x" type="button" data-act="clear-seg" data-seg="${seg}" aria-label="Retirer les points du passage ${seg + 1} → ${seg + 2}"><i data-lucide="x"></i></button>${follow}</li>`
            : `<li>${pick}<span class="pp-pts is-none">aucun</span>${follow}</li>`;
    }).join('');
    if (focused !== null) list.querySelector(`.pp-target[data-seg="${focused}"]`)?.focus();
    createIcons({ icons: appIcons, root: list });
}

function cardHtml(variant) {
    const run = cv.runs[variant];
    const selected = cv.selected === variant;
    const label = ROUTING_VARIANTS[variant].label;
    const tag = variant === 'chemins' ? `<span class="cv-tag">force ${fmtForce(cv.force)}</span>`
        : variant === 'rues' ? '<span class="cv-tag">moins de chemins</span>' : '';

    if (run.status === 'failed') {
        const top = `<div class="cv-card-top"><span class="cv-radio"></span><span class="cv-sw cv-sw--${variant}"></span><span class="cv-name">${label}</span><span class="cv-tag">non calculée</span></div>`;
        return `<div class="cv-card is-failed" data-variant="${variant}">
            ${top}
            <div class="cv-fail"><i data-lucide="alert-triangle"></i><p>${esc(run.error)}<small>${esc(failHint(run.error))}</small></p></div>
            <button class="cv-retry" type="button" data-act="retry"><i data-lucide="rotate-cw"></i>Réessayer</button>
        </div>`;
    }
    const updating = run.status === 'refreshing' || run.busy > 0;
    const cls = ['cv-card', 'is-compact', selected ? 'is-selected' : '', cv.hover === variant ? 'is-hover' : '',
        run.status === 'pending' ? 'is-pending' : '', updating ? 'is-refreshing' : ''].filter(Boolean).join(' ');
    const radio = `<input type="radio" name="cv-variant" value="${variant}"${selected ? ' checked' : ''}>`;
    const spin = '<span class="cv-updating"><span class="cv-spin"></span>Mise à jour…</span>';

    if (run.status === 'idle') {
        return `<label class="${cls}" data-variant="${variant}">${radio}<div class="cv-card-top"><span class="cv-radio"></span><span class="cv-sw cv-sw--${variant}"></span><span class="cv-name">${label}</span><span class="cv-mini">moins de chemins · à calculer</span></div></label>`;
    }
    if (run.status === 'pending') {
        const prog = run.progress ? ` · passage ${run.progress.done} sur ${run.progress.total}` : '…';
        const top = `<div class="cv-card-top"><span class="cv-radio"></span><span class="cv-sw cv-sw--${variant}"></span><span class="cv-name">${label}</span>${tag}</div>`;
        return `<label class="${cls}" data-variant="${variant}">${radio}${top}
            <div class="cv-wait"><span class="cv-spin"></span>Calcul en cours${prog}</div>
            <div class="cv-skel"></div>
        </label>`;
    }

    const s = run.stats;
    const ways = s.ways || {};
    const nc = ways['non-classe'] || 0;
    const showNc = nc >= NON_CLASSE_MIN_M;
    const barKeys = showNc ? [...WAY_KEYS, 'non-classe'] : WAY_KEYS;
    const barTotal = barKeys.reduce((t, k) => t + (ways[k] || 0), 0) || 1;
    const bar = `<div class="cv-bar" aria-hidden="true">${barKeys.filter(k => ways[k] > 0)
        .map(k => `<span class="cv-seg cv-seg--${k}" data-w="${((ways[k] / barTotal) * 100).toFixed(2)}"></span>`).join('')}</div>`;

    // Variante non choisie : une ligne (distance, D+) et sa barre (décision de
    // Stefan, 13/11/2026) ; « Pas à jour » quand elle attend un recalcul.
    if (!selected) {
        const mini = run.stale
            ? '<span class="cv-mini is-stale">avant vos derniers changements</span>'
            : updating ? spin
                : `<span class="cv-mini"><b>${kmNum(s.distM)}</b> km · D+ ${s.ascend == null ? '–' : s.ascend} m</span>`;
        const warn = !run.stale && !updating ? warnHtml(s.failCount) : '';
        const top = `<div class="cv-card-top"><span class="cv-radio"></span><span class="cv-sw cv-sw--${variant}"></span><span class="cv-name">${label}</span>${mini}</div>`;
        const stale = run.stale
            ? `<div class="cv-stale"><span>Pas à jour</span><button class="cv-retry" type="button" data-act="recompute"><i data-lucide="refresh-cw"></i>Recalculer ${label}</button></div>`
            : bar;
        return `<label class="${cls}" data-variant="${variant}">${radio}${top}${stale}${warn}</label>`;
    }

    const top = `<div class="cv-card-top"><span class="cv-radio"></span><span class="cv-sw cv-sw--${variant}"></span><span class="cv-name">${label}</span>${updating ? spin : tag}</div>`;
    // Écarts : Chemins seulement, et seulement si Direct est là, à jour, pour comparer.
    const ref = variant === 'chemins' && cv.runs.direct.stats && !cv.runs.direct.stale && !updating ? cv.runs.direct.stats : null;
    const delta = (value, refValue, better, threshold, fmt) => {
        if (!ref || !Number.isFinite(value) || !Number.isFinite(refValue)) return '';
        const d = compareToDirect(value, refValue, better, threshold);
        if (d.kind === 'egal') return '<span class="cv-delta cv-delta--egal">=</span>';
        return `<span class="cv-delta cv-delta--${d.kind}">${fmt(d.diff)}</span>`;
    };
    const kmDelta = (m) => formatKmDelta(m);
    const mDelta = (m) => (m < 0 ? '−' : '+') + Math.abs(Math.round(m));

    const stat = (l, v, unit, d) => `<div><div class="cv-stat-l">${l}</div><div class="cv-stat-v">${v} <small>${unit}</small>${d}</div></div>`;
    const stats = `<div class="cv-stats">
        ${stat('Distance', kmNum(s.distM), 'km', delta(s.distM, ref?.distM, 'less', KM_THRESHOLD_M, kmDelta))}
        ${stat('D+', s.ascend == null ? '–' : s.ascend, 'm', delta(s.ascend, ref?.ascend, 'less', ASCEND_THRESHOLD_M, mDelta))}
        ${stat('Repassé', kmNum(s.repassM), 'km', delta(s.repassM, ref?.repassM, 'less', KM_THRESHOLD_M, kmDelta))}
    </div>`;
    const cols = `<div class="cv-ways">${WAY_KEYS.map(k => `<div>
        <div class="cv-way-l"><span class="trace-way-sw trace-way-sw--${k}"></span>${wayLabel(k)}</div>
        <div class="cv-way-v">${formatKm(ways[k] || 0)}${delta(ways[k] || 0, ref?.ways?.[k] ?? NaN, WAY_BETTER[k], KM_THRESHOLD_M, kmDelta)}</div>
    </div>`).join('')}</div>`;
    const ncLine = showNc ? `<p class="cv-way-nc"><span class="trace-way-sw trace-way-sw--non-classe"></span>Non classé <b>${formatKm(nc)}</b></p>` : '';
    return `<label class="${cls}" data-variant="${variant}">${radio}${top}${stats}${bar}${cols}${ncLine}${warnHtml(s.failCount)}</label>`;
}

const warnHtml = (n) => (n > 0
    ? `<p class="cv-warn"><i data-lucide="alert-triangle"></i>${n > 1 ? `${n} passages` : '1 passage'} en ligne droite</p>` : '');

// Deuxième ligne du message d'échec : ce que l'auteur peut faire.
function failHint(message) {
    if (/ce PC/.test(message || '')) return "Vérifiez qu'il est lancé, puis réessayez.";
    if (/limite/.test(message || '')) return 'Réessayez dans quelques minutes.';
    return 'Réessayez dans un instant.';
}

async function apply() {
    if (!cv || cv.applying) return;
    const run = cv.runs[cv.selected];
    if (run.status !== 'ready' || run.busy || run.stale) return;
    cv.applying = true;
    render();
    const choice = {
        routing: routingFor(cv.selected), engine: cv.engine, result: run.result,
        points: cv.points.map(({ seg, lat, lng }) => ({ seg, lat, lng })),
    };
    const { onApply } = cv;
    // Les lignes de comparaison partent avant que le tracé retenu soit redessiné
    // avec ses types de voie.
    teardown();
    await onApply(choice);
}
