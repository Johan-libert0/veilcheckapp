import { reportNote } from './report-note.js';
import { counted } from './count.js';
import { isName, toAddress, whyNot } from './names.js';
import { createReveal } from './reveal.js';
const $ = (id) => document.getElementById(id);
const SAMPLE = '0x4b431ec432cc11ebd4e460d8ec12057f07b2fff6'; // the largest wallet in src/large-wallets.json
const isLocal = /^(localhost|127\.|\[)/.test(location.hostname);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const reveal = createReveal($('reveal'));
let current = null;
let features = { ai: false };
fetch('/api/config').then((r) => r.json()).then((f) => { features = f; showChecked(f.checks); if (current) showExtras(current); }).catch(() => {});

// Real finished checks only. Left out while the number is too small to tell anyone anything.
function showChecked({ total, since }) {
  if (total < 100) return;
  const day = new Date(`${since}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  $('checked').textContent = `${total.toLocaleString('en-US')} wallet and token checks finished since ${day}.`;
  $('checked').hidden = false;
}

const COPY = {
  seen: {
    title: 'Your key is already public',
    meaning: 'This wallet has signed on-chain, which makes its public key permanently public. Every wallet in use ends up this way, and no publicly known computer is able to exploit it today.',
    advice: [
      'Keep using it as normal for everyday spending.',
      'If you have savings you won’t move for years, think about a new address that has never sent anything. Try it with a small amount first.',
      'Look out for news of post-quantum upgrades from your wallet or network.',
      'Don’t listen to anyone who tells you to “migrate” urgently or wants your seed phrase.',
    ],
  },
  unseen: {
    title: 'Your key hasn’t been seen',
    meaning: 'On the networks we check, we couldn’t find any transaction sent from this address. Only its scrambled fingerprint is public.',
    advice: [
      'You can safely receive. Incoming transfers never reveal your key.',
      'The first time you send, on any network, your key will be revealed.',
      'Signing a message in an app can also reveal it, and that’s something we can’t see.',
    ],
  },
  contract: {
    title: 'This address is a smart contract',
    meaning: 'There’s code at this address, and no public key of its own. How safe it is comes down to that code and the wallets in control of it.',
    advice: ['For a smart wallet or multisig, check the address of each owner instead.'],
  },
};

/* ---- Progress: each network is marked when its own answer arrives ---- */
const steps = [...$('steps').children];
const setStep = (id, state) => (steps.find((li) => li.dataset.network === id).dataset.state = state);

function showProgress(text) {
  const answered = steps.filter((li) => li.dataset.state === 'done' || li.dataset.state === 'failed').length;
  $('bar').style.setProperty('--done', `${(answered / steps.length) * 100}%`);
  $('progress-text').textContent = text ?? `${answered} out of ${steps.length} networks checked`;
}

function resetProgress(state, text) {
  for (const li of steps) li.dataset.state = state;
  showProgress(text);
}

/* ---- The loader always shows the real state of the request: working, done or error ---- */
const setLookup = (status) => document.dispatchEvent(new CustomEvent('lookup', { detail: status }));

function clearDetails() {
  if (!current) return;
  current = null;
  stopCount();
  hideCard();
  $('result').hidden = true;
}

function startLookup(address) {
  clearDetails();
  $('submit').disabled = true;
  $('submit-label').textContent = 'Checking…';
  resetProgress('checking', 'Contacting six networks…');
  $('lookup-address').textContent = address;
  $('lookup').hidden = false;
  setLookup('working');
}

// Reads the check line by line: one line per network, then the result.
async function liveCheck(address) {
  const res = await fetch(`/api/check/live?address=${address}`, { signal: AbortSignal.timeout(45_000) });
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
class Refused extends Error {}

/* ---- The score counts up from 0 to the real result, then the card appears ---- */
const stillPage = matchMedia('(prefers-reduced-motion: reduce)');
let stopCount = () => {};

const nextFrames = () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done))));

function countTo(score, ready, done) {
  stopCount();
  const el = $('r-score');
  el.style.minWidth = '';
  el.textContent = score;
  el.style.minWidth = `${el.getBoundingClientRect().width}px`; // room for the final number, so the "/ 100" beside it never moves
  let cancelled = false;
  if (stillPage.matches || score === 0) {
    stopCount = () => (cancelled = true);
    ready.then(() => cancelled || done());
    return;
  }
  el.textContent = 0;
  const length = 700 + score * 9; // higher scores take a little longer
  let frame = 0;
  let last;
  let elapsed = 0;
  const step = (now) => {
    elapsed += Math.min(now - (last ?? now), 34); // after a stall, carry on from the same number instead of jumping
    last = now;
    const t = Math.min(elapsed / length, 1);
    el.textContent = Math.round(score * (1 - (1 - t) ** 2.2)); // slows as it arrives
    if (t < 1) frame = requestAnimationFrame(step);
    else done();
  };
  // Waits until the score is on screen, so nobody misses it.
  const seen = new IntersectionObserver((entries) => {
    if (!entries.at(-1).isIntersecting) return;
    seen.disconnect();
    ready.then(() => cancelled || (frame = requestAnimationFrame(step)));
  });
  seen.observe(el);
  stopCount = () => {
    cancelled = true;
    seen.disconnect();
    cancelAnimationFrame(frame);
  };
}

/* ---- The card falls from above the screen, bounces a little and settles at a slant ---- */
const SLANT = -2.5; // degrees, the same as --slant in styles.css
let hideCard = () => {};

function dropCard() {
  const box = $('r-card');
  const card = $('open-card');
  let fall;
  // Waits until there's room on screen to see it land.
  const inView = new IntersectionObserver((entries) => {
    if (!entries.at(-1).isIntersecting) return;
    inView.disconnect();
    box.classList.add('ready');
    box.inert = false;
    if (stillPage.matches) return;
    const above = -(box.getBoundingClientRect().top + card.offsetHeight + 60); // fully out of sight
    const at = (y, turn, offset, easing) => ({ transform: `translateY(${y}px) rotate(${turn}deg)`, offset, easing });
    const [falling, rising] = ['cubic-bezier(.5,0,.9,.55)', 'cubic-bezier(.2,.55,.5,1)']; // speeds up going down, slows going up
    fall = card.animate(
      [
        at(above, 3, 0, falling),
        at(0, SLANT - 0.9, 0.54, rising),
        at(-16, SLANT + 0.7, 0.68, falling),
        at(0, SLANT - 0.3, 0.82, rising),
        at(-4, SLANT + 0.15, 0.91, falling),
        at(0, SLANT, 1),
      ],
      { duration: 1250 },
    );
  }, { threshold: 0.5 });
  inView.observe(box);
  hideCard = () => {
    inView.disconnect();
    fall?.cancel();
    box.classList.remove('ready');
    box.inert = true;
    $('card-view').close();
  };
}

// Opening the card shows a straight copy: the same picture that Save image downloads.
$('open-card').addEventListener('click', () => {
  $('card').toBlob((blob) => {
    const image = $('card-image');
    URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(blob);
    image.alt = $('open-card').dataset.about;
    $('card-view').showModal();
  });
});
$('card-view').addEventListener('click', (e) => {
  if (e.target === $('card-view')) $('card-view').close(); // a click outside the picture
});

function showScore(r) {
  $('r-outcome').hidden = r.score === null;
  if (r.score === null) return;
  $('r-score-text').textContent = `Quantum exposure score: ${r.score} out of 100`;
  $('r-score-why').textContent = scoreReason(r);
  hideCard();
  const drawn = drawCard(r).catch((err) => console.error(err)).then(nextFrames); // drawn first, so the count runs smoothly
  countTo(r.score, drawn, () => {
    counted($('r-score'));
    if (current === r) dropCard();
  });
}

function scoreReason(r) {
  if (r.status === 'unseen') return 'This is our lowest score, since there are sightings we have no way to check.';
  const usd = `$${r.usd.toLocaleString('en-US')}`;
  const value = r.valuePoints ? `We added ${r.valuePoints} for the roughly ${usd} behind it.` : r.valuePartial ? '' : 'We found less than $1 behind it, so nothing was added.';
  return `A seen key scores 60. ${value}`;
}

function cell(tag, text, className) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (className) el.className = className;
  return el;
}

function holdings(c) {
  const td = document.createElement('td');
  const items = [{ symbol: 'ETH', amount: c.eth }, ...c.tokens];
  td.append(...items.map((t) => cell('span', `${t.amount} ${t.symbol}`)));
  return td;
}

function chainRow(c) {
  const tr = document.createElement('tr');
  const name = cell('th', c.name);
  name.scope = 'row';
  tr.append(name);
  if (!c.ok) {
    tr.append(cell('td', '–'), cell('td', '–'), cell('td', 'No answer'));
    return tr;
  }
  const key = c.kind === 'contract' ? ['Contract'] : c.seen ? ['Yes', 'is-seen'] : ['No'];
  tr.append(cell('td', c.kind === 'contract' ? '–' : c.sent.toLocaleString('en-US')), holdings(c), cell('td', ...key));
  return tr;
}

function render(r) {
  current = r;
  const copy = COPY[r.status];
  $('result').dataset.status = r.status;
  $('r-address').textContent = r.address;
  $('verdict').textContent = copy.title;
  $('r-meaning').textContent = copy.meaning;
  $('r-advice').replaceChildren(...copy.advice.map((t) => cell('li', t)));
  if (r.status === 'seen') {
    const link = cell('a', 'Move to safety');
    link.href = `/move#${r.address}`;
    const line = cell('li', 'Ready to move savings? Our guide goes one step at a time: ');
    line.append(link, '.');
    $('r-advice').append(line);
  }
  if (r.status === 'contract') {
    const link = cell('a', 'Token Quantum Check');
    link.href = `/token#check=${r.address}`;
    const line = cell('li', 'Is it a token? Find out who controls it with the');
    line.append(link, '.');
    $('r-advice').append(line);
  }
  const missing = r.chains.filter((c) => !c.ok).map((c) => c.name).join(', ');
  $('r-partial').hidden = !(r.partial || (r.status === 'seen' && r.valuePartial));
  $('r-partial').textContent = `${missing ? `${missing} didn’t answer.` : 'We couldn’t read some of the balances or prices.'}${r.status === 'seen' && r.score < 100 ? ' The true score could be higher.' : ''}`;
  $('r-chains').replaceChildren(...r.chains.map(chainRow));

  if (r.score !== null) {
    const text = r.status === 'seen'
      ? `My wallet's public key has already been revealed. Quantum exposure score: ${r.score}/100. What about yours?`
      : `My wallet's public key hasn't been seen yet. Quantum exposure score: ${r.score}/100. What about yours?`;
    const url = isLocal ? '' : `&url=${encodeURIComponent(location.origin + (r.share ?? ''))}`;
    $('share').href = `https://x.com/intent/post?text=${encodeURIComponent(text)}${url}`;
  }

  showExtras(r);
  reveal.show({ seen: 'open', unseen: 'closed' }[r.status]);
  $('result').hidden = false;
  $('result').focus({ preventScroll: true });
  $('lookup').scrollIntoView({ block: 'start' }); // the finished loader, with the details under it
  showScore(r);
}

function showExtras(r) {
  $('r-msg').textContent = '';
  $('ai').hidden = !features.ai;
  $('ai-answer').textContent = '';
  $('question').value = '';
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

const OFFLINE = 'The server couldn’t be reached. Check that you’re online, then try again.';

$('report').addEventListener('click', async () => {
  const { address } = current;
  $('r-msg').textContent = '';
  $('report').disabled = true;
  $('report').textContent = 'Signing…';
  try {
    const res = await fetch(`/api/report?address=${address}`);
    const body = await res.json();
    if (res.ok) {
      download(new Blob([JSON.stringify(body, null, 2)], { type: 'application/json' }), `veilcheck-report-${address.slice(2, 8)}.json`);
      reportNote($('r-msg'), body);
    } else $('r-msg').textContent = body.error;
  } catch {
    $('r-msg').textContent = OFFLINE;
  } finally {
    $('report').disabled = false;
    $('report').textContent = 'Signed report';
  }
});

$('ai').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('ask').disabled) return;
  const asked = current;
  $('ask').disabled = true;
  $('ai-answer').textContent = 'Thinking…';
  let text;
  try {
    const res = await fetch('/api/explain', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ address: asked.address, question: $('question').value.trim() }),
    });
    const body = await res.json();
    text = res.ok ? body.text : body.error;
  } catch {
    text = OFFLINE;
  }
  if (current === asked) $('ai-answer').textContent = text;
  $('ask').disabled = false;
});

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  let address = $('address').value.trim();
  $('form-msg').textContent = '';
  if (isName(address)) {
    $('submit').disabled = true;
    $('submit-label').textContent = 'Looking up…';
    try {
      address = await toAddress(address);
    } catch (err) {
      $('form-msg').textContent = whyNot(err);
      return;
    } finally {
      $('submit').disabled = false;
      $('submit-label').textContent = 'Check wallet';
    }
    $('address').value = address; // so it's clear which wallet is being checked
  }
  if (/^(bc1[a-z0-9]{8,87}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/i.test(address)) return location.assign(`/bitcoin#${address}`); // it has its own check
  if (!/^0x[0-9a-fA-F]{40}$/.test(address)) {
    $('form-msg').textContent = 'This doesn’t look like a full wallet address. It should have 42 characters and start with 0x, or be a .eth name.';
    $('address').focus();
    return;
  }
  startLookup(address);
  try {
    const result = await liveCheck(address);
    if (result.status === 'unknown') {
      const missing = result.chains.filter((c) => !c.ok).map((c) => c.name).join(' and ');
      throw new Refused(`${missing} didn’t answer, and we only call a key unseen once every network has been checked. Give it a moment, then try again.`);
    }
    // A recent check comes straight from memory, so mark every network from the result itself.
    for (const c of result.chains) setStep(c.id, c.ok ? 'done' : 'failed');
    showProgress('See your details below.');
    setLookup('done');
    render(result);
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
    $('submit-label').textContent = 'Check wallet';
  }
});

