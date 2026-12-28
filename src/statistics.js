import { state, getActiveDestinationName } from './state.js';
import { getRealDistance, getOrthodromicDistance, isCandidate, getDerivedZone, escapeHtml } from './utils.js';
import { getPoiId } from './data.js';
import { isShownToUser } from './poi-visibility.js';
import { communeOfZone } from './zones.js';
import { openHwModal } from './modal.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { renderMedal, ensureMedalDefs, medalDefsMarkup } from './carnet-medal.js';
import explorerCardCssUrl from '../style/explorer-card.css?url';

// --- MON CARNET DE VOYAGE : LES RANGS (refonte du 19/12/2026) ---
// Décisions dans « Mon Carnet de Voyage - note de conception.md » (Documentation).
// - Tout se compte PAR DESTINATION (les circuits et les lieux chargés sont ceux
//   de la destination ouverte).
// - Plus de pourcentage de km ni de rang global : chaque circuit publié faisait
//   baisser le rang de tout le monde. Deux rangs sur des PALIERS FIXES, les
//   mêmes pour toutes les destinations.
// - Le rang se recalcule à chaque ouverture, sans mémoire du meilleur rang :
//   il peut baisser (circuit décoché, fiche supprimée), c'est voulu.

// Rang de marcheur : km des circuits marqués « faits ». Le premier rang
// s'obtient au premier circuit fait, quelle que soit sa longueur (min: 0).
export const WALKER_RANKS = [
    { min: 0, key: 'colibri', title: 'Colibri', the: 'le ', phrase: 'Le plus petit, mais déjà en route.' },
    { min: 10, key: 'herisson', title: 'Hérisson', the: 'le ', phrase: 'Pas après pas, sans te presser.' },
    { min: 20, key: 'renard', title: 'Renard', the: 'le ', phrase: 'Tu connais déjà les bons raccourcis.' },
    { min: 35, key: 'lynx', title: 'Lynx', the: 'le ', phrase: "Rien n'échappe à ton regard." },
    { min: 50, key: 'chamois', title: 'Chamois', the: 'le ', phrase: 'Les montées ne te font plus peur.' },
    { min: 75, key: 'loup', title: 'Loup', the: 'le ', phrase: 'Tu marches loin et tu tiens la distance.' },
    { min: 100, key: 'cerf', title: 'Grand Cerf', the: 'le ', phrase: 'Cent kilomètres : la forêt te salue.' },
    { min: 150, key: 'ours', title: 'Ours', the: "l'", phrase: 'Une force tranquille, des journées entières à pied.' },
    { min: 200, key: 'aigle', title: 'Aigle Royal', the: "l'", phrase: 'Tu vois le pays de très haut.' },
    { min: 300, key: 'phenix', title: 'Phénix', the: 'le ', phrase: 'Trois cents kilomètres. Tu renais à chaque départ.' },
];

// Rang d'explorateur : nombre de lieux vus.
export const EXPLORER_RANKS = [
    { min: 1, key: 'bois', title: 'Bois', the: 'le ', phrase: 'Ton premier lieu, ta première trace.' },
    { min: 10, key: 'pierre', title: 'Pierre', the: 'la ', phrase: 'Tes visites prennent racine.' },
    { min: 20, key: 'cuivre', title: 'Cuivre', the: 'le ', phrase: 'Le métal commence à briller.' },
    { min: 35, key: 'bronze', title: 'Bronze', the: 'le ', phrase: 'Tu sais où poser les yeux.' },
    { min: 50, key: 'acier', title: 'Acier', the: "l'", phrase: 'Solide, curieux, infatigable.' },
    { min: 75, key: 'argent', title: 'Argent', the: "l'", phrase: 'Ta collection prend de la valeur.' },
    { min: 100, key: 'or', title: 'Or', the: "l'", phrase: 'Cent lieux : un vrai trésor.' },
    { min: 150, key: 'emeraude', title: 'Émeraude', the: "l'", phrase: "Tu vois ce que d'autres ne voient pas." },
    { min: 200, key: 'saphir', title: 'Saphir', the: 'le ', phrase: "Un regard d'une rare profondeur." },
    { min: 300, key: 'diamant', title: 'Diamant', the: 'le ', phrase: "Le patrimoine n'a plus de secret pour toi." },
];

