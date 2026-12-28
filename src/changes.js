// Notices what changed between two checks of the same project, and puts it into words for the changes page, the feed and posts.

// Who holds which power, kept with each score. Null when part of it wasn't answered, because a gap must never look like a change.
export function snapshot(network) {
  if (network.partial || network.status === 'unfinished' || network.holders.some((h) => h.status === 'unknown')) return null;
  return network.holders.map((h) => ({ address: h.address, kind: h.kind, status: h.status, powers: [...h.powers].sort() }));
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// `before` and `after` are { status, score, control }. Gives a list, because a new owner and a newly seen key can come together.
export function compareControl(before, after) {
  if (!before.control || !after.control) return [];
  const scores = { status: after.status, from: before.score ?? null, to: after.score ?? null };
  const old = new Map(before.control.map((h) => [h.address, h]));
  const now = new Map(after.control.map((h) => [h.address, h]));
  const changes = [];
  if (after.status === 'none' && before.status !== 'none') changes.push({ kind: 'given-up', ...scores });
  else {
    const moved = [...after.control.filter((h) => !old.has(h.address) || !same(old.get(h.address).powers, h.powers)), ...before.control.filter((h) => !now.has(h.address))];
    if (moved.length) changes.push({ kind: 'control', powers: [...new Set(moved.flatMap((h) => h.powers))], ...scores });
    const shown = after.control.filter((h) => h.status === 'seen' && old.get(h.address)?.status === 'unseen');
    if (shown.length) changes.push({ kind: 'key', powers: [...new Set(shown.flatMap((h) => h.powers))], ...scores });
  }
  if (!changes.length && scores.from !== scores.to) changes.push({ kind: 'score', ...scores });
  return changes;
}

const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
// Whoever makes a token writes its symbol, so it could hold a link or someone's @name. Only plain letters and numbers get through.
export const plainName = (text, address) => String(text ?? '').replace(/[^\p{L}\p{N} &+-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 24) || short(address);

const list = (powers = []) => (powers.length ? ` The powers involved: ${powers.join(', ').toLowerCase()}.` : '');
export function describe(change) {
  const name = plainName(change.symbol, change.address);
  const score = change.from == null || change.to == null || change.from === change.to ? '' : ` Its exposure score went from ${change.from} to ${change.to}.`;
  switch (change.kind) {
    case 'control':
      return { title: `${name}: control changed`, text: `Who controls it isn’t the same as before.${list(change.powers)}${score}` };
    case 'key':
      return { title: `${name}: a controlling key was seen`, text: `A key with power over it was seen for the first time.${list(change.powers)}${score}` };
    case 'given-up':
      return { title: `${name}: control was given up`, text: `Ownership was passed to an address nobody has a key for, and we found no one else in control.${score}` };
    case 'score':
      return { title: `${name}: new score`, text: score.trim() || (change.to == null ? 'We can no longer give it a score.' : `Its exposure score is now ${change.to}.`) };
    case 'new':
      return { title: `${name}: added to the project scores`, text: change.to == null ? 'We don’t have enough on record to score it.' : `Its first exposure score is ${change.to} out of 100. Lower is better.` };
    case 'wallet':
      return { title: `${change.symbol}: a key was seen for the first time`, text: `The wallet ${short(change.address)} sent something for the first time that we could find, which put its public key on record. That’s normal for a wallet in use.` };
    default:
      return { title: name, text: '' };
  }
}
export const pageOf = (change) => (change.kind === 'wallet' ? `/app#wallet=${change.address}` : `/token/${change.address}`);
export const publicChange = (change, site = '') => ({ id: change.id, at: change.at, kind: change.kind, address: change.address, ...describe(change), page: site + pageOf(change) });

const xml = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// The same list for feed readers.
export function atom(changes, site) {
  const items = changes.map((c) => publicChange(c, site)).map((c) => `<entry><id>${site}/changes#${c.id}</id><title>${xml(c.title)}</title><updated>${c.at}</updated><link href="${xml(c.page)}"/><summary>${xml(c.text)}</summary></entry>`);
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom"><id>${site}/changes</id><title>VeilCheck changes</title><author><name>VeilCheck</name></author><updated>${changes[0]?.at ?? new Date(0).toISOString()}</updated><link href="${site}/changes"/><link rel="self" href="${site}/changes.xml"/>${items.join('')}</feed>
`;
}
