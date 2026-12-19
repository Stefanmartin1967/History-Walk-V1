import { state } from './state.js';
import { getRealDistance, getOrthodromicDistance, isCandidate, getDerivedZone, escapeHtml } from './utils.js';
import { getPoiId } from './data.js';
import { isShownToUser } from './poi-visibility.js';
import { openHwModal } from './modal.js';
import { createIcons, appIcons } from './lucide-icons.js';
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
    { min: 0, title: 'Colibri', the: 'le ', icon: 'feather', phrase: 'Le plus petit, mais déjà en route.' },
    { min: 10, title: 'Hérisson', the: 'le ', icon: 'sprout', phrase: 'Pas après pas, sans te presser.' },
    { min: 20, title: 'Renard', the: 'le ', icon: 'dog', phrase: 'Tu connais déjà les bons raccourcis.' },
    { min: 35, title: 'Lynx', the: 'le ', icon: 'eye', phrase: "Rien n'échappe à ton regard." },
    { min: 50, title: 'Chamois', the: 'le ', icon: 'mountain', phrase: 'Les montées ne te font plus peur.' },
    { min: 75, title: 'Loup', the: 'le ', icon: 'paw-print', phrase: 'Tu marches loin et tu tiens la distance.' },
    { min: 100, title: 'Grand Cerf', the: 'le ', icon: 'crown', phrase: 'Cent kilomètres : la forêt te salue.' },
    { min: 150, title: 'Ours', the: "l'", icon: 'paw-print', phrase: 'Une force tranquille, des journées entières à pied.' },
    { min: 200, title: 'Aigle Royal', the: "l'", icon: 'bird', phrase: 'Tu vois le pays de très haut.' },
    { min: 300, title: 'Phénix', the: 'le ', icon: 'flame', phrase: 'Trois cents kilomètres. Tu renais à chaque départ.' },
];

// Rang d'explorateur : nombre de lieux vus.
export const EXPLORER_RANKS = [
    { min: 1, title: 'Bois', the: 'le ', color: '#8B4513', phrase: 'Ton premier lieu, ta première trace.' },
    { min: 10, title: 'Pierre', the: 'la ', color: '#888888', phrase: 'Tes visites prennent racine.' },
    { min: 20, title: 'Cuivre', the: 'le ', color: '#B87333', phrase: 'Le métal commence à briller.' },
    { min: 35, title: 'Bronze', the: 'le ', color: '#CD7F32', phrase: 'Tu sais où poser les yeux.' },
    { min: 50, title: 'Acier', the: "l'", color: '#434B4D', phrase: 'Solide, curieux, infatigable.' },
    { min: 75, title: 'Argent', the: "l'", color: '#C0C0C0', phrase: 'Ta collection prend de la valeur.' },
    { min: 100, title: 'Or', the: "l'", color: '#FFD700', phrase: 'Cent lieux : un vrai trésor.' },
    { min: 150, title: 'Émeraude', the: "l'", color: '#50C878', phrase: "Tu vois ce que d'autres ne voient pas." },
    { min: 200, title: 'Saphir', the: 'le ', color: '#0F52BA', phrase: "Un regard d'une rare profondeur." },
    { min: 300, title: 'Diamant', the: 'le ', color: '#B9F2FF', phrase: "Le patrimoine n'a plus de secret pour toi." },
];

// Au-delà du Diamant (300 lieux), un carat de plus tous les 300 lieux :
// « Diamant · 2 carats » à 600, 3 à 900… Même règle partout : Djerba (≈ 450
// lieux) ne l'atteint simplement jamais.
const CARAT_STEP = 300;

// Destinations où « x % de l'île » a un sens. En Wallonie (≈ 2 700 lieux), un
// pourcentage global resterait minuscule et découragerait.
const ISLAND_MAP_IDS = new Set(['djerba']);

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
        const zone = (getDerivedZone(f) || '').trim();
        if (!zone) continue;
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

    const mapId = state.currentMapId || state.activeMapId;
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

// --- AFFICHAGE MODALE ---
// PR 1 de la refonte : l'écran garde sa forme, avec les nouveaux chiffres.
// Le médaillon et le nouveau Carnet viennent à la PR 2.

const plural = (n, one, many) => `${n.toLocaleString('fr-FR')} ${n > 1 ? many : one}`;

function walkerGoal(w) {
    if (!w.rank) return 'Ton premier circuit t\'attend.';
    if (!w.next) return 'Le plus haut rang est atteint.';
    return `Encore ${w.remaining.toLocaleString('fr-FR')} km ${forRank(w.next)}`;
}

function explorerGoal(e) {
    if (!e.rank) return 'Ton premier lieu t\'attend.';
    return `Encore ${plural(e.remaining, 'lieu', 'lieux')} ${forRank(e.next)}`;
}

