// plus-code.js — les codes de Google Maps, « F86H+JW Courcelles » (Stefan,
// 28/12/2026 : plus facile à copier que des coordonnées). Ce sont des « Plus
// Codes », un système ouvert qui se calcule ici, sans rien demander à Google.
// Le code court se répète tous les degrés (70 km d'est en ouest chez nous,
// 110 du nord au sud) : la ville dit lequel prendre.

import { foldForSearch } from './text-search.js';
import { zonesData, zoneBox } from './zones.js';

const DIGITS = '23456789CFGHJMPQRVWX';
const CODE = /^((?:[2-9CFGHJMPQRVWX]{4}){1,2})\+([2-9CFGHJMPQRVWX]{2,3})(?:[\s,]+(.*))?$/i;

/** Le centre de la case d'un code complet, '9F26F86HJW' (sans le +). */
function decode(code) {
    let lat = -90;
    let lng = -180;
    let step = 20;
    for (let i = 0; i < 10; i += 2) {
        lat += DIGITS.indexOf(code[i]) * step;
        lng += DIGITS.indexOf(code[i + 1]) * step;
        if (i < 8) step /= 20;
    }
    let height = step;
    let width = step;
    if (code.length > 10) { // 11e signe : la case, coupée en 5 lignes de 4
        const n = DIGITS.indexOf(code[10]);
        height /= 5;
        width /= 4;
        lat += Math.floor(n / 4) * height;
        lng += (n % 4) * width;
    }
    return { lat: lat + height / 2, lng: lng + width / 2 };
}

const middle = (features) => {
    const boxes = features.map(zoneBox);
    const [w, s, e, n] = [0, 1, 2, 3].map((i) => Math[i < 2 ? 'min' : 'max'](...boxes.map((b) => b[i])));
    return { lat: (s + n) / 2, lng: (w + e) / 2, span: Math.max(n - s, e - w) };
};

/** Le milieu d'une commune ou d'une localité ; un homonyme, le plus proche de `from`. */
function townCenter(name, from) {
    const town = foldForSearch(name);
    if (!town) return null;
    const { features } = zonesData;
    const exact = features.filter(({ properties: p }) => foldForSearch(p.commune) === town || foldForSearch(p.name) === town);
    if (exact.length) return middle(exact);
    // « Perwez (Ohey) » : Google écrit « Perwez ».
    const away = (c) => from ? Math.hypot(c.lat - from.lat, c.lng - from.lng) : 0;
    return features.filter(({ properties: p }) => foldForSearch(String(p.name).replace(/\s*\(.*\)$/, '')) === town)
        .map((f) => middle([f]))
        .sort((a, b) => away(a) - away(b))[0] || null;
}

/**
 * La position d'un code de Google Maps, complet ou court avec sa ville.
 * @param {string} text « F86H+JW Courcelles », « 9F26F86H+JW »
 * @param {{lat: number, lng: number} | null} from d'où compter si la ville est inconnue
 * @returns {{lat: number, lng: number, town: string, guessed: boolean} | null}
 *   guessed : ville absente ou inconnue, pris au plus près de `from`
 */
export function readPlusCode(text, from) {
    const m = String(text ?? '').trim().match(CODE);
    if (!m) return null;
    const code = (m[1] + m[2]).toUpperCase();
    // « 6180 Courcelles, Belgique » : la ville, sans code postal ni pays.
    const town = (m[3] || '').split(',')[0].replace(/^\d+\s+/, '').trim();
    if (m[1].length === 8) {
        const p = decode(code);
        return p.lat < 90 && p.lng < 180 ? { ...p, town, guessed: false } : null;
    }
    const known = townCenter(town, from);
    // Une destination de moins d'un degré (Djerba) ne laisse aucun doute.
    const all = zonesData.features.length ? middle(zonesData.features) : null;
    const near = known || (all && all.span < 1 ? all : from);
    if (!near) return null;
    // Les quatre premiers signes ne disent que le degré : on le cherche nous-mêmes.
    const inside = decode(`2222${code}`);
    const closest = (v, ref) => { const part = v - Math.floor(v); return part + Math.round(ref - part); };
    return { lat: closest(inside.lat, near.lat), lng: closest(inside.lng, near.lng), town, guessed: near === from };
}
