// a-traiter-ui.js — l'écran « À traiter » du Centre de contrôle (« Saisie sur
// le terrain », PR C1, 19/12/2026). Ouvert par sa carte de l'onglet Outils, ou
// par celle du tableau de bord quand il y a quelque chose à traiter.
//
// Balade par balade (Design 3B, choisi par Stefan) : pour chaque circuit et
// chaque jour, ses notes (« Voir sur la carte », « Traitée ») et ses lieux de
// terrain encore à valider (« Ouvrir la fiche » : on valide dans l'éditeur, où
// l'on corrige le nom provisoire). Rien n'est publié depuis cet écran.
//
// PR C2 (19/12/2026) : un lieu validé né pendant un circuit dit où il irait
// (« À ajouter entre l'étape 4 · … et l'étape 5 · … ») : « Ajouter ici » ou « Ne
// pas ajouter » (a-traiter-circuit.js). Loin du tracé, « Ouvrir le circuit ».

import L from 'leaflet';
import { state } from './state.js';
import { createIcons, appIcons } from './lucide-icons.js';
import { escapeXml } from './utils.js';
import { eventBus } from './events.js';
import { map } from './map.js';
import { showToast } from './toast.js';
import { getStoredToken } from './github-sync.js';
import { terrainMarkText } from './terrain-mark.js';
import { terrainPlaces, loadWalkNotes, markWalkNoteDone, groupByWalk, summaryText } from './a-traiter.js';

const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;

function dayLabel(day) {
    const [y, m, d] = String(day).split('-').map(Number);
    if (!y || !m || !d) return '';
    return new Date(y, m - 1, d).toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: '2-digit' });
}

