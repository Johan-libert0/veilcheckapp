// A copy of the database kept outside this server, for hosts that erase their files on every restart.
// It is locked with a key worked out from the signing seed before it leaves, so the storage service only ever holds scrambled bytes.
// Works with any service that takes Redis commands over the web the way Upstash does: a JSON list in, { result } out.
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { gunzip, gzip } from 'node:zlib';

const LATEST = 'veilcheck:latest'; // names the newest full copy
const PIECE = 700_000; // characters. Free plans refuse requests much larger than this
const EVERY = 10 * 60_000;

export function lock(bytes, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
export function unlock(bytes, key) {
  const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12), { authTagLength: 16 });
  decipher.setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]); // throws if one byte is wrong
}

export function createBackup({ url, token, key, file, fetchFn = fetch, log = console, pause = 2000, timeout = 15_000 }) {
  let db = null;
  let timer;
  let saved = null; // how many changes the database had seen when it was last copied
  let safe = false; // copies are only sent once we know they can't replace a good one we failed to read
  let running = Promise.resolve();

  async function command(...parts) {
    const res = await fetchFn(url, { method: 'POST', redirect: 'error', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(parts), signal: AbortSignal.timeout(timeout) });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok || answer.error || !('result' in answer)) throw new Error(`the storage service answered ${res.status}`);
    return answer.result;
  }
  const names = ({ id, pieces }) => Array.from({ length: pieces }, (_, i) => `veilcheck:${id}:${i}`);
  const latest = async () => JSON.parse((await command('GET', LATEST)) ?? 'null');

  async function read() {
    const about = await latest();
    if (!about) return null;
    const pieces = [];
    for (const name of names(about)) pieces.push(await command('GET', name));
    if (pieces.some((p) => typeof p !== 'string')) throw new Error('part of the copy is missing');
    return { at: about.at, bytes: await promisify(gunzip)(unlock(Buffer.from(pieces.join(''), 'base64'), key)) };
  }

  // Run before the database is opened. A database that is already here is always kept.
  async function restore(tries = 3) {
    const here = existsSync(file);
    for (let i = 1; ; i++) {
      try {
        const copy = await read();
        safe = true;
        if (here || !copy) {
          log.log(`  Backup: on (${copy ? `newest copy from ${copy.at}` : 'no copy yet'})`);
          return false;
        }
        await mkdir(dirname(file), { recursive: true });
        await writeFile(`${file}.part`, copy.bytes);
        await rename(`${file}.part`, file);
        log.log(`  Backup: on, and the copy from ${copy.at} was put back`);
        return true;
      } catch (err) {
        if (i < tries) {
          await new Promise((done) => setTimeout(done, pause * i));
          continue;
        }
        safe = false;
        log.error(`  Backup: OFF until the next restart, because the last copy couldn’t be read (${err.message}). It was left as it is.`);
        return false;
      }
    }
  }

  async function send() {
    const changes = db.changesMade();
    if (changes === saved) return false;
    const path = `${file}.copy`;
    let text;
    try {
      await rm(path, { force: true });
      db.copyTo(path);
      text = lock(await promisify(gzip)(await readFile(path)), key).toString('base64');
    } finally {
      await rm(path, { force: true });
    }
    const before = await latest();
    const about = { id: randomBytes(6).toString('hex'), pieces: Math.ceil(text.length / PIECE), at: new Date().toISOString() };
    try {
      for (const [i, name] of names(about).entries()) await command('SET', name, text.slice(i * PIECE, (i + 1) * PIECE));
    } catch (err) {
      await command('DEL', ...names(about)).catch(() => {}); // don't leave half a copy behind
      throw err;
    }
    await command('SET', LATEST, JSON.stringify(about)); // the new copy only counts once all of it has arrived
    saved = changes;
    if (before) await command('DEL', ...names(before)).catch(() => {}); // the old one is only taking up room
    return true;
  }
  // One at a time. Resolves to whether a new copy was sent.
  async function save() {
    if (!safe || !db) return false;
    running = running.then(send).catch((err) => {
      log.error(`Backup: a copy couldn’t be saved (${err.message}). Trying again later.`);
      return false;
    });
    return running;
  }

  return {
    restore,
    save,
    start(database) {
      db = database;
      timer = setInterval(save, EVERY);
      timer.unref();
    },
    // One last copy before the server stops, if the service answers in time.
    async stop(most = 20_000) {
      clearInterval(timer);
      await Promise.race([save(), new Promise((done) => setTimeout(done, most).unref())]);
    },
  };
}
