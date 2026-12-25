// step-place.js
// =============================================================================
// Où ranger un lieu qu'on ajoute à un circuit (décidé avec Stefan le
// 25/12/2026 : « l'appli choisit ») : là où il allonge le moins la marche, à vol
// d'oiseau.
//   - à la fin par défaut : on choisit souvent ses lieux dans l'ordre de marche ;
//   - entre deux étapes seulement si c'est nettement plus court ;
//   - jamais avant le départ.
// =============================================================================

import { getOrthodromicDistance } from './utils.js';

// « Nettement » : au moins deux fois moins de détour, et 100 m de gagnés.
const RATIO = 0.5;
const GAIN_M = 100;

/**
 * @param {object[]} steps les étapes, sans le retour au départ
 * @param {object} feature le lieu à ajouter
 * @param {boolean} loop
 * @returns {{index: number, atEnd: boolean, added: number, total: number}} son
 *   rang (de 0), ce qu'il ajoute et la nouvelle longueur, en mètres
 */
export function bestPlace(steps, feature, loop) {
    const length = (list) => getOrthodromicDistance(loop && list.length > 1 ? [...list, list[0]] : list);
    const before = length(steps);
    const at = (index) => {
        const total = length([...steps.slice(0, index), feature, ...steps.slice(index)]);
        return { index, atEnd: index === steps.length, added: Math.max(0, total - before), total };
    };
    const end = at(steps.length);
    let best = end;
    for (let i = 1; i < steps.length; i++) {
        const place = at(i);
        if (place.added < best.added) best = place;
    }
    return best.added <= end.added * RATIO && end.added - best.added >= GAIN_M ? best : end;
}
