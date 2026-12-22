// Groups of sites you save, in Chrome sync under `siteGroups`: the editor that Settings opens.
// The jump box (jump.js) finds the sites in them.
import { $, esc, showToast } from './util.js';
import { icon, GROUP_ICONS } from './icons.js';
import { domainOf, webUrl, logoUrl } from './companies-store.js';

const KEY = 'siteGroups';

// What a new copy of Daybook starts with; edit or delete it like any other group.
const STARTER = [
  {
    id: 'g-home',
    name: 'Hardware',
    icon: 'hammer',
    sites: [
      { name: 'Lowe’s', url: 'https://www.lowes.com/' },
      { name: 'Home Depot', url: 'https://www.homedepot.com/' },
      { name: 'Tractor Supply', url: 'https://www.tractorsupply.com/' },
    ],
  },
];

export async function loadGroups() {
  const { [KEY]: groups } = await chrome.storage.sync.get(KEY);
  return Array.isArray(groups) ? groups : structuredClone(STARTER);
}
const saveGroups = (groups) => chrome.storage.sync.set({ [KEY]: groups });

const labelOf = (url) => {
  const d = domainOf(url);
  const base = d.split('.')[0] || '';
  return base.charAt(0).toUpperCase() + base.slice(1);
};

let groups = [];

const logoImg = (url) => {
  const src = logoUrl(domainOf(url));
  return src ? `<img src="${esc(src)}" alt="" width="28" height="28" referrerpolicy="no-referrer">` : `<span class="bubble-glyph">${icon('globe')}</span>`;
};

// ---- Editing a group ----------------------------------------------------------------------

let editing = null; // a copy of the group being edited
let editingNew = false;
let afterEdit = () => {};

function dialog() {
  let dlg = $('#group-dialog');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'group-dialog';
    dlg.className = 'event-dialog group-dialog';
    dlg.setAttribute('aria-labelledby', 'gd-h');
    document.body.append(dlg);
    wireDialog(dlg);
  }
  return dlg;
}

function siteRow(s, i) {
  return `<div class="gd-site" data-i="${i}">
    <span class="gd-logo">${logoImg(s.url)}</span>
    <label class="field"><span>Name</span><input type="text" data-site-field="name" value="${esc(s.name)}" placeholder="${esc(labelOf(s.url) || 'Name')}" autocomplete="off"></label>
    <label class="field"><span>Web address</span><input type="url" data-site-field="url" value="${esc(s.url)}" placeholder="lowes.com" spellcheck="false" autocomplete="off"></label>
    <button class="icon-btn" type="button" data-gd="remove-site" aria-label="Remove ${esc(s.name || 'site')}">${icon('close')}</button>
  </div>`;
}

function editorHtml() {
  const g = editing;
  return `<form class="ev-form" id="gd-form" novalidate>
    <header class="ev-form-head">
      <h2 id="gd-h">${editingNew ? 'New group' : 'Edit group'}</h2>
      <button class="icon-btn" type="button" data-gd="cancel" aria-label="Close">${icon('close')}</button>
    </header>
    <label class="field"><span>Group name</span><input id="gd-name" type="text" value="${esc(g.name)}" placeholder="Home improvement" autocomplete="off" required></label>
    <fieldset class="gd-icons">
      <legend>Icon</legend>
      ${GROUP_ICONS.map(
        (n) => `<label class="gd-icon" title="${esc(n)}"><input type="radio" name="gd-icon" value="${n}"${g.icon === n ? ' checked' : ''}><span>${icon(n)}</span></label>`,
      ).join('')}
    </fieldset>
    <div class="gd-sites" id="gd-sites">${g.sites.map(siteRow).join('')}</div>
    <button class="btn small gd-add" type="button" data-gd="add-site">${icon('plus')}Add a site</button>
    <p class="ev-error" id="gd-error" hidden></p>
    <footer class="ev-form-foot">
      ${editingNew ? '' : `<button class="btn small gd-delete" type="button" data-gd="delete">${icon('trash')}Delete group</button>`}
      <button class="btn" type="button" data-gd="cancel">Cancel</button>
      <button class="btn primary" type="submit">Save</button>
    </footer>
  </form>`;
}

