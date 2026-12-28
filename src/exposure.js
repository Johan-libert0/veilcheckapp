// The Quantum Exposure Index: once a day, checks a fixed list of published exchange wallets
// and adds up how much sits behind keys that have already been seen.
// The list is in exposure-wallets.json: wallets that held at least $1 million on the "listed" date.
// The Robinhood Chain Exposure page runs the same count on large-wallets.json. `name` is what each one is called in the log.
import { readFileSync } from 'node:fs';
import { checkMany } from './bulk.js';

const STATUSES = ['seen', 'unseen', 'contract'];
const TICK_MS = 5 * 60_000;
const RETRY_MS = 30 * 60_000;

const load = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
export const wallets = load('./exposure-wallets.json');
// Ordinary wallets that held at least $10,000 on Robinhood Chain on the "listed" date. Nobody is named as their owner.
export const largeWallets = load('./large-wallets.json');

const empty = () => Object.fromEntries(STATUSES.map((s) => [s, { usd: 0, wallets: 0 }]));

// `rows` are { exchange, address, status, usd }
export function summarise(rows) {
  const totals = empty();
  const exchanges = new Map();
  for (const { exchange, status, usd } of rows) {
    if (!exchanges.has(exchange)) exchanges.set(exchange, empty());
    for (const sum of [totals, exchanges.get(exchange)]) {
      sum[status].usd += usd;
      sum[status].wallets++;
    }
  }
  const value = (sums) => STATUSES.reduce((n, s) => n + sums[s].usd, 0);
  return {
    totals,
    exchanges: [...exchanges].map(([name, sums]) => ({ name, ...sums })).sort((a, b) => value(b) - value(a)),
  };
}

// Checks the whole list. Returns null unless every wallet was read in full, so a gap never looks like a fall.
export async function takeCount({ list = wallets, check, stopped = () => false, pauseMs = 20_000 }) {
  const targets = Object.entries(list.exchanges).flatMap(([exchange, all]) => all.map((address) => ({ exchange, address })));
  const complete = async (address) => {
    const r = await check(address);
    if (r.valuePartial || r.status === 'unknown') throw new Error('unfinished');
    return r;
  };
  const found = new Map();
  for (let round = 0; round < 3 && found.size < targets.length && !stopped(); round++) {
    if (round) await new Promise((done) => setTimeout(done, pauseMs));
    const left = targets.map((t) => t.address).filter((a) => !found.has(a));
    for (const r of await checkMany(left, complete, { stopped })) if (r && r.status !== 'unknown') found.set(r.address, r);
  }
  if (found.size < targets.length) return null;
  const rows = targets.map((t) => ({ ...t, status: found.get(t.address).status, usd: found.get(t.address).usd }));
  return rows.sort((a, b) => b.usd - a.usd);
}

export function createExposure({ db, check, list = wallets, now = () => new Date(), pauseMs, name = 'Exposure index', onKeysSeen = () => {}, wait = () => false }) {
  // Counts can be compared only if they used the same wallets on the same networks.
  const basis = [list.listed, list.networks].filter(Boolean).join(' ');
  let running = null;
  let stopping = false;
  let retryAt = 0;
  let timer;

  async function count() {
    const at = now();
    const day = at.toISOString().slice(0, 10); // UTC
    const rows = await takeCount({ list, check, stopped: () => stopping, pauseMs });
    if (stopping) return;
    if (!rows) {
      retryAt = now().getTime() + RETRY_MS;
      console.error(`  ${name}: some wallets couldn’t be read, so nothing was saved. Trying again in 30 minutes.`);
      return;
    }
    const last = db.exposureDays().at(-1);
    const before = last?.listed === basis ? new Map(db.exposureWallets(last.day).map((r) => [r.address, r.status])) : new Map();
    db.saveExposure(day, { at: at.toISOString(), listed: basis, ...summarise(rows) }, rows);
    console.log(`  ${name}: saved the count for ${day}`);
    const fresh = rows.filter((r) => r.status === 'seen' && before.get(r.address) === 'unseen');
    if (fresh.length) onKeysSeen(fresh, at.toISOString());
  }

  // A count made today on other networks doesn't count as today's.
  function counted() {
    const latest = db.exposureDays().at(-1);
    return latest?.day === now().toISOString().slice(0, 10) && latest.listed === basis;
  }

  function tick() {
    if (running || wait() || now().getTime() < retryAt || counted()) return running;
    running = count()
      .catch((err) => {
        retryAt = now().getTime() + RETRY_MS;
        console.error(err);
      })
      .finally(() => (running = null));
    return running;
  }

  return {
    tick,
    running: () => Boolean(running),
    // Resolves once the first count is over, so other counts can take their turn.
    start() {
      timer = setInterval(tick, TICK_MS);
      return Promise.resolve(tick());
    },
    stop() {
      stopping = true;
      clearInterval(timer);
    },
    read() {
      const days = db.exposureDays();
      const latest = days.at(-1);
      if (!latest) return { ready: false, counting: Boolean(running) };
      return {
        ready: true,
        ...latest,
        wallets: db.exposureWallets(latest.day),
        // Only days counted from the same list can be compared.
        history: days.filter((d) => d.listed === latest.listed).map((d) => ({ day: d.day, usd: d.totals.seen.usd })),
      };
    },
  };
}
