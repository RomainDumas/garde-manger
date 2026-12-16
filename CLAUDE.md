# Garde-manger — consignes pour Claude

PWA statique (HTML/CSS/JS sans build) : `index.html`, `app.js`, `styles.css`, `sw.js`.
Données dans Supabase (schéma : `supabase/schema.sql`). Hébergée sur GitHub Pages.
À chaque mise en ligne d'une modification, incrémenter `VERSION` dans `sw.js`.

## « Remplis mon panier U »

Quand l'utilisateur demande de remplir son panier Courses U :

1. Lire la liste : `node scripts/panier.mjs liste`.
   Ne traiter que les lignes dont `cart_status` vaut `none` ou `not_found`.
   Les lignes `in_cart` sont déjà dans le panier.
2. Utiliser **Claude in Chrome** (le Chrome de l'utilisateur, où il est connecté à https://www.coursesu.com avec son magasin drive choisi).
   Si l'utilisateur n'est pas connecté ou si aucun magasin n'est choisi, s'arrêter et lui demander de le faire.
   Ne jamais saisir de mot de passe ni contourner une vérification anti-robot (Cloudflare, CAPTCHA) : demander à l'utilisateur.
3. Pour chaque aliment :
   - si `u_url` est renseigné, ouvrir cette fiche produit ;
   - sinon, chercher `name` + `brand` avec le champ de recherche du site et choisir le produit le plus proche (même marque, format comparable). En cas de doute réel entre plusieurs produits, demander à l'utilisateur ;
   - ajouter au panier la quantité `qty_to_order` (en nombre d'articles) ;
   - marquer l'aliment : `node scripts/panier.mjs ajoute <id> <qty> "<url de la fiche produit>" "<nom exact du produit U>"` (l'URL et le nom sont mémorisés pour la prochaine fois) ;
   - si le produit est introuvable ou en rupture : `node scripts/panier.mjs introuvable <id> "<raison courte>"`.
4. Ne **jamais** valider la commande, choisir un créneau ni payer : c'est à l'utilisateur de le faire.
5. Terminer par un récapitulatif : produits ajoutés (quantité, prix si visible), produits introuvables, total du panier affiché.
