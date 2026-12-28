// The network the VeilCheck token is planned for. Holder perks read balances and prices here.
import { CHAINS } from './checker.js';

const chain = CHAINS.find((c) => c.id === 'robinhood');

export const TOKEN_NETWORK = {
  id: chain.id,
  name: chain.name,
  chainId: 4663, // pays gas in ETH
  rpcs: chain.rpcs,
  priceSlug: 'robinhood', // its name at GeckoTerminal and DEX Screener
  explorer: 'https://robinhoodchain.blockscout.com',
};
