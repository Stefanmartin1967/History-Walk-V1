// help-content.js
// ============================================================================
// Contenu d'aide « Importer des photos ».
// Source unique : docs/aide-import-photos.md.
// Conventions de rédaction : cf. mémoire « feedback_doc_writing_conventions »
//   (Heripia · cliquer [PC] · importer/déposer · « et/ou » · phrases courtes ·
//    concret · vocabulaire technique juste · actif + « à vous de valider » · « • »).
//
// Chaque export est un « point d'aide » au format attendu par help-popover.js :
//   { title, html }  ou  { title, intro, schema, sections, footnote }
// ============================================================================

// — Fragments « Préparer ses photos » (réutilisés : format + position) —
const BLOC_FORMAT = `
    <p><strong>JPEG et HEIC.</strong> <span class="help-muted">Heripia accepte les deux :
    les photos HEIC d'iPhone sont converties automatiquement à l'import.</span></p>`;

const BLOC_POSITION = `
    <p>Activez la <strong>localisation de votre appareil photo</strong>
    <em>avant votre voyage</em> : Heripia place alors vos photos toutes seules sur
    la carte.</p>
    <div class="help-callout" data-tone="warn">
        Les photos reçues par messagerie, ou téléchargées du web, perdent souvent
        leur position : elles arriveront « <strong>À rattacher</strong> » (à relier
        à un lieu à la main).
    </div>`;

/* === ANCRE — « ? » Format (chip « JPEG » de l'en-tête) === */
export const HELP_FORMAT = {
    title: 'Format des photos',
    html: BLOC_FORMAT,
};

/* === ANCRE — « ? » 120 m (distance affichée d'un groupe rattaché) === */
export const HELP_DISTANCE = {
    title: 'Regroupement par lieu',
    html: `
        <p>La distance entre vos photos et le lieu connu le plus proche.</p>
        <p>En dessous de <strong>120&nbsp;m</strong>, Heripia <strong>regroupe
        automatiquement</strong> les photos sur ce lieu et vous les propose
        <span class="help-muted">(à vous de valider)</span>.</p>
        <p class="help-muted">Au-delà, les photos restent « Sans lieu » (prises en
        chemin) — vous pouvez toujours les rattacher à la main.</p>`,
};

/* === ANCRE — « ? » sur le badge « À rattacher » / « Sans lieu » === */
export const HELP_HORS_POI = {
    title: '« Sans lieu » et « À rattacher »',
    html: `
        <p><strong>Sans lieu</strong> : photos prises en chemin, sans lieu connu à
        proximité.</p>
        <p><strong>À rattacher</strong> <span class="help-muted">(ambre)</span> : soit
        un lieu connu est à portée (≤ 300 m), soit la photo n'a pas de position — à
        vous de choisir le lieu (menu « Rattacher à un lieu… »).</p>
        <p class="help-muted">Sans position : activez la localisation de votre appareil
        photo avant de partir (voir le guide « ? » en haut).</p>
        <div class="help-callout" data-tone="warn">
            <strong>Une photo non rattachée à un lieu n'est pas enregistrée dans
            Heripia.</strong> Pour la garder : rattachez-la à un lieu, ou téléchargez
            le ZIP.
        </div>`,
};

/* === ANCRE — « ? » sur le bouton « Créer un lieu » === */
export const HELP_CREATE = {
    title: 'Créer un lieu',
    html: `
        <p>Crée un <strong>nouveau lieu</strong> dans Heripia à partir de ces photos,
        à leur position. À utiliser quand l'endroit photographié
        <strong>n'existe pas encore</strong> dans Heripia.</p>
        <p class="help-muted">Si le lieu existe déjà, préférez
        « Rattacher à un lieu… ».</p>`,
};

/* === ANCRE — « ? » sur le titre d'un groupe (renommage → ordre) === */
export const HELP_NAMING = {
    title: 'Nommer pour ordonner',
    html: `
        <p>Le nom (« NN - lieu - PP ») fixe l'<strong>ordre de tri</strong>
        (alphanumérique).</p>
        <p>Vous retrouvez le <strong>même ordre</strong> dans votre dossier et lors
        d'un envoi qui trie par nom <span class="help-muted">(par exemple sur
        Facebook)</span>.</p>
        <p class="help-muted">Renommer un groupe est surtout utile pour un
        « Sans lieu » : lui donner un nom parlant.</p>`,
};

/* === ANCRE — « ? » de la fenêtre Comparer === */
export const HELP_COMPARE = {
    title: 'Choisir les meilleures photos',
    html: `
        <p>Affichez vos photos côte à côte pour comparer celles qui se ressemblent et
        garder la ou les meilleure(s).</p>
        <ul class="help-list">
            <li>cliquez sur une vignette de la pellicule pour l'afficher ; glissez pour
                réordonner ;</li>
            <li>pour une photo : <strong>Masquer</strong> (œil) · <strong>Rogner</strong> · <strong>Flouter</strong> ·
                <strong>Détacher / Séparer</strong> · <strong>Supprimer</strong> ;</li>
            <li>en bas, les boutons agissent <strong>sur ce groupe</strong> : Fermer la
                comparaison · Télécharger ce groupe · Enregistrer ce lieu.</li>
        </ul>`,
};

/* === Thème complet « Préparer ses photos » (réutilisable : onboarding, etc.) === */
// REDONDANT — ne pas le « câbler » en croyant réparer un oubli. Rien ici n'est
// inatteignable pour l'utilisateur : BLOC_FORMAT est déjà servi par HELP_FORMAT
// (« ? » Format de la modale d'import), et le conseil de BLOC_POSITION est déjà
// délivré DEUX fois — `GUIDE_IMPORT.footnote` (« Astuce : activez la localisation
// de votre appareil photo avant de partir ») et `HELP_HORS_POI` (« Sans position :
// activez la localisation… »).
//
// Câblage tenté puis retiré le 06/09/2026 (PR #948) : Stefan l'a constaté dans
// l'app, capture à l'appui. Leçon de méthode inscrite ici pour la prochaine fois :
// avoir vérifié que l'identifiant BLOC_POSITION n'était réutilisé nulle part ne
// prouvait PAS que son contenu était inaccessible — la même information était
// rédigée deux fois ailleurs, en clair. Le code mort se raisonne sur des symboles ;
// la couverture d'une information se vérifie en ouvrant l'app.
//
// Conservé pour l'instant (aucun coût : quelques lignes de données, pas de bundle
// supplémentaire côté utilisateur). Suppression pure = option légitime le jour d'un
// nettoyage — mais alors on le SUPPRIME, on ne le rebranche pas.
/** @public — thème redondant conservé sciemment (cf. commentaire ci-dessus). */
export const HELP_PREPARER = {
    title: 'Préparer ses photos',
    sections: [
        { heading: 'Format', html: BLOC_FORMAT },
        { heading: 'Position (localisation)', html: BLOC_POSITION },
    ],
};

