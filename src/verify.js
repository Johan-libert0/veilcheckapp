// Checks a signed report. Runs in the browser (bundled to public/vendor/verify.js) and in tests.
import { ripemd160, sha1 } from '@noble/hashes/legacy.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';
import { slh_dsa_sha2_128f } from '@noble/post-quantum/slh-dsa.js';

export const ML_DSA = 'ML-DSA-65';
export const SLH_DSA = 'SLH-DSA-SHA2-128f';
export const FORMAT = 'veilcheck-report-v1';
const encode = (text) => new TextEncoder().encode(text);
export const CONTEXT = encode(FORMAT);

export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
export const toBase64 = (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
export const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

// What gets recorded on Bitcoin: a fingerprint of the exact signed text.
export const fingerprint = (payload) => sha256(encode(payload));

// Returns { valid, reason?, report?, signatures? }
export function verifyReport(file, key) {
  const signatures = file?.signatures;
  const needed = [ML_DSA, SLH_DSA];
  if (file?.format !== FORMAT || typeof file.payload !== 'string' || !needed.every((name) => typeof signatures?.[name] === 'string')) {
    return { valid: false, reason: 'format' };
  }
  if (file.keyId !== key.keyId) return { valid: false, reason: 'key' };
  try {
    const text = encode(file.payload);
    const good = (scheme, name) => scheme.verify(fromBase64(signatures[name]), text, fromBase64(key.publicKeys[name]), { context: CONTEXT });
    const ok = good(ml_dsa65, ML_DSA) && good(slh_dsa_sha2_128f, SLH_DSA);
    return ok ? { valid: true, report: JSON.parse(file.payload), signatures: needed } : { valid: false, reason: 'signature' };
  } catch {
    return { valid: false, reason: 'signature' };
  }
}

/* ---- OpenTimestamps proofs ---- */
// A proof is a list of steps that turn a fingerprint into the number stored in a Bitcoin block.
const BITCOIN = '0588960d73d71901';
const PENDING = '83dfe30d2ef90c8e';
const MAX_PROOF = 20_000;

// Follows every path through a proof. Returns where each one ends: in a Bitcoin block, or waiting at a calendar.
export function readProof(proof, start) {
  if (proof.length > MAX_PROOF) throw new Error('The proof is too long.');
  let at = 0;
  const byte = () => {
    if (at >= proof.length) throw new Error('The proof is cut short.');
    return proof[at++];
  };
  const number = () => {
    let value = 0;
    for (let place = 1; ; place *= 128) {
      const b = byte();
      value += (b & 127) * place;
      if (b < 128) return value;
      if (place > 2 ** 35) throw new Error('A number in the proof is too big.');
    }
  };
  const take = (length) => {
    if (at + length > proof.length) throw new Error('The proof is cut short.');
    return proof.slice(at, (at += length));
  };
  const join = (a, b) => {
    if (a.length + b.length > 4096) throw new Error('A step in the proof is too long.');
    return Uint8Array.from([...a, ...b]);
  };
  const ends = [];
  const walk = (message, depth) => {
    if (depth > 64) throw new Error('The proof splits too many times.');
    for (;;) {
      const from = at;
      let tag = byte();
      const split = tag === 0xff;
      if (split) tag = byte();
      let next = null;
      if (tag === 0x00) {
        const kind = toHex(take(8));
        const body = take(number());
        const outer = at;
        if (kind === BITCOIN || kind === PENDING) {
          // The body is a number, or a length and then a web address.
          let i = 0, value = 0;
          for (let place = 1; ; place *= 128) {
            if (i >= body.length || place > 2 ** 35) throw new Error('The proof is damaged.');
            value += (body[i] & 127) * place;
            if (body[i++] < 128) break;
          }
          if (kind === BITCOIN) ends.push({ type: 'bitcoin', height: value, message });
          else ends.push({ type: 'pending', calendar: new TextDecoder().decode(body.slice(i, i + value)), message, from, last: !split && outer === proof.length });
        }
      } else if (tag === 0xf0) next = join(message, take(number()));
      else if (tag === 0xf1) next = join(take(number()), message);
      else if (tag === 0x08) next = sha256(message);
      else if (tag === 0x03) next = ripemd160(message);
      else if (tag === 0x02) next = sha1(message);
      else throw new Error('The proof uses a step we don’t know.');
      if (split) {
        if (next) walk(next, depth + 1);
      } else if (next) message = next;
      else return;
    }
  };
  walk(start, 0);
  return ends;
}

// Finds a report's Bitcoin record. `look` asks a calendar for the rest of a proof, and `block` reads a Bitcoin block.
// Returns { state: 'none' | 'waiting' | 'confirmed' | 'wrong' | 'unreachable', height?, time?, proofs? }
export async function findRecord(file, { look, block }) {
  if (!Array.isArray(file.timestamps) || !file.timestamps.length) return { state: 'none' };
  const start = fingerprint(file.payload);
  const found = [];
  let waiting = false, wrong = false, unreachable = false;
  const proofs = await Promise.all(file.timestamps.slice(0, 4).map(async (text) => {
    try {
      let proof = fromBase64(text);
      let ends = readProof(proof, start);
      const pending = ends.find((e) => e.type === 'pending');
      if (pending && !ends.some((e) => e.type === 'bitcoin')) {
        let rest;
        try {
          rest = await look(pending.calendar, toHex(pending.message));
        } catch {
          unreachable = true;
          return text;
        }
        if (!rest) {
          waiting = true;
          return text;
        }
        rest = fromBase64(rest);
        ends = readProof(rest, pending.message);
        if (pending.last) proof = Uint8Array.from([...proof.slice(0, pending.from), ...rest]);
      }
      for (const end of ends.filter((e) => e.type === 'bitcoin')) {
        let real;
        try {
          real = await block(end.height);
        } catch {
          unreachable = true;
          continue;
        }
        // Bitcoin shows this number with its bytes in reverse.
        if (toHex(end.message.slice().reverse()) === real.merkleRoot) found.push({ height: end.height, time: real.time });
        else wrong = true;
      }
      return toBase64(proof);
    } catch {
      wrong = true;
      return text;
    }
  }));
  if (found.length) return { state: 'confirmed', ...found.sort((a, b) => a.height - b.height)[0], proofs };
  return { state: wrong ? 'wrong' : waiting ? 'waiting' : unreachable ? 'unreachable' : 'wrong' };
}
