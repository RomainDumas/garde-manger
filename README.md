# 🥫 Garde-manger

Une appli Android pour tablette fixée au mur : elle suit le stock de vos aliments et, quand un aliment « en rachat automatique »
atteint son seuil, elle l'ajoute **toute seule** à votre panier **Courses U**, en arrière-plan. Vous n'avez plus qu'à valider la commande.

- L'appli Android (dossier [`android/`](android/)) affiche l'appli web en plein écran et embarque un Courses U intégré, où vous êtes connecté.
- Les **données** sont stockées dans **Supabase** (offre gratuite) et synchronisées en temps réel : vous pouvez aussi consulter
  et modifier le stock depuis un téléphone ou un ordinateur, à l'adresse de l'appli web.
- L'appli web est **hébergée** sur **GitHub Pages** (gratuit).

Vous pouvez essayer l'appli tout de suite en **mode démo** (les données restent sur l'appareil), sans rien configurer.

---

## 1. Créer la base Supabase (≈ 5 min)

1. Créez un compte sur <https://supabase.com>, puis cliquez sur **New project**. Choisissez la région *Europe (Paris ou Frankfurt)* et notez le mot de passe de la base, il ne vous resservira pas ici.
2. Ouvrez **SQL Editor** → **New query**, collez tout le contenu de [`supabase/schema.sql`](supabase/schema.sql), puis cliquez sur **Run**.
3. Allez dans **Authentication → Users → Add user → Create new user**. Saisissez l'**email et le mot de passe du foyer** et cochez *Auto Confirm User*.
4. Allez dans **Authentication → Sign In / Providers** et **désactivez « Allow new users to sign up »**. Ainsi, personne d'autre ne peut créer de compte.
5. Allez dans **Project Settings → API** (ou *API Keys*) et notez :
   - l'**URL du projet** (`https://xxxx.supabase.co`) ;
   - la clé **anon** (ou *publishable*). Ne prenez **jamais** la clé `service_role` / *secret*.

> Facultatif : renseignez l'URL et la clé dans [`config.js`](config.js). Les appareils du foyer n'auront alors à saisir que l'email et le mot de passe.
> L'URL et la clé sont aussi inscrites dans `android/app/src/main/java/fr/gardemanger/Automation.java`.

> L'offre gratuite de Supabase met le projet en pause après 7 jours sans aucune activité. Si cela arrive, il suffit de le réactiver depuis le tableau de bord.

## 2. Mettre l'appli web en ligne avec GitHub Pages

1. Sur GitHub, créez un dépôt (par exemple `garde-manger`). Il peut être public : il ne contient aucun secret.
2. Poussez ce dossier sur la branche `main`.
3. Sur GitHub, allez dans **Settings → Pages → Source : Deploy from a branch**, choisissez **main** et **/ (root)**, puis **Save**.
4. Après environ une minute, l'appli est disponible sur `https://<votre-compte>.github.io/garde-manger/`
   (adresse inscrite dans `MainActivity.java`, constante `APP_URL`).

Pour chaque mise à jour de l'appli web, incrémentez `VERSION` dans `sw.js`, puis faites `git commit` et `git push`.

## 3. Installer l'appli sur la tablette Android

1. Construire l'APK (Java 17 et SDK Android 35) :
   ```bash
   cd android && ./gradlew assembleRelease
   ```
   Le fichier est `android/app/build/outputs/apk/release/app-release.apk` (copié aussi en `GardeManger.apk` à la racine, non versionné).
2. Copiez l'APK sur la tablette (câble USB, Google Drive, mail) et ouvrez-le ; autorisez l'installation depuis cette source.
3. Ouvrez **Garde-manger** et connectez-vous avec l'email et le mot de passe du foyer.
4. ⚙️ → **Tablette Android** → **Activer sur cette tablette**.
5. ⚙️ → **Ouvrir Courses U (connexion)** : connectez-vous à votre compte U et choisissez votre magasin drive, puis **Fermer**.
6. Sur une Samsung : **Paramètres → Batterie → Protéger la batterie** (charge limitée à 80-85 %), la tablette restant toujours branchée.

L'APK est signé avec la clé de développement de ce Mac (`~/.android/debug.keystore`) : une nouvelle version s'installe
par-dessus tant que cette clé est conservée.

---

## Utilisation