/* === PANNEAU GLOBAL — le guide d'import (parcours complet) === */
export const GUIDE_IMPORT = {
    title: 'Importer des photos',
    intro: `Vous importez vos photos ; Heripia les regroupe automatiquement par lieu,
        grâce à la position enregistrée dans chaque photo. Vous vérifiez et ajustez
        chaque groupe, puis vous <strong>Enregistrez</strong> le résultat dans Heripia,
        <strong>et/ou</strong> vous <strong>Téléchargez</strong> un ZIP sur votre disque.`,
    schema: [
        'Vos photos <span class="help-muted">(JPEG ou HEIC)</span>',
        'regroupées par lieu',
        'vérifier / ajuster',
        'Enregistrer <span class="help-muted">•</span> Télécharger',
    ],
    sections: [
        {
            heading: '0 · Avant de commencer',
            html: `<p>Format : <strong>JPEG ou HEIC</strong> <span class="help-muted">(le
                HEIC d'iPhone est converti automatiquement)</span>. Vérifiez que vos photos
                contiennent bien leur <strong>position</strong> → voir « Préparer ses photos ».</p>`,
        },
        {
            heading: '1 · Ouvrir l\'import',
            html: `<p>Menu <strong>Outils → « Importer des photos »</strong> (ou la carte
                « Associer mes photos aux lieux » de « Que faire ? »). Choisissez un lot de photos
                <strong>.jpg</strong> ou <strong>.heic</strong> : Heripia lit leur position et
                ouvre la <strong>fenêtre d'organisation</strong>.</p>`,
        },
        {
            heading: '2 · Comprendre les groupes',
            html: `<p>À partir de la position des photos, Heripia crée des
                <strong>groupes</strong> :</p>
                <ul class="help-list">
                    <li><strong>Rattaché à un lieu</strong> : un lieu connu est à
                        <strong>moins de 120&nbsp;m</strong> → les photos prises à proximité
                        lui sont rattachées <span class="help-muted">(à vous de valider ; la
                        distance s'affiche : « Lieu rattaché · 45&nbsp;m »)</span>.</li>
                    <li><strong>« À rattacher »</strong> <span class="help-muted">(ambre)</span> :
                        un lieu connu est à portée, ou la photo n'a pas de position → à vous
                        de choisir le lieu.</li>
                    <li><strong>« Sans lieu »</strong> : photos prises en chemin, sans lieu
                        connu à proximité.</li>
                    <li>Les <strong>doublons</strong> (déjà importés) sont écartés
                        automatiquement.</li>
                </ul>`,
        },
        {
            heading: '3 · Ajuster (vue d\'ensemble)',
            html: `<p>Pour chaque groupe : <strong>renommer</strong> ·
                <strong>réordonner</strong> (poignée à gauche) · <strong>déplacer une
                photo</strong> d'un groupe à l'autre (glisser-déposer) ·
                <strong>renommer une photo</strong>.</p>
                <p class="help-muted">Le nom fixe l'ordre de tri (dossier, envoi
                Facebook…) — cf. « Nommer pour ordonner ».</p>
                <p class="help-muted">Selon le cas : Rattacher à un lieu · Créer un lieu ·
                Catégoriser · Éditer la fiche.</p>
                <p>Pour une photo : <strong>Extraire vers « Sans lieu »</strong>
                <span class="help-muted">(icône route)</span> — ou, dans un groupe « Sans lieu »,
                <strong>Séparer</strong> <span class="help-muted">(icône split)</span> ·
                <strong>Supprimer</strong>.</p>
                <p><strong>Rogner</strong> <span class="help-muted">(icône recadrage)</span> :
                recadrer une photo pour couper un bord gênant ; la version rognée remplace
                l'originale dans Heripia. <span class="help-muted">Votre fichier d'origine sur le
                disque n'est pas modifié, et la position (GPS) est conservée.</span></p>
                <p><strong>Flouter</strong> <span class="help-muted">(icône grille)</span> :
                masquer un visage, une plaque d'immatriculation ou tout ce qui ne doit pas être
                publié. Tracez un rectangle sur chaque zone : elle apparaît aussitôt pixelisée ;
                la croix la retire. Pour vérifier qu'une zone est bien couverte, <strong>zoomez</strong>
                (molette sur la photo, ou boutons + / −, <strong>Ajuster</strong> pour revenir à la photo
                entière) et déplacez-vous avec <strong>Déplacer</strong>, la barre d'espace maintenue ou
                le bouton du milieu de la souris. <strong>Flouter</strong> valide, et la version floutée remplace
                l'originale dans Heripia. <span class="help-muted">À faire avant d'enregistrer : une
                photo publiée ne peut plus être floutée. Votre fichier d'origine sur le disque
                n'est pas modifié, et la position (GPS) est conservée.</span></p>`,
        },
        {
            heading: '4 · Comparer (tri fin)',
            html: `<p>Le bouton <strong>Comparer</strong> ouvre un groupe en grand, jusqu'à
                <strong>6 photos côte à côte</strong>, pour choisir la ou les meilleure(s) :</p>
                <ul class="help-list">
                    <li>la <strong>pellicule</strong> (en bas) montre toutes les photos :
                        cliquez sur une vignette pour l'afficher · glissez pour réordonner ;</li>
                    <li>pour une photo : <strong>Masquer</strong> (œil) · <strong>Rogner</strong> · <strong>Flouter</strong> ·
                        <strong>Détacher / Séparer</strong> · <strong>Supprimer</strong> ;</li>
                    <li>en bas, les boutons agissent <strong>sur ce groupe</strong> : Fermer
                        la comparaison · Télécharger ce groupe · Enregistrer ce lieu.</li>
                </ul>`,
        },
        {
            heading: '5 · Ajouter d\'autres photos en cours de route',
            html: `<p>Bouton <strong>« Ajouter des photos »</strong> (ou glissez des fichiers
                dans la fenêtre) : cela <strong>complète</strong> votre travail sans rien
                perdre.</p>`,
        },
        {
            heading: '6 · Finaliser — deux boutons à ne pas confondre',
            tone: 'warn',
            html: `<ul class="help-list">
                    <li><strong>Enregistrer</strong> = range les photos <strong>dans
                        Heripia</strong>, rattachées à leurs lieux, dans votre version.</li>
                    <li><strong>Télécharger le ZIP</strong> = crée un <strong>fichier sur
                        votre disque</strong> (sauvegarde / partage), en dehors de Heripia.</li>
                </ul>
                <div class="help-callout" data-tone="warn">
                    Deux actions indépendantes : enregistrer ne crée pas de ZIP, et
                    télécharger un ZIP n'enregistre rien dans Heripia.
                </div>
                <div class="help-callout" data-tone="warn">
                    <strong>Une photo non rattachée à un lieu n'est pas enregistrée dans
                    Heripia.</strong> Pour la garder : rattachez-la à un lieu, ou
                    téléchargez le ZIP.
                </div>`,
        },
    ],
    footnote: `Astuce : activez la localisation de votre appareil photo <em>avant de
        partir</em> — c'est elle qui place vos photos toutes seules sur la carte.`,
};

// ============================================================================
// Contenu d'aide « Créer un circuit ».
// Source unique : docs/aide-creation-circuit.md (libellés vérifiés dans le code
// et en preview). Mêmes conventions de rédaction que ci-dessus.
// ============================================================================

/* === ANCRE — « ? » sur le tracé provisoire d'un circuit neuf (bloc tracé) === */
export const HELP_TRACER = {
    title: 'Tracer l\'itinéraire',
    html: `
        <p><strong>BRouter</strong> calcule un chemin qui <strong>suit les voies
        piétonnes</strong> <span class="help-muted">(rues, sentiers)</span>.</p>
        <p>Il remplace le trait <strong>« à vol d'oiseau »</strong> (la ligne droite entre
        vos lieux) par une <strong>trace réellement marchable</strong>, et donne la
        <strong>vraie distance</strong>.</p>
        <p>Il se met à jour <strong>tout seul</strong> à chaque étape, avec la variante
        <strong>Chemins</strong>. Rien n'est enregistré avant <strong>« Enregistrer »</strong>.</p>
        <p>Pour comparer avec <strong>Direct</strong> et <strong>Rues</strong>, ou poser des
        points de passage : <strong>« Itinéraire »</strong>.</p>`,
};

/* === ANCRE — « ? » sur les calques de référence === */
export const HELP_CALQUE = {
    title: 'Calques de référence',
    html: `
        <p>Des traces GPX <span class="help-muted">(Wikiloc, GPS…)</span> affichées
        <strong>en fond</strong>, comme <strong>guides visuels</strong> : jusqu'à
        <strong>4</strong> à la fois, chacune de sa couleur.</p>
        <p>Elles <strong>n'entrent pas</strong> dans le tracé de votre circuit — elles vous
        servent juste de <strong>repères</strong> pendant que vous le construisez.</p>
        <p><strong>« Calque »</strong>, dans <strong>« Itinéraire »</strong>, en ajoute une ; sur chaque ligne, l'œil l'affiche
        ou la masque, la croix la retire. Elles s'effacent toutes quand vous fermez
        ou publiez le circuit.</p>`,
};

/* === ANCRE — « ? » sur la pastille « séquence modifiée » (tracé périmé) === */
export const HELP_STALE = {
    title: 'Nouveau tracé, à enregistrer',
    html: `
        <p>Vous avez <strong>changé les lieux</strong> <span class="help-muted">(ajout,
        retrait ou ordre)</span> depuis le dernier tracé.</p>
        <p>Le tracé suit <strong>tout seul</strong>, mais rien n'est enregistré : cliquez
        <strong>« Enregistrer »</strong> pour le garder. <strong>« Abandonner les
        changements »</strong>, sous les étapes, rend le circuit d'avant.</p>
        <p>Seuls les <strong>passages modifiés</strong> sont recalculés : les autres gardent
        leurs ajustements <span class="help-muted">(points de passage)</span>. Vos <strong>points de passage</strong> suivent : un lieu retiré, et
        les points de ses deux passages passent au nouveau passage ; un lieu ajouté, et
        ceux du passage où il s'insère se répartissent avant et après lui.</p>`,
};

/* === ANCRE — « ? » sur la note « Un passage est resté en ligne droite » === */
export const HELP_WAYPOINT = {
    title: 'Segment en ligne droite',
    html: `
        <p>BRouter n'a pas trouvé de chemin pour <strong>un passage</strong> : il le laisse
        en <strong>ligne droite</strong>.</p>
        <p>Ajoutez un <strong>point de passage</strong> <span class="help-muted">(« Itinéraire »
        → cliquer sur le tracé)</span> pour le guider.</p>`,
};

/* === PANNEAU GLOBAL — le guide « Créer un circuit » (parcours complet) ===
   Posé sur le « ? » de la toolbar « Mes Circuits » (à côté de « Nouveau
   circuit ») → découvrable avant même de commencer un circuit. */
