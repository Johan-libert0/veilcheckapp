// Looks at an address before anything is sent to it, then hands the transfer to the visitor's own wallet.
import { follow, make, outcome, outside, progress, sayProblem, submit, Stopped, word } from './onchain.js';
import { wallet } from './wallet.js';

const $ = (id) => document.getElementById(id);
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
let assets = [];
let plan = null; // what was checked, and so the only thing that can be sent
let busy = false;
let turn = 0;

const asset = () => assets[Number($('asset').value)] ?? null;
// "1.5" with 18 decimals becomes a whole number of the smallest unit, without rounding
function units(text, decimals) {
  const m = /^(\d*)(?:\.(\d*))?$/.exec(text.trim());
  if (!m || !(m[1] || m[2])) throw new Stopped('Enter the amount as a number, like 0.5.');
  if ((m[2] ?? '').replace(/0+$/, '').length > decimals) throw new Stopped(`That amount has too many decimal places. The most is ${decimals}.`);
  const value = BigInt((m[1] || '0') + (m[2] ?? '').slice(0, decimals).padEnd(decimals, '0'));
  if (value === 0n) throw new Stopped('Enter an amount above 0.');
  return value;
}

function reset() {
  plan = null;
  $('progress').textContent = '';
  $('result').hidden = true;
  $('send-msg').textContent = $('form-msg').textContent = '';
}

async function loadAssets() {
  const mine = wallet()?.address;
  const now = ++turn;
  assets = [];
  $('money').hidden = !mine;
  $('connect-note').hidden = Boolean(mine);
  $('asset').replaceChildren();
  if (!mine) return;
  try {
    const res = await fetch(`/api/send/holdings?address=${mine}`, { signal: AbortSignal.timeout(20_000) });
    const body = await res.json();
    if (now !== turn) return;
    if (!res.ok) throw new Stopped(body.error);
    assets = body.assets;
    $('asset').replaceChildren(...assets.map((a, i) => Object.assign(make('option', '', `${a.symbol}: ${a.text}`), { value: i })));
  } catch (err) {
    if (now === turn) $('form-msg').textContent = err instanceof Stopped ? err.message : 'We couldn’t read what this wallet holds. Reload the page to try again.';
  }
}

function finding({ tone, title, text }) {
  const li = make('li', '', make('strong', '', title), make('p', '', text));
  li.dataset.tone = tone;
  return li;
}
const groups = (address) => ['0x', ...address.slice(2).match(/.{4}/g)].map((part) => make('span', '', part));