| Onglet | Rôle |
|---|---|
| **Stock** | Tuiles photo par ordre alphabétique : **−** quand vous consommez, **+** quand vous rangez, **⋯** pour la fiche. |
| **À racheter** | Ce qui manque (avec « 1 sur 2 au panier » si c'est partiel), puis ce qui est déjà au panier Courses U, et un total estimé. |
| **Péremption** | Les aliments triés par date, avec une alerte avant la date limite (3 jours par défaut, réglable). |

- **Interface compacte** (⚙️ → Préférences) : tuiles collées avec la photo en fond, le nom et le stock. Un appui retire 1, un appui long
  ouvre la fiche rapide pour ajouter ou modifier. La tuile est grisée au seuil critique ou à zéro. Réglage propre à chaque appareil.
- **Fenêtre d'information en bas** (⚙️ → Préférences) : peut être masquée ; les messages d'erreur restent affichés.
- **Rachat automatique** (par défaut) : dès qu'un aliment atteint son seuil, la tablette l'ajoute au panier Courses U dans les
  30 secondes, en arrière-plan. Elle regarde d'abord le vrai panier et n'ajoute que ce qui manque (jusqu'à la quantité cible,
  ou la « quantité à commander »). **Elle ne valide jamais la commande** : créneau et paiement restent à faire par vous.
- **Lien Courses U** : indispensable pour le rachat automatique (sans lien, l'aliment est seulement signalé). Collez l'URL de la
  fiche produit : la tablette complète nom, marque, rayon, code-barres, unité, photo et prix dans les 30 secondes, sans toucher
  à ce que vous avez saisi. En attendant, la tuile affiche « ⏳ Infos U à venir ».
- **Prix à jour** : chaque nuit (1 h – 6 h), la tablette relit le prix des fiches qui n'ont pas été relues depuis 7 jours
  (aussi avec « Vérifier maintenant »). Les changements de prix apparaissent dans le journal.
- **🛒 en haut** : ouvre Courses U. Sur la tablette, le bandeau vert indique si vous êtes connecté et si le magasin est choisi.
- **Produits occasionnels** : décochez « Rachat automatique » dans la fiche. Ils sont seulement signalés « Stock bas ».
- **Session Courses U** : toutes les 2 h 30 environ, et avant chaque série d'ajouts, la tablette ouvre Courses U en arrière-plan.
  Cela peut prolonger la session et vérifie que le compte est connecté et le magasin choisi. Si vous êtes déconnecté, un bandeau
  rouge s'affiche et les ajouts attendent : rien ne part dans un panier anonyme. Le journal (⚙️) note les déconnexions.
- **Connexion Courses U** : si la session expire ou si une vérification anti-robot apparaît, un bandeau rouge s'affiche.
  Touchez-le, connectez-vous : le panneau se referme tout seul et l'ajout automatique reprend.
- **« Ajouter sur U »** sur une tuile ouvre Courses U dans l'appli pour ajouter vous-même : dès que la quantité augmente
  dans le panier, la tuile est marquée et le panneau se referme.
- **Journal** : ⚙️ → Tablette Android montre ce que la tablette a fait (fiches complétées, ajouts au panier, erreurs).
- **Pas de doublon** : un aliment déjà au panier l'affiche partout (« 🛒 Au panier ×1 », ou « 🛒 1 sur 2 » s'il en manque).
- **Courses reçues** : dans À racheter, remet les stocks à niveau quand la commande est arrivée.
- **📅 Lire la date** (tablette Android) : dans la fiche (à côté de la date de péremption) ou après un scan de code-barres,
  la caméra lit la date imprimée sur l'emballage (ML Kit, sur la tablette, sans Internet). La date lue deux fois de suite
  s'affiche ; « Valider » l'enregistre. Formats reconnus : 12/05/2027, 12.05.27, 05/2027, « fin 05/2027 », 12 MAI 2027,
  12/05 ; la date annoncée par « avant », « DLC », « EXP »… est préférée à la date de fabrication.
- **📷 Scanner** (caméra avant) : produit connu → fiche rapide ; sinon fiche pré-remplie via [Open Food Facts](https://fr.openfoodfacts.org).
- **Suivi en quantité** : critique quand le stock ≤ seuil ; on commande `cible − stock` (ou la « quantité à commander » sans cible).
- **Suivi en niveau** : − / + font passer Plein → Moyen → Bas → Vide ; critique au niveau choisi.

> Après une mise à jour, relancez [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor : il ajoute ce qui manque sans toucher à vos données.

## Mises à jour : appli web et appli Android

L'appli Android n'est pas indépendante : c'est une coquille qui affiche l'appli web hébergée sur GitHub Pages
(https://romaindumas.github.io/garde-manger/), donc exactement le même code que dans un navigateur.
Elle n'ajoute que le plein écran, le Courses U intégré et l'automatisation toutes les 30 secondes.

| Ce qu'on modifie | Où ça part | Sur la tablette |
|---|---|---|
| L'appli elle-même : écrans, tuiles, fiches, textes, calculs | GitHub | Automatique, au prochain lancement ou rechargement |
| Les scripts qui lisent ou cliquent sur Courses U (`scripts/*-coursesu.js`) | GitHub | Automatique, relus toutes les heures |
| La base de données (`supabase/schema.sql`) | GitHub, puis relancer le SQL dans Supabase | Aucun changement |
| La coquille Android (`android/`) : panneau Courses U, fermeture automatique, automatisation | GitHub, puis nouvel APK | Il faut réinstaller l'APK |

Dans la plupart des cas, il suffit donc de publier sur GitHub (`git commit` puis `git push`, en incrémentant `VERSION` dans `sw.js`) :
la tablette et le site web prennent la nouvelle version tout seuls. GitHub ne se met pas à jour tout seul : chaque modification
doit être publiée.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `styles.css`, `app.js` | L'appli web (affichée par la tablette) |
| `config.js` | Réglages par défaut (URL et clé Supabase) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Fonctionnement hors ligne |
| `android/` | Appli Android : affichage plein écran, Courses U intégré, automatisation toutes les 30 s |
| `ocr-dates.js` | Trouve la date de péremption dans le texte lu par la caméra |
| `scripts/extract-coursesu.js` | Lit une fiche produit Courses U (nom, marque, prix, photo…) |
| `scripts/panier-coursesu.js` | Met un produit au panier en cliquant les boutons de la fiche |
| `scripts/etat-coursesu.js` | Lit l'état d'une page Courses U (quantité au panier, connexion, magasin) |
| `supabase/schema.sql` | Tables, sécurité (RLS) et fonctions utilisées par la tablette |

Les trois scripts `scripts/*-coursesu.js` sont téléchargés par la tablette depuis GitHub Pages (relus toutes les heures) :
si Courses U change ses pages, on les corrige et on publie, sans réinstaller l'appli.
