// Posts new changes to a Telegram channel. It stays off until its settings are filled in.
import { describe, pageOf } from './changes.js';

const TICK_MS = 5 * 60_000;
const FRESH_MS = 24 * 60 * 60_000; // older changes aren't news, so they are never posted late
const AT_ONCE = 3; // for each place, every five minutes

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
