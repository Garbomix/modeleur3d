# Modeleur 3D

Logiciel de modélisation 3D façon Tinkercad : on assemble des formes, on les fusionne ou on les creuse, puis on exporte en STL pour l'impression 3D.

## Fabriquer l'installeur (sans rien installer sur ton PC)

GitHub fabrique l'installeur `.exe` pour toi, sur un PC Windows, gratuitement.

### Une seule fois
1. Crée un compte sur https://github.com.
2. Clique sur **+ → New repository**, nomme-le `modeleur3d`, choisis **Public**, puis **Create repository**.
3. Dans `package.json`, le pseudo GitHub est déjà réglé (Garbomix).
4. Sur la page du dépôt, clique sur **uploading an existing file** et glisse **tout le contenu** de ce dossier, **y compris le dossier caché `.github`**. Clique sur **Commit changes**.
   - Sous Windows, pour voir `.github` : Explorateur → Affichage → Afficher → Éléments masqués.

### Ensuite c'est automatique
- Va dans l'onglet **Actions** : la fabrication tourne (≈ 5 min, coche verte quand c'est fini).
- Va dans **Releases** (colonne de droite de la page du dépôt) : `Modeleur-3D-Setup-1.0.0.exe` est là. C'est **ce fichier que tu donnes aux gens**.

L'installeur est classique : il demande où installer, crée un raccourci sur le bureau, et se désinstalle depuis les Paramètres de Windows.

> Windows affichera « Windows a protégé votre ordinateur » au premier lancement : clique sur **Informations complémentaires → Exécuter quand même**. C'est normal pour un logiciel non signé.

## Publier une mise à jour

1. Modifie tes fichiers. Dans `package.json`, augmente `"version"` (ex. `1.0.0` → `1.1.0`). **Sans ça, aucune mise à jour n'est détectée.**
2. Renvoie les fichiers modifiés sur GitHub (Add file → Upload files).
3. GitHub fabrique et publie la nouvelle version tout seul.

Tous ceux qui ont installé le logiciel verront le bouton vert **« Version 1.1.0 disponible — Mettre à jour »** au prochain lancement. Un clic télécharge, un second redémarre sur la nouvelle version, sans réinstaller.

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
| Ajouter une forme | Boutons en haut à gauche |
| Tourner la vue | Clic droit + glisser |
| Déplacer la vue | Clic molette + glisser |
| Avancer / reculer / côtés | Z Q S D ou les flèches |
| Zoomer | Molette |
| Sélectionner | Clic sur un objet (Maj + clic pour plusieurs) |
| Déplacer / Tourner / Taille | W / E / R, puis tirer sur les flèches |
| Valeurs précises | Panneau Propriétés à droite |
| Faire un trou | Coche « Trou », place l'objet, sélectionne-le avec l'objet plein et clique sur **Fusionner** |
| Creuser | Le 1er objet sélectionné est creusé par les suivants |
| Dupliquer / Supprimer | Ctrl+D / Suppr |
| Annuler / Rétablir | Ctrl+Z / Ctrl+Y |
| Centrer la vue | F |
| Enregistrer le projet | Ctrl+S (fichier `.m3d`) |
| Exporter | Menu Exporter : STL (mm, axe Z vers le haut pour les imprimantes), OBJ, GLB |

1 carreau de la grille = 1 cm. Les objets « trou » ne sont jamais exportés.

## Structure du code

- `main.js` : la fenêtre Windows, les fichiers et les mises à jour automatiques
- `preload.js` : le pont entre la fenêtre et Windows
- `index.html` / `style.css` : l'interface
- `renderer.js` : tout le moteur 3D (formes, sélection, booléens, export, annuler)
