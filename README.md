# 🥫 Garde-manger

Une appli pour suivre vos stocks d'aliments sur iPad. Elle détecte les produits en stock critique, et Claude ajoute ensuite ces produits à votre panier **Courses U**.

- C'est une **PWA** : elle s'installe sur l'iPad depuis Safari, sans App Store, et c'est gratuit.
- Les **données** sont stockées dans **Supabase** (offre gratuite) et synchronisées en temps réel entre les appareils du foyer.
- L'appli est **hébergée** sur **GitHub Pages** (gratuit).
- Pour **remplir le panier**, Claude utilise Chrome sur votre Mac.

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

> L'offre gratuite de Supabase met le projet en pause après 7 jours sans aucune activité. Si cela arrive, il suffit de le réactiver depuis le tableau de bord.

## 2. Mettre l'appli en ligne avec GitHub Pages

1. Sur GitHub, créez un dépôt (par exemple `garde-manger`). Il peut être public : il ne contient aucun secret, car `.env.local` est ignoré.
2. Depuis ce dossier :
   ```bash
   git init && git add . && git commit -m "Garde-manger"
   git branch -M main
   git remote add origin https://github.com/<votre-compte>/garde-manger.git
   git push -u origin main
   ```
3. Sur GitHub, allez dans **Settings → Pages → Source : Deploy from a branch**, choisissez **main** et **/ (root)**, puis **Save**.
4. Après environ une minute, l'appli est disponible sur `https://<votre-compte>.github.io/garde-manger/`.

Pour chaque mise à jour, incrémentez `VERSION` dans `sw.js`, puis faites `git commit` et `git push`.

## 3. Installer sur l'iPad

1. Ouvrez l'adresse GitHub Pages dans **Safari**.
2. Touchez **Partager** puis **Sur l'écran d'accueil**.
3. Lancez l'appli depuis l'icône. Saisissez l'URL et la clé Supabase (sauf si elles sont déjà dans `config.js`), puis l'email et le mot de passe du foyer.

Faites de même sur les autres appareils du foyer : iPhone, Mac, etc.

## 4. Laisser Claude remplir le panier Courses U

À faire une seule fois, sur le Mac :

1. Dans l'appli, ouvrez **Réglages → Jeton pour Claude → Générer un jeton**, puis copiez-le.
2. Dans ce dossier, copiez `.env.example` en `.env.local` et remplissez-le : URL Supabase, clé anon et jeton.
3. Installez l'extension **Claude in Chrome**. Dans Chrome, connectez-vous à <https://www.coursesu.com> et choisissez votre magasin drive.

Ensuite, à chaque fois, ouvrez Claude dans ce dossier et dites :

> **remplis mon panier U**

Claude lit la liste « À racheter » et ajoute chaque produit dans votre Chrome. Il retient le produit U choisi pour les fois suivantes, puis marque les aliments « Dans le panier » dans l'appli. **Vous validez le créneau et payez vous-même.**
Quand les courses sont arrivées, utilisez l'onglet **À racheter** puis **Courses reçues**. Les stocks se remettent à niveau.

Le jeton ne donne accès qu'à la liste de courses et au statut panier. Pour le révoquer, il suffit d'en générer un nouveau.

---

## Utilisation