export const GUIDE_CIRCUIT = {
    title: 'Créer un circuit',
    intro: `Un circuit, c'est une suite de <strong>lieux</strong> reliés par un
        <strong>itinéraire</strong>. Vous choisissez les lieux sur la carte, vous les mettez
        dans l'ordre, puis Heripia <strong>trace l'itinéraire</strong> qui suit les chemins.
        Votre <strong>brouillon</strong> est sauvegardé au fur et à mesure ; le <strong>circuit</strong>,
        lui, s'enregistre avec <strong>« Enregistrer »</strong>.`,
    schema: [
        'Choisir les lieux',
        'Les ordonner <span class="help-muted">(étapes)</span>',
        'Vérifier l\'itinéraire',
        'Enregistrer',
    ],
    sections: [
        {
            heading: `0 · Ce qu'est un circuit`,
            html: `<p>Une suite de <strong>lieux</strong> (numérotés 1, 2, 3…) et un
                <strong>itinéraire</strong> qui les relie.</p>
                <p>Tant que vous construisez le circuit, il reste un <strong>brouillon
                sauvegardé</strong> : vous pouvez fermer Heripia et le retrouver intact.</p>`,
        },
        {
            heading: `1 · Démarrer`,
            html: `<p>Onglet <strong>Mes Circuits → « Créer »</strong>. Heripia ouvre un circuit vierge et passe la carte en
                <strong>mode création</strong>.</p>
                <p>Tant qu'un circuit est en cours, ce bouton devient <strong>« Continuer »</strong> et y
                ramène. Vous pouvez ouvrir d'autres circuits sans rien perdre.</p>`,
        },
        {
            heading: `2 · Ajouter les lieux`,
            html: `<p><strong>Cliquez un lieu sur la carte</strong> : il rejoint le circuit
                <span class="help-muted">(« Commençons par le premier lieu »)</span>. Chaque lieu
                ajouté devient une <strong>étape</strong> numérotée, là où il allonge le moins la
                marche. Rangé entre deux étapes, un message le dit, et <strong>« Mettre à la
                fin »</strong> le déplace.</p>
                <p><strong>Ou cherchez-le</strong> en haut de l'écran : chaque lieu trouvé a son
                bouton <strong>« + Ajouter »</strong> et sa distance <span class="help-muted">(à vol
                d'oiseau de l'étape la plus proche, en orange au-delà de 2 km)</span>, les plus
                proches d'abord. Un clic sur son nom le montre sur la carte.</p>
                <ul class="help-list">
                    <li><strong>Réordonner</strong> : glissez-déposez une étape
                        <span class="help-muted">(ou les flèches « Monter » / « Descendre »)</span>.</li>
                    <li><strong>Retirer</strong> une étape : <strong>« Retirer du circuit »</strong>
                        <span class="help-muted">(la corbeille)</span> ; <strong>« Annuler »</strong> la
                        remet à sa place.</li>
                    <li><strong>« Boucler »</strong> ajoute le <strong>retour au départ</strong> ;
                        un second clic le retire.</li>
                    <li>Au passage, Heripia <strong>nomme le circuit tout seul</strong> et met à
                        jour le <strong>nombre de lieux</strong>, l'<strong>itinéraire</strong> et la
                        <strong>distance</strong>.</li>
                </ul>`,
        },
        {
            heading: `3 · Personnaliser le nom, décrire`,
            html: `<ul class="help-list">
                    <li><strong>Nom automatique</strong> : Heripia nomme le circuit d'après vos
                        lieux et le <strong>met à jour à chaque ajout</strong>
                        <span class="help-muted">— « Départ de … » (un seul lieu), « Circuit de … à … »
                        (plusieurs lieux), « Boucle autour de … » (si le départ = l'arrivée)</span>.</li>
                    <li><strong>Votre propre titre</strong> <span class="help-muted">(facultatif)</span> :
                        le <strong>crayon</strong> <span class="help-muted">(ou un double-clic sur le
                        titre)</span> ouvre un champ ; tapez, <strong>Entrée</strong>. Votre titre
                        <strong>remplace</strong> le nom automatique.</li>
                    <li><strong>Description</strong> : cliquez <strong>« Ajouter une description… »</strong>,
                        écrivez ; enregistré dès que vous <strong>sortez du champ</strong>.</li>
                    <li><strong>Transport</strong> <span class="help-muted">(repliable)</span> : temps
                        <span class="help-muted">(min)</span> et/ou coût de l'<strong>aller</strong> et
                        du <strong>retour</strong>.</li>
                </ul>`,
        },
        {
            heading: `4 · Tracer l'itinéraire`,
            html: `<p>Dès <strong>2 lieux</strong>, l'itinéraire se trace <strong>tout
                seul</strong>, environ une seconde après votre dernier clic, et suit chaque
                changement d'étape. Un pointillé montre un passage en cours de calcul.</p>
                <p>Heripia route le circuit avec <strong>BRouter</strong>, qui <strong>suit les
                chemins piétons</strong>, en variante <strong>Chemins</strong>. Il vous
                convient ? <strong>« Enregistrer »</strong>. Rien n'est enregistré avant.</p>
                <p>Pour comparer ou ajuster, <strong>« Itinéraire »</strong>
                ouvre un panneau à gauche de la carte
                avec trois variantes : <strong>Direct</strong> <span class="help-muted">(le plus
                court raisonnable)</span>, <strong>Chemins</strong> <span class="help-muted">(préfère
                pistes et sentiers, un peu plus long)</span> et <strong>Rues</strong>
                <span class="help-muted">(moins de chemins, plus de rues et de petites routes ;
                calculée seulement si vous la choisissez)</span>. Pour chacune : distance, D+,
                kilomètres <strong>repassés</strong> et kilomètres par type de voie ; les écarts de
                Chemins avec Direct sont marqués <strong>mieux</strong> ou <strong>moins
                bien</strong>. <strong>« Ajuster »</strong> règle la <strong>force</strong> de
                Chemins <span class="help-muted">(0 sans effet, 1 par défaut, 3 très
                fort)</span> et <strong>« Éviter de repasser »</strong> : ne pas revenir par la
                même voie quand une autre existe, pour toutes les variantes, avec un
                <strong>poids</strong> <span class="help-muted">(léger, net, fort : gros
                détours)</span>. Chaque passage est alors tracé à son tour, ce qui est plus lent
                avec brouter.de.</p>
                <p>Dans le même panneau, <strong>« Points de passage »</strong> : « Poser un
                point » est actif dès l'ouverture. Le tracé choisi porte des
                <strong>poignées</strong> à ses tournants. <strong>Cliquez dans la rue voulue, ou tirez
                le tracé jusqu'à elle</strong> <span class="help-muted">(par une poignée ou par le
                tracé lui-même)</span> : un point s'y pose et le tracé y passe. Pour garder un
                endroit tel quel, cliquez dessus ; cliquez un point pour le retirer. Les points sont
                <strong>numérotés</strong> dans l'ordre du parcours. Toutes les
                variantes passent par vos points : la variante choisie suit tout de suite ;
                les autres se mettent à jour en arrière-plan avec BRouter de ce PC, ou affichent
                <strong>« Pas à jour »</strong> avec brouter.de <span class="help-muted">(bouton
                « Recalculer »)</span>. <strong>« Voies »</strong> montre toutes les voies autour,
                <strong>« Calque »</strong> ajoute une trace GPX en fond, et la liste des passages
                dit quels points chacun porte <span class="help-muted">(× pour les
                retirer)</span>.</p>
                <p><strong>« Ajouter un lieu »</strong>, à côté, change le rôle du clic : cliquez un
                lieu sur la carte <span class="help-muted">(ou « + Ajouter » dans la
                recherche)</span>, il rejoint le circuit là où il allonge le moins la marche, et le
                tracé suit. Vous pouvez aussi retirer ou déplacer une étape à droite. Le panneau
                reste ouvert et vos points de passage sont gardés, sauf ceux d'un passage qui
                n'existe plus.</p>
                <p>Un point va d'office sur le passage <strong>le plus proche</strong>. Sur une boucle,
                ce peut être le retour alors que vous corrigez l'aller : cliquez d'abord le passage
                voulu dans la liste <span class="help-muted">(« 1 → 2 »)</span>, les points suivants y
                vont ; cliquez-le encore pour revenir au plus proche. Vous avez des
                <strong>coordonnées</strong> ou un code de Google Maps ? Collez-les dans la recherche,
                puis Entrée : la bulle demande entre quelles étapes passer, et y pose le point.</p>
                <p>La liste donne aussi la <strong>longueur</strong> de chaque passage et son
                <strong>rapport au vol d'oiseau</strong> <span class="help-muted">(« ×2,1 »)</span>.
                En orange <span class="help-muted">(au-delà de ×1,8 avec plus de 800 m de
                détour)</span>, le passage est <strong>forcé</strong> : trop de points le tirent
                par des petits chemins, à revoir. Avec un <strong>calque affiché</strong> (votre
                marche, une trace Wikiloc récente), elle dit quelle part du passage le
                <strong>suit</strong> <span class="help-muted">(à 30 m près)</span>, et la carte
                surligne en orange les morceaux qui s'en écartent : là, rien ne prouve que le
                chemin existe.</p>
                <p>Choisissez une variante <span class="help-muted">(cliquez sa carte)</span>,
                puis <strong>« Enregistrer avec Direct / Chemins / Rues »</strong> : tracé, variante et
                points sont enregistrés ensemble. <strong>« Annuler »</strong> ne touche pas au tracé enregistré ; les étapes ajoutées ou retirées, elles, le restent. La variante retenue est rappelée sous le tracé, avec le moteur :
                <strong>BRouter de ce PC</strong> s'il tourne sur votre ordinateur, sinon
                <strong>brouter.de</strong>.</p>
                <p>Le tracé se colore selon le <strong>type de voie</strong> : route, rue, piste,
                sentier ou non classé <span class="help-muted">(voies d'OpenStreetMap)</span>. La
                carte du tracé donne les kilomètres de chacun. Ces couleurs ne servent qu'à la
                création : en consultation, le tracé reste bleu.</p>
                <p class="help-muted">« Enregistrer » <span class="help-muted">(ou « Enregistrer
                avec … » dans le panneau)</span> enregistre le circuit avec son tracé et ses points
                de passage.</p>`,
        },
        {
            heading: `5 · Ajuster le tracé`,
            html: `<ul class="help-list">
                    <li><strong>« Itinéraire »</strong> : rouvre le panneau. Les variantes
                        sont <strong>recalculées</strong>, en passant par vos points de passage ;
                        une ligne <strong>« Enregistré : »</strong> rappelle la variante, la force,
                        les points et la distance. Tant que vous ne changez rien, le bouton dit
                        <strong>« Rien à enregistrer »</strong> et le tracé enregistré reste tel
                        quel <span class="help-muted">(« Fermer » referme le panneau)</span>.
                        Si les voies ont changé entre-temps, un sentier fermé par exemple,
                        Heripia le dit et vous pouvez enregistrer le nouveau tracé.
                        Enregistrer remplace le tracé par le nouveau calcul.</li>
                    <li>Le tracé passe par les points <strong>dans l'ordre du parcours</strong> :
                        un point se range selon l'endroit du tracé où vous cliquez, et le garde
                        quand vous le déplacez <span class="help-muted">(pratique pour faire le
                        tour d'un parc ou d'un terril : cliquez sur le tracé, puis glissez le point
                        sur le chemin voulu)</span>. Les points sont <strong>enregistrés avec le
                        circuit</strong> ; publiés avec un circuit officiel <span
                        class="help-muted">(avec sa variante)</span>, ils se retrouvent sur vos
                        autres appareils.</li>
                    <li><strong>Drapeaux d'accès</strong> <span class="help-muted">(là où le
                        tracé rejoint un lieu)</span> : panneau ouvert, ils se glissent. Déplacer
                        un drapeau recalcule les deux passages qui touchent ce lieu, pour toutes les
                        variantes. « Enregistrer avec … » garde sa nouvelle place ; « Annuler » le
                        remet où il était.</li>
                    <li><strong>« Annuler »</strong> après avoir posé, déplacé ou retiré des
                        points, ou glissé un drapeau : Heripia demande confirmation avant de les
                        abandonner. Changer seulement de variante ou de réglage ferme sans
                        question.</li>
                    <li><strong>« Tracé presque complet »</strong> : un <strong>segment droit</strong>
                        est un passage que BRouter n'a pas su tracer — il reste en ligne droite.
                        Ajoutez-y un <strong>point de passage</strong> dans « Itinéraire » pour le
                        guider.</li>
                    <li><strong>Changer les lieux après coup</strong> : le tracé
                        <strong>suit tout seul</strong>, puis <strong>« Enregistrer »</strong> le
                        garde. Seuls les passages modifiés sont recalculés, avec la
                        même variante <span class="help-muted">(sans « éviter de
                        repasser »)</span>, les autres gardent leurs ajustements. Les points
                        de passage suivent : ceux d'un lieu retiré passent au nouveau passage,
                        ceux du passage où un lieu s'insère se répartissent avant et après lui.
                        Pour tout recalculer, ouvrez <strong>« Itinéraire »</strong>.</li>
                    <li><strong>« Revenir »</strong> <span class="help-muted">(au tracé précédent,
                        juste après un re-tracé)</span> : un re-tracé est enregistré dès que vous
                        retenez une variante ; ce bouton rétablit le tracé d'avant, ajustements,
                        points de passage et variante compris.</li>
                </ul>`,
        },
        {
            heading: `6 · Afficher une trace existante`,
            html: `<ul class="help-list">
                    <li><strong>« Calque »</strong>, dans le panneau <strong>« Itinéraire »</strong> :
                        ajoute une trace GPX <span class="help-muted">(Wikiloc, GPS…)</span>
                        <strong>en fond, comme guide visuel</strong> <span class="help-muted">(jusqu'à 4, une
                        couleur chacune ; l'œil les affiche ou les masque, la croix les
                        retire)</span>. Elles <strong>n'entrent pas</strong> dans le tracé — elles
                        vous servent juste de repères, et s'effacent quand vous fermez ou
                        publiez le circuit.</li>
                </ul>`,
        },
        {
            heading: `7 · Enregistrer et retrouver le circuit`,
            html: `<ul class="help-list">
                    <li>En haut du circuit, <strong>« Brouillon sauvegardé · circuit à enregistrer »</strong> :
                        vous retrouverez vos changements, mais ils n'entrent dans le circuit qu'avec
                        <strong>« Enregistrer »</strong>. L'étiquette devient
                        alors <strong>« Circuit enregistré »</strong>, et il est dans
                        <strong>Mes Circuits</strong>.</li>
                    <li>Sous les étapes, <strong>« Supprimer ce brouillon »</strong> efface la liste.
                        Sur un circuit enregistré : <strong>« Abandonner les changements »</strong>, ou
                        <strong>« Fermer ce circuit »</strong> si tout est enregistré.</li>
                    <li><strong>« Télécharger GPX »</strong>, une fois le circuit fermé puis rouvert
                        depuis Mes Circuits : un <strong>fichier .gpx</strong> de l'itinéraire tracé.</li>
                </ul>
                <p class="help-muted">Vos circuits sont enregistrés <strong>sur cet appareil</strong>. Pour
                les retrouver sur vos autres appareils et ne pas les perdre, <strong>reliez Heripia
                à votre compte Google</strong>, ou sauvegardez-les dans un fichier, depuis
                <strong>Outils&nbsp;&gt; Sauvegarder</strong>.</p>`,
        },
    ],
    footnote: `Astuce : choisissez d'abord tous vos lieux, puis réglez les <strong>points de
        passage</strong>. Vous pourrez toujours réordonner : le tracé suit.`,
};