// Au-delà du Diamant (300 lieux), un carat de plus tous les 300 lieux :
// « Diamant · 2 carats » à 600, 3 à 900… Même règle partout : Djerba (≈ 450
// lieux) ne l'atteint simplement jamais.
const CARAT_STEP = 300;

// Destinations où « x % de l'île » a un sens. En Wallonie (≈ 2 700 lieux), un
// pourcentage global resterait minuscule et découragerait.
const ISLAND_MAP_IDS = new Set(['djerba']);
const NOT_A_ZONE = new Set(['Hors zone', 'A définir']);

const round1 = (n) => Math.round(n * 10) / 10;

/** « de Bois », « d'Argent », « d'Émeraude » (titre du rang combiné). */
function withDe(rank) {
    return rank.the === "l'" ? `d'${rank.title}` : `de ${rank.title}`;
}

/** « pour le Loup », « pour l'Ours », « pour la Pierre ». */
function forRank(rank) {
    return `pour ${rank.the || ''}${rank.title}`;
}

/** Rang atteint pour une valeur, ou null sous le premier palier. */
function rankFor(list, value) {
    let found = null;
    for (const r of list) {
        if (value >= r.min) found = r;
        else break;
    }
    return found;
}

/**
 * Progression vers le palier suivant : rang atteint, palier suivant, ce qui
 * manque, et la part du chemin faite entre les deux paliers (0–100).
 */
function stepProgress(list, value, rank) {
    const idx = rank ? list.indexOf(rank) : -1;
    const next = list[idx + 1] || null;
    if (!next) return { next: null, remaining: 0, progress: 100 };
    const from = rank ? rank.min : 0;
    const span = next.min - from;
    const progress = span > 0 ? Math.max(0, Math.min(100, ((value - from) / span) * 100)) : 0;
    return { next, remaining: round1(Math.max(0, next.min - value)), progress };
}

function getCircuitDistance(circuit) {
    if (circuit.distance && typeof circuit.distance === 'string') {
        const parsed = parseFloat(circuit.distance.replace(',', '.').replace(/[^\d.]/g, ''));
        if (!isNaN(parsed) && parsed > 0) {
            return parsed * 1000;
        }
    }
    if (circuit.realTrack && circuit.realTrack.length > 0) {
        return getRealDistance(circuit);
    }
    const circuitFeatures = (circuit.poiIds || [])
        .map(id => state.loadedFeatures.find(f => getPoiId(f) === id))
        .filter(Boolean);
    return getOrthodromicDistance(circuitFeatures);
}

/** Km des circuits faits de la destination ouverte, officiels et perso. */
function computeWalker() {
    let officialM = 0;
    let ownM = 0;
    let circuitsDone = 0;

    // Un circuit fait compte pour sa longueur entière, une seule fois. Les
    // circuits cachés (« Cacher un circuit ») comptent aussi : on les a
    // parcourus (décision du 19/12/2026, la fonction reste hors du Carnet).
    for (const c of state.officialCircuits || []) {
        if (state.officialCircuitsStatus?.[String(c.id)] === true) {
            circuitsDone++;
            officialM += getCircuitDistance(c);
        }
    }
    // Circuits perso : un circuit créé dans Heripia est un circuit Heripia ;
    // le « fait » est sur l'honneur dans les deux cas (décision du 19/12/2026).
    // state.myCircuits ne contient plus les officiels (filtrés au démarrage).
    for (const c of state.myCircuits || []) {
        if (c.isDeleted || c.isOfficial || c.isCompleted !== true) continue;
        circuitsDone++;
        ownM += getCircuitDistance(c);
    }

    const km = round1((officialM + ownM) / 1000);
    const ownKm = round1(ownM / 1000);
    const rank = circuitsDone > 0 ? rankFor(WALKER_RANKS, km) : null;
    return { km, ownKm, circuitsDone, rank, ...stepProgress(WALKER_RANKS, km, rank) };
}