function settle(findings, finished) {
  const stop = findings.some((f) => f.tone === 'stop');
  const warn = findings.some((f) => f.tone === 'warn');
  $('box').dataset.tone = stop ? 'alarm' : warn ? 'warn' : 'good';
  $('r-title').textContent = stop ? 'Don’t send to this address' : !finished ? 'Still checking…' : warn ? 'Read this before you send' : 'We found nothing wrong';
  $('r-text').textContent = stop ? 'We won’t open your wallet for this one.' : finished && !warn ? 'That isn’t a promise that it’s safe. We can’t tell who owns an address, so check it with the person you’re paying.' : '';
  $('r-findings').replaceChildren(...findings.map(finding));
  const ready = finished && !stop && Boolean(plan?.value);
  $('confirm').hidden = !ready;
  if (ready) {
    $('c-what').textContent = `Sending ${plan.amount} ${plan.asset.symbol} on Robinhood Chain to`;
    $('c-to').replaceChildren(...groups(plan.to));
    $('c-sure').checked = false;
    $('send').disabled = true;
  }
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  reset();
  const to = $('to').value.trim();
  const mine = wallet();
  try {
    if (!isAddress(to)) throw new Stopped('Enter the address you’re sending to. It has 42 characters and starts with 0x.');
    plan = { to, from: mine?.address ?? null };
    if (mine && $('amount').value.trim()) {
      const a = asset();
      if (!a) throw new Stopped('We couldn’t read what this wallet holds, so choose what to send again after a reload.');
      const value = units($('amount').value, a.decimals);
      if (value > BigInt(a.balance)) throw new Stopped(`This wallet holds ${a.text} ${a.symbol}, which is less than that.`);
      if (!a.address && value === BigInt(a.balance)) throw new Stopped('Leave a little ETH behind, because the network fee is paid in ETH.');
      plan = { ...plan, asset: a, value, amount: $('amount').value.trim() };
    }
  } catch (err) {
    plan = null;
    $('form-msg').textContent = err.message;
    return;
  }
  const mark = plan;
  $('submit').disabled = true;
  $('progress').textContent = 'Looking at the address…';
  const from = plan.from ? `&from=${plan.from}` : '';
  try {
    const res = await fetch(`/api/send/check?to=${to}${from}`, { signal: AbortSignal.timeout(45_000) });
    const first = await res.json();
    if (!res.ok) throw new Stopped(first.error);
    if (plan !== mark) return;
    plan.to = first.to;
    let findings = first.findings;
    $('result').hidden = false;
    const stop = findings.some((f) => f.tone === 'stop');
    settle(findings, stop || !plan.from);
    $('result').scrollIntoView({ block: 'nearest' });
    if (!stop && plan.from) {
      $('submit').disabled = false; // this part can take a minute, and another address can be checked meanwhile
      const past = await follow(`/api/send/history?to=${to}${from}`, (s) => plan === mark && ($('progress').textContent = progress(s))).catch(() => ({
        findings: [{ tone: 'warn', title: 'We couldn’t compare it with your history', text: 'So we can’t say whether it’s a lookalike of an address you’ve used. Compare every character yourself.' }],
      }));
      if (plan !== mark) return;
      findings = [...findings, ...past.findings];
      settle(findings, true);
    }
    $('result').focus({ preventScroll: true });
  } catch (err) {
    if (plan === mark) {
      reset();
      $('form-msg').textContent = err instanceof Stopped ? err.message : 'The checker couldn’t be reached. Check that you’re online, then try again.';
    }
  } finally {
    if (plan === mark || !plan) $('progress').textContent = '';
    $('submit').disabled = false;
  }
});

$('c-sure').addEventListener('change', () => ($('send').disabled = !$('c-sure').checked));
$('send').addEventListener('click', async () => {
  const mine = wallet();
  const now = plan;
  const say = (...content) => $('send-msg').replaceChildren(...content);
  if (busy || !now?.value || !$('c-sure').checked) return;
  if (mine?.address !== now.from) return say('Your connected wallet changed. Press Check address again.');
  busy = true;
  for (const el of [$('send'), $('c-sure'), $('submit')]) el.disabled = true;
  $('send-label').textContent = 'Open your wallet…';
  try {
    const { address } = now.asset;
    const hash = await submit(mine, address ? { to: address, data: `0xa9059cbb${word(now.to)}${word(now.value)}` } : { to: now.to, value: now.value });
    const link = outside(`tx/${hash}`, 'See the transaction');
    say('Sent. Waiting for Robinhood Chain to confirm it. ', link);
    const end = await outcome(mine, hash);
    say({ done: `Done. ${now.amount} ${now.asset.symbol} was sent. `, failed: 'The network turned that down, so the money didn’t move. You may still have paid the fee. ', waiting: 'It hasn’t been confirmed yet. Don’t send it again. Check the transaction first. ' }[end], link);
    if (end !== 'failed') {
      $('confirm').hidden = true; // so that it can't be sent twice by accident
      plan = null;
      $('amount').value = '';
    }
    loadAssets();
  } catch (err) {
    say(sayProblem(err));
  } finally {
    busy = false;
    $('send-label').textContent = 'Send with my wallet';
    $('c-sure').disabled = $('submit').disabled = false;
    $('send').disabled = !$('c-sure').checked;
  }
});

for (const id of ['to', 'amount', 'asset']) $(id).addEventListener('input', () => reset());
document.addEventListener('wallet', () => {
  if (!busy) reset();
  loadAssets();
});
loadAssets();
