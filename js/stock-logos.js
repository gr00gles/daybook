// The logos Yahoo Finance shows beside a symbol. Their addresses come from its quote service,
// which wants a Yahoo cookie (yours, or the one fc.yahoo.com hands out) and the token ("crumb")
// that goes with it; when that's refused, from the symbol's own page on finance.yahoo.com, which
// carries the same answer inside it. Kept on this computer: a week for each logo found.
import { local } from './util.js';

const KEY = 'stocks:logos:v3'; // { [symbol]: { at, url } }, url '' for a symbol without one
const HOST = 'https://query1.finance.yahoo.com';
const KEEP = 7 * 86400e3;
const RETRY = 3600e3; // after none was found

async function crumb() {
  const ask = async () => {
    const res = await fetch(`${HOST}/v1/test/getcrumb`, { credentials: 'include' });
    const text = res.ok ? (await res.text()).trim() : '';
    return /^[^\s<{]{5,40}$/.test(text) ? text : '';
  };
  const got = await ask();
  if (got) return got;
  // No cookie yet: this address answers "not found" and sets one.
  await fetch('https://fc.yahoo.com/', { credentials: 'include' }).catch(() => {});
  return ask();
}

const logoIn = (r) => [r?.logoUrl, r?.companyLogoUrl].find((u) => /^https:\/\/s\.yimg\.com\//.test(u || '')) || '';

// The logo in a quote page's header, or else in the answers the page was built from, each kept
// as JSON in a script of its own.
export function logoOnPage(html, symbol) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // The header's picture is the company's, wherever Yahoo serves it from.
  const pic = doc.querySelector('[data-testid="quote-hdr"] picture');
  if (pic) {
    const first = (el, name) => (el.getAttribute(name) || '').split(',')[0].trim().split(/\s+/)[0];
    const src = [...pic.querySelectorAll('img, source')].flatMap((el) => [first(el, 'src'), first(el, 'srcset')]).find((u) => u.startsWith('https://'));
    if (src) return src;
  }
  for (const script of doc.querySelectorAll('script[type="application/json"]')) {
    try {
      const outer = JSON.parse(script.textContent);
      const body = typeof outer.body === 'string' ? JSON.parse(outer.body) : outer;
      const found = logoIn(body?.quoteResponse?.result?.find((r) => r.symbol === symbol && logoIn(r)));
      if (found) return found;
    } catch {}
  }
  return '';
}

async function fromPage(symbol) {
  const res = await fetch(`https://finance.yahoo.com/quote/${encodeURIComponent(symbol)}/`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Yahoo Finance's page returned ${res.status}`);
  return logoOnPage(await res.text(), symbol);
}

async function fromQuotes(symbols) {
  const token = await crumb();
  if (!token) throw new Error('Yahoo gave no crumb');
  const qs = new URLSearchParams({ symbols: symbols.join(','), fields: 'logoUrl,companyLogoUrl', imgHeights: '50', imgWidths: '50', imgLabels: 'logoUrl', crumb: token });
  const res = await fetch(`${HOST}/v7/finance/quote?${qs}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Yahoo Finance returned ${res.status}`);
  const result = (await res.json())?.quoteResponse?.result || [];
  return Object.fromEntries(result.map((r) => [r.symbol, logoIn(r)]));
}

async function fetchLogos(symbols) {
  let found = {};
  try {
    found = await fromQuotes(symbols);
  } catch (err) {
    console.warn('[daybook] Yahoo logos by quote:', err);
  }
  for (const s of symbols) {
    if (found[s]) continue;
    try {
      found[s] = await fromPage(s);
    } catch (err) {
      console.warn('[daybook] Yahoo logo from its page:', s, err);
    }
  }
  return found;
}

// { symbol: logo address } for those that have one.
export async function loadLogos(symbols) {
  const known = (await local.get(KEY)) || {};
  const now = Date.now();
  const due = symbols.filter((s) => !known[s] || now - known[s].at > (known[s].url ? KEEP : RETRY));
  if (due.length) {
    const found = await fetchLogos(due);
    for (const s of due) known[s] = { at: now, url: found[s] || known[s]?.url || '' };
    await local.set(KEY, known);
  }
  return Object.fromEntries(symbols.filter((s) => known[s]?.url).map((s) => [s, known[s].url]));
}