// Opens the editor for a group, or for a new one with no id. `done` runs after a save.
export async function openGroupEditor(id, done) {
  if (!groups.length) groups = await loadGroups();
  const g = id && groups.find((x) => x.id === id);
  editingNew = !g;
  editing = g ? structuredClone(g) : { id: `g${Date.now().toString(36)}`, name: '', icon: 'folder', sites: [{ name: '', url: '' }] };
  afterEdit = done || (() => {});
  const dlg = dialog();
  dlg.innerHTML = editorHtml();
  dlg.showModal();
  $(editingNew ? '#gd-name' : '.gd-site:last-child [data-site-field="url"]', dlg)?.focus();
}

function wireDialog(dlg) {
  dlg.addEventListener('input', (e) => {
    const el = e.target;
    if (el.id === 'gd-name') editing.name = el.value;
    else if (el.name === 'gd-icon') editing.icon = el.value;
    else if (el.dataset.siteField) {
      const i = Number(el.closest('.gd-site').dataset.i);
      editing.sites[i][el.dataset.siteField] = el.value;
    }
  });
  dlg.addEventListener('change', (e) => {
    const el = e.target;
    if (el.name === 'gd-icon') editing.icon = el.value;
    // Show the site's logo and suggest a name once the address is in.
    if (el.dataset.siteField === 'url') {
      const row = el.closest('.gd-site');
      const s = editing.sites[Number(row.dataset.i)];
      $('.gd-logo', row).innerHTML = logoImg(webUrl(s.url));
      $('[data-site-field="name"]', row).placeholder = labelOf(webUrl(s.url)) || 'Name';
    }
  });
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg) return dlg.close();
    const b = e.target.closest('[data-gd]');
    if (!b) return;
    const what = b.dataset.gd;
    if (what === 'cancel') dlg.close();
    else if (what === 'add-site') {
      editing.sites.push({ name: '', url: '' });
      $('#gd-sites', dlg).insertAdjacentHTML('beforeend', siteRow(editing.sites.at(-1), editing.sites.length - 1));
      $('.gd-site:last-child [data-site-field="url"]', dlg).focus();
    } else if (what === 'remove-site') {
      editing.sites.splice(Number(b.closest('.gd-site').dataset.i), 1);
      $('#gd-sites', dlg).innerHTML = editing.sites.map(siteRow).join('');
    } else if (what === 'delete') {
      const before = structuredClone(groups);
      const name = editing.name || 'the group';
      groups = groups.filter((x) => x.id !== editing.id);
      await saveGroups(groups);
      dlg.close();
      afterEdit();
      showToast(`Deleted ${name}.`, async () => {
        groups = before;
        await saveGroups(groups);
        afterEdit();
      });
    }
  });
  dlg.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = $('#gd-error', dlg);
    const sites = [];
    for (const s of editing.sites) {
      if (!s.url.trim() && !s.name.trim()) continue;
      const url = webUrl(s.url);
      if (!url) {
        err.textContent = `“${s.url || s.name}” isn’t a web address. Try something like lowes.com.`;
        err.hidden = false;
        return;
      }
      sites.push({ name: s.name.trim() || labelOf(url), url });
    }
    const g = { ...editing, name: editing.name.trim() || 'Sites', sites };
    const i = groups.findIndex((x) => x.id === g.id);
    if (i >= 0) groups[i] = g;
    else groups.push(g);
    try {
      await saveGroups(groups);
    } catch (error) {
      err.textContent = `Couldn’t save: ${error.message}`;
      err.hidden = false;
      return;
    }
    dlg.close();
    afterEdit();
  });
}


export const groupList = async () => (groups.length ? groups : (groups = await loadGroups()));
