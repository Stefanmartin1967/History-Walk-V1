import { describe, it, expect } from 'vitest';
import {
    prepareTrack, locateOnTrack, placesAlong, nextPlace, directionWord, formatDistance,
    createWalkTracker, OFF_TRACK_M,
} from '../src/walk-progress.js';

// Tableau de marche du suivi mobile (17/11/2026). Coordonnées autour de
// Nalinnes : 0,001° de longitude ≈ 71 m, 0,001° de latitude ≈ 111 m.
const LAT = 50.35, LON = 4.44;

// Ligne droite vers l'est, ~710 m.
const LINE = Array.from({ length: 11 }, (_, i) => [LAT, LON + i * 0.001]);
// Boucle carrée qui revient à son départ : est, nord, ouest, sud (~1,8 km).
const LOOP = [
    [LAT, LON], [LAT, LON + 0.004], [LAT + 0.004, LON + 0.004], [LAT + 0.004, LON], [LAT, LON],
];

describe('prepareTrack', () => {
    it('cumule les distances ; refuse un tracé trop court', () => {
        const p = prepareTrack(LINE);
        expect(p.cum[0]).toBe(0);
        expect(p.total).toBeGreaterThan(700);
        expect(p.total).toBeLessThan(720);
        expect(prepareTrack([[LAT, LON]])).toBeNull();
    });
});

describe('locateOnTrack', () => {
    it('projette une position proche sur le tracé', () => {
        const prep = prepareTrack(LINE);
        const hit = locateOnTrack([LAT + 0.0002, LON + 0.005], prep); // ~22 m au nord, au milieu
        expect(hit.distM).toBeGreaterThan(18);
        expect(hit.distM).toBeLessThan(26);
        expect(hit.along).toBeGreaterThan(340);
        expect(hit.along).toBeLessThan(370);
    });

    it('boucle : au départ, 0 au 1er fix ; à l’arrivée, la fin si la marche a avancé', () => {
        const prep = prepareTrack(LOOP);
        expect(locateOnTrack([LAT, LON], prep, null).along).toBeCloseTo(0, 0);
        // même endroit, mais on vient de faire presque tout le tour
        expect(locateOnTrack([LAT + 0.0001, LON], prep, prep.total - 50).along).toBeGreaterThan(prep.total - 30);
    });
});

