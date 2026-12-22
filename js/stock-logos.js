// The logos Yahoo Finance shows beside a symbol. Only its quote service gives their addresses,
// and it wants a Yahoo cookie (yours, or the one fc.yahoo.com hands out) and the token ("crumb")
// that goes with it. Kept on this computer: a week for each symbol.
import { local } from './util.js';

const KEY = 'stocks:logos'; // { [symbol]: { at, url } }, url '' for a symbol without one
const HOST = 'https://query1.finance.yahoo.com';
const KEEP = 7 * 86400e3;
const RETRY = 3600e3; // after Yahoo couldn't be asked
let failedAt = 0;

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

async function fetchLogos(symbols) {
  const token = await crumb();
  if (!token) throw new Error('Yahoo gave no crumb');
  const qs = new URLSearchParams({ symbols: symbols.join(','), fields: 'logoUrl,companyLogoUrl', imgHeights: '50', imgWidths: '50', imgLabels: 'logoUrl', crumb: token });
  const res = await fetch(`${HOST}/v7/finance/quote?${qs}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Yahoo Finance returned ${res.status}`);
  const result = (await res.json())?.quoteResponse?.result || [];
  return Object.fromEntries(
    result.map((r) => [r.symbol, [r.logoUrl, r.companyLogoUrl].find((u) => /^https:\/\/s\.yimg\.com\//.test(u || '')) || '']),
  );
}

// { symbol: logo address } for those that have one.
export async function loadLogos(symbols) {
  const known = (await local.get(KEY)) || {};
  const now = Date.now();
  const due = symbols.filter((s) => !known[s] || now - known[s].at > KEEP);
  if (due.length && now - failedAt > RETRY) {
    try {
      const found = await fetchLogos(due);
      for (const s of due) known[s] = { at: now, url: found[s] || '' };
      await local.set(KEY, known);
    } catch (err) {
      failedAt = now;
      console.warn('[daybook] Yahoo logos:', err);
    }
  }
  return Object.fromEntries(symbols.filter((s) => known[s]?.url).map((s) => [s, known[s].url]));
}
