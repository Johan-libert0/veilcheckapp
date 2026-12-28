// A practice token launch on your own computer: npm run rehearsal, then open http://localhost:3001/rewards
// It uses a pretend token that every wallet "holds", and its own data folder that is deleted afterwards.
// Wallet checks still read the real networks. The balance and price below are for practice only.
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOT } from '../src/config.js';
import { TOKEN_NETWORK } from '../src/token-network.js';

const PORT = 3001;
const TOKEN = '0x00000000000000000000000000000000507ac71c';
const real = TOKEN_NETWORK.rpcs[0];
const word = (n) => BigInt(n).toString(16).padStart(64, '0');
const name = Buffer.from('PRACTICE').toString('hex').padEnd(64, '0');

const chain = createServer(async (req, res) => {
  let body = '';
  for await (const part of req) body += part;
  const { method, params } = JSON.parse(body);
  let answer;
  if (method === 'eth_call' && params[0].to === TOKEN) {
    const what = params[0].data.slice(0, 10);
    const result = '0x' + (what === '0x313ce567' ? word(18) : what === '0x95d89b41' ? word(32) + word(8) + name : word(5000n * 10n ** 18n));
    answer = JSON.stringify({ jsonrpc: '2.0', id: 1, result });
  } else answer = await fetch(real, { method: 'POST', headers: { 'content-type': 'application/json' }, body }).then((r) => r.text()).catch(() => '{}');
  res.setHeader('content-type', 'application/json');
  res.end(answer);
});

chain.listen(0, '127.0.0.1', () => {
  const data = mkdtempSync(join(tmpdir(), 'veilcheck-rehearsal-'));
  const votes = join(data, 'votes.json');
  const later = (minutes) => new Date(Date.now() + minutes * 60_000).toISOString();
  writeFileSync(votes, JSON.stringify([
    { id: 'practice', question: 'Practice vote: which comes first?', details: 'This is only a rehearsal. It closes 10 minutes after the start.', options: ['Option one', 'Option two'], opens: later(-1), closes: later(10) },
  ]));
  const server = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    stdio: 'inherit',
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      SITE_URL: '',
      DATA_DIR: data,
      VOTES_FILE: votes,
      RPC_ROBINHOOD: `http://127.0.0.1:${chain.address().port}`,
      HOLDER_TOKEN: TOKEN,
      HOLDER_MINIMUM_ETH: '0.015',
      PRACTICE_PRICE: '0.00003', // in ETH
      HOLDER_BULK_PER_DAY: '15',
      VOTE_COUNTING: 'tokens',
    },
  });
  console.log(`\nPRACTICE LAUNCH: open http://localhost:${PORT}/rewards. Press Ctrl+C to stop.\n`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill());
  server.on('exit', () => {
    rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    process.exit(0);
  });
});
