import { DEFAULT_CONFIG } from './config.js';
import { findExpiryDate } from './ocr-dates.js';

/* =========================================================
   Constantes
   ========================================================= */
const LEVELS = ['Vide', 'Bas', 'Moyen', 'Plein'];
// Rayons de Courses U (la tablette reprend le rayon de la fiche produit)
const CATEGORIES = [
  'Fruits et Légumes', 'Viandes, poissons', 'Charcuterie, traiteur', 'Produits laitiers, oeufs et fromages',
  'Surgelés', 'Epicerie salée', 'Epicerie sucrée', 'Pains, Viennoiseries et Pâtisseries', 'Boissons sans alcool',
  'Bières, vins, alcools', 'Bio', 'Nutrition et régimes alimentaires', 'Univers bébé', 'Hygiène et beauté',
  'Animalerie', 'Entretien et nettoyage', 'Maison et loisirs', 'Autre',
];
const CAT_EMOJI = {
  'Fruits et Légumes': '🥕', 'Viandes, poissons': '🥩', 'Charcuterie, traiteur': '🍗',
  'Produits laitiers, oeufs et fromages': '🧀', 'Surgelés': '🧊', 'Epicerie salée': '🥫', 'Epicerie sucrée': '🍫',
  'Pains, Viennoiseries et Pâtisseries': '🥖', 'Boissons sans alcool': '🧃', 'Bières, vins, alcools': '🍷', 'Bio': '🌱',
  'Nutrition et régimes alimentaires': '🥗', 'Univers bébé': '🍼', 'Hygiène et beauté': '🧴', 'Animalerie': '🐾',
  'Entretien et nettoyage': '🧽', 'Maison et loisirs': '🏠', 'Autre': '📦',
  // anciens noms de rayons
  'Fruits & légumes': '🥕', 'Frais': '🧀', 'Viandes & poissons': '🥩', 'Boulangerie': '🥖', 'Épicerie salée': '🥫',
  'Épicerie sucrée': '🍫', 'Boissons': '🧃', 'Hygiène': '🧴', 'Entretien': '🧽', 'Bébé': '🍼', 'Animaux': '🐾',
};
const FIELDS = [
  'name', 'brand', 'category', 'barcode', 'image_url', 'mode', 'qty', 'unit', 'threshold', 'target',
  'level', 'critical_level', 'order_qty', 'expires_on', 'u_url', 'u_product_name',
  'cart_status', 'cart_qty', 'cart_added_at', 'cart_note', 'notes', 'auto_reorder',
  'u_price', 'u_unit_price', 'enriched_url',
];
const FORM_FIELDS = [
  'name', 'brand', 'category', 'barcode', 'image_url', 'mode', 'qty', 'unit', 'threshold', 'target',
  'level', 'critical_level', 'order_qty', 'expires_on', 'u_url', 'u_product_name', 'notes', 'auto_reorder',
];
const NUMERIC = new Set(['qty', 'threshold', 'target', 'level', 'critical_level', 'order_qty', 'cart_qty']);
const DEFAULTS = {
  brand: null, category: null, barcode: null, image_url: null, mode: 'qty', qty: 0, unit: null,
  threshold: 0, target: null, level: 3, critical_level: 1, order_qty: 1, expires_on: null,
  u_url: null, u_product_name: null, cart_status: 'none', cart_qty: null, cart_added_at: null, cart_note: null, notes: null, auto_reorder: true, u_price: null, u_unit_price: null, enriched_url: null,
};
const SCANNER_LIB = 'https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js';
const SUPABASE_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

/* =========================================================
   Utilitaires
   ========================================================= */
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v, d = 0) => (v === null || v === undefined || v === '' || isNaN(Number(v)) ? d : Number(v));
const fmt = (n) => num(n).toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const today = () => { const t = new Date(); t.setHours(0, 0, 0, 0); return t; };
const isoDate = (offset = 0) => { const x = today(); x.setDate(x.getDate() + offset); return x.toLocaleDateString('sv-SE'); };
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const byName = (a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' });
const normalize = (it) => ({ ...DEFAULTS, ...it, cart_status: it.cart_status || 'none' });

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement('script');
    s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('chargement impossible'));
    document.head.appendChild(s);
  });
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

/* =========================================================
   Règles métier
   ========================================================= */
function isCritical(it) {
  return it.mode === 'level'
    ? num(it.level, 3) <= num(it.critical_level, 1)
    : num(it.qty) <= num(it.threshold);
}
// Même règle que public.item_to_order() côté Supabase
function toOrder(it) {
  if (it.mode === 'qty' && it.target !== null && it.target !== '' && num(it.target) > num(it.qty)) {
    return num(it.target) - num(it.qty);
  }
  return Math.max(num(it.order_qty, 1), 1);
}
function daysLeft(it) {
  if (!it.expires_on) return null;
  const d = new Date(it.expires_on + 'T00:00:00');
  return Math.round((d - today()) / 86400000);
}
const inCart = (it) => it.cart_status === 'in_cart';
const cartQty = (it) => (inCart(it) ? num(it.cart_qty, 0) : 0);
// Quantité qui manque encore (à commander moins ce qui est déjà au panier)
const isAuto = (it) => it.auto_reorder !== false;
const missing = (it) => (isCritical(it) && isAuto(it) ? Math.max(toOrder(it) - cartQty(it), 0) : 0);
// Produit occasionnel (sans rachat automatique) dont le stock est bas
const lowStock = (it) => !isAuto(it) && isCritical(it) && !inCart(it);
// Lien Courses U saisi mais infos pas encore recopiées par la tablette
const pendingInfo = (it) => !!it.u_url && it.u_url !== it.enriched_url;
const euro = (n) => num(n).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

