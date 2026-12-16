# Garde-manger — consignes pour Claude

Appli Android pour tablette (dossier `android/`) qui affiche une PWA statique (HTML/CSS/JS sans build : `index.html`, `app.js`,
`styles.css`, `sw.js`) hébergée sur GitHub Pages, et qui remplit seule le panier Courses U en arrière-plan.
Données dans Supabase (schéma : `supabase/schema.sql`).

**Tout passe par la tablette Android** : il n'y a plus de tâche planifiée, d'extension Chrome ni de remplissage du panier
par Claude depuis le Mac. Ne pas en recréer.

## Règles

- À chaque mise en ligne d'une modification de l'appli web, incrémenter `VERSION` dans `sw.js`.
- Les scripts lus sur les pages Courses U (`scripts/extract-coursesu.js`, `scripts/panier-coursesu.js`, `scripts/etat-coursesu.js`)
  sont téléchargés par la tablette depuis GitHub Pages : une correction se publie sans réinstaller l'APK.
- Modification du code Android : reconstruire l'APK
  (`cd android && JAVA_HOME=/opt/homebrew/opt/openjdk@17/libexec/openjdk.jdk/Contents/Home ./gradlew assembleRelease`)
  et le copier en `GardeManger.apk` à la racine (non versionné).
- La tablette ne valide jamais la commande, ne choisit pas de créneau et ne paie pas. Elle ne saisit aucun mot de passe et
  ne contourne aucune vérification anti-robot : elle affiche un bandeau et l'utilisateur se connecte lui-même.
