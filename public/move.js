// The moving guide. It only looks addresses up, with the same check as the home page.
import { toAddress, whyNot } from './names.js';
const $ = (id) => document.getElementById(id);
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
let ready = null; // the first check of the new address, once its key is confirmed unseen

async function look(address) {
  const res = await fetch(`/api/check?address=${address}`, { signal: AbortSignal.timeout(45_000) });
  const body = await res.json();
  if (!res.ok) throw Object.assign(new Error(body.error), { told: true });
  return body;
}
function say(id, text, tone = '') {
  $(id).textContent = text;
  $(id).dataset.tone = tone;
}
const trouble = (err) => (err.told ? err.message : 'The checker couldn’t be reached. Give it a moment, then try again.');
const silent = (r) => `${r.chains.filter((c) => !c.ok).map((c) => c.name).join(' and ')} didn’t answer, so we can’t be sure. Give it a moment, then try again.`;

function form(id, judge) {
  $(`${id}-form`).addEventListener('submit', async (e) => {
    e.preventDefault();
    if ($(`${id}-submit`).disabled) return;
    let address = $(id).value.trim();
    try {
      $(id).value = address = await toAddress(address);
    } catch (err) {
      return say(`${id}-msg`, whyNot(err), 'alarm');
    }
    if (!isAddress(address)) {
      say(`${id}-msg`, 'This doesn’t look like a full wallet address. It should have 42 characters and start with 0x.', 'alarm');
      $(id).focus();
      return;
    }
    $(`${id}-submit`).disabled = true;
    $(`${id}-label`).textContent = 'Checking…';
    say(`${id}-msg`, 'Contacting six networks…');
    try {
      say(`${id}-msg`, ...judge(await look(address)));
    } catch (err) {
      say(`${id}-msg`, trouble(err), 'alarm');
    } finally {
      $(`${id}-submit`).disabled = false;
      $(`${id}-label`).textContent = 'Check';
    }
  });
}

form('old', (r) => {
  if (r.status === 'seen') return ['This key is already public. That’s normal, and fine for everyday spending. For long-term savings, carry on with step 2.', 'warn'];
  if (r.status === 'unseen') return ['We haven’t seen this key, so there’s no need to move. Sending from this address would reveal it.', 'good'];
  if (r.status === 'contract') return ['This is a smart contract, with no key of its own. This guide is for ordinary wallets.', 'warn'];
  return [silent(r), 'alarm'];
});

function forget(text) {
  ready = null;
  $('test').disabled = true;
  say('test-msg', text);
}
form('new', (r) => {
  forget('First check the new address in step 3.');
  if (isAddress($('old').value.trim()) && same(r.address, $('old').value.trim())) return ['This is the same as your old address. Paste the new one.', 'alarm'];
  if (r.status === 'seen') return ['This key has already been seen, so it isn’t a fresh address. Create another account and check that one.', 'alarm'];
  if (r.status === 'contract') return ['This is a smart contract, not an ordinary wallet. Create a normal account instead.', 'alarm'];
  if (r.status !== 'unseen') return [silent(r), 'alarm'];
  ready = r;
  $('test').disabled = false;
  say('test-msg', 'Ready when your test has been sent.');
  return ['We haven’t seen this key on any of the six networks. If you only just created it, it’s ready to use.', 'good'];
});
$('new').addEventListener('input', () => ready && !same($('new').value.trim(), ready.address) && forget('The new address changed. Check it again in step 3.'));

const holds = (r) => r.chains.filter((c) => c.ok).map((c) => [c.name, JSON.stringify([c.eth, c.tokens])]);
$('test').addEventListener('click', async () => {
  const before = ready;
  $('test').disabled = true;
  say('test-msg', 'Contacting six networks…');
  try {
    const now = await look(before.address);
    if (ready !== before) return;
    const was = new Map(holds(before));
    const changed = holds(now).filter(([name, what]) => was.has(name) && was.get(name) !== what).map(([name]) => name);
    if (now.status === 'seen') say('test-msg', 'The new address has now sent something, so its key is public. Create another account and start again from step 2.', 'alarm');
    else if (now.status !== 'unseen') say('test-msg', silent(now), 'alarm');
    else if (changed.length) say('test-msg', `Something arrived on ${changed.join(' and ')}, and the key is still unseen. If that was your test, you can move the rest.`, 'good');
    else say('test-msg', 'Nothing new has arrived yet. Transfers can take a few minutes, and we repeat the same answer for up to a minute. We only count ETH and the main tokens, so check your wallet as well.', 'warn');
  } catch (err) {
    say('test-msg', trouble(err), 'alarm');
  } finally {
    if (ready === before) $('test').disabled = false;
  }
});

// Sent here from a wallet check: /move#0x…
if (isAddress(location.hash.slice(1))) {
  $('old').value = location.hash.slice(1);
  $('old-form').requestSubmit();
}
