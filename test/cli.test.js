import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { gunzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { packCli } from '../src/cli.js';

const ME = `0x${'a1'.repeat(20)}`;
const asked = [];
let site;
const ANSWERS = {
  '/api/v1/wallet': { address: ME, status: 'seen', score: 60, keySeenOn: ['robinhood'], notAnswered: [], approximateUsd: 12 },
  '/api/send/check': { to: ME, findings: [{ tone: 'stop', title: 'This is a token’s own contract', text: 'Lost for good.' }] },
};
before(async () => {
  site = createServer((req, res) => {
    asked.push(req.url);
    const path = req.url.split('?')[0];
    if (path === '/api/approvals') {
      // Sent in pieces that don't match the lines, with a token name that tries to rewrite the screen
      const text = `{"step":"finding"}\n${JSON.stringify({ result: { address: ME, approvals: [{ kind: 'token', symbol: 'BAD\u001b[2J\u202eX', amount: 'unlimited', held: '1', spender: ME, person: true, own: true }], from: null, unread: 0 } })}\n`;
      res.write(text.slice(0, 30));
      return setTimeout(() => res.end(text.slice(30)), 20);
    }
    res.statusCode = ANSWERS[path] ? 200 : 429;
    res.end(JSON.stringify(ANSWERS[path] ?? { error: 'You’re checking too quickly.' }));
  });
  await new Promise((done) => site.listen(0, done));
});
after(() => site.close());

const run = (...args) =>
  new Promise((done) => {
    const child = spawn(process.execPath, ['cli/veilcheck.mjs', ...args], { env: { ...process.env, VEILCHECK_URL: `http://localhost:${site.address().port}` } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.stdin.end();
    child.on('close', (code) => done({ out, err, code }));
  });

test('the terminal version shows a wallet, and prints JSON when asked', async () => {
  const plain = await run(ME);
  assert.match(plain.out, /Your key is already public/);
  assert.match(plain.out, /60 out of 100/);
  assert.equal(plain.code, 0);
  assert.equal(JSON.parse((await run('wallet', ME, '--json')).out).score, 60);
});

test('it ends with 2 when an address should not be paid, and 1 when it cannot finish', async () => {
  const stop = await run('send', ME);
  assert.match(stop.out, /Don’t send to this address/);
  assert.equal(stop.code, 2);
  const busy = await run('token', ME);
  assert.match(busy.err, /too quickly/);
  assert.equal(busy.code, 1);
});

test('a token name cannot control the terminal', async () => {
  const { out } = await run('approvals', ME);
  assert.match(out, /1 approval is still open/);
  assert.doesNotMatch(out, /[\u001b\u202e]/);
});

test('it never sends something that looks like a secret', async () => {
  const before = asked.length;
  const phrase = 'one two three four five six seven eight nine ten eleven twelve'.split(' ');
  for (const args of [['cd'.repeat(32)], ['wallet', `0x${'cd'.repeat(32)}`], ['send', ME, '--from', 'cd'.repeat(32)], phrase, [phrase.join(' ')]]) {
    const { err, code } = await run(...args);
    assert.match(err, /private key or a seed phrase/);
    assert.doesNotMatch(err, /cdcd|eleven/);
    assert.equal(code, 1);
  }
  assert.equal(asked.length, before);
});

test('the archive holds the script and is the same every time', async () => {
  const [a, b] = await Promise.all([packCli(), packCli()]);
  assert.deepEqual(a.archive, b.archive);
  const tar = gunzipSync(a.archive);
  assert.equal(tar.length % 512, 0);
  assert.ok(tar.includes('package/package.json') && tar.includes(a.script));
  assert.ok(a.script.toString().startsWith('#!/usr/bin/env node\n'));
});