/** Lieux vus de la destination ouverte, rang, carats et zones. */
function computeExplorer() {
    // Les lieux MONTRÉS à l'utilisateur (isShownToUser) : ni supprimés, ni
    // « Caché aux visiteurs » masqués (avant le 18/10/2026, un visiteur avait
    // 16 lieux invisibles dans son total). Les captures Scout à curer
    // (candidats) n'y entrent pas : ce ne sont pas encore des lieux d'Heripia.
    const shown = state.loadedFeatures.filter((f) => isShownToUser(f) && !isCandidate(f));

    // Vu = coché « vu », rien d'autre (même chiffre que le menu du téléphone).
    // Cocher « fait » sur un circuit coche déjà « vu » sur ses lieux du moment.
    const byZone = new Map();
    let seen = 0;
    for (const f of shown) {
        const isSeen = !!state.userData[getPoiId(f)]?.vu;
        if (isSeen) seen++;
        // Par commune en Wallonie : une ligne par localité ferait une liste sans
        // fin (Stefan, 28/12/2026). Djerba n'a pas de communes : sa zone.
        const place = (getDerivedZone(f) || '').trim();
        const zone = communeOfZone(place) || place;
        // « Hors zone » (lieu hors des quartiers) et « A définir » (quartiers
        // pas chargés) ne sont pas des zones : le lieu compte, sans ligne de zone.
        if (!zone || NOT_A_ZONE.has(zone)) continue;
        const z = byZone.get(zone) || { name: zone, seen: 0, total: 0 };
        z.total++;
        if (isSeen) z.seen++;
        byZone.set(zone, z);
    }

    // Les zones où l'on a vu au moins un lieu, chacune avec son %, calculé à
    // l'affichage : une fiche ajoutée ne fait baisser que sa zone, et un
    // redécoupage des zones (Namur) ne casse rien.
    const zones = [...byZone.values()]
        .filter((z) => z.seen > 0)
        .map((z) => ({ ...z, percent: Math.floor((z.seen / z.total) * 100), complete: z.seen === z.total }))
        .sort((a, b) => (b.percent - a.percent) || (b.seen - a.seen) || a.name.localeCompare(b.name, 'fr'));

    const total = shown.length;
    const rank = rankFor(EXPLORER_RANKS, seen);
    const carats = seen >= 2 * CARAT_STEP ? Math.floor(seen / CARAT_STEP) : 0;

    let progress = stepProgress(EXPLORER_RANKS, seen, rank);
    if (!progress.next && rank) {
        // Diamant atteint : le palier suivant est le carat suivant.
        const reached = Math.max(1, Math.floor(seen / CARAT_STEP));
        const nextMin = (reached + 1) * CARAT_STEP;
        progress = {
            next: { min: nextMin, title: `Diamant · ${reached + 1} carats`, the: 'le ' },
            remaining: nextMin - seen,
            progress: ((seen - reached * CARAT_STEP) / CARAT_STEP) * 100,
        };
    }

    const mapId = state.currentMapId || state.destinations?.activeMapId;
    const wholePercent = ISLAND_MAP_IDS.has(mapId) && total > 0
        ? Math.floor((seen / total) * 100)
        : null;

    return {
        seen,
        total,
        rank,
        carats,
        zones,
        completeZones: zones.filter((z) => z.complete),
        wholePercent,
        ...progress,
    };
}

/** « Loup d'Argent », « Colibri de Diamant · 2 carats », ou null au niveau zéro. */
export function rankTitle(walkerRank, explorerRank, carats = 0) {
    if (!walkerRank || !explorerRank) return null;
    const suffix = carats > 0 ? ` · ${carats} carats` : '';
    return `${walkerRank.title} ${withDe(explorerRank)}${suffix}`;
}

export function calculateStats() {
    const walker = computeWalker();
    const explorer = computeExplorer();
    return {
        walker,
        explorer,
        title: rankTitle(walker.rank, explorer.rank, explorer.carats),
    };
}

