// Réglages par défaut, partagés par tous les appareils du foyer.
// Si vous les remplissez, chacun n'aura plus qu'à saisir l'email et le mot de passe du foyer.
// La clé "anon" (ou "publishable") de Supabase est publique par nature :
// les données restent protégées par la connexion et les règles RLS.
export const DEFAULT_CONFIG = {
  supabaseUrl: '',      // ex. 'https://abcdefgh.supabase.co'
  supabaseKey: '',      // clé anon / publishable du projet
  alertDays: 3,         // alerte de péremption, en jours
  searchUrl: 'https://www.coursesu.com/recherche?q={q}', // recherche Courses U ({q} = texte)
};
