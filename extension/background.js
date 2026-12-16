// Garde-manger — complète les fiches dont le lien Courses U vient d'être saisi.
// Toutes les 30 s : demande à Supabase les fiches à compléter, ouvre chaque fiche Courses U
// dans un onglet en arrière-plan, lit les infos (extract-coursesu.js) et les enregistre.
// Ne touche jamais au panier. Une page de vérification anti-robot est simplement ignorée.

const DEFAULTS = {
  supabaseUrl: 'https://srtektusxcbcdxlopgks.supabase.co',
  supabaseKey: 'sb_publishable_GSGc3WgFUNxaFJw9tqF1Dw_4H1v3-Dd',
  token: '',
};
const RETRY_AFTER = 60 * 60 * 1000; // fiche illisible : on réessaie dans une heure
const PRODUCT_URL = /^https:\/\/www\.coursesu\.com\/p\/[^?#]+\.html$/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function config() {
  return { ...DEFAULTS, ...(await chrome.storage.local.get(['supabaseUrl', 'supabaseKey', 'token'])) };
}

async function rpc(c, fn, args = {}) {
  const res = await fetch(`${c.supabaseUrl.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: c.supabaseKey, Authorization: `Bearer ${c.supabaseKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: c.token, ...args }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${fn} : ${res.status} ${text.slice(0, 160)}`);
  return text ? JSON.parse(text) : null;
}

async function log(msg) {
  const { journal = [] } = await chrome.storage.local.get('journal');
  journal.unshift({ t: Date.now(), msg });
  await chrome.storage.local.set({ journal: journal.slice(0, 40) });
}

function badge(text, color = '#2e7d4f') {
  chrome.action.setBadgeText({ text });
  chrome.action.setBadgeBackgroundColor({ color });
}

function waitLoaded(tabId, timeout = 30000) {
  return new Promise((resolve, reject) => {
    const done = (ok) => { clearTimeout(timer); chrome.tabs.onUpdated.removeListener(onUpd); ok ? resolve() : reject(new Error('page trop longue à charger')); };
    const onUpd = (id, info) => { if (id === tabId && info.status === 'complete') done(true); };
    const timer = setTimeout(() => done(false), timeout);
    chrome.tabs.onUpdated.addListener(onUpd);
    chrome.tabs.get(tabId).then((t) => { if (t.status === 'complete') done(true); }, () => done(false));
  });
}

async function readProduct(url) {
  const tab = await chrome.tabs.create({ url, active: false });
  try {
    await waitLoaded(tab.id);
    await sleep(2500); // le bloc prix et les photos arrivent après le chargement
    const [res] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['extract-coursesu.js'] });
    return res && res.result;
  } finally {
    chrome.tabs.remove(tab.id).catch(() => {});
  }
}

let running = false;
async function run() {
  if (running) return;
  running = true;
  try {
    const c = await config();
    if (!c.token) { badge('?', '#b26a00'); return; }
    const todo = await rpc(c, 'get_enrich_todo');
    const { skip = {} } = await chrome.storage.local.get('skip');
    let failed = false;
    for (const f of todo) {
      if (skip[f.id] > Date.now()) continue;
      const url = String(f.u_url || '').split(/[?#]/)[0];
      if (!PRODUCT_URL.test(url)) {
        skip[f.id] = Date.now() + RETRY_AFTER;
        await log(`Lien ignoré (pas une fiche produit Courses U) : ${f.u_url}`);
        continue;
      }
      try {
        const info = await readProduct(url);
        if (info && info.u_product_name && (info.u_price || info.image_path)) {
          await rpc(c, 'set_item_info', { p_id: f.id, p_info: info });
          delete skip[f.id];
          await log(`✓ ${info.name || info.u_product_name}${info.u_price ? ` — ${String(info.u_price).replace('.', ',')} €` : ''}`);
        } else {
          skip[f.id] = Date.now() + RETRY_AFTER;
          failed = true;
          await log(`Page illisible (vérification anti-robot, connexion ou produit retiré) : ${url} — nouvel essai dans 1 h`);
        }
      } catch (e) {
        skip[f.id] = Date.now() + RETRY_AFTER;
        failed = true;
        await log(`Erreur sur ${url} : ${e.message || e}`);
      }
    }
    await chrome.storage.local.set({ skip, lastRun: Date.now() });
    badge(failed ? '!' : '', failed ? '#b3261e' : undefined);
  } catch (e) {
    badge('!', '#b3261e');
    await log(`Erreur : ${e.message || e}`);
    await chrome.storage.local.set({ lastRun: Date.now() });
  } finally {
    running = false;
  }
}

function schedule() {
  chrome.alarms.create('poll', { periodInMinutes: 0.5 });
  run();
}

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'poll') run(); });
chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.token || ch.supabaseUrl)) run(); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m === 'run') { chrome.storage.local.remove('skip').then(run).then(() => reply(true)); return true; }
  return false;
});