describe('placesAlong / nextPlace', () => {
    it('lieux dans l’ordre du circuit, départ répété en fin de boucle', () => {
        const prep = prepareTrack(LOOP);
        const alongs = placesAlong([[LAT, LON], [LAT + 0.004, LON + 0.004], [LAT, LON]], prep);
        expect(alongs[0]).toBeCloseTo(0, 0);
        expect(alongs[1]).toBeGreaterThan(prep.total / 2 - 20);
        expect(alongs[2]).toBeCloseTo(prep.total, 0);
    });

    it('départ d’une boucle au début, même si la fin du tracé est aussi proche', () => {
        const prep = prepareTrack(LOOP);
        const alongs = placesAlong([[LAT + 0.00001, LON], [LAT + 0.004, LON + 0.004], [LAT, LON]], prep);
        expect(alongs[0]).toBeLessThan(5);
        expect(alongs[2]).toBeGreaterThan(prep.total - 5);
    });

    it('en approchant d’un lieu, son point est le plus proche du passage, pas un point d’avant', () => {
        // Tracé fin (un point tous les ~7 m) ; un lieu à ~7 m au nord, à ~355 m.
        // Avant le 18/12/2026, la tolérance retenait un point ~30 m plus tôt
        // sur le même passage (la chapelle Saint-Roch d'Aiseau, 40 m trop tôt).
        const fine = Array.from({ length: 101 }, (_, i) => [LAT, LON + i * 0.0001]);
        const prep = prepareTrack(fine);
        const place = [LAT + 0.000063, LON + 0.005];
        const [along] = placesAlong([place], prep);
        expect(along).toBeGreaterThan(352);
        expect(along).toBeLessThan(358);
        // Une position au même endroit, au premier relevé : même règle.
        expect(locateOnTrack(place, prep, null).along).toBeGreaterThan(352);
    });

    it('en marchant, la position sur le tracé suit la marche, sans rester derrière', () => {
        // Avant le 18/12/2026 : jusqu'à 25 m de retard sur un tracé fin.
        const fine = Array.from({ length: 101 }, (_, i) => [LAT, LON + i * 0.0001]);
        const prep = prepareTrack(fine);
        let along = null;
        for (let i = 0; i <= 60; i++) {
            along = locateOnTrack(fine[i], prep, along).along;
            expect(Math.abs(along - prep.cum[i])).toBeLessThan(1);
        }
    });

    it('un lieu longé deux fois (aller-retour) : le premier passage', () => {
        const out = Array.from({ length: 51 }, (_, i) => [LAT, LON + i * 0.0001]);
        const back = out.slice(0, -1).reverse().map(([la, lo]) => [la + 0.00005, lo]); // retour ~5 m plus au nord
        const prep = prepareTrack([...out, ...back]);
        const [along] = placesAlong([[LAT + 0.00003, LON + 0.0025]], prep);
        expect(along).toBeLessThan(prep.total / 2);
    });

    it('le prochain lieu est le premier pas encore dépassé', () => {
        const alongs = [0, 500, 1200];
        expect(nextPlace(alongs, 20)).toEqual({ index: 1, inM: 480 });
        expect(nextPlace(alongs, 520)).toEqual({ index: 2, inM: 680 });
        expect(nextPlace(alongs, 1220)).toBeNull();
    });

    it('un lieu reste le prochain jusqu’à 15 m après lui, pas 15 m avant', () => {
        const alongs = [0, 500, 1200];
        expect(nextPlace(alongs, 490)).toEqual({ index: 1, inM: 10 }); // 10 m avant
        expect(nextPlace(alongs, 510)).toEqual({ index: 1, inM: 0 });  // 10 m après
        expect(nextPlace(alongs, 516).index).toBe(2);                  // 16 m après
        // Au bout du tracé, le dernier lieu (l'arrivée d'une boucle) est passé.
        expect(nextPlace(alongs, 1190, 1200)).toBeNull();
    });
});

describe('directionWord / formatDistance', () => {
    it('donne la direction en mots', () => {
        expect(directionWord([LAT, LON], [LAT, LON + 0.01])).toBe("l'est");
        expect(directionWord([LAT, LON], [LAT + 0.01, LON])).toBe('le nord');
        expect(directionWord([LAT, LON], [LAT - 0.01, LON - 0.014])).toBe('le sud-ouest');
    });

    it('arrondit les distances', () => {
        expect(formatDistance(647)).toBe('650 m');
        expect(formatDistance(2140)).toBe('2,1 km');
        expect(formatDistance(11600)).toBe('11,6 km');
        expect(formatDistance(125400)).toBe('125 km');
        expect(formatDistance(-5)).toBe('0 m');
    });
});

