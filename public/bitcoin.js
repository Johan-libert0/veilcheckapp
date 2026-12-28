// The Bitcoin check: one address, looked up by our server.
import { createReveal } from './reveal.js';
const $ = (id) => document.getElementById(id);
const reveal = createReveal($('reveal'));
const FIRST = '1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa'; // paid by the first Bitcoin block

const WHY = {
  spent: 'Bitcoin has been spent from this address, which put its public key on record permanently.',
  script: 'Bitcoin has been spent from this address. That revealed its rules, which normally contain the public keys.',
  taproot: 'This is a Taproot address, and those contain the public key itself. It’s public even if you’ve never spent from it.',
  twin: 'This address hasn’t spent anything, but another address made from the same key has. That put the key on record permanently.',
};
const OUTCOME = {
  seen: ['Key seen', 'alarm', 'Your key is already public'],
  unseen: ['Key unseen', 'good', 'Your key hasn’t been seen'],
};

function show(r) {
  const [state, tone, title] = OUTCOME[r.status];
  $('box').dataset.tone = tone;
  $('r-score').textContent = `${r.score} / 100`;
  $('r-address').textContent = r.address;
  $('r-state').textContent = state;
  $('r-title').textContent = title;
  $('r-text').textContent = r.status === 'seen' ? WHY[r.why] : 'We found nothing spent from this address. Only a scrambled fingerprint of its key is public.';
  const notes = [r.valuePartial ? `It holds ${r.btc} BTC. We couldn’t read the price, so the score may be too low.` : `It holds ${r.btc} BTC, worth about $${r.usd.toLocaleString('en-US')}.`];
  if (r.seenAt.length) notes.push(`The same key was used at ${r.seenAt.join(' and ')}.`);
  if (r.status === 'unseen') notes.push('Receiving is safe. The first time you spend, the key will be revealed, so spend all of it at once and use a new address for the change.');
  else notes.push('For savings you won’t touch for years, think about a new address starting with bc1q that has never spent. Try a small amount first.');
  $('r-notes').replaceChildren(...notes.map((text) => Object.assign(document.createElement('li'), { textContent: text })));
  $('r-watch').href = `/watch#${r.address}`;
  $('r-watch').hidden = r.status === 'seen'; // it can't become hidden again
  $('r-explorer').href = `https://mempool.space/address/${r.address}`;
  reveal.show(r.status === 'seen' ? 'open' : 'closed');
  $('result').hidden = false;
  $('result').focus({ preventScroll: true });
  $('result').scrollIntoView({ block: 'nearest' });
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  const address = $('address').value.trim();
  $('form-msg').textContent = '';
  $('result').hidden = true;
  if (/^0x/i.test(address)) {
    $('form-msg').textContent = 'That’s an address for Robinhood Chain, Ethereum, Base, Arbitrum, Unichain or Linea. Use the wallet check for it.';
    return;
  }
  if (!address) {
    $('form-msg').textContent = 'Enter a Bitcoin address first.';
    $('address').focus();
    return;
  }
  $('submit').disabled = true;
  $('submit').textContent = 'Checking…';
  try {
    const res = await fetch(`/api/bitcoin?address=${encodeURIComponent(address)}`, { signal: AbortSignal.timeout(45_000) });
    const body = await res.json();
    if (!res.ok) $('form-msg').textContent = body.error;
    else if (body.status === 'unknown') $('form-msg').textContent = 'We couldn’t look at every address made from this key, so we can’t call it unseen yet. Give it a moment, then try again.';
    else show(body);
  } catch {
    $('form-msg').textContent = 'The checker couldn’t be reached. Check that you’re online, then try again.';
  } finally {
    $('submit').disabled = false;
    $('submit').textContent = 'Check address';
  }
});
$('sample').addEventListener('click', () => {
  $('address').value = FIRST;
  $('form').requestSubmit();
});

// Sent here from the wallet check: /bitcoin#address
function fromLink() {
  if (!/^#[a-zA-Z0-9]{26,90}$/.test(location.hash) || !/^#(1|3|bc1)/i.test(location.hash)) return;
  $('address').value = location.hash.slice(1);
  $('form').requestSubmit();
}
addEventListener('hashchange', fromLink);
fromLink();