// --- AFFICHAGE : MON CARNET DE VOYAGE ---
// Maquette Claude Design du 19/12/2026, version « A · médaillon en tête » :
// le médaillon et le titre, puis les km, puis les lieux et les zones.
// Tout sur les jetons du thème (style/explorer-card.css) ; seules les teintes
// des matières, DANS le médaillon, sont fixes.

const ZONES_SHOWN = 5;

const nf = (n) => n.toLocaleString('fr-FR');
const plural = (n, one, many) => `${nf(n)} ${n > 1 ? many : one}`;

function walkerGoal(w) {
    if (!w.rank) return `Ton premier circuit te fera ${w.next.title}.`;
    if (!w.next) return 'Tu as atteint le plus haut rang.';
    return `Encore ${nf(w.remaining)} km ${forRank(w.next)}`;
}

function explorerGoal(e) {
    if (!e.rank) return `Ton premier lieu vu te fera ${e.next.title}.`;
    return `Encore ${plural(e.remaining, 'lieu', 'lieux')} ${forRank(e.next)}`;
}

/** Le titre et la ligne qui l'accompagne, y compris au niveau zéro. */
function headings({ walker, explorer, title }) {
    if (title) return { main: title, sub: '' };
    if (walker.rank) return { main: walker.rank.title, sub: 'Ton premier lieu t\'attend' };
    if (explorer.rank) return { main: explorer.rank.title, sub: 'Ton premier circuit t\'attend' };
    return { main: 'Ton premier circuit t\'attend', sub: 'Ton premier lieu t\'attend' };
}

function medalFor({ walker, explorer, title }, size) {
    return renderMedal({
        animal: walker.rank?.key || null,
        material: explorer.rank?.key || null,
        carats: explorer.carats,
        size,
        label: title || 'Pas encore de rang',
    });
}

function bar(progress, extraClass = '') {
    const pct = Math.round(Math.max(0, Math.min(100, progress)));
    return `<div class="carnet-bar${extraClass}" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i data-width="${pct}"></i></div>`;
}

function zoneRow(z) {
    return `<li class="carnet-zone">
        <span class="carnet-zone-name">${escapeHtml(z.name)}</span>
        ${bar(z.percent, ' is-thin')}
        <span class="carnet-zone-pct">${z.percent} %</span>
    </li>`;
}

function zonesSection(e) {
    if (e.zones.length === 0) return '';
    const complete = e.completeZones;
    const completeBox = complete.length > 0 ? `
        <div class="carnet-complete">
            <i data-lucide="check"></i>
            <div><strong>${plural(complete.length, 'zone complète', 'zones complètes')}</strong><br>
            <span>${escapeHtml(complete.map(z => z.name).join(', '))}</span></div>
        </div>` : '';
    const head = e.zones.slice(0, ZONES_SHOWN);
    const rest = e.zones.slice(ZONES_SHOWN);
    const more = rest.length > 0 ? `
        <ul class="carnet-zones" id="carnet-zones-more" hidden>${rest.map(zoneRow).join('')}</ul>
        <button type="button" class="carnet-toggle" id="carnet-zones-toggle" aria-expanded="false" aria-controls="carnet-zones-more"
            data-more="Voir ${rest.length > 1 ? `les ${rest.length} autres zones` : 'l\'autre zone'}">
            <span>Voir ${rest.length > 1 ? `les ${rest.length} autres zones` : 'l\'autre zone'}</span><i data-lucide="chevron-down"></i>
        </button>` : '';
    return `
        <div class="carnet-zones-block">
            <div class="carnet-zones-head"><div class="carnet-zones-title">Tes zones</div><span>${plural(e.zones.length, 'visitée', 'visitées')}</span></div>
            ${completeBox}
            <ul class="carnet-zones">${head.map(zoneRow).join('')}</ul>
            ${more}
        </div>`;
}