describe('createWalkTracker', () => {
    const places = [[LAT, LON], [LAT + 0.004, LON + 0.004], [LAT, LON]];

    it('fait / reste / prochain lieu le long d’une boucle', () => {
        const t = createWalkTracker(LOOP, places);
        const s = t.update([LAT, LON + 0.002]); // mi-chemin du 1er côté
        expect(s.off).toBe(false);
        expect(s.done).toBeGreaterThan(130);
        expect(s.done).toBeLessThan(150);
        expect(s.left).toBeCloseTo(t.total - s.done, 3);
        expect(s.next.index).toBe(1);
    });

    it('hors du tracé : progression gelée, distance et direction du tracé', () => {
        const t = createWalkTracker(LOOP, places);
        const before = t.update([LAT, LON + 0.002]);
        const s = t.update([LAT - 0.0011, LON + 0.002]); // ~120 m au sud du 1er côté
        expect(s.off).toBe(true);
        expect(s.offM).toBeGreaterThan(OFF_TRACK_M);
        expect(s.direction).toBe('le nord');
        expect(s.done).toBeCloseTo(before.done, 6);
    });

    it('revient sur le tracé sous 35 m, pas avant (pas de clignotement)', () => {
        const t = createWalkTracker(LOOP, places);
        t.update([LAT, LON + 0.002]);
        expect(t.update([LAT - 0.0006, LON + 0.002]).off).toBe(true);  // ~66 m
        expect(t.update([LAT - 0.0004, LON + 0.002]).off).toBe(true);  // ~44 m : encore hors
        expect(t.update([LAT - 0.0002, LON + 0.0025]).off).toBe(false); // ~22 m : revenu
    });

    it('fin de boucle : avance jusqu’au bout sans repartir à zéro', () => {
        const t = createWalkTracker(LOOP, places);
        [[LAT, LON + 0.002], [LAT + 0.002, LON + 0.004], [LAT + 0.004, LON + 0.002], [LAT + 0.002, LON], [LAT + 0.0003, LON]]
            .forEach(p => t.update(p));
        const s = t.update([LAT, LON]);
        expect(s.left).toBeLessThan(10);
        expect(s.next).toBeNull();
    });

    it('un lieu dépassé le reste, même en tournant autour', () => {
        const t = createWalkTracker(LOOP, places);
        t.update([LAT, LON + 0.002]);
        t.update([LAT + 0.002, LON + 0.004]);
        expect(t.update([LAT + 0.0042, LON + 0.003]).next.index).toBe(2); // ~70 m après le lieu 2
        expect(t.update([LAT + 0.0039, LON + 0.004]).next.index).toBe(2);  // petit recul : reste 2
    });

    it('tracé inutilisable : pas de tableau', () => {
        expect(createWalkTracker([[LAT, LON]], [])).toBeNull();
    });
});

