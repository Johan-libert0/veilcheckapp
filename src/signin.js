// Lets a holder prove a wallet is theirs by signing a free text message (the "Sign-In with Ethereum" format).
// Messages and sign-ins are kept in memory only, and end when the server restarts.
import { randomBytes } from 'node:crypto';
import { secp256k1 } from '@noble/curves/secp256k1.js';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { TOKEN_NETWORK } from './token-network.js';

const MESSAGE_MS = 10 * 60_000;
const SESSION_MS = 24 * 3_600_000;
const MOST = 10_000;

const hex = (bytes) => Buffer.from(bytes).toString('hex');

export function checksum(address) {
  const plain = address.slice(2).toLowerCase();
  const hash = hex(keccak_256(Buffer.from(plain)));
  return '0x' + [...plain].map((c, i) => (parseInt(hash[i], 16) >= 8 ? c.toUpperCase() : c)).join('');
}

const digest = (message) => {
  const text = Buffer.from(message, 'utf8');
  return keccak_256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${text.length}`), text]));
};

// Which address signed this message? Null if the signature isn't valid.
export function signerOf(message, signature) {
  if (typeof signature !== 'string' || !/^0x[0-9a-fA-F]{130}$/.test(signature)) return null;
  const bytes = Buffer.from(signature.slice(2), 'hex');
  const recovery = bytes[64] >= 27 ? bytes[64] - 27 : bytes[64];
  if (recovery > 1) return null;
  try {
    const key = secp256k1.recoverPublicKey(Buffer.concat([Buffer.from([recovery]), bytes.subarray(0, 64)]), digest(message), { prehash: false });
    const full = secp256k1.Point.fromBytes(key).toBytes(false);
    return '0x' + hex(keccak_256(full.subarray(1)).subarray(12));
  } catch {
    return null;
  }
}

// Things that expire, with a limit so they can't fill the server's memory.
function store(lifetime, now) {
  const items = new Map();
  return {
    add(value) {
      for (const [key, item] of items) {
        if (item.until > now() && items.size < MOST) break; // oldest first, so the rest are newer
        items.delete(key);
      }
      const key = randomBytes(24).toString('hex');
      items.set(key, { value, until: now() + lifetime });
      return key;
    },
    get(key) {
      const item = items.get(key);
      return item && item.until > now() ? item.value : undefined;
    },
    take(key) {
      const value = this.get(key);
      items.delete(key);
      return value;
    },
  };
}

export function createSignin({ origin, chainId = TOKEN_NETWORK.chainId, now = Date.now }) {
  const messages = store(MESSAGE_MS, now);
  const sessions = store(SESSION_MS, now);
  return {
    // The text the holder signs. It names this site, so a copy of it on another site stands out.
    start(address) {
      const pending = { address: address.toLowerCase() };
      const id = messages.add(pending);
      const issued = new Date(now());
      pending.message = `${new URL(origin).host} wants you to sign in with your Ethereum account:
${checksum(address)}

Sign in to VeilCheck and use your holder perks. Signing is free, moves no money and approves no spending.

URI: ${origin}
Version: 1
Chain ID: ${chainId}
Nonce: ${id.slice(0, 16)}
Issued At: ${issued.toISOString()}
Expiration Time: ${new Date(issued.getTime() + MESSAGE_MS).toISOString()}`;
      return { id, message: pending.message };
    },
    // Each message works once.
    finish(id, signature) {
      const pending = typeof id === 'string' ? messages.take(id) : undefined;
      if (!pending || signerOf(pending.message, signature) !== pending.address) return null;
      return { session: sessions.add(pending.address), address: pending.address, seconds: SESSION_MS / 1000 };
    },
    who: (session) => sessions.get(session),
    end: (session) => sessions.take(session),
  };
}