function relTime(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  const hm = d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }).replace(':', ' h ');
  const days = Math.round((today() - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (days === 0) return `aujourd’hui à ${hm}`;
  if (days === 1) return `hier à ${hm}`;
  return `le ${d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} à ${hm}`;
}

function receivedChanges(it) {
  const qty = num(it.cart_qty, toOrder(it));
  const base = { cart_status: 'none', cart_qty: null, cart_added_at: null, cart_note: null };
  return it.mode === 'level' ? { ...base, level: 3 } : { ...base, qty: num(it.qty) + qty };
}
function uLink(it) {
  if (it.u_url) return it.u_url;
  const q = [it.name, it.brand].filter(Boolean).join(' ');
  return (state.cfg.searchUrl || DEFAULT_CONFIG.searchUrl).replace('{q}', encodeURIComponent(q));
}

/* =========================================================
   Configuration
   ========================================================= */
function savedConfig() {
  try { return JSON.parse(localStorage.getItem('gm.config')) || {}; } catch { return {}; }
}
function loadConfig() {
  const c = { ...DEFAULT_CONFIG, ...savedConfig() };
  if (!c.mode && c.supabaseUrl && c.supabaseKey) c.mode = 'supabase';
  return c;
}
// Thème : « dark » ou « light » choisi dans les réglages, sinon celui de l'appareil
const systemDark = matchMedia('(prefers-color-scheme: dark)');
const isDark = () => (state.cfg.theme ? state.cfg.theme === 'dark' : systemDark.matches);
function applyTheme() { document.documentElement.dataset.theme = isDark() ? 'dark' : 'light'; }
systemDark.addEventListener('change', () => { if (!state.cfg.theme) applyTheme(); });

function saveConfig(changes) {
  localStorage.setItem('gm.config', JSON.stringify({ ...savedConfig(), ...changes }));
  state.cfg = loadConfig();
}

/* =========================================================
   Stockage : démo (appareil) ou Supabase (cloud)
   ========================================================= */
class LocalStore {
  key = 'gm.demo.items';
  loggedIn = true;
  label = 'Mode démo (données sur cet appareil)';
  async init() {
    if (!localStorage.getItem(this.key)) this.write(demoItems());
  }
  read() { try { return JSON.parse(localStorage.getItem(this.key)) || []; } catch { return []; } }
  write(all) { localStorage.setItem(this.key, JSON.stringify(all)); }
  async list() { return this.read().map(normalize); }
  async insert(obj) {
    const now = new Date().toISOString();
    const item = normalize({ ...obj, id: crypto.randomUUID(), created_at: now, updated_at: now });
    this.write([...this.read(), item]);
    return item;
  }
  async update(id, changes) {
    const all = this.read();
    const i = all.findIndex((x) => x.id === id);
    if (i < 0) throw new Error('aliment introuvable');
    all[i] = { ...all[i], ...changes, updated_at: new Date().toISOString() };
    this.write(all);
    return normalize(all[i]);
  }
  async remove(id) { this.write(this.read().filter((x) => x.id !== id)); }
  subscribe(cb) { window.addEventListener('storage', (e) => { if (e.key === this.key) cb(); }); }
  async createToken() { throw new Error('Disponible seulement avec Supabase'); }
  async logout() {}
}

class SupaStore {
  constructor(url, key) { this.url = url.replace(/\/+$/, ''); this.key = key; this.session = null; }
  get loggedIn() { return !!this.session; }
  get label() { return `Supabase — ${this.session?.user?.email || 'non connecté'}`; }
  async init() {
    const { createClient } = await import(SUPABASE_LIB);
    this.sb = createClient(this.url, this.key, { auth: { persistSession: true, autoRefreshToken: true } });
    const { data, error } = await this.sb.auth.getSession();
    if (error) throw error;
    this.session = data.session;
    this.sb.auth.onAuthStateChange((_e, session) => { this.session = session; });
  }
  async login(email, password) {
    const { data, error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    this.session = data.session;
  }
  async logout() { await this.sb.auth.signOut(); this.session = null; }
  async list() {
    const { data, error } = await this.sb.from('items').select('*').order('name');
    if (error) throw error;
    return data.map(normalize);
  }
  async insert(obj) {
    const row = Object.fromEntries(FIELDS.filter((f) => f in obj).map((f) => [f, obj[f]]));
    const { data, error } = await this.sb.from('items').insert(row).select().single();
    if (error) throw error;
    return normalize(data);
  }
  async update(id, changes) {
    const row = Object.fromEntries(Object.entries(changes).filter(([k]) => FIELDS.includes(k)));
    const { data, error } = await this.sb.from('items').update(row).eq('id', id).select().single();
    if (error) throw error;
    return normalize(data);
  }
  async remove(id) {
    const { error } = await this.sb.from('items').delete().eq('id', id);
    if (error) throw error;
  }
  subscribe(cb) {
    this.sb.channel('items-changes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items' }, () => cb())
      .subscribe();
  }
  // Jeton existant (sans invalider celui du Mac), ou nouveau s'il n'y en a pas
  async currentToken() {
    const { data, error } = await this.sb.from('agent_tokens').select('token').limit(1);
    if (error) throw error;
    return data[0]?.token || this.createToken();
  }
  async createToken() {
    await this.sb.from('agent_tokens').delete().neq('token', '');
    const { data, error } = await this.sb.from('agent_tokens').insert({}).select().single();
    if (error) throw error;
    return data.token;
  }
}

function demoItems() {
  return [
    { name: 'Thon au naturel', brand: 'Petit Navire', category: 'Epicerie salée', qty: 1, unit: 'boîtes', threshold: 1, target: 4, cart_status: 'in_cart', cart_qty: 1, cart_added_at: new Date(Date.now() - 86400000).toISOString() },
    { name: 'Spaghetti', brand: 'Panzani', category: 'Epicerie salée', qty: 3, unit: 'paquets', threshold: 1, target: 4 },
    { name: 'Riz basmati', category: 'Epicerie salée', mode: 'level', level: 1, critical_level: 1, order_qty: 1 },
    { name: "Huile d'olive", category: 'Epicerie salée', mode: 'level', level: 2, critical_level: 1, order_qty: 1 },
    { name: 'Lait demi-écrémé', brand: 'U', category: 'Produits laitiers, oeufs et fromages', qty: 2, unit: 'L', threshold: 2, target: 6, expires_on: isoDate(5) },
    { name: 'Yaourts nature', brand: 'U', category: 'Produits laitiers, oeufs et fromages', qty: 4, unit: 'pots', threshold: 2, target: 8, expires_on: isoDate(2) },
    { name: 'Beurre doux', category: 'Produits laitiers, oeufs et fromages', qty: 1, unit: 'plaquette', threshold: 0, target: 2, expires_on: isoDate(-1) },
    { name: 'Café moulu', brand: 'Carte Noire', category: 'Epicerie sucrée', mode: 'level', level: 0, critical_level: 1, order_qty: 2, cart_status: 'in_cart', cart_qty: 2, cart_added_at: new Date().toISOString() },
    { name: 'Petits pois', category: 'Surgelés', qty: 2, unit: 'sachets', threshold: 1, target: 3 },
    { name: "Boisson végétale lait d'amande grillée", brand: 'ALPRO', category: 'Produits laitiers, oeufs et fromages', qty: 1, unit: 'brique', threshold: 1, target: 3,
      u_url: 'https://www.coursesu.com/p/boisson-vegetale-lait-damande-grillee-alpro--brique-1l/6153828.html', enriched_url: 'https://www.coursesu.com/p/boisson-vegetale-lait-damande-grillee-alpro--brique-1l/6153828.html',
      u_price: 2.28, u_unit_price: '2,28 €/l', image_url: 'https://static.coursesu.com/dw/image/v2/BBQX_PRD/on/demandware.static/-/Sites-digitalu-master-catalog/default/dw9202c486/5411188110835_H1N1_6153828_S10.png?sw=300&sh=300' },
    { name: '', category: null, qty: 0, threshold: 0, u_url: 'https://www.coursesu.com/p/exemple/123456.html' },
    { name: 'Curry en poudre', category: 'Epicerie salée', mode: 'level', level: 1, critical_level: 1, order_qty: 1, auto_reorder: false },
    { name: 'Liquide vaisselle', category: 'Entretien et nettoyage', mode: 'level', level: 3, critical_level: 1, order_qty: 1 },
    { name: 'Papier toilette', category: 'Hygiène et beauté', qty: 4, unit: 'rouleaux', threshold: 4, target: 12 },
  ].map((x) => normalize({ ...x, id: crypto.randomUUID() }));
}

/* =========================================================
   État
   ========================================================= */
const state = {
  cfg: loadConfig(),
  store: null,
  items: [],
  view: localStorage.getItem('gm.view') || 'stock',
  q: '',
  localCart: new Set(), // ajouts au panier faits depuis cet appareil (pas d'alerte en double)
};
const root = $('#root');

/* =========================================================
   Démarrage
   ========================================================= */
async function boot() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  bindDialogs();
  const c = state.cfg;
  if (c.mode === 'demo') state.store = new LocalStore();
  else if (c.mode === 'supabase' && c.supabaseUrl && c.supabaseKey) state.store = new SupaStore(c.supabaseUrl, c.supabaseKey);
  else return renderWelcome();

  try {
    await state.store.init();
  } catch (e) {
    return renderWelcome(`Impossible de joindre Supabase : ${e.message || e}`);
  }
  if (!state.store.loggedIn) return renderLogin();
  startApp();
}

async function startApp() {
  renderShell();
  await reload();
  state.store.subscribe(reloadSoon);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  const net = () => { $('#net').hidden = navigator.onLine; };
  window.addEventListener('online', () => { net(); reload(); });
  window.addEventListener('offline', net);
  net();
}

const reloadSoon = debounce(() => reload(), 300);
async function reload() {
  try {
    const before = new Map(state.items.map((it) => [it.id, it]));
    const seq = saveSeq;
    const list = await state.store.list();
    // Un enregistrement est passé entre-temps : cette liste est peut-être déjà périmée, on relira juste après
    if (saving.size || seq !== saveSeq) return reloadSoon();
    state.items = list;
    if (before.size) announceCartChanges(before);
    localStorage.setItem('gm.cache', JSON.stringify(state.items));
  } catch (e) {
    const cached = JSON.parse(localStorage.getItem('gm.cache') || '[]');
    if (!state.items.length) state.items = cached.map(normalize);
    toast(`Chargement impossible : ${e.message || e}`);
  }
  renderView();
  refreshQuick();
}

/* =========================================================
   Écrans d'accueil et de connexion
   ========================================================= */
