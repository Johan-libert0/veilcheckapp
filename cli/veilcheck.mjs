#!/usr/bin/env node
// VeilCheck for the terminal. One file, with nothing else to install.
// It only reads. It asks veilcheck.xyz about a public address and prints the answer. It can't sign anything or move money.
import { createInterface } from 'node:readline/promises';

const SITE = (process.env.VEILCHECK_URL || 'https://veilcheck.xyz').replace(/\/+$/, '');
const { stdin, stdout, stderr } = process;
const args = process.argv.slice(2);

/* ---- Printing ---- */
const colour = stdout.isTTY && !process.env.NO_COLOR;
const paint = (code) => (s) => (colour ? `\x1b[${code}m${s}\x1b[0m` : `${s}`);
const bold = paint('1');
const dim = paint('2');
const gold = paint('38;2;234;217;176');
const TONES = { good: paint('38;2;160;205;160'), warn: paint('38;2;220;183;111'), stop: paint('38;2;235;146;121'), plain: (s) => s };
const MARKS = { good: '✓', warn: '!', stop: '✗', plain: '·' };
// Token names are written by strangers. Hidden characters in one could move the cursor or rewrite what's on screen, so they're taken out.
const clean = (value) => String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g, '');
const wrap = (text, indent = '  ') => {
  const width = Math.min(stdout.columns || 80, 92) - indent.length;
  const lines = [''];
  for (const word of clean(text).split(' ')) {
    if (lines.at(-1) && lines.at(-1).length + word.length + 1 > width) lines.push('');
    lines[lines.length - 1] += (lines.at(-1) ? ' ' : '') + word;
  }
  return lines.map((l) => indent + l).join('\n');
};
const say = (line = '') => stdout.write(`${line}\n`);
const heading = (tone, title) => say(`\n  ${TONES[tone](bold(`${MARKS[tone]} ${clean(title)}`))}`);
const fact = (name, value) => say(`  ${dim(name.padEnd(14))}${clean(value)}`);
const item = (tone, title, text) => {
  say(`\n  ${TONES[tone](MARKS[tone])} ${bold(clean(title))}`);
  if (text) say(wrap(text, '    '));
};
const more = (path) => say(`\n  ${dim('More at')} ${gold(SITE + path)}\n`);
const NETWORKS = { robinhood: 'Robinhood Chain', ethereum: 'Ethereum', base: 'Base', arbitrum: 'Arbitrum', unichain: 'Unichain', linea: 'Linea' };
const networks = (ids) => ids.map((id) => NETWORKS[id] ?? id).join(', ');
const dollars = (n) => (n == null ? 'Not known' : `$${Math.round(n).toLocaleString('en-US')}`);
const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;

// A small sign of life while the networks answer. It goes to stderr, so it never ends up in a file.
let words = '';
let timer;
function waiting(text) {
  words = text;
  if (!stderr.isTTY || timer) return;
  let n = 0;
  timer = setInterval(() => stderr.write(`\r\x1b[2K  ${'⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'[n++ % 10]} ${words}`), 90);
}
function ready() {
  clearInterval(timer);
  if (timer) stderr.write('\r\x1b[2K');
  timer = undefined;
}

