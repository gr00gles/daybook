// The ticker: one bar under the top band where any card can show its latest, the cards taking
// turns. Each card hands over its items with setTicker(card, items) whenever it draws; Settings →
// Cards and ticker says, for each, whether it shows on the page, in the ticker, both or neither. It
// crawls along on its own and stops while the pointer or focus is on it; the wheel, a trackpad
// or the arrow keys scroll it by hand. With reduced motion it only moves by hand.
//
// An item: { title, tag, meta, tone ('up', 'down' or 'now' for meta), href, newTab, event (a
// calendar event's key, which opens its details), color (a dot before the title), img (a small
// picture before the title: album art, a coin's logo), spark (numbers, oldest first, drawn as a
// small chart after it), plain (no icon: a team's game) }. With more than one card in it, the
// others wear their card's icon.
//
// Settings → Ticker adds the rest (S.tickerOptions): when each card is in it (days of the week and
// hours), extras that are only in the ticker (live scores, crypto, charts, launches, a feed, a
// countdown and the rest; see ticker-extras.js), each with its own days and hours, how many items
// each takes per turn and how fast it crawls.
import { $, esc, safeUrl, sparkline } from './util.js';
import { icon } from './icons.js';

// Everything that can be on the page, in the ticker, both or neither, in Settings' order: its
// name, the Sections switch it goes with (on while any of its parts is shown somewhere), where it
// sits on the page (`board`: a card, or the top bar), what to hide when it's off the page, the
// icon its items wear when they share the ticker, and the part of Settings a card's title opens
// (`settings`: a page, or a section of one; see app.js and flipcard.js). `modes` limits the
// choices: only cards can go in the flip card (flipcard.js), and the shortcut circles are hidden
// from the top bar for now (styles.css), so the sites can be in the ticker or off.
const TOP = ['card', 'both', 'ticker', 'off'];
export const TICKER_CARDS = {
  weather: { label: 'Weather', section: 'weather', board: 'Top bar', card: 'now-weather', icon: 'drop', modes: TOP },
  alerts: { label: 'Weather alerts', section: 'alerts', board: 'Top bar', card: 'nw-alert', icon: 'alert', modes: TOP },
  holidays: { label: 'Moon and holidays', section: 'sky', board: 'Top bar', card: 'moon', icon: 'heart', modes: TOP },
  shortcuts: { label: 'Most visited sites', section: 'shortcuts', board: 'Top bar', card: 'shortcuts', icon: 'link', modes: ['ticker', 'off'] },
  today: { label: 'Today', section: 'calendar', board: 'Card', card: 'card-today', icon: 'clock', settings: 'calendar' },
  month: { label: 'Month', section: 'calendar', board: 'Card', card: 'card-month', icon: 'clock', settings: 'calendar' },
  // Which inboxes and folders show is under Accounts.
  mail: { label: 'Unread mail', section: 'mail', board: 'Card', card: 'card-mail', icon: 'mail', settings: 'accounts' },
  deliveries: { label: 'Deliveries', section: 'packages', board: 'Card', card: 'card-deliveries', icon: 'box', settings: 'packages' },
  news: { label: 'Headlines', section: 'news', board: 'Card', card: 'card-news', icon: 'globe', settings: 'news' },
  notes: { label: 'Notes', section: 'notes', board: 'Card', card: 'card-notes', icon: 'edit', settings: 'shortcuts' },
  stocks: { label: 'Markets', section: 'stocks', board: 'Card', card: 'card-stocks', icon: 'money', settings: 'stocks' },
  teams: { label: 'Teams', section: 'teams', board: 'Card', card: 'card-teams', icon: 'star', settings: 'teams' },
  area: { label: 'Around you', section: 'area', board: 'Card', card: 'card-area', icon: 'pin', settings: 'area' },
  jobs: { label: 'NYS jobs', section: 'jobs', board: 'Card', card: 'card-jobs', icon: 'building', settings: 'jobs' },
  youtube: { label: 'YouTube', section: 'youtube', board: 'Card', card: 'card-youtube', icon: 'video', settings: 'youtube' },
};
export const TICKER_MODES = { card: 'Card', both: 'Card and ticker', ticker: 'Ticker only', flip: 'Flip card', off: 'Off' };

// The kinds of extra (ticker-extras.js), for their icon and name when they share the ticker.
export const TICKER_EXTRAS = {
  scores: { label: 'Live scores', icon: 'star' },
  sportsnews: { label: 'Sports news', icon: 'star' },
  standings: { label: 'Standings', icon: 'trophy' },
  golf: { label: 'Golf leaderboard', icon: 'trophy' },
  crypto: { label: 'Crypto', icon: 'coin' },
  fx: { label: 'Currencies', icon: 'money' },
  charts: { label: 'Top charts', icon: 'music' },
  hn: { label: 'Hacker News', icon: 'chip' },
  wiki: { label: 'Wikipedia', icon: 'book' },
  launches: { label: 'Rocket launches', icon: 'rocket' },
  quakes: { label: 'Earthquakes', icon: 'wave' },
  tv: { label: 'TV', icon: 'tv' },
  search: { label: 'News search', icon: 'globe' },
  feed: { label: 'Feed', icon: 'globe' },
  text: { label: 'Message', icon: 'edit' },
  countdown: { label: 'Countdown', icon: 'hourglass' },
  clocks: { label: 'World clocks', icon: 'clock' },
};
export const TICKER_SPEEDS = { slow: 26, normal: 42, fast: 64 }; // pixels a second

