// mobile-state.js
// État partagé entre tous les modules mobile — getters/setters + utilitaires purs
// Ce module n'importe RIEN des autres modules mobile (couche de base, zéro dépendance circulaire).

// ─── État partagé ─────────────────────────────────────────────────────────────

let currentView = 'circuits';
// Tri choisi : proximity_asc | dist_asc | dist_desc | verified_first (legacy :
// date_desc | date_asc). Par défaut « Proximité », qui s'applique comme « Court »
// tant qu'il n'y a pas de point de départ (getEffectiveSort, mobile-circuits.js).
export const DEFAULT_MOBILE_SORT = 'proximity_asc';
let mobileSort = DEFAULT_MOBILE_SORT;
let mobileCurrentPage = 1;
let _allCircuitsOrdered = []; // Liste ordonnée pour le swipe entre circuits

// ─── Getters / Setters ────────────────────────────────────────────────────────

export function getCurrentView() { return currentView; }
export function setCurrentView(v) {
    currentView = v;
    // La bande de filtres n'appartient qu'à la liste « Mes Circuits ».
    if (v !== 'circuits') setMobileFilterStrip('');
}

export function getMobileSort() { return mobileSort; }
export function setMobileSort(s) { mobileSort = s; }

export function getMobileCurrentPage() { return mobileCurrentPage; }
export function setMobileCurrentPage(p) { mobileCurrentPage = p; }

export function getAllCircuitsOrdered() { return _allCircuitsOrdered; }
export function setAllCircuitsOrdered(arr) { _allCircuitsOrdered = arr; }

// ─── Utilitaires purs (aucune dépendance externe) ────────────────────────────

// ─── Affichage mobile ou bureau ──────────────────────────────────────────────
// Deux interfaces distinctes, construites UNE fois au démarrage (main.js) : la
// carte n'existe pas en mobile, la liste mobile n'existe pas en bureau. Le CSS
// qui choisit l'une ou l'autre (base.css, mobile-follow.css) emploie EXACTEMENT
// ces deux requêtes — garde : tests/layout_mode_css.test.js.
// Mobile = fenêtre étroite, OU écran tactile de faible hauteur : un téléphone
// tourné en paysage (390 à 430 px de haut pour 844 à 932 de large) garde
// l'affichage mobile ; une tablette en paysage (600 px de haut et plus) passe
// en bureau.
export const MOBILE_LAYOUT_QUERY = '(max-width: 768px), (pointer: coarse) and (max-height: 500px)';
// Complément exact de MOBILE_LAYOUT_QUERY (« pas tactile » = pointer fine ou none).
export const DESKTOP_LAYOUT_QUERY = '(min-width: 769px) and (pointer: fine), (min-width: 769px) and (pointer: none), (min-width: 769px) and (min-height: 501px)';

/** La fenêtre, telle qu'elle est maintenant, appelle-t-elle l'affichage mobile ? */
export function matchesMobileLayout() {
    if (typeof window.matchMedia === 'function') {
        return window.matchMedia(MOBILE_LAYOUT_QUERY).matches;
    }
    return window.innerWidth <= 768; // jsdom (tests) : pas de matchMedia
}

// Décision prise au démarrage (lockLayoutMode), null avant.
let lockedMobileLayout = null;

/**
 * Fixe l'affichage pour toute la durée de la page (appelé une fois par main.js)
 * et le renvoie : true = mobile.
 */
export function lockLayoutMode() {
    lockedMobileLayout = matchesMobileLayout();
    return lockedMobileLayout;
}

/**
 * Vue mobile ? Après le démarrage : l'affichage CONSTRUIT, même si la fenêtre a
 * changé de taille depuis — relire la largeur ferait rendre une fiche dans un
 * conteneur que l'interface en place n'a pas (cf. layout-reload-prompt.js).
 * Avant (ou sans) lockLayoutMode : l'état courant de la fenêtre.
 */
export function isMobileView() {
    return lockedMobileLayout ?? matchesMobileLayout();
}

/** Animation de transition d'entrée sur un conteneur.
 *
 * Retire la classe `view-enter` après la fin de l'animation pour éviter
 * qu'un transform identity persistant (effet de `animation-fill-mode: both`
 * combiné à `to { transform: none }`, que le browser calcule comme
 * `matrix(1, 0, 0, 1, 0, 0)` non-none) crée un containing block qui casse
 * `position: fixed` des descendants — bug observé sur la mini-barre POI mobile
 * qui scrollait avec le contenu au lieu de rester collée en bas.
 */