// Le suivi de la nouvelle carte (PR 5, 07/12/2026) : le départ d'abord.
describe('createWalkTracker, guideToStart', () => {
    const linePlaces = [[LAT, LON], [LAT, LON + 0.005], [LAT, LON + 0.01]];

    it('avant le tracé : le départ, à vol d’oiseau, et sa direction', () => {
        const t = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        const s = t.update([LAT, LON - 0.003]); // ~213 m à l'ouest du départ
        expect(s.off).toBe(true);
        expect(s.toStart.m).toBeGreaterThan(200);
        expect(s.toStart.m).toBeLessThan(225);
        expect(s.toStart.direction).toBe("l'est");
        expect(s.toStart.point).toEqual([LAT, LON]);
        expect(s.done).toBe(0);
        expect(s.next).toBeNull();
    });

    it('au départ : plus de guidage, le tableau compte comme d’habitude', () => {
        const t = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        t.update([LAT, LON - 0.003]);
        expect(t.update([LAT, LON - 0.0003]).toStart).toBeNull(); // ~21 m du départ : rejoint
        const s = t.update([LAT, LON + 0.002]);
        expect(s.done).toBeGreaterThan(130);
        expect(s.done).toBeLessThan(150);
        expect(s.next.index).toBe(1);
    });

    it('rejoint loin du départ : le départ reste visé, « Commencer ici » est proposé', () => {
        const t = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        const s = t.update([LAT + 0.0002, LON + 0.006]); // ~22 m au nord, après le lieu 2
        expect(s.toStart.m).toBeGreaterThan(420);
        expect(s.canStartHere).toBe(true);
        expect(s.done).toBe(0);
        expect(s.next).toBeNull();
        // Rejoint près du départ : la marche commence, sans rien demander.
        const n = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        const near = n.update([LAT + 0.0002, LON + 0.0003]); // ~21 m du départ, le long du tracé
        expect(near.toStart).toBeNull();
        expect(near.canStartHere).toBe(false);
        // À 71 m, plus maintenant (100 m jusqu'au 20/12/2026, « lancé trop tôt »).
        const far = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        const s71 = far.update([LAT + 0.0002, LON + 0.001]);
        expect(s71.toStart).not.toBeNull();
        expect(s71.canStartHere).toBe(true);
        // Hors du tracé : plus de « Commencer ici ».
        expect(t.update([LAT - 0.0011, LON + 0.006]).canStartHere).toBe(false);
        expect(t.startHere()).toBe(false);
    });

    it('« Commencer ici » sur un aller simple : compte depuis là jusqu’à l’arrivée', () => {
        const t = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        t.update([LAT + 0.0002, LON + 0.006]);
        expect(t.startHere()).toBe(true);
        const joined = t.update([LAT + 0.0002, LON + 0.006]);
        expect(joined.toStart).toBeNull();
        expect(joined.canStartHere).toBe(false);
        expect(joined.done).toBeCloseTo(0, 6);
        expect(joined.share).toBeCloseTo(0, 6);
        expect(joined.left).toBeGreaterThan(270);
        expect(joined.left).toBeLessThan(295);
        expect(joined.next.index).toBe(2);
        const later = t.update([LAT, LON + 0.008]);
        expect(later.done).toBeGreaterThan(135);
        expect(later.done).toBeLessThan(150);
        expect(later.share).toBeGreaterThan(0.45);
        expect(later.share).toBeLessThan(0.55);
    });

    it('« Commencer ici » sur une boucle : le tour entier, fini où l’on a commencé', () => {
        const loopPlaces = [[LAT, LON], [LAT + 0.004, LON + 0.004], [LAT, LON]]; // départ, coin nord-est, arrivée
        const t = createWalkTracker(LOOP, loopPlaces, { guideToStart: true });
        const full = t.total;
        const here = [LAT + 0.002, LON + 0.004]; // milieu du côté est, en montant
        expect(t.update(here).canStartHere).toBe(true);
        t.startHere();
        const s = t.update(here);
        expect(s.done).toBeCloseTo(0, 3);
        expect(s.left).toBeCloseTo(full, 0);         // le tour entier reste à faire
        expect(s.next.index).toBe(1);                // le coin nord-est, ~222 m plus loin
        expect(s.next.inM).toBeGreaterThan(215);
        expect(s.next.inM).toBeLessThan(230);
        // Le coin passé, puis le côté nord et ouest : le prochain est le départ
        // officiel (n° 1 sur la carte), pas l'arrivée en double.
        [[LAT + 0.004, LON + 0.003], [LAT + 0.004, LON + 0.001], [LAT + 0.002, LON]].forEach(p => t.update(p));
        const back = t.update([LAT + 0.0005, LON]);
        expect(back.next.index).toBe(0);
        // Sur le côté sud, puis remonté jusqu'au point de départ : fini.
        [[LAT, LON + 0.001], [LAT, LON + 0.003], [LAT + 0.001, LON + 0.004]].forEach(p => t.update(p));
        const end = t.update([LAT + 0.0019, LON + 0.004]);
        expect(end.next).toBeNull();
        expect(end.left).toBeLessThan(15);
        expect(end.done).toBeGreaterThan(full - 15);
    });

    it('sorti du tracé ensuite : « hors du tracé », plus le départ', () => {
        const t = createWalkTracker(LINE, linePlaces, { guideToStart: true });
        t.update([LAT, LON + 0.0003]); // ~21 m après le départ : commencé
        t.update([LAT, LON + 0.002]);
        const s = t.update([LAT - 0.0011, LON + 0.002]);
        expect(s.off).toBe(true);
        expect(s.toStart).toBeNull();
    });

    it('sans l’option : pas de départ visé (le suivi d’aujourd’hui)', () => {
        const t = createWalkTracker(LINE, linePlaces);
        expect(t.update([LAT, LON - 0.003]).toStart).toBeNull();
        expect(t.update([LAT + 0.0002, LON + 0.006]).done).toBeGreaterThan(400);
    });
});

