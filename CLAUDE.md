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

## Compléter les fiches depuis Courses U (« complète les fiches »)

Dès qu'un aliment a un lien Courses U (`u_url`, saisi dans l'appli ou mémorisé par `ajoute`), Claude recopie les infos de la fiche produit :
nom, marque, rayon, code-barres, unité, photo, prix et prix au litre/kilo. Ce que l'utilisateur a déjà saisi n'est jamais remplacé
(sauf le prix, toujours mis à jour) ; une photo prise dans l'appli est gardée.

1. Liste des fiches à compléter : `node scripts/panier.mjs a-completer`. À faire aussi après chaque `ajoute` qui a mémorisé un nouveau lien.
2. Pour chaque fiche : ouvrir `u_url` dans Chrome, attendre le chargement, puis exécuter avec javascript_tool le contenu du fichier
   `scripts/extract-coursesu.js` (lire le fichier et coller son contenu tel quel).
3. Enregistrer le résultat (objet JSON renvoyé, sans le modifier) :
   ```bash
   node scripts/panier.mjs complete <id> <<'JSON'
   { …objet renvoyé… }
   JSON
   ```
   Les images Courses U (`static.coursesu.com`) s'affichent sans connexion, donc aussi sur l'iPad.
4. Si la page affiche une vérification anti-robot (« Un instant… ») ou un produit introuvable, passer à la fiche suivante sans rien enregistrer.

L'extension Chrome du dossier `extension/` fait la même chose toute seule toutes les 30 s quand elle est installée.
`extension/extract-coursesu.js` doit rester identique à `scripts/extract-coursesu.js` (modifier les deux ensemble).

## Mode automatique (tâche planifiée)

1. Exécuter `node scripts/panier.mjs a-faire` et `node scripts/panier.mjs a-completer`. Si le premier affiche `0` et le second `[]`, **s'arrêter immédiatement** sans ouvrir Chrome ni rien faire d'autre.
2. Sinon, suivre la procédure ci-dessus, avec ces différences (personne n'est là pour répondre) :
   - en cas de doute entre plusieurs produits, ne pas choisir : `introuvable <id> "Choix du produit à confirmer"` (l'utilisateur ajoutera le lien Courses U dans la fiche) ;
   - si Courses U demande une connexion, un code reçu par email ou une vérification anti-robot, s'arrêter sans rien marquer : la prochaine vérification réessaiera ;
   - ignorer les lignes `not_found` (elles attendent une correction de l'utilisateur).
3. Compléter les fiches (section « Compléter les fiches depuis Courses U »).
4. Fermer les onglets ouverts et terminer par un récapitulatif court.