export function animateContainer(container) {
    container.classList.remove('view-enter');
    void container.offsetWidth; // reflow pour relancer l'animation CSS
    container.classList.add('view-enter');
    container.addEventListener('animationend', () => {
        container.classList.remove('view-enter');
    }, { once: true });
}

// ─── Helpers slots mobile (refonte structurelle, étape 2) ───────────────────
// Pattern : #mobile-container flex column avec 3 slots (header/content/footer).
// Le footer-slot contient #mobile-view-footer (caché si vide) + #mobile-dock.
// Quand une vue veut un footer custom (boutons Partager/GPX, mini-barre POI),
// elle appelle setMobileViewFooter() qui remplit le view-footer ET masque
// automatiquement le dock via CSS (sélecteur `:not(:empty) ~ #mobile-dock`).

/** Remplit le slot header mobile avec le HTML d'une vue. Vide = slot caché. */
export function setMobileHeaderSlot(html) {
    const slot = document.getElementById('mobile-header-slot');
    if (slot) slot.innerHTML = html || '';
}

/** Vide le slot header mobile (équivalent setMobileHeaderSlot('')). */
export function clearMobileHeaderSlot() {
    setMobileHeaderSlot('');
}

/** Remplit le view-footer mobile (footer custom de la vue). Le dock est
 *  automatiquement masqué tant que le view-footer n'est pas vide.
 *  Passer null/'' restaure le dock. */
export function setMobileViewFooter(html) {
    const slot = document.getElementById('mobile-view-footer');
    if (slot) slot.innerHTML = html || '';
}

/** Vide le view-footer mobile → restaure automatiquement le dock. */
export function clearMobileViewFooter() {
    setMobileViewFooter('');
}

/** Bande « Filtres actifs » au-dessus du dock (vue Mes Circuits). Vide =
 *  cachée. */
export function setMobileFilterStrip(html) {
    const strip = document.getElementById('mobile-filter-strip');
    if (!strip) return;
    strip.innerHTML = html || '';
    strip.hidden = !html;
}

/** Reset des slots dynamiques (header + view-footer + bande de filtres). À
 *  appeler avant de switcher de vue pour partir d'un état propre. */
export function resetMobileSlots() {
    clearMobileHeaderSlot();
    clearMobileViewFooter();
    setMobileFilterStrip('');
}

// ─── Navigation historique mobile (pattern proactif C7) ──────────────────────
// Chaque navigation descendante pousse une entrée d'historique avec un hash
// distinct. Le Back Android pop alors cette entrée et popstate fire dans
// mobile-nav.js — le handler lit l'état de l'app et rend le niveau ad hoc
// sans rien re-pousser (évite le lock Chrome Android mid-popstate).
//
// Niveaux :
//   racine (circuits)          : pas de hash
//   circuit-details (POIs)     : #c
//   poi (fiche)                : #p
//   search/actions/add-poi     : #<view>
export function pushMobileLevel(levelHash) {
    if (!isMobileView()) return;
    const current = location.hash || '';
    const target = levelHash ? `#${levelHash}` : '';
    if (current === target) return;
    try {
        history.pushState(
            { hwLevel: levelHash || 'root' },
            '',
            target || (location.pathname + location.search)
        );
    } catch (err) {
        // En cas d'erreur (quota, mode sandboxé…), on laisse tomber sans casser.
        console.warn('[mobile-state] pushMobileLevel failed', err);
    }
}

// Remplace l'entrée courante au lieu d'empiler : la page d'un circuit choisi
// dans la recherche de la carte d'essai prend la place de l'entrée #recherche
// (mobile-map.js), comme la fiche prend celle de l'aperçu.
export function replaceMobileLevel(levelHash) {
    if (!isMobileView()) return;
    const target = levelHash ? `#${levelHash}` : (location.pathname + location.search);
    try {
        history.replaceState({ hwLevel: levelHash || 'root' }, '', target);
    } catch (err) {
        console.warn('[mobile-state] replaceMobileLevel failed', err);
    }
}