// Essai de Stefan à Monceau (20/12/2026) : le départ et l'arrivée d'une boucle
// se touchent. Arrivé au départ par le tracé, puis revenu vers lui ; à la fin,
// continué sur le début du tracé (vers la voiture).
describe('createWalkTracker, départ et arrivée d’une boucle', () => {
    const places = [[LAT, LON], [LAT + 0.004, LON + 0.004], [LAT, LON]];

    it('revenu vers le départ par le tracé : pas « tous les lieux passés »', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        t.update([LAT, LON + 0.0015]);                  // ~107 m le long du 1er côté
        const near = t.update([LAT, LON + 0.00134]);    // ~95 m : plus commencé ici (100 m avant)
        expect(near.toStart).not.toBeNull();
        // Revenu au départ (GPS espacé, d'un coup) : on commence là, au lieu n° 1,
        // et pas à la fin de la boucle (« 4,1 km faits · tous les lieux passés »).
        const back = t.update([LAT + 0.00005, LON]);
        expect(back.toStart).toBeNull();
        expect(back.done).toBeLessThan(10);
        expect(back.left).toBeGreaterThan(t.total - 10);
        expect(back.next.index).toBe(0);
        // Puis la marche, normalement.
        const s = t.update([LAT, LON + 0.002]);
        expect(s.done).toBeGreaterThan(100);
        expect(s.done).toBeLessThan(150);
        expect(s.next.index).toBe(1);
    });

    it('un grand recul n’est pas suivi : la progression attend', () => {
        const t = createWalkTracker(LOOP, places);
        t.update([LAT, LON + 0.001]);
        const ahead = t.update([LAT, LON + 0.003]);   // ~213 m
        const back = t.update([LAT, LON + 0.0015]);   // ~107 m : 106 m en arrière d'un coup
        expect(back.done).toBeCloseTo(ahead.done, 6);
        expect(back.off).toBe(false);
        const again = t.update([LAT, LON + 0.0035]);  // revenu, et plus loin
        expect(again.done).toBeGreaterThan(ahead.done);
    });

    it('à l’arrivée, continué sur le début du tracé : la marche ne recommence pas', () => {
        const t = createWalkTracker(LOOP, places);
        [[LAT, LON + 0.002], [LAT + 0.002, LON + 0.004], [LAT + 0.004, LON + 0.002], [LAT + 0.002, LON], [LAT + 0.0005, LON]]
            .forEach(p => t.update(p));
        const end = t.update([LAT + 0.0001, LON]);
        expect(end.left).toBeLessThan(15);
        // Vers la voiture, sur le 1er côté : 30 m, 70 m, 100 m après le départ.
        for (const lon of [LON + 0.0004, LON + 0.001, LON + 0.0014]) {
            const s = t.update([LAT, lon]);
            expect(s.done).toBeGreaterThan(t.total - 120);
            expect(s.next).toBeNull();
        }
    });
});

