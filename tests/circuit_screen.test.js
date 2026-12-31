// @vitest-environment jsdom

// L'écran d'un circuit sur la carte d'essai du téléphone (circuit-screen.js) :
// PR 4 du chantier « carte du téléphone », plan validé par Stefan le
// 07/12/2026 (« Oui, on part »). Ses textes, son trait sur la carte, son
// tiroir à trois hauteurs, ses photos et ses actions. Son ouverture sur la
// carte et l'historique : mobile_map.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({
    flags: [],
    removeLayer: vi.fn(),
    state: { officialCircuits: [], hiddenCircuitIds: [] },
    photos: { urls: [], revoke: vi.fn() },
    completed: false,
    tested: false,
    qr: vi.fn(),
    toggleDone: vi.fn(async () => ({ success: true })),
    setHidden: vi.fn(async () => {}),
    del: vi.fn(async () => ({ success: true })),
    confirm: vi.fn(async () => true),
    restore: vi.fn(async () => {}),
    toast: vi.fn(),
    viewer: vi.fn(() => Promise.resolve()),
    polylines: [],
    walkNotes: [],
    delNote: vi.fn(async () => true),
}));

vi.mock('leaflet', () => ({
    default: {
        divIcon: (o) => ({ divIcon: o }),
        layerGroup: () => ({ addTo() { return this; }, clearLayers: vi.fn(), remove: vi.fn(), removeLayer: h.removeLayer }),
        polyline: (latlngs, opts) => { h.polylines.push({ latlngs, opts }); return { addTo: () => {} }; },
        marker: (latlng, opts) => ({ latlng, opts, on: vi.fn(), addTo: () => {} }),
    },
}));
vi.mock('../src/map.js', () => ({ trackRenderer: () => 'svg' }));
vi.mock('../src/state.js', () => ({ state: h.state }));
vi.mock('../src/data.js', () => ({
    getPatrimonialName: (f) => f.properties.name,
    isCategoryInName: () => false,
}));
vi.mock('../src/poi-icons.js', () => ({ getStepCategoryDisplay: () => ({ label: 'Mosquée' }) }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/utils.js', async () => {
    const real = await vi.importActual('../src/utils.js');
    return {
        escapeHtml: real.escapeHtml,
        getPoiId: (f) => f?.properties?.HW_ID,
        getPoiProp: (f, k) => f?.properties?.[k],
        getZoneFromCoords: () => 'Bou Melel',
        getDerivedZone: () => 'Bou Melel',
        getRealDistance: () => 6900,
        getOrthodromicDistance: () => 4200,
    };
});
vi.mock('../src/circuit.js', () => ({
    isCircuitCompleted: () => h.completed,
    isCircuitTested: () => h.tested,
    collectCircuitPhotoUrls: async () => h.photos,
}));
vi.mock('../src/circuit-lookup.js', () => ({
    circuitHasTrace: (c) => !!(c?.file || c?.realTrack?.length),
}));
vi.mock('../src/circuit-description.js', () => ({
    stripCircuitSignature: (t) => (t || '').replace('Circuit généré par Heripia — heripia.com', '').trim(),
}));
vi.mock('../src/circuit-starts.js', () => ({
    startFlagMarker: (_map, latlng, opts) => ({ latlng, addTo: () => { h.flags.push({ latlng, opts }); } }),
}));
vi.mock('../src/ui-circuit-editor.js', () => ({ generateCircuitQR: h.qr }));
vi.mock('../src/circuit-actions.js', () => ({
    handleCircuitVisitedToggle: h.toggleDone,
    setCircuitHidden: h.setHidden,
    performCircuitDeletion: h.del,
    isOfficialCircuitId: (id) => String(id).startsWith('HW-'),
}));
vi.mock('../src/toast.js', () => ({ showToast: h.toast }));
vi.mock('../src/circuit-trash-ui.js', () => ({ restoreDeletedCircuit: h.restore }));
vi.mock('../src/modal.js', () => ({ showConfirm: h.confirm }));
vi.mock('../src/ui-photo-viewer.js', () => ({ openPhotoViewer: h.viewer }));
vi.mock('../src/walk-notes.js', () => ({
    listWalkNotes: async (mapId) => h.walkNotes.filter(n => !mapId || n.mapId === mapId),
    deleteWalkNote: h.delNote,
}));

