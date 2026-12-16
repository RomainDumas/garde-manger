import { DEFAULT_CONFIG } from './config.js';

/* =========================================================
   Constantes
   ========================================================= */
const LEVELS = ['Vide', 'Bas', 'Moyen', 'Plein'];
const CATEGORIES = [
  'Fruits & légumes', 'Frais', 'Viandes & poissons', 'Boulangerie', 'Épicerie salée',
  'Épicerie sucrée', 'Boissons', 'Surgelés', 'Hygiène', 'Entretien', 'Bébé', 'Animaux', 'Autre',
];
const CAT_EMOJI = {
  'Fruits & légumes': '🥕', 'Frais': '🧀', 'Viandes & poissons': '🥩', 'Boulangerie': '🥖',
  'Épicerie salée': '🥫', 'Épicerie sucrée': '🍫', 'Boissons': '🧃', 'Surgelés': '🧊',
  'Hygiène': '🧴', 'Entretien': '🧽', 'Bébé': '🍼', 'Animaux': '🐾', 'Autre': '📦',
};
const FIELDS = [
  'name', 'brand', 'category', 'barcode', 'image_url', 'mode', 'qty', 'unit', 'threshold', 'target',
  'level', 'critical_level', 'order_qty', 'expires_on', 'u_url', 'u_product_name',
  'cart_status', 'cart_qty', 'cart_note', 'notes',
];
const FORM_FIELDS = [
  'name', 'brand', 'category', 'barcode', 'image_url', 'mode', 'qty', 'unit', 'threshold', 'target',
  'level', 'critical_level', 'order_qty', 'expires_on', 'u_url', 'u_product_name', 'notes',
];
const NUMERIC = new Set(['qty', 'threshold', 'target', 'level', 'critical_level', 'order_qty', 'cart_qty']);
const DEFAULTS = {
  brand: null, category: null, barcode: null, image_url: null, mode: 'qty', qty: 0, unit: null,
  threshold: 0, target: null, level: 3, critical_level: 1, order_qty: 1, expires_on: null,
  u_url: null, u_product_name: null, cart_status: 'none', cart_qty: null, cart_note: null, notes: null,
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
function receivedChanges(it) {
  const qty = num(it.cart_qty, toOrder(it));
  const base = { cart_status: 'none', cart_qty: null, cart_note: null };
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
  async createToken() {
    await this.sb.from('agent_tokens').delete().neq('token', '');
    const { data, error } = await this.sb.from('agent_tokens').insert({}).select().single();
    if (error) throw error;
    return data.token;
  }
}

function demoItems() {
  return [
    { name: 'Thon au naturel', brand: 'Petit Navire', category: 'Épicerie salée', qty: 1, unit: 'boîtes', threshold: 1, target: 4 },
    { name: 'Spaghetti', brand: 'Panzani', category: 'Épicerie salée', qty: 3, unit: 'paquets', threshold: 1, target: 4 },
    { name: 'Riz basmati', category: 'Épicerie salée', mode: 'level', level: 1, critical_level: 1, order_qty: 1 },
    { name: "Huile d'olive", category: 'Épicerie salée', mode: 'level', level: 2, critical_level: 1, order_qty: 1 },
    { name: 'Lait demi-écrémé', brand: 'U', category: 'Frais', qty: 2, unit: 'L', threshold: 2, target: 6, expires_on: isoDate(5) },
    { name: 'Yaourts nature', brand: 'U', category: 'Frais', qty: 4, unit: 'pots', threshold: 2, target: 8, expires_on: isoDate(2) },
    { name: 'Beurre doux', category: 'Frais', qty: 1, unit: 'plaquette', threshold: 0, target: 2, expires_on: isoDate(-1) },
    { name: 'Café moulu', brand: 'Carte Noire', category: 'Épicerie sucrée', mode: 'level', level: 0, critical_level: 1, order_qty: 2 },
    { name: 'Petits pois', category: 'Surgelés', qty: 2, unit: 'sachets', threshold: 1, target: 3 },
    { name: 'Liquide vaisselle', category: 'Entretien', mode: 'level', level: 3, critical_level: 1, order_qty: 1 },
    { name: 'Papier toilette', category: 'Hygiène', qty: 4, unit: 'rouleaux', threshold: 4, target: 12 },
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
  cat: 'Tout',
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
  state.store.subscribe(debounce(reload, 300));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) reload(); });
  const net = () => { $('#net').hidden = navigator.onLine; };
  window.addEventListener('online', () => { net(); reload(); });
  window.addEventListener('offline', net);
  net();
}

