// walk-notes-ui.js — un visiteur relit ses notes de balade (« Saisie sur le
// terrain », PR B2, validée par Stefan le 19/12/2026).
//
//  - sur l'écran d'un circuit : « Mes notes de cette balade », sous les étapes
//    (circuit-screen.js), seulement s'il y en a ;
//  - dans le menu du téléphone (« Mon parcours ») : « Mes notes de balade »,
//    toutes celles de la destination, rangées par jour et par circuit.
// Chaque note : « Voir sur la carte » (si l'endroit est connu) et
// « Supprimer » (avec confirmation : c'est définitif).
// L'admin lit les siennes dans « À traiter » (Centre de contrôle).

import { state } from './state.js';
import { escapeHtml } from './utils.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { openHwModal, closeHwModal, showConfirm } from './modal.js';
import { showToast } from './toast.js';
import { listWalkNotes, deleteWalkNote } from './walk-notes.js';

/** Le jour d'une note, à l'heure du téléphone (AAAA-MM-JJ). */
export function noteDay(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** « jeudi 18 décembre » */
export function dayText(day) {
    const [y, m, d] = String(day).split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

function timeText(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

const hasPlace = (n) => Number.isFinite(n?.lat) && Number.isFinite(n?.lng);

/**
 * Une note : l'heure (et le jour si demandé), le texte, les deux boutons.
 * @param {object} n
 * @param {{withDay?: boolean}} [opts]
 */
export function noteRowHtml(n, { withDay = false } = {}) {
    const when = [withDay ? dayText(noteDay(n.at)) : '', timeText(n.at)].filter(Boolean).join(' · ');
    return `
        <li class="wnl-note" data-note="${escapeHtml(n.id)}">
            <span class="wnl-when">${escapeHtml(when)}</span>
            <span class="wnl-text" dir="auto">${escapeHtml(n.text)}</span>
            <span class="wnl-acts">
                ${hasPlace(n) ? `<button type="button" class="wnl-btn" data-wn-see="${escapeHtml(n.id)}"><i data-lucide="map-pin"></i>Voir sur la carte</button>` : ''}
                <button type="button" class="wnl-btn" data-wn-del="${escapeHtml(n.id)}"><i data-lucide="trash-2"></i>Supprimer</button>
            </span>
        </li>`;
}

/**
 * Notes rangées par jour, puis par circuit (les plus récentes en tête).
 * @returns {Array<{day: string, circuit: string|null, notes: object[]}>}
 */
export function groupNotes(notes) {
    const groups = new Map();
    for (const n of notes) {
        const day = noteDay(n.at);
        const key = `${day}|${n.circuitId || ''}`;
        if (!groups.has(key)) groups.set(key, { day, circuit: n.circuitId ? (n.circuit || 'Circuit') : null, notes: [] });
        groups.get(key).notes.push(n);
    }
    const out = [...groups.values()];
    for (const g of out) g.notes.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    // Jour le plus récent d'abord ; dans un jour, la première note d'abord.
    return out.sort((a, b) => b.day.localeCompare(a.day) || String(a.notes[0].at).localeCompare(String(b.notes[0].at)));
}

/** « Supprimer » : confirmation, puis suppression. @returns {Promise<boolean>} */
export async function confirmDeleteNote(note) {
    // Le message de showConfirm est du HTML : le texte de la note est échappé.
    const ok = await showConfirm('Supprimer cette note ?', `« ${escapeHtml(note.text)} » sera supprimée, aussi de vos autres appareils.`, 'Supprimer', 'Annuler', true);
    if (!ok) return false;
    try {
        const done = await deleteWalkNote(note.id);
        if (done) showToast('Note supprimée.', 'success', 2500);
        return done;
    } catch (e) {
        console.error('[walk-notes] suppression :', e);
        showToast('La note n\'a pas pu être supprimée.', 'error');
        return false;
    }
}

/**
 * Les clics d'une liste de notes (délégués sur `root`).
 * @param {HTMLElement} root
 * @param {{notes: () => object[], onSee: (note: object) => void, afterDelete: (done: boolean) => void}} opts
 *   afterDelete : après la confirmation, supprimée ou non
 */
export function bindNoteActions(root, opts) {
    root.addEventListener('click', async (e) => {
        const see = e.target.closest('[data-wn-see]');
        const del = e.target.closest('[data-wn-del]');
        const id = see?.dataset.wnSee || del?.dataset.wnDel;
        if (!id) return;
        const note = opts.notes().find(n => n.id === id);
        if (!note) return;
        if (see) opts.onSee(note);
        else opts.afterDelete(await confirmDeleteNote(note));
    });
}

/** Les notes de ce circuit, sur l'appareil (visiteurs seulement). */
export async function notesOfCircuit(circuitId) {
    if (state.isAdmin || !circuitId) return [];
    return (await listWalkNotes(state.currentMapId))
        .filter(n => n.circuitId === String(circuitId))
        .sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

/**
 * « Mes notes de balade » (menu du téléphone) : toutes celles de la
 * destination ouverte.
 * @param {{onSee: (note: object) => void}} opts « Voir sur la carte »
 */
export async function openWalkNotesList({ onSee }) {
    let notes = await listWalkNotes(state.currentMapId);
    if (!notes.length) { showToast('Aucune note de balade pour cette destination.', 'info'); return; }
    // Pas de fenêtre ouverte par-dessus (la confirmation la remplace) : la liste
    // se rouvre après « Supprimer ».
    void openHwModal({
        size: 'md', icon: 'notebook-pen', title: 'Mes notes de balade',
        body: '<div class="wnl-list"></div>',
        footer: '<button class="btn btn-secondary" type="button" data-wn-close>Fermer</button>',
    });
    const overlay = document.querySelector('.hw-modal-overlay:last-of-type') || document;
    const root = overlay.querySelector('.wnl-list');
    if (!root) return;
    const render = () => {
        root.innerHTML = groupNotes(notes).map(g => `
            <section class="wnl-group">
                <h3 class="wnl-group-title">${escapeHtml([dayText(g.day), g.circuit || 'sans circuit'].filter(Boolean).join(' · '))}</h3>
                <ul class="wnl-notes">${g.notes.map(n => noteRowHtml(n)).join('')}</ul>
            </section>`).join('');
        createIcons({ icons: appIcons, root });
    };
    render();
    bindNoteActions(root, {
        notes: () => notes,
        onSee: (note) => { closeHwModal(); onSee(note); },
        afterDelete: async () => {
            notes = await listWalkNotes(state.currentMapId);
            if (notes.length) void openWalkNotesList({ onSee });
        },
    });
    overlay.querySelector('[data-wn-close]')?.addEventListener('click', () => closeHwModal());
}
