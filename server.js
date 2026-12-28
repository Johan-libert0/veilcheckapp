import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { gzipSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { createActivity } from './src/activity.js';
import { createApprovals } from './src/approvals.js';
import { createSendCheck } from './src/send-check.js';
import { config, ROOT } from './src/config.js';
import { TOKEN_NETWORK } from './src/token-network.js';
import { checkMany, MAX_BULK, oncePerDay, parseAddresses } from './src/bulk.js';
import { packCli } from './src/cli.js';
import { checkOnRobinhood, checkWallet, isAddress } from './src/checker.js';
import { createApiKeys } from './src/api-keys.js';
import { checkBitcoin, readBitcoinAddress } from './src/bitcoin.js';
import { createBackup } from './src/backup.js';
import { drawBadge } from './src/badge.js';
import { countCard, resultCard, tokenCard } from './src/cards.js';
import { atom, plainName, publicChange } from './src/changes.js';
import { openDb } from './src/db.js';
import { createDiscovery } from './src/discover.js';
import { AiUnavailable, createExplainer } from './src/explain.js';
import { createExposure, largeWallets } from './src/exposure.js';
import { readName, resolveName } from './src/names.js';
import { createPoster, postToX } from './src/post.js';
import { createScores, tokens as projects } from './src/project-scores.js';
import { buildProof } from './src/proof.js';
import { createPush, isEndpoint } from './src/push.js';
import { footerNav, renderPage, isApp, topBar } from './src/pages.js';
import { createSignin } from './src/signin.js';
import { createAnchors } from './src/anchor.js';
import { createSigner } from './src/signer.js';
import { stage } from './src/stage.js';
import { createTelegram, stateWords } from './src/telegram.js';
import { missingSettings, openToken } from './src/token.js';
import { scoreNetwork } from './src/token-score.js';
import { checkToken, readKey } from './src/tokencheck.js';
import { createVotes } from './src/votes.js';
import { drawWidget } from './src/widget.js';
import { createWatch, few, MOST_ALERTS, tokenState } from './src/watch.js';

// Node gives up on a connection after a quarter of a second. Small servers need longer, above all while starting.
setDefaultAutoSelectFamilyAttemptTimeout(3000);

const PUBLIC = join(ROOT, 'public');
const cli = await packCli();
const PAGES = { '/': 'index.html', '/app': 'app.html', '/verify': 'verify.html', '/exposure': 'exposure.html', '/rewards': 'rewards.html', '/token': 'token.html', '/bulk': 'bulk.html', '/how': 'how.html', '/scores': 'scores.html', '/chain-exposure': 'chain-exposure.html', '/move': 'move.html', '/badge': 'badge.html', '/bitcoin': 'bitcoin.html', '/watch': 'watch.html', '/proof': 'proof.html', '/changes': 'changes.html', '/stats': 'stats.html', '/approvals': 'approvals.html', '/send': 'send.html' };
const WRITTEN = { '/docs': 'docs', '/roadmap': 'roadmap', '/changelog': 'changelog', '/api': 'api', '/terminal': 'terminal', '/terms': 'terms', '/security': 'security' }; // pages made from the files in content/
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const SECURITY = {
  'content-security-policy':
    "default-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  ...(config.publicUrl.startsWith('https://') && { 'strict-transport-security': 'max-age=31536000' }),
};

const anchors = createAnchors();
const signer = createSigner({ seedHex: config.signingSeed, file: join(config.dataDir, 'signing.key'), stamp: anchors.stamp });
const backup = openBackup();
if (backup) await backup.restore(); // before the database is opened, or an empty one would be made
const db = openDb(config.dataDir);
if (backup) backup.start(db);
const explain = config.aiEnabled ? createExplainer({ db, model: config.aiModel, dailyUsd: config.aiDailyUsd }) : null;
// A wallet from one of the daily counts whose key was seen for the first time.
const keysSeen = (rows, at) => rows.slice(0, 10).forEach((r) => db.addChange({ at, address: r.address, kind: 'wallet', symbol: r.exchange }));
const exposure = createExposure({ db, check: checkWallet, onKeysSeen: keysSeen });
// One job at a time, so the public networks aren't flooded.
const chainExposure = createExposure({ db: db.chain, check: checkOnRobinhood, list: largeWallets, name: 'Robinhood Chain exposure', onKeysSeen: (rows, at) => keysSeen(rows.map((r) => ({ ...r, exchange: 'Large Robinhood Chain wallet' })), at), wait: () => exposure.running() });
const counting = () => exposure.running() || chainExposure.running();
const discovery = createDiscovery({ db, listed: [...projects.tokens, ...projects.apps], wait: counting, onAdded: () => scores.soon() });
const scores = createScores({ db, found: discovery.read, wait: counting });
const signin = createSignin({ origin: config.publicUrl || `http://localhost:${config.port}` });
// Approvals and sending. Both read the wallet's history, so they share it.
const activity = createActivity();
const namedHere = () => [...projects.tokens, ...projects.apps, ...discovery.read()];
const approvals = createApprovals({ activity, names: () => new Map(namedHere().map((t) => [t.address.toLowerCase(), t.symbol])) });
const sending = createSendCheck({ activity, listed: () => [...projects.tokens, ...discovery.read()] });
const apiKeys = createApiKeys({ secret: signer.derive('api keys', 32), db });

function openBackup() {
  const { url, token } = config.backup;
  if (!url && !token) return null;
  const problem = !url || !token ? 'it needs both VEILCHECK_BACKUP_URL and VEILCHECK_BACKUP_TOKEN' : !/^https:\/\/|^http:\/\/localhost[:/]/.test(url) ? 'its address must start with https' : !config.signingSeed ? 'it needs SIGNING_SEED, or a restart would lose the key that opens it' : '';
  if (problem) {
    console.error(`  Backup: OFF, because ${problem}.`);
    return null;
  }
  return createBackup({ url, token, key: signer.derive('backup', 32), file: join(config.dataDir, 'veilcheck.db') });
}

let perks = null; // { token, votes, words } once the VeilCheck token is live

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SITE = config.publicUrl || `http://localhost:${config.port}`;
const OPEN = { 'access-control-allow-origin': '*' }; // the public API can be read from any website

/* ---- Limits and short-term memory ---- */
function limiter(max, windowMs) {
  let hits = new Map();
  setInterval(() => (hits = new Map()), windowMs).unref();
  return (ip) => {
    const n = (hits.get(ip) ?? 0) + 1;
    hits.set(ip, n);
    return n <= max;
  };
}
const checksPerMinute = limiter(20, 60_000);
const aiPerDay = limiter(20, 86_400_000);
const bulkStartsPerHour = limiter(6, 3_600_000);
const bulkPerDay = oncePerDay();
const holderBulkPerDay = oncePerDay(undefined, config.holderBulkPerDay);
const signinsPerMinute = limiter(10, 60_000);
const votesPerMinute = limiter(20, 60_000);
const badKeys = new Map();
setInterval(() => badKeys.clear(), 60_000).unref();
const wrongKeys = (ip) => badKeys.set(ip, (badKeys.get(ip) ?? 0) + 1);
const keyTriesLeft = (ip) => (badKeys.get(ip) ?? 0) < 20;
const MAX_BULK_RUNNING = 3;
let bulkRunning = 0;

const CACHE_MS = 60_000;
const cache = new Map();
setInterval(() => {
  for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
}, CACHE_MS).unref();

async function getResult(address, onChain) {
  const key = address.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ...(await hit.result), address };
  const result = checkWallet(address, { onChain });
  cache.set(key, { at: Date.now(), result });
  const r = await result.catch((err) => {
    cache.delete(key);
    throw err;
  });
  if (r.partial || r.valuePartial) cache.delete(key); // try again next time rather than repeat a gap
  if (r.chains.every((c) => !c.ok)) throw new HttpError(502, 'We got no answer from any network. Give it a moment, then try again.');
  if (r.status !== 'unknown') db.countCheck();
  return r;
}

