# Garde-manger — consignes pour Claude

PWA statique (HTML/CSS/JS sans build) : `index.html`, `app.js`, `styles.css`, `sw.js`.
Données dans Supabase (schéma : `supabase/schema.sql`). Hébergée sur GitHub Pages.
À chaque mise en ligne d'une modification, incrémenter `VERSION` dans `sw.js`.

## « Remplis mon panier U »

Quand l'utilisateur demande de remplir son panier Courses U :

Le remplissage se fait à la demande, ou automatiquement par la tâche planifiée (voir « Mode automatique » plus bas).
Seuls les aliments en **rachat automatique** (`auto_reorder`) sont dans la liste ; les produits occasionnels ne sont jamais ajoutés par Claude.

1. Lire la liste : `node scripts/panier.mjs liste`.
   La quantité qui manque est `qty_missing` (déjà calculée : à commander − déjà au panier).
   Ne traiter que les lignes où `qty_missing` > 0. Une ligne `in_cart` avec `qty_missing` > 0 est à **compléter**.
2. Utiliser **Claude in Chrome** (le Chrome de l'utilisateur, où il est connecté à https://www.coursesu.com avec son magasin drive choisi).
   Si l'utilisateur n'est pas connecté ou si aucun magasin n'est choisi, s'arrêter et lui demander de le faire.
   Ne jamais saisir de mot de passe ni de code reçu par email, ni contourner une vérification anti-robot (Cloudflare, CAPTCHA) : demander à l'utilisateur.
3. **Ouvrir d'abord le panier Courses U et relever son contenu** (produits et quantités), pour ne jamais ajouter deux fois un produit.
4. Pour chaque aliment à traiter :
   - si le produit est **déjà dans le vrai panier** avec une quantité suffisante, ne rien ajouter : seulement marquer l'aliment avec cette quantité (`ajoute <id> <qty du panier>`) ;
   - sinon, si `u_url` est renseigné, ouvrir cette fiche produit ; à défaut, chercher `name` + `brand` (recherche : `https://www.coursesu.com/recherche?q=…`) et choisir le produit le plus proche (même marque, format comparable). En cas de doute réel entre plusieurs produits, demander à l'utilisateur ;
   - ajouter seulement la quantité manquante (en nombre d'articles) ;
   - marquer l'aliment avec la **quantité totale désormais au panier** : `node scripts/panier.mjs ajoute <id> <qty totale> "<url de la fiche produit>" "<nom exact du produit U>"` (l'URL et le nom sont mémorisés pour la prochaine fois) ;
   - si le produit est introuvable ou en rupture : `node scripts/panier.mjs introuvable <id> "<raison courte>"`.
5. Ne **jamais** valider la commande, choisir un créneau ni payer : c'est à l'utilisateur de le faire.
6. Terminer par un récapitulatif : produits ajoutés (quantité, prix si visible), produits introuvables, total du panier affiché.

## Photos des produits Courses U

Les tuiles de l'appli affichent la photo Courses U du produit. Elle se récupère depuis la fiche produit, dans Chrome
(l'iPad ne peut pas charger les images de Courses U lui-même : elles sont protégées par Cloudflare).

- Liste des aliments à traiter : `node scripts/panier.mjs photos`. À faire aussi pour tout aliment dont on vient d'ouvrir la fiche produit pendant le remplissage du panier.
- Sur la fiche produit, repérer l'image principale (dont l'URL contient `_H1N1_<id produit U>_`) puis **ouvrir cette image directement dans l'onglet** :
  `location.href = img.src.split('?')[0] + '?sw=400&sh=400'` (le canvas serait bloqué sur la page produit).
- Dans l'onglet de l'image, créer une miniature JPEG carrée de 240 px sur fond blanc et la lire :
  ```js
  const img = document.images[0], S = 240, c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
  const r = Math.min(S / img.naturalWidth, S / img.naturalHeight), w = img.naturalWidth * r, h = img.naturalHeight * r;
  x.drawImage(img, (S - w) / 2, (S - h) / 2, w, h); c.toDataURL('image/jpeg', 0.72)
  ```
- Le nom du fichier commence par le code-barres (EAN 13 chiffres, ex. `5411188110835_H1N1_6153828_S10.png`).
- Enregistrer : `node scripts/panier.mjs photo <id> "<data:image/jpeg;base64,…>" <ean>`.
  Une photo prise par l'utilisateur dans l'appli n'est jamais remplacée.

## Mode automatique (tâche planifiée)

1. Exécuter `node scripts/panier.mjs a-faire` et `node scripts/panier.mjs photos`. Si le premier affiche `0` et le second `[]`, **s'arrêter immédiatement** sans ouvrir Chrome ni rien faire d'autre.
2. Sinon, suivre la procédure ci-dessus, avec ces différences (personne n'est là pour répondre) :
   - en cas de doute entre plusieurs produits, ne pas choisir : `introuvable <id> "Choix du produit à confirmer"` (l'utilisateur ajoutera le lien Courses U dans la fiche) ;
   - si Courses U demande une connexion, un code reçu par email ou une vérification anti-robot, s'arrêter sans rien marquer : la prochaine vérification réessaiera ;
   - ignorer les lignes `not_found` (elles attendent une correction de l'utilisateur).
3. Récupérer les photos manquantes (section « Photos des produits Courses U »).
4. Fermer les onglets ouverts et terminer par un récapitulatif court.
