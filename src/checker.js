// Reads public chain data and works out whether a wallet's public key has been revealed.

const urls = (id, defaults) =>
  process.env[`RPC_${id.toUpperCase()}`]?.split(',').map((s) => s.trim()).filter(Boolean) ?? defaults;

// Each network lists backups. They are tried in order until one answers.
export const CHAINS = [
  {
    id: 'robinhood',
    name: 'Robinhood Chain',
    rpcs: ['https://rpc.mainnet.chain.robinhood.com', 'https://robinhood-rpc.publicnode.com', 'https://robinhood.drpc.org'],
    tokens: [
      { symbol: 'USDG', address: '0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168', decimals: 6, asset: 'USD' },
      { symbol: 'USDe', address: '0x5d3a1Ff2b6BAb83b63cd9AD0787074081a52ef34', decimals: 18, asset: 'USD' },
      { symbol: 'WETH', address: '0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73', decimals: 18, asset: 'ETH' },
      { symbol: 'cbBTC', address: '0xcec185eb182c47d1ba1efc84e6959e18cd620be4', decimals: 8, asset: 'BTC' },
    ],
  },
  {
    id: 'ethereum',
    name: 'Ethereum',
    rpcs: ['https://ethereum-rpc.publicnode.com', 'https://eth.drpc.org', 'https://1rpc.io/eth'],
    tokens: [
      { symbol: 'USDC', address: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48', decimals: 6, asset: 'USD' },
      { symbol: 'USDT', address: '0xdAC17F958D2ee523a2206206994597C13D831ec7', decimals: 6, asset: 'USD' },
      { symbol: 'DAI', address: '0x6B175474E89094C44Da98b954EedeAC495271d0F', decimals: 18, asset: 'USD' },
      { symbol: 'WETH', address: '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2', decimals: 18, asset: 'ETH' },
      { symbol: 'WBTC', address: '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599', decimals: 8, asset: 'BTC' },
    ],
  },
  {
    id: 'base',
    name: 'Base',
    rpcs: ['https://mainnet.base.org', 'https://base-rpc.publicnode.com', 'https://base.drpc.org'],
    tokens: [
      { symbol: 'USDC', address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', decimals: 6, asset: 'USD' },
      { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006', decimals: 18, asset: 'ETH' },
      { symbol: 'cbBTC', address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', decimals: 8, asset: 'BTC' },
    ],
  },
  {
    id: 'arbitrum',
    name: 'Arbitrum',
    rpcs: ['https://arb1.arbitrum.io/rpc', 'https://arbitrum-one-rpc.publicnode.com', 'https://arbitrum.drpc.org'],
    tokens: [
      { symbol: 'USDC', address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831', decimals: 6, asset: 'USD' },
      { symbol: 'USDT', address: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', decimals: 6, asset: 'USD' },
      { symbol: 'WETH', address: '0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', decimals: 18, asset: 'ETH' },
      { symbol: 'WBTC', address: '0x2f2a2543B76A4166549F7aaB2e75Bef0aefC5B0f', decimals: 8, asset: 'BTC' },
    ],
  },
  {
    id: 'unichain',
    name: 'Unichain',
    rpcs: ['https://unichain-rpc.publicnode.com', 'https://mainnet.unichain.org', 'https://unichain.drpc.org'],
    tokens: [
      { symbol: 'USDC', address: '0x078D782b760474a361dDA0AF3839290b0EF57AD6', decimals: 6, asset: 'USD' },
      { symbol: 'WETH', address: '0x4200000000000000000000000000000000000006', decimals: 18, asset: 'ETH' },
    ],
  },
  {
    id: 'linea',
    name: 'Linea',
    rpcs: ['https://linea-rpc.publicnode.com', 'https://rpc.linea.build', 'https://linea.drpc.org'],
    tokens: [
      { symbol: 'USDC', address: '0x176211869cA2b568f2A7D4EE941E073a821EE1ff', decimals: 6, asset: 'USD' },
      { symbol: 'WETH', address: '0xe5D7C2a44FfDDf6b295A15c148167daaAf5Cf34f', decimals: 18, asset: 'ETH' },
    ],
  },
].map((c) => ({ ...c, rpcs: urls(c.id, c.rpcs) }));

export const isAddress = (value) => typeof value === 'string' && /^0x[0-9a-fA-F]{40}$/.test(value);

export async function rpc(rpcs, method, params, fetchFn = fetch) {
  let last;
  for (const url of rpcs) {
    try {
      const res = await fetchFn(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        signal: AbortSignal.timeout(6000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = await res.json();
      if (typeof body.result !== 'string' || !body.result.startsWith('0x')) throw new Error(body.error?.message ?? 'empty result');
      return body.result;
    } catch (err) {
      last = err;
    }
  }
  throw last ?? new Error('no connection configured');
}

const balanceOf = (address) => '0x70a08231' + address.slice(2).toLowerCase().padStart(64, '0');

// `sentOnly` skips balances, for when only the key matters.
export async function readChain(chain, address, { tokens = true, sentOnly = false } = {}) {
  const base = { id: chain.id, name: chain.name };
  try {
    const [count, balance, code, held] = await Promise.all([
      rpc(chain.rpcs, 'eth_getTransactionCount', [address, 'latest']),
      sentOnly ? '0x0' : rpc(chain.rpcs, 'eth_getBalance', [address, 'latest']),
      rpc(chain.rpcs, 'eth_getCode', [address, 'latest']),
      tokens
        ? Promise.allSettled(chain.tokens.map((t) => rpc(chain.rpcs, 'eth_call', [{ to: t.address, data: balanceOf(address) }, 'latest'])))
        : [],
    ]);
    // EIP-7702: a normal wallet that signed a delegation has code starting 0xef0100.
    // That signature reveals the key too.
    const delegated = code.toLowerCase().startsWith('0xef0100');
    return {
      ...base,
      ok: true,
      kind: code === '0x' || delegated ? 'wallet' : 'contract',
      delegated,
      sent: Number(BigInt(count)),
      eth: Number(BigInt(balance)) / 1e18,
      tokensOk: held.every((h) => h.status === 'fulfilled' && h.value !== '0x'),
      tokens: held.flatMap((h, i) => {
        if (h.status !== 'fulfilled' || h.value === '0x') return [];
        const { symbol, decimals, asset } = chain.tokens[i];
        const amount = Number(BigInt(h.value)) / 10 ** decimals;
        return amount >= 0.0001 ? [{ symbol, asset, amount }] : [];
      }),
    };
  } catch {
    return { ...base, ok: false };
  }
}

// Chainlink price feeds on Ethereum, so prices need no separate provider.
const FEEDS = {
  ETH: '0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419',
  BTC: '0xF4030086522a5bEEa4988F8cA5B36dbC97BeE88c',
};
const ETHEREUM = CHAINS.find((c) => c.id === 'ethereum');
let priceCache = { at: 0, value: null };

export async function readPrices() {
  if (priceCache.value && Date.now() - priceCache.at < 5 * 60_000) return priceCache.value;
  try {
    const [ETH, BTC] = await Promise.all(
      [FEEDS.ETH, FEEDS.BTC].map(async (to) => {
        // latestRoundData() returns (roundId, answer, startedAt, updatedAt, answeredInRound)
        const hex = (await rpc(ETHEREUM.rpcs, 'eth_call', [{ to, data: '0xfeaf968c' }, 'latest'])).slice(2);
        const price = Number(BigInt('0x' + hex.slice(64, 128))) / 1e8;
        const updated = Number(BigInt('0x' + hex.slice(192, 256)));
        if (!(price > 0) || Date.now() / 1000 - updated > 6 * 3600) throw new Error('stale price');
        return price;
      }),
    );
    priceCache = { at: Date.now(), value: { USD: 1, ETH, BTC } };
    return priceCache.value;
  } catch {
    return null;
  }
}

export function formatAmount(n) {
  if (n === 0) return '0';
  if (n < 0.0001) return '<0.0001';
  return n.toLocaleString('en-US', { maximumFractionDigits: n < 1 ? 4 : 2 });
}

// 60 points for a revealed key, up to 40 more for what sits behind it.
export function valuePoints(usd) {
  if (usd >= 25_000) return 40;
  if (usd >= 2_500) return 30;
  if (usd >= 250) return 20;
  if (usd >= 1) return 10;
  return 0;
}

export const keySeen = (c) => c.ok && c.kind === 'wallet' && (c.sent > 0 || c.delegated);

export function assess(chains, prices) {
  const read = chains.filter((c) => c.ok);
  const partial = read.length < chains.length;
  const rate = prices ?? { USD: 1, ETH: 0, BTC: 0 };
  const usd = read.reduce((sum, c) => sum + c.eth * rate.ETH + c.tokens.reduce((s, t) => s + t.amount * rate[t.asset], 0), 0);
  // One key controls the same address on every EVM chain, so one sighting anywhere counts.
  const seen = read.some(keySeen);

  let status;
  if (seen) status = 'seen';
  else if (read.some((c) => c.kind === 'contract')) status = 'contract';
  else if (partial) status = 'unknown';
  else status = 'unseen';

  const value = status === 'seen' ? valuePoints(usd) : 0;
  return {
    status,
    score: status === 'seen' ? 60 + value : status === 'unseen' ? 5 : null,
    valuePoints: value,
    partial,
    valuePartial: partial || !prices || read.some((c) => !c.tokensOk),
    usd: Math.round(usd),
  };
}

// For Robinhood Chain Exposure: counts only what the wallet holds there, but looks for its key on every network.
export const checkOnRobinhood = (address, options) =>
  checkWallet(address, { read: (c, a) => readChain(c, a, c.id === 'robinhood' ? {} : { tokens: false, sentOnly: true }), ...options });

export async function checkWallet(address, { read = readChain, prices = readPrices, onChain = () => {} } = {}) {
  const [rates, ...chains] = await Promise.all([
    prices(),
    ...CHAINS.map(async (c) => {
      const chain = await read(c, address);
      onChain(chain); // lets the page show each network as it answers
      return chain;
    }),
  ]);
  return {
    address,
    checkedAt: new Date().toISOString(),
    ...assess(chains, rates),
    chains: chains.map((c) =>
      c.ok
        ? {
            id: c.id,
            name: c.name,
            ok: true,
            kind: c.kind,
            seen: keySeen(c),
            sent: c.sent,
            eth: formatAmount(c.eth),
            tokens: c.tokens.map((t) => ({ symbol: t.symbol, amount: formatAmount(t.amount) })),
          }
        : c,
    ),
  };
}
