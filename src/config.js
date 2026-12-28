import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const envFile = join(ROOT, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;
const number = (value, fallback) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
};

// The official VeilCheck token (VEILCK) on Robinhood Chain
export const OFFICIAL_TOKEN = '0xf41d44ffe0ed449219a4bcbc8259d1a1d536537b';
export const tokenAddress = (set, live) => (live && !/^0x[0-9a-f]{40}$/i.test(set) ? OFFICIAL_TOKEN : set);

export const config = {
  port: number(env.PORT, 3000),
  host: env.HOST || '127.0.0.1',
  // The live site's own address. Set SITE_URL only to run it somewhere else.
  publicUrl: (env.SITE_URL ?? (env.NODE_ENV === 'production' ? 'https://veilcheck.xyz' : '')).replace(/\/+$/, ''),
  trustProxy: number(env.TRUST_PROXY, 0), // how many proxies sit in front of this server
  dataDir: env.DATA_DIR || join(ROOT, 'data'),
  signingSeed: env.SIGNING_SEED || '',
  aiEnabled: env.AI_ENABLED === 'true' || Boolean(env.ANTHROPIC_API_KEY),
  aiModel: env.AI_MODEL || 'claude-opus-5-5',
  aiDailyUsd: number(env.AI_DAILY_USD, 1),
  // The live site always uses the official token, unless HOLDER_TOKEN holds another full address. On your own computer, holder perks stay off until HOLDER_TOKEN is set.
  token: {
    address: tokenAddress((env.HOLDER_TOKEN || '').trim(), env.NODE_ENV === 'production'),
    minimumEth: number(env.HOLDER_MINIMUM_ETH, 0.015),
    practicePrice: number(env.PRACTICE_PRICE, 0), // only for npm run rehearsal
    votesFile: env.VOTES_FILE || join(ROOT, 'content', 'votes.json'),
    voteCounting: (env.VOTE_COUNTING || 'tokens').trim().toLowerCase(),
  },
  watchFree: Math.max(1, number(env.WATCH_FREE, 1)), // how many wallets or tokens anyone can watch
  watchHolder: Math.max(1, number(env.WATCH_HOLDER, 25)),
  holderApiPerMinute: Math.max(1, number(env.HOLDER_API_PER_MINUTE, 120)), // token checks get half
  // The bot and the posts are off until their keys are set. The names start with VEILCHECK_ so that no other project's keys can switch them on.
  telegramToken: (env.VEILCHECK_BOT_TOKEN || '').trim(),
  telegramChannel: (env.VEILCHECK_CHANNEL || '').trim(),
  x: { apiKey: env.VEILCHECK_X_API_KEY || '', apiSecret: env.VEILCHECK_X_API_SECRET || '', token: env.VEILCHECK_X_ACCESS_TOKEN || '', tokenSecret: env.VEILCHECK_X_ACCESS_SECRET || '' },
  findTokens: env.FIND_TOKENS !== 'false', // adds new tokens to the project scores
  storageSet: Boolean(env.DATA_DIR),
  // An outside copy of the data, for hosts without a permanent disk. Off until both are set.
  backup: { url: (env.VEILCHECK_BACKUP_URL || '').trim(), token: (env.VEILCHECK_BACKUP_TOKEN || '').trim() },
  proofFile: join(ROOT, 'content', 'token-proof.json'),
  holderBulkPerDay: Math.max(1, number(env.HOLDER_BULK_PER_DAY, 15)),
};
