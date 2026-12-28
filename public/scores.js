// Project scores: one row for each token and app, least exposed first, with the latest result of its check.
import { RESULTS } from './token-results.js';
import { trend } from './trend.js';
const $ = (id) => document.getElementById(id);

function el(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
const date = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

function link(text, href, label) {
  const a = el('a', text);
  a.href = href;
  a.setAttribute('aria-label', label);
  if (href.startsWith('https:')) Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' });
  return a;
}

function row({ address, symbol, name, status, score = null, powers = [], checkedAt, days = [], week = null, added }, isApp) {
  const tr = el('tr');
  const project = el('th', symbol);
  project.scope = 'row';
  if (name !== symbol) project.append(el('span', name));
  if (added) project.append(el('span', `Added ${date(added)}`));
  const [label, tone] = status ? RESULTS[status] : ['Not checked yet', 'plain'];
  const points = el('td', score ?? '–');
  if (score === null) points.setAttribute('aria-label', 'No score');
  points.className = 'points-cell';
  points.dataset.tone = tone;
  const control = el('td', label);
  control.dataset.tone = tone;
  if (powers.length) control.append(el('span', `A seen key has power: ${powers.join(', ').toLowerCase()}`));
  if (checkedAt) control.append(el('span', `Checked ${date(checkedAt)}`));
  const line = el('td', days.length > 1 ? '' : '–');
  line.className = 'trend-cell';
  if (days.length > 1) line.append(trend(days, { width: 96, height: 28 }), el('span', week ? `${week > 0 ? '+' : ''}${week} this week` : 'Same this week'));
  else line.setAttribute('aria-label', 'Not enough days yet');
  const more = el('td');
  more.append(
    isApp ? link('Contract', `https://robinhoodchain.blockscout.com/address/${address}`, `See the ${symbol} contract on Robinhood Chain’s explorer`) : link('Open page', `/token/${address}`, `Open the page for ${symbol}`),
    link('Badge', `/badge#${address}`, `Badge for ${symbol}`),
  );
  tr.append(project, points, line, control, more);
  return tr;
}

// Least exposed first. Projects without a score go last, in their own order.
const ranked = (list) => [...list].sort((a, b) => (a.score ?? 101) - (b.score ?? 101));

async function load() {
  let data;
  try {
    const res = await fetch('/api/scores', { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    data = await res.json();
  } catch {
    $('summary').textContent = 'The scores didn’t load. We’ll try again in a moment…';
    setTimeout(load, 10_000);
    return;
  }
  const all = [...data.tokens, ...data.apps];
  const done = all.filter((t) => t.status);
  const seen = done.filter((t) => t.status === 'seen').length;
  const left = all.length - done.length;
  $('summary').textContent = done.length
    ? `Of the ${done.length} projects checked so far, ${seen} ${seen === 1 ? 'has' : 'have'} a controlling key that’s already public.${left ? ` ${left} left to check.` : ''}`
    : 'We’re running the first checks now, and the results will show up here on their own.';
  // The scores that moved most in a week, up or down.
  const moved = done.filter((t) => t.week).sort((a, b) => Math.abs(b.week) - Math.abs(a.week)).slice(0, 5);
  $('week').hidden = !done.some((t) => (t.days?.length ?? 0) > 1);
  $('week-text').textContent = moved.length ? 'A higher score means more exposed.' : 'No score has changed in the last seven days.';
  $('week-list').replaceChildren(...moved.map((t) => {
    const li = el('li');
    li.append(el('strong', t.symbol), el('span', `${t.score - t.week} to ${t.score}`), el('span', `${t.week > 0 ? '+' : ''}${t.week}`));
    li.lastChild.dataset.tone = t.week > 0 ? 'alarm' : 'good';
    return li;
  }));
  for (const id of ['tokens', 'apps']) {
    $(id).tBodies[0].replaceChildren(...ranked(data[id]).map((t) => row(t, id === 'apps')));
    $(id).hidden = false;
  }
  if (left) setTimeout(load, 10_000);
}
load();