import {
    formatKm, formatStartDistance, circuitLine, circuitPath, createCircuitLayer, mountCircuitScreen,
} from '../src/circuit-screen.js';

const poi = (id, lat, lng, extra = {}) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [lng, lat] },
    properties: { HW_ID: id, name: `Lieu ${id}`, ...extra },
});
const steps = [poi('A', 33.80, 10.90, { vu: true }), poi('B', 33.70, 10.80), poi('C', 33.75, 10.85)];
const official = {
    id: 'HW-1', name: 'Mosquée Sidi Salem à Houmt Souk', isOfficial: true, file: 'djerba/a.gpx',
    realTrack: [[33.80, 10.90], [33.70, 10.80]], description: 'Une boucle tranquille.',
};
const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

let host;
let opts;
function mount(circuit = official, list = steps) {
    const screen = mountCircuitScreen(host, opts);
    screen.render(circuit, list);
    return screen;
}
const $ = (sel) => host.querySelector(sel);

beforeEach(() => {
    document.body.innerHTML = '<div id="host"></div>';
    host = document.getElementById('host');
    h.state.officialCircuits = [{ id: 'HW-1', file: 'djerba/a.gpx' }];
    h.state.hiddenCircuitIds = [];
    h.photos = { urls: [], revoke: vi.fn() };
    h.completed = false;
    h.tested = false;
    h.polylines.length = 0;
    h.state.isAdmin = false;
    h.state.currentMapId = 'djerba';
    h.walkNotes = [];
    h.delNote.mockClear();
    [h.qr, h.toggleDone, h.setHidden, h.del, h.confirm, h.toast, h.viewer].forEach((fn) => fn.mockClear());
    opts = {
        space: () => ({ screen: 812, below: 76, above: 8 }),
        onRequestHeight: vi.fn(),
        onFollow: vi.fn(),
        onStep: vi.fn(),
        onChanged: vi.fn(),
        onDeleted: vi.fn(),
    };
});

describe('les textes', () => {
    it('les km avec une virgule', () => {
        expect(formatKm(6900)).toBe('6,9');
        expect(formatKm(12049)).toBe('12,0');
    });

    it('la distance au départ : en mètres arrondis, puis en km', () => {
        expect(formatStartDistance(347)).toBe('350 m');
        expect(formatStartDistance(2)).toBe('10 m');
        expect(formatStartDistance(2340)).toBe('2,3 km');
    });

    it('la ligne du haut : zone, lieux, km du tracé, D+ quand il est connu', () => {
        expect(circuitLine(official, steps)).toBe('Bou Melel · 3\u00A0lieux · 6,9 km');
        expect(circuitLine({ ...official, ascend: 42 }, steps)).toBe('Bou Melel · 3\u00A0lieux · 6,9 km · D+ 42 m');
        // Sans tracé : les lieux à vol d'oiseau ; un seul lieu.
        expect(circuitLine({ id: 'm' }, [steps[0]])).toBe('Bou Melel · 1\u00A0lieu · 4,2 km');
    });
});

