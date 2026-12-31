// place-search.js — la recherche de lieux du PC et du téléphone (Stefan, 28/12/2026). « eglise
// trazegnies » ne trouvait rien : le nom seul comptait, d'un bloc. Ici, chaque
// mot peut venir du nom, de la localité, de la commune ou de la catégorie, dans
// n'importe quel ordre. À part de search.js, qui sert aux listes de noms seuls
// (point de départ, import de photos) : la zone n'y paraît pas, un lieu trouvé
// par elle y serait incompréhensible.

import { state } from './state.js';
import { getPatrimonialName, getSearchableNames } from './data.js';
import { isShownToUser } from './poi-visibility.js';
import { getCurrentPatrimonialLang } from './patrimonial-names.js';
import { foldForSearch } from './text-search.js';
import { escapeHtml, getDerivedZone, getPoiProp } from './utils.js';
import { fullZoneName } from './zones.js';
import { groupZones } from './zone-list.js';

// « église de Trazegnies » : ces mots-là ne disent rien du lieu.
const LINK_WORDS = new Set(['de', 'du', 'des', 'd', 'la', 'le', 'les', 'l', 'et', 'en', 'au', 'aux', 'a']);

const wordsOf = (text) => String(text ?? '').split(/[^\p{L}\p{N}\p{M}]+/u).map(foldForSearch).filter(Boolean);

// Débuts de mots d'une zone ou d'une catégorie, gardés d'une frappe à l'autre :
// « Gouy-lez-Piéton » → gouylezpieton, lezpieton, pieton.
const _starts = new Map();
function startsOf(text) {
    let starts = _starts.get(text);
    if (!starts) {
        const words = wordsOf(text);
        starts = words.map((_, i) => words.slice(i).join(''));
        _starts.set(text, starts);
    }
    return starts;
}

/** Les mots utiles d'une recherche (tous, s'il n'y a que des mots de liaison). */
export function queryWords(query) {
    const words = wordsOf(query);
    const useful = words.filter((w) => !LINK_WORDS.has(w));
    return useful.length ? useful : words;
}

/**
 * Les lieux trouvés, les meilleurs d'abord : le nom qui commence par le texte
 * tapé, puis celui qui le contient, puis tous les mots dans le nom, puis ceux
 * que la zone ou la catégorie complète. À égalité, l'ordre alphabétique
 * des noms, puis des zones (écrites sous le nom).
 * @param {string} query
 * @param {object[]} [features]
 * @returns {object[]}
 */
export function searchPlaces(query, features = state.loadedFeatures) {
    const whole = foldForSearch(query);
    if (!whole) return [];
    const words = queryWords(query);
    // Deux lettres seules feraient sortir des communes entières.
    const minLength = words.length > 1 ? 2 : 3;

    const rank = (f) => {
        const raw = getSearchableNames(f);
        const names = raw.map(foldForSearch);
        if (names.some((n) => n.startsWith(whole))) return 0;
        if (names.some((n) => n.includes(whole))) return 1;
        // « tr » : le début d'un mot, pas le milieu de « Notre-Dame ».
        const inName = (w) => (w.length > 2
            ? names.some((n) => n.includes(w))
            : raw.some((n) => startsOf(n).some((s) => s.startsWith(w))));
        if (words.every(inName)) return 2;
        const around = [...startsOf(fullZoneName(getDerivedZone(f) || '')), ...startsOf(getPoiProp(f, 'Catégorie') || '')];
        return words.every((w) => inName(w) || (w.length >= minLength && around.some((s) => s.startsWith(w)))) ? 3 : -1;
    };

    const locale = getCurrentPatrimonialLang() === 'ar' ? 'ar' : 'fr';
    const { compare } = new Intl.Collator(locale, { sensitivity: 'base' });
    return (features || [])
        .filter(isShownToUser)
        .map((feature) => ({ feature, rank: rank(feature), name: getPatrimonialName(feature) }))
        .filter((r) => r.rank >= 0)
        .sort((a, b) => a.rank - b.rank || compare(a.name, b.name)
            || compare(getDerivedZone(a.feature) || '', getDerivedZone(b.feature) || ''))
        .map((r) => r.feature);
}

export const MAX_PLACES = 50; // au-delà, un mot de plus vaut mieux qu'une longue liste
const MAX_ZONES = 3;

/**
 * Les zones dont le nom commence par le texte tapé (sans son article :
 * « louviere » trouve La Louvière), trois au plus. Le nom exact d'abord, puis la
 * commune entière avant ses localités.
 * @param {string} query
 * @param {Object<string, number>} counts nombre de lieux par zone
 * @returns {{value: string, label: string, count: number, kind: string, exact: boolean}[]}
 *   value : le filtre Zone ; kind : « Commune », « Localité de Courcelles » ou « Zone »
 */
export function searchZones(query, counts) {
    const whole = foldForSearch(query);
    if (whole.length < 3) return [];
    const starts = (text) => {
        const words = wordsOf(text);
        while (words.length > 1 && LINK_WORDS.has(words[0])) words.shift();
        return foldForSearch(text).startsWith(whole) || words.join('').startsWith(whole);
    };
    return groupZones(counts)
        .flatMap(({ places, ...g }) => [
            { ...g, kind: places.length ? 'Commune' : 'Zone' },
            ...places.map((p) => ({ ...p, kind: `Localité de ${g.label}` })),
        ])
        .filter((z) => starts(z.label) || starts(fullZoneName(z.value)))
        .map((z) => ({ ...z, exact: foldForSearch(z.label) === whole }))
        .sort((a, b) => b.exact - a.exact || (b.kind === 'Commune') - (a.kind === 'Commune')
            || a.label.localeCompare(b.label, 'fr'))
        .slice(0, MAX_ZONES);
}

/**
 * Le nom avec ce qu'on a tapé surligné, sans tenir compte des accents ni des
 * séparateurs : le texte entier s'il y est, sinon chaque mot.
 * @returns {string} HTML
 */
export function highlightQuery(name, query) {
    const chars = [...String(name ?? '')];
    let folded = '';
    const from = []; // rang dans le nom de chaque lettre repliée
    chars.forEach((ch, i) => { for (const c of foldForSearch(ch)) { folded += c; from.push(i); } });
    const whole = foldForSearch(query);
    const parts = whole && folded.includes(whole) ? [whole] : queryWords(query);
    const marked = new Set();
    parts.forEach((part) => {
        const at = folded.indexOf(part);
        if (at < 0) return;
        for (let i = from[at]; i <= from[at + part.length - 1]; i++) marked.add(i);
    });
    let html = '';
    chars.forEach((ch, i) => {
        if (marked.has(i) && !marked.has(i - 1)) html += '<mark>';
        html += escapeHtml(ch);
        if (marked.has(i) && !marked.has(i + 1)) html += '</mark>';
    });
    return html;
}