| Onglet | Rôle |
|---|---|
| **Stock** | Tuiles photo rangées par rayon : **−** quand vous consommez, **+** quand vous rangez, **⋯** pour la fiche. |
| **À racheter** | Ce qui manque (avec « 1 sur 2 au panier » si c'est partiel), puis ce qui est déjà au panier Courses U. |
| **Péremption** | Les aliments triés par date, avec une alerte avant la date limite (3 jours par défaut, réglable). |

- **Rachat automatique** (par défaut) : dès qu'un aliment devient critique, il passe en « ⏳ Ajout auto » et Claude l'ajoute au panier Courses U depuis le Mac, à la prochaine vérification planifiée. La bannière vous le signale et propose « L'ajouter moi-même » pour ne pas attendre.
- **Produits occasionnels** : décochez « Rachat automatique » dans la fiche. Ils sont seulement signalés « Stock bas » (section à part dans À racheter), jamais ajoutés automatiquement.
- **Caméra** : le scanner et les photos utilisent la caméra avant (iPad fixé au mur) ; modifiable dans Réglages.
- **Pas de doublon** : un aliment déjà au panier l'affiche partout (« 🛒 Au panier ×1 », ou « 🛒 1 sur 2 » s'il en manque), avec l'heure d'ajout ; la bannière dit alors « déjà dans le panier ». Les ajouts faits sur un autre appareil ou par Claude s'affichent en direct.
- **📷 Scanner** : produit connu → fiche rapide ; sinon, fiche pré-remplie via [Open Food Facts](https://fr.openfoodfacts.org) (nom, marque, photo). Dans la fiche, **📷 Photo** permet aussi de photographier le produit.
- **Suivi en quantité** : critique quand le stock ≤ seuil ; on commande `cible − stock` (ou la « quantité à commander » sans cible).
- **Suivi en niveau** : − / + font passer Plein → Moyen → Bas → Vide ; critique au niveau choisi.
- **Lien Courses U** : collez seulement l'URL de la fiche produit (le nom devient facultatif). Claude recopie nom, marque, rayon, code-barres, unité, photo et prix — sans toucher à ce que vous avez saisi — chaque jour à 11 h et 20 h (Mac allumé, app Claude et Chrome ouverts) ou dès que vous lui dites « complète les fiches ».
- **Favori « Envoyer au Garde-manger »** (iPad, Safari) : sur une fiche produit Courses U, touchez ce favori ; l'appli s'ouvre et crée la fiche (pré-remplie, à régler puis enregistrer) ou complète celle qui a le même lien ou code-barres — tout de suite, sans Claude. Installation : Réglages ⚙️ → « Copier le favori », puis suivez les 3 étapes affichées. En attendant, la tuile affiche « ⏳ Infos U à venir ». Avec les prix, l'onglet À racheter affiche un total estimé.

> Après une mise à jour de l'appli, relancez [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor : il ajoute ce qui manque sans toucher à vos données.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `styles.css`, `app.js` | L'appli |
| `config.js` | Réglages par défaut (URL et clé Supabase facultatives) |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installation et fonctionnement hors ligne |
| `supabase/schema.sql` | Tables, sécurité (RLS) et fonctions pour Claude |
| `scripts/panier.mjs` | Outil en ligne de commande utilisé par Claude pour la liste et le statut panier |
| `CLAUDE.md` | Procédure suivie par Claude pour remplir le panier |

## Extension Chrome (Mac) : fiches complétées en 30 secondes

Le dossier `extension/` contient une extension Chrome qui, tant que Chrome est ouvert, vérifie toutes les 30 s
s'il y a des fiches avec un lien Courses U à compléter, ouvre la fiche en arrière-plan, recopie les infos et referme l'onglet.
Elle ne touche jamais au panier ; une page de vérification anti-robot est ignorée (nouvel essai une heure plus tard).

1. Chrome → `chrome://extensions` → activer **Mode développeur** → **Charger l'extension non empaquetée** → choisir le dossier `extension`.
2. Cliquer sur l'icône de l'extension, coller le jeton Claude (valeur `GM_AGENT_TOKEN` de `.env.local`), **Enregistrer**.
3. Le journal de l'extension montre les fiches complétées. Après une mise à jour du dossier, cliquer sur ↻ dans `chrome://extensions`.

`extension/extract-coursesu.js` est une copie de `scripts/extract-coursesu.js` : modifier les deux ensemble.

## Tablette Android autonome (dossier `android/`)

Appli Android qui affiche le Garde-manger en plein écran (écran toujours allumé) et embarque un Courses U intégré.
Toutes les 30 s, elle :
- complète les fiches qui ont un lien Courses U ;
- met au panier Courses U les aliments en rachat automatique devenus critiques **qui ont un lien Courses U**
  (elle clique « Ajouter à mon panier » puis « + » sur la fiche produit, jusqu'à la quantité à commander) ;
- ne valide jamais la commande. Si Courses U demande une connexion ou une vérification anti-robot, un bandeau rouge
  s'affiche : touchez-le, connectez-vous ou passez la vérification ; le panneau se referme tout seul une fois connecté
  avec le magasin choisi.
- « Ajouter sur U » sur une tuile ouvre Courses U dans l'appli : dès que la quantité augmente dans le panier, la tuile est marquée
  et le panneau se referme tout seul (sinon, à la fermeture, l'appli demande combien ont été ajoutés).

Les scripts lus sur les pages Courses U (`scripts/extract-coursesu.js`, `scripts/panier-coursesu.js`) sont téléchargés depuis
GitHub Pages : une correction de ces scripts ne demande pas de réinstaller l'appli.

Installation : construire l'APK (`cd android && ./gradlew assembleRelease`, Java 17 + SDK Android 35), le copier sur la tablette
et l'ouvrir (autoriser l'installation depuis cette source). Dans l'appli : se connecter, ⚙️ → « Tablette Android » →
**Activer sur cette tablette**, puis **Ouvrir Courses U** pour se connecter et choisir le magasin.
Sur une Samsung : Paramètres → Batterie → « Protéger la batterie » (charge limitée à 80-85 %) pour un usage toujours branché.