function renderWelcome(err) {
  root.innerHTML = `
  <div class="welcome">
    <div class="logo">🥫</div>
    <h1>Garde-manger</h1>
    <p>Suivez vos stocks, repérez ce qui manque et faites remplir votre panier Courses U par la tablette.</p>
    ${err ? `<p class="badge crit">${esc(err)}</p>` : ''}
    <form id="f-setup">
      <label>URL du projet Supabase<input name="url" type="url" required placeholder="https://xxxx.supabase.co" value="${esc(state.cfg.supabaseUrl)}"></label>
      <label>Clé publique (anon / publishable)<input name="key" required value="${esc(state.cfg.supabaseKey)}"></label>
      <button class="btn primary">Connecter</button>
    </form>
    <div class="stack">
      <button class="btn" id="b-demo">Essayer en mode démo (données sur cet appareil)</button>
    </div>
  </div>`;
  $('#f-setup').onsubmit = (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    saveConfig({ mode: 'supabase', supabaseUrl: fd.get('url').trim(), supabaseKey: fd.get('key').trim() });
    location.reload();
  };
  $('#b-demo').onclick = () => { saveConfig({ mode: 'demo' }); location.reload(); };
}

function renderLogin(err) {
  root.innerHTML = `
  <div class="welcome">
    <div class="logo">🥫</div>
    <h1>Connexion</h1>
    <p>Saisissez l'email et le mot de passe du compte du foyer.</p>
    ${err ? `<p class="badge crit">${esc(err)}</p>` : ''}
    <form id="f-login">
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Mot de passe<input name="password" type="password" autocomplete="current-password" required></label>
      <button class="btn primary">Se connecter</button>
    </form>
    <div class="stack"><button class="btn ghost" id="b-reset">Changer de projet Supabase</button></div>
  </div>`;
  $('#f-login').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await state.store.login(fd.get('email').trim(), fd.get('password'));
      startApp();
    } catch (er) {
      renderLogin(er.message === 'Invalid login credentials' ? 'Email ou mot de passe incorrect.' : er.message);
    }
  };
  $('#b-reset').onclick = () => { saveConfig({ mode: null }); location.reload(); };
}

/* =========================================================
   Structure principale
   ========================================================= */
function renderShell() {
  root.innerHTML = `
  ${state.cfg.mode === 'demo' ? '<div class="offline">Mode démo : données enregistrées sur cet appareil uniquement</div>' : ''}
  <div id="net" class="offline" hidden>Hors ligne : les modifications ne seront pas enregistrées</div>
  <header class="topbar">
    <nav class="tabs">
      <button data-view="stock">Stock</button>
      <button data-view="buy">À racheter <span class="count" id="c-buy"></span></button>
      <button data-view="expiry">Péremption <span class="count warn" id="c-exp"></span></button>
    </nav>
    <label class="hsearch" aria-label="Rechercher">
      <span class="hsearch-icon" aria-hidden="true">🔍</span>
      <input class="search" type="search" placeholder="Rechercher un aliment, une marque…">
    </label>
    <div class="actions">
      <a class="icon-btn" href="https://www.coursesu.com/" target="_blank" rel="noopener" aria-label="Ouvrir Courses U (vérifier la connexion)" title="Ouvrir Courses U">🛒</a>
      <button class="icon-btn" data-act="settings" aria-label="Réglages" title="Réglages">⚙️</button>
      <button class="icon-btn primary" data-act="add" aria-label="Ajouter un aliment" title="Ajouter">+</button>
    </div>
  </header>
  <main><div id="content"></div></main>`;
  root.onclick = onClick;
  bindLongPress();
  root.oninput = (e) => {
    if (e.target.matches('.search')) {
      state.q = e.target.value;
      if (state.q && state.view !== 'stock') { // la recherche porte sur le stock
        state.view = 'stock';
        localStorage.setItem('gm.view', state.view);
        return renderView();
      }
      renderContent();
    }
  };
  root.onkeydown = (e) => {
    if (e.key === 'Escape' && e.target.matches('.search')) { e.target.value = ''; state.q = ''; renderContent(); e.target.blur(); }
  };
}

function renderView() {
  if (!$('#content')) return;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  const nBuy = state.items.filter((it) => missing(it) > 0).length;
  const nExp = state.items.filter((it) => { const d = daysLeft(it); return d !== null && d <= num(state.cfg.alertDays, 3); }).length;
  setCount('c-buy', nBuy);
  setCount('c-exp', nExp);
  renderContent();
}
function setCount(id, n) { const el = $('#' + id); el.textContent = n || ''; el.dataset.n = n; }

function renderContent() {
  const el = $('#content');
  if (!el) return;
  el.parentElement.classList.toggle('flush', !!state.cfg.compact && state.view === 'stock');
  const html = activationNotice() + (state.view === 'buy' ? viewBuy() : state.view === 'expiry' ? viewExpiry() : viewStock());
  if (html === el.lastHtml) return; // rien de neuf : remplacer une tuile sous le doigt ferait perdre l'appui
  el.lastHtml = html;
  if (!updateMinis(el, html)) el.innerHTML = html;
}

// Mêmes tuiles compactes qu'avant : on change seulement le stock, sans recharger les photos (pas de clignotement)
function updateMinis(el, html) {
  const old = el.querySelector('.minis');
  if (!old || !!el.querySelector('.notice') !== html.includes('class="notice"')) return false;
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const fresh = tpl.content.querySelector('.minis');
  if (!fresh || fresh.children.length !== old.children.length) return false;
  const pairs = [...old.children].map((o, i) => [o, fresh.children[i]]);
  if (pairs.some(([o, n]) => o.dataset.id !== n.dataset.id)) return false;
  for (const [o, n] of pairs) {
    o.className = n.className;
    o.setAttribute('aria-label', n.getAttribute('aria-label'));
    const part = (s) => [o.querySelector(s), n.querySelector(s)];
    const [op, np] = part('.mini-pic');
    if (op.dataset.src !== np.dataset.src) op.replaceWith(np);
    for (const s of ['.mini-name', '.mini-qty']) { const [a, b] = part(s); a.className = b.className; a.textContent = b.textContent; }
  }
  return true;
}

// Tablette connectée mais automatisation jamais activée : rien ne partirait au panier, on le dit clairement
function activationNotice() {
  if (!window.GMAndroid || !state.store?.currentToken) return '';
  let s = {};
  try { s = JSON.parse(window.GMAndroid.status()); } catch { /* ignore */ }
  if (s.enabled !== false) return '';
  return `<div class="notice" role="alert"><span>⚠️ <b>L’ajout automatique n’est pas activé sur cette tablette.</b> Rien ne sera mis au panier Courses U.</span><button class="btn primary" data-act="android-on">Activer</button></div>`;
}

async function activateAndroid() {
  try {
    window.GMAndroid.setToken(await state.store.currentToken());
    if (!JSON.parse(window.GMAndroid.status()).enabled) throw new Error('la tablette n’a pas enregistré l’activation');
    toast('Automatisation activée sur cette tablette');
    renderContent();
  } catch (er) { toast(`Échec de l’activation : ${er.message || er}`); }
}

/* =========================================================
   Tuiles
   ========================================================= */
function pic(it) {
  const emoji = CAT_EMOJI[it.category] || '📦';
  if (it.image_url) return `<img src="${esc(it.image_url)}" alt="" loading="lazy" onerror="this.outerHTML='<span>${emoji}</span>'">`;
  return `<span>${emoji}</span>`;
}

function flags(it) {
  const f = [];
  // Péremption : jours restants (vert ≥ 5 j, orange 2 à 4 j, rouge < 2 j)
  const d = daysLeft(it);
  if (d !== null) {
    const cls = d >= 5 ? 'ok' : d >= 2 ? 'soon' : 'late';
    const txt = d < 0 ? 'Périmé' : d === 0 ? 'Aujourd’hui' : `${d} j`;
    f.push(`<span class="flag days ${cls}" title="Péremption : ${esc(it.expires_on)}">📅 ${txt}</span>`);
  }
  const miss = missing(it);
  if (inCart(it) && miss > 0) f.push(`<span class="flag part">🛒 ${fmt(cartQty(it))} sur ${fmt(cartQty(it) + miss)}</span>`);
  else if (inCart(it)) f.push(`<span class="flag cart">🛒 Au panier ×${fmt(cartQty(it))}</span>`);
  else if (miss > 0) f.push(`<span class="flag auto">⏳ Ajout auto ×${fmt(miss)}</span>`);
  else if (lowStock(it)) f.push('<span class="flag low">Stock bas</span>');
  if (it.cart_status === 'not_found') f.push(`<span class="flag warn">${esc(it.cart_note || 'Introuvable sur U')}</span>`);
  if (pendingInfo(it)) f.push('<span class="flag low">⏳ Infos U à venir</span>');
  return f.join('');
}