$('sample').addEventListener('click', () => {
  if ($('submit').disabled) return;
  $('address').value = SAMPLE;
  $('form').requestSubmit();
});

/* ---- A connected wallet fills in its own address ---- */
let filled = '';
function fillWallet() {
  const address = document.documentElement.dataset.wallet ?? '';
  if (!$('submit').disabled && (!$('address').value || $('address').value === filled)) $('address').value = filled = address;
}
function checkWallet() {
  if ($('submit').disabled || !document.documentElement.dataset.wallet) return;
  $('address').value = filled = document.documentElement.dataset.wallet;
  $('form').scrollIntoView({ block: 'center' });
  $('form').requestSubmit();
}
// A wallet chosen on the Exposure Index page: /#wallet=0x…
const chosen = /^#wallet=(0x[0-9a-fA-F]{40})$/.exec(location.hash)?.[1];
if (chosen) {
  $('address').value = chosen;
  $('form').requestSubmit();
}

let checkOnArrival = location.hash === '#check'; // sent here by "Check this wallet" on another page
document.addEventListener('check-wallet', checkWallet);
function onWallet() {
  fillWallet();
  if (checkOnArrival && document.documentElement.dataset.wallet) {
    checkOnArrival = false;
    checkWallet();
  }
}
document.addEventListener('wallet', onWallet);
onWallet();

