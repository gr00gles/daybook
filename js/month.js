// The month calendar: every day of the month with its events, flippable to other months.
// Clicking a day shows that day's schedule on the Today card (calendar.js); clicking it again,
// or Back to today there, goes back to today.
import { $, esc, colorVar, startOfDay, addDays, safeUrl, fmtTime } from './util.js';
import { monthGrid, eventsBetween, ensureMonth, FIRST_DAY, tickerEvents, renderAgenda, showDay, shownDay } from './calendar.js';
import { setTicker } from './ticker.js';
import { icon } from './icons.js';
import { holidaysOn, loadHolidays, coveredBy, holidayTheme } from './sky.js';
import { openEventEditor } from './events.js';

const SHOWN_PER_DAY = 3;
const MAX_LANES = 3; // rows of multi-day bars per week
let settingsRef;
let view;
let jiggle = null; // a holiday's day just clicked: its emblem wiggles once
let firstClick = null; // the day the first click of a possible double-click was on

const sameDay = (a, b) => startOfDay(a) === startOfDay(b);

// Holidays the calendars don't already show that day.
const holidays = (d0, list) =>
  settingsRef.show.sky ? holidaysOn(d0).filter((h) => !coveredBy(h, list.filter((e) => e.allDay).map((e) => e.title))) : [];

// Events that cover more than one day (all-day ones, or timed ones a calendar day or longer)
// are drawn as bars across the days; the rest sit inside their day.
const lastDay = (e) => startOfDay(e.end - 1);
const spansDays = (e) => lastDay(e) > startOfDay(e.start) && (e.allDay || e.end >= addDays(e.start, 1));

function dayEvents(events, d0) {
  const d1 = addDays(d0, 1);
  // All-day events and anything drawn as a bar belong to every day they cover; other timed
  // events sit on the day they start.
  return events.filter((e) => (e.allDay || spansDays(e) ? e.start < d1 && e.end > d0 : e.start >= d0 && e.start < d1));
}

// Lays a week's multi-day events out in rows: each gets the first row free on all its days.
function weekBars(events, weekStart) {
  const weekEnd = addDays(weekStart, 7);
  const col = (t) => Math.round((startOfDay(t) - weekStart) / 86400e3);
  const rows = [];
  const bars = [];
  const hidden = new Array(7).fill(0);
  const list = events
    .filter((e) => spansDays(e) && e.start < weekEnd && lastDay(e) >= weekStart)
    .sort((a, b) => a.start - b.start || b.end - a.end);
  for (const e of list) {
    const c0 = Math.max(0, col(e.start));
    const c1 = Math.min(6, col(lastDay(e)));
    let lane = rows.findIndex((used) => used.slice(c0, c1 + 1).every((x) => !x));
    if (lane < 0 && rows.length < MAX_LANES) lane = rows.push(new Array(7).fill(false)) - 1;
    if (lane < 0) {
      for (let c = c0; c <= c1; c++) hidden[c]++;
      continue;
    }
    for (let c = c0; c <= c1; c++) rows[lane][c] = true;
    bars.push({ e, c0, span: c1 - c0 + 1, lane, before: startOfDay(e.start) < weekStart, after: lastDay(e) >= weekEnd });
  }
  return { bars, lanes: rows.length, hidden, rows };
}

function weekdayLabels() {
  // 1 January 2023 was a Sunday.
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(2023, 0, 1 + ((FIRST_DAY + i) % 7));
    return `<span class="mwd" aria-hidden="true">${d.toLocaleDateString(undefined, { weekday: 'short' })}</span>`;
  }).join('');
}