// ============================================================================
// Contenu d'aide « Créer ou éditer un lieu ».
// Source unique : docs/aide-creation-edition-lieu.md (libellés + valeurs de
// taxonomie vérifiés dans le code et en preview). Mêmes conventions.
// ============================================================================

/* === ANCRE — « ? » sur le label « Zone » === */
export const HELP_LIEU_ZONE = {
    title: 'Zone',
    html: `
        <p>La zone se remplit <strong>automatiquement</strong> d'après la position du lieu —
        c'est le <strong>secteur</strong> où il se trouve. <strong>Non modifiable.</strong></p>
        <p>En Wallonie, c'est la <strong>localité</strong> (Trazegnies) ; la fiche ajoute sa
        commune : « Trazegnies (Courcelles) ».</p>
        <p class="help-muted">Découpage d'après OpenStreetMap.</p>`,
};

/* === ANCRE — « ? » sur le label « Catégorie » === */
export const HELP_LIEU_CATEGORIE = {
    title: 'Catégorie',
    html: `
        <p>La catégorie <strong>classe</strong> le lieu et choisit son <strong>icône</strong>
        sur la carte. Elle débloque aussi <strong>Sous-type</strong>, <strong>État</strong> et
        <strong>Accès</strong>.</p>
        <p class="help-muted">Pour quelques catégories (Mosquée, Église, Chapelle, Château,
        Monument, Vestige industriel, Édifice civil, Artisanat), le sous-type précise l'icône : à minaret,
        château fort, monument aux morts…</p>`,
};

/* === ANCRE — « ? » sur le label « Source » === */
export const HELP_LIEU_SOURCE = {
    title: 'Sources',
    html: `
        <p>D'où vient l'information, et où la <strong>consulter</strong>. Trois formes :</p>
        <p>• <strong>Un texte</strong> <span class="help-muted">(« Jalel Fathallah, répertoire #331 »)</span>.<br>
        • <strong>Un lien</strong> — la fiche affiche le nom du site.<br>
        • <strong>Texte | URL</strong> — le texte devient le lien.</p>
        <p>La troisième forme est la meilleure : elle <strong>nomme l'auteur</strong> et
        reste cliquable.</p>
        <p><strong>Plusieurs sources ?</strong> Écrivez-en <strong>une par ligne</strong> —
        la fiche les affiche toutes.</p>
        <p>Un lieu que vous documentez vous-même n'a pas de source externe : laissez le
        champ vide.</p>`,
};

