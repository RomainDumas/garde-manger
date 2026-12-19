// État d'une page Courses U (lecture seule, utilisé par l'appli Android) :
// produit affiché et sa quantité au panier, connexion, magasin choisi, vérification anti-robot.
(() => {
  const vis = (e) => !!(e && e.offsetParent);
  const outsideMini = (e) => !e.closest('[class*="mini"]');
  const challenge = /un instant|just a moment|attention required/i.test(document.title);
  const p = [...document.querySelectorAll('script[type="application/ld+json"]')]
    .map((s) => { try { return JSON.parse(s.textContent); } catch { return {}; } })
    .find((x) => x['@type'] === 'Product') || {};
  const uid = p.mpn || (/^\/p\//.test(location.pathname) ? (location.pathname.match(/(\d+)\.html$/) || [])[1] : null) || null;

  let qty = null;
  let canAdd = false;
  if (uid) {
    const pick = (list) => list.find((e) => e.offsetParent) || list[0]; // la mise en page affichée
    const bag = pick([...document.querySelectorAll('.pdp-add-to-cart[data-pid], .product-button__bag[data-pid]')].filter((e) => e.dataset.pid === uid && outsideMini(e)));
    const inc = pick([...document.querySelectorAll('.product-button__inc')].filter((e) => e.dataset.id === uid && outsideMini(e)));
    canAdd = vis(bag) || vis(inc);
    qty = 0;
    if (vis(inc)) {
      const input = inc.closest('fieldset, form, [class*="actions"]')?.querySelector('input[name="Quantity"]');
      if (input) qty = Number(input.value) || 0;
    } else {
      const mini = [...document.querySelectorAll('[class*="mini"] .product-button__inc')].find((e) => e.dataset.id === uid);
      const mi = mini?.closest('li, [class*="item"], form, fieldset')?.querySelector('input[name="Quantity"]');
      if (mi) qty = Number(mi.value) || 0;
    }
  }
  const noStore = [...document.querySelectorAll('[data-no-store-cta], .pdp-no-store-cta')].some((e) => vis(e) && outsideMini(e));
  // En portrait, l'en-tête masque le nom du magasin : on accepte un nom masqué si c'est bien une enseigne U
  // Panier rempli : en-tête à part (.store-information__title). tc_vars.user_logged : connexion, selon la page elle-même.
  const tc = window.tc_vars || {};
  const storeEls = [...document.querySelectorAll('.cu-shipping-methods-store, .cu-store, .store-information__title')];
  const named = /\b(hyper|super|march[ée])\s+u\b|\bu\s+express\b|\butile\b/i;
  const store = canAdd || (!noStore && storeEls.some((e) => (vis(e) && e.textContent.trim().length > 0) || named.test(e.textContent)));
  const profile = [...document.querySelectorAll('.profile-name, .fake-ark-profile-block')].find(vis);
  const asksLogin = !!profile && /se connecter/i.test(profile.textContent);
  const auth = !!document.querySelector('.user-isauthenticated') || tc.user_logged === true;
  const logged = auth || (!!profile && !asksLogin);
  const loggedOut = !logged && (asksLogin || vis(document.querySelector('.login-unauthenticated-container'))); // signe explicite : une page pas encore affichée n'est ni l'un ni l'autre
  return {
    url: location.origin + location.pathname,
    challenge,
    product: uid,
    name: p.name || null,
    qty,
    canAdd,
    store,
    noStore: !store && (noStore || location.pathname === '/'), // signe explicite ; l'accueil renvoie vers le magasin quand il est choisi
    logged,
    loggedOut,
  };
})()
