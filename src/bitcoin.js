// The Bitcoin check: has an address's public key been revealed on Bitcoin?
// Most addresses only hold a hash of the key until they first spend. Taproot addresses hold the key itself.
import { ripemd160 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { formatAmount, readPrices, valuePoints } from './checker.js';

const EXPLORERS = ['https://blockstream.info/api', 'https://btcscan.org/api', 'https://mempool.space/api'];
const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BECH32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

/* ---- Reading and writing addresses ---- */
const twice = (bytes) => sha256(sha256(bytes));

function fromBase58(text) {
  let n = 0n;
  for (const c of text) {
    const digit = BASE58.indexOf(c);
    if (digit < 0) return null;
    n = n * 58n + BigInt(digit);
  }
  const hex = n.toString(16);
  const zeros = /^1*/.exec(text)[0].length;
  const bytes = Buffer.concat([Buffer.alloc(zeros), Buffer.from(n === 0n ? '' : hex.padStart(hex.length + (hex.length % 2), '0'), 'hex')]);
  if (bytes.length !== 25 || !Buffer.from(twice(bytes.subarray(0, 21))).subarray(0, 4).equals(bytes.subarray(21))) return null;
  return { version: bytes[0], hash: bytes.subarray(1, 21) };
}
function toBase58(version, hash) {
  const body = Buffer.concat([Buffer.from([version]), hash]);
  const bytes = Buffer.concat([body, Buffer.from(twice(body)).subarray(0, 4)]);
  let n = BigInt('0x' + bytes.toString('hex'));
  let text = '';
  for (; n > 0n; n /= 58n) text = BASE58[Number(n % 58n)] + text;
  for (const b of bytes) {
    if (b) break;
    text = '1' + text;
  }
  return text;
}

function polymod(values) {
  let sum = 1;
  for (const v of values) {
    const top = sum >>> 25;
    sum = ((sum & 0x1ffffff) << 5) ^ v;
    [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].forEach((g, i) => (top >>> i) & 1 && (sum ^= g));
  }
  return sum >>> 0;
}
const PREFIX = [3, 3, 0, 2, 3]; // "bc", spread out as the checksum needs it
function regroup(values, from, to, pad) {
  let held = 0;
  let bits = 0;
  const out = [];
  for (const v of values) {
    held = ((held << from) | v) & 0xffff;
    bits += from;
    while (bits >= to) out.push((held >> (bits -= to)) & ((1 << to) - 1));
  }
  if (pad) {
    if (bits) out.push((held << (to - bits)) & ((1 << to) - 1));
  } else if (bits >= from || (held & ((1 << bits) - 1))) return null;
  return out;
}
function fromBech32(text) {
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return null;
  const lower = text.toLowerCase();
  if (!lower.startsWith('bc1') || lower.length > 90) return null;
  const values = [...lower.slice(3)].map((c) => BECH32.indexOf(c));
  if (values.length < 8 || values.includes(-1)) return null;
  const version = values[0];
  if (polymod([...PREFIX, ...values]) !== (version === 0 ? 1 : 0x2bc830a3)) return null;
  const program = regroup(values.slice(1, -6), 5, 8, false);
  return program && { version, program: Buffer.from(program) };
}
function toBech32(hash) {
  const values = [0, ...regroup(hash, 8, 5, true)];
  const sum = polymod([...PREFIX, ...values, 0, 0, 0, 0, 0, 0]) ^ 1;
  return 'bc1' + [...values, ...Array.from({ length: 6 }, (_, i) => (sum >>> (5 * (5 - i))) & 31)].map((v) => BECH32[v]).join('');
}

// What kind of address is this? Null if it isn't a Bitcoin address, or was mistyped.
// `twins` are the other common addresses made from the same key: a sighting there reveals this key too.
export function readBitcoinAddress(input) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (text.length < 26 || text.length > 90) return null;
  const segwit = fromBech32(text);
  if (segwit) {
    const address = text.toLowerCase();
    if (segwit.version === 0 && segwit.program.length === 20) return { address, type: 'segwit', twins: twins(segwit.program).filter((a) => a !== address) };
    if (segwit.version === 0 && segwit.program.length === 32) return { address, type: 'script', twins: [] };
    if (segwit.version === 1 && segwit.program.length === 32) return { address, type: 'taproot', twins: [] };
    return null;
  }
  const old = fromBase58(text);
  if (old?.version === 0) return { address: text, type: 'legacy', twins: twins(old.hash).filter((a) => a !== text) };
  if (old?.version === 5) return { address: text, type: 'script', twins: [] };
  return null;
}
const twins = (hash) => [toBase58(0, hash), toBech32(hash), toBase58(5, ripemd160(sha256(Buffer.concat([Buffer.from([0, 20]), hash]))))];

/* ---- Reading Bitcoin ---- */
async function look(address, fetchFn) {
  let last;
  for (const api of EXPLORERS) {
    try {
      const res = await fetchFn(`${api}/address/${address}`, { redirect: 'error', signal: AbortSignal.timeout(12_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { chain_stats: done, mempool_stats: waiting } = await res.json();
      const sats = done.funded_txo_sum - done.spent_txo_sum;
      const spends = done.spent_txo_count + waiting.spent_txo_count; // a spend that's still waiting shows the key too
      if (!Number.isSafeInteger(sats) || !Number.isSafeInteger(spends)) throw new Error('unreadable answer');
      return { btc: sats / 1e8, spends };
    } catch (err) {
      last = err;
    }
  }
  throw last;
}

export async function checkBitcoin(input, { fetchFn = fetch, prices = readPrices } = {}) {
  const { address, type, twins: others } = readBitcoinAddress(input);
  const [rates, own, ...rest] = await Promise.all([prices(), look(address, fetchFn), ...others.map((a) => look(a, fetchFn).catch(() => null))]);
  const seenAt = others.filter((_, i) => rest[i]?.spends > 0);
  const seen = type === 'taproot' || own.spends > 0 || seenAt.length > 0;
  const status = seen ? 'seen' : rest.includes(null) ? 'unknown' : 'unseen';
  const usd = rates ? own.btc * rates.BTC : 0;
  return {
    address,
    type,
    checkedAt: new Date().toISOString(),
    status,
    why: type === 'taproot' ? 'taproot' : own.spends > 0 ? (type === 'script' ? 'script' : 'spent') : seenAt.length ? 'twin' : null,
    seenAt,
    spends: own.spends,
    score: status === 'seen' ? 60 + valuePoints(usd) : status === 'unseen' ? 5 : null,
    btc: formatAmount(own.btc),
    usd: Math.round(usd),
    valuePartial: !rates,
  };
}
