// À exécuter (javascript_tool de Claude in Chrome) sur une fiche produit Courses U.
// Renvoie les infos du produit, à passer telles quelles à : node scripts/panier.mjs complete <id>
(() => {
  const p = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((s) => { try { return JSON.parse(s.textContent); } catch { return {}; } })
    .find((x) => x['@type'] === 'Product') || {};
  const uid = p.mpn || (location.pathname.match(/(\d+)\.html$/) || [])[1];
  const full = (p.name || document.querySelector('h1')?.textContent || '').replace(/\s+/g, ' ').trim();
  const brand = (p.brand && (p.brand.name || p.brand)) || null;
  const m = full.match(/^(.*?)\s*-\s*([^-]+)$/); // « Nom MARQUE -format »
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const base = (m ? m[1] : full)
    .replace(brand ? new RegExp('\\s*' + esc(brand) + '\\s*', 'i') : /$^/, ' ')
    .replace(/\s+/g, ' ').trim();
  const crumbs = [...document.querySelectorAll('[class*="breadcrumb"] a')]
    .map((a) => a.textContent.trim()).filter((t) => t && t !== 'Accueil');
  const box = document.querySelector('[class*="product-detail"], main') || document;
  const prices = [...box.querySelectorAll('[class*="price"]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' ');
  const price = (prices.match(/(\d+,\d{2})\s*€(?!\s*\/)/) || [])[1];
  const unitPrice = (prices.match(/(\d+,\d{2}\s*€\s*\/\s*\w+)/) || [])[1];
  const img = [...document.images].find((i) => uid && i.src.includes('_H1N1_' + uid + '_'));
  return {
    u_product_name: full,
    name: base || full,
    brand,
    barcode: p.sku && /^\d{8,14}$/.test(p.sku) ? p.sku : null,
    category: crumbs[0] || null,
    unit: m ? m[2].trim().split(' ')[0].toLowerCase() : null,
    u_price: price ? Number(price.replace(',', '.')) : null,
    u_unit_price: unitPrice ? unitPrice.replace(/\s+/g, ' ') : null,
    image_path: img ? new URL(img.src).pathname : null,
  };
})()
