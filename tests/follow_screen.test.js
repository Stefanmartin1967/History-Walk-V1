// @vitest-environment jsdom

// follow-screen.js — l'écran du suivi sur la nouvelle carte du téléphone
// (PR 5 du chantier « carte du téléphone », plan validé le 07/12/2026). La
// carte, la position et l'historique : mobile_map.test.js.

import { describe, it, expect, vi, beforeEach } from 'vitest';

const g = vi.hoisted(() => ({ inApp: '' }));

vi.mock('../src/map.js', () => ({ trackRenderer: () => ({}) }));
vi.mock('../src/lucide-icons.js', () => ({ createIcons: vi.fn(), appIcons: {} }));
vi.mock('../src/geo-permission.js', () => ({ inAppGeoSentence: () => g.inApp }));

import { followTitle, mountFollowScreen, createWakeLock, stepNames } from '../src/follow-screen.js';

const base = { done: 0, left: 6900, share: 0, off: false, offM: 0, nearest: [0, 0], direction: 'le nord', next: null, toStart: null };
const names = (i) => ['Mosquée Sidi Salem', 'Marché aux poissons'][i];

describe('stepNames : les noms des étapes pendant la marche', () => {
    it('sans la parenthèse finale, sauf si elle distingue deux lieux du circuit', () => {
        expect(stepNames(['Église Saint-Pierre (Montignies)', 'Château (Monceau) nord', 'Lavoir']))
            .toEqual(['Église Saint-Pierre', 'Château (Monceau) nord', 'Lavoir']);
        expect(stepNames(['Calvaire (Gilly)', 'Calvaire (Ransart)', 'Potale (Gilly)']))
            .toEqual(['Calvaire (Gilly)', 'Calvaire (Ransart)', 'Potale']);
        // Une boucle repasse par son départ : le même lieu, pas un homonyme.
        expect(stepNames(['Église (Gilly)', 'Lavoir', 'Église (Gilly)'])).toEqual(['Église', 'Lavoir', 'Église']);
    });
});

describe('followTitle', () => {
    it('sans « Circuit de », comme le suivi d\'aujourd\'hui', () => {
        expect(followTitle('Circuit de Mosquée Sidi Salem à Houmt Souk')).toBe('Mosquée Sidi Salem à Houmt Souk');
        expect(followTitle('Boucle autour du phare')).toBe('phare');
        expect(followTitle('')).toBe('Circuit');
    });
});

