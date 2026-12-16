// Réglages par défaut, partagés par tous les appareils du foyer.
// Si vous les remplissez, chacun n'aura plus qu'à saisir l'email et le mot de passe du foyer.
// La clé "anon" (ou "publishable") de Supabase est publique par nature :
// les données restent protégées par la connexion et les règles RLS.
export const DEFAULT_CONFIG = {
  supabaseUrl: 'https://srtektusxcbcdxlopgks.supabase.co',    // ex. 'https://abcdefgh.supabase.co'
  supabaseKey: 'sb_publishable_GSGc3WgFUNxaFJw9tqF1Dw_4H1v3-Dd',    // clé anon / publishable du projet
  alertDays: 3,         // alerte de péremption, en jours
  camera: 'user',       // caméra du scanner et des photos : 'user' (avant, iPad fixé au mur) ou 'environment' (arrière)
  searchUrl: 'https://www.coursesu.com/recherche?q={q}', // recherche Courses U ({q} = texte)
};
