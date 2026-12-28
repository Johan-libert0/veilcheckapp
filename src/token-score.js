// Turns a token or app check into a score out of 100. Lower is less exposed, as in the wallet score.
// The same points are listed in content/docs.md under "Project scores".
export const POWERS = [
  ['Can change the code', 15],
  ['Can create tokens', 10],
  ['Owner', 10],
  ['Admin', 10], // counted once with Owner
  ['Can pause transfers', 5],
  ['Can block wallets', 5], // counted once with pausing
  ['Can set fees', 5],
];
const points = Object.fromEntries(POWERS);

// `powers` are the ones held by a seen key. Null means there isn't enough on record to score it.
export function scoreOf(status, powers = []) {
  if (status === 'none') return 5; // the same lowest score as a wallet, since some control can be hidden from us
  if (status === 'unseen') return 10;
  if (status === 'maybe') return 40;
  if (status !== 'seen') return null;
  const most = (...names) => Math.max(0, ...names.filter((n) => powers.includes(n)).map((n) => points[n]));
  return 60 + most('Can change the code') + most('Can create tokens') + most('Owner', 'Admin') + most('Can pause transfers', 'Can block wallets', 'Can set fees');
}

// Only keys that surely hold the power count, not ones behind a contract we can't read.
export const seenPowers = (network) => [...new Set(network.holders.filter((h) => h.status === 'seen' && h.sure !== false).flatMap((h) => h.powers))];
export const scoreNetwork = (network) => scoreOf(network.status, seenPowers(network));
