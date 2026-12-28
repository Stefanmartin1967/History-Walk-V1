// compare-steps.js — la liste des lieux change pendant que le panneau
// « Itinéraire » est ouvert (28/12/2026, demande de Stefan : ajouter un lieu
// oublié sans fermer le panneau). Avant, un lieu retiré le fermait et perdait
// les points de passage pas encore enregistrés.
//
// Calculs seulement : où vont les points de passage, et quels passages déjà
// tracés restent bons. Le panneau (circuit-compare.js) fait le reste.

import { draftToSaved, passageKeys, remapWaypoints, savedToBySeg } from './circuit-waypoints.js';

const flat = (bySeg) => Object.keys(bySeg).map(Number).sort((a, b) => a - b)
    .flatMap(seg => bySeg[seg].map(p => ({ seg, lat: p.lat, lng: p.lng })));

/**
 * Les points de passage, reportés sur la nouvelle liste de lieux (mêmes règles
 * que les points enregistrés : circuit-waypoints.js).
 *
 * `base` est la liste d'avant une suite de changements où aucun point n'a été
 * touché : repartir d'elle rend ses points à une étape retirée puis remise, ou
 * à un lieu ajouté puis mis à la fin. On garde ce qui conserve le plus de points.
 *
 * @typedef {{ids: string[], points: {seg:number, lat:number, lng:number}[], segments?: Object[]|null}} Steps
 * @param {Steps} current
 * @param {Steps} base
 * @param {{ids: string[], anchors: number[][]}} next  anchors : [lon, lat] de chaque lieu
 * @returns {{seg:number, lat:number, lng:number}[]} dans l'ordre du parcours
 */
export function carryPoints(current, base, next) {
    const from = (steps) => flat(savedToBySeg(
        remapWaypoints(draftToSaved(steps.points, steps.ids), { ids: steps.ids, segments: steps.segments || undefined }, next),
        next.ids,
    ));
    const a = from(base);
    if (base === current) return a;
    const b = from(current);
    return b.length > a.length ? b : a;
}

/**
 * Pour chaque passage de la nouvelle liste, le rang de l'ancien passage dont le
 * tracé reste bon (mêmes deux lieux, mêmes points), ou -1 s'il est à calculer.
 * @param {Steps} prev
 * @param {Steps} next
 */
export function keptPassages(prev, next) {
    const pts = (steps, seg) => JSON.stringify(steps.points.filter(p => p.seg === seg)
        .map(p => [p.lat.toFixed(6), p.lng.toFixed(6)]));
    const prevKeys = passageKeys(prev.ids);
    return passageKeys(next.ids).map((key, seg) => {
        const old = prevKeys.indexOf(key);
        return old >= 0 && pts(prev, old) === pts(next, seg) ? old : -1;
    });
}