// 28/12/2026 : parti à l'envers sur une boucle, le tableau la croyait finie.
describe('createWalkTracker, parti à l’envers', () => {
    const places = [[LAT, LON], [LAT + 0.004, LON + 0.004], [LAT + 0.004, LON], [LAT, LON]];
    const walk = (t, points) => points.map(p => t.update(p)).at(-1);
    const back = [[LAT, LON], [LAT + 0.0002, LON], [LAT + 0.0004, LON], [LAT + 0.0007, LON]]; // ~77 m vers le nord

    it('la progression attend, puis la question vient ; rien ne bascule tout seul', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        const early = walk(t, back.slice(0, 3)); // ~44 m
        expect(early.askReverse).toBe(false);
        expect(early.done).toBeLessThan(5);
        const s = t.update(back[3]);
        expect(s.askReverse).toBe(true);
        expect(s.next).not.toBeNull();
        expect(t.update([LAT + 0.002, LON]).done).toBeLessThan(5);
    });

    it('« Oui » : le tracé et les lieux se retournent, avec leurs numéros, jusqu’au bout', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        walk(t, back);
        expect(t.reverse()).toBe(true);
        expect(t.reversed).toBe(true);
        const s = t.update(back[3]);
        expect(s.askReverse).toBe(false);
        expect(s.done).toBeGreaterThan(70);
        expect(s.done).toBeLessThan(85);
        expect(s.next.index).toBe(2); // le coin nord-ouest, n° 3 sur la carte
        expect(walk(t, [[LAT + 0.003, LON], [LAT + 0.004, LON + 0.001], [LAT + 0.004, LON + 0.002]]).next.index).toBe(1);
        const end = walk(t, [[LAT + 0.003, LON + 0.004], [LAT + 0.001, LON + 0.004], [LAT, LON + 0.002], [LAT, LON + 0.0001]]);
        expect(end.next).toBeNull();
        expect(end.left).toBeLessThan(15);
    });

    it('« Non » : la question ne revient pas ; revenu dans le bon sens, la marche reprend', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        walk(t, back);
        t.keepWay();
        const s = t.update([LAT + 0.0012, LON]);
        expect(s.askReverse).toBe(false);
        expect(s.done).toBeLessThan(5);
        const on = walk(t, [[LAT + 0.0005, LON], [LAT, LON], [LAT, LON + 0.001]]);
        expect(on.done).toBeGreaterThan(60);
        expect(on.next.index).toBe(1);
        expect(t.reverse()).toBe(false);
    });

    it('plus loin, revenir sur ses pas ne pose pas la question', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        walk(t, [[LAT, LON], [LAT, LON + 0.0015], [LAT, LON + 0.003]]);
        const s = walk(t, [[LAT, LON + 0.0015], [LAT, LON], [LAT + 0.0005, LON], [LAT + 0.001, LON]]);
        expect(s.askReverse).toBe(false);
    });

    it('après « Commencer ici », sur une boucle comme sur un aller simple', () => {
        const loop = createWalkTracker(LOOP, places, { guideToStart: true });
        loop.update([LAT, LON + 0.003]);
        loop.startHere();
        expect(walk(loop, [[LAT, LON + 0.003], [LAT, LON + 0.0025], [LAT, LON + 0.0018]]).askReverse).toBe(true);
        loop.reverse();
        expect(loop.update([LAT, LON + 0.0018]).next.index).toBe(0);
        const line = createWalkTracker(LINE, [[LAT, LON], [LAT, LON + 0.005], [LAT, LON + 0.01]], { guideToStart: true });
        line.update([LAT, LON + 0.007]);
        line.startHere();
        expect(walk(line, [[LAT, LON + 0.007], [LAT, LON + 0.0065], [LAT, LON + 0.006]]).askReverse).toBe(true);
        line.reverse();
        const s = line.update([LAT, LON + 0.006]);
        expect(s.next.index).toBe(1);
        expect(s.left).toBeGreaterThan(415);
        expect(s.left).toBeLessThan(435); // jusqu'au départ du circuit
    });

    it('un bout pris à l’aller et au retour ne dit rien : la question vient quand les chemins se séparent', () => {
        const stem = [LAT, LON + 0.003]; // 213 m, puis une boucle
        const lolly = [[LAT, LON], stem, [LAT, LON + 0.006], [LAT + 0.004, LON + 0.006], [LAT + 0.004, LON + 0.003], stem, [LAT, LON]];
        const t = createWalkTracker(lolly, [[LAT, LON], [LAT + 0.004, LON + 0.006], [LAT, LON]], { guideToStart: true });
        const s = walk(t, [[LAT, LON], [LAT, LON + 0.0015], stem]);
        expect(s.askReverse).toBe(false);
        expect(s.done).toBeGreaterThan(200);
        expect(walk(t, [[LAT + 0.0005, LON + 0.003], [LAT + 0.001, LON + 0.003]]).askReverse).toBe(true);
    });

    it('la position perdue au début, retrouvée loin : pas de question à qui va dans le bon sens', () => {
        const t = createWalkTracker(LOOP, places, { guideToStart: true });
        const s = walk(t, [[LAT, LON], [LAT, LON + 0.0005], [LAT + 0.003, LON], [LAT + 0.0025, LON]]);
        expect(s.askReverse).toBe(false);
        expect(s.left).toBeLessThan(290);
    });
});

