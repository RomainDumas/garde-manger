// Met un produit au panier Courses U, sur sa fiche produit (utilisé par l'appli Android).
// Expression : une fonction async qui reçoit { target } = quantité totale voulue dans le panier.
// Elle ne fait que cliquer sur les boutons « Ajouter à mon panier » et « + » de la fiche, comme une personne.
// Le résultat est aussi rangé dans window.__gmResult (l'appli Android le relit).
// Statuts : ok (qty = quantité dans le panier), login (connexion demandée), indisponible, erreur.
async ({ target }) => {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const done = (r) => { window.__gmResult = r; return r; };
  try {
    const p = [...document.querySelectorAll('script[type="application/ld+json"]')]
      .map((s) => { try { return JSON.parse(s.textContent); } catch { return {}; } })
      .find((x) => x['@type'] === 'Product') || {};
    const uid = p.mpn || (location.pathname.match(/(\d+)\.html$/) || [])[1];
    if (!uid) return done({ status: 'erreur', msg: 'pas une fiche produit (vérification anti-robot ?)' });
    const want = Math.max(1, Math.min(20, Number(target) || 1));

    const outsideMini = (e) => !e.closest('[class*="mini"]');
    // La fiche existe en plusieurs mises en page (ordinateur, tablette…) : on prend le bouton affiché
    const pick = (list) => list.find((e) => e.offsetParent) || list[0];
    const bag = () => pick([...document.querySelectorAll('.pdp-add-to-cart[data-pid], .product-button__bag[data-pid]')]
      .filter((e) => e.dataset.pid === uid && outsideMini(e)));
    const inc = () => pick([...document.querySelectorAll('.product-button__inc')]
      .filter((e) => e.dataset.id === uid && outsideMini(e)));
    const box = () => { const i = inc(); return (i && i.offsetParent ? i : bag() || i)?.closest('fieldset, form, [class*="actions"]'); };
    // Quantité au panier : le champ « Quantity » de la fiche, sinon celui du mini-panier
    const qty = () => {
      const i = inc();
      if (i && i.offsetParent) {
        const input = box()?.querySelector('input[name="Quantity"]');
        if (input) return Number(input.value) || 0;
      }
      const mini = [...document.querySelectorAll('[class*="mini"] .product-button__inc')].find((e) => e.dataset.id === uid);
      const mi = mini?.closest('li, [class*="item"], form, fieldset')?.querySelector('input[name="Quantity"]');
      return mi ? Number(mi.value) || 0 : 0;
    };
    const loginAsked = () => [...document.querySelectorAll('[class*="login"], [class*="modal"], [role="dialog"]')]
      .some((e) => e.offsetParent && /connect|identifi|mot de passe/i.test(e.textContent || ''));
    const waitChange = async (before) => {
      for (let i = 0; i < 20; i++) {
        await sleep(400);
        if (qty() !== before || loginAsked()) return;
      }
    };

    // Pas de magasin choisi / pas connecté : Courses U remplace le bouton d'ajout par « Afficher le prix »
    const noStore = [...document.querySelectorAll('[data-no-store-cta], .pdp-no-store-cta, .show-price-button')].some((e) => e.offsetParent && outsideMini(e));
    let q = qty();
    if (q >= want) return done({ status: 'ok', qty: q, added: 0 });
    if (noStore && !(bag() && bag().offsetParent) && !(inc() && inc().offsetParent)) {
      return done({ status: 'login', msg: 'Courses U : connectez-vous et choisissez votre magasin' });
    }
    const b = bag();
    if (!b && !inc()) return done({ status: 'indisponible', msg: 'pas de bouton d’ajout (rupture ?)' });
    if (b && /indisponible|rupture/i.test(box()?.textContent || '')) return done({ status: 'indisponible', msg: 'produit indisponible' });

    const start = q;
    if (q === 0 && b && b.offsetParent) {
      b.click();
      await waitChange(0);
      if (loginAsked()) return done({ status: 'login', msg: 'Courses U demande de se connecter' });
      q = qty();
      if (q === 0) return done({ status: 'erreur', msg: 'l’ajout n’a pas été pris en compte' });
    }
    for (let guard = 0; q < want && guard < 25; guard++) {
      const i = inc();
      if (!i || !i.offsetParent) break;
      const before = q;
      i.click();
      await waitChange(before);
      if (loginAsked()) return done({ status: 'login', msg: 'Courses U demande de se connecter' });
      q = qty();
      if (q === before) break; // quantité maximale atteinte ou clic ignoré
    }
    return done({ status: q > 0 ? 'ok' : 'erreur', qty: q, added: q - start, msg: q < want ? `seulement ${q} sur ${want}` : undefined });
  } catch (e) {
    return done({ status: 'erreur', msg: String(e && e.message || e) });
  }
}