function stepper(it) {
  if (it.mode === 'level') {
    const l = num(it.level, 3);
    return `<div class="stepper">
      <button data-act="dec" aria-label="Baisser le niveau" ${l <= 0 ? 'disabled' : ''}>−</button>
      <div class="val"><span class="lvl lvl${l}">${LEVELS[l]}</span></div>
      <button data-act="inc" aria-label="Monter le niveau" ${l >= 3 ? 'disabled' : ''}>+</button></div>`;
  }
  return `<div class="stepper">
    <button data-act="dec" aria-label="Retirer 1" ${num(it.qty) <= 0 ? 'disabled' : ''}>−</button>
    <div class="val">${fmt(it.qty)}<small>${esc(it.unit || '')}</small></div>
    <button data-act="inc" aria-label="Ajouter 1">+</button></div>`;
}

function buyFoot(it) {
  const miss = missing(it);
  if (miss > 0 || lowStock(it)) {
    return `<a class="btn small primary" href="${esc(uLink(it))}" target="_blank" rel="noopener" data-act="u-add">🛒 ${inCart(it) ? 'Compléter' : 'Ajouter'} sur U</a>
      <button class="btn small" data-act="confirm">✓ Déjà au panier</button>`;
  }
  return `<div class="cart-info">Ajouté ${esc(relTime(it.cart_added_at))}</div>
    <div class="pair"><button class="btn small" data-act="unmark" title="Retirer du suivi panier">↺</button>
    <button class="btn small primary" data-act="received">✓ Reçu</button></div>`;
}

function tile(it, foot) {
  const cls = inCart(it) ? 'incart' : missing(it) > 0 ? 'crit' : '';
  return `<article class="tile ${cls}" data-id="${esc(it.id)}">
    <button class="tile-more" data-act="edit" aria-label="Modifier ${esc(it.name)}">⋯</button>
    <div class="tile-flags">${flags(it)}</div>
    <div class="tile-img">${pic(it)}</div>
    <div class="tile-name">${it.name ? esc(it.name) : '<i class="muted">Infos en attente…</i>'}</div>
    <div class="tile-meta">${esc([it.brand, it.u_price ? euro(it.u_price) : null].filter(Boolean).join(' · '))}</div>
    <div class="tile-foot">${foot ?? stepper(it)}</div>
  </article>`;
}
const tiles = (list, foot) => `<div class="tiles">${list.map((it) => tile(it, foot?.(it))).join('')}</div>`;

function empty(icon, text, extra = '') {
  return `<div class="empty"><div class="big">${icon}</div><p>${text}</p>${extra}</div>`;
}

/* =========================================================
   Vues
   ========================================================= */
function viewStock() {
  if (!state.items.length) {
    return empty('🧺', 'Aucun aliment pour l’instant.', '<button class="btn primary" data-act="add">Ajouter un premier aliment</button>');
  }
  const q = state.q.trim().toLowerCase();
  let list = state.items.filter((it) => !q || [it.name, it.brand, it.barcode, it.category].some((v) => (v || '').toLowerCase().includes(q)));
  if (!list.length) return empty('🔍', 'Aucun aliment ne correspond.');
  list.sort(byName);
  return state.cfg.compact ? `<div class="minis">${list.map(miniTile).join('')}</div>` : tiles(list);
}

// Interface compacte : le nom, le stock ; grisée au seuil critique ou à zéro
const stockLeft = (it) => (it.mode === 'level' ? num(it.level, 3) : num(it.qty));
function miniTile(it) {
  const left = it.mode === 'level' ? LEVELS[num(it.level, 3)] : fmt(it.qty);
  const off = isCritical(it) || stockLeft(it) <= 0;
  const name = it.name || 'Infos en attente…';
  return `<button class="mini${off ? ' off' : ''}" data-act="tap" data-id="${esc(it.id)}" aria-label="${esc(name)}, stock : ${esc(left)}. Retirer 1">
    <span class="mini-pic" data-src="${esc(it.image_url || it.category || '')}" aria-hidden="true">${pic(it)}</span>
    <span class="mini-name">${esc(name)}</span><span class="mini-qty${it.mode === 'level' ? ' word' : ''}">${esc(left)}</span></button>`;
}

function viewBuy() {
  const toBuy = state.items.filter((it) => missing(it) > 0).sort(byName);
  const done = state.items.filter((it) => inCart(it) && missing(it) === 0).sort(byName);
  const low = state.items.filter(lowStock).sort(byName);
  const help = `<div class="panel">
    <h3>🤖 Ajout automatique au panier</h3>
    <p>Les produits marqués « ⏳ Ajout auto » sont ajoutés tout seuls à votre panier Courses U par la tablette Android, dans les 30 secondes,
    à condition d’avoir un lien Courses U. Elle regarde d’abord ce qui est déjà dans le panier et n’ajoute que ce qui manque.
    Vous validez et payez vous-même la commande.</p>
    <div class="row-actions"><button class="btn small" data-act="copy-list" ${toBuy.length ? '' : 'disabled'}>📋 Copier la liste</button></div></div>`;
  if (!toBuy.length && !done.length && !low.length) return help + empty('✅', 'Rien à racheter : tous les stocks sont au-dessus du seuil critique.');

  let html = help;
  if (toBuy.length) {
    const priced = toBuy.filter((it) => it.u_price);
    const total = priced.reduce((t, it) => t + missing(it) * num(it.u_price), 0);
    const est = priced.length ? ` · ≈ ${euro(total)}${priced.length < toBuy.length ? ` (${priced.length} prix ${priced.length > 1 ? 'connus' : 'connu'} sur ${toBuy.length})` : ''}` : '';
    html += `<h3 class="group-title"><span>À commander${est}</span><span>${toBuy.length}</span></h3>${tiles(toBuy, buyFoot)}`;
  }
  if (done.length) {
    html += `<h3 class="group-title"><span>Déjà dans le panier Courses U</span>
      <button class="btn small primary" data-act="all-received">✓ Courses reçues (tout)</button></h3>${tiles(done, buyFoot)}`;
  }
  if (low.length) {
    html += `<h3 class="group-title"><span>Stock bas — sans rachat automatique</span><span>${low.length}</span></h3>${tiles(low, buyFoot)}`;
  }
  return html;
}

function viewExpiry() {
  const list = state.items.filter((it) => it.expires_on).sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  if (!list.length) return empty('📅', 'Aucune date de péremption saisie. Ajoutez-en depuis la fiche d’un aliment (bouton ⋯).');
  const alert = num(state.cfg.alertDays, 3);
  const soon = list.filter((it) => daysLeft(it) <= alert);
  const later = list.filter((it) => daysLeft(it) > alert);
  const dateFoot = (it) => `<div class="cart-info" style="color:var(--muted)">${new Date(it.expires_on + 'T00:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}</div>${stepper(it)}`;
  let html = '';
  if (soon.length) html += `<h3 class="group-title"><span>À consommer vite (≤ ${alert} j)</span><span>${soon.length}</span></h3>${tiles(soon, dateFoot)}`;
  if (later.length) html += `<h3 class="group-title"><span>Plus tard</span><span>${later.length}</span></h3>${tiles(later, dateFoot)}`;
  return html;
}

/* =========================================================
   Actions
   ========================================================= */