/* === PANNEAU GLOBAL — le guide « Créer ou éditer un lieu » ===
   Posé sur le « ? » du header de la modale richEditor (« Nouveau lieu » /
   « Éditer le lieu »). La découvrabilité du clic droit relève d'un autre
   chantier (« Vue d'ensemble »). */
export const GUIDE_LIEU = {
    title: 'Créer ou éditer un lieu',
    intro: `Chaque lieu a une <strong>fiche</strong> : nom, catégorie, description, infos
        pratiques, position. Vous <strong>créez</strong> un nouveau lieu, ou vous
        <strong>enrichissez</strong> un lieu existant. Tout est enregistré dans votre
        version d'Heripia.`,
    schema: [
        'Clic droit <span class="help-muted">(ou « Éditer »)</span>',
        'Remplir la fiche',
        'Enregistrer',
    ],
    sections: [
        {
            heading: `0 · La fiche d'un lieu`,
            html: `<p>Un lieu se décrit par une <strong>fiche</strong>. Deux façons d'y
                arriver : <strong>créer</strong> un nouveau lieu, ou <strong>éditer</strong>
                un lieu déjà présent. C'est le <strong>même formulaire</strong> dans les deux
                cas.</p>`,
        },
        {
            heading: `1 · Créer un lieu`,
            html: `<p><strong>Cliquez droit</strong> à l'endroit voulu sur la carte. Un
                marqueur apparaît avec la question <strong>« Nouveau lieu ? »</strong> :</p>
                <ul class="help-list">
                    <li><strong>glissez</strong> le marqueur pour ajuster la position ;</li>
                    <li><em>Maps</em> et <em>OSM</em> ouvrent l'endroit pour <strong>vérifier</strong> ;</li>
                    <li>cliquez <strong>« Valider cette position »</strong> → la fiche
                        <strong>« Nouveau lieu »</strong> s'ouvre.</li>
                </ul>
                <p class="help-muted">Deux autres entrées mènent à la même fiche : des
                <strong>coordonnées GPS</strong> ou un code de Google Maps
                (« F86H+JW Courcelles ») collés dans la recherche (puis Entrée ; fermer la bulle retire le
                repère), et
                « Créer un lieu » à l'import photo.</p>
                <p><strong>Sur téléphone</strong> : le bouton <strong>« Nouveau lieu »</strong>,
                en bas à gauche de la carte <span class="help-muted">(aussi pendant le suivi d'un
                circuit)</span>, capture votre position, puis la même fiche <strong>« Nouveau
                lieu »</strong> s'ouvre : tapez le nom, choisissez la catégorie, enregistrez.</p>
                <p class="help-muted">Pour l'administrateur, un lieu créé ainsi est un
                <strong>lieu de terrain à valider</strong> : il est <strong>« Caché aux
                visiteurs »</strong>, et sa fiche dit quand il a été créé et pendant quel
                circuit. Une fois relu, <strong>« Valider &amp; enregistrer »</strong> le
                rend visible. Sur PC, <strong>Centre de contrôle → Outils → « À traiter »</strong>
                réunit, balade par balade, ces lieux et les notes prises en marchant. Un lieu
                validé, né pendant un circuit, y dit où il irait (« entre l'étape 4 et
                l'étape 5 ») : <strong>« Ajouter ici »</strong> l'y met, sans retracer ;
                « Tout publier » envoie ensuite le circuit.</p>`,
        },
        {
            heading: `2 · Éditer un lieu`,
            html: `<p>Sur la fiche d'un lieu, le bouton <strong>« Éditer »</strong> ouvre le
                formulaire <strong>« Éditer le lieu »</strong> (mêmes champs, déjà remplis).</p>`,
        },
        {
            heading: `3 · L'essentiel pour enregistrer`,
            html: `<p>Deux champs suffisent à enregistrer :</p>
                <ul class="help-list">
                    <li><strong>Nom (FR)</strong> — obligatoire ;</li>
                    <li><strong>Catégorie</strong> — à choisir <span class="help-muted">(« Choisir une catégorie… »)</span>.</li>
                </ul>
                <p>Tant qu'il manque l'un des deux, <strong>« Enregistrer »</strong> reste
                <strong>grisé</strong>. La <strong>Zone</strong> <span class="help-muted">(Houmt
                Souk, Midoun…)</span> se remplit <strong>toute seule</strong> d'après la
                position — non modifiable.</p>`,
        },
        {
            heading: `4 · Catégorie et précisions`,
            html: `<p>Choisir la <strong>Catégorie</strong> fait apparaître, selon le type de
                lieu, jusqu'à trois précisions :</p>
                <ul class="help-list">
                    <li><strong>Sous-type</strong> — la variante du lieu. <span class="help-muted">Quand
                        la catégorie en propose (Mosquée, Église, Chapelle, Château, Monument,
                        Vestige industriel, Édifice civil, Artisanat), il choisit aussi l'icône sur la carte : une
                        mosquée à minaret, à coupoles, à voûtes en berceau ou fortifiée n'a pas le
                        même pictogramme, ni une chapelle à porte et une chapelle à grille, ni un
                        château fort et un château-ferme, ni une église catholique et une
                        église protestante.</span></li>
                    <li><strong>État</strong> — par exemple <em>En activité</em>,
                        <em>Désaffecté</em>, <em>Ruine</em>.</li>
                    <li><strong>Accès</strong> — <em>Intérieur visitable</em>, <em>Extérieur
                        seulement</em> ou <em>Non visitable</em>.</li>
                </ul>
                <p class="help-muted">Ces champs restent masqués tant qu'aucune catégorie n'est
                choisie ; les valeurs dépendent de la catégorie.</p>`,
        },
        {
            heading: `5 · Décrire`,
            html: `<ul class="help-list">
                    <li><strong>Description</strong> — le texte détaillé du lieu,
                        affiché sur sa fiche. Il voyage aussi dans le <strong>GPX</strong> du
                        circuit, pour les <strong>applications de marche</strong>
                        <span class="help-muted">(Wikiloc, Komoot, Visorando…)</span>. Chaque retour à la ligne devient un nouveau
                        paragraphe. Entourez un mot de <strong>deux astérisques</strong>
                        (<code>**ainsi**</code>) pour le mettre en gras ; un lien collé dans
                        le texte devient cliquable.</li>
                </ul>`,
        },
        {
            heading: `6 · Infos pratiques`,
            html: `<p>Pour enrichir la fiche <span class="help-muted">(facultatif)</span> :
                <strong>temps de visite</strong>, <strong>prix</strong> (dans la monnaie du pays),
                <strong>téléphone</strong>, <strong>horaires</strong>, <strong>Facebook</strong>.</p>`,
        },
        {
            heading: `7 · Sources et notes`,
            html: `<ul class="help-list">
                    <li><strong>Sources</strong> — d'où vient l'information, à pouvoir
                        consulter <span class="help-muted">(un lien et/ou un texte)</span>.
                        <strong>Une par ligne</strong> s'il y en a plusieurs. Facultatif :
                        un lieu que vous documentez vous-même n'a pas de source externe.</li>
                    <li><strong>Notes</strong> — vos remarques personnelles.</li>
                </ul>`,
        },
        {
            heading: `8 · Position et enregistrer`,
            html: `<ul class="help-list">
                    <li><strong>« Déplacer »</strong> <span class="help-muted">(en bas de la
                        fiche)</span> : réajuster le point sur la carte.</li>
                    <li><strong>« Coller des coordonnées »</strong> : pour un point précis, copié
                        depuis Google Maps ou OpenStreetMap <span class="help-muted">(latitude
                        d'abord ; à 10 km au plus du lieu)</span>. Un code de Google Maps
                        (« F86H+JW Courcelles ») va aussi, à 9 m près. Heripia dit de combien le lieu se
                        déplace. Videz le champ pour revenir en arrière.</li>
                    <li><strong>« Enregistrer »</strong> : le lieu rejoint <strong>votre
                        version</strong> d'Heripia. <strong>« Annuler »</strong> ferme sans
                        rien garder.</li>
                </ul>
                <p class="help-muted">En édition, les flèches <strong>Précédent / Suivant</strong>
                passent d'un lieu à l'autre quand le lieu fait partie d'un circuit affiché.</p>`,
        },
    ],
    footnote: `Astuce : un clic droit <strong>n'importe où</strong> sur la carte crée un lieu
        à cet endroit — ajustez-le ensuite par glisser, ou avec « Déplacer ». Vos lieux sont
        enregistrés sur cet appareil : pour les garder, reliez Heripia à votre compte Google ou
        sauvegardez-les, depuis <strong>Outils&nbsp;&gt; Sauvegarder</strong>.`,
};

