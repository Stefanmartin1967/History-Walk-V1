// Le médaillon de « Mon Carnet de Voyage » (refonte du 19/12/2026, PR 2).
// Un seul médaillon, en « pièce frappée » : l'animal du rang de marcheur dessiné
// dans la matière du rang d'explorateur (« Loup d'Argent »). Deux couches —
// 10 silhouettes, 10 matières — dont les 100 combinaisons se forment d'elles-mêmes.
// Construction reprise de la maquette Claude Design (planche « Médaillon · deux
// couches ») ; les dessins eux-mêmes sont dans carnet-medal-art.js.
//
// Les dégradés, textures et silhouettes sont déclarés une fois par document
// (`ensureMedalDefs`) et repris par <use> / url(#…) dans chaque médaillon.
// Tout passe par des attributs SVG, jamais par style="…" (CSP sans
// 'unsafe-inline') ; le niveau zéro prend les jetons du thème via des classes.

import { MEDAL_DEFS } from './carnet-medal-art.js';

const DEFS_ID = 'hwm-defs';

// Par matière : la teinte sombre du bord et de l'ombre, la teinte claire du
// reflet (1re couleur du bord), la texture du fond.
const MATERIALS = {
    bois: { edge: '#4F3118', light: '#D9AE77', texture: 'grain' },
    pierre: { edge: '#524D45', light: '#E2DCD1', texture: 'speck' },
    cuivre: { edge: '#5A2A14', light: '#F2B48D', texture: null },
    bronze: { edge: '#4E3812', light: '#E6C27C', texture: null },
    acier: { edge: '#3E464E', light: '#E3E8EC', texture: 'brush' },
    argent: { edge: '#5E656D', light: '#FFFFFF', texture: null },
    or: { edge: '#6B4D0A', light: '#FFF0B3', texture: null },
    emeraude: { edge: '#073420', light: '#9BE3BC', texture: 'facets' },
    saphir: { edge: '#0A1D47', light: '#A9C8F5', texture: 'facets' },
    diamant: { edge: '#5D7389', light: '#FFFFFF', texture: 'facets' },
};

const CARAT_INK = '#2E3E50';

/** Le bloc de définitions (dégradés, textures, silhouettes), pour un document à part (impression). */
export function medalDefsMarkup() {
    return `<svg id="${DEFS_ID}" class="hwm-defs" width="0" height="0" aria-hidden="true" focusable="false"><defs>${MEDAL_DEFS}</defs></svg>`;
}

/** Déclare les définitions une fois dans le document. */
export function ensureMedalDefs(doc = document) {
    if (doc.getElementById(DEFS_ID)) return;
    const holder = doc.createElement('div');
    holder.innerHTML = medalDefsMarkup();
    doc.body.appendChild(holder.firstElementChild);
}

function texture(m) {
    if (m.texture === 'facets') {
        return `<use href="#hwm-facets" stroke="${m.light}" stroke-opacity=".5"></use>`;
    }
    if (!m.texture) return '';
    const url = `url(#hwm-p-${m.texture})`;
    return `<circle cx="50" cy="50" r="40" fill="${url}"></circle>`
        + `<circle cx="50" cy="50" r="47.6" fill="none" stroke="${url}" stroke-width="6"></circle>`;
}

/** L'animal frappé dans la matière : ombre, contour, reflet, puis le métal. */
function struckAnimal(animalKey, matKey, m) {
    const ref = `#hwm-an-${animalKey}`;
    const an = `url(#hwm-g-${matKey}-an)`;
    return `<g transform="translate(18 18) scale(.64)">`
        + `<use href="${ref}" x="2.4" y="2.4" fill="${m.edge}" stroke="${m.edge}" stroke-width="1" opacity=".55"></use>`
        + `<use href="${ref}" fill="${m.edge}" stroke="${m.edge}" stroke-width="2.6" opacity=".8"></use>`
        + `<use href="${ref}" x="-.9" y="-.9" fill="${m.light}" stroke="${m.light}" stroke-width=".6"></use>`
        + `<use href="${ref}" fill="${an}" stroke="${an}" stroke-width=".3"></use>`
        + `</g>`;
}

function caratBadge(carats, matKey, m) {
    return `<circle cx="50" cy="90" r="9" fill="${m.edge}"></circle>`
        + `<circle cx="50" cy="90" r="7.6" fill="url(#hwm-g-${matKey}-rim)"></circle>`
        + `<text x="50" y="93.4" text-anchor="middle" font-size="9.5" font-weight="700" font-family="system-ui, sans-serif" fill="${CARAT_INK}">${carats}</text>`;
}

/**
 * Le médaillon en SVG.
 * @param {object} o
 * @param {string|null} o.animal   clé du rang de marcheur (WALKER_RANKS[].key), ou null
 * @param {string|null} o.material clé du rang d'explorateur (EXPLORER_RANKS[].key), ou null
 * @param {number} [o.carats]      carats au-delà du Diamant (0 : aucun)
 * @param {number} [o.size]        taille en pixels
 * @param {string} [o.label]       nom lu par les lecteurs d'écran
 */
export function renderMedal({ animal = null, material = null, carats = 0, size = 152, label = '' } = {}) {
    const open = `<svg class="hwm-medal" width="${size}" height="${size}" viewBox="0 0 100 100" role="img"${label ? ` aria-label="${label.replace(/"/g, '&quot;')}"` : ' aria-hidden="true"'}>`;
    const m = material ? MATERIALS[material] : null;

    if (!m) {
        // Niveau zéro (ou marcheur sans lieu vu) : un disque en pointillés aux
        // couleurs du thème, le chemin à venir, ou la silhouette seule.
        const inside = animal
            ? `<g transform="translate(18 18) scale(.64)"><use href="#hwm-an-${animal}" class="hwm-zero-animal"></use></g>`
            : '<path class="hwm-zero-path" d="M28 66 C36 58 44 70 52 60 S66 44 72 36" fill="none" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="1 6"></path>'
            + '<circle class="hwm-zero-dot" cx="72" cy="34" r="5"></circle>'
            + '<circle class="hwm-zero-dot" cx="28" cy="67" r="3.4"></circle>';
        return `${open}<circle class="hwm-zero-disc" cx="50" cy="50" r="47" stroke-width="2" stroke-dasharray="4 4"></circle>${inside}</svg>`;
    }

    return open
        + `<circle cx="50" cy="50" r="49" fill="${m.edge}"></circle>`
        + `<circle cx="50" cy="50" r="47.6" fill="url(#hwm-g-${material}-rim)"></circle>`
        + `<circle cx="50" cy="50" r="41.2" fill="${m.edge}" fill-opacity=".55"></circle>`
        + `<circle cx="50" cy="50" r="40" fill="url(#hwm-g-${material}-fld)"></circle>`
        + texture(m)
        + (animal ? struckAnimal(animal, material, m) : '')
        + (carats > 0 ? caratBadge(carats, material, m) : '')
        + '</svg>';
}