// 28/12/2026 : au retour d'une impasse, l'aller et le retour sont aussi proches ;
// la progression suivait l'aller à reculons.
describe('createWalkTracker, demi-tour au bout d’une impasse', () => {
    const FORK = [LAT, LON + 0.004];         // 284 m après le départ
    const TIP = [LAT + 0.002, LON + 0.004];  // impasse de 221 m, vers le nord
    const END = [LAT, LON + 0.008];
    const track = [[LAT, LON], FORK, TIP, FORK, END];
    const places = [[LAT, LON], TIP, END];
    // Une position tous les ~5,5 m, avec un écart de quelques mètres.
    const to = (a, b) => {
        const n = Math.ceil(Math.hypot((b[0] - a[0]) * 110540, (b[1] - a[1]) * 71000) / 5.5);
        return Array.from({ length: n }, (_, i) => [
            a[0] + (b[0] - a[0]) * (i + 1) / n + (i % 3 - 1) * 0.00002,
            a[1] + (b[1] - a[1]) * (i + 1) / n + (i % 2) * 0.00003,
        ]);
    };
    const walk = (t, points) => points.map(p => t.update(p)).at(-1);
    const start = () => {
        const t = createWalkTracker(track, places, { guideToStart: true });
        t.update([LAT, LON]);
        return t;
    };

    it('au retour, la distance continue d’avancer', () => {
        const t = start();
        const tip = walk(t, [...to([LAT, LON], FORK), ...to(FORK, TIP)]);
        const back = walk(t, to(TIP, [LAT + 0.001, LON + 0.004])); // 111 m sur le retour
        expect(back.done - tip.done).toBeGreaterThan(90);
        expect(back.done - tip.done).toBeLessThan(130);
        expect(back.next.index).toBe(2);
        const end = walk(t, [...to([LAT + 0.001, LON + 0.004], FORK), ...to(FORK, END)]);
        expect(end.left).toBeLessThan(15);
    });

    it('revenu un peu sur ses pas, puis reparti : la distance recule, puis reprend', () => {
        const t = start();
        const half = [LAT + 0.001, LON + 0.004], less = [LAT + 0.0006, LON + 0.004];
        const at = walk(t, [...to([LAT, LON], FORK), ...to(FORK, half)]).done;
        expect(walk(t, to(half, less)).done).toBeLessThan(at - 30);
        const tip = walk(t, to(less, TIP));
        expect(tip.done).toBeGreaterThan(490);
        expect(tip.done).toBeLessThan(515);
    });

    it('l’impasse quittée avant son bout : la marche continue après elle', () => {
        const t = start();
        const near = [LAT + 0.0015, LON + 0.004]; // 55 m avant le bout
        const s = walk(t, [...to([LAT, LON], FORK), ...to(FORK, near), ...to(near, FORK), ...to(FORK, [LAT, LON + 0.005])]);
        expect(s.next.index).toBe(2);
        expect(s.left).toBeGreaterThan(195);
        expect(s.left).toBeLessThan(230);
    });
});
