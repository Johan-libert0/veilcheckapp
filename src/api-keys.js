// API keys for holders. A key holds the wallet's address and the time it was made, sealed with a secret,
// so nothing has to be stored for it to work. The balance behind it is read again while it's used.
import { createHmac, timingSafeEqual } from 'node:crypto';

const DAYS = 90;
const SEAL = 16;

export function createApiKeys({ secret, db, now = Date.now }) {
  const seal = (body) => createHmac('sha256', secret).update(body).digest().subarray(0, SEAL);
  const seconds = () => Math.floor(now() / 1000);
  return {
    // A new key replaces the wallet's earlier ones.
    make(address) {
      const last = db.kept(`api-key ${address}`) ?? 0;
      const issued = Math.max(seconds(), last + 1);
      const body = Buffer.alloc(24);
      body.write(address.slice(2), 'hex');
      body.writeUInt32BE(issued, 20);
      db.keep(`api-key ${address}`, issued);
      return { key: 'vc_' + Buffer.concat([body, seal(body)]).toString('base64url'), until: new Date((issued + DAYS * 86_400) * 1000).toISOString() };
    },
    // The wallet a key belongs to, or null if it's wrong, replaced or too old.
    who(key) {
      if (!/^vc_[\w-]{54}$/.test(key)) return null;
      const bytes = Buffer.from(key.slice(3), 'base64url');
      const body = bytes.subarray(0, 24);
      if (!timingSafeEqual(seal(body), bytes.subarray(24))) return null;
      const address = '0x' + body.subarray(0, 20).toString('hex');
      const issued = body.readUInt32BE(20);
      if (issued + DAYS * 86_400 < seconds() || issued < (db.kept(`api-key ${address}`) ?? 0)) return null;
      return address;
    },
  };
}
