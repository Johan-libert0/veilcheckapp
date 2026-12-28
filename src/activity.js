// Finds what a wallet has done on Robinhood Chain, from public connections alone.
// They only search a few thousand blocks at a time, out of well over a hundred million. So this first asks how many transactions the
// wallet had sent at a few points in time, throws away every stretch where that number didn't move, and searches only what's left.
import { CHAINS } from './checker.js';

const CHAIN = CHAINS.find((c) => c.id === 'robinhood');
const [OWN, , DRPC] = CHAIN.rpcs;
const POCKET = 'https://robinhood.api.pocket.network';
const PAST = [DRPC ?? OWN, POCKET]; // these two keep old balances and counts
const LOGS = [OWN, POCKET];
export const RECORDS = [OWN, DRPC ?? OWN]; // for a single transaction or block
const WINDOW = 30_000; // blocks in one search
const AT_ONCE = 8;
const MOST_WINDOWS = 90; // searches for one wallet
const MOST_COUNTS = 350;
const BUDGET_MS = 50_000; // for finding the busy stretches
const KEEP_MS = 30 * 60_000;
const GAPS_MS = 10 * 60_000;
const KEEP = 300;

export const TOPICS = {
  transfer: '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef',
  approval: '0x8c5be1e5ebec7d5bd14f71427d1e84f3dd0314c0f7b2291e5b200ac8c7c3b925',
  forAll: '0x17307eab39ab6107e8899845ad3d59bd9653f200f220920489ca2b5937696c31',
  permit2Approval: '0xda9fa7c1b00402c17d0161b249b1ab8bbec047c5a52207b9c112deffd817036b',
  permit2Permit: '0xc6a377bfc4eb120024a8ac08eef205be16b817020812c73223e81d1bdb9708ec',
};
export const hex = (n) => `0x${n.toString(16)}`;
export const topicOf = (address) => `0x${address.slice(2).toLowerCase().padStart(64, '0')}`;
export const addressIn = (topic) => `0x${topic.slice(-40)}`;

// Like rpc() in checker.js, but for answers of any kind. Free connections turn people away for a moment when they're busy, so it waits and asks again.
export async function ask(urls, method, params, { fetchFn = fetch, tries = 5, timeout = 12_000, pause = 350 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    for (const url of i < 2 ? urls.slice(0, 1) : urls) { // the backups are slower, so they come later
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
          signal: AbortSignal.timeout(timeout),
        });
        const body = await res.json();
        if (body.result === undefined || body.error) throw new Error(body.error?.message ?? body.error ?? `HTTP ${res.status}`);
        return body.result;
      } catch (err) {
        last = err;
      }
    }
    if (i < tries - 1) await new Promise((done) => setTimeout(done, pause * 2 ** i));
  }
  throw last;
}

// Questions are spaced out, for every visitor together, to stay inside what the free connections allow
function pacer(gap) {
  let free = 0;
  return async () => {
    const at = Math.max(Date.now(), free);
    free = at + gap;
    if (at > Date.now()) await new Promise((done) => setTimeout(done, at - Date.now()));
  };
}
const paces = { count: pacer(120), search: pacer(250) };

async function pool(items, work, atOnce = AT_ONCE) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(atOnce, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await work(items[i], i);
    }
  }));
  return out;
}

