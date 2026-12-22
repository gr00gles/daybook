// The jump box: Ctrl+K (⌘K) finds anything Daybook has by name and goes there. It looks through
// your events, unread mail, packages, companies, saved and most visited sites, the pages of
// Settings, and a few things to do. What it can't find goes to your search engine.
import { $, $$, esc, fmtTime, local, safeUrl, startOfDay } from './util.js';
import { icon } from './icons.js';
import { ENGINES } from './settings.js';
import { allEvents } from './calendar.js';
import { openEventDetails } from './details.js';
import { openEventEditor } from './events.js';
import { unreadMail, openMessage } from './mail.js';
import { SHOWN } from './packages.js';
import { listCompanies } from './companies-store.js';
import { loadGroups } from './sites.js';
import { openSettings, settingsPages } from './sheet.js';
import { startArranging } from './layout.js';

const MOST = 9; // rows shown at once
const DAY = 86400e3;

let settingsRef;
let refresh;
let all = []; // everything there is to find: { kind, icon, title, note, words, run or href, base }
let found = [];
let at = 0;

const fold = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').replace(/’/g, "'").toLowerCase();

function whenOf(e) {
  const days = Math.round((startOfDay(e.start) - startOfDay()) / DAY);
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : new Date(e.start).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  return e.allDay ? day : `${day}, ${fmtTime(e.start, settingsRef.clock24)}`;
}

// `base` settles ties, and is the order shown before anything is typed (0 stays out of that).
async function gather() {
  const S = settingsRef;
  const now = Date.now();
  const [groups, companies, packages, top] = await Promise.all([
    loadGroups(),
    listCompanies(),
    S.show.packages ? local.get(SHOWN) : null,
    chrome.topSites.get().catch(() => []),
  ]);
  const out = [];
  const add = (kind, glyph, list, make) => list.forEach((x, i) => out.push({ kind, icon: glyph, base: 0, ...make(x, i) }));
  if (S.show.calendar) {
    const events = allEvents().filter((e) => e.end > now && e.start < now + 60 * DAY).sort((a, b) => a.start - b.start);
    add('Event', 'clock', events, (e, i) => ({ title: e.title, note: whenOf(e), words: `${e.location || ''} ${e.calName || ''}`, run: () => openEventDetails(e), base: i < 3 ? 9 - i : 0 }));
  }
  if (S.show.mail) add('Mail', 'mail', unreadMail(), (m, i) => ({ title: m.subject, note: m.from, words: m.snippet, run: () => openMessage(m.key, m.id), base: i < 2 ? 6 - i : 0 }));
  add('Package', 'box', packages?.list || [], (d) => ({ title: d.title, note: d.label, words: `${d.from || ''} ${d.number || ''}`, href: d.href }));
  add('To do', 'edit', [
    ...(S.show.calendar ? [{ title: 'Add an event', words: 'new create calendar appointment', run: () => openEventEditor({ day: startOfDay() }), base: 4 }] : []),
    { title: 'Refresh everything', words: 'reload update', icon: 'refresh', run: refresh, base: 3 },
    { title: 'Arrange cards', words: 'layout move resize columns', icon: 'grip', run: startArranging, base: 2 },
  ], (x) => x);
  add('Site', 'link', groups.flatMap((g) => g.sites.map((s) => ({ ...s, group: g.name }))), (s) => ({ title: s.name, note: s.group, words: s.url, href: s.url }));
  add('Page', 'building', [{ title: 'Companies', href: 'companies.html' }, { title: 'All deliveries', href: 'deliveries.html', icon: 'box' }, { title: 'All NYS jobs', href: 'jobs.html' }], (x) => x);
  add('Company', 'building', companies, (c) => ({ title: c.name || 'Untitled', note: c.phone || c.category, words: `${c.website} ${c.category}`, href: `companies.html#${encodeURIComponent(c.id)}` }));
  add('Settings', 'gear', settingsPages(), (p) => ({ title: p.label, icon: p.icon, words: `settings ${p.about}`, run: () => openSettings(S, p.id) }));
  add('Often visited', 'globe', top, (s) => ({ title: s.title || s.url, note: URL.parse(s.url)?.hostname, words: s.url, href: s.url }));
  return out;
}

