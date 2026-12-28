// Lists who can spend a wallet's tokens, and lets its owner cancel them one at a time.
import { follow, make, outcome, outside, progress, sayProblem, submit, Stopped, word } from './onchain.js';
import { wallet } from './wallet.js';

const $ = (id) => document.getElementById(id);
const PERMIT2 = '0x000000000022d473030f116ddee9f6b43ac78ba3';
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
let shown = null;
let busy = false;

// What takes each kind of access away
const CANCEL = {
  token: (a) => ({ to: a.token, data: `0x095ea7b3${word(a.spender)}${word(0)}` }),
  nft: (a) => ({ to: a.token, data: `0x095ea7b3${word(0)}${word(a.id)}` }),
  collection: (a) => ({ to: a.token, data: `0xa22cb465${word(a.spender)}${word(0)}` }),
  permit2: (a) => ({ to: PERMIT2, data: `0x87517c45${word(a.token)}${word(a.spender)}${word(0)}${word(0)}` }),
};

function reach(a) {
  if (a.kind === 'nft') return `Can move ${a.symbol} number ${a.id.length > 12 ? `${a.id.slice(0, 12)}…` : a.id}.`;
  if (a.kind === 'collection') return `Can move every ${a.symbol} you hold. You hold ${a.held} now.`;
  return `Can spend ${a.amount === 'unlimited' ? `any amount of ${a.symbol}` : `up to ${a.amount} ${a.symbol}`}. You hold ${a.held} now.`;
}

function row(a) {
  const words = make('div', '');
  words.append(make('strong', '', a.kind === 'nft' || a.kind === 'collection' ? a.symbol : `${a.symbol}${a.name && a.name !== a.symbol ? ` (${a.name})` : ''}`));
  words.append(make('p', '', reach(a)));
  const who = make('p', '', a.person ? 'Given to a personal wallet: ' : 'Given to: ', a.spenderName ? `${a.spenderName} ` : '', outside(`address/${a.spender}`, short(a.spender), 'addr'));
  words.append(who);
  const facts = [];
  if (a.kind === 'permit2') facts.push(`Through Permit2, until ${day(a.ends)}.`);
  if (a.given) facts.push(`Last set ${day(a.given)}.`);
  if (facts.length) words.append(make('p', 'dim', facts.join(' ')));
  const warn = (text, tone) => {
    const p = make('p', '', text);
    p.dataset.tone = tone;
    words.append(p);
  };
  if (a.person) warn('Apps use contracts. Access given to a personal wallet is often a scam, so cancel it unless you know whose it is.', 'alarm');
  if (a.own === false) warn('This wallet didn’t send the transaction that set this. It could be a message you signed, or a fake token making things up. If you don’t know the token, leave it alone.', 'warn');
  const cancel = make('button', '', 'Cancel access');
  cancel.type = 'button';
  cancel.setAttribute('aria-label', `Cancel access to ${a.symbol} for ${a.spenderName ?? short(a.spender)}`);
  cancel.addEventListener('click', () => revoke(a, cancel));
  return make('li', '', words, make('div', 'actions', cancel));
}

const yours = () => shown && wallet()?.address.toLowerCase() === shown.address.toLowerCase();
function paint() {
  if (!shown) return;
  for (const b of $('list').querySelectorAll('button')) b.disabled = busy;
  $('owner-note').hidden = !shown.approvals.length || yours();
  $('owner-note').textContent = wallet() ? 'To cancel these, connect the wallet they belong to. A different one is connected now.' : 'To cancel these, connect the wallet they belong to.';
}