function carnetHtml(stats) {
    const { walker, explorer } = stats;
    const h = headings(stats);
    const isZero = !walker.rank && !explorer.rank;
    const destination = getActiveDestinationName();
    const furet = isZero
        ? `<img class="carnet-furet" src="${import.meta.env?.BASE_URL || './'}icons/icon-192.png" alt="Le furet d'Heripia" width="72" height="72">`
        : '';

    const rankSection = `
        <section class="carnet-rank" aria-label="Ton rang">
            ${destination ? `<div class="carnet-meta">${escapeHtml(destination)}</div>` : ''}
            <div class="carnet-medal-wrap"><button type="button" class="carnet-medal-btn" data-carnet-ranks aria-label="${escapeHtml(h.main)} — voir tous les rangs">${medalFor(stats, isZero ? 128 : 152)}</button>${furet}</div>
            <h2 class="carnet-title${isZero ? ' is-zero' : ''}">${escapeHtml(h.main)}</h2>
            ${h.sub ? `<div class="carnet-subtitle">${escapeHtml(h.sub)}</div>` : ''}
            <button type="button" class="carnet-link" data-carnet-ranks>Voir tous les rangs<i data-lucide="chevron-right"></i></button>
        </section>`;
    if (isZero) return `<div class="carnet">${rankSection}</div>`;

    const own = walker.ownKm > 0 ? `dont ${nf(walker.ownKm)} sur tes propres circuits` : '';
    const wholeLine = explorer.wholePercent !== null ? `<div class="carnet-whole">${explorer.wholePercent} % de l'île</div>` : '';

    return `<div class="carnet">
        ${rankSection}
        <section class="carnet-block">
            <div class="carnet-block-head"><i data-lucide="footprints"></i><span class="carnet-meta">Marcheur</span></div>
            <div class="carnet-figure"><span class="carnet-big">${nf(walker.km)} km</span>${own ? `<span class="carnet-detail">${own}</span>` : ''}</div>
            ${bar(walker.rank ? walker.progress : 0)}
            <div class="carnet-goal">${escapeHtml(walkerGoal(walker))}</div>
        </section>
        <section class="carnet-block">
            <div class="carnet-block-head"><i data-lucide="map-pin"></i><span class="carnet-meta">Explorateur</span></div>
            <div class="carnet-figure"><span class="carnet-big">${plural(explorer.seen, 'lieu', 'lieux')}</span><span class="carnet-detail">vus</span></div>
            ${bar(explorer.rank ? explorer.progress : 0)}
            <div class="carnet-goal">${escapeHtml(explorerGoal(explorer))}</div>
            ${wholeLine}
            ${zonesSection(explorer)}
        </section>
    </div>`;
}

/** La carte imprimée (A6, papier blanc), indépendante du thème choisi. */
function printCardHtml(stats) {
    const { walker, explorer } = stats;
    const h = headings(stats);
    const destination = getActiveDestinationName();
    const today = new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
    const lines = [];
    if (walker.rank) {
        const own = walker.ownKm > 0 ? `, dont ${nf(walker.ownKm)} sur mes propres circuits` : '';
        lines.push(`<div><strong>${nf(walker.km)} km</strong>${own}</div>`);
    }
    if (explorer.rank) {
        const where = explorer.zones.length > 0 ? ` vus dans ${plural(explorer.zones.length, 'zone', 'zones')}` : ' vus';
        lines.push(`<div><strong>${plural(explorer.seen, 'lieu', 'lieux')}</strong>${where}</div>`);
        if (explorer.completeZones.length > 0) {
            lines.push(`<div>${plural(explorer.completeZones.length, 'zone complète', 'zones complètes')} : ${escapeHtml(explorer.completeZones.map(z => z.name).join(', '))}</div>`);
        }
    }
    return `<div class="carnet-print">
        <div class="carnet-print-medal">${medalFor(stats, 150)}<div class="carnet-print-meta">Marcheur · Explorateur</div></div>
        <div class="carnet-print-text">
            <div class="carnet-print-meta">Mon Carnet de Voyage</div>
            ${destination ? `<div class="carnet-print-dest">${escapeHtml(destination)}</div>` : ''}
            <div class="carnet-print-title">${escapeHtml(h.main)}</div>
            ${h.sub ? `<div class="carnet-print-sub">${escapeHtml(h.sub)}</div>` : ''}
            ${lines.length ? `<div class="carnet-print-lines">${lines.join('')}</div>` : ''}
            <div class="carnet-print-foot">heripia.com · ${today}</div>
        </div>
    </div>`;
}

