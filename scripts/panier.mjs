#!/usr/bin/env node
// Outil utilisé par Claude pour lire la liste « À racheter » et mettre à jour le statut panier.
// Config : fichier .env.local à la racine du projet (voir .env.example).
//
//   node scripts/panier.mjs liste                         → JSON des aliments à commander / déjà au panier
//   node scripts/panier.mjs ajoute <id> [qty] [url] [nom] → marque « Au panier » avec la quantité TOTALE au panier (et mémorise le produit U)
//   node scripts/panier.mjs a-faire                       → nombre d'aliments à ajouter automatiquement (0 = rien à faire)
//   node scripts/panier.mjs a-completer                   → fiches dont le lien Courses U n'a pas encore été exploité
//   node scripts/panier.mjs complete <id> < infos.json      → recopie les infos lues par scripts/extract-coursesu.js (JSON sur l'entrée standard)
//   node scripts/panier.mjs photos                        → aliments avec lien Courses U mais sans photo Courses U
//   node scripts/panier.mjs photo <id> <chemin ou url de l'image> [ean] → enregistre la photo Courses U (et le code-barres s'il manque)
//   node scripts/panier.mjs introuvable <id> [note]       → marque « Introuvable sur U »
//   node scripts/panier.mjs annule <id>                   → remet le statut à zéro

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function loadEnv() {
  const env = { ...process.env };
  try {
    for (const line of readFileSync(join(root, '.env.local'), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/);
      if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
  for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY', 'GM_AGENT_TOKEN']) {
    if (!env[k]) {
      console.error(`Variable manquante : ${k}. Remplissez .env.local (voir .env.example).`);
      process.exit(2);
    }
  }
  return env;
}

const env = loadEnv();

async function rpc(fn, body) {
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${env.SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ p_token: env.GM_AGENT_TOKEN, ...body }),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`Erreur Supabase (${res.status}) : ${text}`);
    process.exit(1);
  }
  return text ? JSON.parse(text) : null;
}

const [cmd, id, ...rest] = process.argv.slice(2);

async function setStatus(status, extra = {}) {
  if (!id) { console.error('Identifiant manquant.'); process.exit(2); }
  const ok = await rpc('set_cart_status', { p_id: id, p_status: status, ...extra });
  console.log(ok ? `OK : ${id} → ${status}` : `Aucun aliment trouvé pour ${id}`);
  if (!ok) process.exit(1);
}

switch (cmd) {
  case 'liste': {
    const rows = await rpc('get_shopping_list', {});
    console.log(JSON.stringify(rows, null, 2));
    break;
  }
  case 'a-faire': {
    const rows = await rpc('get_shopping_list', {});
    const todo = rows.filter((r) => Number(r.qty_missing) > 0 && r.cart_status !== 'not_found');
    console.log(todo.length);
    break;
  }
  case 'a-completer': {
    console.log(JSON.stringify(await rpc('get_enrich_todo', {}), null, 2));
    break;
  }
  case 'complete': {
    let raw = rest.join(' ');
    if (!raw) { for await (const chunk of process.stdin) raw += chunk; }
    let info;
    try { info = JSON.parse(raw); } catch { console.error('JSON invalide (attendu : la sortie de scripts/extract-coursesu.js)'); process.exit(2); }
    if (!id) { console.error('Usage : complete <id> < infos.json'); process.exit(2); }
    const ok = await rpc('set_item_info', { p_id: id, p_info: info });
    console.log(ok ? `OK : fiche ${id} complétée` : `Aucun aliment trouvé pour ${id}`);
    if (!ok) process.exit(1);
    break;
  }
  case 'photos': {
    console.log(JSON.stringify(await rpc('get_photo_todo', {}), null, 2));
    break;
  }
  case 'photo': {
    const [img, ean] = rest;
    // Accepte le chemin de l'image (/dw/image/v2/…) ou son adresse complète ; on demande une version 300 px
    const path = img ? (img.startsWith('http') ? new URL(img).pathname : img.split('?')[0]) : '';
    if (!id || !path.startsWith('/dw/image/')) { console.error('Usage : photo <id> </dw/image/v2/…png> [ean]'); process.exit(2); }
    const url = `https://static.coursesu.com${path}?sw=300&sh=300`;
    const code = ean || (path.match(/\/(\d{8,14})_[A-Z0-9]+_/) || [])[1] || null;
    const ok = await rpc('set_item_image', { p_id: id, p_image_url: url, p_barcode: code });
    console.log(ok ? `OK : photo enregistrée pour ${id}` : `Photo non modifiée (aliment introuvable ou photo prise par l'utilisateur)`);
    break;
  }
  case 'ajoute': {
    const [qty, url, ...name] = rest;
    await setStatus('in_cart', {
      p_qty: qty && !isNaN(Number(qty)) ? Number(qty) : null,
      p_u_url: url || null,
      p_u_product_name: name.join(' ') || null,
    });
    break;
  }
  case 'introuvable':
    await setStatus('not_found', { p_note: rest.join(' ') || null });
    break;
  case 'annule':
    await setStatus('none');
    break;
  default:
    console.log('Usage : node scripts/panier.mjs liste | a-faire | a-completer | complete <id> < json | photos | photo <id> <chemin image> [ean] | ajoute <id> [qty] [url] [nom] | introuvable <id> [note] | annule <id>');
    process.exit(cmd ? 2 : 0);
}