describe('mountFollowScreen', () => {
    let host;
    let opts;
    let fw;
    const q = (sel) => host.querySelector(sel);

    beforeEach(() => {
        document.body.innerHTML = '<div class="mmap-ui"></div>';
        host = document.querySelector('.mmap-ui');
        g.inApp = '';
        opts = { name: 'Circuit de Mosquée Sidi Salem', zone: 'Bou Melel', onClose: vi.fn(), onHelp: vi.fn(), onRetry: vi.fn(), onDetourGo: vi.fn(), onDetourSkip: vi.fn(), onDetourRetry: vi.fn(), onDetourClose: vi.fn() };
        fw = mountFollowScreen(host, opts);
    });

    it('la carte du titre : SUIVI · zone, le nom, la croix', () => {
        expect(q('.follow-eyebrow').textContent).toBe('SUIVI · BOU MELEL');
        expect(q('.follow-title').textContent).toBe('Mosquée Sidi Salem');
        q('[data-close]').click();
        expect(opts.onClose).toHaveBeenCalledTimes(1);
        expect(q('[data-board]').hidden).toBe(true);
    });

    it('le nom se replie après 50 m sur le tracé, une seule fois', () => {
        const folded = () => q('.follow-title-card').classList.contains('is-folded');
        q('.follow-title').click(); // pas encore de tableau : rien à replier
        expect(folded()).toBe(false);
        fw.setBoard({ ...base, done: 80, toStart: { m: 200, direction: 'l\'est', point: [0, 0] } }, names);
        fw.setBoard({ ...base, done: 80, off: true, offM: 90 }, names);
        fw.setBoard({ ...base, done: 49 }, names);
        expect(folded()).toBe(false);
        fw.setBoard({ ...base, done: 50 }, names);
        expect(folded()).toBe(true);
        q('[data-board]').click();
        expect(folded()).toBe(false);
        fw.setBoard({ ...base, done: 300 }, names);
        expect(folded()).toBe(false); // déplié d'un toucher : il le reste
        q('.follow-title').click();
        expect(folded()).toBe(true);
        fw.setGps('unavailable');
        expect(folded()).toBe(false); // sans tableau, le nom revient
        fw.setBoard({ ...base, done: 310 }, names);
        expect(folded()).toBe(true);
        q('[data-close]').click();
        expect(folded()).toBe(true); // la croix ne déplie pas
    });

    it('le détour d\'un passage bloqué : son texte, ses boutons, la croix', () => {
        expect(q('[data-detour]').hidden).toBe(true);
        fw.setDetour({ text: 'Détour de 1,8 km vers 6 · Chapelle', skip: true });
        expect(q('[data-detour]').hidden).toBe(false);
        expect(q('[data-detour-t]').textContent).toBe('Détour de 1,8 km vers 6 · Chapelle');
        expect(q('[data-detour-retry]').hidden).toBe(true);
        q('[data-detour-skip]').click();
        q('[data-detour-close]').click();
        expect(opts.onDetourSkip).toHaveBeenCalledTimes(1);
        expect(opts.onDetourClose).toHaveBeenCalledTimes(1);
        expect(q('[data-detour-go]').hidden).toBe(true);
        fw.setDetour({ text: 'Détour', go: true });
        q('[data-detour-go]').click();
        expect(opts.onDetourGo).toHaveBeenCalledTimes(1);
        fw.setDetour({ text: 'Recherche…' });
        expect(q('[data-detour-acts]').hidden).toBe(true);
        fw.setDetour(null);
        expect(q('[data-detour]').hidden).toBe(true);
    });

    it('avant le tracé : « Départ à 2,1 km, vers l\'est » (planche 08)', () => {
        fw.setBoard({ ...base, off: true, toStart: { m: 2120, direction: 'l\'est', point: [0, 0] } }, names);
        expect(q('[data-board]').hidden).toBe(false);
        expect(q('[data-board]').classList.contains('is-off')).toBe(false);
        expect(q('[data-start]').hidden).toBe(false);
        expect(q('[data-start]').textContent.replace(/\s+/g, ' ').trim()).toBe('Départ à 2,1 km, vers l\'est');
        expect(q('[data-done]').textContent).toBe('0 m');
        expect(q('[data-left]').textContent).toBe('6,9 km');
        expect(q('[data-off]').hidden).toBe(true);
        expect(q('[data-next]').hidden).toBe(true);
        expect(q('[data-end]').hidden).toBe(true);
    });

    it('sur le tracé : le prochain lieu, numéroté', () => {
        fw.setBoard({ ...base, done: 1200, left: 5700, share: 0.17, next: { index: 1, inM: 350 } }, names);
        expect(q('[data-start]').hidden).toBe(true);
        expect(q('[data-next]').hidden).toBe(false);
        expect(q('[data-num]').textContent).toBe('2');
        expect(q('[data-name]').textContent).toBe('Marché aux poissons');
        expect(q('[data-in]').textContent).toBe('350 m');
        expect(q('[data-bar]').style.width).toBe('17%');
    });

    it('sur un détour : pas de prochain lieu ; quitté, « Hors du détour »', () => {
        const s = { ...base, done: 1200, detour: true, next: null };
        fw.setBoard(s, names);
        ['[data-next]', '[data-end]', '[data-off]'].forEach((sel) => expect(q(sel).hidden).toBe(true));
        fw.setBoard({ ...s, off: true, offM: 80, direction: 'l\'ouest' }, names);
        expect(q('[data-off]').textContent).toContain('Hors du détour');
        fw.setBoard({ ...base, done: 1200, off: true, offM: 80, direction: 'l\'ouest' }, names);
        expect(q('[data-off]').textContent).toContain('Hors du tracé');
    });

    it('hors du tracé, ensuite : l\'avertissement d\'aujourd\'hui', () => {
        fw.setBoard({ ...base, done: 1200, off: true, offM: 120, direction: 'le sud' }, names);
        expect(q('[data-board]').classList.contains('is-off')).toBe(true);
        expect(q('[data-off]').hidden).toBe(false);
        expect(q('[data-off-m]').textContent).toBe('120 m');
        expect(q('[data-off-dir]').textContent).toBe('le sud');
    });

    it('tous les lieux passés', () => {
        fw.setBoard({ ...base, done: 6900, left: 0, share: 1 }, names);
        expect(q('[data-end]').hidden).toBe(false);
    });

    it('la position : la recherche du signal, puis l\'encadré quand elle manque', () => {
        fw.setGps('acquiring');
        expect(q('.mmap-follow-acq').hidden).toBe(false);
        fw.setBoard({ ...base, next: { index: 0, inM: 10 } }, names);
        fw.setGps('blocked');
        expect(q('.mmap-follow-acq').hidden).toBe(true);
        expect(q('.mmap-follow-invite').hidden).toBe(false);
        expect(q('[data-board]').hidden).toBe(true);
        expect(host.classList.contains('has-invite')).toBe(true);
        expect(q('[data-invite-t]').textContent).toBe('Position indisponible');
        expect(q('[data-invite-retry]').hidden).toBe(false);
        q('[data-invite-btn]').click();
        expect(opts.onHelp).toHaveBeenCalledTimes(1);
        q('[data-invite-retry]').click();
        expect(opts.onRetry).toHaveBeenCalledTimes(1);
        fw.setGps('live');
        expect(q('.mmap-follow-invite').hidden).toBe(true);
        expect(host.classList.contains('has-invite')).toBe(false);
    });

    it('introuvable : « Réessayer » seul ; navigateur d\'une appli : « Comment faire ? » seul', () => {
        fw.setGps('unavailable');
        expect(q('[data-invite-t]').textContent).toBe('Position introuvable');
        expect(q('[data-invite-btn]').textContent).toBe('Réessayer');
        expect(q('[data-invite-retry]').hidden).toBe(true);
        q('[data-invite-btn]').click();
        expect(opts.onRetry).toHaveBeenCalledTimes(1);
        g.inApp = 'Ouvrez Heripia dans votre navigateur.';
        fw.setGps('blocked');
        expect(q('[data-invite-s]').textContent).toContain('Ouvrez Heripia dans votre navigateur.');
        expect(q('[data-invite-btn]').textContent).toBe('Comment faire ?');
        expect(q('[data-invite-retry]').hidden).toBe(true);
    });

    it('l\'écran maintenu allumé, puis le démontage', () => {
        fw.setWake(true);
        expect(q('[data-wake]').hidden).toBe(false);
        fw.setGps('blocked');
        fw.remove();
        expect(host.children).toHaveLength(0);
        expect(host.classList.contains('has-invite')).toBe(false);
    });
});

describe('createWakeLock', () => {
    it('demande l\'écran allumé, le relâche à l\'arrêt', async () => {
        const sentinel = { release: vi.fn(async () => {}), addEventListener: vi.fn() };
        Object.defineProperty(navigator, 'wakeLock', {
            configurable: true, value: { request: vi.fn(async () => sentinel) },
        });
        const onChange = vi.fn();
        const lock = createWakeLock(onChange);
        lock.start();
        await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(true));
        lock.stop();
        expect(sentinel.release).toHaveBeenCalledTimes(1);
        expect(onChange).toHaveBeenLastCalledWith(false);
        delete navigator.wakeLock;
    });
});
