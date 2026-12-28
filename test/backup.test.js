// The outside backup, the widget, and what search engines and wrong links get.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createBackup, lock, unlock } from '../src/backup.js';
import { openDb } from '../src/db.js';
import { drawWidget } from '../src/widget.js';

// A pretend storage service. `down` makes it refuse everything that `down` returns true for.
function store() {
  const kept = new Map();
  const self = {
    kept,
    down: () => false,
    async fetchFn(url, { headers, body }) {
      const [name, key, value] = JSON.parse(body);
      assert.equal(headers.authorization, 'Bearer secret');
      if (self.down(name, key)) return { ok: false, status: 500, json: async () => ({ error: 'no' }) };
      let result = 'OK';
      if (name === 'GET') result = kept.get(key) ?? null;
      if (name === 'SET') kept.set(key, value);
      if (name === 'DEL') JSON.parse(body).slice(1).forEach((k) => kept.delete(k));
      return { ok: true, status: 200, json: async () => ({ result }) };
    },
  };
  return self;
}
const quiet = { log() {}, error() {} };
const key = randomBytes(32);
function place(t) {
  const dir = mkdtempSync(join(tmpdir(), 'veilcheck-'));
  const open = [];
  t.after(() => {
    open.forEach((db) => db.close());
    rmSync(dir, { recursive: true, force: true });
  });
  const server = (name, service, o = {}) => {
    const at = join(dir, name);
    const backup = createBackup({ url: 'https://store.example', token: 'secret', key, file: join(at, 'veilcheck.db'), fetchFn: service.fetchFn, log: quiet, pause: 1, ...o });
    const start = () => {
      const db = openDb(at);
      open.push(db);
      backup.start(db);
      return db;
    };
    return { backup, start, file: join(at, 'veilcheck.db') };
  };
  return server;
}

test('a locked copy opens only with its own key, and only when whole', () => {
  const locked = lock(Buffer.from('hello'), key);
  assert.equal(unlock(locked, key).toString(), 'hello');
  assert.throws(() => unlock(locked, randomBytes(32)));
  locked[locked.length - 1] ^= 1;
  assert.throws(() => unlock(locked, key));
});

test('data comes back on an empty server, in more than one piece when it is large', async (t) => {
  const service = store();
  const server = place(t);
  const one = server('one', service);
  assert.equal(await one.backup.restore(), false);
  const db = one.start();
  db.putScore('0xa', '2026-12-25', 40, 'unseen');
  db.cache('answer', 'made again when needed');
  db.saveExposure('2026-12-24', { a: 1 }, ['old']);
  db.saveExposure('2026-12-25', { a: 2 }, ['new']);
  db.keep('big', randomBytes(900_000).toString('base64'));
  assert.equal(await one.backup.save(), true);
  assert.equal(await one.backup.save(), false); // nothing changed since
  assert.equal(service.kept.size > 2, true);
  assert.equal(existsSync(`${one.file}.copy`), false);
  assert.equal([...service.kept.values()].some((v) => v.includes('unseen')), false);
  const pieces = service.kept.size;
  db.putScore('0xa', '2026-12-26', 41, 'unseen');
  await one.backup.stop();
  assert.equal(service.kept.size, pieces); // the older copy was cleared away

  const two = server('two', service);
  assert.equal(await two.backup.restore(), true);
  const back = two.start();
  assert.deepEqual(back.scoreDays('0xa').map((d) => d.score), [40, 41]);
  assert.equal(back.cached('answer'), undefined);
  assert.deepEqual([back.exposureDays().length, back.exposureWallets('2026-12-24'), back.exposureWallets('2026-12-25')], [2, [], ['new']]);
  assert.equal(db.cached('answer'), 'made again when needed'); // the live database wasn't trimmed

  // A database that is already there is never replaced.
  assert.equal(await two.backup.restore(), false);
});

test('a good copy is never replaced after it could not be read', async (t) => {
  const service = store();
  const server = place(t);
  const one = server('one', service);
  await one.backup.restore();
  one.start().keep('a', 1);
  await one.backup.save();
  const good = new Map(service.kept);

  const other = server('other', service, { key: randomBytes(32) });
  assert.equal(await other.backup.restore(), false);
  other.start().keep('a', 2);
  assert.equal(await other.backup.save(), false);

  service.down = () => true;
  const cut = server('cut', service);
  assert.equal(await cut.backup.restore(), false);
  service.down = () => false;
  cut.start().keep('a', 3);
  assert.equal(await cut.backup.save(), false);
  assert.deepEqual(service.kept, good);

  // Half a new copy doesn't count, and is cleared away.
  const next = server('one', service);
  await next.backup.restore();
  next.start().keep('big', randomBytes(900_000).toString('base64'));
  service.down = (name, k) => name === 'SET' && k.endsWith(':1');
  assert.equal(await next.backup.save(), false);
  assert.deepEqual(service.kept, good);
});