/* ---- Asking VeilCheck ---- */
class Problem extends Error {}
async function open(path, query = {}) {
  const url = new URL(`${SITE}/api/${path}`);
  for (const [k, v] of Object.entries(query)) if (v) url.searchParams.set(k, v);
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(170_000) });
  } catch {
    throw new Problem('We couldn’t reach veilcheck.xyz. Check that you’re online, then try again.');
  }
  if (res.ok) return res;
  const { error } = await res.json().catch(() => ({}));
  throw new Problem(error || 'VeilCheck had a problem. Give it a moment, then try again.');
}
const get = async (path, query) => (await open(path, query)).json();
// Some answers arrive in steps, one line at a time. The last line is the result.
async function follow(path, query) {
  const res = await open(path, query);
  const decoder = new TextDecoder();
  let rest = '';
  let result;
  const line = (text) => {
    if (!text.trim()) return;
    const step = JSON.parse(text);
    if (step.error) throw new Problem(step.error);
    if ('result' in step) result = step.result;
    else if (step.step === 'reading') waiting(`Reading this wallet’s history, part ${step.done} of ${step.of}`);
    else if (step.step === 'asking') waiting('Asking each contract what it still allows');
  };
  for await (const part of res.body) {
    rest += decoder.decode(part, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop();
    lines.forEach(line);
  }
  line(rest);
  if (!result) throw new Problem('The answer was cut short. Give it a moment, then try again.');
  return result;
}

/* ---- What people type ---- */
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
const isName = (a) => /^[^\s/]+\.eth$/i.test(a);
const isBitcoin = (a) => /^(bc1[a-z0-9]{20,90}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/i.test(a);
// Never let a secret leave this computer
const secret = (words) => words.some((w) => /^(0x)?[0-9a-f]{64}$/i.test(w) || /^[5KL][1-9A-HJ-NP-Za-km-z]{50,51}$/.test(w)) || (words.join(' ').match(/\b[a-z]{3,8}\b/gi) ?? []).length >= 12;
const NEVER = 'That looks like a private key or a seed phrase. Nothing was sent, and VeilCheck never needs one. If it’s real, clear it from this terminal’s history. Use your public address instead.';
function need(value, kind = 'address') {
  if (kind === 'address' ? isAddress(value) : value) return value;
  throw new Problem('This isn’t a wallet address. One should have 42 characters and start with 0x.');
}

/* ---- Commands. Each gets its answer, then prints it ---- */
const POWER = {
  seen: ['stop', 'A key in control is already public'],
  maybe: ['warn', 'A seen key could be in control'],
  unfinished: ['warn', 'This check didn’t finish'],
  contract: ['plain', 'This token is controlled by a contract'],
  unseen: ['good', 'The key in control hasn’t been seen'],
  none: ['good', 'Nobody is in control any more'],
  unclear: ['plain', 'We couldn’t tell who controls this token'],
};
const KEYS = { seen: 'key seen', unseen: 'key not seen', contract: 'a contract', unknown: 'not answered' };
const score = (n) => (n == null ? 'None' : `${n} out of 100, lower is better`);

const COMMANDS = {
  wallet: {
    about: 'Has this wallet’s key been seen, and how exposed is it?',
    ask: 'Wallet address or .eth name',
    async read([address]) {
      if (!isName(address ?? '')) need(address ?? '');
      waiting('Looking on six networks');
      return get('v1/wallet', { address });
    },
    show(r) {
      const [tone, title] = { seen: ['warn', 'Your key is already public'], unseen: ['good', 'Your key hasn’t been seen'], contract: ['plain', 'This address is a smart contract'] }[r.status] ?? ['warn', 'This check didn’t finish'];
      heading(tone, title);
      say();
      fact('Address', r.address);
      if (r.status !== 'contract') fact('Score', score(r.score));
      if (r.keySeenOn?.length) fact('Seen on', networks(r.keySeenOn));
      if (r.approximateUsd != null) fact('Value counted', `About ${dollars(r.approximateUsd)}`);
      if (r.notAnswered?.length) fact('No answer from', ` ${networks(r.notAnswered)}`);
      if (r.status === 'seen') say(`\n${wrap('This is normal for any wallet that has sent something. It isn’t a sign that anyone has broken in.')}`);
      more(`/app#check=${r.address}`);
    },
  },
  approvals: {
    about: 'Who can still spend this wallet’s tokens on Robinhood Chain?',
    ask: 'Wallet address',
    async read([address]) {
      need(address ?? '');
      waiting('Finding this wallet’s history');
      return follow('approvals', { address });
    },
    show(r) {
      if (r.contract) return heading('plain', 'This is a contract, not a normal wallet'), more('/approvals');
      const n = r.approvals.length;
      heading(r.approvals.some((a) => a.person) ? 'stop' : n ? 'warn' : 'good', n ? `${n} ${n === 1 ? 'approval is' : 'approvals are'} still open` : 'We found no open approvals');
      for (const a of r.approvals) {
        const reach = a.kind === 'nft' ? `Can move ${a.symbol} number ${a.id}.` : a.kind === 'collection' ? `Can move every ${a.symbol} you hold.` : `Can spend ${a.amount === 'unlimited' ? `any amount of ${a.symbol}` : `up to ${a.amount} ${a.symbol}`}.`;
        item(a.person ? 'stop' : 'warn', a.symbol, `${reach}${a.kind === 'nft' ? '' : ` You hold ${a.held} now.`}`);
        say(`    ${dim('Given to')} ${a.spenderName ? `${clean(a.spenderName)} ` : ''}${clean(a.spender)}${a.given ? dim(`, last set ${day(a.given)}`) : ''}`);
        if (a.ends) say(`    ${dim(`Through Permit2, until ${day(a.ends)}`)}`);
        if (a.person) say(TONES.stop(wrap('This is a personal wallet, not an app. That’s often a scam, so cancel it unless you know whose it is.', '    ')));
        if (a.own === false) say(TONES.warn(wrap('This wallet didn’t send the transaction that set this. It could be a message you signed, or a fake token. If you don’t know the token, leave it alone.', '    ')));
      }
      if (r.from) say(`\n${wrap('This wallet is very busy, so we only read its newest part. Older approvals may be missing.')}`);
      if (r.unread) say(`\n${wrap(`${r.unread} older ${r.unread === 1 ? 'approval' : 'approvals'} couldn’t be checked.`)}`);
      if (r.delegated) say(`\n${wrap('This wallet has handed control to a contract (EIP-7702), which can set approvals in ways we may miss.')}`);
      say(`\n${wrap(`${n ? 'To cancel any of these, open the page below and connect the wallet they belong to. ' : ''}Permissions given with a signed message can be missed.`)}`);
      more('/approvals');
    },
  },
  send: {
    about: 'Is anything wrong with this address before you send to it?',
    ask: 'Address you’re about to pay',
    more: '[--from your address]',
    async read([to], { from }) {
      need(to ?? '');
      if (from) need(from);
      waiting('Looking at the address');
      const r = await get('send/check', { to, from });
      const compare = from && !r.findings.some((f) => f.tone === 'stop');
      if (!compare) return { ...r, compared: false };
      waiting('Comparing it with your history');
      const past = await follow('send/history', { to, from });
      return { ...r, findings: [...r.findings, ...past.findings], compared: true };
    },
    show(r) {
      const has = (tone) => r.findings.some((f) => f.tone === tone);
      heading(has('stop') ? 'stop' : has('warn') ? 'warn' : 'good', has('stop') ? 'Don’t send to this address' : has('warn') ? 'Read this before you send' : 'We found nothing wrong');
      say();
      fact('Address', r.to);
      for (const f of r.findings) item(f.tone in MARKS ? f.tone : 'plain', f.title, f.text);
      if (!r.compared && !has('stop')) say(`\n${wrap('Add --from and your own public address to check whether this is a lookalike of one you’ve sent to before.')}`);
      say(`\n${wrap('We don’t keep a list of scammers, so an address with nothing wrong here can still belong to one.')}`);
      more('/send');
    },
    code: (r) => (r.findings.some((f) => f.tone === 'stop') ? 2 : 0),
  },
  token: {
    about: 'Who holds power over this token, and is their key public?',
    ask: 'Token contract address',
    async read([address]) {
      need(address ?? '');
      waiting('Finding who controls it');
      return get('v1/token', { address });
    },
    show(r) {
      if (r.found !== 'token') heading('plain', { contract: 'This is a contract, but not a token', nothing: 'There’s no contract at this address' }[r.found] ?? 'This check didn’t finish');
      for (const t of r.networks ?? []) {
        const [tone, title] = POWER[t.status] ?? POWER.unclear;
        heading(tone, title);
        say();
        fact('Token', `${clean(t.symbol)}${t.name && t.name !== t.symbol ? ` (${clean(t.name)})` : ''} on ${NETWORKS[t.network] ?? t.network}`);
        fact('Score', score(t.score));
        fact('Code', t.codeCanChange ? 'Can be replaced' : 'We found no way to replace it');
        for (const c of t.control) fact('Control', `${c.address}, ${KEYS[c.key] ?? c.key}${c.powers?.length ? `, ${c.powers.join(' and ')}` : ''}`);
        if (t.mayHaveMoreControl) say(`\n${wrap('Someone else may have control that we couldn’t read.')}`);
      }
      more(`/token#check=${r.address}`);
    },
  },
  bitcoin: {
    about: 'Has the key behind this Bitcoin address been seen?',
    ask: 'Bitcoin address',
    async read([address]) {
      if (!isBitcoin(address ?? '')) throw new Problem('This isn’t a Bitcoin address. One starts with bc1, 1 or 3.');
      waiting('Reading the Bitcoin records');
      return get('v1/bitcoin', { address });
    },
    show(r) {
      const [tone, title] = { seen: ['warn', 'This key is already public'], unseen: ['good', 'This key hasn’t been seen'] }[r.status] ?? ['warn', 'This check didn’t finish'];
      heading(tone, title);
      say();
      fact('Address', r.address);
      fact('Score', score(r.score));
      if (r.approximateUsd != null) fact('Value counted', `About ${dollars(r.approximateUsd)}`);
      more('/bitcoin');
    },
  },
  scores: {
    about: 'Every Robinhood Chain project we score',
    async read() {
      waiting('Reading the scores');
      return get('v1/scores');
    },
    show(r) {
      say(`\n  ${bold(gold('Robinhood Chain projects'))}\n`);
      for (const p of r.projects) {
        const [tone] = POWER[p.status] ?? POWER.unclear;
        say(`  ${TONES[tone](String(p.score ?? '-').padStart(3))}  ${clean(p.symbol || p.name).slice(0, 14).padEnd(15)}${dim((POWER[p.status] ?? POWER.unclear)[1])}`);
      }
      more('/scores');
    },
  },
};

function help() {
  say(`\n  ${bold(gold('VEILCHECK'))}  ${dim('Lift the veil on your wallet.')}\n`);
  for (const [name, c] of Object.entries(COMMANDS)) say(`  ${bold(`veilcheck ${name}`.padEnd(21))} ${dim((c.ask ? '<address>' : '').padEnd(10))} ${c.about}`);
  say(`\n  ${dim('--from 0x…')}   with send, compares the address with your own history`);
  say(`  ${dim('--json')}       prints the answer as JSON, for scripts`);
  say(`\n${wrap('It only reads public records. It can’t sign or move anything, and it never asks for a seed phrase or private key.')}`);
  say(`\n  ${dim('Guide at')} ${gold(`${SITE}/terminal`)}\n`);
}

async function run(name, rest, options) {
  const command = COMMANDS[name];
  try {
    const result = await command.read(rest, options);
    ready();
    if (options.json) say(JSON.stringify(result, null, 2));
    else command.show(result);
    return command.code?.(result) ?? 0;
  } finally {
    ready();
  }
}

// With no command, it asks what to do
async function menu() {
  const names = Object.keys(COMMANDS);
  const lines = createInterface({ input: stdin, output: stdout });
  lines.on('SIGINT', () => (say(), process.exit(0)));
  say(`\n  ${bold(gold('VEILCHECK'))}  ${dim('Lift the veil on your wallet.')}\n`);
  names.forEach((n, i) => say(`  ${gold(i + 1)}  ${COMMANDS[n].about}`));
  say(`  ${gold('q')}  Quit`);
  for (;;) {
    const pick = (await lines.question(`\n  ${bold('Pick a number')} `)).trim().toLowerCase();
    if (['q', 'quit', 'exit'].includes(pick)) return lines.close();
    if (secret(pick.split(/\s+/))) { say(TONES.stop(`\n${wrap(NEVER)}`)); continue; }
    const name = names[Number(pick) - 1] ?? names.find((n) => n === pick);
    if (!name) { say(`  Type a number from 1 to ${names.length}, or q to quit.`); continue; }
    try {
      const { ask } = COMMANDS[name];
      const given = ask ? (await lines.question(`  ${bold(ask)} `)).trim() : '';
      if (secret(given.split(/\s+/))) throw new Problem(NEVER);
      const from = name === 'send' ? (await lines.question(`  ${bold('Your own address')} ${dim('(Enter to skip)')} `)).trim() : '';
      if (secret(from.split(/\s+/))) throw new Problem(NEVER);
      await run(name, given ? [given] : [], { from });
    } catch (err) {
      if (!(err instanceof Problem)) throw err;
      say(TONES.stop(`\n${wrap(err.message)}`));
    }
  }
}

async function main() {
  const words = [];
  const options = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--json') options.json = true;
    else if (a === '--from') options.from = args[++i] ?? '';
    else if (a.startsWith('--from=')) options.from = a.slice(7);
    else if (['--help', '-h', 'help'].includes(a)) return help();
    else if (a.startsWith('-')) throw new Problem(`There’s no option called ${clean(a)}. Run it with --help to see them all.`);
    else words.push(a);
  }
  if (secret([...words, options.from ?? ''])) throw new Problem(NEVER);
  if ('from' in options && !options.from) throw new Problem('Put your own public address after --from.');
  const [first, ...rest] = words;
  if (!first) return stdin.isTTY && stdout.isTTY ? menu() : help();
  if (Object.hasOwn(COMMANDS, first)) process.exitCode = await run(first, rest, options);
  else if (isAddress(first) || isName(first)) process.exitCode = await run('wallet', [first], options);
  else if (isBitcoin(first)) process.exitCode = await run('bitcoin', [first], options);
  else throw new Problem(`We don’t know “${clean(first)}”. Run it with --help to see what you can do.`);
}

main().catch((err) => {
  ready();
  stderr.write(`${TONES.stop(`\n${wrap(err instanceof Problem ? err.message : 'Something went wrong. Please try again.')}`)}\n\n`);
  process.exitCode = 1;
});
