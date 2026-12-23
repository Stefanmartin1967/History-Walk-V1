# Aide « Créer un circuit » — contenu source (v1)

> **Statut** : brouillon pour relecture. Deviendra la source unique de l'aide « ? »
> in-app (`src/help-content.js` → `GUIDE_CIRCUIT`), comme `aide-import-photos.md`
> l'est pour l'import.
> **Conventions de rédaction** : cf. mémoire `feedback_doc_writing_conventions`
> (Heripia · cliquer [PC] · importer/déposer · « et/ou » · phrases courtes ·
> concret · vocabulaire technique juste · actif + réassurance · « • » dans les schémas).
> **Paradigme** : l'utilisateur a le même usage que l'admin (il crée ses circuits) ;
> seule différence = il est admin de SA version **locale**. Il **ne publie pas** (seul
> l'administrateur du site publie sur GitHub) : côté utilisateur, on crée, on enregistre
> en local, et on **sauvegarde ses données** pour les transférer ou ne pas les perdre.

---

## Le guide « Créer un circuit » (panneau global « ? »)

**Emplacement du « ? »** : barre d'outils de l'onglet **Mes Circuits**, à côté du
bouton **« Nouveau circuit »**. Visible avant même de commencer un circuit.

**Intro :** Un circuit, c'est une suite de **lieux** reliés par un **itinéraire**. Vous
choisissez les lieux sur la carte, vous les mettez dans l'ordre, puis Heripia **trace
l'itinéraire** qui suit les chemins. Votre travail est enregistré au fur et à mesure
— rien à valider pour ne pas le perdre.

**Schéma :** `Choisir les lieux → Les ordonner (étapes) → Tracer l'itinéraire → Brouillon auto-sauvegardé`

### 0 · Ce qu'est un circuit
Une suite de **lieux** (les **étapes**, numérotées 1, 2, 3…) et un **itinéraire** qui
les relie. Un lieu est un **point d'intérêt** — Heripia l'abrège « **POI** » à l'écran
*(par exemple le compteur « 3 POIs »)*. Tant que vous construisez le circuit, il reste un
**brouillon · auto-sauvegardé** : vous pouvez fermer Heripia et le retrouver intact.

### 1 · Démarrer
Onglet **Mes Circuits → « Nouveau circuit »** (le **+**). Heripia ouvre un circuit
vierge et passe la carte en **mode création**.

### 2 · Ajouter les lieux
**Cliquez un lieu sur la carte** : il rejoint le circuit *(« Commençons par le premier
lieu »)*. Chaque lieu ajouté devient une **étape** numérotée.
- **Réordonner** : glissez-déposez une étape *(ou les flèches « Monter » / « Descendre »)*.
- **Retirer** une étape : **« Retirer du circuit »** (la corbeille).
- Au passage, Heripia **nomme le circuit tout seul** et met à jour le **nombre de lieux**
  et la **distance** *(voir l'étape 3)*.

### 3 · Personnaliser le nom, décrire
- **Nom automatique** : Heripia nomme le circuit d'après vos lieux et le **met à jour à
  chaque ajout** — *« Départ de … »* (un seul lieu), *« Circuit de … à … »* (plusieurs
  lieux), *« Boucle autour de … »* (si le départ = l'arrivée).
- **Votre propre titre** *(facultatif)* : le **crayon** *(ou un double-clic sur le titre)*
  ouvre un champ ; tapez, **Entrée**. Votre titre **remplace** le nom automatique.
- **Description** : cliquez **« Ajouter une description… »**, écrivez ; enregistré dès que
  vous **sortez du champ**.
- **Transport** *(repliable)* : temps *(min)* et/ou coût de l'**aller** et du **retour**.
  Tant que c'est vide : *« — non renseigné »*.

Tout est enregistré à la saisie.

### 4 · Tracer l'itinéraire
Dès **2 lieux**, le bouton **« Tracer l'itinéraire »** apparaît.
- Heripia route le circuit avec **BRouter**, qui **suit les chemins piétons** : il
  transforme le trait « à vol d'oiseau » en **trace réellement marchable**.
- Le panneau **« Itinéraire »** s'ouvre à gauche de la carte avec deux
  variantes : **Direct** *(le plus court raisonnable)* et **Chemins** *(préfère pistes et
  sentiers, un peu plus long)*. Pour chacune : distance, D+, kilomètres **repassés** et
  kilomètres par type de voie ; les écarts de Chemins avec Direct sont marqués **mieux**
  ou **moins bien**. **« Ajuster »** règle la **force** de Chemins *(0 sans effet, 1 par
  défaut, 3 très fort)* et **« Éviter de repasser »** : ne pas revenir par la même voie
  quand une autre existe, pour les deux variantes, avec un **poids** *(léger, net, fort :
  gros détours)*. Chaque passage est alors tracé à son tour, plus lentement avec
  brouter.de.
- Dans le même panneau, **« Points de passage »** : « Poser un point » est actif dès
  l'ouverture. Le tracé choisi porte des **poignées** à ses tournants : **tirez une poignée,
  ou le tracé lui-même**, vers le chemin voulu. Le point tiré devient un point de passage,
  et ses deux poignées voisines aussi, pour que seul ce bout change. Un clic sur le tracé
  pose un point ; cliquez un point pour le retirer. Les points sont **numérotés** dans l'ordre du
  parcours. Les deux variantes passent par vos points : la
  variante choisie suit tout de suite ; l'autre se met à jour en arrière-plan avec BRouter
  de ce PC, ou affiche **« Pas à jour »** avec brouter.de *(bouton « Recalculer »)*.
  **« Voies »** montre toutes les voies autour, **« Calque »** ajoute une trace GPX en fond, et
  la liste des passages dit quels points chacun porte *(× pour les retirer)*.
- La liste donne aussi la **longueur** de chaque passage et son **rapport au vol d'oiseau**
  *(« ×2,1 »)*. En orange *(au-delà de ×1,8 avec plus de 800 m de détour)*, le passage est
  **forcé** : trop de points le tirent par des petits chemins, à revoir. Avec un **calque
  affiché** (votre marche, une trace Wikiloc récente), elle dit quelle part du passage le
  **suit** *(à 30 m près)*, et la carte surligne en orange les morceaux qui s'en écartent : là,
  rien ne prouve que le chemin existe.
- Choisissez une variante *(cliquez sa carte)*, puis **« Enregistrer avec Direct /
  Chemins »** : tracé, variante et points sont enregistrés ensemble. **« Annuler »** ne
  change rien.
- Résultat : **« Itinéraire tracé »**, la **distance réelle**, et une ligne qui rappelle
  la variante et le moteur : **BRouter de ce PC** s'il tourne sur votre ordinateur, sinon
  **brouter.de**.

*C'est « Enregistrer avec … » qui enregistre le circuit avec son tracé et ses points de passage.*

### 5 · Ajuster le tracé
- **« Itinéraire »** : rouvre le panneau. Les deux variantes sont **recalculées**, en
  passant par vos points de passage ; une ligne **« Enregistré : »** rappelle la variante,
  la force, les points et la distance. Tant que vous ne changez rien, le bouton dit
  **« Rien à enregistrer »** et le tracé enregistré reste tel quel *(« Fermer » referme
  le panneau)*. Enregistrer remplace le tracé par le nouveau calcul : une retouche GPX
  Studio est alors perdue.
- Le tracé passe par les points **dans l'ordre du parcours** : un point se range selon
  l'endroit du tracé où vous cliquez, et le garde quand vous le déplacez *(pratique pour
  faire le tour d'un parc ou d'un terril : cliquez sur le tracé, puis glissez le point sur
  le chemin voulu)*. Les points sont **enregistrés avec le circuit** ; publiés avec un
  circuit officiel *(avec sa variante)*, ils se retrouvent sur vos autres appareils.
- **Drapeaux d'accès** *(là où le tracé rejoint un lieu)* : panneau ouvert, ils se
  glissent. Déplacer un drapeau recalcule les deux passages qui touchent ce lieu, pour les
  deux variantes. « Enregistrer avec … » garde sa nouvelle place ; « Annuler » le remet où
  il était.
- **« Annuler »** après avoir posé, déplacé ou retiré des points, ou glissé un drapeau :
  Heripia demande confirmation avant de les abandonner. Changer seulement de variante ou de
  réglage ferme sans question.
- **« Tracé presque complet »** : un **segment droit** est un passage que BRouter n'a
  pas su tracer — il reste en **ligne droite**. Ajoutez-y un **point de passage** dans
  « Itinéraire » pour le guider.
- **« Re-tracer l'itinéraire »** : si vous changez les lieux après coup, le tracé est
  signalé **« séquence modifiée »** *(« Tracé à mettre à jour »)*. Re-tracez pour le
  remettre à jour : seuls les passages modifiés sont recalculés, avec la même variante
  *(sans « éviter de repasser »)*. Les points de passage suivent : ceux d'un lieu retiré
  passent au nouveau passage, ceux du passage où un lieu s'insère se répartissent avant
  et après lui. Pour tout recalculer, ouvrez **« Itinéraire »** *(menu ⋮)*.
- **« Revenir au tracé précédent »** *(menu ⋮, juste après un re-tracé)* : rétablit le
  tracé d'avant, points de passage et variante compris.

### 6 · Apporter ou afficher une trace existante
- **« Importer un GPX »** : apporte une trace GPX *(Wikiloc, GPS…)* **comme itinéraire
  du circuit**.
- **« Calque de référence »** : ajoute une trace GPX **en fond, comme guide visuel**
  *(jusqu'à 4, une couleur chacune ; l'œil les affiche ou les masque, la croix les retire)*.
  Elles **n'entrent pas** dans le tracé — elles vous servent juste de repères.
- **« Boucler le circuit »** : ajoute le **premier lieu en dernière étape** (retour au
  départ).
- **« Affiner dans GPX Studio »** : outil externe, pour les montages spéciaux *(option,
  pas une obligation)*.

### 7 · Enregistrer et retrouver le circuit
- **Brouillon auto-sauvegardé** en continu → le circuit vit dans **Mes Circuits**.
- **« Exporter le GPX »** : crée un **fichier .gpx** sur votre disque *(sauvegarde ou
  partage)*, en dehors d'Heripia.
- **« Vider le brouillon »** : repartir de zéro.

*Vos circuits restent **sur cet appareil**. Pour les emporter sur un autre appareil ou ne
pas les perdre, **sauvegardez vos données** depuis **Mon Espace**.*

**Astuce :** posez d'abord tous les lieux dans l'ordre, puis **tracez à la fin**. Vous
pourrez toujours réordonner et **re-tracer**.

---

## Les ancres « ? » contextuelles du bloc tracé — LIVRÉ (PR2)

Petits « ? » inline posés par `attachTraceHelp` (`ui-circuit-routing.js`), chacun
n'apparaissant **que dans l'état où il a du sens** (le bloc tracé est re-rendu à chaque
changement → ré-attachés à chaque rendu).

**« ? » Tracer** — sur le hint « BRouter suit les chemins piétons… »
> **Tracer l'itinéraire** — BRouter calcule un chemin qui **suit les voies piétonnes**
> (rues, sentiers). Il remplace le trait **« à vol d'oiseau »** (la ligne droite entre vos
> lieux) par une **trace réellement marchable**, et donne la **vraie distance**. Deux
> variantes vous sont proposées, **Direct** et **Chemins** : vous retenez celle qui convient.

**« ? » Calques** — sur l'en-tête « Calque(s) de référence »
> **Calques de référence** — Des traces GPX (Wikiloc, GPS…) affichées **en fond**, comme
> **guides visuels** : jusqu'à **4**, chacune de sa couleur. Elles **n'entrent pas** dans le tracé
> de votre circuit — juste des **repères**. « Calque » en ajoute une ; l'œil l'affiche ou la
> masque, la croix la retire. Après un re-tracé, le « Tracé précédent » s'ajoute tout seul.

**« ? » À mettre à jour** — sur la pastille « séquence modifiée »
> **Tracé à mettre à jour** — Vous avez **changé les lieux** (ajout, retrait ou ordre)
> depuis le dernier tracé. Le tracé affiché ne correspond **plus** à la liste actuelle →
> cliquez **« Re-tracer l'itinéraire »**.

**« ? » Segment droit** — sur la note « Un passage est resté en ligne droite »
> **Segment en ligne droite** — BRouter n'a pas trouvé de chemin pour **un passage** : il
> le laisse en **ligne droite**. Ajoutez un **point de passage** (« Itinéraire »
> → cliquer sur le tracé) pour le guider, ou affinez dans **GPX Studio**.

*(Le panneau global « ? » de la toolbar Mes Circuits ouvre le guide complet, § ci-dessus.)*

---

## Diffusion (1 contenu source → plusieurs points)

- **Aide « ? » in-app** : le panneau global (PR1) + les ancres (PR2).
- **Onboarding** *(1er lancement)* : renvoi possible vers ce guide (à câbler plus tard).

---

## Annexe — repères techniques (libellés exacts vérifiés dans le code)

**Démarrage** : `#mc-btn-new` « Nouveau circuit » (`src/ui-circuit-list.js`), émet
`circuit:create-new`.

**Identité / formulaire** : tag « Brouillon · auto-sauvegardé » · **titre auto-généré**
(`generateCircuitName`, `circuit.js`) : « Nouveau Circuit » (0 lieu) / « Départ de X » (1) /
« Circuit de A à B » (2+) / « Boucle autour de A » (boucle) — régénéré à chaque ajout tant
qu'il n'y a pas de nom saisi ; personnalisable via le crayon ou un double-clic
(`initTitleEdit`) → `customDraftName` qui prime · invite « Ajouter une description… » /
textarea « Décrivez ce circuit… » (`initDescriptionEdit` ; aussi en consultation pour un circuit modifiable en place, enregistrée seule par `saveLoadedDescription`) · accordéon
« Transport » / résumé « — non renseigné » (min · devise de la destination).

**Étapes** (`src/circuit-view.js`) : empty state « Commençons par le premier lieu » /
« Cliquez sur un lieu de la carte pour l'ajouter au circuit. Vous pourrez réordonner les
étapes par glisser-déposer. » · en-tête « Étapes » + « N POIs ».

**Bloc tracé** (`src/ui-circuit-routing.js`) : « Tracer l'itinéraire » · hint « BRouter suit
les chemins piétons pour transformer le vol d'oiseau en trace marchable. » · spinner
« BRouter calcule l'itinéraire… » · « Itinéraire tracé » / pastille « Tracé réel » ·
« Itinéraire » · menu « Plus » : « Revenir au tracé précédent », « Affiner dans GPX
Studio », « Exporter le GPX » · périmé : « Tracé à mettre à jour » / « séquence modifiée »,
« Re-tracer l'itinéraire », menu « Itinéraire » ·
échec partiel : « Tracé presque complet » / « N segments droits » + note furet « Un passage
est resté en ligne droite » / « Ajouter un point de passage ».

**Panneau Itinéraire** (`src/circuit-compare.js`) : « Itinéraire » · « N lieux · N passages · N points
de passage » · « Calcul en cours · passage N sur N » · « Mise à jour… » · « avant vos derniers
points » / « Pas à jour » / « Recalculer Direct » · « Points de passage » / « Poser un point » /
« Voies » / « Calque » / « aucun » / « point N » / « points N à M » · points numérotés sur la carte ·
« X km » + « ×R » (orange si forcé) par passage · « Suit « nom » / les calques à N % » · morceaux hors calque surlignés · « BRouter de ce PC ne répond pas : chaque point
ne recalcule que la variante choisie. Les écarts reviennent quand l'autre est recalculée. » ·
Distance / D+ / Repassé · Route / Rue / Piste / Sentier (+ « Non classé » au-delà de 100 m) ·
« Écarts avec Direct : mieux / moins bien » · « Ajuster » / « Force de Chemins » / « Éviter de
repasser » / « Poids » (Léger 5 · Net 100 · Fort 1000) / « Plus lent avec brouter.de : chaque
passage est demandé à part. » · « Calculé par
BRouter de ce PC » ou « brouter.de · BRouter de ce PC indisponible, repris dès son lancement » · « Réessayer » · « Annuler » ·
« Enregistrer avec Direct / Chemins » · rouvert sur un circuit tracé : « Enregistré : » (variante · force · N points · km), « Rien à enregistrer » / « Fermer » tant que rien n'a changé · « Abandonner les changements ? » (points ou drapeaux touchés). Carte d'état pendant la comparaison : « Itinéraire en
cours » / « 2 variantes » / « Posez vos points, comparez, puis enregistrez. »

**Barre d'actions** (`index.html` ~338-369, handlers `src/ui-circuit-editor.js`) :
« Boucler le circuit » (ajoute le 1ᵉʳ lieu à la fin) · « Importer un GPX » (trace réelle du
circuit ; en création, peut créer le circuit depuis la trace) · « Calque de référence (guide
Wikiloc…) » / « Ajouter un calque de référence (GPX guide) » (guides visuels, jusqu'à 4,
n'entrent pas dans le tracé ; lignes « Calque(s) de référence » avec Masquer / Afficher et Retirer) · « Ouvrir GPX Studio » · « Exporter le
GPX » · « Vider le brouillon ».

**Modules** : `ui-circuit-list.js` (toolbar Mes Circuits + bouton Nouveau) ·
`circuit.js` (orchestration) · `circuit-view.js` (timeline + header + formulaire) ·
`ui-circuit-routing.js` (bloc tracé) · `circuit-routing.js` (BRouter) ·
`circuit-focus.js` (édition du tracé, points de passage) ·
`circuit-reference-layer.js` (calque) · `circuit-actions.js` (sauvegarde) ·
`ui-circuit-editor.js` (boucler / importer / exporter).