/* ---- Token checks: kept for five minutes, with only a few running at once ---- */
const TOKEN_CACHE_MS = 5 * 60_000;
const MAX_TOKENS_RUNNING = 4;
const tokensPerMinute = limiter(10, 60_000);
const tokenCache = new Map();
let tokensRunning = 0;
setInterval(() => {
  for (const [k, v] of tokenCache) if (Date.now() - v.at > TOKEN_CACHE_MS) tokenCache.delete(k);
}, CACHE_MS).unref();

const badges = new Map(); // a token's address -> its last finished result
const MAX_BADGES = 1000;

async function getToken(address, onNetwork, counted = true) {
  const key = address.toLowerCase();
  const hit = tokenCache.get(key);
  if (hit && Date.now() - hit.at < TOKEN_CACHE_MS) return { ...(await hit.result), address };
  if (tokensRunning >= MAX_TOKENS_RUNNING) throw new HttpError(503, 'We’re busy with other token checks at the moment. Try again in a few seconds.');
  tokensRunning++;
  const result = checkToken(address, { onNetwork })
    .then((r) => ({ ...r, tokens: r.tokens.map((n) => ({ ...n, score: scoreNetwork(n) })) }))
    .finally(() => tokensRunning--);
  tokenCache.set(key, { at: Date.now(), result });
  const r = await result.catch((err) => {
    tokenCache.delete(key);
    throw err;
  });
  // Try again next time rather than repeat a gap.
  if (r.silent.length || r.tokens.some((n) => n.partial || n.status === 'unfinished')) tokenCache.delete(key);
  else {
    if (counted && r.found === 'token') db.countCheck();
    if (badges.size >= MAX_BADGES) badges.delete(badges.keys().next().value); // the oldest
    badges.delete(key);
    const worst = r.tokens[0];
    badges.set(key, { at: Date.now(), symbol: worst?.token.symbol, status: worst?.status ?? 'missing', score: worst?.score ?? null, checkedAt: r.checkedAt });
  }
  return r;
}

/* ---- Names such as vitalik.eth: kept for five minutes ---- */
const namesPerMinute = limiter(30, 60_000);
const names = new Map();
setInterval(() => names.clear(), TOKEN_CACHE_MS).unref();
async function addressOf(name, who) {
  const known = readName(name);
  if (!known) throw new HttpError(400, 'We can’t read this name. We support .eth names made of plain letters, numbers and dashes. Paste the full 0x address instead.');
  if (!names.has(known)) {
    if (!namesPerMinute(who)) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
    const found = await resolveName(known).catch(() => {
      throw new HttpError(503, 'Ethereum’s name records didn’t answer. Give it a moment, then try again.');
    });
    if (names.size > 1000) names.clear();
    names.set(known, found);
  }
  const address = names.get(known);
  if (!address) throw new HttpError(404, `${known} doesn’t lead to an address that we can read. Paste the full 0x address instead.`);
  return address;
}

/* ---- Bitcoin checks: kept for a minute, like wallet checks ---- */
const bitcoinCache = new Map();
setInterval(() => {
  for (const [k, v] of bitcoinCache) if (Date.now() - v.at > CACHE_MS) bitcoinCache.delete(k);
}, CACHE_MS).unref();
async function getBitcoin(address, counted = true) {
  const hit = bitcoinCache.get(address);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  const result = checkBitcoin(address);
  bitcoinCache.set(address, { at: Date.now(), result });
  try {
    const r = await result;
    if (r.status === 'unknown' || r.valuePartial) bitcoinCache.delete(address);
    if (counted && r.status !== 'unknown') db.countCheck();
    return r;
  } catch {
    bitcoinCache.delete(address);
    throw new HttpError(502, 'We couldn’t reach Bitcoin’s public records. Give it a moment, then try again.');
  }
}

/* ---- Badges: the latest result as a picture. Projects show it on their own sites, so it answers from memory ---- */
const BADGE_MS = 6 * 60 * 60_000;
const badgeChecksPerHour = limiter(60, 3_600_000); // for every badge together
async function badge(address) {
  const key = address.toLowerCase();
  const { tokens, apps } = scores.read();
  const listed = [...tokens, ...apps].find((t) => t.address.toLowerCase() === key);
  if (listed) return { ...listed, status: listed.status ?? 'waiting' };
  const hit = badges.get(key);
  if (hit && Date.now() - hit.at < BADGE_MS) return hit;
  const fresh = badgeChecksPerHour('all') ? getToken(address, undefined, false).catch(() => null) : null;
  if (hit) return hit; // the last result, with its own date, while a new check runs
  await Promise.race([fresh, new Promise((done) => setTimeout(done, 8000))]);
  return badges.get(key) ?? { status: 'waiting' };
}

/* ---- Requests ---- */
// Behind a proxy, every visitor shares the proxy's address, so read the one it recorded.
// Counting from the right means visitors can't fake it.
function visitor(req) {
  if (config.trustProxy > 0) {
    const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (chain.length >= config.trustProxy) return chain[chain.length - config.trustProxy];
  }
  return req.socket.remoteAddress;
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY, ...headers });
  res.end(body);
}
const json = (res, status, data, headers = {}) =>
  send(res, status, JSON.stringify(data), { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });

async function readJson(req, max = 4000) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Send JSON.');
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > max) throw new HttpError(413, 'Your message is too long.');
  }
  try {
    return JSON.parse(body) ?? {};
  } catch {
    throw new HttpError(400, 'We couldn’t read that request.');
  }
}

