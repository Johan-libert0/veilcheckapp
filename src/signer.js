import { createHash, hkdfSync, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Worker } from 'node:worker_threads';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js';
import { FORMAT, ML_DSA, SLH_DSA, fingerprint } from './verify.js';

// The seed is the master secret for signing. It comes from SIGNING_SEED, or is created once on disk.
function loadSeed(seedHex, file) {
  let hex = seedHex;
  if (!hex) {
    try {
      hex = readFileSync(file, 'utf8').trim();
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
      hex = randomBytes(32).toString('hex');
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, hex + '\n', { mode: 0o600, flag: 'wx' });
    }
  }
  // Hosts such as Render generate secrets as 32 bytes of base64.
  if (/^[A-Za-z0-9+/]{43}=$/.test(hex)) return new Uint8Array(Buffer.from(hex, 'base64'));
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error('The signing seed must be 64 hex characters, or 32 bytes of base64.');
  return new Uint8Array(Buffer.from(hex, 'hex'));
}

const summary = (result) => ({
  address: result.address,
  status: result.status,
  score: result.score,
  valueUsd: result.usd,
  valueIncomplete: result.valuePartial,
  checkedAt: result.checkedAt,
  networks: result.chains.map((c) => (c.ok ? { name: c.name, keySeen: c.seen, sent: c.sent } : { name: c.name, answered: false })),
});

const MAX_WAITING = 20;
const sha = (...parts) => parts.reduce((h, p) => h.update(p), createHash('sha256')).digest('hex').slice(0, 16);
const base64 = (bytes) => Buffer.from(bytes).toString('base64');

// Every report gets two signatures that work in different ways, so one still stands if the other is ever broken.
// `stamp` records a report's fingerprint on Bitcoin. A report is still issued if that can't be done.
export function createSigner({ seedHex = '', file, stamp = async () => [] }) {
  const seed = loadSeed(seedHex, file);
  const ml = ml_dsa65.keygen(seed);
  // The second key is worked out from the same secret, so there is still only one to back up.
  const slh = slh_dsa_sha2_128f.keygen(new Uint8Array(hkdfSync('sha256', seed, '', 'veilcheck slh-dsa-sha2-128f', slh_dsa_sha2_128f.lengths.seed)));
  const keyId = sha(ml.publicKey, slh.publicKey);

  let worker = null;
  let count = 0;
  const waiting = new Map(); // job id -> its promise
  function start() {
    worker = new Worker(new URL('./sign-worker.js', import.meta.url), { workerData: { ml: ml.secretKey, slh: slh.secretKey } });
    const mine = worker;
    const fail = (err) => {
      if (worker !== mine) return;
      worker = null; // a new one starts with the next report
      for (const job of waiting.values()) job.reject(err);
      waiting.clear();
    };
    worker.on('message', ({ id, signatures, error }) => {
      const job = waiting.get(id);
      waiting.delete(id);
      if (!waiting.size) mine.unref();
      error ? job?.reject(new Error(error)) : job?.resolve(signatures);
    });
    worker.on('error', fail);
    worker.on('exit', () => fail(new Error('The signer stopped')));
  }
  const signatures = (payload) =>
    new Promise((resolve, reject) => {
      if (waiting.size >= MAX_WAITING) return reject(Object.assign(new Error('Too many reports at once'), { busy: true }));
      if (!worker) start();
      worker.ref();
      waiting.set(++count, { resolve, reject });
      worker.postMessage({ id: count, payload });
    });

  async function seal(data) {
    // The exact payload text is what gets signed, so it travels as a string.
    // The random number keeps anyone from guessing a report from its public fingerprint.
    const payload = JSON.stringify({ ...data, nonce: randomBytes(16).toString('hex') });
    const [signed, timestamps] = await Promise.all([signatures(payload), stamp(fingerprint(payload)).catch(() => [])]);
    return { format: FORMAT, keyId, payload, signatures: signed, timestamps };
  }
  return {
    key: { keyId, publicKeys: { [ML_DSA]: base64(ml.publicKey), [SLH_DSA]: base64(slh.publicKey) } },
    // Other secrets worked out from the same seed, so there is still only one to back up.
    derive: (label, length) => Buffer.from(hkdfSync('sha256', seed, '', `veilcheck ${label}`, length)),
    sign: (result) => seal(summary(result)),
    signToken: (r) =>
      seal({
        type: 'token',
        address: r.address,
        checkedAt: r.checkedAt,
        notAnswered: r.silent,
        networks: r.tokens.map((n) => ({
          name: n.name,
          token: n.token.name,
          symbol: n.token.symbol,
          result: n.status,
          codeCanChange: n.upgradeable,
          mayHaveMoreControl: n.partial || n.hiddenRoles || n.hiddenUpgrade,
          control: n.holders.map((h) => ({ powers: h.powers, kind: h.kind, address: h.address, key: h.status, direct: h.sure, ...(h.kind === 'shared' && { needed: h.needed, signers: h.total, signersSeen: h.seen }) })),
        })),
      }),
    signMany: (results) => seal({ type: 'bulk', checkedAt: new Date().toISOString(), wallets: results.map(summary) }),
  };
}
