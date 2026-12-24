// drawer-gesture.js — trois hauteurs et la poignée d'un tiroir de la carte
// d'essai du téléphone. Sorti de circuit-drawer.js (PR 3) à la PR 4 du chantier
// « carte du téléphone » (plan validé par Stefan le 07/12/2026 : « Oui, on
// part ») : le tiroir des circuits et celui de l'écran d'un circuit ont le même
// geste.
//
// Trois hauteurs : baissé (une bande, --drawer-peek-h), à mi-hauteur
// (--drawer-mid-h de l'écran), remonté (jusqu'en haut, l'espace demandé gardé).
// On change de hauteur en tirant la poignée, ou en la touchant. Le tiroir suit
// le doigt, puis se pose à la hauteur la plus proche (ou la suivante, sur un
// geste vif).
//
// Le geste ne décide rien : il dit la hauteur que le doigt demande
// (onRequestHeight) ; celui qui monte le tiroir la pose (setHeight), avec son
// historique.

const HEIGHTS = ['low', 'mid', 'high'];
const DRAG_SLOP = 6;      // px : en deçà, c'est un toucher, pas un glissement
const FLING = 0.5;        // px/ms : un geste vif va à la hauteur suivante
const CLICK_AFTER_DRAG_MS = 400; // le clic qui suit un glissement à la souris ne compte pas
const PEEK_FALLBACK = 64; // --drawer-peek-h
const MID_FALLBACK = 0.46; // --drawer-mid-h

/**
 * Hauteur la plus proche au lâcher ; un geste vif va à la suivante dans son sens.
 * @param {{low: number, mid: number, high: number}} px hauteurs en pixels
 * @param {number} h hauteur au lâcher
 * @param {number} velocity px/ms, positive vers le haut
 * @returns {'low'|'mid'|'high'}
 */
export function snapDrawerHeight(px, h, velocity) {
    if (velocity > FLING) return HEIGHTS.find((name) => px[name] > h + 1) || 'high';
    if (velocity < -FLING) return [...HEIGHTS].reverse().find((name) => px[name] < h - 1) || 'low';
    return HEIGHTS.reduce((best, name) => (Math.abs(px[name] - h) < Math.abs(px[best] - h) ? name : best), 'low');
}

/**
 * Donne ses hauteurs et sa poignée à un tiroir.
 * @param {object} o
 * @param {HTMLElement} o.el le tiroir
 * @param {HTMLElement} o.grip ce qu'on tire (la poignée et la ligne du titre)
 * @param {HTMLElement} o.handle la poignée, qu'on touche aussi
 * @param {HTMLElement} o.host où il est monté : data-drawer y dit sa hauteur (CSS)
 * @param {() => {screen: number, below: number, above: number}} o.space la
 *   hauteur de l'écran, ce qui est dessous (le dock) et l'espace à garder
 *   au-dessus du tiroir remonté
 * @param {(height: 'low'|'mid'|'high') => void} o.onRequestHeight
 * @param {(height: 'low'|'mid'|'high') => void} [o.onHeight] la hauteur posée
 * @param {() => number|null} [o.fit] deux hauteurs seulement, baissé et celle du
 *   contenu (px ; 0 tant qu'il n'est pas mesuré : la mi-hauteur) ; null : les trois
 * @param {{expand: string, collapse: string}} o.labels ce que dit la poignée
 */
export function createDrawerSheet({ el, grip, handle, host, space, onRequestHeight, onHeight, fit = () => null, labels }) {
    let height = 'mid';
    let drag = null;
    let dragEndedAt = 0;

    function tokens() {
        const cs = getComputedStyle(el);
        const peek = parseFloat(cs.getPropertyValue('--drawer-peek-h'));
        const mid = parseFloat(cs.getPropertyValue('--drawer-mid-h'));
        return {
            peek: Number.isFinite(peek) ? peek : PEEK_FALLBACK,
            mid: Number.isFinite(mid) ? mid / 100 : MID_FALLBACK,
        };
    }

    function heights() {
        const { screen, below, above } = space();
        const t = tokens();
        const mid = Math.round(screen * t.mid);
        const content = fit();
        if (content !== null) {
            const px = Math.max(t.peek, Math.min(content || mid, screen - below - above));
            return { low: t.peek, mid: px, high: px };
        }
        return {
            low: t.peek,
            mid: Math.max(t.peek, mid),
            high: Math.max(t.peek, mid, screen - below - above),
        };
    }

    function heightPx(name) {
        return heights()[name];
    }

    function setHeight(name, { animate = true } = {}) {
        height = name;
        el.dataset.height = name;
        host.dataset.drawer = name; // remonté, l'icône de position attend (CSS)
        if (!animate) el.classList.add('no-anim');
        el.style.height = `${heightPx(name)}px`;
        if (!animate) {
            void el.offsetHeight; // la hauteur se pose sans glisser
            el.classList.remove('no-anim');
        }
        const open = fit() === null ? name === 'high' : name !== 'low';
        handle.setAttribute('aria-label', open ? labels.collapse : labels.expand);
        handle.setAttribute('aria-expanded', String(open));
        onHeight?.(name);
    }

    const afterDrag = () => Date.now() - dragEndedAt < CLICK_AFTER_DRAG_MS;

    handle.addEventListener('click', () => {
        if (afterDrag()) return;
        if (fit() !== null) onRequestHeight(height === 'low' ? 'mid' : 'low');
        else onRequestHeight(height === 'low' ? 'mid' : height === 'mid' ? 'high' : 'mid');
    });

    // L'écran de la carte garde ses gestes (mobile-map.js,
    // disableClickPropagation) : la carte ne bouge pas sous le tiroir tiré.
    grip.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        const h0 = el.getBoundingClientRect().height;
        drag = { id: e.pointerId, y0: e.clientY, h0, h: h0, moved: false, samples: [] };
    });
    grip.addEventListener('pointermove', (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const dy = drag.y0 - e.clientY; // positif vers le haut
        if (!drag.moved) {
            if (Math.abs(dy) < DRAG_SLOP) return;
            drag.moved = true;
            try { grip.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
            el.classList.add('is-dragging');
        }
        const px = heights();
        const h = Math.min(px.high, Math.max(px.low, drag.h0 + dy));
        el.style.height = `${h}px`;
        drag.h = h;
        drag.samples.push({ y: e.clientY, t: e.timeStamp });
        if (drag.samples.length > 5) drag.samples.shift();
    });
    const endDrag = (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        const d = drag;
        drag = null;
        if (!d.moved) return;
        try { grip.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
        el.classList.remove('is-dragging');
        dragEndedAt = Date.now();
        const first = d.samples[0];
        const last = d.samples[d.samples.length - 1];
        const dt = last && first ? last.t - first.t : 0;
        const velocity = dt > 0 ? (first.y - last.y) / dt : 0;
        // La hauteur où le doigt l'a laissé, et non celle que mesure la page :
        // la transition, rendue au tiroir, partirait de la dernière image
        // dessinée (trouvé en vérifiant la PR 3, le 07/12/2026).
        const target = e.type === 'pointercancel'
            ? height
            : snapDrawerHeight(heights(), d.h, velocity);
        if (target === height) setHeight(height);
        else onRequestHeight(target);
    };
    grip.addEventListener('pointerup', endDrag);
    grip.addEventListener('pointercancel', endDrag);

    return {
        get height() { return height; },
        heightPx,
        setHeight,
        afterDrag,
    };
}
