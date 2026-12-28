// compass.js — vers où le téléphone est tourné, pendant le suivi (28/12/2026).
//
// Pour savoir par où partir : à l'arrêt, un faisceau sur le point bleu ; en
// marchant, une flèche dans le sens de la marche (walk-course.js), qui ne dépend
// pas de la boussole. Le dessin : gps-puck.js.
//
// Android : `deviceorientationabsolute`, sans aucune précision annoncée (norme
// W3C, relue le 28/12/2026) ; on la mesure donc à ses tremblements. iPhone :
// `webkitCompassHeading` et sa précision, après une autorisation à demander dans
// un geste. Sans boussole, rien ne s'affiche.

import { metersBetween } from './walk-progress.js';
import { turnBetween } from './walk-course.js';

const SMOOTH_MS = 250;      // le cap suit la main sans trembler
const SHAKE_MS = 1500;      // ses tremblements se mesurent sur ce temps
const HALF_MIN = 28;        // demi-ouverture du faisceau, en degrés
const HALF_MAX = 60;
const SHAKE_MAX = 40;       // au-delà, le cap ne veut plus rien dire
const RAD = Math.PI / 180;

/**
 * Le cap (0 = nord, 90 = est) d'un téléphone tenu à plat, incliné ou droit
 * devant soi : la somme de son haut et de son dos, ramenée au sol. À plat, c'est
 * le haut qui montre devant ; droit, c'est le dos.
 * @param {number} alpha @param {number} beta @param {number} gamma angles de
 *   DeviceOrientationEvent (rotations Z, X', Y'')
 */
export function headingFromAngles(alpha, beta, gamma) {
    const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
    const tilt = Math.cos(b) + Math.sin(b) * Math.cos(g);
    const east = -Math.sin(a) * tilt - Math.cos(a) * Math.sin(g);
    const north = Math.cos(a) * tilt - Math.sin(a) * Math.sin(g);
    return (Math.atan2(east, north) / RAD + 360) % 360;
}

function readEvent(e) {
    const screen = window.screen?.orientation?.angle ?? window.orientation ?? 0;
    if (Number.isFinite(e.webkitCompassHeading)) {
        const known = e.webkitCompassAccuracy >= 0;
        return known ? { deg: (e.webkitCompassHeading + screen + 360) % 360, error: e.webkitCompassAccuracy } : null;
    }
    if (!e.absolute || ![e.alpha, e.beta, e.gamma].every(Number.isFinite)) return null;
    return { deg: (headingFromAngles(e.alpha, e.beta, e.gamma) + screen + 360) % 360, error: 0 };
}

/** iPhone : demander la boussole, dans le geste. Refusée, on s'en passe. */
export function askCompass() {
    try {
        window.DeviceOrientationEvent?.requestPermission?.().catch(() => {});
    } catch { /* pas de boussole */ }
}

/**
 * @param {() => void} onChange le cap a bougé
 */
export function createCompass(onChange) {
    const type = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation';
    let deg = null;
    let shake = 0;
    let error = 0;
    let at = 0;
    function onEvent(e) {
        const read = readEvent(e);
        if (!read) { deg = null; return; }
        const now = Date.now();
        const gap = Math.max(1, now - at);
        at = now;
        error = read.error;
        if (deg == null || gap > SHAKE_MS) {
            deg = read.deg;
            shake = 0;
        } else {
            const off = turnBetween(deg, read.deg);
            shake += (Math.abs(off) - shake) * Math.min(1, gap / SHAKE_MS);
            deg = (deg + off * Math.min(1, gap / SMOOTH_MS) + 360) % 360;
        }
        onChange();
    }
    window.addEventListener(type, onEvent);
    return {
        /** @returns {{deg: number, half: number}|null} le cap et sa demi-ouverture */
        get reading() {
            const doubt = Math.max(shake, error);
            if (deg == null || doubt > SHAKE_MAX) return null;
            return { deg, half: Math.min(HALF_MAX, HALF_MIN + doubt) };
        },
        stop() {
            window.removeEventListener(type, onEvent);
        },
    };
}

const WALK_WINDOW_MS = 8000; // marcher : avoir bougé de tant...
const WALK_M = 6;            // ... en si peu de temps
const SILENCE_MS = 5000;     // immobile, le téléphone n'envoie plus de position

/** Marche-t-on, ou est-on arrêté ? */
export function createMotion() {
    let trail = [];
    return {
        /** @param {number[]} ll @param {number} now ms */
        update(ll, now) {
            trail.push({ ll, now });
            trail = trail.filter((p) => now - p.now <= WALK_WINDOW_MS);
        },
        /** @param {number} now ms */
        walking(now) {
            const last = trail.at(-1);
            if (!last || now - last.now > SILENCE_MS) return false;
            return metersBetween(trail[0].ll, last.ll) >= WALK_M;
        },
    };
}
