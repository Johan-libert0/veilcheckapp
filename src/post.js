// Posts new changes to X and to a Telegram channel. Each one stays off until its keys are set.
import { createHmac, randomBytes } from 'node:crypto';
import { describe, pageOf } from './changes.js';

const TICK_MS = 5 * 60_000;
const FRESH_MS = 24 * 60 * 60_000; // older changes aren't news, so they are never posted late
const AT_ONCE = 3; // for each place, every five minutes

const encode = (text) => encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
// OAuth 1.0a, which X asks for when an account posts for itself. The JSON body isn't part of the signature.
export function oauthHeader({ url, method, keys, nonce = randomBytes(16).toString('hex'), time = Math.floor(Date.now() / 1000) }) {
  const values = {
    oauth_consumer_key: keys.apiKey,
    oauth_nonce: nonce,
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: String(time),
    oauth_token: keys.token,
    oauth_version: '1.0',
  };
  const pairs = Object.keys(values).sort().map((k) => `${encode(k)}=${encode(values[k])}`).join('&');
  const signature = createHmac('sha1', `${encode(keys.apiSecret)}&${encode(keys.tokenSecret)}`).update([method, encode(url), encode(pairs)].join('&')).digest('base64');
  return `OAuth ${Object.entries({ ...values, oauth_signature: signature }).map(([k, v]) => `${encode(k)}="${encode(v)}"`).join(', ')}`;
}

export function postToX(keys, fetchFn = fetch) {
  const url = 'https://api.x.com/2/tweets';
  return async (text) => {
    const res = await fetchFn(url, { method: 'POST', headers: { authorization: oauthHeader({ url, method: 'POST', keys }), 'content-type': 'application/json' }, body: JSON.stringify({ text }), signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`X answered ${res.status}`);
  };
}

export function postText(change, site) {
  const { title, text } = describe(change);
  return `${title}\n\n${text}\n\n${site}${pageOf(change)}`;
}

// `targets` is a list of { name, send }.
export function createPoster({ db, targets, site, now = Date.now, log = console }) {
  let running = null;
  let timer;
  async function run() {
    const since = new Date(now() - FRESH_MS).toISOString();
    for (const { name, send } of targets) {
      for (const change of db.unposted(name, since, AT_ONCE)) {
        try {
          await send(postText(change, site));
        } catch (err) {
          log.error(`  Posting to ${name}: ${err.message}`);
          if (err.name !== 'TimeoutError') break; // tried again in five minutes. After a timeout it may already be there, so it isn't sent twice
        }
        db.posted(change.id, name);
      }
    }
  }
  const tick = () => (running ??= run().catch((err) => log.error(err)).finally(() => (running = null)));
  return {
    tick,
    start() {
      if (targets.length) timer = setInterval(tick, TICK_MS);
    },
    stop: () => clearInterval(timer),
  };
}