async function onClick(e) {
  const t = e.target.closest('[data-act],[data-view]');
  if (!t || t.disabled) return;
  if (t.dataset.view) {
    state.view = t.dataset.view;
    localStorage.setItem('gm.view', state.view);
    window.scrollTo({ top: 0 });
    return renderView();
  }

  const id = t.closest('[data-id]')?.dataset.id;
  const it = id ? state.items.find((x) => x.id === id) : null;
  switch (t.dataset.act) {
    case 'android-on': return activateAndroid();
    case 'add': return openItem(null);
    case 'settings': return openSettings();
    case 'edit': closeDialog('#dlg-quick'); return openItem(it);
    case 'read-date': return readDate(async (d) => { await patch(it, { expires_on: d }); toast(`📅 ${it.name} : ${frDate(d)}`); refreshQuick(); });
    case 'inc': return it.mode === 'level'
      ? patch(it, { level: Math.min(3, num(it.level, 3) + 1) })
      : patch(it, { qty: num(it.qty) + 1 });
    case 'tap':
      if (longPress.done) return; // l'appui long a déjà ouvert la fiche rapide
      if (stockLeft(it) <= 0) return toast(`${it.name} : déjà à zéro. Appui long pour en ajouter.`);
      // falls through
    case 'dec': {
      const wasMissing = missing(it);
      await patch(it, it.mode === 'level'
        ? { level: Math.max(0, num(it.level, 3) - 1) }
        : { qty: Math.max(0, num(it.qty) - 1) });
      return afterConsume(it, wasMissing);
    }
    case 'u-add': // le lien s'ouvre dans un nouvel onglet ; on demande au retour si c'est fait
      hideBanner();
      // Appli Android : le Courses U intégré voit l'ajout lui-même et se referme tout seul
      if (it && window.GMAndroid?.prepareAdd) return window.GMAndroid.prepareAdd(it.id);
      return openConfirm(it);
    case 'confirm': hideBanner(); return openConfirm(it);
    case 'later': return hideBanner();
    case 'unmark': return patch(it, { cart_status: 'none', cart_qty: null, cart_added_at: null });
    case 'received': await patch(it, receivedChanges(it)); return toast(`${it.name} : stock mis à jour`);
    case 'all-received': {
      const list = state.items.filter((x) => inCart(x));
      if (!confirm(`Marquer ${list.length} produit(s) comme reçus et remettre leur stock à niveau ?`)) return;
      await Promise.all(list.map((x) => patch(x, receivedChanges(x))));
      return toast('Stocks mis à jour');
    }
    case 'copy-list': return copyList();
  }
}

// Enregistrements en cours, dans l'ordre pour chaque aliment : plusieurs appuis rapides ne s'écrasent pas
const saving = new Map(); // id → { n: restants, chain, base: dernier état confirmé par le serveur }
let saveSeq = 0;
async function patch(it, changes) {
  if (!it) return;
  const q = saving.get(it.id) || { n: 0, chain: Promise.resolve(), base: { ...it } };
  saving.set(it.id, q);
  q.n += 1;
  saveSeq += 1;
  Object.assign(it, changes);
  renderView();
  refreshQuick();
  const run = q.chain.then(() => state.store.update(it.id, changes));
  q.chain = run.catch(() => {});
  let error = null;
  try { q.base = { ...q.base, ...(await run) }; } catch (e) { error = e; }
  q.n -= 1;
  saveSeq += 1;
  if (q.n === 0) {
    saving.delete(it.id);
    const cur = state.items.find((x) => x.id === it.id);
    if (cur) Object.assign(cur, q.base);
    renderView();
    refreshQuick();
  }
  if (error) toast(`Échec de l’enregistrement : ${error.message || error}`);
}

// Appui long sur une tuile compacte : fiche rapide (ajouter, modifier)
const longPress = { timer: null, done: false, x: 0, y: 0 };
function bindLongPress() {
  const cancel = () => clearTimeout(longPress.timer);
  root.onpointerdown = (e) => {
    cancel();
    longPress.done = false;
    const id = e.target.closest('.mini')?.dataset.id;
    if (!id) return;
    longPress.x = e.clientX;
    longPress.y = e.clientY;
    longPress.timer = setTimeout(() => { longPress.done = true; openQuick(id, 'Modifier le stock'); }, 500);
  };
  root.onpointermove = (e) => { if (Math.hypot(e.clientX - longPress.x, e.clientY - longPress.y) > 12) cancel(); };
  root.onpointerup = cancel;
  root.onpointercancel = cancel;
  root.oncontextmenu = (e) => { if (e.target.closest('.mini')) e.preventDefault(); };
}

async function copyList() {
  const list = state.items.filter((it) => missing(it) > 0);
  const groups = {};
  for (const it of list) (groups[it.category || 'Autre'] ||= []).push(it);
  const lines = [`Courses U — ${new Date().toLocaleDateString('fr-FR')}`];
  for (const [cat, items] of Object.entries(groups)) {
    lines.push('', cat);
    for (const it of items.sort(byName)) lines.push(`- ${it.name}${it.brand ? ` (${it.brand})` : ''} ×${fmt(missing(it))}`);
  }
  try { await navigator.clipboard.writeText(lines.join('\n')); toast('Liste copiée'); }
  catch { prompt('Copiez la liste :', lines.join(' | ')); }
}

function closeDialog(sel) { const d = $(sel); if (d?.open) d.close(); }

/* =========================================================
   Bannière « vous venez de consommer… »
   ========================================================= */
let bannerTimer;
function afterConsume(it, wasMissing) {
  if (state.cfg.infoPopups === false) return; // masquée dans les réglages
  const cur = state.items.find((x) => x.id === it.id) || it;
  if (!isCritical(cur)) return;
  const miss = missing(cur);
  const uBtn = (label) => `<a class="btn small primary" href="${esc(uLink(cur))}" target="_blank" rel="noopener" data-act="u-add">🛒 ${label}</a>`;
  const img = `<div class="b-img">${pic(cur)}</div>`;
  let text;
  let actions;
  if (inCart(cur) && miss === 0) {
    text = `<b>${esc(cur.name)} est déjà dans le panier</b><span>×${fmt(cartQty(cur))}, ajouté ${esc(relTime(cur.cart_added_at))}. Rien à faire.</span>`;
    actions = '<button class="btn small" data-act="later">OK</button>';
  } else if (miss > 0 && miss !== wasMissing) {
    const already = inCart(cur) ? ` (${fmt(cartQty(cur))} déjà au panier)` : '';
    text = `<b>${esc(cur.name)} : stock critique</b><span>${fmt(miss)} seront ajoutés automatiquement au panier U${already}.</span>`;
    actions = `${uBtn('L’ajouter moi-même')}<button class="btn small" data-act="later">OK</button>`;
  } else if (lowStock(cur)) {
    text = `<b>${esc(cur.name)} : stock bas</b><span>Produit occasionnel : il ne sera pas ajouté automatiquement.</span>`;
    actions = `${uBtn('Ajouter sur U')}<button class="btn small" data-act="later">OK</button>`;
  } else return;
  const b = $('#banner');
  b.innerHTML = `${img}<div class="b-text">${text}</div><div class="b-actions" data-id="${esc(cur.id)}">${actions}</div>`;
  b.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(hideBanner, 15000);
}
function hideBanner() { clearTimeout(bannerTimer); $('#banner').hidden = true; }

/* =========================================================
   Confirmation d'ajout au panier
   ========================================================= */
let confirmState = null;
// Appelés par l'appli Android (panneau Courses U ouvert depuis « Ajouter sur U »)
window.gmToast = (msg) => toast(msg);
window.gmAndroidAdded = (id, qty, url, name) => {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  const changes = { cart_status: 'in_cart', cart_qty: Math.max(num(qty), 1), cart_added_at: new Date().toISOString(), cart_note: null };
  if (!it.u_url && url) changes.u_url = url;
  if (name) changes.u_product_name = name;
  state.localCart.add(id);
  patch(it, changes);
  toast(`🛒 ${it.name || name || 'Produit'} : ${num(qty)} au panier`);
};
window.gmAndroidClosed = (id, added) => {
  if (added) return;
  const it = state.items.find((x) => x.id === id);
  if (it) openConfirm(it); // ajout non détecté (fait depuis une page de recherche…) : on demande
};

function openConfirm(it) {
  if (!it) return;
  confirmState = { id: it.id, n: Math.max(missing(it) || toOrder(it), 1) };
  renderConfirm();
  $('#dlg-confirm').showModal();
}
function renderConfirm() {
  const it = state.items.find((x) => x.id === confirmState?.id);
  if (!it) return closeDialog('#dlg-confirm');
  const already = cartQty(it);
  $('#confirm-body').innerHTML = `
    <div class="confirm-item"><div class="b-img">${pic(it)}</div>
      <div><b>${esc(it.name)}</b>${it.brand ? `<div class="hint">${esc(it.brand)}</div>` : ''}
      ${already ? `<div class="hint">Déjà ${fmt(already)} au panier</div>` : ''}</div></div>
    <div class="confirm-qty"><span>Combien en avez-vous ajouté ?</span>
      <div class="stepper"><button type="button" data-c="-1">−</button><div class="val">${fmt(confirmState.n)}</div><button type="button" data-c="1">+</button></div></div>
    <p class="hint">L’aliment sera marqué « Au panier » sur tous les appareils, pour ne pas le racheter deux fois.</p>`;
}
async function confirmYes() {
  const it = state.items.find((x) => x.id === confirmState?.id);
  closeDialog('#dlg-confirm');
  if (!it) return;
  state.localCart.add(it.id);
  await patch(it, {
    cart_status: 'in_cart',
    cart_qty: cartQty(it) + confirmState.n,
    cart_added_at: new Date().toISOString(),
    cart_note: null,
  });
  toast(`🛒 ${it.name} : marqué au panier`);
}

