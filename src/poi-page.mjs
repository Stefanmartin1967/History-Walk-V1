// poi-page.mjs — la page web d'un lieu : qui en a une, et à quelle adresse.
// Source unique, partagée par le générateur (scripts/generate-poi-pages.mjs) et
// le bouton « Partager le lieu » de la fiche (share-place.js, 27/12/2026).

export const MIN_DESCRIPTION_CHARS = 80;

/** kebab-case sans diacritiques. Repli sur le HW_ID si le nom ne produit rien
 *  (nom 100 % arabe par ex.) — une URL vide n'est pas une URL. */
export function slugify(name, fallback = '') {
    const slug = String(name ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return slug || String(fallback).toLowerCase();
}

/** Éligibilité SEO : une vraie description (pas de thin content), ET
 *  explicitement publiée (`descriptionPublic`, défaut OFF — cf. richEditor.js
 *  / templates.js). Sans ce flag, c'est un brouillon de travail, pas indexable.
 *  Jamais pour un lieu « Caché aux visiteurs » (`introuvableCarte`) : l'app
 *  le masque au visiteur (carte et recherche, cf. isHiddenUnconfirmed dans
 *  src/data.js), une page publique le lui montrerait quand même. */
export function isEligible(feature) {
    if (feature?.properties?.introuvableCarte) return false;
    if (!feature?.properties?.descriptionPublic) return false;
    const desc = (feature?.properties?.description || '').trim();
    return desc.length >= MIN_DESCRIPTION_CHARS;
}

/** Slugs uniques pour une liste de features (suffixe -2, -3… en cas de
 *  collision de noms). Retourne Map<HW_ID, slug>. */
export function assignSlugs(features) {
    const used = new Set();
    const map = new Map();
    for (const f of features) {
        const hwId = f.properties.HW_ID;
        const base = slugify(f.properties['Nom du site FR'], hwId);
        let slug = base;
        for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
        used.add(slug);
        map.set(hwId, slug);
    }
    return map;
}
