// place-photo.js — la photo qui représente un lieu.
//
// Une seule règle pour la fiche, l'aperçu du téléphone et, quand elle existera,
// l'infobulle du PC (décision de Stefan du 05/12/2026 : « les photos de l'aperçu
// et de l'infobulle suivent la règle de la fiche »). Dans cet ordre :
//   1. la photo publiée : la première de `photos` (overlay compris) ;
//   2. à défaut, la photo pas encore publiée : en attente de publication pour
//      l'admin, perso pour un visiteur (ses photos à lui, sur son appareil) ;
//   3. à défaut, pour l'admin seul, la première photo de travail (work-photos.js).
//      Une photo d'autrui : qui l'affiche la marque toujours (cadre en tirets,
//      puce « Photo de travail »), pour qu'elle ne passe jamais pour une photo
//      publiée. Un visiteur n'en voit jamais : il n'a ni ses références ni
//      l'accès au dépôt privé.
// Un seul étage à la fois : « le provisoire s'efface devant le définitif ».
//
// Le premier étage se lit tout de suite (publishedPhotos) : la fiche et l'aperçu
// le rendent sans attendre. Les deux autres lisent l'appareil, et le réseau pour
// une photo de travail jamais affichée sur cet appareil (unpublishedPhoto).
import { state } from './state.js';
import { getPoiProp } from './utils.js';
import { getPoiPhotos, getPendingAdminPhotos } from './database.js';
import { getWorkPhotosById, loadWorkPhotoBlob } from './work-photos.js';

/**
 * Photos publiées d'un lieu, overlay compris ; la première est sa photo.
 * @param {object} feature
 * @returns {Array<string>} toujours un tableau
 */
export function publishedPhotos(feature) {
    const photos = getPoiProp(feature, 'photos');
    return Array.isArray(photos) ? photos : [];
}

/**
 * Adresses des photos publiées d'un lieu, sans doublon ni ancienne photo base64 :
 * ce que montrent la grille et la fenêtre d'import. Une photo retirée, pas encore
 * publiée, n'y revient pas (avant le 30/12/2026, l'union avec la carte en ligne la
 * faisait réapparaître, et un nouvel enregistrement la remettait).
 * @param {object} feature
 * @returns {string[]}
 */
export function publishedPhotoUrls(feature) {
    return [...new Set(publishedPhotos(feature).filter(p => typeof p === 'string' && !p.startsWith('data:')))];
}

/**
 * À défaut de photo publiée : la photo pas encore publiée, puis, pour l'admin
 * seul, la première photo de travail. `count` : nombre de photos de cet étage.
 * null s'il n'y a rien, ou si la seule photo est une photo de travail jamais
 * affichée sur cet appareil et qu'on est hors-ligne.
 * @param {string} poiId
 * @returns {Promise<{kind: 'local'|'work', blob: Blob, count: number} | null>}
 */
export async function unpublishedPhoto(poiId) {
    const mapId = state.currentMapId;
    if (!mapId || !poiId) return null;

    const items = state.isAdmin
        ? await getPendingAdminPhotos(mapId, poiId)
        : await getPoiPhotos(mapId, poiId);
    const local = (items || []).filter(item => item?.blob);
    if (local.length > 0) return { kind: 'local', blob: local[0].blob, count: local.length };

    if (!state.isAdmin) return null;
    const paths = getWorkPhotosById(poiId);
    if (paths.length === 0) return null;
    const blob = await loadWorkPhotoBlob(paths[0]);
    return blob ? { kind: 'work', blob, count: paths.length } : null;
}
