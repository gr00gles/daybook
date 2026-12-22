// The Notes card: a pad that saves as you type, in Chrome sync. A line that starts with a box is
// on a checklist: the button (or Ctrl/⌘+Enter) puts a box on the line you're on, and clicking the
// box ticks it. The boxes are ordinary characters, so notes stay plain text.
import { $, showToast } from './util.js';
import { icon } from './icons.js';
import { setTicker } from './ticker.js';

const TODO = '☐ ';
const DONE = '☑ ';
const isBox = (line) => line.startsWith(TODO) || line.startsWith(DONE);

export async function initNotes() {
  const ta = $('#notes');
  const { notes = '' } = await chrome.storage.sync.get('notes');
  ta.value = notes;
  $('#notes-check').innerHTML = `${icon('check')}Checklist`;
  let timer;

  // The ticker gets each line; the count and Clear done follow the boxes.
  const paint = () => {
    const lines = ta.value.split('\n').map((l) => l.trim()).filter(Boolean);
    const boxes = lines.filter(isBox);
    const done = boxes.filter((l) => l.startsWith(DONE)).length;
    $('#notes-count').textContent = boxes.length ? `${done} of ${boxes.length} done` : '';
    $('#notes-clear').hidden = !done;
    setTicker('notes', lines.filter((l) => !l.startsWith(DONE)).map((l) => ({ tag: isBox(l) ? 'To do' : 'Note', title: l.replace(TODO, '').slice(0, 160) })));
  };
  const changed = () => {
    clearTimeout(timer);
    $('#notes-state').textContent = '';
    paint();
    timer = setTimeout(async () => {
      try {
        await chrome.storage.sync.set({ notes: ta.value });
        $('#notes-state').textContent = 'saved';
      } catch (err) {
        $('#notes-state').textContent = `not saved: ${err.message || err}`;
      }
    }, 500);
  };
  // Replaces part of the text the way typing would, so Ctrl+Z takes it back.
  const replace = (from, to, text) => {
    ta.focus();
    ta.setSelectionRange(from, to);
    document.execCommand(text ? 'insertText' : 'delete', false, text);
  };
  const lineAt = (pos) => {
    const start = ta.value.lastIndexOf('\n', pos - 1) + 1;
    const end = ta.value.indexOf('\n', pos);
    return { start, text: ta.value.slice(start, end < 0 ? undefined : end) };
  };
  // A box on the line with the cursor, or off again.
  const toggleBox = () => {
    const at = ta.selectionStart;
    const { start, text } = lineAt(at);
    const had = isBox(text);
    replace(start, start + (had ? TODO.length : 0), had ? '' : TODO);
    const to = Math.max(start, at + (had ? -TODO.length : TODO.length));
    ta.setSelectionRange(to, to);
  };

  ta.addEventListener('input', changed);
  ta.addEventListener('click', () => {
    if (ta.selectionStart !== ta.selectionEnd) return;
    const at = ta.selectionStart;
    const { start, text } = lineAt(at);
    if (!isBox(text) || at > start + 1) return;
    replace(start, start + TODO.length, text.startsWith(TODO) ? DONE : TODO);
  });
  ta.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || e.shiftKey || e.altKey) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      toggleBox();
      return;
    }
    // Enter carries a checklist on to the next line; on an empty item it ends the list.
    const { selectionStart: at, selectionEnd: to } = ta;
    const { start, text } = lineAt(at);
    if (at !== to || !isBox(text) || at < start + TODO.length) return;
    e.preventDefault();
    if (text.trim().length === 1) replace(start, start + text.length, '');
    else replace(at, at, `\n${TODO}`);
  });
  $('#notes-check').addEventListener('click', toggleBox);
  $('#notes-clear').addEventListener('click', () => {
    const before = ta.value;
    const put = (text) => {
      ta.value = text;
      changed();
    };
    put(before.split('\n').filter((l) => !l.startsWith(DONE)).join('\n'));
    const after = ta.value;
    showToast('Cleared what’s done.', () => ta.value === after ? put(before) : put(`${before}\n${ta.value}`));
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.notes || document.activeElement === ta) return;
    ta.value = changes.notes.newValue || '';
    paint();
  });
  paint();
}
