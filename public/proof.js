// The token proof page: our published details on one side, what the network shows on the other.
import { RESULTS } from './token-results.js';
const $ = (id) => document.getElementById(id);

function el(tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function link(text, href) {
  const a = Object.assign(el('a', text), { href });
  if (href.startsWith('https:')) Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' });
  return a;
}
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const KEY = { seen: 'its key has been seen', unseen: 'its key hasn’t been seen', contract: 'it’s a smart contract', unknown: 'its key couldn’t be checked just now' };

function row(name, published, shown, tone) {
  const tr = el('tr');
  const head = Object.assign(el('th', name), { scope: 'row' });
  const said = el('td');
  said.append(published ?? 'Not set yet');
  const seen = el('td');
  seen.append(shown);
  if (tone) seen.dataset.tone = tone;
  tr.append(head, said, seen);
  return tr;
}

async function load() {
  let p;
  try {
    const res = await fetch('/api/proof', { signal: AbortSignal.timeout(45_000) });
    if (!res.ok) throw new Error();
    p = await res.json();
  } catch {
    $('summary').textContent = 'The details didn’t load. We’ll try again in a moment…';
    setTimeout(load, 10_000);
    return;
  }
  const live = Boolean(p.token);
  const later = 'Nothing to show before launch';
  const none = 'We couldn’t read this just now';
  const [control, tone] = p.control ? RESULTS[p.control.status] : [];
  const { amount, lockedUntil, link: lockLink } = p.liquidity;
  const locked = amount || lockedUntil ? [amount, lockedUntil && `locked until ${lockedUntil}`].filter(Boolean).join(', ') : null;
  const controlCell = el('div');
  if (live) {
    controlCell.append(control ? `${control}${p.control.score === null ? '' : `, score ${p.control.score} out of 100`}. ${p.control.codeCanChange ? 'Its code can be replaced. ' : ''}` : `${none}. `, link('See the full check', `/token#check=${p.token.address}`));
  } else controlCell.append(later);

  const rows = [
    ['Network', p.network, live ? link('Open the explorer', p.token.explorer) : later],
    ['Contract address', p.token?.address ?? null, live ? 'Being read by this page' : later],
    ['Total supply', p.supply, live ? (p.token.supply ? `${p.token.supply} ${p.token.symbol}` : none) : later],
    ['Launch', p.launch, live ? 'Live' : 'Not launched'],
    ['Trading fees', p.fees, 'Can’t be read here, so test with a small amount'],
    ['Liquidity', locked, lockLink ? link('See the lock', lockLink) : live ? 'No proof of a lock has been published' : later, live && !lockLink ? 'warn' : ''],
    ['Who controls it', live ? 'We publish the result of our own check' : null, controlCell, tone],
  ];
  $('facts').tBodies[0].replaceChildren(...rows.map((r) => row(...r)));
  $('wallets').tBodies[0].replaceChildren(...p.wallets.map((w) => {
    const said = el('div');
    if (w.address) said.append(link(short(w.address), `/app#wallet=${w.address}`), el('br'));
    said.append([w.share ? `Share: ${w.share}` : 'Share not set yet', w.unlocks ? `Unlocks: ${w.unlocks}` : 'Unlock dates not set yet'].join('. ') + '.');
    const holds = w.holds === null ? (live ? none : '') : `Holds ${w.holds} ${p.token.symbol}${w.percent === null ? '' : ` (${w.percent}% of the supply)`}`;
    const about = [holds, w.key && KEY[w.key]].filter(Boolean).join(', ');
    return row(w.name, w.address || w.share || w.unlocks ? said : null, w.address ? about[0].toUpperCase() + about.slice(1) : 'No address published');
  }));
  $('facts').hidden = $('wallets').hidden = false;

  const parts = [...rows.slice(0, -1).map((r) => r[1]), ...p.wallets.flatMap((w) => [w.address, w.share, w.unlocks])];
  const done = parts.filter(Boolean).length;
  $('summary').textContent = `We’ve published ${done} of ${parts.length} details. Our side was last edited on ${p.updated ?? 'an unknown date'}, and the network was read at ${new Date(p.checkedAt).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}.`;
}
load();