// Alerte quand un aliment passe « au panier » depuis un autre appareil ou par la tablette
function announceCartChanges(before) {
  const added = state.items.filter((it) => {
    const old = before.get(it.id);
    if (!inCart(it) || state.localCart.has(it.id)) return false;
    return !old || !inCart(old) || num(old.cart_qty) !== num(it.cart_qty);
  });
  state.localCart.clear();
  if (state.cfg.infoPopups === false) return;
  if (added.length === 1) toast(`🛒 ${added[0].name} ajouté au panier U`);
  else if (added.length > 1) toast(`🛒 ${added.length} produits ajoutés au panier U`);
}

/* =========================================================
   Fiche aliment
   ========================================================= */
function bindDialogs() {
  document.querySelectorAll('dialog').forEach((dlg) => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
    });
  });
  const f = $('#item-form');
  const opts = LEVELS.map((l, i) => `<option value="${i}">${l}</option>`).join('');
  f.elements.level.innerHTML = opts;
  f.elements.critical_level.innerHTML = opts;
  f.addEventListener('change', (e) => { if (e.target.name === 'mode') f.className = e.target.value; });
  f.addEventListener('submit', saveItemForm);
  f.addEventListener('click', (e) => {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    if (t.dataset.act === 'scan-new') openScanner(fillFromBarcode);
    if (t.dataset.act === 'delete') deleteItem(f.elements.id.value);
    if (t.dataset.act === 'photo-clear') setPhoto('');
    if (t.dataset.act === 'photo-cam') openPhotoCam();
  });
  $('#photo-input').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { setPhoto(await resizeImage(file)); } catch { toast('Photo illisible'); }
  });
  $('#banner').addEventListener('click', onClick);
  $('#dlg-confirm').addEventListener('click', (e) => {
    const c = e.target.closest('[data-c]');
    if (!c || !confirmState) return;
    confirmState.n = Math.max(1, confirmState.n + Number(c.dataset.c));
    renderConfirm();
  });
  $('#confirm-yes').onclick = confirmYes;
  $('#photo-shoot').onclick = shootPhoto;
  $('#dlg-photo').addEventListener('close', stopPhotoCam);
  $('#dlg-ocr').addEventListener('close', stopOcr);
  $('#ocr-ok').onclick = () => { const d = ocr.date; const cb = ocr.cb; closeDialog('#dlg-ocr'); if (d && cb) cb(d); };
  $('#ocr-date').hidden = !hasOcr();
  $('#ocr-date').onclick = () => readDate((d) => { $('#item-form').elements.expires_on.value = d; toast(`Date lue : ${frDate(d)}`); });
  $('#dlg-quick').addEventListener('click', onClick);
  $('#dlg-quick').addEventListener('close', () => { quickId = null; });
  $('#dlg-scan').addEventListener('close', stopScanner);
  $('#scan-manual-go').onclick = () => { const v = $('#scan-manual').value.trim(); if (v) scanDone(v); };
}

function openItem(it, prefill = {}) {
  const f = $('#item-form');
  f.reset();
  f.dataset.extra = '';
  const data = it ? { ...it } : normalize({ qty: 1, threshold: 0, ...prefill });
  f.elements.auto_reorder.checked = data.auto_reorder !== false;
  f.dataset.status = data.cart_status || 'none';
  f.dataset.uurl = data.u_url || '';
  for (const name of ['id', ...FORM_FIELDS]) {
    if (name === 'mode' || name === 'auto_reorder') continue;
    const el = f.elements[name];
    if (el) el.value = data[name] ?? '';
  }
  f.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === data.mode; });
  f.className = data.mode;
  setPhoto(data.image_url || '', CAT_EMOJI[data.category] || '📦');
  $('#item-title').textContent = it ? 'Modifier l’aliment' : 'Nouvel aliment';
  f.querySelector('.danger-zone').hidden = !it;
  const cats = [...new Set([...CATEGORIES, ...state.items.map((x) => x.category).filter(Boolean)])];
  $('#cat-list').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
  $('#dlg-item').showModal();
  if (!it && !data.name) setTimeout(() => f.elements.name.focus(), 50);
}

function setPhoto(url, emoji) {
  const f = $('#item-form');
  f.elements.image_url.value = url;
  const prev = $('#photo-preview');
  prev.innerHTML = url ? `<img src="${esc(url)}" alt="">` : esc(emoji || CAT_EMOJI[f.elements.category.value] || '📦');
}

// Photo prise directement avec la caméra de l'iPad (avant par défaut : iPad fixé au mur)
let photoStream = null;
async function openPhotoCam() {
  const video = $('#photo-video');
  const front = (state.cfg.camera || 'user') === 'user';
  video.classList.toggle('mirror', front);
  $('#photo-msg').textContent = 'Démarrage de la caméra…';
  $('#dlg-photo').showModal();
  try {
    photoStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.cfg.camera || 'user', width: { ideal: 1280 }, height: { ideal: 960 } },
      audio: false,
    });
    video.srcObject = photoStream;
    await video.play();
    $('#photo-msg').textContent = 'Présentez le produit devant la caméra, puis touchez « Prendre ».';
  } catch (e) {
    $('#photo-msg').textContent = `Caméra indisponible (${e?.message || e}). Utilisez « Choisir ».`;
  }
}
function stopPhotoCam() {
  photoStream?.getTracks().forEach((t) => t.stop());
  photoStream = null;
  $('#photo-video').srcObject = null;
}
function shootPhoto() {
  const video = $('#photo-video');
  if (!photoStream || !video.videoWidth) return;
  // Recadrage carré au centre, réduit à 320 px
  const side = Math.min(video.videoWidth, video.videoHeight);
  const c = document.createElement('canvas');
  c.width = c.height = 320;
  c.getContext('2d').drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, 320, 320);
  setPhoto(c.toDataURL('image/jpeg', 0.75));
  closeDialog('#dlg-photo');
}

/* ---------- Lecture de la date de péremption ----------
   La caméra filme, une image est envoyée toutes les 0,7 s à la tablette (ML Kit, sans Internet),
   le texte lu est analysé par findExpiryDate. La même date lue deux fois de suite est proposée ; on valide. */
const hasOcr = () => { try { return !!window.GMAndroid?.hasOcr?.(); } catch { return false; } };
const frDate = (d) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const ocr = { stream: null, timer: null, busy: false, seq: 0, last: null, date: null, cb: null };
window.gmOcrResult = (id, text) => {
  if (id !== String(ocr.seq) || !ocr.stream) return;
  ocr.busy = false;
  const raw = (text || '').replace(/\s+/g, ' ').trim();
  $('#ocr-raw').textContent = raw ? `Texte lu : ${raw.slice(0, 160)}` : '';
  const r = findExpiryDate(text || '');
  if (!r) { ocr.last = null; return; }
  if (r.date === ocr.last && r.date !== ocr.date) { // lue deux fois de suite : on la propose
    ocr.date = r.date;
    $('#ocr-result').textContent = `📅 ${frDate(r.date)}`;
    $('#ocr-result').classList.add('found');
    $('#ocr-ok').disabled = false;
    $('#ocr-msg').textContent = r.all.length > 1
      ? `Autres dates vues : ${r.all.filter((x) => x !== r.date).map(frDate).join(', ')}. Touchez « Valider » si la date est juste.`
      : 'Touchez « Valider » si la date est juste.';
  }
  ocr.last = r.date;
};
async function readDate(cb) {
  if (!hasOcr()) return toast('Lecture de date : disponible sur la tablette Android');
  Object.assign(ocr, { cb, date: null, last: null, busy: false });
  const video = $('#ocr-video');
  video.classList.toggle('mirror', (state.cfg.camera || 'user') === 'user');
  $('#ocr-result').textContent = '…';
  $('#ocr-result').classList.remove('found');
  $('#ocr-raw').textContent = '';
  $('#ocr-ok').disabled = true;
  $('#ocr-msg').textContent = 'Démarrage de la caméra…';
  $('#dlg-ocr').showModal();
  try {
    ocr.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: state.cfg.camera || 'user', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false,
    });
    video.srcObject = ocr.stream;
    await video.play();
    $('#ocr-msg').textContent = 'Présentez la date de l’emballage devant la caméra, à 15–25 cm, sans reflet.';
  } catch (e) {
    $('#ocr-msg').textContent = `Caméra indisponible (${e?.message || e}).`;
    return;
  }
  const canvas = document.createElement('canvas');
  ocr.timer = setInterval(() => {
    if (ocr.busy || !video.videoWidth) return;
    const r = Math.min(1, 1600 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * r);
    canvas.height = Math.round(video.videoHeight * r);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    ocr.busy = true;
    ocr.seq += 1;
    setTimeout(() => { if (ocr.busy) ocr.busy = false; }, 4000); // réponse perdue : on continue
    window.GMAndroid.ocr(String(ocr.seq), canvas.toDataURL('image/jpeg', 0.85).split(',')[1]);
  }, 700);
}
function stopOcr() {
  clearInterval(ocr.timer);
  ocr.timer = null;
  ocr.stream?.getTracks().forEach((t) => t.stop());
  ocr.stream = null;
  $('#ocr-video').srcObject = null;
}

