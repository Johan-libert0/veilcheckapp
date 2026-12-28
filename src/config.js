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
  watchFree: Math.max(1, number(env.WATCH_FREE, 1)), // how many wallets or tokens anyone can watch
  // The bot and the posts are off until their keys are set. The names start with VEILCHECK_ so that no other project's keys can switch them on.
  telegramToken: (env.VEILCHECK_BOT_TOKEN || '').trim(),
  telegramChannel: (env.VEILCHECK_CHANNEL || '').trim(),
  findTokens: env.FIND_TOKENS !== 'false', // adds new tokens to the project scores
  storageSet: Boolean(env.DATA_DIR),
  // An outside copy of the data, for hosts without a permanent disk. Off until both are set.
  backup: { url: (env.VEILCHECK_BACKUP_URL || '').trim(), token: (env.VEILCHECK_BACKUP_TOKEN || '').trim() },
};
