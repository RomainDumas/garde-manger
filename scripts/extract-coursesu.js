// Lit une fiche produit Courses U (exécuté par la tablette Android dans son Courses U intégré).
// Renvoie les infos du produit ; la tablette Android les enregistre avec set_item_info
(() => {
  const p = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((s) => { try { return JSON.parse(s.textContent); } catch { return {}; } })
    .find((x) => x['@type'] === 'Product') || {};
  const uid = p.mpn || (location.pathname.match(/(\d+)\.html$/) || [])[1];
  const full = (p.name || document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
  const brand = (p.brand && (p.brand.name || p.brand)) || null;
  const clean = (s) => s.replace(/(^|\s)-+\s*/g, ' ').replace(/\s*-+$/, '').replace(/\s+/g, ' ').trim();

  // Titre type « Nom MARQUE - format » (ou « MARQUE Nom format » pour la marque U)
  let name = full;
  let format = null;
  const at = brand ? full.toUpperCase().indexOf(' ' + brand.toUpperCase()) : -1;
  if (at > 0) {
    name = full.slice(0, at);
    format = clean(full.slice(at + brand.length + 1)) || null;
  } else {
    const m = full.match(/^(.*?)\s+-\s*([^-]+)$/) || full.match(/^(.*?)\s*-([^-]+)$/);
    if (m) { name = m[1]; format = clean(m[2]); }
    if (brand && name.toUpperCase().startsWith(brand.toUpperCase() + ' ')) name = name.slice(brand.length + 1);
  }
  name = clean(name);
  const first = (format || '').split(' ')[0].toLowerCase();
  const unit = /^[a-zà-ÿ]{3,}$/.test(first) ? first : null; // « brique 1l » → brique ; « 14 tranches 550g » → rien

  const crumbs = [...document.querySelectorAll('[class*="breadcrumb"] a')]
    .map((a) => a.textContent.trim()).filter((t) => t && t !== 'Accueil');

  // Prix du bloc d'achat du produit (pas celui du mini-panier ni des suggestions)
  const buy = document.querySelector('[class*="actions-container-price"]')
    || [...document.querySelectorAll('[class*="price"]')].find((e) => !e.closest('[class*="mini"]') && /€/.test(e.textContent));
  const txt = buy ? buy.textContent.replace(/\s+/g, ' ') : '';
  const price = (txt.match(/(\d+,\d{2})\s*€(?!\s*\/)/) || [])[1];
  const unitPrice = (txt.match(/(\d+,\d{2}\s*€\s*\/\s*\w+)/) || [])[1];

  // Photo principale : nom de fichier « EAN_<angle>_<id U>_… » (angle H1N1, A1N1…)
  const re = new RegExp('_[A-Z0-9]{4}_' + uid + '_');
  const imgs = [...document.images].filter((i) => uid && re.test(i.src));
  const img = imgs.find((i) => i.src.includes('_H1N1_')) || imgs[0];

  return {
    u_url: location.origin + location.pathname,
    u_product_name: full,
    name: name || full,
    brand,
    barcode: p.sku && /^\d{8,14}$/.test(p.sku) ? p.sku : null,
    category: crumbs[0] || null,
    unit,
    u_price: price ? Number(price.replace(',', '.')) : null,
    u_unit_price: unitPrice ? unitPrice.replace(/\s+/g, ' ') : null,
    image_path: img ? new URL(img.src).pathname : null,
  };
})()