const MAX = 80;
const FADE = 18; // how far in from each end of the strip items have faded in: the cards' corner radius (--radius in styles.css)

let settings = null;
const sources = new Map(); // card -> its items
let paintTimer;
let painted = '';
let pos = 0; // where the strip is scrolled to, kept in fractions of a pixel
let held = false;
const limits = new Map(); // source -> the most it takes per turn, when not the usual

// When a card or an extra is in the ticker: { days: [0-6, Sunday first] or absent for every day,
// from and to ('HH:MM', both empty for all day; from after to runs past midnight) }. A window
// past midnight belongs to the day it starts on.
export function inWindow(when, now = new Date()) {
  const mins = (t) => (/^\d\d:\d\d$/.test(t || '') ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : null);
  const from = mins(when?.from);
  const to = mins(when?.to);
  const m = now.getHours() * 60 + now.getMinutes();
  let day = now.getDay();
  if (from != null && to != null && from > to && m < to) day = (day + 6) % 7;
  if (Array.isArray(when?.days) && !when.days.includes(day)) return false;
  if (from == null || to == null || from === to) return true;
  return from < to ? m >= from && m < to : m >= from || m < to;
}
const opts = (S) => S.tickerOptions || {};
const cardWhen = (S, key) => opts(S).when?.[key];
// The extras that are set up and on right now, by their ticker source key.
export const extraKey = (x) => `x:${x.id}`;
export const liveExtras = (S, now) => (opts(S).extras || []).filter((x) => TICKER_EXTRAS[x.kind] && x.on !== false && inWindow(x.when, now));
const sourceOf = (key) => {
  if (TICKER_CARDS[key]) return TICKER_CARDS[key];
  const x = (opts(settings).extras || []).find((e) => extraKey(e) === key);
  return { label: x?.label || TICKER_EXTRAS[x?.kind]?.label || 'Ticker', icon: TICKER_EXTRAS[x?.kind]?.icon || 'star' };
};

export const tickerModes = (key) => TICKER_CARDS[key].modes || Object.keys(TICKER_MODES);
export function tickerMode(S, key) {
  const ok = tickerModes(key);
  return ok.includes(S.ticker?.[key]) ? S.ticker[key] : ok.includes('card') ? 'card' : 'off';
}
// A card is in the ticker when it's set to the ticker and its section is on...
export const onTicker = (S, key) => ['both', 'ticker'].includes(tickerMode(S, key)) && S.show[TICKER_CARDS[key].section] !== false;
// ...and off the board when it's in the ticker only, or off altogether.
export const offBoard = (S, key) => ['ticker', 'off'].includes(tickerMode(S, key)) || S.show[TICKER_CARDS[key].section] === false;

// A section is on while any of its parts shows somewhere. Turning a section off under the old
// Sections switches turns all of its parts off.
export function settleSections(S) {
  for (const sec of new Set(Object.values(TICKER_CARDS).map((c) => c.section))) {
    const keys = Object.keys(TICKER_CARDS).filter((k) => TICKER_CARDS[k].section === sec);
    if (S.show[sec] === false) for (const k of keys) S.ticker[k] = 'off';
    else S.show[sec] = keys.some((k) => tickerMode(S, k) !== 'off');
  }
}
// The cards in the ticker right now: set to it, and inside their days and hours.
const shared = (S, now = new Date()) => Object.keys(TICKER_CARDS).filter((k) => onTicker(S, k) && inWindow(cardWhen(S, k), now));
// Whether anything could ever be in it, for whether to wire it up at all.
const everShared = (S) => Object.keys(TICKER_CARDS).some((k) => onTicker(S, k)) || (opts(S).extras || []).some((x) => TICKER_EXTRAS[x.kind] && x.on !== false);

// `limit` lets a source take more than the usual few per turn: a Sunday's worth of scores.
export function setTicker(key, items, limit) {
  sources.set(key, items || []);
  if (limit) limits.set(key, limit);
  else limits.delete(key);
  clearTimeout(paintTimer);
  paintTimer = setTimeout(paint, 150);
}

// The cards take turns, a few items from each, until the bar is full.
function list(keys) {
  const per = Number(opts(settings).perCard) || 10;
  const lists = keys.map((k) => (sources.get(k) || []).slice(0, Math.max(per, limits.get(k) || 0)).map((n) => ({ ...n, from: k })));
  const out = [];
  for (let i = 0; out.length < MAX && lists.some((l) => i < l.length); i++) for (const l of lists) if (l[i]) out.push(l[i]);
  return out.slice(0, MAX);
}

