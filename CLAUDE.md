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

Les tuiles de l'appli affichent la photo Courses U du produit, chargée directement depuis `https://static.coursesu.com`
(ces images s'affichent sans connexion ni cookies, donc sur l'iPad aussi).

- Liste des aliments à traiter : `node scripts/panier.mjs photos`. À faire aussi pour tout aliment dont on vient d'ouvrir la fiche produit pendant le remplissage du panier.
- Sur la fiche produit (`u_url`), lire le **chemin** de l'image principale, celle dont l'adresse contient `_H1N1_<id produit U>_`
  (l'id produit U est le nombre à la fin de `u_url`, ex. `…/6153828.html`) :
  ```js
  // remplacer 6153828 par l'id produit U lu dans u_url (la barre d'adresse peut changer pendant le chargement)
  new URL([...document.images].find((i) => i.src.includes('_H1N1_6153828_')).src).pathname
  ```
- Enregistrer : `node scripts/panier.mjs photo <id aliment> "<chemin /dw/image/v2/…png>"`.
  Le code-barres est lu dans le nom du fichier (`5411188110835_H1N1_6153828_S10.png`) et ajouté à la fiche s'il manque.
  Une photo prise par l'utilisateur dans l'appli n'est jamais remplacée.

## Mode automatique (tâche planifiée)

1. Exécuter `node scripts/panier.mjs a-faire` et `node scripts/panier.mjs photos`. Si le premier affiche `0` et le second `[]`, **s'arrêter immédiatement** sans ouvrir Chrome ni rien faire d'autre.
2. Sinon, suivre la procédure ci-dessus, avec ces différences (personne n'est là pour répondre) :
   - en cas de doute entre plusieurs produits, ne pas choisir : `introuvable <id> "Choix du produit à confirmer"` (l'utilisateur ajoutera le lien Courses U dans la fiche) ;
   - si Courses U demande une connexion, un code reçu par email ou une vérification anti-robot, s'arrêter sans rien marquer : la prochaine vérification réessaiera ;
   - ignorer les lignes `not_found` (elles attendent une correction de l'utilisateur).
3. Récupérer les photos manquantes (section « Photos des produits Courses U »).
4. Fermer les onglets ouverts et terminer par un récapitulatif court.
