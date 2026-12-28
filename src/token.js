// The VeilCheck token on its own network (see token-network.js): who holds it, and how much.
// Nothing here runs until the token's details are in .env (see "Holder perks" in the README).
import { isAddress, readPrices, rpc } from './checker.js';
import { TOKEN_NETWORK } from './token-network.js';
import { createPrice } from './price.js';

const pad = (address) => address.slice(2).toLowerCase().padStart(64, '0');

// How many of the token's smallest units an amount of ETH buys at this price, rounded up.
export function unitsFor(eth, price, decimals) {
  return (BigInt(Math.ceil((eth / price) * 1e6)) * 10n ** BigInt(decimals) + 999_999n) / 1_000_000n;
}

export function fromUnits(units, decimals) {
  const digits = units.toString().padStart(decimals + 1, '0');
  const whole = digits.slice(0, digits.length - decimals).replace(/\B(?=(\d{3})+$)/g, ',');
  const part = digits.slice(digits.length - decimals).slice(0, 2).replace(/0+$/, '');
  return decimals && part ? `${whole}.${part}` : whole;
}

// What still has to be filled in before holder perks can start. Empty when everything is there.
export function missingSettings({ address, minimumEth, voteCounting }) {
  const wrong = [];
  if (!isAddress(address)) wrong.push('HOLDER_TOKEN (the token’s full 0x address)');
  if (!(minimumEth > 0)) wrong.push('HOLDER_MINIMUM_ETH (an amount of ETH above 0, such as 0.015)');
  if (!['wallet', 'tokens'].includes(voteCounting)) wrong.push('VOTE_COUNTING (wallet or tokens)');
  return wrong;
}

// The token's price in ETH. Both prices are read in dollars, then divided.
function priceInEth(address) {
  const usd = createPrice({ address });
  return async () => {
    const [token, rates] = await Promise.all([usd(), readPrices()]);
    if (!rates) throw Object.assign(new Error('the price of ETH couldn’t be read'), { noPrice: true });
    return token / rates.ETH;
  };
}

export async function openToken({ address, minimumEth, practicePrice = 0, price = practicePrice ? async () => practicePrice : priceInEth(address), rpcs = TOKEN_NETWORK.rpcs, call = rpc }) {
  const ask = (data, block = 'latest') => call(rpcs, 'eth_call', [{ to: address, data }, block]);
  const decimals = Number(BigInt(await ask('0x313ce567')));
  if (!(decimals <= 36)) throw new Error('that address doesn’t look like a token');

  let symbol = 'VeilCheck';
  try {
    const hex = (await ask('0x95d89b41')).slice(2);
    const length = Number(BigInt('0x' + hex.slice(64, 128)));
    symbol = Buffer.from(hex.slice(128, 128 + length * 2), 'hex').toString('utf8').replace(/[^\w$.-]/g, '').slice(0, 12) || symbol;
  } catch {
    /* some tokens have no readable symbol */
  }

  const token = {
    address,
    symbol,
    minimum: `${minimumEth} ETH`,
    format: (units) => fromUnits(units, decimals),
    least: async () => unitsFor(minimumEth, await price(), decimals), // follows the price, so it changes
    block: () => call(rpcs, 'eth_blockNumber', []),
    supply: async () => BigInt(await ask('0x18160ddd')),
    async balance(owner, block) {
      const hex = await ask('0x70a08231' + pad(owner), block);
      if (hex === '0x') throw new Error('the token didn’t answer');
      return BigInt(hex);
    },
  };
  await token.balance('0x' + '1'.repeat(40)); // make sure balances can be read before anything is switched on
  return token;
}
