// Key alerts: looks again at the wallets and tokens people watch, and tells their browser when something changes.
import { createHash } from 'node:crypto';

const EVERY_MS = 30 * 60_000;
const TICK_MS = 5 * 60_000;
const KEEP_MS = 90 * 86_400_000; // alerts end this long after the last visit to the page
export const MOST_ALERTS = 500; // browsers, so the public networks aren't flooded
const WORKERS = 2;

// A short text that changes only when who controls a token, or what is known about their keys, changes.
export function tokenState(result) {
  if (result.found !== 'token' || result.silent.length || result.tokens.some((n) => n.partial || n.status === 'unfinished')) return null;
  const control = result.tokens
    .map((n) => [n.id, n.status, n.upgradeable, n.holders.map((h) => [h.address, h.status, [...h.powers].sort()].flat().join()).sort()])
    .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return `${result.tokens[0].status}:${createHash('sha256').update(JSON.stringify(control)).digest('hex').slice(0, 16)}`;
}

export async function few(items, workers, work) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: workers }, async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i]);
    }
  }));
  return results;
}

// `look` gives an item's state as text, or null when it can't be read. `limitFor` says how many items a holder may watch.
export function createWatch({ db, look, push, limitFor, now = Date.now, wait = () => false, log = console }) {
  let running = null;
  let nextAt = now() + TICK_MS;
  let stopping = false;
  let timer;

  async function sweep() {
    db.trimAlerts(now() - KEEP_MS);
    const alerts = [];
    for (const a of db.alerts()) alerts.push({ ...a, items: a.items.slice(0, await limitFor(a.holder)), all: a.items });
    const name = (i) => `${i.kind} ${i.address}`;
    const unique = [...new Map(alerts.flatMap((a) => a.items).map((i) => [name(i), i])).values()];
    const states = new Map();
    await few(unique, WORKERS, async (i) => stopping || states.set(name(i), await look(i).catch(() => null)));
    for (const { endpoint, items, all, at } of alerts) {
      if (stopping) return;
      const fresh = items.map((i) => states.get(name(i)) ?? i.state); // no answer: keep the last one
      if (items.every((i, n) => i.state === fresh[n])) continue;
      try {
        const changed = items.map((i, n) => ({ ...i, was: i.state, state: fresh[n] })).filter((i) => i.was !== null && i.was !== i.state);
        if (changed.length && (await push.send(endpoint, changed)) === 'gone') db.dropAlert(endpoint);
        else db.updateAlert(endpoint, all.map((i, n) => ({ ...i, state: fresh[n] ?? i.state })), at); // only if the list hasn't been changed meanwhile
      } catch (err) {
        log.error('  Key alerts: one couldn’t be sent, trying again next time:', err.message);
      }
    }
  }

  function tick() {
    if (running || wait() || now() < nextAt) return running;
    nextAt = now() + EVERY_MS;
    running = sweep().catch((err) => log.error(err)).finally(() => (running = null));
    return running;
  }
  return {
    tick,
    sweep,
    start() {
      timer = setInterval(tick, TICK_MS);
    },
    stop() {
      stopping = true;
      clearInterval(timer);
    },
  };
}