function itemHtml(n, copy, mixed) {
  const tab = copy ? ' tabindex="-1"' : '';
  const from = sourceOf(n.from);
  const inner = `${mixed && !n.plain && !n.img ? `<span class="tkr-from" title="${esc(from.label)}">${icon(from.icon)}</span>` : ''}${
    n.tag ? `<span class="tkr-tag">${esc(n.tag)}</span>` : ''
  }${n.color ? `<span class="tkr-dot" style="--c: ${n.color}"></span>` : ''
  }${n.img ? `<img class="tkr-img" src="${esc(safeUrl(n.img))}" alt="" width="20" height="20" loading="lazy" referrerpolicy="no-referrer">` : ''
  }<span class="tkr-title">${esc(n.title)}</span>${n.meta ? `<span class="tkr-meta${n.tone ? ` ${n.tone}` : ''}">${esc(n.meta)}</span>` : ''}${
    n.spark ? `<span class="tkr-spark${n.tone ? ` ${n.tone}` : ''}">${sparkline(n.spark)}</span>` : ''
  }`;
  if (n.event) return `<button type="button" class="tkr-item" data-event="${esc(n.event)}"${tab}>${inner}</button>`;
  if (n.href) return `<a class="tkr-item" href="${esc(safeUrl(n.href))}"${n.newTab ? ' target="_blank" rel="noopener"' : ''}${tab}>${inner}</a>`;
  return `<span class="tkr-item">${inner}</span>`;
}

// While the ticker is up, the weather alert's chip sits at its right end, so the chip doesn't
// make the top band taller; without a ticker it stays above the conditions.
function dockAlert(box) {
  const chip = $('#nw-alert');
  if (!chip) return;
  if (box.hidden) {
    if (chip.parentElement === box) $('.now-weather').prepend(chip);
  } else if (chip.parentElement !== box) box.append(chip);
}

function paint() {
  if (!settings || !wired) return;
  const now = new Date();
  const cards = shared(settings, now);
  const extras = liveExtras(settings, now).map(extraKey);
  const keys = [...cards, ...extras];
  const items = list(keys);
  // Extras with nothing to show (no game on yet) leave the ticker hidden; cards keep it up.
  const box = $('#ticker');
  const hide = !cards.length && !items.length;
  if (box.hidden !== hide) box.hidden = hide;
  dockAlert(box);
  const strip = $('#ticker-strip');
  // Two copies, so the strip can wrap around without a gap; the second is out of the tab order.
  const run = (copy) => items.map((n) => itemHtml(n, copy, keys.length > 1)).join('');
  const html = items.length
    ? `<div class="tkr-run">${run(false)}</div><div class="tkr-run" aria-hidden="true">${run(true)}</div>`
    : `<span class="tkr-quiet">${keys.some((k) => sources.has(k)) ? 'Nothing new right now.' : 'Loading…'}</span>`;
  if (html === painted) return;
  painted = html;
  strip.innerHTML = html;
  // Carry on from about where it was, rather than jumping back to the start.
  const half = strip.firstElementChild?.offsetWidth || 0;
  pos = half ? pos % half : 0;
  strip.scrollLeft = pos;
}

let wired = false;

export function initTicker(S) {
  settings = S;
  const box = $('#ticker');
  box.hidden = true;
  if (!everShared(S)) return;
  wired = true;
  const speed = TICKER_SPEEDS[opts(S).speed] || TICKER_SPEEDS.normal;
  const strip = $('#ticker-strip');
  const hold = (on) => () => (held = on || box.matches(':hover, :focus-within'));
  box.addEventListener('pointerenter', hold(true));
  box.addEventListener('pointerleave', hold(false));
  box.addEventListener('focusin', hold(true));
  box.addEventListener('focusout', () => setTimeout(hold(false)));
  // A wheel that turns up and down scrolls the strip sideways.
  strip.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      e.preventDefault();
      strip.scrollLeft += e.deltaY;
    },
    { passive: false },
  );
  // A picture that won't load (album art, a coin's logo) leaves its item without one.
  strip.addEventListener('error', (e) => e.target.matches?.('.tkr-img') && e.target.remove(), true);
  // Scrolled by hand: carry on from there, wrapping round past the first copy.
  strip.addEventListener('scroll', () => {
    const half = strip.firstElementChild?.offsetWidth || 0;
    if (half && strip.scrollLeft >= half) strip.scrollLeft -= half;
    if (Math.abs(strip.scrollLeft - pos) > 2) pos = strip.scrollLeft;
  });
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  let last = 0;
  const step = (t) => {
    const dt = Math.min(0.1, (t - (last || t)) / 1000);
    last = t;
    // Items that all fit hold still, once, clear of the fade at the start.
    const half = strip.firstElementChild?.offsetWidth || 0;
    const fits = half + 2 * FADE <= strip.clientWidth;
    if (strip.classList.contains('fits') !== fits) {
      strip.classList.toggle('fits', fits);
      pos = 0;
      strip.scrollLeft = 0;
    }
    if (!held && !still.matches && !fits) {
      pos += speed * dt;
      if (pos >= half) pos -= half;
      strip.scrollLeft = pos;
    }
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
  paint();
  // Cards and extras come and go with their days and hours.
  setInterval(paint, 30e3);
}