// Réduit la photo (≈ 15 Ko) pour qu'elle se synchronise vite entre appareils
function resizeImage(file, max = 320) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * r);
      c.height = Math.round(img.height * r);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.75));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('image')); };
    img.src = url;
  });
}

// Numéro du produit dans un lien Courses U (…/6153828.html) : identifie le produit, quels que soient les paramètres du lien
const uProductId = (url) => (String(url || '').match(/coursesu\.com\/.*?(\d+)\.html/) || [])[1] || null;

async function saveItemForm(e) {
  e.preventDefault();
  const f = e.target;
  const fd = new FormData(f);
  const obj = {};
  for (const name of FORM_FIELDS) {
    let v = fd.get(name);
    v = typeof v === 'string' ? v.trim() : v;
    if (NUMERIC.has(name)) obj[name] = v === '' || v === null ? null : Number(v);
    else obj[name] = v === '' ? null : v;
  }
  obj.mode = obj.mode || 'qty';
  obj.auto_reorder = fd.get('auto_reorder') !== null;
  // Un produit « introuvable » dont on a corrigé le lien redevient à traiter
  if (f.dataset.status === 'not_found' && (obj.u_url || '') !== f.dataset.uurl) { obj.cart_status = 'none'; obj.cart_note = null; }
  obj.qty ??= 0; obj.threshold ??= 0; obj.order_qty ??= 1; obj.level ??= 3; obj.critical_level ??= 1;
  if (!obj.name && !obj.u_url) return toast('Indiquez un nom ou un lien Courses U');
  obj.name ??= '';
  const id = fd.get('id');
  // Pas de doublon : un même produit Courses U (même numéro dans le lien) ne peut exister qu'une fois
  const pid = uProductId(obj.u_url);
  const twin = pid && state.items.find((x) => x.id !== id && uProductId(x.u_url) === pid);
  if (twin) {
    const label = twin.name || twin.u_product_name || 'sans nom';
    if (confirm(`Ce produit Courses U existe déjà : « ${label} ».\n\nOuvrir sa fiche ?`)) { $('#dlg-item').close(); openItem(twin); }
    return;
  }
  if (!id && f.dataset.extra) Object.assign(obj, JSON.parse(f.dataset.extra));
  try {
    if (id) await state.store.update(id, obj);
    else await state.store.insert(obj);
    $('#dlg-item').close();
    toast(id ? 'Aliment mis à jour' : 'Aliment ajouté');
    reload();
  } catch (er) {
    toast(`Échec : ${er.message || er}`);
  }
}

async function deleteItem(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it || !confirm(`Supprimer « ${it.name} » ?`)) return;
  try {
    await state.store.remove(id);
    $('#dlg-item').close();
    toast('Aliment supprimé');
    reload();
  } catch (e) { toast(`Échec : ${e.message || e}`); }
}

/* =========================================================
   Scanner de codes-barres + Open Food Facts
   ========================================================= */
let scanner = null;
let scanCb = null;

async function openScanner(cb) {
  scanCb = cb;
  $('#scan-manual').value = '';
  $('#scan-msg').textContent = 'Démarrage de la caméra…';
  $('#reader').classList.toggle('mirror', (state.cfg.camera || 'user') === 'user');
  $('#dlg-scan').showModal();
  try {
    await loadScript(SCANNER_LIB);
    const F = window.Html5QrcodeSupportedFormats;
    scanner = new window.Html5Qrcode('reader', {
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128],
      verbose: false,
    });
    await scanner.start(
      { facingMode: state.cfg.camera || 'user' },
      { fps: 10, qrbox: (w, h) => ({ width: Math.floor(Math.min(w * 0.85, 420)), height: Math.floor(Math.min(h * 0.5, 170)) }) },
      (code) => scanDone(code),
      () => {},
    );
    $('#scan-msg').textContent = 'Placez le code-barres dans le cadre.';
  } catch (e) {
    $('#scan-msg').textContent = `Caméra indisponible (${e?.message || e}). Saisissez le code à la main.`;
  }
}

async function stopScanner() {
  const s = scanner;
  scanner = null;
  if (s) { try { await s.stop(); s.clear(); } catch {} }
}

async function scanDone(code) {
  const cb = scanCb;
  scanCb = null;
  await stopScanner();
  if ($('#dlg-scan').open) $('#dlg-scan').close();
  if (cb) cb(String(code).trim());
}

// « Scanner code barre » dans le formulaire : produit déjà connu → sa fiche rapide ;
// sinon le formulaire se remplit (Open Food Facts) sans effacer ce qui a déjà été saisi
async function fillFromBarcode(code) {
  const f = $('#item-form');
  const id = f.elements.id.value;
  const known = state.items.find((x) => x.barcode === code && x.id !== id);
  if (known && !id) { closeDialog('#dlg-item'); toast('Produit déjà enregistré'); return openQuick(known.id); }
  if (known) return toast(`Ce code-barres est déjà celui de « ${known.name} »`);
  f.elements.barcode.value = code;
  toast('Recherche du produit…');
  const info = await lookupProduct(code);
  if (!info) return toast('Produit inconnu : complétez la fiche');
  for (const k of ['name', 'brand', 'category']) if (info[k] && !f.elements[k].value.trim()) f.elements[k].value = info[k];
  if (info.image_url && !f.elements.image_url.value) setPhoto(info.image_url);
  toast('Produit reconnu : vérifiez et enregistrez');
}

async function lookupProduct(code) {
  try {
    const r = await fetch(`https://world.openfoodfacts.org/api/v2/product/${encodeURIComponent(code)}.json?fields=product_name,product_name_fr,brands,image_front_small_url,categories_tags`);
    if (!r.ok) return null;
    const j = await r.json();
    if (j.status !== 1 || !j.product) return null;
    const p = j.product;
    return {
      name: p.product_name_fr || p.product_name || '',
      brand: (p.brands || '').split(',')[0].trim() || null,
      image_url: p.image_front_small_url || null,
      category: guessCategory(p.categories_tags || []),
    };
  } catch { return null; }
}

function guessCategory(tags) {
  const has = (...keys) => keys.some((k) => tags.some((t) => t.includes(k)));
  if (has('frozen')) return 'Surgelés';
  if (has('alcoholic', 'wines', 'beers')) return 'Bières, vins, alcools';
  if (has('beverages', 'drinks', 'waters')) return 'Boissons sans alcool';
  if (has('baby')) return 'Univers bébé';
  if (has('pet-food')) return 'Animalerie';
  if (has('dairies', 'cheeses', 'yogurts', 'eggs', 'milks')) return 'Produits laitiers, oeufs et fromages';
  if (has('meats', 'fishes', 'seafood')) return 'Viandes, poissons';
  if (has('fresh-fruits', 'fresh-vegetables')) return 'Fruits et Légumes';
  if (has('breads', 'viennoiseries', 'pastries')) return 'Pains, Viennoiseries et Pâtisseries';
  if (has('sweet', 'chocolate', 'biscuits', 'confectioner', 'breakfast', 'jams', 'sugars', 'coffees', 'teas')) return 'Epicerie sucrée';
  if (tags.length) return 'Epicerie salée';
  return null;
}