function timeLabel(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function noteHtml(n) {
    const where = Number.isFinite(n.lat) && Number.isFinite(n.lng);
    return `
        <li class="cc-at-note" data-note="${escapeXml(n.id)}">
            <span class="cc-at-time">${escapeXml(timeLabel(n.at))}</span>
            <span class="cc-at-text">${escapeXml(n.text)}</span>
            <span class="cc-at-acts">
                ${where ? `<button type="button" class="cc-btn-ghost cc-at-btn" data-see="${escapeXml(n.id)}"><i data-lucide="map-pin"></i>Voir sur la carte</button>` : ''}
                <button type="button" class="cc-btn-ghost cc-at-btn" data-done="${escapeXml(n.id)}"><i data-lucide="check"></i>Traitée</button>
            </span>
        </li>`;
}

const stepLabel = (s) => `l'étape ${s.n} · ${s.name}`;

/** La ligne d'un lieu à ajouter : où il irait, ou pourquoi pas d'un clic. */
export function joinText(plan, circuitName) {
    if (!plan) return 'Recherche de sa place dans le circuit…';
    if (plan.status === 'missing') return `Le circuit « ${circuitName || 'inconnu'} » n'existe plus sur ce poste.`;
    if (plan.status === 'already') return 'Déjà dans le circuit.';
    const where = plan.before && plan.after
        ? `entre ${stepLabel(plan.before)} et ${stepLabel(plan.after)}`
        : plan.before ? `après ${stepLabel(plan.before)}` : `avant ${stepLabel(plan.after)}`;
    if (plan.far) return `À ${Math.round(plan.distM)} m du tracé : il faudra le retracer (place prévue : ${where}).`;
    return `À ajouter ${where}.`;
}

function joinActs(p, plan) {
    const btn = (attr, label) => `<button type="button" class="cc-btn-ghost cc-at-btn" ${attr}="${p.index}">${label}</button>`;
    if (!plan) return '';
    if (plan.status === 'already') return btn('data-forget', 'C\'est fait');
    if (plan.status === 'missing') return btn('data-forget', 'Ne pas ajouter');
    return (plan.far ? btn('data-circuit', 'Ouvrir le circuit') : btn('data-join', '<i data-lucide="plus"></i>Ajouter ici'))
        + btn('data-forget', 'Ne pas ajouter');
}

function placeHtml(p, inCircuit, plans) {
    if (p.kind === 'ajouter' && !p.hidden) {
        const plan = plans.get(p.id);
        return `
        <li class="cc-at-place">
            <span class="cc-at-place-txt">
                <span class="cc-at-name">${escapeXml(p.name)}</span>
                <span class="cc-at-hint">${escapeXml(joinText(plan, p.mark.circuit))}</span>
            </span>
            <span class="cc-at-acts">${joinActs(p, plan)}</span>
        </li>`;
    }
    const hint = p.hidden && inCircuit
        ? `Caché aux visiteurs : à ${p.kind === 'ajouter' ? 'rendre visible' : 'valider'} avant de l'ajouter au circuit.`
        : terrainMarkText(p.mark);
    return `
        <li class="cc-at-place">
            <span class="cc-at-place-txt">
                <span class="cc-at-name">${escapeXml(p.name)}</span>
                ${p.hidden ? '<span class="cc-at-chip"><i data-lucide="eye-off"></i>Caché aux visiteurs</span>' : ''}
                <span class="cc-at-hint">${escapeXml(hint)}</span>
            </span>
            <span class="cc-at-acts">
                <button type="button" class="cc-btn-ghost cc-at-btn" data-open="${p.index}">Ouvrir la fiche</button>
            </span>
        </li>`;
}

function blockHtml(b, plans) {
    // Un bloc sans jour : les lieux validés qui attendent d'entrer dans leur circuit.
    const toJoin = !b.day;
    const counts = [];
    if (b.places.length) counts.push(toJoin
        ? plural(b.places.length, 'lieu à ajouter', 'lieux à ajouter')
        : plural(b.places.length, 'lieu créé', 'lieux créés'));
    if (b.notes.length) counts.push(plural(b.notes.length, 'note', 'notes'));
    const title = b.circuitId ? b.circuit : 'Sans circuit';
    const places = b.places.map((p) => placeHtml(p, !!b.circuitId, plans)).join('');
    return `
        <section class="cc-card cc-card--block cc-at-walk">
            <h3 class="cc-at-walk-title">${escapeXml(title)}</h3>
            <div class="cc-at-walk-sub">${escapeXml([dayLabel(b.day), ...counts].filter(Boolean).join(' · '))}</div>
            ${b.notes.length ? `<h4 class="cc-section-title">Notes</h4><ul class="cc-at-list">${b.notes.map(noteHtml).join('')}</ul>` : ''}
            ${b.places.length ? `<h4 class="cc-section-title">${toJoin ? 'À ajouter au circuit' : 'Lieux créés'}</h4><ul class="cc-at-list">${places}</ul>` : ''}
        </section>`;
}

/**
 * Affiche « À traiter » dans le contenu du Centre de contrôle.
 * @param {HTMLElement} container
 * @param {{backLabel: string, onBack: (changed: boolean) => void, close: () => void}} opts
 *   onBack reçoit `changed` : un circuit ou un lieu a été modifié ici
 */
export async function renderATraiterPanel(container, { backLabel, onBack, close }) {
    const head = `
        <div class="cc-subpanel-header">
            <button class="cc-back-btn" type="button" data-back><i data-lucide="arrow-left"></i> ${escapeXml(backLabel)}</button>
            <span class="cc-subpanel-title">À traiter <span class="cc-at-eyebrow">· de retour du terrain</span></span>
        </div>`;
    // L'écran vit dans son propre élément : ses écouteurs partent avec lui
    // quand le Centre de contrôle affiche autre chose.
    container.innerHTML = '<div class="cc-at"></div>';
    const root = container.firstElementChild;
    root.innerHTML = `${head}<div class="cc-loading-state"><span class="cc-loading-label">Lecture des notes de balade…</span></div>`;
    createIcons({ icons: appIcons, root });
    let changed = false;
    const back = () => onBack(changed);
    root.querySelector('[data-back]').addEventListener('click', back);

    let places = terrainPlaces(state.loadedFeatures, state.hiddenPoiIds);
    let notes = [];
    let notesError = '';
    let canRetry = false;
    if (!getStoredToken()) {
        notesError = 'Jeton GitHub manquant : les notes de balade ne peuvent pas être lues.';
    } else {
        try {
            notes = await loadWalkNotes(state.currentMapId);
        } catch (e) {
            console.warn('[À traiter] notes illisibles :', e.message);
            notesError = 'Les notes de balade n\'ont pas pu être lues (pas de réseau ?).';
            canRetry = true;
        }
    }
    if (!root.isConnected) return;

    // Où irait chaque lieu à ajouter (recalculé à chaque affichage : un ajout
    // décale les places des autres lieux du même circuit).
    let plans = new Map();
    let done = '';
    const planAll = async () => {
        const { planJoin } = await import('./a-traiter-circuit.js');
        const next = new Map();
        for (const p of places.filter(x => x.kind === 'ajouter' && !x.hidden)) {
            try { next.set(p.id, await planJoin(p)); } catch (e) {
                console.warn('[À traiter] place dans le circuit :', p.id, e.message);
            }
        }
        plans = next;
    };
    if (places.some(x => x.kind === 'ajouter')) await planAll();
    if (!root.isConnected) return;

    const render = () => {
        const blocks = groupByWalk(notes, places);
        const toValidate = places.filter(p => p.kind === 'valider').length;
        const summary = summaryText(toValidate, notes.length, places.length - toValidate);
        const errorHtml = notesError ? `
            <div class="cc-conflict-banner" role="status">
                <i data-lucide="alert-triangle"></i><span>${escapeXml(notesError)}</span>
                ${canRetry ? '<button type="button" class="cc-btn-ghost cc-at-btn" data-retry>Réessayer</button>' : ''}
            </div>` : '';
        // Notes illisibles : pas de « Rien à traiter » (des notes peuvent attendre).
        const body = blocks.length === 0 && notesError ? `
            <p class="cc-at-summary">Aucun lieu créé sur le terrain à valider.</p>` : blocks.length === 0 ? `
            <div class="cc-empty">
                <div class="cc-empty-mark"><i data-lucide="check-circle-2"></i></div>
                <h3 class="cc-empty-title">Rien à traiter</h3>
                <p class="cc-empty-sub">Les notes de balade et les lieux créés sur le terrain arrivent ici dès que le téléphone les a envoyés (les lieux, avec « Tout publier »).</p>
            </div>` : `
            <p class="cc-at-summary">${escapeXml(summary)}. Rien de tout ça n'est visible des visiteurs.</p>
            ${blocks.map((b) => blockHtml(b, plans)).join('')}
            <p class="cc-at-foot">Rien n'est publié depuis cet écran.</p>`;
        const doneHtml = done ? `<p class="cc-at-done" role="status"><i data-lucide="check"></i>${escapeXml(done)}</p>` : '';
        root.innerHTML = head + errorHtml + doneHtml + body;
        createIcons({ icons: appIcons, root });
        root.querySelector('[data-back]').addEventListener('click', back);
        root.querySelector('[data-retry]')?.addEventListener('click', () => {
            void renderATraiterPanel(container, { backLabel, onBack, close });
        });
    };
    render();

    root.addEventListener('click', async (e) => {
        const see = e.target.closest('[data-see]');
        if (see) {
            const note = notes.find((n) => n.id === see.dataset.see);
            if (note) { close(); showNoteOnMap(note); }
            return;
        }
        const open = e.target.closest('[data-open]');
        if (open) {
            close();
            eventBus.emit('poi:open-details', { featureId: Number(open.dataset.open) });
            return;
        }
        const doneBtn = e.target.closest('[data-done]');
        if (doneBtn && !doneBtn.disabled) {
            const note = notes.find((n) => n.id === doneBtn.dataset.done);
            if (!note) return;
            doneBtn.disabled = true;
            try {
                await markWalkNoteDone(note);
                notes = notes.filter((n) => n !== note);
                done = '';
                render();
            } catch (err) {
                doneBtn.disabled = false;
                showToast(`Note non retirée : ${err.message}`, 'error');
            }
            return;
        }
        const circuitBtn = e.target.closest('[data-circuit]');
        if (circuitBtn) {
            const place = places.find(p => p.index === Number(circuitBtn.dataset.circuit));
            if (!place) return;
            close();
            const { openCircuit } = await import('./a-traiter-circuit.js');
            await openCircuit(place.mark.circuitId);
            return;
        }
        const act = e.target.closest('[data-join], [data-forget]');
        if (act && !act.disabled) {
            const place = places.find(p => p.index === Number(act.dataset.join ?? act.dataset.forget));
            if (!place) return;
            const join = act.hasAttribute('data-join');
            root.querySelectorAll('[data-join], [data-forget]').forEach(b => { b.disabled = true; });
            try {
                const { joinCircuit, forgetJoin } = await import('./a-traiter-circuit.js');
                const plan = plans.get(place.id);
                if (join) await joinCircuit(place, plan);
                else await forgetJoin(place);
                changed = true;
                done = join
                    ? `« ${place.name} » ajouté à « ${plan.circuit.name || place.mark.circuit} » : il partira avec « Tout publier ».`
                    : `« ${place.name} » ne sera pas ajouté au circuit.`;
                places = places.filter(p => p !== place);
                await planAll();
            } catch (err) {
                showToast(`${join ? 'Lieu non ajouté' : 'Rien n\'a changé'} : ${err.message}`, 'error');
            }
            if (root.isConnected) render();
        }
    });
}

// « Voir sur la carte » : la carte va à l'endroit noté, la note dans une bulle.
function showNoteOnMap(note) {
    if (!map) return;
    const ll = [note.lat, note.lng];
    map.setView(ll, Math.max(map.getZoom?.() || 0, 18));
    const when = [note.circuit, timeLabel(note.at)].filter(Boolean).join(' · ');
    L.popup({ className: 'cc-at-popup', maxWidth: 280 })
        .setLatLng(ll)
        .setContent(`<div class="cc-at-pop"><strong>Note de balade</strong>${when ? `<small>${escapeXml(when)}</small>` : ''}<p>${escapeXml(note.text)}</p></div>`)
        .openOn(map);
}