async function checkedResult(req, address, onChain, limit) {
  if (!isAddress(address)) throw new HttpError(400, 'This isn’t a wallet address. One should have 42 characters and start with 0x.');
  if (limit) await limit();
  else if (!checksPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  return getResult(address, onChain);
}

async function checkedToken(req, address, onNetwork, limit) {
  if (!isAddress(address)) throw new HttpError(400, 'This isn’t a contract address. One should have 42 characters and start with 0x.');
  if (limit) await limit();
  else if (!tokensPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  return getToken(address, onNetwork);
}

async function checkedBitcoin(req, input, limit) {
  const known = readBitcoinAddress(input);
  if (!known) throw new HttpError(400, 'This isn’t a full Bitcoin address. One should start with 1, 3 or bc1. Copy it again, because a single wrong character is enough to stop it working.');
  if (limit) await limit();
  else if (!checksPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  return getBitcoin(known.address);
}

// Sends a check a line at a time: one line per network as it answers, then the result.
async function live(res, run) {
  const line = (data) => {
    if (!res.headersSent) res.writeHead(200, { ...SECURITY, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
    res.write(JSON.stringify(data) + '\n');
  };
  try {
    const result = await run((c) => line(c.step ? c : { network: c.id, ok: c.ok }));
    line({ result });
  } catch (err) {
    if (!res.headersSent) throw err;
    if (!(err instanceof HttpError)) console.error(err);
    line({ error: err instanceof HttpError ? err.message : 'We hit a problem on our side. Give it a moment, then try again.' });
  }
  res.end();
}

// Stops other websites from acting through a visitor's browser.
function sameSite(req) {
  if (!['same-origin', undefined].includes(req.headers['sec-fetch-site'])) throw new HttpError(403, 'Not allowed.');
}

/* ---- Approvals and sending: one long look at a wallet's history, so only a few at a time ---- */
const historiesPerMinute = limiter(6, 60_000);
const sendChecksPerMinute = limiter(20, 60_000);
const MAX_HISTORIES = 3;
function wallets(url, ...names) {
  return names.map((name) => {
    const address = url.searchParams.get(name)?.trim();
    if (!isAddress(address)) throw new HttpError(400, 'This isn’t a wallet address. One should have 42 characters and start with 0x.');
    return address;
  });
}
function mayRead(req) {
  if (!historiesPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  if (activity.running() >= MAX_HISTORIES) throw new HttpError(503, 'Several people are using this right now. Give it a minute, then try again.');
}
// Networks that don't answer are a gap to report, not a fault of ours
const answered = (work) => work.catch((err) => {
  console.error(`  Robinhood Chain: ${err.message}`);
  throw new HttpError(502, 'Robinhood Chain didn’t answer. Give it a moment, then try again.');
});

/* ---- Holder perks ---- */
const COOKIE = 'veilcheck_holder';
const session = (req) => new RegExp(`(?:^|; )${COOKIE}=([0-9a-f]{48})(?:;|$)`).exec(req.headers.cookie ?? '')?.[1];
const cookie = (value, seconds) => ({
  'set-cookie': `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${config.publicUrl.startsWith('https://') ? '; Secure' : ''}`,
});

const needPerks = () => {
  if (!perks) throw new HttpError(404, 'Holder perks haven’t gone live yet.');
  return perks;
};
async function balanceOf(address) {
  try {
    return await perks.token.balance(address);
  } catch {
    throw new HttpError(503, `Your balance couldn’t be read, because ${TOKEN_NETWORK.name} didn’t answer. Give it a moment, then try again.`);
  }
}
// The fewest tokens that are worth the minimum right now.
async function leastNow() {
  try {
    return await perks.token.least();
  } catch {
    throw new HttpError(503, 'The token’s price couldn’t be read just now, which means we can’t work out the value of your balance. Try again in a few minutes.');
  }
}
// The signed-in wallet. Its balance is read every time a perk is used.
async function holder(req) {
  const { token } = needPerks();
  const address = signin.who(session(req));
  if (!address) throw new HttpError(401, 'Only VeilCheck holders can use this. Start by signing in on the Holders Rewards page.');
  const [balance, least] = await Promise.all([balanceOf(address), leastNow()]);
  if (balance < least) throw new HttpError(403, `To use holder perks, this wallet has to hold ${token.minimum} worth of ${token.symbol} or more. At the moment that’s ${token.format(least)} ${token.symbol}.`);
  return address;
}

// How many wallets or tokens this wallet may watch. If its balance can't be read, a known holder keeps the higher number.
const mayWatch = async (address) => {
  if (!perks || !address) return config.watchFree;
  try {
    const [balance, least] = await Promise.all([perks.token.balance(address), perks.token.least()]);
    return balance >= least ? config.watchHolder : config.watchFree;
  } catch {
    return config.watchHolder;
  }
};

/* ---- The public API: a set number of requests a minute, and more with a holder's key ---- */
const keyWallets = limiter(config.holderApiPerMinute, 60_000);
const keyTokens = limiter(Math.ceil(config.holderApiPerMinute / 2), 60_000);
const HELD_MS = 10 * 60_000;
const held = new Map(); // wallet -> when it was last known to hold enough
setInterval(() => {
  for (const [k, at] of held) if (Date.now() - at > HELD_MS) held.delete(k);
}, CACHE_MS).unref();

async function apiLimit(req, open, withKey) {
  const given = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
  let ok;
  if (!given) ok = open(visitor(req));
  else {
    if (!keyTriesLeft(visitor(req))) throw new HttpError(429, 'Too many wrong keys. Wait a minute, then try again.');
    const address = perks && apiKeys.who(given);
    if (!address) {
      wrongKeys(visitor(req));
      throw new HttpError(401, 'This API key is wrong, replaced or too old. Make a new one on the Holders Rewards page, or leave it out.');
    }
    if (!(Date.now() - held.get(address) < HELD_MS)) {
      const [balance, least] = await Promise.all([balanceOf(address), leastNow()]);
      if (balance < least) throw new HttpError(403, 'The wallet behind this API key no longer holds enough. Leave the key out to use the free limit.');
      held.set(address, Date.now());
    }
    ok = withKey(address);
  }
  if (!ok) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  db.count('api');
}

/* ---- Key alerts ---- */
const watchesPerMinute = limiter(6, 60_000);
const alertsPerHour = limiter(20, 3_600_000);
const push = createPush({ seed: signer.derive('web push', 48), contact: SITE });

// What is known about one watched address, as a short text. Null when it can't be read right now.
async function lookAt({ kind, address }) {
  if (kind === 'token') return tokenState(await getToken(address, undefined, false));
  const { status } = kind === 'bitcoin' ? await getBitcoin(address, false) : await readKey(address);
  return status === 'unknown' ? null : status;
}

/* ---- Telegram: the bot uses the same checks and limits as the website ---- */
const told = (message) => Object.assign(new Error(message), { told: true });
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const chatId = (chat) => `telegram:${chat}`; // its place in the list of alerts
const chatItems = (chat) => db.alerts().find((a) => a.endpoint === chatId(chat))?.items ?? [];
async function chatAddress(text, chat) {
  const bitcoin = readBitcoinAddress(text)?.address;
  if (bitcoin) return { kind: 'bitcoin', address: bitcoin };
  try {
    const address = isAddress(text) ? text : await addressOf(text, chatId(chat));
    return { kind: 'wallet', address: address.toLowerCase() };
  } catch (err) {
    throw told(readName(text) ? err.message : 'This isn’t a full address. It should start with 0x, 1, 3 or bc1, or end in .eth.');
  }
}
// Finds out what is at an address. A smart contract gets the token check.
async function chatLook(text, chat) {
  const { kind, address } = await chatAddress(text, chat);
  if (!checksPerMinute(chatId(chat))) throw told('This chat is checking too quickly. Give it a minute, then try again.');
  try {
    if (kind === 'bitcoin') return { kind, address, result: await getBitcoin(address) };
    const result = await getResult(address);
    if (result.status !== 'contract') return { kind, address, result };
    const token = await getToken(address);
    return token.found === 'token' ? { kind: 'token', address, result: token } : { kind, address, result };
  } catch (err) {
    throw err instanceof HttpError ? told(err.message) : err;
  }
}
const chatPage = ({ kind, address }) => `${SITE}${kind === 'token' ? `/token/${address}` : kind === 'bitcoin' ? `/bitcoin#${address}` : `/app#wallet=${address}`}`;
const telegram = config.telegramToken && createTelegram({
  token: config.telegramToken,
  site: SITE,
  actions: {
    async check(text, chat) {
      const found = await chatLook(text, chat);
      const { status, score, symbol } = found.kind === 'token' ? { ...found.result.tokens[0], symbol: plainName(found.result.tokens[0].token.symbol, found.address) } : found.result;
      if (status === 'unknown' || status === 'unfinished') throw told('A network didn’t answer, and we’d rather not guess. Give it a moment, then try again.');
      return `${symbol ? `${symbol} ` : ''}${short(found.address)}\n${stateWords({ kind: found.kind, state: status })}\n${score == null ? 'No score' : `Exposure score: ${score} out of 100. Lower is better.`}\n\nThis is one future risk, not a safety rating.\n${chatPage(found)}`;
    },
    async watch(text, chat) {
      const { kind, address } = await chatLook(text, chat);
      const items = chatItems(chat);
      if (items.some((i) => i.address === address)) return 'This chat is already watching that one.';
      if (items.length >= config.watchFree) return `A chat can watch ${config.watchFree === 1 ? 'one address' : `${config.watchFree} addresses`}. Send /stop to clear the list first.`;
      if (!items.length && db.alertCount() >= MOST_ALERTS) return 'All of our alert places are taken at the moment.';
      const state = await lookAt({ kind, address }).catch(() => null);
      db.putAlert(chatId(chat), [...items, { kind, address, state }], null, Date.now());
      return `Watching ${short(address)}. Now: ${stateWords({ kind, state })}.\n\nWe look about every half hour. Alerts can be late or lost, and they end after 90 days unless you send /list in between. Our server stores this chat’s number and list until you send /stop.`;
    },
    list(chat) {
      const items = chatItems(chat);
      if (!items.length) return 'This chat isn’t watching anything. Send /watch followed by an address.';
      db.putAlert(chatId(chat), items, null, Date.now());
      return items.map((i) => `${short(i.address)}: ${stateWords(i)}\n${chatPage(i)}`).join('\n\n');
    },
    stop(chat) {
      db.dropAlert(chatId(chat));
      return 'Alerts are off, and our server has deleted this chat’s list.';
    },
  },
});
const alertAnywhere = {
  send(endpoint, changed) {
    if (!endpoint.startsWith('telegram:')) return push.send(endpoint);
    if (!telegram) throw new Error('the Telegram bot is off');
    return telegram.alert(Number(endpoint.slice(9)), changed);
  },
};
const watch = createWatch({ db, look: lookAt, push: alertAnywhere, limitFor: mayWatch, wait: counting });

/* ---- New changes, posted for followers ---- */
const poster = createPoster({
  db,
  site: SITE,
  targets: [
    ...(Object.values(config.x).every(Boolean) ? [{ name: 'X', send: postToX(config.x) }] : []),
    ...(telegram && config.telegramChannel ? [{ name: 'Telegram', send: (text) => telegram.send(config.telegramChannel, text) }] : []),
  ],
});

/* ---- Pictures for shared links ---- */
const HOST = new URL(SITE).host;
const shareKey = signer.derive('shared results', 32);
// A wallet result as a link that holds no address. The code at the end proves the score came from us.
const shareCode = (text) => createHmac('sha256', shareKey).update(text).digest('hex').slice(0, 20);
function shareLink({ status, score, checkedAt }) {
  if (score === null || !['seen', 'unseen'].includes(status)) return null;
  const text = `${status}-${score}-${checkedAt.slice(0, 10)}`;
  return `/r/${text}-${shareCode(text)}`;
}
function readShare(id) {
  const [, text, status, score, at, code] = /^((seen|unseen)-(\d{1,3})-(\d{4}-\d\d-\d\d))-([0-9a-f]{20})$/.exec(id) ?? [];
  return text && timingSafeEqual(Buffer.from(code), Buffer.from(shareCode(text))) ? { status, score: Number(score), at } : null;
}
const pictures = new Map();
const picturesPerMinute = limiter(60, 60_000); // for everyone together, since drawing takes real work
function picture(id, draw) {
  const hit = pictures.get(id);
  if (hit) return hit;
  if (!picturesPerMinute('all')) throw new HttpError(503, 'We’re drawing a lot of pictures at the moment. Give it a minute, then try again.');
  if (pictures.size >= 200) pictures.delete(pictures.keys().next().value); // the oldest
  const png = draw();
  pictures.set(id, png);
  png.catch(() => pictures.delete(id));
  return png;
}
async function sendCard(res, id) {
  let png;
  let keep = 3600;
  const token = /^token\/(0x[0-9a-f]{40})$/i.exec(id)?.[1].toLowerCase();
  if (token) {
    const result = { ...(await badge(token)), address: token };
    if (result.status === 'waiting') keep = 60;
    png = await picture(JSON.stringify([token, result.symbol, result.status, result.score, result.checkedAt]), () => tokenCard(result, HOST));
  } else if (id === 'exposure' || id === 'chain-exposure') {
    const count = (id === 'exposure' ? exposure : chainExposure).read();
    if (!count.ready) return send(res, 302, undefined, { location: '/og.png', 'cache-control': 'no-store' });
    png = await picture(`${id} ${count.at}`, () => countCard({ name: PREVIEWS[`/${id}`][0], wallets: count.wallets.length, totals: count.totals, at: count.at }, HOST));
  } else {
    const result = id.startsWith('r/') && readShare(id.slice(2));
    if (!result) throw new HttpError(404, 'Not found');
    keep = 604_800;
    png = await picture(id, () => resultCard(result, HOST));
  }
  send(res, 200, png, { 'content-type': TYPES['.png'], 'cache-control': `public, max-age=${keep}` });
}
// The result as a small page for other websites. It is the only page they may show inside their own.
const IN_FRAMES = { 'content-security-policy': SECURITY['content-security-policy'].replace("frame-ancestors 'none'", 'frame-ancestors *') };
async function sendWidget(req, res, address) {
  const result = await badge(address);
  const known = !['waiting', 'missing'].includes(result.status);
  if (req.headers['sec-fetch-site'] === 'cross-site' && known) db.useBadge(address);
  const app = scores.read().apps.some((a) => a.address.toLowerCase() === address);
  const page = drawWidget(result, { address, link: `${SITE}${app ? '/scores#apps-title' : `/token/${address}`}` });
  send(res, 200, page, { ...IN_FRAMES, 'content-type': TYPES['.html'], 'cache-control': known ? 'public, max-age=300' : 'no-store' });
}

// What search engines ask for first. The slow checks are off limits to them, but not the lists that pages are filled from.
const robots = () => `User-agent: *
Allow: /api/scores
Allow: /api/changes
Allow: /api/exposure
Allow: /api/chain-exposure
Allow: /api/stats
Allow: /api/proof
Disallow: /api/
Disallow: /widget/

Sitemap: ${SITE}/sitemap.xml
`;
const sitemap = () => `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...Object.keys(PREVIEWS), ...scores.read().tokens.map((t) => `/token/${t.address.toLowerCase()}`)].map((path) => `<url><loc>${SITE}${path}</loc></url>`).join('\n')}
</urlset>
`;

// A token's own page, and the page behind a shared result: the usual page with its own title and picture.
function linkedPage(pathname) {
  const token = /^\/token\/(0x[0-9a-f]{40})$/i.exec(pathname)?.[1].toLowerCase();
  if (token) {
    const { tokens, apps } = scores.read();
    const known = [...tokens, ...apps].find((t) => t.address === token) ?? badges.get(token);
    const name = known?.symbol ? plainName(known.symbol, token) : short(token);
    const score = known?.score == null ? '' : ` Exposure score: ${known.score} out of 100, where lower is better.`;
    return { page: '/token', preview: { title: `${name}: Token Quantum Check`, about: `Who controls ${name}, and whether the key behind that control has been seen.${score}`, path: `/token/${token}`, image: `/card/token/${token}.png` } };
  }
  const share = pathname.startsWith('/r/') && readShare(pathname.slice(3));
  if (share) return { page: '/app', preview: { title: `Quantum exposure score: ${share.score} out of 100`, about: `This wallet’s key ${share.status === 'seen' ? 'is already public' : 'hasn’t been seen'}. What about yours?`, path: pathname, image: `/card${pathname}.png` } };
  return null;
}

function readItems(list, limit) {
  if (!Array.isArray(list) || list.length > 100) throw new HttpError(400, 'We couldn’t read that list.');
  if (list.length > limit) throw new HttpError(403, `You can watch ${limit === 1 ? 'one address' : `${limit} addresses`} at the moment.${limit < config.watchHolder && perks ? ' Holders can watch more after signing in.' : ''}`);
  return list.map((i) => {
    const address = i?.kind === 'bitcoin' ? readBitcoinAddress(i.address)?.address : isAddress(i?.address) ? i.address.toLowerCase() : null;
    if (!address || !['wallet', 'token', 'bitcoin'].includes(i.kind)) throw new HttpError(400, 'One of these isn’t a full address.');
    return { kind: i.kind, address, state: typeof i.state === 'string' && /^[a-z]{1,12}(:[0-9a-f]{16})?$/.test(i.state) ? i.state : null };
  });
}

/* ---- The token proof page: read again at most every five minutes ---- */
let proof = { at: 0, live: false, result: null };
function getProof() {
  const live = Boolean(perks);
  if (!proof.result || proof.live !== live || Date.now() - proof.at > TOKEN_CACHE_MS) {
    const result = buildProof({ file: config.proofFile, token: perks?.token ?? null, network: TOKEN_NETWORK, check: (a) => getToken(a, undefined, false), keyOf: readKey });
    proof = { at: Date.now(), live, result };
    result.catch(() => proof.result === result && (proof.result = null));
  }
  return proof.result;
}

/* ---- Signed reports ---- */
const reportsPerMinute = limiter(6, 60_000);
const recordsPerMinute = limiter(30, 60_000);
const reports = new Map(); // a result's id -> its report, so asking twice doesn't sign twice
setInterval(() => {
  for (const [k, v] of reports) if (Date.now() - v.at > CACHE_MS) reports.delete(k);
}, CACHE_MS).unref();

async function sealed(req, id, make) {
  let hit = reports.get(id);
  if (!hit) {
    if (!reportsPerMinute(visitor(req))) throw new HttpError(429, 'You’re requesting reports too quickly. Give it a minute, then try again.');
    hit = { at: Date.now(), report: make() };
    reports.set(id, hit);
    hit.report.catch(() => reports.delete(id));
  }
  try {
    const report = await hit.report;
    if (!hit.counted) db.count('reports');
    hit.counted = true;
    return report;
  } catch (err) {
    if (err.busy) throw new HttpError(503, 'We’re signing a lot of reports at the moment. Give it a minute, then try again.');
    throw err;
  }
}

// Looks something up for the verify page, which can only talk to this server.
async function record(req, find) {
  if (!recordsPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
  try {
    return await find();
  } catch (err) {
    throw err.bad ? new HttpError(400, 'We have no way to look up that record.') : new HttpError(503, 'We couldn’t reach the Bitcoin record. Give it a minute, then try again.');
  }
}

const ROUTES = {
  'GET /healthz': (req, res) => send(res, 200, 'ok', { 'content-type': TYPES['.txt'] }),
  'HEAD /healthz': (req, res) => send(res, 200, undefined, { 'content-type': TYPES['.txt'] }), // what uptime monitors send

  'GET /robots.txt': (req, res) => send(res, 200, robots(), { 'content-type': TYPES['.txt'], 'cache-control': 'public, max-age=3600' }),
  // The terminal version: the archive npx downloads, and the same script as plain text to read
  'GET /veilcheck.tgz': (req, res) => send(res, 200, cli.archive, { 'content-type': 'application/gzip', 'cache-control': 'no-cache' }),
  'GET /veilcheck.mjs': (req, res) => send(res, 200, cli.script, { 'content-type': TYPES['.txt'], 'cache-control': 'no-cache' }),

  'GET /sitemap.xml': (req, res) => send(res, 200, sitemap(), { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' }),

  'GET /api/config': (req, res) => json(res, 200, { ai: Boolean(explain), checks: db.checks() }),

  'GET /badge.svg': async (req, res, url) => {
    const address = url.searchParams.get('address')?.trim();
    if (!isAddress(address)) throw new HttpError(400, 'Add the token’s address, like this: /badge.svg?address=0x…');
    const result = await badge(address);
    // Counts tokens whose badge is really shown on another website.
    if (req.headers['sec-fetch-site'] === 'cross-site' && !['waiting', 'missing'].includes(result.status)) db.useBadge(address.toLowerCase());
    send(res, 200, drawBadge(result), { 'content-type': TYPES['.svg'], 'cache-control': `public, max-age=${result.status === 'waiting' ? 60 : 3600}`, 'cross-origin-resource-policy': 'cross-origin' });
  },

  // For other apps. These answers are described in content/api.md, so don't rename or remove anything in them.
  'GET /api/v1/wallet': async (req, res, url) => {
    const given = url.searchParams.get('address')?.trim();
    const address = readName(given) ? await addressOf(given, visitor(req)) : given;
    const r = await checkedResult(req, address, undefined, () => apiLimit(req, checksPerMinute, keyWallets));
    json(res, 200, {
      address: r.address,
      checkedAt: r.checkedAt,
      status: r.status === 'unknown' ? 'unfinished' : r.status,
      score: r.score,
      complete: !r.partial && !r.valuePartial,
      keySeenOn: r.chains.filter((c) => c.seen).map((c) => c.id),
      notAnswered: r.chains.filter((c) => !c.ok).map((c) => c.id),
      approximateUsd: r.usd,
      page: `${SITE}/app#wallet=${r.address}`,
    }, OPEN);
  },

  'GET /api/v1/token': async (req, res, url) => {
    const r = await checkedToken(req, url.searchParams.get('address')?.trim(), undefined, () => apiLimit(req, tokensPerMinute, keyTokens));
    json(res, 200, {
      address: r.address,
      checkedAt: r.checkedAt,
      found: r.found,
      notAnswered: r.silent,
      networks: r.tokens.map((n) => ({
        network: n.id,
        name: n.token.name,
        symbol: n.token.symbol,
        status: n.status,
        score: n.score,
        codeCanChange: n.upgradeable,
        mayHaveMoreControl: n.partial || n.hiddenRoles || n.hiddenUpgrade,
        control: n.holders.map((h) => ({ address: h.address, kind: h.kind, key: h.status, powers: h.powers })),
      })),
      page: `${SITE}/token#check=${r.address}`,
      badge: `${SITE}/badge.svg?address=${r.address}`,
    }, OPEN);
  },

  'GET /api/v1/bitcoin': async (req, res, url) => {
    const r = await checkedBitcoin(req, url.searchParams.get('address'), () => apiLimit(req, checksPerMinute, keyWallets));
    json(res, 200, {
      address: r.address,
      checkedAt: r.checkedAt,
      type: r.type,
      status: r.status === 'unknown' ? 'unfinished' : r.status,
      score: r.score,
      complete: r.status !== 'unknown' && !r.valuePartial,
      keySeenAt: r.seenAt,
      approximateUsd: r.usd,
      page: `${SITE}/bitcoin#${r.address}`,
    }, OPEN);
  },

  'GET /api/v1/scores': (req, res) => {
    const { listed, tokens, apps } = scores.read();
    const row = (type) => ({ address, symbol, name, status, score = null, checkedAt = null }) => ({ type, address, symbol, name, status, score, checkedAt });
    json(res, 200, { network: 'robinhood', listed, projects: [...tokens.map(row('token')), ...apps.map(row('app'))] }, { ...OPEN, 'cache-control': 'public, max-age=300' });
  },

  'GET /api/v1/changes': (req, res) => json(res, 200, { changes: db.changes({ limit: 50 }).map((c) => publicChange(c, SITE)) }, { ...OPEN, 'cache-control': 'public, max-age=300' }),

  'GET /api/changes': (req, res, url) => {
    const before = Number(url.searchParams.get('before')) || undefined;
    json(res, 200, { changes: db.changes({ limit: 30, before }).map((c) => publicChange(c)) });
  },

  'GET /changes.xml': (req, res) => send(res, 200, atom(db.changes({ limit: 50 }), SITE), { 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'public, max-age=300' }),

  // One project's past: its score on each day, and what changed.
  'GET /api/token/history': (req, res, url) => {
    const address = url.searchParams.get('address')?.trim().toLowerCase();
    if (!isAddress(address)) throw new HttpError(400, 'This isn’t a contract address. One should have 42 characters and start with 0x.');
    const { tokens, apps } = scores.read();
    json(res, 200, { listed: [...tokens, ...apps].some((t) => t.address === address), days: db.scoreDays(address), changes: db.changesOf(address).map((c) => publicChange(c)) });
  },

  'GET /api/name': async (req, res, url) => json(res, 200, { address: await addressOf(url.searchParams.get('name'), visitor(req)) }),

  'GET /api/bitcoin': async (req, res, url) => json(res, 200, await checkedBitcoin(req, url.searchParams.get('address'))),

  'GET /api/proof': async (req, res) => json(res, 200, await getProof()),

  'GET /api/stats': (req, res) => {
    const { tokens, apps } = scores.read();
    json(res, 200, {
      checks: db.checks(),
      ...db.totals(),
      badges: db.badgesSince(new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)),
      alerts: db.alertCount(),
      projects: [...tokens, ...apps].filter((t) => t.status).length,
    });
  },

  // Key alerts. The list itself stays in the visitor's browser. It's only kept here while alerts are on.
  'GET /api/watch': async (req, res) => {
    const address = perks ? signin.who(session(req)) : null;
    json(res, 200, { key: push.key, limit: await mayWatch(address), holderLimit: config.watchHolder, live: Boolean(perks), telegram: (telegram && telegram.name()) || null });
  },

  'POST /api/watch': async (req, res) => {
    sameSite(req);
    if (!watchesPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
    const { items } = await readJson(req, 12_000);
    const list = readItems(items, await mayWatch(perks ? signin.who(session(req)) : null));
    json(res, 200, { items: await few(list, 3, async (i) => ({ kind: i.kind, address: i.address, state: await lookAt(i).catch(() => null) })) });
  },

  'POST /api/watch/alerts': async (req, res) => {
    sameSite(req);
    if (!alertsPerHour(visitor(req))) throw new HttpError(429, 'You’ve changed your alerts too many times. Give it an hour, then try again.');
    const { endpoint, items } = await readJson(req, 12_000);
    if (!isEndpoint(endpoint)) throw new HttpError(400, 'Your browser’s notification service isn’t one we can use.');
    const holder = (perks && signin.who(session(req))) || db.alertHolder(endpoint); // stays after the sign-in ends, and the balance is read each time
    const list = readItems(items, await mayWatch(holder));
    if (!list.length) db.dropAlert(endpoint);
    else {
      if (!db.hasAlert(endpoint) && db.alertCount() >= MOST_ALERTS) throw new HttpError(503, 'All of our alert places are taken at the moment. You can still check your list here.');
      db.putAlert(endpoint, list, holder, Date.now());
    }
    json(res, 200, {});
  },

  'POST /api/watch/stop': async (req, res) => {
    sameSite(req);
    const { endpoint } = await readJson(req);
    if (isEndpoint(endpoint)) db.dropAlert(endpoint); // only a browser's own alerts, never a Telegram chat's
    json(res, 200, {});
  },

  // A key for the public API, for a signed-in holder.
  'POST /api/holder/key': async (req, res) => {
    sameSite(req);
    if (!signinsPerMinute(visitor(req))) throw new HttpError(429, 'You’ve tried too many times. Give it a minute, then try again.');
    json(res, 200, apiKeys.make(await holder(req)));
  },

  'GET /api/exposure': (req, res) => json(res, 200, exposure.read()),

  'GET /api/chain-exposure': (req, res) => json(res, 200, chainExposure.read()),

  'GET /api/scores': (req, res) => json(res, 200, scores.read()),

  'GET /api/key': (req, res) => json(res, 200, signer.key),

  'GET /api/record': async (req, res, url) =>
    json(res, 200, { proof: await record(req, () => anchors.look(url.searchParams.get('calendar') ?? '', url.searchParams.get('commitment') ?? '')) }),

  'GET /api/block': async (req, res, url) => json(res, 200, await record(req, () => anchors.block(Number(url.searchParams.get('height') || NaN)))),

  'GET /api/check': async (req, res, url) => json(res, 200, await checkedResult(req, url.searchParams.get('address')?.trim())),

  // The same check, sent a line at a time: one line per network as it answers, then the result.
  'GET /api/check/live': (req, res, url) => live(res, async (onChain) => {
    const result = await checkedResult(req, url.searchParams.get('address')?.trim(), onChain);
    return { ...result, share: shareLink(result) };
  }),

  'GET /api/approvals': (req, res, url) => live(res, (onStep) => {
    const [address] = wallets(url, 'address');
    mayRead(req);
    return answered(approvals.read(address, onStep));
  }),

  'GET /api/send/check': async (req, res, url) => {
    const [to] = wallets(url, 'to');
    const [from] = url.searchParams.has('from') ? wallets(url, 'from') : [null];
    if (!sendChecksPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
    json(res, 200, await answered(sending.check({ to, from })));
  },

  'GET /api/send/history': (req, res, url) => live(res, (onStep) => {
    const [to, from] = wallets(url, 'to', 'from');
    mayRead(req);
    return answered(sending.history({ to, from }, onStep));
  }),

  'GET /api/send/holdings': async (req, res, url) => {
    const [address] = wallets(url, 'address');
    if (!sendChecksPerMinute(visitor(req))) throw new HttpError(429, 'You’re checking too quickly. Give it a minute, then try again.');
    json(res, 200, await answered(sending.holdings(address)));
  },

  'GET /api/token': async (req, res, url) => json(res, 200, await checkedToken(req, url.searchParams.get('address')?.trim())),

  'GET /api/token/live': (req, res, url) => live(res, (onNetwork) => checkedToken(req, url.searchParams.get('address')?.trim(), onNetwork)),

  'GET /api/token/report': async (req, res, url) => {
    const result = await checkedToken(req, url.searchParams.get('address')?.trim());
    if (result.found !== 'token') throw new HttpError(409, 'We found no token at that address, so there’s nothing to report on.');
    if (result.tokens.some((n) => n.status === 'unfinished')) throw new HttpError(409, 'This check isn’t finished, so we can’t sign it. Give it a moment, then try again.');
    json(res, 200, await sealed(req, `token ${result.address} ${result.checkedAt}`, () => signer.signToken(result)));
  },

  'GET /api/report': async (req, res, url) => {
    const result = await checkedResult(req, url.searchParams.get('address')?.trim());
    if (result.status === 'unknown') throw new HttpError(409, 'This check isn’t finished, so we can’t sign it. Give it a moment, then try again.');
    json(res, 200, await sealed(req, `wallet ${result.address} ${result.checkedAt}`, () => signer.sign(result)));
  },

  'GET /api/holder': async (req, res) => {
    if (!perks) return json(res, 200, { live: false });
    const address = signin.who(session(req));
    const { token } = perks;
    const [balance, least] = address ? await Promise.all([balanceOf(address), leastNow()]) : [];
    json(res, 200, {
      live: true,
      wallet: address ? { address, balance: token.format(balance), enough: balance >= least, needed: token.format(least) } : null,
      votes: await perks.votes.list(address),
    });
  },

  // Step 1 of signing in: the message to sign. Refused if signing would reveal a hidden key.
  'POST /api/holder/start': async (req, res) => {
    sameSite(req);
    needPerks();
    if (!signinsPerMinute(visitor(req))) throw new HttpError(429, 'You’ve tried too many times. Give it a minute, then try again.');
    const { address } = await readJson(req);
    const { status } = await checkedResult(req, address);
    if (status === 'unseen') throw new HttpError(409, 'We haven’t seen this wallet’s key yet, and a signature could expose it, so we won’t ask you for one. If you’d like to use holder perks, keep your tokens in a wallet that has sent a transaction before.');
    if (status === 'contract') throw new HttpError(409, 'This wallet is a smart contract. For now, only ordinary wallets can be used for holder sign-in.');
    if (status !== 'seen') throw new HttpError(503, 'One of the networks didn’t answer, so we don’t know whether it’s safe for this wallet to sign. Give it a moment, then try again.');
    json(res, 200, signin.start(address));
  },

  // Step 2: the signature.
  'POST /api/holder/finish': async (req, res) => {
    sameSite(req);
    needPerks();
    if (!signinsPerMinute(visitor(req))) throw new HttpError(429, 'You’ve tried too many times. Give it a minute, then try again.');
    const { id, signature } = await readJson(req);
    const done = signin.finish(id, signature);
    if (!done) throw new HttpError(401, 'Either the message expired or the signature didn’t match your wallet. Please try again.');
    json(res, 200, { address: done.address }, cookie(done.session, done.seconds));
  },

  'POST /api/holder/leave': (req, res) => {
    sameSite(req);
    signin.end(session(req));
    json(res, 200, {}, cookie('', 0));
  },

  'POST /api/vote': async (req, res) => {
    sameSite(req);
    if (!votesPerMinute(visitor(req))) throw new HttpError(429, 'You’ve tried too many times. Give it a minute, then try again.');
    const { id, option } = await readJson(req);
    const address = await holder(req);
    const problem = await perks.votes.cast(id, option, address);
    if (problem) throw new HttpError(409, problem);
    json(res, 200, { votes: await perks.votes.list(address) });
  },

  // Many wallets at once, sent a line at a time: one line per wallet, then one signed report for them all.
  'POST /api/bulk': async (req, res) => {
    sameSite(req);
    const { addresses: text } = await readJson(req, 20_000);
    if (typeof text !== 'string') throw new HttpError(400, 'Enter at least one wallet address.');
    const { addresses, bad } = parseAddresses(text);
    if (bad.length) throw new HttpError(400, `This doesn’t look like a full wallet address: ${bad[0].slice(0, 50)}. Every address should have 42 characters and start with 0x.`);
    if (!addresses.length) throw new HttpError(400, 'Enter at least one wallet address.');
    if (addresses.length > MAX_BULK) throw new HttpError(400, `The limit is ${MAX_BULK} wallets at a time, and you pasted ${addresses.length}.`);
    if (bulkRunning >= MAX_BULK_RUNNING) throw new HttpError(503, 'We’re busy with other bulk checks at the moment. Give it a minute, then try again.');
    if (!(perks ? votesPerMinute : bulkStartsPerHour)(visitor(req))) throw new HttpError(429, `You’ve tried too many times. Give it ${perks ? 'a minute' : 'an hour'}, then try again.`);
    // For holders only once the token is live, and counted per wallet. Open to everyone until then.
    const who = perks ? await holder(req) : visitor(req);
    const perDay = perks ? holderBulkPerDay : bulkPerDay;
    const used = perks && config.holderBulkPerDay > 1 ? `all ${config.holderBulkPerDay} of today’s bulk checks` : 'today’s bulk check';
    if (!perDay.take(who)) throw new HttpError(429, `You’ve already used ${used}. The next one is available after midnight UTC.`);

    let complete = false;
    let gone = false;
    res.on('close', () => (gone = !res.writableFinished));
    const line = (data) => !gone && res.write(JSON.stringify(data) + '\n');
    bulkRunning++;
    try {
      res.writeHead(200, { ...SECURITY, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
      const results = await checkMany(addresses, getResult, {
        stopped: () => gone,
        onResult: (r, index) => line({ index, total: addresses.length, address: r.address, status: r.status, score: r.score }),
      });
      if (!gone) {
        const unfinished = results.filter((r) => r.status === 'unknown').length;
        if (unfinished === results.length) line({ error: 'None of the networks answered. Today’s check hasn’t been used up, so give it a moment and try again.' });
        else {
          line({ report: await signer.signMany(results), unfinished });
          db.count('reports');
          complete = !unfinished;
        }
      }
    } catch (err) {
      console.error(err);
      line({ error: 'We hit a problem on our side. Give it a moment, then try again.' });
    } finally {
      bulkRunning--;
      if (!complete) perDay.giveBack(who); // only a finished check counts
    }
    res.end();
  },

  'POST /api/explain': async (req, res) => {
    if (!explain) throw new HttpError(404, 'AI explanations aren’t switched on.');
    // Stops other websites from spending this site's AI budget through their visitors.
    if (!['same-origin', undefined].includes(req.headers['sec-fetch-site'])) throw new HttpError(403, 'Not allowed.');
    const { address, question = '' } = await readJson(req);
    if (typeof question !== 'string' || question.length > 300) throw new HttpError(400, 'Questions can be up to 300 characters long.');
    const result = await checkedResult(req, address);
    if (!aiPerDay(visitor(req))) throw new HttpError(429, 'That’s all of your AI answers for today. You’ll get more tomorrow.');
    try {
      json(res, 200, { text: await explain(result, question.trim()) });
    } catch (err) {
      if (err instanceof AiUnavailable) throw new HttpError(503, err.message);
      throw err;
    }
  },
};

// Social previews need full web addresses, so they are only added once the site has an address.
const PREVIEWS = {
  '/': ['Is your wallet’s key already public?', 'Find out whether your wallet’s public key is already on record, on Robinhood Chain and five other networks.'],
  '/app': ['VeilCheck Wallet Check', 'Enter a Robinhood Chain wallet address to learn whether its public key is already on record.'],
  '/rewards': ['VeilCheck Holders Rewards', 'The benefits we’re planning for people who hold a VeilCheck token.'],
  '/token': ['Token Quantum Check', 'Find out who controls a token, and whether the public key that gives them control has already been seen.'],
  '/bulk': ['Bulk Wallet Check', 'Look up as many as 20 wallets together and receive all the results in a single signed report.'],
  '/approvals': ['Token Approvals', 'See which apps can spend your tokens on Robinhood Chain, and cancel the ones you don’t want.'],
  '/send': ['Safer Send', 'Check an address for mistakes and common scams before you send to it on Robinhood Chain.'],
  '/verify': ['Verify a Report', 'Confirm that a signed report came from VeilCheck and hasn’t been changed.'],
  '/docs': ['VeilCheck Docs', 'How each check works, how scores are worked out, and what we do with your data.'],
  '/terminal': ['VeilCheck in Your Terminal', 'Check a wallet, its approvals or an address you’re about to pay, with one line.'],
  '/api': ['VeilCheck API', 'Read wallet checks, token checks, scores and changes from your own app.'],
  '/roadmap': ['VeilCheck Roadmap', 'What VeilCheck can do now, and what we’re working towards next.'],
  '/changelog': ['VeilCheck Changelog', 'What’s new on VeilCheck, with the date it went live.'],
  '/how': ['How VeilCheck works', 'How keys are revealed, how we work out the score, and answers to the questions we hear most.'],
  '/scores': ['Robinhood Chain Project Scores', 'How exposed the keys behind well-known Robinhood Chain tokens and apps are to future quantum computers.'],
  '/move': ['Move to Safety', 'Move long-term savings to an address whose key has never been seen, one step at a time.'],
  '/badge': ['The VeilCheck Badge', 'Show the latest key check of your token on your own website.'],
  '/chain-exposure': ['Robinhood Chain Exposure', 'The amount held in large Robinhood Chain wallets whose public keys have already been seen, updated daily.'],
  '/bitcoin': ['Bitcoin Key Check', 'Find out whether a Bitcoin address has already revealed its public key.'],
  '/watch': ['Key Alerts', 'Get told when a wallet’s key is first seen, or when control of a token changes.'],
  '/proof': ['VeilCheck Token Proof', 'The supply, wallets, locks and control of the VeilCheck token, beside what the network shows.'],
  '/terms': ['VeilCheck Terms of Use', 'What you can expect from VeilCheck, what you can’t, and the risks of any token.'],
  '/security': ['VeilCheck Security', 'How to report a security problem or a fake VeilCheck token privately.'],
  '/stats': ['VeilCheck in Numbers', 'How much VeilCheck is used, counted without recording who used it.'],
  '/changes': ['What Changed on Robinhood Chain', 'New owners, keys seen for the first time and new scores among Robinhood Chain projects.'],
  '/exposure': ['Quantum Exposure Index', 'The amount held in large exchange wallets whose public keys have already been seen, updated daily.'],
};
const WITH_COUNT = new Set(['/exposure', '/chain-exposure']); // their pictures show the latest count
// Chat apps keep a picture for as long as its address stays the same, so a new picture gets a new address.
const SHARE_PICTURE = `/og.png?v=${createHash('sha256').update(await readFile(join(ROOT, 'public', 'og.png'))).digest('hex').slice(0, 10)}`;
function previewTags(pathname, own) {
  if (!config.publicUrl) return '';
  const page = Object.hasOwn(PREVIEWS, pathname) ? pathname : '/';
  // Search engines get one address for each page. A shared result is a copy of the app, so it stays out of them.
  const search = pathname !== page ? '' : own?.path.startsWith('/r/') ? '<meta name="robots" content="noindex">\n  ' : `<link rel="canonical" href="${config.publicUrl}${own?.path ?? page}">\n  `;
  const { title, about, path, image } = own ?? { title: PREVIEWS[page][0], about: PREVIEWS[page][1], path: page, image: WITH_COUNT.has(page) ? `/card${page}.png` : SHARE_PICTURE };
  return `${search}<meta property="og:title" content="${title}">
  <meta property="og:description" content="${about}">
  <meta property="og:url" content="${config.publicUrl}${path}">
  <meta property="og:image" content="${config.publicUrl}${image}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:site" content="@VeilCheckApp">`;
}

const FONTS = ['ibm-plex-mono-400', 'ibm-plex-mono-500', 'geist-sans-700'].map((name) => `<link rel="preload" href="/fonts/${name}.woff2" as="font" type="font/woff2" crossorigin>\n  `).join('');
// `own` is the title and picture of a page about one token or one result. Its words only ever hold plain letters and numbers.
function finish(html, pathname, own) {
  return stage(html, perks?.words)
    .replace(/<title>[^<]*<\/title>/, (title) => (own ? `<title>${own.title} | VeilCheck</title>` : title))
    .replace('<!-- preview -->', () => previewTags(pathname, own))
    .replace('<!-- top bar -->', () => topBar(pathname, perks?.words))
    .replace('<!-- pages -->', () => footerNav(pathname))
    .replace('<body>', `<body class="${pathname === '/' ? 'site home' : isApp(pathname) ? 'app' : 'site'}">`)
    .replace('<link rel="stylesheet" href="/styles.css">', (link) => `${FONTS}${link}\n  <script src="/ready.js"></script>`)
    .replace('<script type="module" src="/site.js"></script>', (site) => (pathname === '/' ? site : `${site}\n  <script type="module" src="/boxes.js"></script>`)) // the home page loads it itself, before its scenes
    .replace('<script type="module" src="/site.js"></script>', (site) => (isApp(pathname) ? `${site}\n  <script type="module" src="/wallet.js"></script>` : site)); // only the app has a Connect button
}

// Compresses text, and lets browsers reuse files that haven't changed.
const zipped = new Map();
function sendFile(req, res, body, type, cacheControl, status = 200) {
  const hash = createHash('sha256').update(body).digest('base64url').slice(0, 22);
  const headers = { 'content-type': type, 'cache-control': cacheControl, etag: `"${hash}"`, vary: 'accept-encoding' };
  if (status === 200 && String(req.headers['if-none-match']).includes(hash)) return send(res, 304, undefined, headers);
  if (/^(text|image\/svg|application\/octet-stream)/.test(type) && /\bgzip\b/.test(req.headers['accept-encoding'])) {
    if (!zipped.has(hash)) {
      if (zipped.size > 100) zipped.clear();
      zipped.set(hash, gzipSync(body));
    }
    return send(res, status, zipped.get(hash), { ...headers, 'content-encoding': 'gzip' });
  }
  send(res, status, body, headers);
}

// For a person following a wrong link. Programs get a short JSON answer instead.
const wantsPage = (req) => ['GET', 'HEAD'].includes(req.method) && !req.url.startsWith('/api/') && /\btext\/html\b/.test(req.headers.accept);
const sendMissing = async (req, res) => sendFile(req, res, finish(await readFile(join(PUBLIC, '404.html'), 'utf8'), ''), TYPES['.html'], 'no-store', 404);

async function serveFile(req, res, pathname, own) {
  if (Object.hasOwn(WRITTEN, pathname)) {
    return sendFile(req, res, finish(await renderPage(WRITTEN[pathname], perks?.words), pathname), TYPES['.html'], 'no-cache');
  }
  const path = normalize(join(PUBLIC, PAGES[pathname] ?? pathname));
  if (!path.startsWith(PUBLIC + sep)) throw new HttpError(404, 'Not found');
  let body;
  try {
    body = await readFile(path);
  } catch {
    throw new HttpError(404, 'Not found');
  }
  const ext = extname(path);
  if (ext === '.html') body = finish(body.toString(), pathname, own);
  sendFile(req, res, body, TYPES[ext] ?? 'application/octet-stream', ext === '.woff2' ? 'public, max-age=604800' : 'no-cache');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const route = ROUTES[`${req.method} ${url.pathname}`];
    if (route) return await route(req, res, url);
    if (url.pathname.startsWith('/api/')) throw new HttpError(404, 'Not found');
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      throw new HttpError(400, 'Bad request');
    }
    const card = /^\/card\/(.+)\.png$/.exec(pathname)?.[1];
    if (card) return await sendCard(res, card);
    const widget = /^\/widget\/(0x[0-9a-f]{40})$/i.exec(pathname)?.[1].toLowerCase();
    if (widget) return await sendWidget(req, res, widget);
    const linked = linkedPage(pathname);
    if (linked) return await serveFile(req, res, linked.page, linked.preview);
    await serveFile(req, res, pathname);
  } catch (err) {
    if (!(err instanceof HttpError)) console.error(err);
    if (res.headersSent) return res.end();
    if (err.status === 404 && wantsPage(req)) return await sendMissing(req, res).catch(() => json(res, 404, { error: err.message }));
    json(res, err.status ?? 500, { error: err instanceof HttpError ? err.message : 'We hit a problem on our side. Please try again.' }, req.url.startsWith('/api/v1/') ? OPEN : {});
  }
});

// Holder perks switch on here, once the token's settings are complete and its contract answers.
let perksTimer;
async function openPerks() {
  if (!config.token.address) return console.log('  Holder perks: planned, not live (no HOLDER_TOKEN)');
  const missing = missingSettings(config.token);
  if (missing.length) return console.error(`  Holder perks: OFF. Fix these settings, then restart:\n    - ${missing.join('\n    - ')}`);
  try {
    const token = await openToken(config.token);
    const votes = createVotes({ db, token, counting: config.token.voteCounting, file: config.token.votesFile });
    perks = {
      token,
      votes,
      words: {
        address: token.address,
        symbol: token.symbol,
        minimum: token.minimum,
        bulkPerDay: config.holderBulkPerDay === 1 ? 'one bulk check' : `${config.holderBulkPerDay} bulk checks`,
        watchHolder: config.watchHolder,
        apiPerMinute: config.holderApiPerMinute,
        voteCounting: config.token.voteCounting === 'tokens' ? 'The more tokens a wallet holds, the more its vote counts.' : 'Every wallet has a single vote, no matter how many tokens it holds.',
      },
    };
    const tick = () => votes.tick().catch((err) => console.error(err));
    tick();
    perksTimer = setInterval(tick, 60_000);
    console.log(`  Holder perks: LIVE (${token.symbol}, at least ${token.minimum} worth, votes counted by ${config.token.voteCounting})`);
  } catch (err) {
    console.error(`  Holder perks: OFF, because the token couldn’t be read (${err.message}). Trying again in 30 seconds.`);
    perksTimer = setTimeout(openPerks, 30_000);
  }
}

server.listen(config.port, config.host, () => {
  console.log(`VeilCheck is running at http://localhost:${config.port}`);
  console.log(`  Signed reports: on (key ${signer.key.keyId})`);
  console.log(`  AI explanations: ${explain ? `on (${config.aiModel}, up to $${config.aiDailyUsd} a day)` : 'off (no ANTHROPIC_API_KEY)'}`);
  exposure.start().then(() => chainExposure.start()).then(() => scores.start()).then(() => config.findTokens && discovery.start());
  telegram && telegram.start();
  poster.start();
  if (config.publicUrl && !config.storageSet && !backup) console.warn('  Storage: DATA_DIR isn’t set, and neither is a backup. If this host has no permanent disk, a restart erases votes, alerts, stats and score history.');
  watch.start();
  openPerks();
});

function shutdown() {
  exposure.stop();
  chainExposure.stop();
  scores.stop();
  watch.stop();
  discovery.stop();
  poster.stop();
  telegram && telegram.stop();
  clearInterval(perksTimer);
  const closed = new Promise((done) => server.close(done));
  server.closeAllConnections();
  Promise.all([closed, backup?.stop()]).then(() => process.exit(0));
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
