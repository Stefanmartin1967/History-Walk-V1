// coords-paste.js — lire des coordonnées collées dans l'éditeur, pour placer un
// lieu sans le glisser (Stefan, 28/12/2026 : « facile en campagne, moins en
// ville »). Module pur.

import { calculateDistance } from './utils.js';
import { readPlusCode } from './plus-code.js';

// Un lieu se corrige de quelques mètres à quelques kilomètres. Au-delà, c'est une
// erreur : latitude et longitude inversées, ou un lieu d'une autre destination.
const MAX_MOVE_M = 10000;

const DMS = /^(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|'')\s*([NS])[\s,;]*(\d{1,3})\s*°\s*(\d{1,2})\s*['′’]\s*(\d{1,2}(?:[.,]\d+)?)\s*(?:["″”]|'')\s*([EWO])$/i;

/**
 * « 33.818887, 10.789256 » (Maps, OSM, la copie d'Heripia), avec point-virgule
 * ou espace, avec des virgules décimales, ou 33°49'08.0"N 10°47'21.3"E (Maps).
 * @returns {{lat: number, lng: number} | null}
 */
export function parseCoords(text) {
    const t = String(text ?? '').trim().replace(/^\((.*)\)$/, '$1').trim();
    const num = (s) => Number(s.replace(',', '.'));
    let lat;
    let lng;
    const dms = t.match(DMS);
    if (dms) {
        const deg = (d, m, s, side) => (Number(d) + Number(m) / 60 + num(s) / 3600) * (/[SWO]/i.test(side) ? -1 : 1);
        lat = deg(dms[1], dms[2], dms[3], dms[4]);
        lng = deg(dms[5], dms[6], dms[7], dms[8]);
    } else {
        const m = t.match(/^(-?\d{1,3}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/)
            || t.match(/^(-?\d{1,3},\d+)\s*(?:;|,\s|\s)\s*(-?\d{1,3},\d+)$/);
        if (!m) return null;
        lat = num(m[1]);
        lng = num(m[2]);
    }
    return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

/**
 * Une position tapée dans la recherche (PC et téléphone) : des coordonnées, ou
 * un code de Google Maps.
 * @param {string} text
 * @param {{lat: number, lng: number} | null} center le centre de la carte, pour un code sans ville connue
 * @returns {{lat: number, lng: number, isCode: boolean, note: string} | null}
 *   note : le code a pu être mal placé, à dire ; vide sinon
 */
export function typedPosition(text, center) {
    const coords = parseCoords(text);
    if (coords) return { ...coords, isCode: false, note: '' };
    const code = readPlusCode(text, center);
    if (!code) return null;
    const why = code.town ? `« ${code.town} » n'est pas connue ici` : 'Code sans nom de ville';
    return {
        lat: code.lat, lng: code.lng, isCode: true,
        note: code.guessed ? `${why} : position prise au plus près du centre de la carte.` : '',
    };
}

const say = (m) => m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`;

/**
 * Ce que donne un texte collé, depuis la position actuelle.
 * @param {string} text
 * @param {{lat: number, lng: number} | null} from
 * @returns {{coords: {lat: number, lng: number} | null, message: string}}
 *   coords null : refusé, et `message` dit pourquoi
 */
export function readPastedCoords(text, from) {
    const code = readPlusCode(text, from);
    const coords = code ? { lat: code.lat, lng: code.lng } : parseCoords(text);
    if (!coords) return { coords: null, message: 'Coordonnées non reconnues. Exemples : 33.818887, 10.789256 ou F86H+JW Courcelles' };
    if (!from) return { coords, message: 'Position lue.' };
    const move = calculateDistance(from.lat, from.lng, coords.lat, coords.lng);
    if (move <= MAX_MOVE_M) return { coords, message: `Le lieu se déplace de ${say(move)}.${code ? ' Un code de Google Maps est précis à 9 m près.' : ''}` };
    const swapped = calculateDistance(from.lat, from.lng, coords.lng, coords.lat) <= MAX_MOVE_M;
    return {
        coords: null,
        message: swapped
            ? 'Refusé : latitude et longitude semblent inversées.'
            : `Refusé : c'est à ${say(move)} du lieu (10 km au plus).`,
    };
}
