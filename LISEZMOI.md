# Modeleur 3D

Logiciel de modélisation 3D façon SketchUp : on dessine trait par trait au crayon, et chaque contour fermé devient une face. Export en STL pour l'impression 3D.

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
| Poser un point / tracer un trait | Clic gauche, puis clic pour chaque point suivant |
| Trait vertical | Maintenir **Maj** |
| Arrêter le trait | **Échap** ou double-clic |
| Créer une face | Revenir cliquer sur un point déjà posé : le contour fermé se remplit (il doit être plat) |
| Sélection | Bouton ➤ ou **Espace**, puis clic sur un trait ou une face (Maj+clic pour en ajouter) |
| Effacer | **Suppr** (effacer un trait efface aussi les faces qui l'utilisent) |
| Tourner la vue | Clic droit + glisser |
| Déplacer la vue | Clic molette + glisser |
| Avancer / reculer / côtés | Z Q S D ou les flèches |
| Zoomer | Molette |
| Annuler / Rétablir | Ctrl+Z / Ctrl+Y |
| Centrer la vue | F |
| Enregistrer le projet | Ctrl+S (fichier `.m3d`) |
| Exporter | Menu Exporter : STL (mm, axe Z vers le haut pour les imprimantes), OBJ, GLB |

**Aides de visée** (affichées à côté du curseur) : *Extrémité* (un point existant), *Milieu* et *Sur l'arête* (poser un point sur un trait le coupe en deux), *Sur la face*, *Axe rouge* / *Axe bleu* / *Vertical* (trait bien droit), *Parallèle* (même direction qu'un trait existant), *aligné* (pile à l'aplomb d'un point existant). La case « Aimanter à la grille » cale les points tous les 0,5 cm.

1 carreau de la grille = 1 cm.

## Structure du code

- `main.js` : la fenêtre Windows, les fichiers et les mises à jour automatiques
- `preload.js` : le pont entre la fenêtre et Windows
- `index.html` / `style.css` : l'interface
- `renderer.js` : tout le moteur 3D (crayon, faces, aides de visée, sélection, export, annuler)