function cell(d0, events, now, week, c) {
  const d = new Date(d0);
  const outside = d.getMonth() !== view.m;
  const today = sameDay(d0, now);
  const past = d0 < startOfDay(now);
  const list = dayEvents(events, d0);
  const hols = holidays(d0, list);
  // Bars over this day take some of its room; the rest go to its own events, and the +N beside
  // the day's number counts what doesn't fit. A column too short for SHOWN_PER_DAY has the card
  // show two or one (layout.js sets data-per-day, styles.css hides the rest): each event says how
  // many a day must show for it to show (data-lv), and the +N its count for each (data-m1 to
  // data-m3, left out when nothing is left over).
  const singles = list.filter((e) => !spansDays(e));
  const room = (n) => Math.max(1, n - week.lanes);
  const shown = singles.slice(0, room(SHOWN_PER_DAY));
  const more = (n) => singles.length - Math.min(singles.length, room(n)) + week.hidden[c];
  const label = `${d.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}${hols.map((h) => `, ${h.name}`).join('')}: ${list.length ? `${list.length} event${list.length === 1 ? '' : 's'}` : 'nothing scheduled'}`;
  // The whole day dresses up for a holiday, even one a calendar already names.
  const festive = settingsRef.show.sky ? holidaysOn(d0).find((h) => !h.clock) : null;
  const theme = festive && holidayTheme(festive);
  const selected = shownDay() === d0;
  const cls = ['mday', outside && 'out', [0, 6].includes(d.getDay()) && 'we', today && 'today', past && 'past', selected && 'sel', festive && 'hol', festive && jiggle === d0 && 'jiggle'].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" data-day="${d0}" aria-label="${esc(label)}"${selected ? ' aria-pressed="true"' : ''}${hols.length ? ` title="${esc(hols.map((h) => h.name).join(', '))}"` : ''}${theme ? ` style="--hol: ${theme.color}" data-hol="${theme.id}" data-glyph="${esc(theme.glyph)}"` : ''}>
    <span class="mtop"><span class="mnum">${d.getDate()}</span>${more(1) > 0 ? `<span class="mmore"${[1, 2, 3].map((n) => (more(n) > 0 ? ` data-m${n}="+${more(n)}"` : '')).join('')}></span>` : ''}</span>
    ${week.lanes ? '<span class="mlanes" aria-hidden="true"></span>' : ''}
    <span class="mevs">${shown
      .map((e, i) => {
        const lv = i ? i + 1 + week.lanes : 1;
        return e.game?.us && e.game.them ? gameChip(e, lv) : `<span class="mev${e.allDay ? ' all' : ''}${e.logo ? ' logo' : ''}" data-lv="${lv}" style="--c: ${colorVar(e.color)}">${e.logo ? `<img src="${esc(safeUrl(e.logo))}" alt="" width="12" height="12" loading="lazy">` : ''}${esc(e.title)}</span>`;
      })
      .join('')}</span>
  </button>`;
}

// A game: the two teams' logos, vs or @ between them; the names are in its tooltip.
const gameChip = (e, lv) => {
  const logo = (src) => `<img src="${esc(safeUrl(src))}" alt="" width="14" height="14" loading="lazy">`;
  return `<span class="mev game" data-lv="${lv}" title="${esc(e.title)}">${logo(e.game.us)}<span class="mvs">${e.game.away ? '@' : 'vs'}</span>${logo(e.game.them)}</span>`;
};

function bar({ e, c0, span, lane, before, after }) {
  const cls = ['mbar', !e.allDay && 'timed', before && 'cont-l', after && 'cont-r'].filter(Boolean).join(' ');
  return `<span class="${cls}" style="--c: ${colorVar(e.color)}; --col: ${c0}; --span: ${span}; --lane: ${lane}" aria-hidden="true">${esc(e.title)}</span>`;
}

export function renderMonth() {
  const body = $('#month-body');
  if (!body || !view) return;
  const now = Date.now();
  const { start, end, weeks } = monthGrid(view.y, view.m);
  const ready = ensureMonth(view.y, view.m, renderMonth);
  if (settingsRef.show.sky) loadHolidays(renderMonth, new Date(start).getFullYear(), view.y, new Date(end - 1).getFullYear());
  const events = eventsBetween(start, end);
  const first = new Date(view.y, view.m, 1);
  const isThisMonth = first.getFullYear() === new Date(now).getFullYear() && first.getMonth() === new Date(now).getMonth();

  $('#month-title').textContent = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  $('#month-today').hidden = isThisMonth;
  $('#month-status').textContent = ready ? '' : 'Loading…';

  const rows = [];
  for (let w = 0; w < weeks; w++) {
    const ws = addDays(start, w * 7);
    const week = weekBars(events, ws);
    const cells = [];
    for (let c = 0; c < 7; c++) cells.push(cell(addDays(ws, c), events, now, week, c));
    rows.push(`<div class="mweek" style="--lanes: ${week.lanes}">${cells.join('')}${week.bars.map(bar).join('')}</div>`);
  }
  body.innerHTML = `<div class="mgrid" role="group" aria-label="${esc($('#month-title').textContent)}" title="Click a day to see its schedule on the Today card. Double-click to add an event."><div class="mweek mhead">${weekdayLabels()}</div>${rows.join('')}</div>`;
  // The ticker gets the two weeks after today, whichever month is on screen.
  const tomorrow = addDays(startOfDay(now), 1);
  const day = (t) => {
    const days = Math.round((startOfDay(t) - tomorrow) / 86400e3);
    return days === 0 ? 'Tomorrow' : new Date(t).toLocaleDateString(undefined, days < 6 ? { weekday: 'short' } : { month: 'short', day: 'numeric' });
  };
  setTicker('month', tickerEvents(eventsBetween(tomorrow, addDays(tomorrow, 14)).filter((e) => e.start >= tomorrow), (e) => (e.allDay ? day(e.start) : `${day(e.start)} ${fmtTime(e.start, settingsRef.clock24)}`)));
}

// Shows `d0` on the Today card (null: today) and marks it here.
function pick(d0) {
  showDay(d0);
  renderAgenda(settingsRef);
  renderMonth();
}

export function initMonth(S) {
  settingsRef = S;
  const now = new Date();
  view = { y: now.getFullYear(), m: now.getMonth() };
  $('#month-prev').innerHTML = icon('chevron-left');
  $('#month-next').innerHTML = icon('chevron-right');
  $('#card-month').addEventListener('click', (e) => {
    const b = e.target.closest('[data-month], [data-day]');
    if (!b) return;
    if (b.dataset.day) {
      const d0 = Number(b.dataset.day);
      // The second click of a double-click: keep the day picked and add an event on it. If the
      // first click flipped to the next month, the day under the pointer is a different one,
      // so use the day first clicked.
      if (e.detail === 2) {
        const day = firstClick ?? d0;
        firstClick = null;
        pick(day);
        openEventEditor({ day });
        return;
      }
      firstClick = d0;
      jiggle = d0;
      // A day from the neighboring month flips the view to that month.
      const d = new Date(d0);
      if (d.getMonth() !== view.m) view = { y: d.getFullYear(), m: d.getMonth() };
      pick(shownDay() === d0 ? null : d0);
      jiggle = null;
      $(`[data-day="${b.dataset.day}"]`)?.focus();
      return;
    }
    if (b.dataset.month === 'prev' || b.dataset.month === 'next') {
      const d = new Date(view.y, view.m + (b.dataset.month === 'next' ? 1 : -1), 1);
      view = { y: d.getFullYear(), m: d.getMonth() };
    } else if (b.dataset.month === 'today') {
      view = { y: new Date().getFullYear(), m: new Date().getMonth() };
      showDay(null);
      renderAgenda(settingsRef);
    }
    renderMonth();
  });
  // Back to today, on the Today card.
  $('#today-back').addEventListener('click', () => {
    view = { y: new Date().getFullYear(), m: new Date().getMonth() };
    pick(null);
  });
  renderMonth();
}