export async function showStatisticsModal() {
    const { walker, explorer, title } = calculateStats();

    const heading = title
        || (walker.rank ? `${walker.rank.title} · ton premier lieu t'attend`
            : explorer.rank ? `${explorer.rank.title} · ton premier circuit t'attend`
                : 'Ton premier circuit t\'attend');

    const ownDetail = walker.ownKm > 0 ? `, dont ${walker.ownKm.toLocaleString('fr-FR')} sur tes propres circuits` : '';
    const zonesLine = explorer.zones.length > 0
        ? `${plural(explorer.zones.length, 'zone visitée', 'zones visitées')} · ${plural(explorer.completeZones.length, 'complète', 'complètes')}`
        : 'Tes zones apparaîtront dès ton premier lieu vu';
    const wholeLine = explorer.wholePercent !== null ? `${explorer.wholePercent} % de l'île` : '';

    // Avatar SVG (Inline) — remplacé par le médaillon à la PR 2.
    const avatarSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>`;

    // -- HTML --
    // Styles de la carte explorateur : chargés globalement via style/explorer-card.css
    const html = `
    <div id="explorer-card-root">
        <div class="explorer-card" id="explorer-card-print">
            <div class="card-header">
                <div class="avatar">
                    ${avatarSvg}
                </div>
                <div class="title-area">
                    <h2 id="dynamic-title">${escapeHtml(heading)}</h2>
                </div>
            </div>

            <div class="stats-container">
                <div class="stat-group">
                    <div class="stat-label">
                        <span>Marcheur${walker.rank ? ` (${escapeHtml(walker.rank.title)})` : ''}</span>
                        <span>${walker.km.toLocaleString('fr-FR')} km${ownDetail}</span>
                    </div>
                    <div class="progress-bar-container">
                        <div class="progress-fill" data-width="${walker.progress}"></div>
                    </div>
                    <div class="next-goal">${escapeHtml(walkerGoal(walker))}</div>
                </div>

                <div class="stat-group">
                    <div class="stat-label">
                        <span>Explorateur${explorer.rank ? ` (${escapeHtml(explorer.rank.title)})` : ''}</span>
                        <span>${plural(explorer.seen, 'lieu', 'lieux')}</span>
                    </div>
                    <div class="progress-bar-container">
                        <div class="progress-fill" data-width="${explorer.progress}"></div>
                    </div>
                    <div class="next-goal">${escapeHtml(explorerGoal(explorer))}</div>
                </div>
            </div>

            <div class="footer-stats">
                <div>${escapeHtml(zonesLine)}</div>
                ${wholeLine ? `<div>${escapeHtml(wholeLine)}</div>` : ''}
            </div>
        </div>

        <div class="card-actions">
            <button id="btn-print-card" class="action-btn-print">
                <i data-lucide="printer"></i> Imprimer ma carte
            </button>
        </div>
    </div>
    `;

    // Migration V2 : openHwModal md avec carte explorateur + bouton "Imprimer"
    // dans le body. Footer = juste "Fermer". L'ancienne customClass
    // 'gamification-modal' (max-width: 500px) devient inutile car size: 'md'
    // donne 560px, suffisant pour la carte de 340px + paddings.
    const modalPromise = openHwModal({
        size: 'md',
        icon: 'award',
        title: 'Mon Carnet de Voyage',
        body: html,
        footer: null, // bouton "Fermer" générique
    });

    // Bind après ouverture (DOM prêt)
    setTimeout(() => {
        const bodyEl = document.querySelector('.hw-modal-overlay.is-active .hw-modal-body');
        if (bodyEl) {
            // 1. Initialiser les icônes Lucide
            createIcons({ icons: appIcons, root: bodyEl });

            // 2. Appliquer les largeurs des progress-fill via CSSOM (CSP-safe : data-width en template)
            bodyEl.querySelectorAll('.progress-fill[data-width]').forEach(bar => {
                bar.style.width = `${bar.dataset.width}%`;
            });

            // 3. Attacher l'événement d'impression
            const btnPrint = bodyEl.querySelector('#btn-print-card');
            if (btnPrint) {
                btnPrint.addEventListener('click', () => {
                    printCardElement();
                });
            }
        }
    }, 30);

    await modalPromise;
}

function printCardElement() {
    const cardElement = document.getElementById('explorer-card-print');
    if (!cardElement) return;

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    document.body.appendChild(iframe);

    const doc = iframe.contentWindow.document;

    // Write full HTML doc for correct rendering.
    // Styles (card + print overrides + @page) chargés via explorer-card.css
    // externe. La classe explorer-card-print-body sur <body> active les
    // règles scopées @page/flex center/color-adjust pour ce contexte iframe.
    // URL absolue via import.meta.env.BASE_URL → compatible GitHub Pages sub-path.
    doc.open();
    doc.write(`
        <!DOCTYPE html>
        <html>
        <head>
            <title>Impression Carte Explorateur</title>
            <link rel="stylesheet" href="${explorerCardCssUrl}">
        </head>
        <body class="explorer-card-print-body">
            ${cardElement.outerHTML}
        </body>
        </html>
    `);
    doc.close();

    // Re-apply progress-fill widths via CSSOM : CSP style-src (sans 'unsafe-inline')
    // strip les style="..." serialisés par outerHTML dans le HTML parsé. Les data-width
    // attributs ne sont pas affectés, donc on reconstruit les largeurs inline post-parse.
    doc.querySelectorAll('.progress-fill[data-width]').forEach(bar => {
        bar.style.width = `${bar.dataset.width}%`;
    });

    // Image loading safety (if SVG relies on ext resources, which it doesn't, but good practice)
    setTimeout(() => {
        iframe.contentWindow.focus();
        iframe.contentWindow.print();
        setTimeout(() => document.body.removeChild(iframe), 2000); // Cleanup
    }, 500);
}