// ============================================================================
// Contenu d'aide « Utiliser Mes circuits ».
// Posé sur un « ? » général de la toolbar « Mes Circuits » (lecture/gestion) —
// distinct du « ? Créer un circuit » (action) déjà câblé à côté de « Nouveau ».
// Sources libellés : ui-circuit-list.js (toolbar/filtres/tri/visibilité),
// circuit-actions.js (Tout cocher), circuit.js (verified = badge éditorial),
// circuit-trash-ui.js (Corbeille), mobile-map.js, circuit-screen.js et follow-screen.js
// (§6, la carte du téléphone ; textes validés par Stefan le 08/12/2026, PR 8c).
// Conventions Stefan respectées : « Heripia », verbes neutres en sections
// communes (« activez »), « cliquez » en PC-only (§5), « touchez » en mobile (§6).
// ============================================================================

export const GUIDE_MES_CIRCUITS = {
    title: 'Utiliser Mes circuits',
    intro: `Le panneau <strong>Mes Circuits</strong> liste tous les circuits — ceux édités
        par Heripia et ceux que vous créez. Vous pouvez les <strong>filtrer</strong>, les
        <strong>trier</strong>, marquer ceux que vous avez faits, <strong>cacher</strong> ceux
        qui ne vous intéressent pas et <strong>supprimer</strong> ceux que vous avez créés.`,
    schema: [
        'Trouver',
        'Suivre <span class="help-muted">(À faire / Fait)</span>',
        'Cacher ou supprimer',
        'Récupérer <span class="help-muted">(corbeille / filtres)</span>',
    ],
    sections: [
        {
            heading: `1 · Trouver un circuit qui vous parle`,
            html: `<ul class="help-list">
                    <li><strong>Rechercher</strong> : tapez le nom d'un <strong>lieu</strong>
                        qui vous intéresse pour voir tous les circuits qui y passent.
                        <span class="help-muted">(La recherche fonctionne aussi sur le nom
                        du circuit lui-même.)</span></li>
                    <li><strong>Une zone</strong> : tapez une commune ou une localité dans la
                        recherche en haut de l'écran, et choisissez la ligne
                        <strong>« Zone »</strong>. La carte et vos circuits s'y limitent.</li>
                    <li><strong>Plein écran</strong> <span class="help-muted">(mobile)</span> :
                        touchez la carte dans le vide, il ne reste qu'elle. Un autre toucher
                        ramène tout.</li>
                    <li><strong>Filtres</strong> <span class="help-muted">(icône à curseurs)</span> :
                        ouvre le panneau de filtres — <strong>Type</strong>
                        <span class="help-muted">(Officiels uniquement, Vérifiés sur le terrain,
                        Avec restaurant en fin)</span> et <strong>Distance</strong>.</li>
                    <li><strong>Tri</strong> : <strong>Proximité</strong>
                        <span class="help-muted">(depuis votre lieu de résidence)</span>,
                        <strong>Court</strong>, <strong>Long</strong>, ou <strong>Vérifiés</strong>
                        d'abord. Quand vous choisissez Proximité pour la première fois, Heripia
                        vous demande votre <strong>lieu de résidence</strong>.</li>
                </ul>`,
        },
        {
            heading: `2 · Suivre votre parcours`,
            html: `<ul class="help-list">
                    <li><strong>Marquer un circuit fait</strong> : activez le <strong>cercle</strong>
                        à droite de la carte du circuit, ou cochez <strong>« Fait »</strong> sur
                        sa fiche complète. Heripia vous propose <strong>« Tout cocher »</strong>
                        dans une petite fenêtre — confirmez et <strong>tous les lieux du circuit
                        sont d'un coup marqués comme visités</strong>. Si vous <strong>Annulez</strong>,
                        le circuit n'est pas considéré comme fait.</li>
                    <li><strong>Décocher un circuit</strong> : le même bouton vous laisse choisir.
                        <strong>« Garder les lieux vus »</strong> ne retire que le circuit ;
                        <strong>« Tout décocher »</strong> remet aussi ses lieux en non visités.</li>
                    <li><strong>Filtre « Mon parcours »</strong> : laissez <strong>Tout</strong>,
                        ou affichez seulement ce qui vous reste <strong>À faire</strong>, ou ce
                        que vous avez déjà <strong>Fait</strong>.</li>
                    <li><strong>Mon Carnet de Voyage</strong>
                        <span class="help-muted">(Outils sur PC, Menu sur téléphone)</span> : deux
                        rangs, comptés pour la destination ouverte. <strong>Marcheur</strong> : les km
                        de vos circuits faits, officiels et les vôtres, du Colibri au Phénix.
                        <strong>Explorateur</strong> : les lieux visités, du Bois au Diamant, puis un
                        carat tous les 300 lieux. Les deux font votre médaillon
                        <span class="help-muted">(« Loup d'Argent »)</span>. Le Carnet montre aussi
                        vos zones et leur %. <strong>Voir tous les rangs</strong> ouvre le tableau.
                        Le rang suit vos coches : décocher un circuit peut le faire baisser.</li>
                </ul>`,
        },
        {
            heading: `3 · Officiels ou les vôtres`,
            html: `<p>Deux familles de circuits cohabitent :</p>
                <ul class="help-list">
                    <li><strong>OFFICIEL</strong> : édité par l'équipe Heripia.</li>
                    <li><strong>VÉRIFIÉ</strong> : sous-ensemble des officiels que l'équipe
                        Heripia a <strong>testés à pied</strong>.</li>
                    <li><strong>Vos circuits</strong> : ceux que vous créez, sans badge.</li>
                </ul>
                <p class="help-muted">Le badge <strong>Resto</strong> repère les circuits qui
                se terminent près d'un restaurant.</p>`,
        },
        {
            heading: `4 · Cacher ou supprimer`,
            html: `<p>Deux gestes pour deux situations différentes.</p>
                <ul class="help-list">
                    <li><strong>Cacher</strong> <span class="help-muted">(œil barré)</span> —
                        pour les <strong>officiels</strong> qui ne vous intéressent pas. Vous ne
                        pouvez pas les supprimer <span class="help-muted">(ils appartiennent au
                        patrimoine partagé par Heripia)</span>, mais vous pouvez les masquer.
                        Le bouton est un <strong>toggle</strong> : un clic pour cacher, un clic
                        pour réafficher.<br>
                        → Pour retrouver vos circuits cachés : <strong>Filtres &gt; Visibilité
                        &gt; Cachés</strong>. Ils réapparaissent dans la liste avec leur œil
                        barré actif <span class="help-muted">(infobulle « Réafficher ce
                        circuit »)</span> — un clic les remet en visible.</li>
                    <li><strong>Supprimer</strong> <span class="help-muted">(poubelle, sur la
                        fiche du circuit)</span> — pour <strong>vos circuits</strong>. Le circuit part en
                        <strong>Corbeille</strong> <span class="help-muted">(vous pouvez encore
                        le récupérer ou le purger définitivement)</span>.<br>
                        → Bouton <strong>Corbeille (n)</strong> dans la toolbar de Mes Circuits
                        <span class="help-muted">(visible seulement quand il y a quelque chose
                        dedans)</span>.</li>
                </ul>`,
        },
        {
            heading: `5 · Depuis la fiche d'un circuit`,
            html: `<p>Quel que soit le circuit, vous trouvez sur sa fiche :</p>
                <ul class="help-list">
                    <li><strong>Partager</strong> <span class="help-muted">(icône lien)</span> :
                        envoie le circuit <span class="help-muted">(QR ou lien selon la
                        plateforme)</span>.</li>
                    <li><strong>Télécharger le GPX</strong> <span class="help-muted">(icône
                        flèche bas)</span> : enregistre un fichier <strong>.gpx</strong> sur
                        votre appareil — utile pour le rouvrir dans une autre application de
                        marche.</li>
                </ul>
                <p><strong>Sur PC</strong>, vous avez en plus :</p>
                <ul class="help-list">
                    <li><strong>Modifier</strong> : ré-éditer la liste des lieux, le titre
                        <span class="help-muted">(double-clic ou crayon)</span>, la
                        description. Sur un <strong>officiel</strong>, Heripia crée une
                        copie « (modifié) » dans vos circuits <span class="help-muted">(l'officiel
                        reste intact)</span>.</li>
                    <li><strong>Description de vos propres circuits</strong> : cliquez dessus,
                        écrivez ; enregistrée dès que vous <strong>sortez du champ</strong>, sans
                        toucher au tracé. <strong>Échap</strong> annule la saisie.</li>
                    <li><strong>Supprimer</strong> <span class="help-muted">(poubelle)</span> :
                        pour <strong>vos propres circuits</strong>, envoie le circuit en
                        Corbeille.</li>
                </ul>
                <p class="help-muted">La modification du titre et de la description n'est pas
                encore disponible sur mobile.</p>`,
        },
        {
            heading: `6 · Sur téléphone — la carte, et le suivi en marchant`,
            html: `<p>Sur téléphone, Heripia s'ouvre sur la <strong>carte</strong>. En bas, la
                liste des circuits de la partie affichée ; en haut, la recherche :
                un lieu, un circuit ou une zone, avec les mots dans l'ordre que vous voulez, ou des
                coordonnées et des codes copiés de Google Maps <span class="help-muted">(« F86H+JW
                Courcelles »)</span>. Touchez un circuit : son écran montre son tracé et ses étapes.</p>
                <p><strong>Créer votre circuit</strong> : touchez <strong>« Créer »</strong>, en
                bas <span class="help-muted">(si un lieu est affiché, il devient le
                départ)</span>, puis, sur chaque lieu, <strong>« Ajouter »</strong>. Heripia
                le range là où il allonge le moins la marche, et vous dit combien il
                ajoute <span class="help-muted">(« Mettre à la fin », dans le message, si vous
                préférez)</span>.
                Relevez <strong>« Mon circuit »</strong> pour voir les étapes : glissez-les par la
                poignée, ou touchez-en une pour la monter ou la descendre ; la poubelle la
                retire ; <strong>« Boucler »</strong> ramène au départ. Dès
                <strong>2 lieux</strong>, <strong>« Tracer »</strong> cherche l'itinéraire
                <span class="help-muted">(il faut du réseau)</span> : choisissez
                <strong>« Chemins »</strong>, avec moins de routes, ou
                <strong>« Direct »</strong>, au plus court, changez le nom si vous voulez, puis
                <strong>« Enregistrer »</strong>. En attendant, votre brouillon est gardé, même si
                vous fermez Heripia : la <strong>croix</strong> le met en pause,
                <strong>« Reprendre »</strong> y revient. Avant le tracé, la distance est
                <strong>à vol d'oiseau</strong> : à pied, comptez plus. Pour changer un de vos circuits
                enregistrés, ouvrez-le et touchez <strong>« Modifier »</strong>.</p>
                <p><strong>« Filtre »</strong>, en bas, choisit ce que la carte montre. Pour une
                <strong>zone</strong>, tapez son nom ou touchez-la dans la liste : la carte s'y
                place, et la jauge <strong>« Et autour »</strong> ajoute les lieux et les circuits
                proches, jusqu'à 10 km.</p>
                <p>Touchez <strong>« Suivre ce circuit »</strong> <span class="help-muted">(seulement
                si le circuit a un itinéraire tracé)</span> : la carte garde le tracé et montre
                votre position. Tant que vous n'êtes pas au départ, le <strong>tableau de
                marche</strong> vous y guide : <strong>« Départ à 2,1 km, vers
                l'est »</strong>. Loin du départ, <strong>« Itinéraire »</strong> l'ouvre dans
                votre appli de navigation, pour y aller en voiture <span class="help-muted">(aussi
                depuis l'écran du circuit, icône de voiture)</span>. Déjà sur le tracé, mais loin
                du départ ? <strong>« Commencer ici »</strong> fait partir la marche de là : une
                boucle se fait alors en entier et se termine où vous avez commencé. Ensuite, le
                tableau dit où vous en êtes : les kilomètres <strong>faits</strong> <span class="help-muted">(tout ce que vous avez marché,
                détours compris)</span>, ceux qui <strong>restent</strong> sur le circuit, et le
                <strong>prochain lieu</strong> <span class="help-muted">(la distance pour y arriver, le
                long du tracé, et son numéro d'étape)</span>. Après quelques dizaines de mètres, le nom du
                circuit <strong>se replie</strong> pour laisser voir la carte ; touchez le tableau pour le
                revoir. À environ 30 m d'un lieu du circuit, son <strong>aperçu s'ouvre tout
                seul</strong>, une fois, avec une vibration brève <span class="help-muted">(pas sur
                iPhone)</span> ; il se referme quand vous vous éloignez, sauf si vous vous en servez.
                Sur la position, l'<strong>icône de position</strong> change l'orientation de la
                carte : <strong>nord en haut</strong>, ou <strong>sens de la marche</strong> en
                haut ; déplacée au doigt, la carte revient nord en haut.
                À plus de 50 m du tracé, il
                l'annonce : <strong>« Hors du tracé · à 120 m, vers l'est »</strong>, avec un
                son aigu et une vibration, répétés toutes les 30 secondes tant que vous restez
                dehors ; un pointillé vous relie au point le plus proche du tracé, et la
                progression reprend quand vous le rejoignez, avec trois notes douces et une
                vibration brève. Un détour voulu ? L'icône de haut-parleur coupe le son
                jusqu'au retour sur le tracé, sans les trois notes. Le son suit le
                <strong>volume multimédia</strong> du téléphone, et ne sonne que l'écran allumé,
                Heripia devant <span class="help-muted">(sur iPhone, pas de vibration, et le mode
                silencieux coupe le son)</span>. Un chemin coupé ? Devant l'obstacle, touchez
                <strong>« Bloqué »</strong> : Heripia note l'endroit et montre un détour vers le
                prochain lieu, en magenta <span class="help-muted">(avec du réseau)</span>.
                <strong>« Suivre le détour »</strong> vous y guide : l'alarme ne sonne plus que si vous le
                quittez, et la marche reprend sur le circuit quand vous le rejoignez.
                <strong>« Passer ce lieu »</strong> vise le suivant ; la croix retire le détour. Heripia n'enregistre pas votre marche : ni vitesse, ni
                dénivelé parcouru.</p>
                <p><strong>⚠️ Encore en test.</strong> Le suivi fonctionne, mais nous n'avons
                pas terminé toutes les vérifications terrain. <strong>Gardez votre application
                de marche habituelle ouverte en parallèle</strong> — Heripia n'est pas (encore)
                un substitut.</p>
                <p><strong>Sans circuit</strong> : touchez l'<strong>icône de position</strong>
                sur la carte. Elle se centre sur vous, avec les lieux Heripia des environs.
                Touchez un lieu : son aperçu dit à quelle distance il se trouve, et son
                <strong>haut-parleur</strong> lit la description sans ouvrir la fiche.</p>
                <p><strong>Une note en marchant</strong> : <strong>« Note »</strong>, dans le dock
                de la carte, ou dans la barre du bas pendant le suivi. Écrivez (ou dictez) un mot :
                un passage barré, un lieu à ajouter au circuit… Heripia y ajoute l'endroit,
                l'heure et le circuit suivi. La note est gardée sur ce téléphone, et suit votre
                compte Google s'il est relié. Relisez-la sous les étapes du circuit
                (<strong>« Mes notes de cette balade »</strong>) ou dans le Menu
                (<strong>« Mes notes de balade »</strong>), avec « Voir sur la carte » et
                « Supprimer »
                <span class="help-muted">(pour l'administrateur, elle part vers le PC, tout de
                suite ou dès le retour du réseau ; son compte s'affiche sur « Note » en
                attendant)</span>.</p>
                <p><strong>Un lieu découvert</strong> : l'épingle avec un +, en bas à
                gauche, sur la carte comme pendant le suivi <span class="help-muted">(« Lieu »)</span>.</p>
                <p><strong>À activer côté téléphone</strong> : la <strong>localisation</strong>.
                Sans elle, pas de point bleu pendant le suivi — et vos photos prises pendant la
                marche ne pourront pas être associées automatiquement aux lieux ensuite.</p>
                <p><strong>Depuis un lien Facebook</strong>, Heripia s'ouvre dans le navigateur de
                Facebook. Sous Android, la position n'y arrive pas : ouvrez Heripia dans votre
                navigateur <span class="help-muted">(⋮ en haut à droite, puis « Ouvrir dans un
                navigateur externe »)</span>.</p>`,
        },
    ],
    footnote: `Astuce : le tri <strong>Proximité</strong> se base sur votre <strong>lieu de
        résidence</strong> — vous pouvez le modifier à tout moment depuis le panneau Filtres.`,
};