// How well an entry answers the words typed: every word has to be somewhere in it, and counts
// for most at the start of the title.
function score(x, words) {
  const title = fold(x.title);
  const rest = fold(`${x.note || ''} ${x.kind} ${x.words || ''}`);
  let sum = 0;
  for (const w of words) {
    const i = title.indexOf(w);
    if (i === 0) sum += 10;
    else if (i > 0) sum += /[\p{L}\p{N}]/u.test(title[i - 1]) ? 4 : 8;
    else if (rest.includes(w)) sum += 2;
    else return 0;
  }
  return sum + x.base / 100;
}

function look(text) {
  const words = fold(text).split(/\s+/).filter(Boolean);
  if (!words.length) return all.filter((x) => x.base).sort((a, b) => b.base - a.base).slice(0, MOST);
  const hits = all
    .map((x) => ({ x, n: score(x, words) }))
    .filter((h) => h.n)
    .sort((a, b) => b.n - a.n)
    .slice(0, MOST - 1)
    .map((h) => h.x);
  const picked = ENGINES[settingsRef.searchEngine];
  const engine = picked && !picked.ask ? picked : ENGINES.google;
  return [...hits, { kind: 'Search', icon: 'search', title: `Search ${engine.label} for “${text.trim()}”`, href: engine.url.replace('%s', encodeURIComponent(text.trim())) }];
}

function paint() {
  const list = $('#jump-list');
  list.innerHTML = found
    .map(
      (x, i) => `<li class="jump-row" id="jump-${i}" role="option" aria-selected="${i === at}" data-i="${i}">
      <span class="card-mark">${icon(x.icon)}</span>
      <span class="jump-text"><span class="jump-title">${esc(x.title)}</span>${x.note ? `<span class="jump-note">${esc(x.note)}</span>` : ''}</span>
      <span class="jump-kind">${esc(x.kind)}</span></li>`,
    )
    .join('');
  $('#jump-q').setAttribute('aria-activedescendant', found.length ? `jump-${at}` : '');
}

function move(to) {
  at = to;
  for (const [i, row] of $$('#jump-list .jump-row').entries()) row.setAttribute('aria-selected', String(i === at));
  $('#jump-q').setAttribute('aria-activedescendant', `jump-${at}`);
  $(`#jump-${at}`)?.scrollIntoView({ block: 'nearest' });
}

function go(x, newTab) {
  if (!x) return;
  $('#jump').close();
  if (x.run) return x.run();
  const url = /^[\w-]+\.html(#|$)/.test(x.href) ? x.href : safeUrl(x.href);
  if (newTab) window.open(url, '_blank');
  else location.href = url;
}

export async function openJump() {
  const dlg = $('#jump');
  if (document.querySelector('dialog[open]')) return;
  const input = $('#jump-q');
  input.value = '';
  all = [];
  found = [];
  at = 0;
  paint();
  dlg.showModal();
  input.focus();
  all = await gather();
  found = look(input.value);
  paint();
}

export function initJump(S, { refresh: again }) {
  settingsRef = S;
  refresh = again;
  const dlg = $('#jump');
  dlg.innerHTML = `<label class="jump-box">${icon('search')}<input id="jump-q" type="text" placeholder="Find an event, email, package, site or setting" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="jump-list" aria-label="Jump to"></label>
    <ul class="jump-list" id="jump-list" role="listbox" aria-label="Matches"></ul>
    <p class="jump-keys"><span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>Enter</kbd> open</span><span><kbd>/</kbd> search the web</span><span><kbd>,</kbd> settings</span></p>`;
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (dlg.open) dlg.close();
      else openJump();
    }
  });
  $('#jump-q').addEventListener('input', (e) => {
    found = look(e.target.value);
    at = 0;
    paint();
  });
  $('#jump-q').addEventListener('keydown', (e) => {
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && found.length) {
      e.preventDefault();
      move((at + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length);
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      go(found[at], e.ctrlKey || e.metaKey);
    }
  });
  dlg.addEventListener('pointermove', (e) => {
    const row = e.target.closest('.jump-row');
    if (row && Number(row.dataset.i) !== at) move(Number(row.dataset.i));
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) return dlg.close();
    const row = e.target.closest('.jump-row');
    if (row) go(found[Number(row.dataset.i)], e.ctrlKey || e.metaKey);
  });
}