describe('sur la carte', () => {
    it('le tracé et son liseré blanc ; sans tracé, les lieux reliés en pointillé', () => {
        expect(circuitPath(official, steps)).toEqual({ kind: 'trace', latlngs: official.realTrack });
        expect(circuitPath({ id: 'm', realTrack: null }, steps)).toEqual({
            kind: 'link', latlngs: [[33.80, 10.90], [33.70, 10.80], [33.75, 10.85]],
        });
        const layer = createCircuitLayer({}, vi.fn());
        layer.draw(official, steps);
        expect(h.polylines.map((p) => p.opts.className)).toEqual(['mmap-cs-halo', 'mmap-cs-trace']);
        expect(h.polylines[0].opts.renderer).toBe('svg');
        h.polylines.length = 0;
        layer.draw({ id: 'm' }, steps);
        expect(h.polylines.map((p) => p.opts.className)).toEqual(['mmap-cs-link']);
    });

    it('rend les points à cadrer : le tracé et les lieux', () => {
        const points = createCircuitLayer({}, vi.fn()).draw(official, steps);
        expect(points).toHaveLength(2 + 3);
    });

    it('« Commencer ici » : un seul drapeau, là où la marche commence, puis il revient au départ', () => {
        h.flags.length = 0;
        h.removeLayer.mockClear();
        const layer = createCircuitLayer({}, vi.fn());
        const last = () => h.flags[h.flags.length - 1];
        layer.draw(official, steps);
        const start = last().latlng;
        layer.startAt([33.77, 10.88]);
        expect(last()).toEqual({ latlng: [33.77, 10.88], opts: { onPoint: true } });
        expect(h.removeLayer).toHaveBeenCalledTimes(1);
        layer.draw(official, steps); // un lieu coché « visité » redessine tout
        expect(last().latlng).toEqual([33.77, 10.88]);
        layer.startAt(null);
        expect(last()).toEqual({ latlng: start, opts: { onPoint: false } });
    });
});

describe('le tiroir', () => {
    it('à mi-hauteur : la ligne, le nom, « Officiel », « Suivre ce circuit », les icônes, les étapes', () => {
        mount();
        expect($('.mmap-cs').dataset.height).toBe('mid');
        expect($('.mmap-cs-facts').textContent).toBe('Bou Melel · 3\u00A0lieux · 6,9 km');
        expect($('.mmap-cs-name').textContent).toBe(official.name);
        expect($('.mmap-cs-flag-txt').textContent).toBe('Officiel');
        expect($('.mmap-cs-head [data-follow]').hidden).toBe(false);
        expect($('.mmap-cs-notrace').hidden).toBe(true);
        expect($('.mmap-cs-peek').hidden).toBe(true);
        expect($('.mmap-dr-map').hidden).toBe(true);
        expect($('.mmap-cs-desc').hidden).toBe(true);
        expect([...host.querySelectorAll('[data-step]')].map((s) => s.querySelector('.cartel-step-num').textContent.trim()))
            .toEqual(['1', '2', '3']); // le premier, visité, garde son numéro
        expect(host.querySelector('[data-step="0"]').classList.contains('is-done')).toBe(true);
        expect($('.mmap-dr-handle').getAttribute('aria-label')).toBe('Agrandir la fiche du circuit');
    });

    it('« Officiel · Vérifié » pour un officiel testé ; rien pour un circuit à soi', () => {
        h.tested = true;
        mount();
        expect($('.mmap-cs-flag-txt').textContent).toBe('Officiel · Vérifié');
        host.innerHTML = '';
        mount({ id: 'mine', name: 'À moi', realTrack: [[1, 1], [2, 2]] });
        expect($('.cc-flag').hidden).toBe(true);
    });

    it('remonté : le bouton « Carte », la description ; baissé : le nom et « Suivre »', () => {
        const screen = mount();
        screen.setHeight('high', { animate: false });
        expect($('.mmap-dr-map').hidden).toBe(false);
        expect($('.mmap-cs-desc').hidden).toBe(false);
        expect($('.mmap-cs-desc').textContent).toBe('Une boucle tranquille.');
        expect($('.mmap-dr-handle').getAttribute('aria-label')).toBe('Réduire la fiche du circuit');
        screen.setHeight('low', { animate: false });
        expect($('.mmap-cs-peek').hidden).toBe(false);
        expect($('.mmap-cs-peek-name').textContent).toBe(official.name);
        expect($('.mmap-cs-head').hidden).toBe(true);
        expect($('.mmap-cs-body').hidden).toBe(true);
    });

    it('une description faite de la seule signature ne s\'affiche pas', () => {
        const screen = mount({ ...official, description: 'Circuit généré par Heripia — heripia.com' });
        screen.setHeight('high', { animate: false });
        expect($('.mmap-cs-desc').hidden).toBe(true);
    });

    it('sans tracé : pas de « Suivre », le message d\'aujourd\'hui', () => {
        mount({ id: 'mine', name: 'Copie', realTrack: null });
        expect([...host.querySelectorAll('[data-follow]')].every((b) => b.hidden)).toBe(true);
        expect($('.mmap-cs-notrace').hidden).toBe(false);
    });

    it('« départ à … » au bout de la ligne', () => {
        const screen = mount();
        screen.setStart('2,3 km');
        expect($('.mmap-cs-line').textContent).toBe('Bou Melel · 3\u00A0lieux · 6,9 km · départ à 2,3 km');
        expect($('.mmap-cs-start b').textContent).toBe('départ à 2,3 km');
        screen.setStart('');
        expect($('.mmap-cs-start').textContent).toBe('');
    });

    it('« Suivre », une étape, « Carte » : ce qu\'ils demandent', () => {
        const screen = mount();
        $('.mmap-cs-head [data-follow]').click();
        expect(opts.onFollow).toHaveBeenCalledTimes(1);
        host.querySelector('[data-step="2"]').click();
        expect(opts.onStep).toHaveBeenCalledWith(2);
        screen.setHeight('high', { animate: false });
        $('.mmap-dr-map').click();
        expect(opts.onRequestHeight).toHaveBeenCalledWith('mid');
    });
});

