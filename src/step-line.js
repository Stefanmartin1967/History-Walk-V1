// step-line.js — la ligne sous le nom d'un lieu, dans la liste des étapes d'un
// circuit : « Charleroi · Curiosité », comme dans la recherche (31/12/2026).
//
// Le nom d'un lieu ne répète plus sa zone entre parenthèses : c'est cette ligne
// qui la dit. La catégorie n'y est que si le nom ne la dit pas déjà. Source
// unique des trois listes : circuit-view.js (PC), circuit-screen.js et
// compose-drawer.js (téléphone).

import { isCategoryInName } from './data.js';
import { getStepCategoryDisplay } from './poi-icons.js';
import { getDerivedZone } from './utils.js';

// Ce que getDerivedZone répond quand elle ne sait pas.
const NO_ZONE = new Set(['', 'A définir', 'Hors zone']);

/** « Charleroi · Curiosité », « Montignies-sur-Sambre » ou, sans zone, « Curiosité ». */
export function stepLine(feature) {
    const zone = String(getDerivedZone(feature) || '').trim();
    const { label } = getStepCategoryDisplay(feature);
    return [
        NO_ZONE.has(zone) ? '' : zone,
        isCategoryInName(feature, label) ? '' : label,
    ].filter(Boolean).join(' · ');
}
