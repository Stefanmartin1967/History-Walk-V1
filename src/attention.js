// attention.js — le point sur la roue dentée (« Outils » sur PC, « Menu » du
// dock sur téléphone) : quelque chose attend le user. Plusieurs sources le
// partagent (20/11/2026) : fiches officielles mises à jour (bleu) et textes
// modifiés sur deux appareils (ambre, synchro Google). Un seul point ; ambre
// dès qu'un texte attend un choix. Sur téléphone, il est aussi sur « Menu » du
// dock de la carte, l'écran d'ouverture depuis la PR 8.

const sources = new Map(); // nom → ton ('info' | 'choose')

/**
 * @param {string} source  qui demande l'attention
 * @param {boolean} on
 * @param {'info'|'choose'} [tone]
 */
export function setAttention(source, on, tone = 'info') {
    if (on) sources.set(source, tone); else sources.delete(source);
    for (const el of [
        document.getElementById('btn-tools-menu'),
        document.querySelector('.mobile-nav-btn[data-view="actions"]'),
        document.getElementById('mmap-dock-menu'),
    ]) {
        markAttention(el);
    }
}

/**
 * Le point sur un bouton Menu créé après coup (le dock de la carte, refait à
 * chaque ouverture, mobile-map.js).
 * @param {HTMLElement|null} el
 */
export function markAttention(el) {
    if (!el) return;
    const any = sources.size > 0;
    el.classList.toggle('has-attention', any);
    el.classList.toggle('has-attention--choose', any && [...sources.values()].includes('choose'));
}