describe('les photos (tiroir remonté)', () => {
    it('trois vignettes et leur nombre ; un toucher ouvre la galerie à cette photo', async () => {
        h.photos = { urls: ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg', 'e.jpg'], revoke: vi.fn() };
        const screen = mount();
        await settle();
        screen.setHeight('high', { animate: false });
        const thumbs = host.querySelectorAll('.mmap-cs-ph');
        expect(thumbs).toHaveLength(3);
        expect(thumbs[2].querySelector('.mmap-cs-ph-count').textContent).toBe('5');
        expect(thumbs[0].querySelector('.mmap-cs-ph-count')).toBeNull();
        expect($('.mmap-cs-photos').hidden).toBe(false);
        thumbs[1].click();
        await vi.waitFor(() => expect(h.viewer).toHaveBeenCalledWith(h.photos.urls, 1));
    });

    it('à mi-hauteur, ou sans photo : rien', async () => {
        h.photos = { urls: ['a.jpg'], revoke: vi.fn() };
        const screen = mount();
        await settle();
        expect($('.mmap-cs-photos').hidden).toBe(true);
        host.innerHTML = '';
        h.photos = { urls: [], revoke: vi.fn() };
        const other = mount();
        await settle();
        other.setHeight('high', { animate: false });
        expect($('.mmap-cs-photos').hidden).toBe(true);
        screen.remove();
    });

    it('les photos lues sur l\'appareil sont libérées quand l\'écran se ferme', async () => {
        h.photos = { urls: ['blob:a'], revoke: vi.fn() };
        const screen = mount();
        await settle();
        screen.remove();
        expect(h.photos.revoke).toHaveBeenCalled();
    });
});

describe('les icônes de la page d\'aujourd\'hui', () => {
    it('un officiel : QR, GPX, fait, cacher ; pas de suppression', () => {
        mount();
        expect($('.mmap-cs-acts a[download]').getAttribute('href')).toBe('./circuits/djerba/a.gpx');
        expect($('[data-act="delete"]')).toBeNull();
        $('[data-act="share"]').click();
        expect(h.qr).toHaveBeenCalledTimes(1);
    });

    it('un circuit à soi : pas de GPX, mais la suppression, confirmée', async () => {
        mount({ id: 'mine', name: 'À moi', realTrack: [[1, 1], [2, 2]] });
        expect($('.mmap-cs-acts button[disabled]')).not.toBeNull();
        $('[data-act="delete"]').click();
        await settle();
        expect(h.confirm).toHaveBeenCalled();
        expect(h.del).toHaveBeenCalledWith('mine');
        expect(opts.onDeleted).toHaveBeenCalledTimes(1);
        // Pas de Corbeille sur le téléphone : « Annuler », dans le message.
        const [message, , , action] = h.toast.mock.calls.at(-1);
        expect(message).toBe('Circuit supprimé.');
        expect(action.label).toBe('Annuler');
        await action.onClick();
        expect(h.restore).toHaveBeenCalledWith('mine');
    });

    it('fait et cacher : l\'action d\'aujourd\'hui, puis la liste suit', async () => {
        mount();
        $('[data-act="done"]').click();
        await settle();
        expect(h.toggleDone).toHaveBeenCalledWith('HW-1', false);
        expect(opts.onChanged).toHaveBeenCalledTimes(1);
        $('[data-act="hide"]').click();
        await settle();
        expect(h.setHidden).toHaveBeenCalledWith('HW-1', true);
        expect(h.toast).toHaveBeenCalledWith(`« ${official.name} » caché de la liste.`, 'success', 5000, expect.any(Object));
        expect(opts.onChanged).toHaveBeenCalledTimes(2);
    });
});

describe('« Mes notes de cette balade » (PR B2)', () => {
    const wnote = (id, over = {}) => ({ id, mapId: 'djerba', circuitId: 'HW-1', circuit: official.name, text: `Note ${id}`, at: '2026-12-18T09:42:00Z', lat: 33.8, lng: 10.9, ...over });

    it('les notes prises en suivant ce circuit, sous les étapes, avec leurs deux boutons', async () => {
        h.walkNotes = [wnote('n2', { at: '2026-12-18T10:15:00Z' }), wnote('n1'), wnote('autre', { circuitId: 'HW-2' }), wnote('ailleurs', { mapId: 'charleroi' })];
        mount();
        await settle();
        expect($('.mmap-cs-notes').hidden).toBe(false);
        expect($('.mmap-cs-notes .wnl-group-title').textContent).toBe('Mes notes de cette balade · 2');
        expect([...host.querySelectorAll('.wnl-text')].map(e => e.textContent)).toEqual(['Note n1', 'Note n2']);
        expect(host.querySelectorAll('[data-wn-see]')).toHaveLength(2);
        expect(host.querySelectorAll('[data-wn-del]')).toHaveLength(2);
    });

    it('rien s\'il n\'y en a pas ; rien pour l\'admin (il les lit dans « À traiter »)', async () => {
        mount();
        await settle();
        expect($('.mmap-cs-notes').hidden).toBe(true);
        document.body.innerHTML = '<div id="host"></div>';
        host = document.getElementById('host');
        h.state.isAdmin = true;
        h.walkNotes = [wnote('n1')];
        mount();
        await settle();
        expect($('.mmap-cs-notes').hidden).toBe(true);
    });

    it('« Voir sur la carte » : la note à la carte ; sans endroit, pas de bouton', async () => {
        opts.onSeeNote = vi.fn();
        h.walkNotes = [wnote('n1'), wnote('n2', { lat: undefined, lng: undefined, at: '2026-12-18T11:00:00Z' })];
        mount();
        await settle();
        expect(host.querySelectorAll('[data-wn-see]')).toHaveLength(1);
        host.querySelector('[data-wn-see]').click();
        await settle();
        expect(opts.onSeeNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }));
    });

    it('« Supprimer » : confirmé, la note part et la liste se relit', async () => {
        h.walkNotes = [wnote('n1')];
        h.delNote.mockImplementation(async (id) => { h.walkNotes = h.walkNotes.filter(n => n.id !== id); return true; });
        mount();
        await settle();
        host.querySelector('[data-wn-del]').click();
        await settle(); await settle();
        expect(h.confirm).toHaveBeenCalled();
        expect(h.delNote).toHaveBeenCalledWith('n1');
        expect($('.mmap-cs-notes').hidden).toBe(true);
    });

    it('« Supprimer » annulé : rien ne part', async () => {
        h.walkNotes = [wnote('n1')];
        h.confirm.mockResolvedValueOnce(false);
        mount();
        await settle();
        host.querySelector('[data-wn-del]').click();
        await settle();
        expect(h.delNote).not.toHaveBeenCalled();
        expect($('.mmap-cs-notes').hidden).toBe(false);
    });
});
