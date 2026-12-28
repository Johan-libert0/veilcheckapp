import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function openDb(dir) {
  if (dir !== ':memory:') mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir, 'veilcheck.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS ai_spend (day TEXT PRIMARY KEY, usd REAL NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_cache (key TEXT PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS exposure (day TEXT PRIMARY KEY, summary TEXT NOT NULL, wallets TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS chain_exposure (day TEXT PRIMARY KEY, summary TEXT NOT NULL, wallets TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS kept (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS votes (id TEXT PRIMARY KEY, definition TEXT NOT NULL, result TEXT);
    CREATE TABLE IF NOT EXISTS ballots (vote_id TEXT NOT NULL REFERENCES votes(id), address TEXT NOT NULL, option INTEGER NOT NULL, PRIMARY KEY (vote_id, address));
    CREATE TABLE IF NOT EXISTS tallies (day TEXT NOT NULL, name TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (day, name));
    CREATE TABLE IF NOT EXISTS badge_use (token TEXT PRIMARY KEY, day TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS score_days (address TEXT NOT NULL, day TEXT NOT NULL, score INTEGER, status TEXT NOT NULL, PRIMARY KEY (address, day));
    CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, address TEXT NOT NULL, about TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS changes_address ON changes (address);
    CREATE TABLE IF NOT EXISTS posts (change_id INTEGER NOT NULL, target TEXT NOT NULL, PRIMARY KEY (change_id, target));
    CREATE TABLE IF NOT EXISTS alerts (endpoint TEXT PRIMARY KEY, items TEXT NOT NULL, holder TEXT, at INTEGER NOT NULL);
  `);
  const q = (sql) => db.prepare(sql);
  const s = {
    spend: q('SELECT usd FROM ai_spend WHERE day = ?'),
    addSpend: q('INSERT INTO ai_spend VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET usd = MAX(0, usd + excluded.usd)'),
    getCache: q('SELECT text FROM ai_cache WHERE key = ?'),
    putCache: q('INSERT OR REPLACE INTO ai_cache VALUES (?, ?, ?)'),
    keep: q('INSERT OR REPLACE INTO kept VALUES (?, ?)'),
    kept: q('SELECT value FROM kept WHERE key = ?'),
    openVote: q('INSERT OR IGNORE INTO votes VALUES (?, ?, NULL)'),
    closeVote: q('UPDATE votes SET result = ? WHERE id = ? AND result IS NULL'),
    vote: q('SELECT id, definition, result FROM votes WHERE id = ?'),
    votes: q('SELECT id, definition, result FROM votes ORDER BY rowid DESC'),
    cast: q('INSERT INTO ballots VALUES (?, ?, ?) ON CONFLICT(vote_id, address) DO UPDATE SET option = excluded.option'),
    ballot: q('SELECT option FROM ballots WHERE vote_id = ? AND address = ?'),
    ballots: q('SELECT address, option FROM ballots WHERE vote_id = ?'),
    tally: q('INSERT INTO tallies VALUES (?, ?, 1) ON CONFLICT(day, name) DO UPDATE SET n = n + 1'),
    totals: q('SELECT name, SUM(n) AS n, MIN(day) AS since FROM tallies GROUP BY name'),
    useBadge: q('INSERT INTO badge_use VALUES (?, ?) ON CONFLICT(token) DO UPDATE SET day = excluded.day'),
    badges: q('SELECT COUNT(*) AS n FROM badge_use WHERE day >= ?'),
    putAlert: q('INSERT OR REPLACE INTO alerts VALUES (?, ?, ?, ?)'),
    getAlert: q('SELECT holder FROM alerts WHERE endpoint = ?'),
    updateAlert: q('UPDATE alerts SET items = ? WHERE endpoint = ? AND at = ?'),
    dropAlert: q('DELETE FROM alerts WHERE endpoint = ?'),
    trimAlerts: q('DELETE FROM alerts WHERE at < ?'),
    alerts: q('SELECT endpoint, items, holder, at FROM alerts'),
    alertCount: q('SELECT COUNT(*) AS n FROM alerts'),
    putScore: q('INSERT OR REPLACE INTO score_days VALUES (?, ?, ?, ?)'),
    scoreDays: q('SELECT day, score, status FROM (SELECT * FROM score_days WHERE address = ? ORDER BY day DESC LIMIT 365) ORDER BY day'),
    addChange: q('INSERT INTO changes (at, address, about) VALUES (?, ?, ?)'),
    changes: q('SELECT * FROM changes WHERE id < ? ORDER BY id DESC LIMIT ?'),
    changesOf: q('SELECT * FROM changes WHERE address = ? ORDER BY id DESC LIMIT ?'),
    unposted: q('SELECT * FROM changes WHERE at >= ? AND id NOT IN (SELECT change_id FROM posts WHERE target = ?) ORDER BY id LIMIT ?'),
    posted: q('INSERT OR IGNORE INTO posts VALUES (?, ?)'),
    changesMade: q('SELECT total_changes() AS n'),
    trimCache: q('DELETE FROM ai_cache WHERE at < ?'),
  };

  // One daily count: a short summary for each day, and the wallets behind it.
  function counts(table) {
    const put = q(`INSERT OR REPLACE INTO ${table} VALUES (?, ?, ?)`);
    const get = q(`SELECT wallets FROM ${table} WHERE day = ?`);
    const days = q(`SELECT day, summary FROM (SELECT day, summary FROM ${table} ORDER BY day DESC LIMIT 365) ORDER BY day`);
    return {
      saveExposure: (day, summary, wallets) => put.run(day, JSON.stringify(summary), JSON.stringify(wallets)),
      exposureDays: () => days.all().map((r) => ({ day: r.day, ...JSON.parse(r.summary) })), // the last year, oldest first
      exposureWallets: (day) => JSON.parse(get.get(day)?.wallets ?? '[]'),
    };
  }

  const today = () => new Date().toISOString().slice(0, 10);
  const change = ({ id, at, address, about }) => ({ id, at, address, ...JSON.parse(about) });
  const vote = (r) => r && { id: r.id, definition: JSON.parse(r.definition), result: r.result && JSON.parse(r.result) };

  return {
    spentOn: (day) => s.spend.get(day)?.usd ?? 0,
    addSpend: (day, usd) => s.addSpend.run(day, usd),
    cached: (key) => s.getCache.get(key)?.text,
    cache(key, text) {
      s.trimCache.run(Date.now() - 30 * 86_400_000);
      s.putCache.run(key, text, Date.now());
    },
    ...counts('exposure'), // the exchange wallets
    chain: counts('chain_exposure'), // the large Robinhood Chain wallets
    keep: (key, value) => s.keep.run(key, JSON.stringify(value)),
    kept: (key) => JSON.parse(s.kept.get(key)?.value ?? 'null'),
    // How many checks visitors have finished, and since when. No addresses.
    countCheck() {
      const { total, since } = this.checks();
      this.keep('checks', { total: total + 1, since });
    },
    checks() {
      return this.kept('checks') ?? { total: 0, since: new Date().toISOString().slice(0, 10) };
    },
    // Anonymous totals for the stats page.
    count: (name) => s.tally.run(today(), name),
    totals: () => Object.fromEntries(s.totals.all().map((r) => [r.name, { total: r.n, since: r.since }])),
    useBadge: (token) => s.useBadge.run(token, today()),
    badgesSince: (day) => s.badges.get(day).n,
    // Key alerts: a browser's push address, and what it watches.
    putAlert: (endpoint, items, holder, at) => s.putAlert.run(endpoint, JSON.stringify(items), holder, at),
    alertHolder: (endpoint) => s.getAlert.get(endpoint)?.holder ?? null,
    hasAlert: (endpoint) => Boolean(s.getAlert.get(endpoint)),
    updateAlert: (endpoint, items, at) => s.updateAlert.run(JSON.stringify(items), endpoint, at),
    dropAlert: (endpoint) => s.dropAlert.run(endpoint),
    trimAlerts: (before) => s.trimAlerts.run(before),
    alerts: () => s.alerts.all().map((r) => ({ ...r, items: JSON.parse(r.items) })),
    alertCount: () => s.alertCount.get().n,
    // Project scores, one a day, and every change that was noticed. Addresses are in lower case.
    putScore: (address, day, score, status) => s.putScore.run(address, day, score, status),
    scoreDays: (address) => s.scoreDays.all(address).map((r) => ({ ...r })),
    addChange: ({ at, address, ...about }) => s.addChange.run(at, address, JSON.stringify(about)),
    changes: ({ limit = 50, before = Number.MAX_SAFE_INTEGER } = {}) => s.changes.all(before, limit).map(change), // newest first
    changesOf: (address, limit = 20) => s.changesOf.all(address, limit).map(change),
    unposted: (target, since, limit) => s.unposted.all(since, target, limit).map(change), // oldest first
    posted: (id, target) => s.posted.run(id, target),
    openVote: (id, definition) => s.openVote.run(id, JSON.stringify(definition)),
    closeVote: (id, result) => s.closeVote.run(JSON.stringify(result), id),
    vote: (id) => vote(s.vote.get(id)),
    votes: () => s.votes.all().map(vote),
    cast: (id, address, option) => s.cast.run(id, address, option),
    ballot: (id, address) => s.ballot.get(id, address)?.option,
    ballots: (id) => s.ballots.all(id),
    // For the outside copy (backup.js): how much has changed since the start, and a tidy copy without what can be made again.
    changesMade: () => s.changesMade.get().n,
    copyTo(path) {
      db.prepare('VACUUM INTO ?').run(path);
      const copy = new DatabaseSync(path);
      try {
        copy.exec('DELETE FROM ai_cache');
        for (const table of ['exposure', 'chain_exposure']) copy.exec(`UPDATE ${table} SET wallets = '[]' WHERE day < (SELECT MAX(day) FROM ${table})`); // only the latest list is ever read
        copy.exec('VACUUM');
      } finally {
        copy.close();
      }
    },
    close: () => db.close(),
  };
}