/* ---------- Fenêtre « produit trouvé » ---------- */
let quickId = null;
function openQuick(id, title = 'Produit trouvé') {
  quickId = id;
  $('#dlg-quick h2').textContent = title;
  refreshQuick();
  $('#dlg-quick').showModal();
}
function refreshQuick() {
  if (!quickId) return;
  const it = state.items.find((x) => x.id === quickId);
  if (!it) { $('#dlg-quick').close(); return; }
  $('#quick-body').innerHTML = `
    <div style="width:200px;margin:0 auto">${tile(it)}</div>
    <p class="hint" style="text-align:center">Ajustez le stock avec − et +, ou touchez ⋯ pour la fiche complète.</p>
    ${hasOcr() ? `<div class="row-actions" data-id="${esc(it.id)}"><button class="btn" data-act="read-date">📅 Lire la date de péremption${it.expires_on ? ` (${esc(frDate(it.expires_on))})` : ''}</button></div>` : ''}`;
}

/* =========================================================
   Réglages
   ========================================================= */
function openSettings() {
  const c = state.cfg;
  const isSupa = c.mode === 'supabase';
  $('#settings-body').innerHTML = `
    <section class="settings-section">
      <h3>Compte</h3>
      <p class="hint">${esc(state.store.label)}</p>
      <div class="row-actions" style="justify-content:flex-start">
        ${isSupa ? '<button class="btn" data-set="logout">Se déconnecter</button>' : '<button class="btn" data-set="reset-demo">Réinitialiser la démo</button>'}
        <button class="btn" data-set="change-project">${isSupa ? 'Changer de projet Supabase' : 'Connecter Supabase'}</button>
      </div>
    </section>
    <section class="settings-section">
      <h3>Préférences</h3>
      <div class="row">
        <label>Alerte péremption (jours)<input type="number" min="0" max="60" data-cfg="alertDays" value="${esc(c.alertDays)}"></label>
        <label>Caméra (scanner et photos)<select data-cfg="camera">
          <option value="user" ${c.camera !== 'environment' ? 'selected' : ''}>Avant (iPad fixé au mur)</option>
          <option value="environment" ${c.camera === 'environment' ? 'selected' : ''}>Arrière</option></select></label>
        <label class="grow">Recherche Courses U ({q} = texte recherché)<input type="url" data-cfg="searchUrl" value="${esc(c.searchUrl)}"></label>
      </div>
      <label class="switch-row"><span>🌙 Interface sombre</span>
        <span class="switch"><input type="checkbox" data-theme-switch ${isDark() ? 'checked' : ''}><span></span></span></label>
      <label class="switch-row"><span>🔲 Interface compacte<small>Tuiles collées : la photo, le nom et le stock. Un appui retire 1, un appui long permet d’ajouter ou de modifier.</small></span>
        <span class="switch"><input type="checkbox" data-cfg-switch="compact" ${c.compact ? 'checked' : ''}><span></span></span></label>
      <label class="switch-row"><span>💬 Fenêtre d’information en bas<small>Stock critique, stock bas, ajout au panier. Les messages d’erreur restent affichés.</small></span>
        <span class="switch"><input type="checkbox" data-cfg-switch="infoPopups" ${c.infoPopups !== false ? 'checked' : ''}><span></span></span></label>
    </section>
${window.GMAndroid ? `<section class="settings-section">
      <h3>📱 Tablette Android</h3>
      <p class="hint">Cette tablette complète les fiches qui ont un lien Courses U et met au panier les aliments en rachat automatique devenus critiques
      (ceux qui ont un lien Courses U), en cliquant pour vous sur Courses U. Elle ne valide jamais la commande.</p>
      <div id="android-status" class="hint"></div>
      <label class="check"><input type="checkbox" data-android="cart"> Remplir le panier automatiquement</label>
      <label class="check"><input type="checkbox" data-android="enrich"> Compléter les fiches</label>
      <div class="row-actions" style="justify-content:flex-start">
        ${isSupa ? '<button class="btn" data-set="android-on">Activer sur cette tablette</button>' : ''}
        <button class="btn" data-set="android-run">Vérifier maintenant</button>
        <button class="btn" data-set="android-u">Ouvrir Courses U (connexion)</button>
      </div>
      <ul id="android-log" class="android-log"></ul>
    </section>` : ''}
    <section class="settings-section">
      <h3>Données</h3>
      <p class="hint">Sauvegardez vos aliments dans un fichier, ou importez-en (par exemple depuis le mode démo).</p>
      <div class="row-actions" style="justify-content:flex-start">
        <button class="btn" data-set="export">Exporter</button>
        <label class="btn" style="flex-direction:row">Importer<input type="file" accept="application/json,.json" data-set="import" hidden></label>
      </div>
    </section>`;
  const body = $('#settings-body');
  body.onchange = async (e) => {
    const k = e.target.dataset.cfg;
    if (k) { saveConfig({ [k]: k === 'alertDays' ? num(e.target.value, 3) : e.target.value.trim() }); renderView(); toast('Réglage enregistré'); }
    if (e.target.matches('[data-theme-switch]')) { saveConfig({ theme: e.target.checked ? 'dark' : 'light' }); applyTheme(); }
    if (e.target.dataset.cfgSwitch) { saveConfig({ [e.target.dataset.cfgSwitch]: e.target.checked }); hideBanner(); renderView(); }
    if (e.target.dataset.set === 'import') importFile(e.target.files[0]);
    if (e.target.dataset.android) window.GMAndroid.setOption(e.target.dataset.android, e.target.checked);
  };
  body.onclick = async (e) => {
    const a = e.target.closest('[data-set]')?.dataset.set;
    if (a === 'logout') { await state.store.logout(); location.reload(); }
    if (a === 'reset-demo' && confirm('Remettre les données de démonstration ?')) { localStorage.removeItem('gm.demo.items'); location.reload(); }
    if (a === 'change-project') { saveConfig({ mode: null }); location.reload(); }
    if (a === 'export') exportData();
    if (a === 'android-on') { await activateAndroid(); setTimeout(androidStatus, 800); }
    if (a === 'android-run') { window.GMAndroid.runNow(); toast('Vérification lancée'); setTimeout(androidStatus, 1500); }
    if (a === 'android-u') { $('#dlg-settings').close(); window.GMAndroid.openCoursesU(); }
  };
  $('#dlg-settings').showModal();
  if (window.GMAndroid) {
    androidStatus();
    const t = setInterval(() => { if (!$('#dlg-settings').open) clearInterval(t); else androidStatus(); }, 3000);
  }
}

function androidStatus() {
  const el = $('#android-status');
  if (!el || !window.GMAndroid) return;
  let s = {};
  try { s = JSON.parse(window.GMAndroid.status()); } catch { /* ignore */ }
  el.innerHTML = s.enabled
    ? `<b>${esc(s.state || '')}</b>${s.lastRun ? ` · dernière vérification ${esc(relTime(new Date(s.lastRun).toISOString()))}` : ''}`
    : '<b>Pas encore activée.</b> Touchez « Activer sur cette tablette ».';
  document.querySelectorAll('[data-android]').forEach((c) => { c.checked = s[c.dataset.android] !== false; });
  const time = (t) => new Date(t).toLocaleString('fr-FR', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  $('#android-log').innerHTML = (s.journal || []).slice(0, 12).map((e) => `<li><time>${esc(time(e.t))}</time> ${esc(e.msg)}</li>`).join('');
}

function exportData() {
  const data = state.items.map(({ owner, ...rest }) => rest);
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `garde-manger-${isoDate()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function importFile(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error('format inattendu');
    if (!confirm(`Ajouter ${data.length} aliment(s) à la liste actuelle ?`)) return;
    for (const raw of data) {
      if (!raw?.name) continue;
      const obj = Object.fromEntries(FIELDS.filter((f) => f in raw).map((f) => [f, raw[f]]));
      await state.store.insert(normalize(obj));
    }
    toast('Import terminé');
    reload();
  } catch (e) { toast(`Import impossible : ${e.message || e}`); }
}

boot();
