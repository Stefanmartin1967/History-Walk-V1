// fiche-pull.js — la fiche du téléphone qu'on baisse par son haut, quand elle
// vient de l'aperçu de la nouvelle carte (PR 6 du chantier « carte du
// téléphone », plan validé par Stefan le 07/12/2026 : « Oui, on part »).
//
// L'aperçu tiré vers le haut devient la fiche ; la fiche tirée vers le bas rend
// la carte, avec l'aperçu. Une poignée en haut de la fiche (planche 06d :
// « Réduire la fiche ») : la toucher, ou tirer le haut de la fiche vers le bas,
// fait comme sa croix (onClose : le Back, que reçoit mobile-nav).
//
// Le haut de la fiche (#mobile-header-slot) est redessiné à chaque lieu ; la
// poignée y revient à chaque fois, et le geste est posé une seule fois.

const DRAG_SLOP = 6;      // px : en deçà, c'est un toucher, pas un glissement
const FLING = 0.5;        // px/ms vers le bas : un geste vif suffit
const CLOSE_PX = 96;      // tirée de 96 px : la carte revient
const SETTLE_MS = 240;    // le retour à sa place
const CLICK_AFTER_DRAG_MS = 400;

let _onClose = null;
const _bound = new WeakSet();

/**
 * Pose la poignée en haut de la fiche, et son geste.
 * @param {HTMLElement|null} slot le haut de la fiche (#mobile-header-slot)
 * @param {HTMLElement|null} sheet ce qui glisse avec le doigt (#mobile-container)
 * @param {() => void} onClose la carte revient
 */
export function attachFichePull(slot, sheet, onClose) {
    _onClose = onClose;
    if (!slot) return;
    slot.insertAdjacentHTML('afterbegin',
        '<button type="button" class="fiche-grip" aria-label="Revenir à la carte"><span></span></button>');
    slot.classList.add('can-pull');
    if (_bound.has(slot)) return;
    _bound.add(slot);

    let d = null;
    let endedAt = 0;
    const move = (dy) => { if (sheet) sheet.style.transform = dy > 0 ? `translateY(${dy}px)` : ''; };

    slot.addEventListener('click', (e) => {
        if (!_onClose || !e.target.closest('.fiche-grip')) return;
        if (Date.now() - endedAt < CLICK_AFTER_DRAG_MS) return;
        _onClose();
    });
    slot.addEventListener('pointerdown', (e) => {
        if (!_onClose) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        // Les boutons du haut de la fiche (croix, lieu voisin, aide) gardent leur toucher.
        if (e.target.closest('button:not(.fiche-grip), a, input, textarea')) return;
        d = { id: e.pointerId, y0: e.clientY, dy: 0, moved: false, samples: [] };
    });
    slot.addEventListener('pointermove', (e) => {
        if (!d || e.pointerId !== d.id) return;
        const dy = e.clientY - d.y0; // positif vers le bas
        if (!d.moved) {
            if (dy < DRAG_SLOP) return;
            d.moved = true;
            try { slot.setPointerCapture(e.pointerId); } catch { /* pointeur déjà parti */ }
            sheet?.classList.add('is-pulled');
        }
        d.dy = Math.max(0, dy);
        move(d.dy);
        d.samples.push({ y: e.clientY, t: e.timeStamp });
        if (d.samples.length > 5) d.samples.shift();
    });
    const end = (e) => {
        if (!d || e.pointerId !== d.id) return;
        const g = d;
        d = null;
        if (!g.moved) return;
        try { slot.releasePointerCapture(e.pointerId); } catch { /* déjà relâché */ }
        sheet?.classList.remove('is-pulled');
        endedAt = Date.now();
        const first = g.samples[0];
        const last = g.samples[g.samples.length - 1];
        const dt = first && last ? last.t - first.t : 0;
        const velocity = dt > 0 ? (last.y - first.y) / dt : 0; // positive vers le bas
        if (e.type !== 'pointercancel' && _onClose && (g.dy > CLOSE_PX || velocity > FLING)) {
            move(0);
            _onClose();
            return;
        }
        if (!sheet) return;
        sheet.classList.add('is-settling');
        move(0);
        setTimeout(() => sheet.classList.remove('is-settling'), SETTLE_MS);
    };
    slot.addEventListener('pointerup', end);
    slot.addEventListener('pointercancel', end);
}

/**
 * La fiche se ferme : plus de geste ni de poignée.
 * @param {HTMLElement|null} slot
 * @param {HTMLElement|null} sheet
 */
export function detachFichePull(slot, sheet) {
    _onClose = null;
    slot?.classList.remove('can-pull');
    slot?.querySelector('.fiche-grip')?.remove();
    if (sheet) {
        sheet.style.transform = '';
        sheet.classList.remove('is-pulled', 'is-settling');
    }
}