// ============================================================================
// Contenu d'aide « Pendant la balade » (28/12/2026) : le « ? » de l'écran du
// suivi (mobile-map.js). On le lit dans la rue : un écran, pas plus. Le détail
// est au §6 de « Utiliser Mes circuits ».
// ============================================================================

export const GUIDE_SUIVI = {
    title: 'Pendant la balade',
    html: `
        <dl class="help-buttons">
            <dt><i data-lucide="map-pin-plus"></i></dt>
            <dd><strong>Lieu</strong> : crée un lieu là où vous êtes.</dd>
            <dt><i data-lucide="notebook-pen"></i></dt>
            <dd><strong>Note</strong> : garde un mot, l'endroit et l'heure.</dd>
            <dt><i data-lucide="route-blocked"></i></dt>
            <dd><strong>Bloqué</strong> : le chemin est coupé. Heripia note l'endroit et cherche un
            détour <span class="help-muted">(avec du réseau)</span>.</dd>
            <dt><i data-lucide="layers"></i></dt>
            <dd><strong>Satellite</strong> ou <strong>Plan</strong> : change le fond de carte.</dd>
            <dt><i data-lucide="navigation-2"></i></dt>
            <dd><strong>Position</strong> : ramène la carte sur vous. Un autre toucher la tourne dans le
            sens de la marche, ou remet le nord en haut.</dd>
        </dl>
        <h3>Par où partir ?</h3>
        <p>Suivez le trait épais et les flèches. À l'arrêt, le
        faisceau bleu montre où pointe le téléphone (moins sûr en ville). Parti dans
        l'autre sens, Heripia vous propose de le garder.</p>
        <h3>Je me suis écarté du tracé</h3>
        <p>À plus de 50 m, le téléphone sonne et vibre <span class="help-muted">(pas de vibration sur
        iPhone)</span>, si l'écran est allumé. Un pointillé montre le point du tracé le plus proche. Pour
        un détour voulu, coupez le son avec le haut-parleur.</p>
        <h3>Voir plus de carte</h3>
        <p>Touchez la carte dans le vide : seul le prochain lieu reste affiché. Un autre toucher
        ramène tout. En marchant, le nom du circuit se replie : touchez le tableau pour le revoir,
        avec le « ? ».</p>`,
};

