// The Token Quantum Check page.
import { changeList } from './changes.js';
import { controlMap } from './control-map.js';
import { createReveal } from './reveal.js';
import { trend } from './trend.js';
import { reportNote } from './report-note.js';
import { RESULTS } from './token-results.js'; // shared with the project scores
const $ = (id) => document.getElementById(id);
const isLocal = /^(localhost|127\.|\[)/.test(location.hostname);
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const reveal = createReveal($('reveal'));
let current = null;

const KEY = { seen: 'Key seen', unseen: 'Key unseen', contract: 'No key of its own', none: 'Nobody’s key', unknown: 'Unfinished' };

function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

/* ---- Progress, the same as the wallet check ---- */
const steps = [...$('steps').children];
const setLookup = (status) => document.dispatchEvent(new CustomEvent('lookup', { detail: status }));
const setStep = (id, state) => (steps.find((li) => li.dataset.network === id).dataset.state = state);
function showProgress(text) {
  const done = steps.filter((li) => ['done', 'failed'].includes(li.dataset.state)).length;
  $('bar').style.setProperty('--done', `${(done / steps.length) * 100}%`);
  $('progress-text').textContent = text ?? `${done} out of ${steps.length} networks checked`;
}
function resetProgress(state, text) {
  for (const li of steps) li.dataset.state = state;
  showProgress(text);
}

class Refused extends Error {}
async function liveCheck(address) {
  const res = await fetch(`/api/token/live?address=${address}`, { signal: AbortSignal.timeout(90_000) });
  if (!res.ok) throw new Refused((await res.json()).error);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error('The check stopped early.');
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const data of lines.map((l) => JSON.parse(l))) {
      if (data.error) throw new Refused(data.error);
      if (data.result) return data.result;
      setStep(data.network, data.ok ? 'done' : 'failed');
      showProgress();
    }
  }
}

/* ---- The result ---- */
const title = ({ token }) => token.symbol || token.name || 'Unnamed token';

function keyText(h) {
  if (h.kind !== 'shared') return KEY[h.status];
  const state = h.status === 'seen' ? 'Enough keys seen' : h.status === 'unseen' ? 'Not enough keys seen' : 'Unfinished';
  return `${h.status === 'contract' ? 'Can’t tell' : state}: ${h.seen} of ${h.total} signers seen, ${h.needed} needed`;
}

function holderRow(h) {
  const tr = el('tr');
  const power = el('th', h.powers.join(', '));
  power.scope = 'row';
  const who = el('td');
  const kind = { wallet: 'Wallet', shared: 'Shared wallet', contract: 'Contract', nobody: 'Nobody' }[h.kind];
  who.append(el('span', kind));
  if (h.kind === 'wallet') {
    const link = el('a', short(h.address), 'addr');
    link.href = `/app#wallet=${h.address}`;
    link.title = h.address;
    link.setAttribute('aria-label', `Check wallet ${short(h.address)}`);
    who.append(link);
  } else {
    const address = el('span', short(h.address), 'addr');
    address.title = h.address;
    who.append(address);
  }
  if (h.through.length) who.append(el('span', h.through.length === 1 ? 'through 1 contract' : `through ${h.through.length} contracts`, 'dim'));
  const key = el('td', keyText(h), h.status === 'seen' ? 'is-seen' : '');
  if (h.seenOn?.length) key.append(el('span', `on ${h.seenOn.join(', ')}`, 'dim'));
  tr.append(power, who, key);
  return tr;
}

function networkCard(n) {
  const [label, tone, heading, meaning] = RESULTS[n.status];
  const box = el('article', '', 'token-box');
  box.dataset.tone = tone;
  const name = el('p', '', 'token-name');
  name.append(el('strong', title(n)));
  if (n.token.name && n.token.name !== n.token.symbol) name.append(` ${n.token.name}`);
  name.append(el('span', `on ${n.name}`, 'dim'));
  box.append(name, el('p', label, 'state'), el('h2', heading), el('p', meaning, 'soft'));
  if (n.score !== null && n.score !== undefined) box.append(el('p', `Exposure score: ${n.score} out of 100. Lower is better.`, 'soft'));
  const atRisk = [...new Set(n.holders.filter((h) => h.status === 'seen').flatMap((h) => h.powers))];
  if (atRisk.length) box.append(el('p', `A seen key has these powers: ${atRisk.join(', ')}.`, 'soft'));

  const map = controlMap(n, title(n));
  if (map) box.append(map);

  if (n.holders.length) {
    const table = el('table');
    const head = el('tr');
    head.append(...['Power', 'Held by', 'Key'].map((t) => Object.assign(el('th', t), { scope: 'col' })));
    const top = el('thead');
    top.append(head);
    const body = el('tbody');
    body.append(...n.holders.map(holderRow));
    table.append(top, body);
    box.append(table);
  }
  const notes = [
    n.partial && n.status !== 'unfinished' && 'Some questions went unanswered by a network, so others may have control that isn’t shown here.',
    n.hiddenRoles && 'Powers over this token are given out by role, and it doesn’t publish everyone who has one. There could be more.',
    n.hiddenUpgrade && 'The code can be replaced, but the standard place to record who can do it is empty.',
    n.upgradeable && !n.hiddenUpgrade && 'Anyone holding that power can replace its code.',
  ].filter(Boolean);
  if (notes.length) {
    const list = el('ul', '', 'token-notes');
    list.append(...notes.map((t) => el('li', t)));
    box.append(list);
  }
  return box;
}

