# Modeleur 3D

Logiciel de modélisation 3D façon SketchUp : on dessine trait par trait au crayon, et chaque contour fermé devient une face.

## Installer le logiciel

Page **Releases** du dépôt → dernière version → `modeleur3d-Setup-X.Y.Z.exe`.

> Windows affichera « Windows a protégé votre ordinateur » au premier lancement : clique sur **Informations complémentaires → Exécuter quand même**. C'est normal pour un logiciel non signé.

## Publier une mise à jour

GitHub fabrique et publie l'installeur **tout seul** dès que le numéro `"version"` de `package.json` change (ex. `2.0.0` → `2.1.0`). Les personnes qui ont installé le logiciel voient alors le bouton **« Mettre à jour »**, puis **« Redémarrer »** : la mise à jour se fait en arrière-plan, sans réinstaller.

⚠️ Modifie les fichiers directement sur GitHub (icône crayon sur un fichier). **Ne renvoie jamais le contenu d'un ancien zip** : ça écraserait le code actuel.

## Option : travailler sur ton PC

Si tu veux tester tes modifs avant de les envoyer : installe **Node.js LTS** (https://nodejs.org), ouvre PowerShell dans ce dossier, puis :
```
npm install     (une seule fois)
npm start       (lance le logiciel)
npm run dist    (fabrique l'installeur dans le dossier dist\)
```

## Utilisation

| Action | Comment |
|---|---|
| Menu **Fichier** | Nouveau (Ctrl+N), Nouvelle fenêtre, Ouvrir… (Ctrl+O), Enregistrer (Ctrl+S : réécrit le même fichier), Enregistrer sous… (Ctrl+Maj+S), Exporter STL…. Un **double-clic sur un fichier `.m3d`** l'ouvre directement |
| Sélection | Icône ✋ ou **Espace** : clic sur une face ou un trait, **Maj+clic** pour en ajouter, **glisser** pour sélectionner une zone, **clic droit → Supprimer**. Supprimer le trait entre deux faces du même plan les **fusionne** ; supprimer un trait de bord supprime la face. Les **vis, écrous et tiges filetées** sont des objets : un clic les choisit en entier. **Double-clic** : choisit toute la pièce |
| Crayon | Icône ✏ ou touche **L** |
| Tracer un trait | Clic gauche pour chaque point (le tracé est libre, pas bloqué au mm) |
| Trait d'une longueur exacte | Commence le trait, oriente la souris, **tape la longueur** (ex. `30`) puis **Entrée** |
| Trait vertical | Maintenir **Maj** |
| Arrêter le trait | **Échap** ou double-clic |
| Créer une face | Revenir cliquer sur un point déjà posé : le contour fermé se remplit (il doit être plat). Une face a disparu ? **Repasse au crayon sur un de ses bords** : elle revient |
| Épaissir | Icône ⬆ ou touche **P** : clic sur une face, bouge la souris, clic. Ou **tape l'épaisseur** puis **Entrée**. Vers l'extérieur le volume grandit, vers l'intérieur il se **creuse**. La face s'aimante **au niveau des autres faces** : enfoncée jusqu'à la face d'en face, elle fait un **trou** ; ramenée au niveau d'une face voisine, la bosse disparaît |
| Pivoter | Icône ↻ ou touche **R** : clic sur un point de la pièce (pivot), clic pour la direction de départ, clic pour l'angle. Tourne **par pas de 15°** ; garde **Alt** enfoncé pour tourner **librement**. Ou **tape l'angle** puis **Entrée** |
| Compas (ronds, arcs) | Icône compas ou touche **C** : clic sur le **point A** (centre), clic sur le **point B** (rayon), puis tourne la souris autour : l'arc suit ton geste et **se ferme tout seul en rond** quand tu as fait le tour. Clic avant pour garder un arc (demi-cercle = 180°). **Molette** : nombre de segments. Tape le rayon ou l'angle puis **Entrée** |
| Mètre | Icône mètre ou touche **T** : clic sur un **point A**, puis sur un **point B** : la distance s'affiche (les points s'accrochent aux coins, milieux, arêtes et faces) |
| Gomme | Icône gomme ou touche **E** : clic sur un trait pour l'effacer, ou **glisse** sur plusieurs traits (ils passent en rouge) puis lâche. Effacer un trait entre deux faces du même plan les fusionne. Seuls les traits **visibles** (au premier plan) s'effacent ; sur une vis ou un écrou, la gomme l'efface en entier |
| Copier-coller | Clic sur la pièce avec la main ✋, **Ctrl+C**, puis **Ctrl+V** : la copie suit la souris, clic pour la poser |
| Filetage | Icône vis : choisis la pièce (**tige filetée**, **vis à tête hexagonale** ou **écrou**), le type (métrique ISO, pas fin, UNC, UNF, gaz BSP, trapézoïdal, carré, rond, dents de scie ou personnalisé), la taille, la longueur, le sens (droite/gauche) et le **jeu pour l'impression 3D**. Puis clic pour la poser : sur une face, elle se met droite dessus. Pour **fileter un rond que tu as déjà dessiné**, choisis « Fileter un rond que j'ai dessiné » puis clique sur le côté d'une **tige** (filetage extérieur) ou d'un **trou** (taraudage) : la taille se règle toute seule sur le diamètre du rond (ou choisis-la), et le filet prend toute sa longueur. Le rond doit avoir au moins 20 segments. Dans ce même mode, un clic sur **n'importe quelle face plate** y fait sortir une **tige filetée** ou y perce un **trou taraudé** (au choix, avec la longueur ou la profondeur ; le trou traverse si la pièce est moins épaisse) |
| Déplacer une pièce | Icône ✥ ou touche **M** : survole la pièce, ses points s'affichent (vert : coins, turquoise : milieux, bleu : centres des faces). Clic sur un point, ou n'importe où sur la pièce, puis clic sur la destination (elle s'accroche aux points visibles des autres pièces). Ou **tape une distance** puis **Entrée** |
| Formes toutes faites | Icône formes : **boîte, cylindre, sphère ou cône**, avec leurs dimensions en mm. Clic pour la poser (sur une face, elle se pose dessus) |
| Symétrie | Avec la main ✋, **clic droit** sur une pièce → **Symétrie** gauche ↔ droite, avant ↔ arrière ou haut ↔ bas : la pièce est retournée en miroir sur place |
| Vues rapides | Boutons en haut à droite : **Dessus**, **Face**, **Côté**, **3D**, et **Tout voir** pour recadrer sur tout le modèle |
| Annuler / Rétablir | Flèches ↶ ↷ dans la barre d'outils (ou **Ctrl+Z** / **Ctrl+Y**) |
| Importer un STL | **Fichier → Importer un STL…** : la pièce suit la souris, clic pour la poser. Les triangles d'un même plan deviennent une seule face, pour pouvoir la modifier (épaissir, dessiner dessus…) |
| Poids, temps et coût d'impression | Bouton **Impression 3D** en haut à droite : taille, volume, poids, longueur de fil, temps et coût estimés selon le plastique (PLA, PETG, ABS, TPU), le remplissage, la vitesse et le prix de la bobine. Ce sont des estimations : ton trancheur donnera les valeurs exactes |
| Exporter pour l'impression 3D | **Fichier → Exporter STL…** (fichier en mm, axe Z vers le haut). Si une pièce n'est pas fermée (une face manque), les bords ouverts et les faces autour passent **en rouge** et le logiciel te prévient avant d'exporter |
| Unités | Menu **Paramètres → Unités** : millimètres (par défaut) ou centimètres |
| Tourner la vue | Clic droit + glisser |
| Déplacer la vue | Clic molette + glisser |
| Avancer / reculer / côtés | Z Q S D ou les flèches |
| Zoomer | Molette |

**Aides de visée** (affichées à côté du curseur) : *Extrémité*, *Milieu*, *Sur l'arête*, *Sur la face*, *Axe rouge* / *Axe bleu* / *Vertical*, *Parallèle*, *aligné*.

La grille est infinie : 1 carreau = 1 cm (10 mm), une ligne plus marquée tous les 10 cm.

## Structure du code

- `main.js` : la fenêtre Windows, les fichiers et les mises à jour automatiques
- `preload.js` : le pont entre la fenêtre et Windows
- `index.html` / `style.css` : l'interface
- `renderer.js` : tout le moteur 3D (crayon, faces, épaissir, déplacer, export STL, unités, aides de visée)
