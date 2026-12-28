// Looks once a day for Robinhood Chain tokens that pass the rule in project-scores.json, and adds them to the project scores.
import { TOKEN_NETWORK } from './token-network.js';

export const RULE = { holders: 1000, pools: 500_000, volume: 10_000 };
const KEY = 'found-tokens';
const DAY = 86_400_000;
const TICK_MS = 10 * 60_000;
const RETRY_MS = 3 * 60 * 60_000;
const PAGES = 5; // of the pools traded most, 20 on each
const MOST = 60; // tokens added in all, so a round of checks stays short
const LOOKUPS = 12; // tokens looked at closely in one day
const API = `https://api.geckoterminal.com/api/v2/networks/${TOKEN_NETWORK.priceSlug}`;
// Never added automatically.
const LEFT_OUT = new Set(['0x39dbed3a2bd333467115de45665cc57f813c4571']);

const clean = (text, most) => String(text ?? '').replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, most);

export function createDiscovery({ db, listed, fetchFn = fetch, now = Date.now, pauseMs = 15_000, busyMs = 90_000, wait = () => false, onAdded = () => {} }) {
  let running = null;
  let stopping = false;
  let nextAt = 0;
  let timer;
  const read = () => db.kept(KEY) ?? [];

  let asked = false;
  async function get(path, tries = 5) {
    if (asked) await new Promise((done) => setTimeout(done, pauseMs)); // the free service allows only a few requests a minute
    asked = true;
    const res = await fetchFn(API + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (res.status === 429 && tries > 1 && !stopping) {
      await new Promise((done) => setTimeout(done, busyMs).unref()); // its limit starts again every minute
      return get(path, tries - 1);
    }
    if (!res.ok) throw new Error(`GeckoTerminal answered ${res.status}`);
    return (await res.json()).data;
  }

  async function look() {
    const have = [...listed, ...read()];
    const known = new Set(have.map((t) => t.address.toLowerCase()));
    const symbols = new Set(have.map((t) => t.symbol.toLowerCase())); // a second token with a known symbol is most likely a copy
    const seen = new Set();
    for (let page = 1; page <= PAGES && !stopping; page++) {
      const pools = await get(`/pools?page=${page}&sort=h24_volume_usd_desc`);
      if (!pools?.length) break;
      for (const { relationships: r } of pools) for (const side of [r?.base_token, r?.quote_token]) {
        const address = side?.data?.id?.split('_').pop().toLowerCase();
        if (/^0x[0-9a-f]{40}$/.test(address) && !known.has(address) && !LEFT_OUT.has(address)) seen.add(address);
      }
    }
    const good = [];
    const all = [...seen];
    for (let i = 0; i < all.length && !stopping; i += 30) {
      for (const { attributes: a } of (await get(`/tokens/multi/${all.slice(i, i + 30).join(',')}`)) ?? []) {
        if (Number(a.total_reserve_in_usd) >= RULE.pools && Number(a.volume_usd?.h24) >= RULE.volume) good.push(a);
      }
    }
    good.sort((a, b) => Number(b.total_reserve_in_usd) - Number(a.total_reserve_in_usd));
    let added = 0;
    for (const a of good.slice(0, LOOKUPS)) {
      if (stopping || read().length >= MOST) break;
      const symbol = clean(a.symbol, 20);
      if (!symbol || symbols.has(symbol.toLowerCase())) continue;
      const holders = Number((await get(`/tokens/${a.address}/info`))?.attributes?.holders?.count);
      if (!(holders >= RULE.holders)) continue;
      symbols.add(symbol.toLowerCase());
      db.keep(KEY, [...read(), { address: a.address.toLowerCase(), symbol, name: clean(a.name, 60) || symbol, found: new Date(now()).toISOString().slice(0, 10) }]);
      added++;
    }
    console.log(`  New tokens: looked at ${all.length}, added ${added}`);
    if (added) onAdded();
  }

  function tick() {
    if (running || wait() || now() < nextAt) return running;
    asked = false;
    nextAt = now() + DAY;
    running = look()
      .catch((err) => {
        nextAt = now() + RETRY_MS;
        console.error(`  New tokens: ${err.message}. Trying again in three hours.`);
      })
      .finally(() => (running = null));
    return running;
  }
  return {
    read,
    tick,
    start() {
      timer = setInterval(tick, TICK_MS);
      return Promise.resolve(tick());
    },
    stop() {
      stopping = true;
      clearInterval(timer);
    },
  };
}