function render(r) {
  current = r;
  $('t-networks').replaceChildren(...r.tokens.map(networkCard));
  $('t-silent').hidden = !r.silent.length;
  $('t-silent').textContent = `${r.silent.join(' and ')} didn’t answer, so the token might be there as well.`;
  $('t-msg').textContent = '';
  const n = r.tokens[0];
  const text = `${title(n)} on ${n.name}. Token Quantum Check by VeilCheck: ${RESULTS[n.status][0].toLowerCase()}. It looks at a single future risk and isn't a safety rating.`;
  const url = isLocal ? '' : `&url=${encodeURIComponent(`${location.origin}/token/${r.address.toLowerCase()}`)}`;
  $('share').href = `https://x.com/intent/post?text=${encodeURIComponent(text)}${url}`;
  $('badge').href = `/badge#${r.address}`;
  reveal.show({ seen: 'open', maybe: 'half', unseen: 'closed', none: 'empty' }[n.status]);
  history.replaceState(null, '', `/token/${r.address.toLowerCase()}`); // a link to this token
  document.title = `${title(n)}: Token Quantum Check | VeilCheck`;
  showRecord(r.address);
  $('result').hidden = false;
  $('result').focus({ preventScroll: true });
  $('lookup').scrollIntoView({ block: 'start' });
}

// What we recorded about this project before today. Only projects on our scores page have a record.
async function showRecord(address) {
  $('record').hidden = true;
  const res = await fetch(`/api/token/history?address=${address}`, { signal: AbortSignal.timeout(15_000) }).catch(() => null);
  if (!res?.ok || current?.address !== address) return;
  const { days, changes } = await res.json();
  if ((!days.length && !changes.length) || current?.address !== address) return;
  const scored = days.filter((d) => d.score !== null).map((d) => [d.day, d.score]);
  const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  $('record-text').textContent = scored.length > 1 ? `Its exposure score since ${day(scored[0][0])}. Lower is better.` : `We’ve kept a record since ${day(days[0]?.day ?? changes.at(-1).at.slice(0, 10))}. A line appears once there are scores from two days.`;
  $('record-line').hidden = $('record-numbers').hidden = scored.length < 2;
  $('record').hidden = false;
  if (scored.length > 1) {
    $('record-line').replaceChildren(trend(scored, { width: Math.min($('record-line').clientWidth, 760), height: 190, large: true }));
    $('record-rows').replaceChildren(...scored.toReversed().map(([d, score]) => {
      const tr = el('tr');
      tr.append(Object.assign(el('th', day(d)), { scope: 'row' }), el('td', score));
      return tr;
    }));
  }
  $('record-changes').replaceChildren(...changeList(changes));
}

function clearResult() {
  current = null;
  $('record').hidden = true;
  $('result').hidden = true;
}

$('token-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  const address = $('address').value.trim();
  $('form-msg').textContent = '';
  if (!isAddress(address)) {
    $('form-msg').textContent = 'This doesn’t look like a full contract address. It should have 42 characters and start with 0x.';
    $('address').focus();
    return;
  }
  clearResult();
  $('submit').disabled = true;
  $('submit-label').textContent = 'Checking…';
  resetProgress('checking', 'Looking for the token and who’s in control…');
  $('lookup-address').textContent = address;
  $('lookup').hidden = false;
  setLookup('working');
  try {
    const r = await liveCheck(address);
    // A recent check comes straight from memory, so mark every network from the result itself.
    for (const li of steps) li.dataset.state = r.silent.includes(li.textContent) ? 'failed' : 'done';
    if (r.found === 'unfinished') throw new Refused(`We got no answer from ${r.silent.join(' and ')}, and the token wasn’t on the others. Give it a moment, then try again.`);
    if (r.found === 'contract') throw new Refused('There’s a smart contract here, but it doesn’t behave like a token. Make sure you copied the address of the token itself.');
    if (r.found === 'nothing') throw new Refused('We found no contract at that address on any network we check. For a wallet, use the wallet check instead.');
    showProgress('See the result below.');
    setLookup('done');
    render(r);
  } catch (err) {
    for (const li of steps) if (li.dataset.state === 'checking') li.dataset.state = '';
    showProgress('We couldn’t finish the check.');
    setLookup('error');
    $('form-msg').textContent =
      err instanceof Refused ? err.message
      : err.name === 'TimeoutError' ? 'That took longer than it should. Give it a moment, then try again.'
      : 'The checker couldn’t be reached. Check that you’re online, then try again.';
  } finally {
    $('submit').disabled = false;
    $('submit-label').textContent = 'Check token';
  }
});

