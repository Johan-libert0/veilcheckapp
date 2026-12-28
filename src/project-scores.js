// Project scores: runs the Token Quantum Check on popular Robinhood Chain tokens and apps, a few times a day.
// The list is in project-scores.json: a selection of tokens that passed one rule on the "listed" date (see "rule" in that file), and of apps that passed "appRule".
import { readFileSync } from 'node:fs';
import { compareControl, snapshot } from './changes.js';
import { CHAINS } from './checker.js';
import { scoreOf, seenPowers } from './token-score.js';
import { checkToken } from './tokencheck.js';

const EVERY_MS = 6 * 60 * 60_000;
const TICK_MS = 5 * 60_000;
const RETRY_MS = 30 * 60_000;
const KEY = 'project-scores';

export const tokens = JSON.parse(readFileSync(new URL('./project-scores.json', import.meta.url), 'utf8'));
const main = CHAINS.filter((c) => c.id === 'robinhood');

// Finds the token on Robinhood Chain only. The keys behind it are still looked for on every network.
const onMain = (address, any) => checkToken(address, { chains: main, any });

export function createScores({ db, check = onMain, list = tokens, found = () => [], now = Date.now, wait = () => false }) {
  // `found` gives the tokens that discover.js added, so the list can grow while the server runs.
  const listedTokens = () => [...list.tokens, ...found()];
  const apps = list.apps ?? [];
  const isApp = (address) => apps.some((t) => t.address === address);
  let running = null;
  let stopping = false;
  let nextAt = 0;
  let timer;

  async function refresh() {
    const before = db.kept(KEY) ?? {};
    const results = {};
    let missed = 0;
    const all = [...listedTokens(), ...apps];
    for (const project of all) {
      const { address, symbol, name } = project;
      if (stopping) return;
      const r = await check(address, isApp(address)).catch(() => null);
      const result = r?.tokens[0];
      if (result && result.status !== 'unfinished') {
        const seen = result.holders.filter((h) => h.status === 'seen');
        const score = scoreOf(result.status, seenPowers(result));
        const old = before[address];
        const control = snapshot(result) ?? old?.control ?? null; // an answer with gaps never replaces a full one
        results[address] = { status: result.status, powers: [...new Set(seen.flatMap((h) => h.powers))], score, checkedAt: r.checkedAt, control };
        db.putScore(address, new Date(now()).toISOString().slice(0, 10), score, result.status);
        const about = { at: new Date(now()).toISOString(), address, symbol, name };
        if (!old && project.found) db.addChange({ ...about, kind: 'new', status: result.status, to: score });
        else if (old && snapshot(result)) for (const change of compareControl(old, results[address])) db.addChange({ ...about, ...change });
      } else {
        missed++;
        if (before[address]) results[address] = before[address]; // the last finished check stands, with its own date
      }
      db.keep(KEY, { ...before, ...results });
    }
    nextAt = now() + (missed ? RETRY_MS : EVERY_MS);
    console.log(`  Project scores: checked ${all.length - missed} of ${all.length}`);
  }

  function tick() {
    if (running || wait() || now() < nextAt) return running;
    running = refresh()
      .catch((err) => {
        nextAt = now() + RETRY_MS;
        console.error(err);
      })
      .finally(() => (running = null));
    return running;
  }

  return {
    tick,
    // Looks again at the next chance, for when a token was added.
    soon: () => (nextAt = 0),
    start() {
      timer = setInterval(tick, TICK_MS);
      return Promise.resolve(tick());
    },
    stop() {
      stopping = true;
      clearInterval(timer);
    },
    read() {
      const results = db.kept(KEY) ?? {};
      const weekAgo = new Date(now() - 7 * 86_400_000).toISOString().slice(0, 10);
      const row = ({ found: added, ...t }) => {
        const { control, ...r } = results[t.address] ?? { status: null };
        if (!r.status) return { ...t, ...(added && { added }), ...r };
        const score = r.score ?? scoreOf(r.status, r.powers);
        const days = db.scoreDays(t.address).filter((d) => d.score !== null).slice(-90).map((d) => [d.day, d.score]);
        const start = days.findLast(([day]) => day <= weekAgo) ?? days[0];
        const week = days.length > 1 && score !== null ? score - start[1] : null; // null until there are two days to compare
        return { ...t, ...(added && { added }), ...r, score, days, week };
      };
      return { listed: list.listed, tokens: listedTokens().map(row), apps: apps.map(row) };
    },
  };
}
