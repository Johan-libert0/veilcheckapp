// Holder votes. The questions are written in content/votes.json.
// Once a vote opens, its wording and dates are locked, so editing the file can't change a vote people have joined.
import { readFile } from 'node:fs/promises';

const READERS = 4;

// Returns the votes that are written correctly, and what's wrong with the others.
// "opens": "launch" means the moment holder perks are first on, and "days" is how long it then stays open.
export function parseVotes(text, now = Date.now()) {
  const votes = [];
  const problems = [];
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error('content/votes.json must hold a list: [ ... ]');
  for (const v of list) {
    const name = v?.id ?? '(no id)';
    const atLaunch = v?.opens === 'launch';
    const opens = atLaunch ? now : Date.parse(v?.opens);
    const closes = atLaunch ? now + (Number.isInteger(v.days) && v.days >= 1 && v.days <= 60 ? v.days * 86_400_000 : NaN) : Date.parse(v?.closes);
    const options = Array.isArray(v?.options) ? v.options : [];
    const text = (s) => typeof s === 'string' && s.trim() !== '';
    const bad =
      !/^[a-z0-9-]{1,60}$/.test(v?.id) ? 'the id may only use small letters, numbers and dashes'
      : votes.some((x) => x.id === v.id) ? 'the id is used twice'
      : !text(v.question) ? 'the question is missing'
      : options.length < 2 || !options.every(text) || new Set(options).size !== options.length ? 'it needs at least two different options'
      : atLaunch && Number.isNaN(closes) ? 'it needs "days", from 1 to 60'
      : !(opens < closes) ? 'the closing time must be after the opening time'
      : '';
    if (bad) problems.push(`${name}: ${bad}`);
    else votes.push({ id: v.id, question: v.question, details: text(v.details) ? v.details : '', options, opens: new Date(opens).toISOString(), closes: new Date(closes).toISOString() });
  }
  return { votes, problems };
}

export function createVotes({ db, token, counting, file, now = Date.now, log = console, read = () => readFile(file, 'utf8') }) {
  let told = '';
  let counted = null;

  async function written() {
    try {
      const { votes, problems } = parseVotes(await read(), now());
      const text = problems.join('\n');
      if (text && text !== told) log.error(`  Votes: skipped in content/votes.json:\n  ${problems.join('\n  ')}`);
      told = text;
      return votes;
    } catch (err) {
      if (err.code !== 'ENOENT' && told !== err.message) log.error('  Votes: couldn’t read content/votes.json:', err.message);
      told = err.message;
      return [];
    }
  }

  // Locks every vote whose opening time has come, and returns the ones still ahead.
  async function sync() {
    const ahead = [];
    for (const vote of await written()) {
      if (db.vote(vote.id)) continue;
      if (Date.parse(vote.opens) > now()) ahead.push(vote);
      else if (Date.parse(vote.closes) > now()) db.openVote(vote.id, { ...vote, counting });
    }
    return ahead;
  }

  // Counts a closed vote. Every voter's balance is read again at one moment after closing,
  // so tokens passed from wallet to wallet during the vote are only counted once.
  async function count({ id, definition }) {
    const ballots = db.ballots(id);
    const block = ballots.length ? await token.block() : null;
    const least = ballots.length ? await token.least() : 0n; // one minimum for everyone in this count
    const tally = definition.options.map(() => ({ votes: 0, units: 0n }));
    let dropped = 0;
    const queue = [...ballots];
    await Promise.all(Array.from({ length: READERS }, async () => {
      for (let b = queue.shift(); b; b = queue.shift()) {
        const units = await token.balance(b.address, block);
        if (units < least) dropped++;
        else {
          tally[b.option].votes++;
          tally[b.option].units += units;
        }
      }
    }));
    const weigh = (t) => (definition.counting === 'tokens' ? t.units : BigInt(t.votes));
    const total = tally.reduce((n, t) => n + weigh(t), 0n);
    db.closeVote(id, {
      countedAt: new Date(now()).toISOString(),
      dropped,
      options: tally.map((t) => ({ votes: t.votes, tokens: token.format(t.units), percent: total ? Number((weigh(t) * 1000n) / total) / 10 : 0 })),
    });
  }

  const isOpen = (v) => !v.result && Date.parse(v.definition.closes) > now();

  return {
    // Called every minute: opens votes, and counts the ones that have closed.
    tick() {
      counted ??= (async () => {
        await sync();
        for (const vote of db.votes()) {
          if (vote.result || isOpen(vote)) continue;
          await count(vote).catch((err) => log.error(`  Votes: couldn’t count “${vote.id}” yet, trying again in a minute:`, err.message));
        }
      })().finally(() => (counted = null));
      return counted;
    },
    async list(address) {
      const ahead = await sync();
      const shown = db.votes().map((v) => ({
        ...v.definition,
        state: v.result ? 'closed' : isOpen(v) ? 'open' : 'counting',
        ballots: db.ballots(v.id).length,
        mine: address ? (db.ballot(v.id, address) ?? null) : null,
        result: v.result,
      }));
      return [...shown, ...ahead.map((v) => ({ ...v, counting, state: 'ahead', ballots: 0, mine: null, result: null }))];
    },
    // Returns a message for the holder if the vote can't be taken.
    async cast(id, option, address) {
      await sync();
      const vote = typeof id === 'string' ? db.vote(id) : undefined;
      if (!vote || !isOpen(vote)) return 'That vote isn’t open.';
      if (!Number.isInteger(option) || !vote.definition.options[option]) return 'Choose one of the options.';
      db.cast(id, address, option);
      return null;
    },
  };
}
