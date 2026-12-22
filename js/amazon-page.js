// Runs on an Amazon order's details page, or its invoice, that Daybook opens out of sight, in a frame on the new
// tab page (amazon.js). It hands Daybook the names of the items in the order, the words of the
// links to their product pages, their pictures and the pages themselves. The page also shows other products ("Customers also bought" and
// the like), in carousels and with links Amazon tags differently: the order's own links carry a
// ref starting "ppx". On an order page you open yourself it does nothing.
(() => {
  if (window === window.top || location.ancestorOrigins?.[0] !== `chrome-extension://${chrome.runtime.id}`) return;
  const order = new URLSearchParams(location.search).get('orderID') || '';
  // Amazon asks for a sign-in instead of showing the order.
  if (/\/ap\/(?:signin|mfa|cvf)/.test(location.pathname)) {
    chrome.runtime.sendMessage({ type: 'amazon-order', order, signedOut: true });
    return;
  }
  const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  // Links to a product that aren't its name: "Buy it again", "Write a product review" and so on.
  const NOT_NAME = /^(?:buy|view|write|return|replace|track|share|get|leave|ask|problem|archive|cancel|see|your|add|shop|support|typical|list price|was|save|only)\b|^\$|\$\s?\d|out of 5 stars/i;
  const PRODUCT = /\/(?:dp|gp\/product)\/([A-Z0-9]{10})/;
  // Where Amazon puts products other than the order's.
  const ELSEWHERE = 'nav, header, footer, [role="navigation"], .a-carousel-container, .a-carousel, [data-a-carousel-options], [class*="carousel" i], [id*="carousel" i], [class*="p13n" i], [id*="p13n" i], [id*="rhf" i], [class*="sims" i], [cel_widget_id*="sims" i]';
  const OTHER_REF = /p13n|sims|^pd_|rhf|sbs|bia|^ci_|^dp_|recs?_/i;
  const refOf = (href) => href.match(/(?:\/ref=|[?&]ref_?=)([^/?&#]+)/)?.[1] || '';
  const asinOf = (a) => (a.getAttribute('href') || '').match(PRODUCT)?.[1] || '';
  // A picture's address, also when it hasn't loaded yet (Amazon fills some in as they scroll into
  // view). Some carry a /W/<name>/images/ step before the /I/.
  const PIC = /^https:\/\/[^/]*(?:media-amazon|ssl-images-amazon)\.com\/images\/(?:W\/[^/]+\/images\/)?I\//;
  const srcOf = (img) => {
    if (!img) return '';
    const set = (img.getAttribute('srcset') || img.getAttribute('data-srcset') || '').split(',').map((p) => p.trim().split(/\s+/)[0]);
    const hires = img.getAttribute('data-a-hires') || '';
    let dyn = '';
    try {
      dyn = Object.keys(JSON.parse(img.getAttribute('data-a-dynamic-image') || '{}'))[0] || '';
    } catch {}
    return [img.currentSrc, img.getAttribute('src'), img.getAttribute('data-src'), hires, dyn, ...set].find((u) => PIC.test(u || '')) || '';
  };
  // A picture beside an item's link rather than inside it: in the nearest box around the link
  // that holds a product picture and links to no other product.
  const pictureNear = (a, asin) => {
    let box = a.parentElement;
    for (let i = 0; box && box !== document.body && i < 8; i++, box = box.parentElement) {
      const others = [...box.querySelectorAll('a[href]')].some((l) => {
        const x = asinOf(l);
        return x && x !== asin;
      });
      if (others) return '';
      for (const img of box.querySelectorAll('img')) {
        const src = srcOf(img);
        if (src) return src;
      }
    }
    return '';
  };
  const started = Date.now();

  // Each product once, in page order: its longest name and its picture (Amazon's product
  // pictures are under /images/I/), from the links to it, the title's and the picture's.
  const itemsIn = (links) => {
    const byAsin = new Map();
    for (const a of links) {
      const asin = asinOf(a);
      const item = byAsin.get(asin) || { name: '', image: '', link: `https://www.amazon.com/dp/${asin}`, at: a };
      byAsin.set(asin, item);
      const img = a.querySelector('img');
      item.image ||= srcOf(img);
      for (const t of [a.textContent, img?.getAttribute('alt')]) {
        const name = clean(t);
        if (name.length >= 8 && name.length <= 300 && /\s/.test(name) && !NOT_NAME.test(name) && name.length > item.name.length) item.name = name;
      }
    }
    const found = [...byAsin.values()].filter((i) => i.name);
    // No picture in its own links: any link to the same product that has one, else one beside it.
    for (const item of found) {
      if (item.image) continue;
      const asin = asinOf(item.at);
      for (const a of document.querySelectorAll('a[href]')) if (!item.image && asinOf(a) === asin) item.image = srcOf(a.querySelector('img'));
      item.image ||= pictureNear(item.at, asin);
    }
    return found;
  };
  const names = () => {
    const links = [...document.querySelectorAll('a[href]')].filter((a) => PRODUCT.test(a.getAttribute('href') || ''));
    // The order's own links; failing those, product links away from Amazon's other products.
    const own = links.filter((a) => /^ppx/i.test(refOf(a.getAttribute('href'))));
    return itemsIn(own.length ? own : links.filter((a) => !a.closest(ELSEWHERE) && !OTHER_REF.test(refOf(a.getAttribute('href')))));
  };

  // The page may fill in after it loads: look a few times, for up to 15 seconds, and give
  // pictures that come after the names a few seconds more.
  const check = () => {
    const found = names();
    const waited = Date.now() - started;
    if ((found.length && (waited > 6000 || found.every((i) => i.image))) || waited > 15000) {
      const top = found.slice(0, 8);
      chrome.runtime.sendMessage({ type: 'amazon-order', order, items: top.map((i) => i.name), images: top.map((i) => i.image), links: top.map((i) => i.link) });
      return;
    }
    setTimeout(check, 1000);
  };
  setTimeout(check, 800);
})();