export async function showStatisticsModal() {
    const stats = calculateStats();
    ensureMedalDefs();

    const modalPromise = openHwModal({
        size: 'sm',
        icon: 'book-open',
        title: 'Mon Carnet de Voyage',
        body: carnetHtml(stats),
        footer: '<button type="button" class="btn btn-ghost carnet-print-btn" id="btn-print-card"><i data-lucide="printer"></i> Imprimer ma carte</button>',
    });

    // Bind après ouverture (DOM prêt)
    setTimeout(() => {
        const modalEl = document.querySelector('.hw-modal-overlay.is-active .hw-modal');
        if (!modalEl) return;
        createIcons({ icons: appIcons, root: modalEl });

        // Largeurs des barres via le CSSOM (CSP sans 'unsafe-inline').
        modalEl.querySelectorAll('.carnet-bar > i[data-width]').forEach(fill => {
            fill.style.width = `${fill.dataset.width}%`;
        });

        const toggle = modalEl.querySelector('#carnet-zones-toggle');
        const more = modalEl.querySelector('#carnet-zones-more');
        if (toggle && more) {
            toggle.addEventListener('click', () => {
                const open = more.hidden;
                more.hidden = !open;
                toggle.setAttribute('aria-expanded', String(open));
                toggle.querySelector('span').textContent = open ? 'Réduire' : toggle.dataset.more;
                toggle.classList.toggle('is-open', open);
            });
        }

        modalEl.querySelector('#btn-print-card')?.addEventListener('click', () => printCard(stats));
        modalEl.querySelectorAll('[data-carnet-ranks]').forEach(el => {
            el.addEventListener('click', () => showRankTable());
        });
    }, 30);

    await modalPromise;
}

// --- TOUS LES RANGS ---
// Maquette Claude Design du 19/12/2026, « onglets » : le rang du moment en tête,
// puis un onglet par échelle. Ouvert depuis le Carnet (lien ou médaillon), pour
// tout le monde (avant : bouton « Rangs & XP » du menu admin seulement).
// Côté marcheur, chaque animal est frappé dans TA matière ; côté explorateur,
// chaque matière porte TON animal : on voit à quoi ressemblera ton médaillon.

function rankRow(r, i, list, current, next, remaining, unit, medal) {
    const idx = current ? list.indexOf(current) : -1;
    let end = '';
    if (i === idx) end = '<span class="ranks-pill">Ton rang</span>';
    else if (i < idx) end = '<span class="ranks-done" aria-label="Atteint"><i data-lucide="check"></i></span>';
    else if (list[i] === next && remaining > 0) end = `<span class="ranks-left">encore ${nf(remaining)} ${unit(remaining)}</span>`;
    return `<li class="ranks-row${i === idx ? ' is-current' : ''}">
        ${medal}
        <div class="ranks-text">
            <div class="ranks-line"><span class="ranks-name">${escapeHtml(r.title)}</span><span class="ranks-req">${escapeHtml(r.req)}</span></div>
            <div class="ranks-phrase">${escapeHtml(r.phrase)}</div>
        </div>
        ${end}
    </li>`;
}