async function reload() {
  try {
    state.items = await state.store.list();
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
    <p>Suivez vos stocks, repérez ce qui manque et faites remplir votre panier Courses U par Claude.</p>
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
    <div class="brand">🥫 Garde-manger</div>
    <nav class="tabs">
      <button data-view="stock">Stock</button>
      <button data-view="buy">À racheter <span class="count" id="c-buy"></span></button>
      <button data-view="expiry">Péremption <span class="count warn" id="c-exp"></span></button>
    </nav>
    <div class="actions">
      <button class="icon-btn" data-act="scan" aria-label="Scanner un code-barres" title="Scanner">📷</button>
      <button class="icon-btn" data-act="settings" aria-label="Réglages" title="Réglages">⚙️</button>
      <button class="icon-btn primary" data-act="add" aria-label="Ajouter un aliment" title="Ajouter">+</button>
    </div>
  </header>
  <main><div id="toolbar"></div><div id="content"></div></main>`;
  root.onclick = onClick;
  root.oninput = (e) => {
    if (e.target.matches('.search')) { state.q = e.target.value; renderContent(); }
  };
  toolbarView = null;
}

let toolbarView = null;
function renderView() {
  if (!$('#content')) return;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.view === state.view));
  const nBuy = state.items.filter((it) => isCritical(it) && it.cart_status !== 'in_cart').length;
  const nExp = state.items.filter((it) => { const d = daysLeft(it); return d !== null && d <= num(state.cfg.alertDays, 3); }).length;
  setCount('c-buy', nBuy);
  setCount('c-exp', nExp);
  if (toolbarView !== state.view) renderToolbar();
  else if (state.view === 'stock') renderChips();
  renderContent();
}
function setCount(id, n) { const el = $('#' + id); el.textContent = n || ''; el.dataset.n = n; }

function renderToolbar() {
  toolbarView = state.view;
  const tb = $('#toolbar');
  if (state.view === 'stock') {
    tb.innerHTML = `<div class="toolbar">
      <input class="search" type="search" placeholder="Rechercher un aliment, une marque, un code-barres…" value="${esc(state.q)}">
      <div class="chips" id="chips"></div></div>`;
    renderChips();
  } else tb.innerHTML = '';
}

function categoriesInUse() {
  const used = new Set(state.items.map((it) => it.category || 'Autre'));
  const known = CATEGORIES.filter((c) => used.has(c));
  const extra = [...used].filter((c) => !CATEGORIES.includes(c)).sort((a, b) => a.localeCompare(b, 'fr'));
  return [...known, ...extra];
}

function renderChips() {
  const el = $('#chips');
  if (!el) return;
  const nCrit = state.items.filter(isCritical).length;
  const chips = [['Tout', 'Tout'], ['__crit', `⚠️ Critiques (${nCrit})`], ...categoriesInUse().map((c) => [c, `${CAT_EMOJI[c] || '📦'} ${c}`])];
  if (!chips.some(([v]) => v === state.cat)) state.cat = 'Tout';
  el.innerHTML = chips.map(([v, l]) => `<button class="chip ${state.cat === v ? 'on' : ''}" data-cat="${esc(v)}">${esc(l)}</button>`).join('');
}

function renderContent() {
  const el = $('#content');
  if (!el) return;
  el.innerHTML = state.view === 'buy' ? viewBuy() : state.view === 'expiry' ? viewExpiry() : viewStock();
}

/* =========================================================
   Cartes
   ========================================================= */
function thumb(it) {
  if (it.image_url) return `<img src="${esc(it.image_url)}" alt="" loading="lazy" onerror="this.replaceWith(document.createTextNode('${CAT_EMOJI[it.category] || '📦'}'))">`;
  return CAT_EMOJI[it.category] || '📦';
}
function expiryBadge(d) {
  if (d < 0) return `<span class="badge crit">Périmé depuis ${-d} j</span>`;
  if (d === 0) return '<span class="badge crit">Périme aujourd’hui</span>';
  if (d <= num(state.cfg.alertDays, 3)) return `<span class="badge warn">Périme dans ${d} j</span>`;
  return `<span class="badge">Jusqu’au ${new Date(Date.now() + d * 86400000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>`;
}
function stockCtrl(it) {
  if (it.mode === 'level') {
    return `<div class="levels">${LEVELS.map((l, i) => `<button data-act="level" data-level="${i}" class="lv${i} ${num(it.level, 3) === i ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  }
  return `<div class="stepper">
    <button data-act="dec" aria-label="Retirer 1">−</button>
    <div class="val">${fmt(it.qty)}<small>${esc(it.unit || '')}</small></div>
    <button data-act="inc" aria-label="Ajouter 1">+</button></div>`;
}
function card(it, { actions, showCat } = {}) {
  const crit = isCritical(it);
  const inCart = it.cart_status === 'in_cart';
  const d = daysLeft(it);
  const badges = [];
  if (inCart) badges.push(`<span class="badge blue">🛒 Dans le panier${it.cart_qty ? ` ×${fmt(it.cart_qty)}` : ''}</span>`);
  else if (crit) badges.push(`<span class="badge crit">À racheter ×${fmt(toOrder(it))}</span>`);
  if (it.cart_status === 'not_found') badges.push(`<span class="badge warn">Introuvable sur U${it.cart_note ? ' : ' + esc(it.cart_note) : ''}</span>`);
  if (d !== null) badges.push(expiryBadge(d));
  if (showCat && it.category) badges.push(`<span class="badge">${esc(it.category)}</span>`);
  if (it.u_product_name && actions) badges.push(`<span class="badge ok">U : ${esc(it.u_product_name)}</span>`);
  return `<article class="card ${crit && !inCart ? 'crit' : ''}" data-id="${esc(it.id)}">
    <div class="thumb">${thumb(it)}</div>
    <div class="info" data-act="edit">
      <div class="name">${esc(it.name)}${it.brand ? `<small>${esc(it.brand)}</small>` : ''}</div>
      <div class="badges">${badges.join('')}</div>
    </div>
    <div class="ctrl">${actions ?? stockCtrl(it)}</div>
  </article>`;
}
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
  if (state.cat === '__crit') list = list.filter(isCritical);
  else if (state.cat !== 'Tout') list = list.filter((it) => (it.category || 'Autre') === state.cat);
  if (!list.length) return empty('🔍', 'Aucun aliment ne correspond.');

  const groups = new Map();
  for (const c of categoriesInUse()) groups.set(c, []);
  for (const it of list) groups.get(it.category || 'Autre').push(it);
  return [...groups].filter(([, items]) => items.length).map(([cat, items]) => `
    <h3 class="group-title"><span>${CAT_EMOJI[cat] || '📦'} ${esc(cat)}</span><span>${items.length}</span></h3>
    <div class="grid">${items.sort(byName).map((it) => card(it)).join('')}</div>`).join('');
}

function viewBuy() {
  const toBuy = state.items.filter((it) => isCritical(it) && it.cart_status !== 'in_cart').sort(byName);
  const inCart = state.items.filter((it) => it.cart_status === 'in_cart').sort(byName);
  const help = `<div class="panel">
    <h3>🤖 Remplir le panier avec Claude</h3>
    <p>Sur le Mac, ouvrez Claude dans le dossier de l’appli et dites <b>« remplis mon panier U »</b>.
    Claude ajoute ces produits dans votre Chrome (connecté à Courses U) et les marque « Dans le panier » ici.
    La validation et le paiement de la commande restent à faire par vous.</p>
    <div class="row-actions">
      <button class="btn small" data-act="copy-list" ${toBuy.length ? '' : 'disabled'}>📋 Copier la liste</button>
    </div></div>`;
  if (!toBuy.length && !inCart.length) return help + empty('✅', 'Rien à racheter : tous les stocks sont au-dessus du seuil critique.');

  const buyActions = (it) => `<div class="row-actions">
    <a class="btn small" href="${esc(uLink(it))}" target="_blank" rel="noopener">Voir sur U ↗</a>
    <button class="btn small" data-act="mark-cart">🛒 Ajouté</button></div>`;
  const cartActions = () => `<div class="row-actions">
    <button class="btn small" data-act="unmark">Retirer</button>
    <button class="btn small primary" data-act="received">Reçu</button></div>`;

  let html = help;
  if (toBuy.length) {
    html += `<h3 class="group-title"><span>À commander</span><span>${toBuy.length}</span></h3>
      <div class="grid">${toBuy.map((it) => card(it, { actions: buyActions(it), showCat: true })).join('')}</div>`;
  }
  if (inCart.length) {
    html += `<h3 class="group-title"><span>Dans le panier Courses U</span>
      <button class="btn small primary" data-act="all-received">✓ Courses reçues (tout)</button></h3>
      <div class="grid">${inCart.map((it) => card(it, { actions: cartActions(), showCat: true })).join('')}</div>`;
  }
  return html;
}

function viewExpiry() {
  const list = state.items.filter((it) => it.expires_on).sort((a, b) => a.expires_on.localeCompare(b.expires_on));
  if (!list.length) return empty('📅', 'Aucune date de péremption saisie. Ajoutez-en depuis la fiche d’un aliment.');
  const alert = num(state.cfg.alertDays, 3);
  const soon = list.filter((it) => daysLeft(it) <= alert);
  const later = list.filter((it) => daysLeft(it) > alert);
  const actions = (it) => `<div class="row-actions">${stockCtrl(it)}<button class="btn small" data-act="clear-exp" title="Retirer la date">✕ Date</button></div>`;
  let html = '';
  if (soon.length) html += `<h3 class="group-title"><span>À consommer vite (≤ ${alert} j)</span><span>${soon.length}</span></h3><div class="grid">${soon.map((it) => card(it, { actions: actions(it), showCat: true })).join('')}</div>`;
  if (later.length) html += `<h3 class="group-title"><span>Plus tard</span><span>${later.length}</span></h3><div class="grid">${later.map((it) => card(it, { actions: actions(it), showCat: true })).join('')}</div>`;
  return html;
}

/* =========================================================
   Actions
   ========================================================= */
async function onClick(e) {
  const t = e.target.closest('[data-act],[data-view],[data-cat]');
  if (!t || t.disabled) return;
  if (t.dataset.view) {
    state.view = t.dataset.view;
    localStorage.setItem('gm.view', state.view);
    window.scrollTo({ top: 0 });
    return renderView();
  }
  if (t.dataset.cat !== undefined) { state.cat = t.dataset.cat; return renderView(); }

  const id = t.closest('[data-id]')?.dataset.id;
  const it = id ? state.items.find((x) => x.id === id) : null;
  switch (t.dataset.act) {
    case 'add': return openItem(null, { category: CATEGORIES.includes(state.cat) ? state.cat : null });
    case 'scan': return openScanner(onScanLookup);
    case 'settings': return openSettings();
    case 'edit': $('#dlg-quick').open && $('#dlg-quick').close(); return openItem(it);
    case 'inc': return patch(it, { qty: num(it.qty) + 1 });
    case 'dec': return patch(it, { qty: Math.max(0, num(it.qty) - 1) });
    case 'level': return patch(it, { level: Number(t.dataset.level) });
    case 'mark-cart': return patch(it, { cart_status: 'in_cart', cart_qty: toOrder(it), cart_note: null });
    case 'unmark': return patch(it, { cart_status: 'none', cart_qty: null });
    case 'received': await patch(it, receivedChanges(it)); return toast(`${it.name} : stock mis à jour`);
    case 'clear-exp': return patch(it, { expires_on: null });
    case 'all-received': {
      const list = state.items.filter((x) => x.cart_status === 'in_cart');
      if (!confirm(`Marquer ${list.length} produit(s) comme reçus et remettre leur stock à niveau ?`)) return;
      await Promise.all(list.map((x) => patch(x, receivedChanges(x))));
      return toast('Stocks mis à jour');
    }
    case 'copy-list': return copyList();
  }
}

async function patch(it, changes) {
  if (!it) return;
  const before = { ...it };
  Object.assign(it, changes);
  renderView();
  refreshQuick();
  try {
    const saved = await state.store.update(it.id, changes);
    const cur = state.items.find((x) => x.id === it.id);
    if (cur) Object.assign(cur, saved);
  } catch (e) {
    Object.assign(it, before);
    renderView();
    refreshQuick();
    toast(`Échec de l’enregistrement : ${e.message || e}`);
  }
}

async function copyList() {
  const list = state.items.filter((it) => isCritical(it) && it.cart_status !== 'in_cart');
  const groups = {};
  for (const it of list) (groups[it.category || 'Autre'] ||= []).push(it);
  const lines = [`Courses U — ${new Date().toLocaleDateString('fr-FR')}`];
  for (const [cat, items] of Object.entries(groups)) {
    lines.push('', cat);
    for (const it of items.sort(byName)) lines.push(`- ${it.name}${it.brand ? ` (${it.brand})` : ''} ×${fmt(toOrder(it))}${it.unit && it.mode === 'qty' ? ' ' + it.unit : ''}`);
  }
  try { await navigator.clipboard.writeText(lines.join('\n')); toast('Liste copiée'); }
  catch { prompt('Copiez la liste :', lines.join(' | ')); }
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
    if (t.dataset.act === 'scan-field') openScanner((code) => { f.elements.barcode.value = code; });
    if (t.dataset.act === 'delete') deleteItem(f.elements.id.value);
  });
  $('#dlg-quick').addEventListener('click', onClick);
  $('#dlg-quick').addEventListener('close', () => { quickId = null; });
  $('#dlg-scan').addEventListener('close', stopScanner);
  $('#scan-manual-go').onclick = () => { const v = $('#scan-manual').value.trim(); if (v) scanDone(v); };
}

function openItem(it, prefill = {}) {
  const f = $('#item-form');
  f.reset();
  const data = it ? { ...it } : normalize({ qty: 1, threshold: 1, ...prefill });
  for (const name of ['id', ...FORM_FIELDS]) {
    if (name === 'mode') continue;
    const el = f.elements[name];
    if (el) el.value = data[name] ?? '';
  }
  f.querySelectorAll('input[name="mode"]').forEach((r) => { r.checked = r.value === data.mode; });
  f.className = data.mode;
  $('#item-title').textContent = it ? 'Modifier l’aliment' : 'Nouvel aliment';
  f.querySelector('.danger-zone').hidden = !it;
  const cats = [...new Set([...CATEGORIES, ...state.items.map((x) => x.category).filter(Boolean)])];
  $('#cat-list').innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join('');
  $('#dlg-item').showModal();
  if (!it && !data.name) setTimeout(() => f.elements.name.focus(), 50);
}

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
  obj.qty ??= 0; obj.threshold ??= 0; obj.order_qty ??= 1; obj.level ??= 3; obj.critical_level ??= 1;
  if (!obj.name) return toast('Le nom est obligatoire');
  const id = fd.get('id');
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
  $('#dlg-scan').showModal();
  try {
    await loadScript(SCANNER_LIB);
    const F = window.Html5QrcodeSupportedFormats;
    scanner = new window.Html5Qrcode('reader', {
      formatsToSupport: [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128],
      verbose: false,
    });
    await scanner.start(
      { facingMode: 'environment' },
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

async function onScanLookup(code) {
  const it = state.items.find((x) => x.barcode === code);
  if (it) return openQuick(it.id);
  toast('Recherche du produit…');
  const info = await lookupProduct(code);
  openItem(null, { barcode: code, ...(info || {}) });
  toast(info ? 'Produit reconnu : vérifiez et enregistrez' : 'Produit inconnu : complétez la fiche');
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
  if (has('beverages', 'drinks', 'waters')) return 'Boissons';
  if (has('baby')) return 'Bébé';
  if (has('pet-food')) return 'Animaux';
  if (has('dairies', 'cheeses', 'yogurts', 'eggs')) return 'Frais';
  if (has('meats', 'fishes', 'seafood')) return 'Viandes & poissons';
  if (has('fresh-fruits', 'fresh-vegetables')) return 'Fruits & légumes';
  if (has('breads')) return 'Boulangerie';
  if (has('sweet', 'chocolate', 'biscuits', 'confectioner', 'breakfast', 'jams', 'sugars', 'coffees', 'teas')) return 'Épicerie sucrée';
  if (tags.length) return 'Épicerie salée';
  return null;
}

/* ---------- Fenêtre « produit trouvé » ---------- */
let quickId = null;
function openQuick(id) {
  quickId = id;
  refreshQuick();
  $('#dlg-quick').showModal();
}
function refreshQuick() {
  if (!quickId) return;
  const it = state.items.find((x) => x.id === quickId);
  if (!it) { $('#dlg-quick').close(); return; }
  $('#quick-body').innerHTML = `
    ${card(it, { showCat: true })}
    <p class="hint">Ajustez le stock directement, ou ouvrez la fiche complète.</p>
    <div class="row-actions" data-id="${esc(it.id)}"><button class="btn" data-act="edit">Modifier la fiche</button></div>`;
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
        <label class="grow">Recherche Courses U ({q} = texte recherché)<input type="url" data-cfg="searchUrl" value="${esc(c.searchUrl)}"></label>
      </div>
    </section>
    <section class="settings-section">
      <h3>🤖 Jeton pour Claude</h3>
      <p class="hint">Ce jeton permet à Claude, sur votre Mac, de lire la liste « À racheter » et de marquer les produits ajoutés au panier, sans connaître votre mot de passe.
      Copiez-le dans le fichier <code>.env.local</code> du dossier de l’appli. En générer un nouveau désactive l’ancien.</p>
      ${isSupa ? '<div class="row-actions" style="justify-content:flex-start"><button class="btn" data-set="token">Générer un jeton</button></div><div id="token-out"></div>' : '<p class="hint"><b>Disponible avec Supabase uniquement.</b></p>'}
    </section>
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
    if (e.target.dataset.set === 'import') importFile(e.target.files[0]);
  };
  body.onclick = async (e) => {
    const a = e.target.closest('[data-set]')?.dataset.set;
    if (a === 'logout') { await state.store.logout(); location.reload(); }
    if (a === 'reset-demo' && confirm('Remettre les données de démonstration ?')) { localStorage.removeItem('gm.demo.items'); location.reload(); }
    if (a === 'change-project') { saveConfig({ mode: null }); location.reload(); }
    if (a === 'export') exportData();
    if (a === 'token') {
      try {
        const token = await state.store.createToken();
        $('#token-out').innerHTML = `<div class="token">${esc(token)}</div><div class="row-actions" style="justify-content:flex-start"><button class="btn small" data-set="copy-token">Copier</button></div>`;
        $('#token-out').dataset.token = token;
      } catch (er) { toast(`Échec : ${er.message || er}`); }
    }
    if (a === 'copy-token') {
      try { await navigator.clipboard.writeText($('#token-out').dataset.token); toast('Jeton copié'); } catch { toast('Sélectionnez le jeton pour le copier'); }
    }
  };
  $('#dlg-settings').showModal();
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
