// Item names for Amazon packages. Amazon's shipping emails name only a category ("1 item:
// Boating Accessories"); the order's own page on amazon.com names what's in it. So Daybook opens
// that page out of sight with your Amazon sign-in in this browser, the way it reads carriers'
// tracking pages (tracking.js), and amazon-page.js reads the item names off it. Each order is
// looked up once and kept on this computer by its number.
import { local } from './util.js';
import { allowFrames, dropFrames, readHidden } from './frames.js';

// v7: pictures at /images/W/ addresses accepted; v6: pictures taken from the invoice when the order's page gives none; v5: pictures found beside the items' links too (v4 added the items' pages, v3 their pictures;
// v2 left out the products Amazon suggests).
const KEY = 'amazon:orders:v7'; // { [order number]: { at, items: [names], images: [urls], links: [urls], tries } or { at, error } }
const RULE = 4103; // the session rule that lets amazon.com's order pages load in Daybook's frames
const PER_RUN = 4; // pages read each time, so a new tab isn't kept busy
const WAIT = 30e3;
const RETRY = 6 * 3600e3; // a page that couldn't be read gets another look after this
const FORGET = 30 * 86400e3;
const TRIES = 3; // reads of an order before giving up on its missing pictures

// An Amazon order number: 113-7709954-3007449.
export const isAmazonOrder = (o) => /^\d{3}-\d{7}-\d{7}$/.test(o || '');
export const loadAmazonOrders = async () => (await local.get(KEY)) || {};
// An order's printable invoice on amazon.com.
export const invoiceUrl = (order) => `https://www.amazon.com/gp/css/summary/print.html?orderID=${encodeURIComponent(order)}`;
local.remove(['amazon:orders', 'amazon:orders:v2', 'amazon:orders:v3', 'amazon:orders:v4', 'amazon:orders:v5', 'amazon:orders:v6']);
const pageUrl = (order) => `https://www.amazon.com/gp/your-account/order-details?orderID=${encodeURIComponent(order)}`;

const read = (url, order) => readHidden(url, { type: 'amazon-order', hosts: ['amazon.com'], wait: WAIT, accept: (m) => m.order === order || m.signedOut });

// What's in an order, from its page. The invoice shows pictures that page sometimes doesn't
// give, so it's read too when one is missing.
async function readOrder(order) {
  const page = await read(pageUrl(order), order);
  if (page?.signedOut || (page?.items?.length && page.items.every((_, i) => page.images?.[i]))) return page;
  const invoice = await read(invoiceUrl(order), order);
  if (!page?.items?.length) return invoice?.items?.length ? invoice : page;
  const images = page.items.map((_, i) => {
    const at = page.links?.[i] ? invoice?.links?.indexOf(page.links[i]) ?? -1 : -1;
    return page.images?.[i] || invoice?.images?.[at] || '';
  });
  return { ...page, images };
}

// Whether an order is due a read: not looked up yet, or a while since a read that failed or
// left a picture out.
function isDue(got, now) {
  if (!got) return true;
  const short = got.error || ((got.tries || 0) < TRIES && got.items.some((_, i) => !got.images[i]));
  return Boolean(short) && now - got.at > RETRY;
}

// Reads the pages of the orders not looked up yet, a few each time. One Daybook tab does this at
// a time; the others see the names through storage.
export function refreshAmazonOrders(orders) {
  const wanted = [...new Set(orders.filter(isAmazonOrder))];
  if (!wanted.length) return Promise.resolve();
  return navigator.locks.request('amazon-orders', { ifAvailable: true }, async (lock) => {
    if (!lock) return;
    const now = Date.now();
    let known = await loadAmazonOrders();
    const due = wanted.filter((o) => isDue(known[o], now)).slice(0, PER_RUN);
    if (!due.length) return;
    try {
      await allowFrames(RULE, ['amazon.com']);
    } catch (err) {
      console.warn('[daybook] Amazon order frames:', err);
      return;
    }
    try {
      for (const [i, order] of due.entries()) {
        const msg = await readOrder(order);
        known = await loadAmazonOrders();
        if (msg?.signedOut) {
          // Not signed in to Amazon here: every page would say so; look again in a while.
          // Names already read are kept.
          for (const o of due.slice(i)) known[o] = known[o]?.items ? { ...known[o], at: Date.now() } : { at: Date.now(), error: 'Not signed in to amazon.com in this browser' };
          await local.set(KEY, known);
          break;
        }
        const before = known[order];
        const tries = (before?.tries || 0) + 1;
        if (msg?.items?.length) {
          const links = (msg.links || []).slice(0, 8).map((u) => (/^https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}$/.test(u) ? u : ''));
          // A picture an earlier read found stays if this one misses it.
          const images = msg.items.slice(0, 8).map((_, n) => msg.images?.[n] || before?.images?.[before.links.indexOf(links[n])] || '');
          known[order] = { at: Date.now(), items: msg.items.slice(0, 8), images, links, tries };
        } else {
          known[order] = before?.items ? { ...before, at: Date.now(), tries } : { at: Date.now(), error: msg ? 'No items on the order page' : 'The order page didn’t load' };
        }
        await local.set(KEY, known);
      }
    } finally {
      dropFrames(RULE);
    }
    for (const [o, v] of Object.entries(known)) if (now - (v.at || 0) > FORGET && !wanted.includes(o)) delete known[o];
    await local.set(KEY, known);
  });
}

// Calls `fn` when names arrive, from this page or another.
export function onAmazonOrders(fn) {
  let timer;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY]) return;
    clearTimeout(timer);
    timer = setTimeout(fn, 200);
  });
}