function ranksHtml(stats) {
    const { walker, explorer, title } = stats;
    // Sans rang d'un côté, l'autre échelle se montre avec le premier rang.
    const myMaterial = explorer.rank?.key || EXPLORER_RANKS[0].key;
    const myAnimal = walker.rank?.key || WALKER_RANKS[0].key;
    const destination = getActiveDestinationName();
    const h = headings(stats);

    const walkerRows = WALKER_RANKS.map((r, i) => rankRow(
        { ...r, req: r.min === 0 ? 'au 1er circuit' : `dès ${r.min} km` }, i, WALKER_RANKS,
        walker.rank, walker.next, walker.remaining, () => 'km',
        renderMedal({ animal: r.key, material: myMaterial, size: 52, label: r.title }),
    )).join('');
    const explorerRows = EXPLORER_RANKS.map((r, i) => rankRow(
        { ...r, req: r.min === 1 ? 'au 1er lieu' : `dès ${r.min} lieux` }, i, EXPLORER_RANKS,
        explorer.rank, explorer.next, explorer.remaining, (n) => (n > 1 ? 'lieux' : 'lieu'),
        renderMedal({ material: r.key, animal: myAnimal, size: 52, label: r.title }),
    )).join('');

    const carats = explorer.carats > 0
        ? ` Tu en as ${plural(explorer.carats, 'carat', 'carats')} ; encore ${plural(explorer.remaining, 'lieu', 'lieux')} pour le suivant.`
        : '';

    return `<div class="ranks">
        <div class="ranks-head">
            ${medalFor(stats, 56)}
            <div>
                <div class="carnet-meta">${destination ? `${escapeHtml(destination)} · ` : ''}ton rang</div>
                <div class="ranks-mine">${escapeHtml(title || h.main)}</div>
            </div>
        </div>
        <div class="ranks-tabs" role="tablist" aria-label="Rangs">
            <button type="button" role="tab" class="ranks-tab is-active" id="ranks-tab-w" aria-selected="true" aria-controls="ranks-panel-w" data-ranks-tab="w">Marcheur · km</button>
            <button type="button" role="tab" class="ranks-tab" id="ranks-tab-e" aria-selected="false" aria-controls="ranks-panel-e" data-ranks-tab="e">Explorateur · lieux</button>
        </div>
        <div role="tabpanel" id="ranks-panel-w" aria-labelledby="ranks-tab-w">
            <ul class="ranks-list">${walkerRows}</ul>
        </div>
        <div role="tabpanel" id="ranks-panel-e" aria-labelledby="ranks-tab-e" hidden>
            <ul class="ranks-list">${explorerRows}</ul>
            <div class="ranks-note">Au-delà de 300 lieux, le Diamant gagne un carat tous les 300 lieux : 2 carats à 600, 3 carats à 900…${carats}</div>
        </div>
    </div>`;
}

export function showRankTable() {
    const stats = calculateStats();
    ensureMedalDefs();

    openHwModal({
        size: 'sm',
        title: 'Tous les rangs',
        body: ranksHtml(stats),
        footer: false,
    });

    setTimeout(() => {
        const modalEl = document.querySelector('.hw-modal-overlay.is-active .hw-modal');
        if (!modalEl) return;

        // Retour au Carnet, à gauche du titre comme dans la maquette.
        const back = document.createElement('button');
        back.type = 'button';
        back.className = 'ranks-back';
        back.setAttribute('aria-label', 'Retour au carnet');
        back.innerHTML = '<i data-lucide="chevron-left"></i>';
        back.addEventListener('click', () => showStatisticsModal());
        modalEl.querySelector('.hw-modal-header')?.prepend(back);

        createIcons({ icons: appIcons, root: modalEl });

        const tabs = modalEl.querySelectorAll('[data-ranks-tab]');
        tabs.forEach(tab => {
            tab.addEventListener('click', () => {
                tabs.forEach(t => {
                    const on = t === tab;
                    t.classList.toggle('is-active', on);
                    t.setAttribute('aria-selected', String(on));
                    modalEl.querySelector(`#ranks-panel-${t.dataset.ranksTab}`).hidden = !on;
                });
            });
        });
    }, 30);
}

function printCard(stats) {
    const iframe = document.createElement('iframe');
    iframe.className = 'carnet-print-frame';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;

    // Document complet : la feuille explorer-card.css (règles de la carte
    // imprimée et @page), les définitions du médaillon, puis la carte.
    // URL de la feuille via import ?url → compatible GitHub Pages sub-path.
    doc.open();
    doc.write(`<!DOCTYPE html>
        <html lang="fr">
        <head>
            <meta charset="utf-8">
            <title>Mon Carnet de Voyage</title>
            <link rel="stylesheet" href="${explorerCardCssUrl}">
        </head>
        <body class="carnet-print-body">
            ${medalDefsMarkup()}
            ${printCardHtml(stats)}
        </body>
        </html>`);
    doc.close();

    setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(() => iframe.remove(), 2000);
    }, 500);
}
