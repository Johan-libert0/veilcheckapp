// Sends browser notifications (Web Push). The message is empty, so push services never learn what was being watched.
import { p256 } from '@noble/curves/nist.js';

// The only places alerts are sent, so a made-up subscription can't point our server elsewhere.
const SERVICES = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[\w-]+\.notify\.windows\.com$/, /^web\.push\.apple\.com$/];

export function isEndpoint(value) {
  if (typeof value !== 'string' || value.length > 1000 || !URL.canParse(value)) return false;
  const { protocol, hostname, port, username } = new URL(value);
  return protocol === 'https:' && !port && !username && SERVICES.some((s) => s.test(hostname));
}

const encode = (data) => Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)).toString('base64url');

// `seed` is 48 secret bytes. The same seed always gives the same key, so alerts keep working after a restart.
export function createPush({ seed, contact, fetchFn = fetch, now = Date.now }) {
  const secret = p256.utils.randomSecretKey(new Uint8Array(seed));
  const key = Buffer.from(p256.getPublicKey(secret, false)).toString('base64url');
  return {
    key,
    // 'sent', or 'gone' when the browser no longer wants alerts. Throws if it should be tried again.
    async send(endpoint) {
      const body = `${encode({ typ: 'JWT', alg: 'ES256' })}.${encode({ aud: new URL(endpoint).origin, exp: Math.floor(now() / 1000) + 12 * 3600, sub: contact })}`;
      const signature = Buffer.from(p256.sign(new TextEncoder().encode(body), secret)).toString('base64url');
      const res = await fetchFn(endpoint, {
        method: 'POST',
        headers: { authorization: `vapid t=${body}.${signature}, k=${key}`, ttl: '86400' },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (res.ok) return 'sent';
      if (res.status === 404 || res.status === 410) return 'gone';
      throw new Error(`The push service answered ${res.status}`);
    },
  };
}