$('again').addEventListener('click', () => {
  $('address').value = '';
  clearDetails();
  $('lookup').hidden = true;
  $('form-msg').textContent = '';
  resetProgress('', 'We check all six networks at once');
  $('wallet-check').scrollIntoView();
  $('address').focus({ preventScroll: true });
});

// The result card: shown on the page, and saved exactly as it looks there.
const logo = new Image();
logo.src = '/logo.svg';

async function drawCard(r) {
  await Promise.all([
    document.fonts.load('400 28px "IBM Plex Mono"'),
    document.fonts.load('500 90px "IBM Plex Mono"'),
    logo.decode().catch(() => {}),
  ]);
  if (current !== r) return; // another check has started
  const c = $('card');
  const x = c.getContext('2d');
  const seen = r.status === 'seen';
  const accent = seen ? '#eb9279' : '#fff';
  const [text, soft, dim, line] = ['#fff', '#fff', '#fff', '#ffffff40'];
  const write = (words, left, top, font, color, spacing = 0, align = 'left') => {
    x.font = font;
    x.fillStyle = color;
    x.letterSpacing = `${spacing}px`;
    x.textAlign = align;
    x.fillText(words, left, top);
  };
  const bar = (left, top, width, height, color) => {
    x.fillStyle = color;
    x.beginPath();
    x.roundRect(left, top, width, height, height / 2);
    x.fill();
  };

  x.fillStyle = '#22211e';
  x.fillRect(0, 0, 1200, 675);

  if (logo.naturalWidth) x.drawImage(logo, 60, 46, 60, 60);
  write('VeilCheck', 136, 90, '500 40px "IBM Plex Mono"', text, -1);
  write('Wallet report', 1140, 89, '400 28px "IBM Plex Mono"', soft, 0, 'right');
  bar(60, 136, 1080, 2, line);

  write('Quantum exposure score', 60, 206, '400 28px "IBM Plex Mono"', soft);
  write(String(r.score), 52, 372, '500 160px "IBM Plex Mono"', accent, -3);
  write('/ 100', 52 + x.measureText(String(r.score)).width + 18, 372, '400 44px "IBM Plex Mono"', dim);

  write(seen ? 'Key seen' : 'Key unseen', 640, 244, '500 72px "IBM Plex Mono"', accent, -1);
  write(short(r.address), 640, 310, '400 32px "IBM Plex Mono"', text);
  const day = new Date(r.checkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  write(`Checked ${day}`, 640, 368, '400 28px "IBM Plex Mono"', soft);

  bar(60, 416, 1080, 12, line);
  if (r.score) bar(60, 416, Math.max(12, 10.8 * r.score), 12, accent);

  r.chains.forEach((chain, i) => {
    const state = !chain.ok ? 'No answer' : chain.kind === 'contract' ? 'Contract' : chain.seen ? 'Seen' : 'Not seen';
    const [left, top] = [60 + (i % 3) * 372, i < 3 ? 486 : 540]; // two rows of three
    write(chain.name, left, top, '400 24px "IBM Plex Mono"', soft);
    write(state, left + x.measureText(chain.name).width + 16, top, '500 24px "IBM Plex Mono"', chain.seen ? accent : text);
  });

  bar(60, 578, 1080, 2, line);
  const couldBeHigher = r.score < 100 && (r.partial || (seen && r.valuePartial));
  write(couldBeHigher ? 'Some data was missing. The true score could be higher.' : 'Covers future quantum exposure only.', 60, 630, '400 24px "IBM Plex Mono"', dim);
  if (!isLocal) write(location.host, 1140, 630, '400 24px "IBM Plex Mono"', soft, 0, 'right');

  const about = `VeilCheck result card. Wallet ${short(r.address)}: ${seen ? 'key seen' : 'key unseen'}, quantum exposure score ${r.score} out of 100, checked ${day}.`;
  $('open-card').dataset.about = about;
  $('open-card').setAttribute('aria-label', `View a larger copy. ${about}`);
}

$('save').addEventListener('click', () => {
  if (!current) return;
  const { address } = current;
  $('card').toBlob((blob) => download(blob, `veilcheck-${address.slice(2, 8)}.png`));
});
