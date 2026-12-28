// Records reports on Bitcoin through OpenTimestamps, a free public service. It joins many fingerprints into one Bitcoin transaction.
// Only a fingerprint is ever sent. It can't be turned back into an address or a result.
import { readProof, toBase64 } from './verify.js';

const POOLS = ['https://a.pool.opentimestamps.org', 'https://b.pool.opentimestamps.org', 'https://a.pool.eternitywall.com'];
// The only places we will ask for the rest of a proof, so a made-up report can't send our server elsewhere.
const CALENDARS = new Set([
  'https://alice.btc.calendar.opentimestamps.org',
  'https://bob.btc.calendar.opentimestamps.org',
  'https://finney.calendar.eternitywall.com',
]);
const EXPLORERS = ['https://blockstream.info/api', 'https://mempool.space/api'];
const ACCEPT = { accept: 'application/vnd.opentimestamps.v1' };
const MAX = 10_000;

async function bytes(res) {
  const body = new Uint8Array(await res.arrayBuffer());
  if (body.length > MAX) throw new Error('The answer is too long.');
  return body;
}

export function createAnchors({ fetchFn = fetch, wait = 9000, log = console } = {}) {
  const blocks = new Map(); // height -> block

  async function ask(pool, digest) {
    const res = await fetchFn(`${pool}/digest`, { method: 'POST', body: digest, headers: ACCEPT, redirect: 'error', signal: AbortSignal.timeout(wait) });
    if (!res.ok) throw new Error(`${pool} answered ${res.status}`);
    const proof = await bytes(res);
    if (!readProof(proof, digest).some((e) => e.type === 'pending' && CALENDARS.has(e.calendar))) throw new Error(`${pool} sent a proof we can't follow`);
    return toBase64(proof);
  }

  return {
    // Sends a fingerprint off to be recorded. Returns the start of each proof, or none if nobody answered.
    async stamp(digest) {
      let all;
      for (let attempt = 0; attempt < 2; attempt++) { // connections can fail just after the server starts
        all = await Promise.allSettled(POOLS.map((pool) => ask(pool, digest)));
        const proofs = all.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        if (proofs.length) return proofs;
      }
      log.error('Bitcoin record: nobody answered.', all.map((r) => `${r.reason.message}${r.reason.cause?.code ? ` (${r.reason.cause.code})` : ''}`).join('; '));
      return [];
    },
    // The rest of a proof once it's on Bitcoin, or null while it waits.
    async look(calendar, commitment) {
      if (!CALENDARS.has(calendar) || !/^[0-9a-f]{2,256}$/.test(commitment)) throw Object.assign(new Error('Unknown record'), { bad: true });
      const res = await fetchFn(`${calendar}/timestamp/${commitment}`, { headers: ACCEPT, redirect: 'error', signal: AbortSignal.timeout(wait) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`The calendar answered ${res.status}`);
      const proof = await bytes(res);
      const ends = readProof(proof, new Uint8Array(Buffer.from(commitment, 'hex')));
      return ends.some((e) => e.type === 'bitcoin') ? toBase64(proof) : null;
    },
    async block(height) {
      if (!Number.isInteger(height) || height < 0 || height > 10_000_000) throw Object.assign(new Error('Unknown block'), { bad: true });
      if (blocks.has(height)) return blocks.get(height);
      for (const api of EXPLORERS) {
        try {
          const get = async (path) => {
            const res = await fetchFn(api + path, { signal: AbortSignal.timeout(wait) });
            if (!res.ok) throw new Error(String(res.status));
            return res;
          };
          const hash = (await (await get(`/block-height/${height}`)).text()).trim();
          if (!/^[0-9a-f]{64}$/.test(hash)) continue;
          const b = await (await get(`/block/${hash}`)).json();
          if (b.height !== height || !/^[0-9a-f]{64}$/.test(b.merkle_root) || !Number.isFinite(b.timestamp)) continue;
          const block = { merkleRoot: b.merkle_root, time: b.timestamp };
          if (blocks.size > 500) blocks.clear();
          blocks.set(height, block);
          return block;
        } catch {
          /* try the next one */
        }
      }
      throw new Error('No Bitcoin explorer answered');
    },
  };
}
