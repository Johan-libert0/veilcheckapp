// Checking many wallets in one go, once a day for each visitor.

export const MAX_BULK = 20;
const WORKERS = 3; // wallets checked at the same time, so the public networks aren't flooded

// Takes whatever was pasted: one address per line, or split by spaces or commas.
export function parseAddresses(text) {
  const addresses = new Map();
  const bad = [];
  for (const part of text.split(/[\s,;]+/).filter(Boolean)) {
    if (/^0x[0-9a-fA-F]{40}$/.test(part)) {
      if (!addresses.has(part.toLowerCase())) addresses.set(part.toLowerCase(), part);
    } else bad.push(part);
  }
  return { addresses: [...addresses.values()], bad };
}

const unfinished = (address) => ({ address, status: 'unknown', score: null, usd: null, valuePartial: true, checkedAt: new Date().toISOString(), chains: [] });

// Results come back in the order the addresses were given. A wallet that can't be finished is tried once more.
export async function checkMany(addresses, check, { onResult = () => {}, stopped = () => false } = {}) {
  const results = new Array(addresses.length);
  let next = 0;
  async function worker() {
    while (next < addresses.length && !stopped()) {
      const i = next++;
      for (let attempt = 0; attempt < 2; attempt++) {
        results[i] = await check(addresses[i]).catch(() => unfinished(addresses[i]));
        if (results[i].status !== 'unknown' || stopped()) break;
      }
      onResult(results[i], i);
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  return results;
}

// A set number of uses per visitor per UTC day, normally one. Kept in memory only, so no visitor addresses are stored.
export function oncePerDay(today = () => new Date().toISOString().slice(0, 10), most = 1) {
  let day = today();
  let used = new Map();
  return {
    take(visitor) {
      if (day !== today()) {
        day = today();
        used = new Map();
      }
      const times = used.get(visitor) ?? 0;
      if (times >= most) return false;
      used.set(visitor, times + 1);
      return true;
    },
    giveBack(visitor) {
      const times = used.get(visitor) ?? 0;
      if (times > 1) used.set(visitor, times - 1);
      else used.delete(visitor);
    },
  };
}
