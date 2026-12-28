// Everything that should be settled before the token launches, in one list: npm run launch-check
// Add a contract address to see how our own check rates it: npm run launch-check -- 0x…
// Run it with the live site's settings. It only reads, and changes nothing.
import { config } from './config.js';
import { isAddress } from './checker.js';
import { TOKEN_NETWORK } from './token-network.js';
import { buildProof } from './proof.js';
import { readKey, checkToken } from './tokencheck.js';
import { scoreNetwork } from './token-score.js';

// Each step is { done, name, fix }.
export function proofSteps(p) {
  const step = (name, value) => ({ done: Boolean(value), name, fix: 'fill it in, in content/token-proof.json' });
  return [
    step('Total supply', p.supply),
    step('Launch date', p.launch),
    step('Trading fees', p.fees),
    ...p.wallets.flatMap((w) => [step(`${w.name}: wallet address`, w.address), step(`${w.name}: share of the supply`, w.share), step(`${w.name}: unlock dates`, w.unlocks)]),
    step('Liquidity: amount', p.liquidity.amount),
    step('Liquidity: locked until', p.liquidity.lockedUntil),
    step('Liquidity: link to the lock', p.liquidity.link),
  ];
}
export function contractSteps(result) {
  const n = result.tokens.find((t) => t.id === TOKEN_NETWORK.id);
  if (!n) return [{ done: false, name: 'Token contract', fix: result.silent.includes(TOKEN_NETWORK.name) ? `${TOKEN_NETWORK.name} didn’t answer, so try again` : `no token was found at that address on ${TOKEN_NETWORK.name}` }];
  const powers = [...new Set(n.holders.filter((h) => h.kind !== 'nobody').flatMap((h) => h.powers))];
  const score = scoreNetwork(n);
  const why = {
    unclear: 'there’s no standard record of who controls it. A contract with an owner() function whose ownership was given up would show that nobody does',
    seen: `a seen key still has power over it: ${powers.join(', ')}`,
    unseen: `a key still has power over it: ${powers.join(', ')}. Its first transaction will reveal it`,
    maybe: 'a seen key may have control through another contract',
    contract: 'control ends at a contract we can’t read any further',
    unfinished: 'the check didn’t finish, so try again',
  };
  return [
    { done: n.status === 'none', name: `Our own check of the contract (${score === null ? 'no score' : `score ${score} out of 100`})`, fix: why[n.status] ?? '' },
    { done: !n.upgradeable, name: 'Its code can’t be replaced', fix: 'the contract is upgradeable' },
  ];
}

async function main() {
  const address = process.argv[2] ?? config.token.address;
  const proof = await buildProof({ file: config.proofFile, token: null, network: TOKEN_NETWORK, check: null, keyOf: readKey });
  const steps = [
    { done: Boolean(process.env.DATA_DIR || (config.backup.url && config.backup.token)), name: 'Storage that survives a restart', fix: 'add a disk at your host and set DATA_DIR to it, or set up the free outside backup in the README. Without either, a restart erases votes, alerts and score history' },
    { done: Boolean(config.signingSeed), name: 'A fixed signing key', fix: 'set SIGNING_SEED, or back up data/signing.key' },
    ...proofSteps(proof),
    ...(isAddress(address) ? contractSteps(await checkToken(address)) : [{ done: false, name: 'Token contract', fix: 'run this again with its address, first with a test copy' }]),
  ];
  for (const { done, name, fix } of steps) console.log(`${done ? '  done  ' : '  TO DO '} ${name}${done ? '' : `: ${fix}`}`);
  const left = steps.filter((s) => !s.done).length;
  console.log(left ? `\n${left} of ${steps.length} left to do.` : '\nEverything on the list is done.');
}
if (process.argv[1]?.replaceAll('\\', '/').endsWith('src/launch-check.js')) await main();
