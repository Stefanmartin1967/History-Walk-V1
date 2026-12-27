// legal-modal.js
// Modale "Mentions légales" — point unique de vérité juridique de l'application
// (étape 2 de la protection juridique). Accessible depuis le menu Outils desktop
// et le menu mobile.
//
// Utilise le système HW Modal V2 (variante md, icône scale, sans footer :
// fermeture via croix uniquement — info-only, pas d'action explicite).

import { openHwModal } from './modal.js';
import { CONTACT_EMAIL } from './config.js';

const COPYRIGHT_YEAR = 2026;
const COPYRIGHT_HOLDER = 'Stefan Martin';

export function showLegalNoticeModal() {
    const body = `
        <p>© ${COPYRIGHT_YEAR} ${COPYRIGHT_HOLDER} — Heripia.<br>
            Tous droits réservés.</p>

        <h3>Propriété intellectuelle</h3>
        <p>Les textes, les photos et les circuits publiés par Heripia sont l'œuvre de
            ${COPYRIGHT_HOLDER}, sauf mention contraire. Tous droits réservés.</p>
        <p>Vous pouvez partager un lien vers Heripia et citer un court extrait, en indiquant
            « Heripia » et un lien vers la page. Toute autre reproduction demande un accord écrit.</p>
        <p>L'utilisation de ces contenus pour entraîner des systèmes d'intelligence artificielle
            est refusée. Les moteurs de recherche et les assistants qui citent Heripia avec un
            lien sont les bienvenus.</p>
        <p>Certaines informations viennent de personnes qui ont accepté qu'Heripia les utilise.
            Leur accord vaut pour Heripia seulement : pour reprendre leur travail, adressez-vous
            à elles. Les sources sont indiquées sur chaque fiche.</p>

        <h3>Données des lieux</h3>
        <p>Les noms, positions et types des lieux, ainsi que les tracés des circuits, s'appuient
            en partie sur <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>,
            © les contributeurs d'OpenStreetMap. Ces données sont disponibles sous licence
            <a href="https://opendatacommons.org/licenses/odbl/" target="_blank" rel="noopener noreferrer">ODbL</a>.
            Les descriptions et les photos n'en font pas partie.</p>

        <h3>Fonds de carte</h3>
        <p>Les fonds de carte « Voyager » (par défaut, rendu par
            <a href="https://carto.com/" target="_blank" rel="noopener noreferrer">CARTO</a>),
            « Plan » et « Plan (FR) » (rendu par
            <a href="https://www.openstreetmap.fr/" target="_blank" rel="noopener noreferrer">OpenStreetMap France</a>)
            utilisent les données d'<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors,
            sous licence ODbL (Open Database License). Ces données restent la propriété de
            leurs contributeurs et ne sont pas couvertes par la licence du présent projet.</p>
        <p>La vue « Satellite » vient d'<a href="https://www.esri.com/" target="_blank" rel="noopener noreferrer">Esri</a>
            (images : Esri, Vantor, Earthstar Geographics et GIS User Community ; noms : Esri, TomTom,
            Garmin, FAO, NOAA, USGS, OpenStreetMap contributors et GIS User Community), selon les
            <a href="https://www.esri.com/en-us/legal/overview" target="_blank" rel="noopener noreferrer">conditions d'utilisation d'Esri</a>.
            Ce contenu reste la propriété d'Esri et de ses fournisseurs.</p>

        <h3>Confidentialité et conditions</h3>
        <p>Heripia ne collecte aucune donnée personnelle. Le détail est dans les
            <a href="confidentialite.html" target="_blank" rel="noopener">Règles de confidentialité</a>
            et les <a href="conditions.html" target="_blank" rel="noopener">Conditions d'utilisation</a>.</p>

        <h3>Contact</h3>
        <p>Pour toute question juridique, demande de licence ou signalement,
            contactez :<br>
            <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></p>
    `;

    return openHwModal({
        size: 'md',
        variant: 'default',
        icon: 'scale',
        title: 'Mentions légales',
        body,
        // footer: false → pas de bouton "Fermer" redondant avec la croix.
        // L'utilisateur ferme via la croix du header, le clic sur le backdrop ou Escape.
        footer: false,
    });
}