function start(address) {
  if ($('submit').disabled) return;
  $('address').value = address;
  $('token-form').requestSubmit();
}
for (const button of document.querySelectorAll('[data-try]')) button.addEventListener('click', () => start(button.dataset.try));

// A shared link: /token/0x…, or the older /token#check=0x…
function openLink() {
  const address = /^#check=(0x[0-9a-fA-F]{40})$/.exec(location.hash)?.[1] ?? /^\/token\/(0x[0-9a-fA-F]{40})$/.exec(location.pathname)?.[1];
  if (address) start(address);
}
addEventListener('hashchange', openLink);
openLink();

$('again').addEventListener('click', () => {
  clearResult();
  history.replaceState(null, '', '/token');
  $('address').value = '';
  $('lookup').hidden = true;
  resetProgress('', 'We check all six networks at once');
  $('token-check').scrollIntoView();
  $('address').focus({ preventScroll: true });
});

/* ---- Signed report and picture ---- */
function download(blob, name) {
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

$('report').addEventListener('click', async () => {
  const { address } = current;
  $('t-msg').textContent = '';
  $('report').disabled = true;
  $('report').textContent = 'Signing…';
  try {
    const res = await fetch(`/api/token/report?address=${address}`);
    const body = await res.json();
    if (res.ok) {
      download(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }), `veilcheck-token-report-${address.slice(2, 8)}.json`);
      reportNote($('t-msg'), body);
    } else $('t-msg').textContent = body.error;
  } catch {
    $('t-msg').textContent = 'The server couldn’t be reached. Check that you’re online, then try again.';
  } finally {
    $('report').disabled = false;
    $('report').textContent = 'Signed report';
  }
});

const logo = new Image();
logo.src = '/logo.svg';

async function drawImage(r) {
  await Promise.all([document.fonts.load('400 34px "IBM Plex Mono"'), document.fonts.load('500 90px "IBM Plex Mono"'), logo.decode().catch(() => {})]);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const c = canvas.getContext('2d');
  const n = r.tokens[0]; // the most exposed network comes first
  const [label, tone] = RESULTS[n.status];
  const [text, soft, dim, line] = ['#fff', '#fff', '#fff', '#ffffff40'];
  const accent = { alarm: '#eb9279', warn: '#dcb76f', good: text, plain: text }[tone];
  // Writes one line, made smaller or cut short if it would run off the picture.
  const write = (words, left, top, size, color, { weight = 400, family = '"IBM Plex Mono"', align = 'left', room = 1080, least = size, spacing = 0 } = {}) => {
    c.fillStyle = color;
    c.textAlign = align;
    let s = size;
    const set = () => {
      c.font = `${weight} ${s}px ${family}`;
      c.letterSpacing = `${spacing}px`;
    };
    for (set(); s > least && c.measureText(words).width > room; set()) s -= 2;
    let shown = words;
    while (shown.length > 1 && c.measureText(shown).width > room) shown = `${shown.replace(/…$/, '').slice(0, -1)}…`;
    c.fillText(shown, left, top);
  };
  const rule = (top) => {
    c.fillStyle = line;
    c.fillRect(60, top, 1080, 2);
  };

  c.fillStyle = '#22211e';
  c.fillRect(0, 0, 1200, 675);
  if (logo.naturalWidth) c.drawImage(logo, 60, 46, 60, 60);
  write('VeilCheck', 136, 90, 42, text, { weight: 500, spacing: -1 });
  write('Token Quantum Check', 1140, 89, 28, soft, { align: 'right' });
  rule(136);
  write(title(n), 60, 246, 84, text, { weight: 500, family: '"IBM Plex Mono"', least: 36, spacing: -1 });
  write(`On ${n.name}`, 60, 306, 28, soft);
  write(short(r.address), 1140, 306, 28, soft, { align: 'right' });
  write(label, 60, 416, 60, accent, { weight: 500, family: '"IBM Plex Mono"', least: 32, spacing: -1 });
  // One line that says what the result is based on.
  const main = n.holders.find((h) => h.status === 'seen') ?? n.holders[0];
  const why = !main ? 'There’s no standard record of who controls it.' : main.kind === 'nobody' ? 'The owner address is one nobody has a key for.' : `${main.powers.join(', ')}. ${keyText(main)}.`;
  write(why, 60, 482, 28, soft, { least: 18 });
  const others = r.tokens.length - 1;
  const day = new Date(r.checkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  write(`Checked ${day}${others ? `. Also on ${r.tokens.slice(1).map((t) => t.name).join(' and ')}` : ''}`, 60, 532, 26, dim);
  rule(578);
  write('Covers future quantum exposure. Not a safety rating.', 60, 630, 24, dim, { room: 760 });
  if (!isLocal) write(location.host, 1140, 630, 24, soft, { align: 'right', room: 300 });
  return canvas;
}

$('save').addEventListener('click', async () => {
  const r = current;
  (await drawImage(r)).toBlob((blob) => download(blob, `veilcheck-token-${r.address.slice(2, 8)}.png`));
});