export function createActivity({ call = ask, window: size = WINDOW, most = MOST_WINDOWS, counts = MOST_COUNTS, budget = BUDGET_MS, pace = paces, now = Date.now } = {}) {
  const kept = new Map(); // address -> the last search

  const count = async (address, block) => {
    await pace.count();
    return Number(await call(PAST, 'eth_getTransactionCount', [address, hex(block)]));
  };

  // The stretches of blocks in which the wallet sent something, found newest first by halving.
  // `since` is the last block that wasn't settled, or null when all of them were.
  async function busy(address, from, to, before, after) {
    const started = now();
    const small = 2 * size; // two searches cost less than counting any further
    const settled = [];
    const open = [];
    const put = (r) => (r.to - r.from + 1 > small ? open : settled).push(r);
    put({ from, to, before, after }); // before: the count just before `from`. after: the count at `to`.
    let asked = 0;
    let working = 0;
    let stopped = false;
    const unsettled = [];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (!stopped && (open.length || working)) {
        if (!open.length) {
          await new Promise((done) => setTimeout(done, 5));
          continue;
        }
        if (asked >= counts || now() - started > budget || settled.length * 2 >= most) {
          stopped = true;
          break;
        }
        open.sort((x, y) => x.to - y.to);
        const r = open.pop();
        const half = r.from + Math.ceil((r.to - r.from + 1) / 2 / size) * size - 1;
        asked++;
        working++;
        try {
          const n = await count(address, half);
          if (n !== r.before) put({ from: r.from, to: half, before: r.before, after: n });
          if (n !== r.after) put({ from: half + 1, to: r.to, before: n, after: r.after });
        } catch {
          unsettled.push(r);
          stopped = true;
        }
        working--;
      }
    }));
    unsettled.push(...open);
    const searches = settled
      .flatMap((r) => Array.from({ length: Math.ceil((r.to - r.from + 1) / size) }, (_, i) => ({ from: r.from + i * size, to: Math.min(r.to, r.from + (i + 1) * size - 1) })))
      .sort((x, y) => y.from - x.from);
    unsettled.push(...searches.splice(most));
    return { searches, since: unsettled.length ? Math.max(...unsettled.map((r) => r.to)) : null };
  }

  // Returns { sent, logs, since, through }. `logs` holds the approvals and the tokens sent, oldest first.
  // `since` is null when the whole history was read. Otherwise only what came after that block is certain to be here.
  async function scan(key, onStep) {
    const old = kept.get(key);
    const head = Number(await call(RECORDS, 'eth_blockNumber', []));
    const through = Math.max(0, head - 20, old?.through ?? 0); // the slower connections may be a few blocks behind
    const sent = await count(key, through);
    let logs = old?.logs ?? [];
    let since = old?.since ?? null;
    if (sent !== (old?.sent ?? 0)) {
      onStep({ step: 'finding' });
      const from = old ? old.through + 1 : 0;
      const part = await busy(key, from, through, old?.sent ?? 0, sent);
      const gaps = [since, part.since].filter((b) => b !== null);
      let done = 0;
      onStep({ step: 'reading', done, of: part.searches.length });
      const search = async (r) => {
        await pace.search();
        const rows = await call(LOGS, 'eth_getLogs', [{ fromBlock: hex(r.from), toBlock: hex(r.to), topics: [Object.values(TOPICS), topicOf(key)] }], { timeout: 20_000 });
        onStep({ step: 'reading', done: ++done, of: part.searches.length });
        return rows;
      };
      const again = [];
      const found = await pool(part.searches, (r) => search(r).catch(() => again.push(r) && []));
      // Once more for the ones that were turned away while it was busy
      for (const r of again) found.push(await search(r).catch(() => gaps.push(r.to) && []));
      const fresh = found.flat().map((l) => ({ address: l.address.toLowerCase(), topics: l.topics, data: l.data, block: Number(l.blockNumber), index: Number(l.logIndex), tx: l.transactionHash }));
      logs = [...logs, ...fresh].sort((x, y) => x.block - y.block || x.index - y.index);
      since = gaps.length ? Math.max(...gaps) : null;
    }
    const result = { sent, logs, since, through };
    kept.delete(key);
    kept.set(key, result);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value);
    // A search with gaps is forgotten sooner, so that trying again later can fill them
    setTimeout(() => kept.get(key) === result && kept.delete(key), since === null ? KEEP_MS : GAPS_MS).unref?.();
    return result;
  }

  // Two people asking about one wallet share the search
  const running = new Map();
  return {
    running: () => running.size,
    scan(address, onStep = () => {}) {
      const key = address.toLowerCase();
      if (!running.has(key)) {
        const job = { steps: new Set() };
        job.result = scan(key, (s) => job.steps.forEach((f) => f(s))).finally(() => running.delete(key));
        running.set(key, job);
      }
      const job = running.get(key);
      job.steps.add(onStep);
      return job.result;
    },
  };
}
export { CHAIN, OWN };
