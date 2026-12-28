// Holder perks: sign in and vote. Runs on the Holders Rewards page once the token is live.
import { wallet } from './wallet.js';

const $ = (id) => document.getElementById(id);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const OFFLINE = 'The server couldn’t be reached. Check that you’re online, then try again.';
const { symbol, minimum } = $('access').dataset;
let state = { wallet: null, votes: [] };
let busy = false;

class Refused extends Error {}
async function ask(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Refused(data.error);
  return data;
}
const explain = (err) =>
  err instanceof Refused ? err.message
  : err?.code === 4001 ? 'You cancelled the message, so nothing was signed.'
  : err?.code === -32002 ? 'There’s already a request waiting in your wallet. Open it to finish.'
  : err?.code ? 'The message couldn’t be signed. Make sure your wallet is unlocked, then try again.'
  : OFFLINE;

function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
const when = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZoneName: 'short' });

/* ---- Signing in ---- */
function showAccess() {
  const connected = wallet();
  const me = state.wallet;
  $('sign-in').hidden = Boolean(me);
  $('sign-in').disabled = busy;
  $('sign-in').textContent = busy ? 'Waiting for your wallet…' : connected ? `Sign in with ${short(connected.address)}` : 'Connect wallet';
  $('leave').hidden = $('refresh').hidden = !me;
  let text = 'Connect the wallet where you keep your tokens.';
  if (me) text = `${short(me.address)} holds ${me.balance} ${symbol}. ${me.enough ? 'You can use your perks.' : `To use holder perks, you need ${minimum} worth or more. At the moment that’s ${me.needed} ${symbol}.`}`;
  else if (connected) text = 'Prove this wallet belongs to you by signing a free message. Doing so moves no money and approves no spending.';
  $('access-text').textContent = text;
  $('access').classList.toggle('on', Boolean(me?.enough));
}

async function load() {
  try {
    state = { wallet: null, votes: [], ...(await ask('/api/holder')) };
    $('votes-msg').textContent = '';
  } catch (err) {
    $('votes-msg').textContent = explain(err);
  }
  showAccess();
  showVotes();
}

async function signIn() {
  const connected = wallet();
  if (!connected) return $('connect').click();
  busy = true;
  $('access-msg').textContent = '';
  showAccess();
  try {
    const { id, message } = await ask('/api/holder/start', { address: connected.address });
    const bytes = [...new TextEncoder().encode(message)];
    const signature = await connected.provider.request({
      method: 'personal_sign',
      params: ['0x' + bytes.map((b) => b.toString(16).padStart(2, '0')).join(''), connected.address],
    });
    await ask('/api/holder/finish', { id, signature });
    await load();
  } catch (err) {
    $('access-msg').textContent = explain(err);
  }
  busy = false;
  showAccess();
}
$('sign-in').addEventListener('click', (e) => {
  e.stopPropagation(); // keeps the wallet box open when this button opens it
  signIn();
});
$('refresh').addEventListener('click', load);

async function leave() {
  try {
    await ask('/api/holder/leave', {});
  } catch {
    /* the sign-in ends by itself within a day */
  }
  await load();
}
$('leave').addEventListener('click', leave);

// Switching to another wallet ends the old wallet's sign-in.
document.addEventListener('wallet', ({ detail }) => {
  $('access-msg').textContent = '';
  if (detail && state.wallet && detail.toLowerCase() !== state.wallet.address) leave();
  else showAccess();
});

/* ---- A key for the public API ---- */
$('make-key').addEventListener('click', async () => {
  $('make-key').disabled = true;
  try {
    const { key, until } = await ask('/api/holder/key', {});
    $('key').textContent = key;
    $('key').hidden = false;
    $('key-msg').textContent = `Copy your key now, because we can’t show it again. It works until ${when(until)}, for as long as this wallet holds enough.`;
  } catch (err) {
    $('key-msg').textContent = explain(err);
  }
  $('make-key').disabled = false;
});

/* ---- Voting ---- */
const STATE = { open: 'Open', counting: 'Being counted', closed: 'Closed', ahead: 'Not open yet' };

function results(vote) {
  const list = el('ul', '', 'tally');
  list.append(...vote.result.options.map((o, i) => {
    const line = el('li');
    const track = el('div', '', 'track');
    const bar = el('i');
    bar.style.width = `${o.percent}%`;
    track.append(bar);
    line.append(el('span', vote.options[i]), el('strong', `${o.percent}%`), track);
    return line;
  }));
  return list;
}

function ballot(vote) {
  const allowed = Boolean(state.wallet?.enough);
  const form = el('form');
  const group = el('fieldset');
  group.disabled = !allowed;
  group.append(el('legend', 'Your choice', 'sr'));
  vote.options.forEach((option, i) => {
    const label = el('label', '', 'option');
    const input = el('input');
    Object.assign(input, { type: 'radio', name: vote.id, value: i, checked: vote.mine === i });
    label.append(input, el('span', option));
    group.append(label);
  });
  const button = el('button', vote.mine === null ? 'Vote' : 'Change my vote');
  button.disabled = !allowed;
  const message = el('p', !allowed ? 'To vote, sign in above using a wallet that holds enough.' : vote.mine === null ? '' : `Your vote is for “${vote.options[vote.mine]}”.`, 'note');
  message.setAttribute('role', 'status');
  form.append(group, button, message);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const chosen = form.querySelector('input:checked');
    if (!chosen) {
      message.textContent = 'Pick an option first.';
      return;
    }
    button.disabled = true;
    try {
      state.votes = (await ask('/api/vote', { id: vote.id, option: Number(chosen.value) })).votes;
      showVotes();
    } catch (err) {
      message.textContent = explain(err);
      button.disabled = false;
    }
  });
  return form;
}

function voteCard(vote) {
  const card = el('li');
  const people = `${vote.ballots} ${vote.ballots === 1 ? 'vote' : 'votes'}`;
  card.append(el('p', STATE[vote.state], 'state'), el('h3', vote.question));
  if (vote.details) card.append(el('p', vote.details));
  if (vote.state === 'open') card.append(ballot(vote), el('p', `${people} so far. Voting closes ${when(vote.closes)}.`, 'note'));
  else if (vote.state === 'ahead') card.append(el('p', `Voting opens ${when(vote.opens)}.`, 'note'));
  else if (vote.state === 'counting') card.append(el('p', `${people}. Come back in a few minutes to see the result here.`, 'note'));
  else {
    const { dropped, countedAt } = vote.result;
    const left = dropped ? ` ${dropped} weren’t counted, as the wallet no longer held enough tokens.` : '';
    card.append(results(vote), el('p', `${people}, counted ${when(countedAt)}.${left}`, 'note'));
  }
  return card;
}

function showVotes() {
  $('votes').replaceChildren(...state.votes.map(voteCard));
  $('no-votes').hidden = state.votes.length > 0;
}

showAccess();
load();