function show(r) {
  shown = r;
  const n = r.approvals.length;
  const risky = r.approvals.some((a) => a.person);
  $('box').dataset.tone = risky ? 'alarm' : n ? 'warn' : 'good';
  $('r-count').textContent = r.contract ? 'Contract' : 'Wallet';
  $('r-address').textContent = r.address;
  $('r-title').textContent = r.contract ? 'This is a contract, not a normal wallet' : n ? `${n === 1 ? 'One approval is' : `${n} approvals are`} still open` : r.from ? 'We found no open approvals in the part we read' : 'We found no open approvals';
  $('r-text').textContent = r.contract
    ? 'We can only read the history of normal wallets.'
    : n
      ? 'Each one lets someone else move tokens out of this wallet without asking again. Many are normal. Cancel the ones you no longer use or don’t recognise.'
      : r.sent === 0
        ? 'This wallet hasn’t sent anything on Robinhood Chain.'
        : 'Nothing we found can spend this wallet’s tokens on Robinhood Chain right now.';
  const notes = [];
  if (r.from) notes.push(r.from === 'unknown' ? 'This wallet is very busy, so we only read its newest part. Older approvals may be missing.' : `This wallet is very busy, so we only read what came after ${day(r.from)}. Older approvals may be missing.`);
  if (r.unread) notes.push(`${r.unread} older ${r.unread === 1 ? 'approval' : 'approvals'} couldn’t be checked.`);
  if (r.delegated) notes.push('This wallet has handed control to a contract (EIP-7702), which can set approvals in ways we may miss.');
  $('r-notes').replaceChildren(...notes.map((t) => make('li', '', t)));
  $('list').replaceChildren(...r.approvals.map(row));
  $('result').hidden = false;
  paint();
}

async function load(address) {
  const r = await follow(`/api/approvals?address=${address}`, (s) => ($('progress').textContent = progress(s)));
  $('progress').textContent = '';
  show(r);
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  const address = $('address').value.trim();
  $('form-msg').textContent = $('cancel-msg').textContent = '';
  if (!isAddress(address)) {
    $('form-msg').textContent = 'Enter a wallet address. It has 42 characters and starts with 0x.';
    return $('address').focus();
  }
  $('result').hidden = true;
  shown = null;
  busy = $('submit').disabled = true;
  $('progress').textContent = 'Starting…';
  try {
    await load(address);
    $('result').focus({ preventScroll: true });
    $('result').scrollIntoView({ block: 'nearest' });
  } catch (err) {
    $('progress').textContent = '';
    $('form-msg').textContent = err instanceof Stopped ? err.message : 'We couldn’t finish reading this wallet. Check that you’re online, then try again.';
  } finally {
    busy = $('submit').disabled = false;
    paint();
  }
});

async function revoke(a, button) {
  const say = (...content) => $('cancel-msg').replaceChildren(...content);
  if (busy) return;
  if (!yours()) {
    if (!wallet()) $('connect').click();
    return say(wallet() ? 'Connect the wallet these approvals belong to first.' : 'Connect the wallet first, then press Cancel access again.');
  }
  busy = true;
  paint();
  button.textContent = 'Open your wallet…';
  try {
    const mine = wallet();
    const hash = await submit(mine, CANCEL[a.kind](a));
    button.textContent = 'Cancelling…';
    const link = outside(`tx/${hash}`, 'See the transaction');
    say('Sent. Waiting for Robinhood Chain to confirm it. ', link);
    const end = await outcome(mine, hash);
    if (end === 'failed') say('The network turned that down, so the access is still there. ', link);
    else if (end === 'waiting') say('It hasn’t been confirmed yet. Check it again in a few minutes. ', link);
    else {
      // The contract has the last word, so read it again rather than take it as done
      const same = (b) => ['kind', 'token', 'spender', 'id'].every((k) => a[k] === b[k]);
      await load(shown.address).catch(() => {});
      say(shown.approvals.some(same) ? 'Confirmed, but the contract hasn’t updated yet. Check again in a minute. ' : `Cancelled. ${a.spenderName ?? short(a.spender)} can no longer use this ${a.symbol} approval. `, link);
    }
  } catch (err) {
    say(sayProblem(err));
  } finally {
    $('progress').textContent = '';
    button.textContent = 'Cancel access';
    busy = false;
    paint();
  }
}

let filled = '';
document.addEventListener('wallet', ({ detail: address }) => {
  if (address && !busy && (!$('address').value || $('address').value === filled)) $('address').value = filled = address;
  paint();
});
if (wallet()) $('address').value = filled = wallet().address;
document.addEventListener('check-wallet', () => {
  $('address').value = filled = wallet().address;
  $('form').requestSubmit();
});
