// Turns a name such as vitalik.eth into its address, by asking the ENS records on Ethereum.
import { keccak_256 } from '@noble/hashes/sha3.js';
import { CHAINS } from './checker.js';
import { ask, readAddress } from './tokencheck.js';

const REGISTRY = '0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e';
const ETHEREUM = CHAINS.find((c) => c.id === 'ethereum');
const hash = (data) => Buffer.from(keccak_256(data));

// Only plain letters, numbers and dashes. Other alphabets can hold letters that look the same but lead to someone else.
export function readName(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return name.length <= 100 && /^([a-z0-9-]+\.)+eth$/.test(name) && !name.split('.').some((part) => part.slice(2, 4) === '--') ? name : null;
}
export const nameHash = (name) => name.split('.').reverse().reduce((parent, label) => hash(Buffer.concat([parent, hash(Buffer.from(label))])), Buffer.alloc(32)).toString('hex');

// Null when the name leads nowhere. Throws when no network connection answers.
export async function resolveName(name, { askFn = ask, rpcs = ETHEREUM.rpcs } = {}) {
  const node = nameHash(name);
  const call = async (to, selector) => {
    const address = readAddress(await askFn(rpcs, 'eth_call', [{ to, data: selector + node }, 'latest']));
    return address && BigInt(address) ? address : null;
  };
  const resolver = await call(REGISTRY, '0x0178b8bf'); // resolver(bytes32)
  return resolver && call(resolver, '0x3b3b57de'); // addr(bytes32)
}