// ============================================================================
// Contenu d'aide « Lire la fiche d'un lieu ».
// Posé sur un « ? » à côté du titre du POI dans le panneau de détails
// (sidebar onglet « Lieu » sur PC, mobile-container sur mobile).
// Sources libellés vérifiées dans templates.js (hero, eyebrow, mini-barre,
// kebab, sections Description / Détails pratiques / Mon suivi),
// ui-details.js (toggles, TTS), filter-panel.js (« Lieux visités/planifiés »),
// data.js (deletePoi : masquage officiels / vraie suppression perso).
// Conventions Stefan respectées : « Heripia », verbes neutres, dialogue
// itéré avec Stefan le 06/06/2026 (zéro discordance).
// ============================================================================

export const GUIDE_LIRE_LIEU = {
    title: 'Lire la fiche d\'un lieu',
    intro: `La fiche d'un lieu rassemble tout ce qu'Heripia sait de ce point d'intérêt —
        photos, descriptions, infos pratiques — et vous permet de <strong>marquer votre
        passage</strong>, <strong>laisser des notes</strong>, ou <strong>basculer
        ailleurs</strong> <span class="help-muted">(Google, Maps, fiche d'édition…)</span>.`,
    schema: [
        'Découvrir',
        'Marquer <span class="help-muted">(visité / à voir)</span>',
        'Agir <span class="help-muted">(Google, Maps, Éditer)</span>',
        'Plus d\'actions <span class="help-muted">(kebab)</span>',
    ],
    sections: [
        {
            heading: `1 · Les repères en haut`,
            html: `<ul class="help-list">
                    <li><strong>Photo principale</strong> : la première photo du lieu.
                        <strong>Cliquez sur la photo</strong> pour ouvrir le viewer plein écran
                        et voir toutes les photos. Si aucune photo, cliquez la zone pour
                        <strong>en ajouter une</strong>.</li>
                    <li><strong>Sous le titre</strong> : l'état du lieu
                        <span class="help-muted">(ex. ouvert, en ruine)</span>, l'accès
                        <span class="help-muted">(libre, payant…)</span>, et l'étoile
                        <strong>À voir</strong> si vous avez marqué le lieu.</li>
                    <li><strong>Eyebrow</strong> au-dessus du titre : la <strong>zone</strong>,
                        la <strong>catégorie</strong>
                        <span class="help-muted">(et le sous-type si renseigné)</span>. Si vous
                        avez ouvert le lieu <strong>depuis la liste des étapes d'un circuit</strong>,
                        deux <strong>chevrons</strong> <span class="help-muted">(◀ ▶)</span>
                        encadrent un compteur d'étape <span class="help-muted">(« 3 / 12 »)</span>
                        pour naviguer d'un lieu à l'autre.</li>
                </ul>`,
        },
        {
            heading: `2 · Lire et écouter la description`,
            html: `<ul class="help-list">
                    <li><strong>Description</strong> : ce qu'il y a à savoir sur le lieu, avec sa
                        <strong>source</strong> en bas.</li>
                    <li>L'icône <strong>haut-parleur</strong> lit la description
                        <strong>à voix haute</strong>.</li>
                    <li>Elle apparaît aussi dans <strong>votre application de marche</strong>
                        quand vous exportez le GPX du circuit.</li>
                </ul>`,
        },
        {
            heading: `3 · Détails pratiques`,
            html: `<p>Section adaptative qui affiche uniquement les infos renseignées :</p>
                <ul class="help-list">
                    <li><strong>Durée de visite</strong>, <strong>Prix d'entrée</strong>,
                        <strong>Horaires</strong>, <strong>Téléphone</strong>
                        <span class="help-muted">(cliquable pour appeler)</span>,
                        <strong>Facebook</strong> <span class="help-muted">(lien vers la page)</span>.</li>
                    <li>Si rien n'est renseigné et qu'aucun accès payant n'est défini, Heripia
                        affiche simplement <strong>« Visite libre »</strong>.</li>
                </ul>`,
        },
        {
            heading: `4 · Suivre votre passage`,
            html: `<p>Deux marqueurs personnels et une zone libre pour vos notes.</p>
                <ul class="help-list">
                    <li><strong>Visité</strong> : à cocher après votre passage sur place. Sert
                        principalement de <strong>filtre</strong> dans le panneau Filtres
                        <span class="help-muted">(« Lieux visités »)</span> — utile pour
                        <strong>ne pas re-inclure</strong> des lieux déjà vus dans un prochain
                        circuit. Alimente aussi votre <strong>Carnet de Voyage</strong>.</li>
                    <li><strong>À voir</strong> : pour vous faire une liste de lieux à voir.
                        Ces lieux restent <strong>toujours sur la carte</strong>, même quand vous filtrez
                        par lieux visités ou planifiés. Dans le panneau Filtres,
                        <span class="help-muted">« Afficher uniquement les lieux à voir »</span>
                        les montre seuls.</li>
                    <li><strong>Mes notes</strong> : cliquez pour écrire vos impressions, conseils,
                        photos manquantes… Un lien collé dans le texte devient cliquable.
                        <strong>Enregistrées sur votre appareil</strong> — pour les garder, reliez
                        Heripia à votre compte Google ou sauvegardez-les, via
                        <strong>Outils&nbsp;&gt; Sauvegarder</strong>.</li>
                </ul>
                <p class="help-muted">Marquer un lieu <strong>À voir</strong> n'ajoute <strong>pas</strong>
                de pastille spéciale sur la carte <span class="help-muted">(c'était le cas avant,
                plus depuis)</span> — c'est désormais un marqueur <strong>privé</strong> qui ne
                sert qu'au filtre.</p>`,
        },
        {
            heading: `5 · Actions rapides depuis la fiche`,
            html: `<p>Mini-barre en bas de la fiche, <strong>identique sur PC et mobile</strong> :</p>
                <ul class="help-list">
                    <li><strong>Google</strong> : recherche web sur le nom du lieu.</li>
                    <li><strong>Maps</strong> : ouvre Google Maps centré sur le lieu.</li>
                    <li><strong>OSM</strong> : ouvre OpenStreetMap au même endroit.</li>
                    <li><em>Maps</em> et <em>OSM</em> <strong>copient aussi les coordonnées</strong>
                        du lieu : il ne reste qu'à les coller où vous voulez.</li>
                    <li><strong>Éditer</strong> : ouvre la fiche d'édition complète pour modifier
                        le nom, la description, la catégorie… <strong>Vos modifications restent
                        sur votre appareil.</strong></li>
                </ul>`,
        },
        {
            heading: `6 · Plus d'actions (le menu « kebab »)`,
            html: `<p>Les trois points à droite de la mini-barre ouvrent un menu avec :</p>
                <ul class="help-list">
                    <li><strong>Partager le lieu</strong> : envoie un lien vers sa page web, qui
                        se lit sans Heripia <span class="help-muted">(sur PC, le lien est copié ;
                        absent si le lieu n'a pas encore de page)</span>.</li>
                    <li><strong>Déplacer le marqueur</strong> <span class="help-muted">(PC)</span>
                        ou <strong>Capturer ma position</strong> <span class="help-muted">(mobile)</span> :
                        pour rectifier la position du lieu sur la carte.</li>
                    <li><strong>Supprimer</strong> : se comporte différemment selon le type de
                        lieu.<br>
                        — Pour <strong>vos lieux</strong> : ils sont vraiment supprimés.<br>
                        — Pour les <strong>officiels</strong> : ils sont juste
                        <strong>masqués</strong> de votre version
                        <span class="help-muted">(ils appartiennent au patrimoine partagé par
                        Heripia)</span>. Pour les revoir : filtre <strong>Visibilité</strong> du
                        panneau Filtres.</li>
                </ul>`,
        },
    ],
    footnote: `Astuce : la fiche peut contenir des <strong>erreurs</strong> ou être
        <strong>incomplète</strong> — la documentation locale est parfois mince.
        <strong>Enrichissez</strong>, corrigez ce qui vous semble faux : vos changements
        restent sur votre appareil. Seule garantie à 95&nbsp;% : ce <strong>lieu existe
        vraiment</strong>.`,
};
