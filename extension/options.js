const DEFAULTS = {
  supabaseUrl: 'https://srtektusxcbcdxlopgks.supabase.co',
  supabaseKey: 'sb_publishable_GSGc3WgFUNxaFJw9tqF1Dw_4H1v3-Dd',
  token: '',
};
const $ = (id) => document.getElementById(id);
const fmt = (t) => new Date(t).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

async function show() {
  const s = { ...DEFAULTS, ...(await chrome.storage.local.get(null)) };
  for (const k of ['token', 'supabaseUrl', 'supabaseKey']) if (document.activeElement !== $(k)) $(k).value = s[k] || '';
  $('status').textContent = !s.token ? '⚠️ Collez le jeton pour activer l’extension.'
    : s.lastRun ? `Dernière vérification : ${fmt(s.lastRun)}` : 'En attente de la première vérification…';
  $('journal').innerHTML = '';
  for (const e of s.journal || []) {
    const li = document.createElement('li');
    const time = document.createElement('time');
    time.textContent = fmt(e.t);
    li.append(time, e.msg);
    $('journal').append(li);
  }
  if (!(s.journal || []).length) $('journal').innerHTML = '<li>Rien pour l’instant.</li>';
}

$('save').onclick = async () => {
  await chrome.storage.local.set({
    token: $('token').value.trim(),
    supabaseUrl: $('supabaseUrl').value.trim() || DEFAULTS.supabaseUrl,
    supabaseKey: $('supabaseKey').value.trim() || DEFAULTS.supabaseKey,
  });
  $('status').textContent = 'Enregistré, vérification en cours…';
};
$('run').onclick = async () => {
  $('status').textContent = 'Vérification en cours…';
  await chrome.runtime.sendMessage('run');
  show();
};
chrome.storage.onChanged.addListener(show);
show();