test('the widget shows the result, and a name can never add code to it', () => {
  const address = '0x' + 'a'.repeat(40);
  const options = { address, link: `https://veilcheck.xyz/token/${address}` };
  const full = drawWidget({ symbol: '<script>alert(1)</script>"', status: 'seen', score: 70, checkedAt: '2026-12-26T10:00:00Z', days: [['2026-12-25', 60], ['2026-12-26', 70]] }, options);
  assert.doesNotMatch(full, /<script|alert\(/);
  for (const part of ['Controlling key seen', '<b>70</b>', 'width:70%', '26 Dec 2026', 'Score 60 on 25 December 2026, and 70 on 26 December 2026', options.link]) assert.ok(full.includes(part), part);
  const waiting = drawWidget({ status: 'waiting' }, options);
  assert.match(waiting, /http-equiv="refresh"/);
  assert.doesNotMatch(waiting, /class="(score|line|bar)"|undefined|null/);
  assert.doesNotMatch(drawWidget({ symbol: 'A', status: 'none', score: 5, days: [['2026-12-26', 5]], checkedAt: '2026-12-26T10:00:00Z' }, options), /class="line"|refresh/); // one day is not a line
});

test('search files, wrong links and frames', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'veilcheck-'));
  const port = 3000 + Math.floor(Math.random() * 20_000) + 10_000;
  const site = `http://localhost:${port}`;
  // Every network is pointed at a closed port, so nothing outside is asked.
  const nowhere = Object.fromEntries(['ROBINHOOD', 'ETHEREUM', 'BASE', 'ARBITRUM', 'UNICHAIN', 'LINEA'].map((n) => [`RPC_${n}`, 'http://127.0.0.1:9']));
  const blank = Object.fromEntries(['VEILCHECK_BOT_TOKEN', 'VEILCHECK_CHANNEL', 'VEILCHECK_X_API_KEY', 'VEILCHECK_BACKUP_URL', 'VEILCHECK_BACKUP_TOKEN', 'ANTHROPIC_API_KEY', 'HOLDER_TOKEN'].map((n) => [n, '']));
  const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, ...nowhere, ...blank, PORT: port, HOST: '127.0.0.1', DATA_DIR: dir, SITE_URL: site, FIND_TOKENS: 'false' }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(async () => {
    const ended = new Promise((done) => child.once('exit', done));
    child.kill();
    await ended;
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await new Promise((done, fail) => {
    child.stdout.on('data', (d) => String(d).includes('is running') && done());
    child.once('exit', () => fail(new Error('the server stopped')));
  });
  const get = async (path, accept = 'text/html') => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`, { headers: { accept }, redirect: 'manual' });
    return { status: res.status, type: res.headers.get('content-type'), csp: res.headers.get('content-security-policy'), text: await res.text() };
  };

  assert.match((await get('/robots.txt')).text, new RegExp(`Sitemap: ${site}/sitemap.xml`));
  const map = await get('/sitemap.xml');
  assert.match(map.type, /xml/);
  const paths = [...map.text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1].replace(site, ''));
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.some((p) => p.startsWith('/token/0x')));
  for (const path of paths) {
    const page = await get(path);
    assert.equal(page.status, 200, path);
    assert.ok(page.text.includes(`<link rel="canonical" href="${site}${path}">`), path);
  }

  const missing = await get('/no-such-page');
  assert.equal(missing.status, 404);
  assert.match(missing.text, /noindex[\s\S]*There’s no page at this address/);
  assert.doesNotMatch(missing.text, /<!-- (preview|top bar|pages) -->|canonical/);
  for (const [path, accept] of [['/no-such-page', '*/*'], ['/api/nothing', 'text/html']]) {
    const answer = await get(path, accept);
    assert.deepEqual([answer.status, JSON.parse(answer.text)], [404, { error: 'Not found' }]);
  }

  const token = paths.find((p) => p.startsWith('/token/')).slice(7);
  const widget = await get(`/widget/${token}`);
  assert.equal(widget.status, 200);
  assert.match(widget.csp, /frame-ancestors \*/);
  assert.match(missing.csp, /frame-ancestors 'none'/);
  assert.match((await get(`/token/${token}`)).csp, /frame-ancestors 'none'/);
  assert.equal((await get('/widget/0x123')).status, 404);
});
