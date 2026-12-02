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
| Crayon | Bouton ✏ ou touche **L** |
| Tracer un trait | Clic gauche pour chaque point |
| Trait d'une longueur exacte | Commence le trait, oriente la souris, **tape la longueur** (ex. `30`) puis **Entrée** |
| Trait vertical | Maintenir **Maj** |
| Arrêter le trait | **Échap** ou double-clic |
| Créer une face | Revenir cliquer sur un point déjà posé : le contour fermé se remplit (il doit être plat) |
| Épaissir | Bouton ⬆ ou touche **P** : clic sur une face, bouge la souris, clic. Ou **tape l'épaisseur** puis **Entrée** |
| Déplacer une pièce | Bouton ✥ ou touche **M** : survole la pièce, ses points s'affichent (vert : coins, turquoise : milieux, bleu : centres des faces). Clic sur un point, puis clic sur la destination (elle s'accroche aux points des autres pièces). Ou **tape une distance** puis **Entrée** |
| Exporter pour l'impression 3D | Bouton ⬇ **Exporter STL** (fichier en mm, axe Z vers le haut) |
| Unités | ⚙ **Paramètres** en haut à droite : millimètres (par défaut) ou centimètres |
| Tourner la vue | Clic droit + glisser |
| Déplacer la vue | Clic molette + glisser |
| Avancer / reculer / côtés | Z Q S D ou les flèches |
| Zoomer | Molette |

**Aides de visée** (affichées à côté du curseur) : *Extrémité*, *Milieu*, *Sur l'arête*, *Sur la face*, *Axe rouge* / *Axe bleu* / *Vertical*, *Parallèle*, *aligné*.

1 carreau de la grille = 1 cm (10 mm).

## Structure du code

- `main.js` : la fenêtre Windows, les fichiers et les mises à jour automatiques
- `preload.js` : le pont entre la fenêtre et Windows
- `index.html` / `style.css` : l'interface
- `renderer.js` : tout le moteur 3D (crayon, faces, épaissir, déplacer, export STL, unités, aides de visée)
