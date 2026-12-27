// map-turn.js — la carte Leaflet qui tourne (suivi du téléphone, sens de la
// marche ; demande de Stefan, 27/12/2026).
//
// Leaflet ne sait pas tourner. Le calque qui porte tout (tuiles, tracé,
// marqueurs) reçoit la propriété CSS `rotate`, qui s'ajoute au `transform` que
// Leaflet y pose ; la mention des sources et les boutons n'y sont pas, et
// restent droits. Leaflet continue de raisonner nord en haut : « point du
// conteneur » = là où le point serait sans rotation.
//
// Trois choses à lui apprendre : couvrir les coins (tuiles et tracé au-delà de
// l'écran), lire les doigts (mouseEventToContainerPoint), et suivre un doigt qui
// glisse. L'extension connue (leaflet-rotate) est sous GPL : pas pour nous.

import L from 'leaflet';
import { turnBetween } from './walk-course.js';

export const TURN_MS = 500; // comme style/mobile-map.css
const TRACK_PADDING = 0.9;  // le tracé dessiné autour de l'écran, en parts d'écran

function spin(p, deg) {
    const a = deg * Math.PI / 180;
    return L.point(p.x * Math.cos(a) - p.y * Math.sin(a), p.x * Math.sin(a) + p.y * Math.cos(a));
}

// Les tuiles des coins : celles d'un cercle autour du pivot.
function widenTiles() {
    const proto = L.GridLayer.prototype;
    if (proto._hwWide) return;
    proto._hwWide = true;
    const original = proto._getTiledPixelBounds;
    proto._getTiledPixelBounds = function (center) {
        const b = original.call(this, center);
        const m = this._map._hwTurnMargin;
        if (!m) return b;
        const k = b.getSize().x / this._map.getSize().x;
        return L.bounds(b.min.subtract(m.min.multiplyBy(k)), b.max.add(m.max.multiplyBy(k)));
    };
}

/**
 * @param {L.Map} map
 * @param {L.Renderer} renderer celui du tracé (trackRenderer)
 */
export function createMapTurn(map, renderer) {
    widenTiles();
    const pane = map.getPane('mapPane');
    const padding = renderer.options.padding;
    const readFinger = map.mouseEventToContainerPoint;
    const draggable = map.dragging._draggable;
    let deg = 0;       // l'angle posé, sans retour à zéro : -370, -380… tourne au plus court
    let pivot = null;  // le point de l'écran autour duquel la carte tourne
    let timer = null;

    const toContainer = (p) => (pivot ? spin(L.point(p).subtract(pivot), -deg).add(pivot) : L.point(p));

    function onPreDrag() {
        if (!pivot) return;
        const d = draggable;
        d._newPos = d._startPos.add(spin(d._newPos.subtract(d._startPos), -deg));
    }

    function setDeg(next) {
        deg = next;
        pane.style.setProperty('--mmap-turn', `${deg}deg`);
    }

    function cover(on) {
        renderer.options.padding = on ? TRACK_PADDING : padding;
        if (renderer._map) renderer._update();
        if (!on) { map._hwTurnMargin = null; return; }
        const size = map.getSize();
        const r = Math.hypot(Math.max(pivot.x, size.x - pivot.x), Math.max(pivot.y, size.y - pivot.y));
        map._hwTurnMargin = {
            min: L.point(Math.max(0, r - pivot.x), Math.max(0, r - pivot.y)),
            max: L.point(Math.max(0, r - (size.x - pivot.x)), Math.max(0, r - (size.y - pivot.y))),
        };
    }

    function settle() {
        clearTimeout(timer);
        timer = null;
        pivot = null;
        pane.classList.remove('mmap-turning');
        pane.style.removeProperty('--mmap-turn');
        pane.style.removeProperty('transform-origin');
        deg = 0;
        cover(false);
    }

    map.mouseEventToContainerPoint = (e) => toContainer(readFinger.call(map, e));
    draggable?.on('predrag', onPreDrag);

    return {
        get turned() { return !!pivot; },
        /** Le pivot tant que la carte tourne ; null dès qu'elle revient au nord. */
        get pivot() { return timer ? null : pivot; },
        /**
         * Le pivot. En changer ne déplace rien à l'écran : la carte glisse
         * d'autant que le changement l'aurait fait sauter.
         * @param {{x: number, y: number}} at
         */
        pivotAt(at) {
            const next = L.point(at).round();
            if (pivot && pivot.equals(next)) return;
            const gap = pivot ? pivot.subtract(next) : null;
            pivot = next;
            pane.style.transformOrigin = `${next.x}px ${next.y}px`;
            pane.classList.add('mmap-turning');
            cover(true);
            if (!gap) return;
            map._panAnim?.stop();
            map.panBy(gap.subtract(spin(gap, -deg)), { animate: false });
        },
        /** Ce cap en haut (0 = nord). */
        to(heading) {
            if (!pivot) return;
            clearTimeout(timer);
            timer = null;
            setDeg(deg + turnBetween(deg, -heading));
        },
        /** Nord en haut, en douceur. */
        north() {
            if (!pivot || timer) return;
            setDeg(deg + turnBetween(deg, 0));
            timer = setTimeout(settle, TURN_MS + 60);
        },
        /** Le point de Leaflet qui se trouve là sur l'écran. */
        toContainer,
        remove() {
            settle();
            delete map.mouseEventToContainerPoint;
            draggable?.off('predrag', onPreDrag);
        },
    };
}
