// Asks the visitor's own wallet to do something on Robinhood Chain. The wallet shows what it is, and nothing happens until they approve it there.
const CHAIN_ID = '0x1237'; // 4663
export const EXPLORER = 'https://robinhoodchain.blockscout.com';
const NETWORK = {
  chainId: CHAIN_ID,
  chainName: 'Robinhood Chain',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: ['https://rpc.mainnet.chain.robinhood.com'],
  blockExplorerUrls: [EXPLORER],
};
export const word = (value) => BigInt(value).toString(16).padStart(64, '0');

export class Stopped extends Error {} // a problem with words for the visitor
export function sayProblem(err) {
  if (err instanceof Stopped) return err.message;
  if (err?.code === 4001 || err?.cause?.code === 4001) return 'You cancelled in your wallet, so nothing was sent.';
  if (err?.code === -32002) return 'There’s already a request waiting in your wallet. Open it to finish.';
  if (/insufficient funds/i.test(err?.message ?? '')) return 'This wallet doesn’t have enough ETH on Robinhood Chain for the network fee.';
  return 'Your wallet couldn’t do that. Nothing was confirmed. Open it to check, then try again.';
}

async function useRobinhood(provider) {
  const on = async () => Number(await provider.request({ method: 'eth_chainId' })) === Number(CHAIN_ID);
  if (await on()) return;
  try {
    await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: CHAIN_ID }] });
  } catch (err) {
    if (err?.code !== 4902 && err?.data?.originalError?.code !== 4902) throw err;
    await provider.request({ method: 'wallet_addEthereumChain', params: [NETWORK] });
  }
  if (!(await on())) throw new Stopped('Your wallet is on another network. Switch it to Robinhood Chain, then try again.');
}

// Returns the transaction's hash once the visitor has approved it.
export async function submit({ address, provider }, { to, data, value = 0n }) {
  await useRobinhood(provider);
  const [account] = await provider.request({ method: 'eth_accounts' });
  if (account?.toLowerCase() !== address.toLowerCase()) throw new Stopped('Your wallet is using a different account now. Switch it back, then try again.');
  return provider.request({ method: 'eth_sendTransaction', params: [{ from: address, to, value: `0x${value.toString(16)}`, chainId: CHAIN_ID, ...(data && { data }) }] });
}

// 'done', 'failed', or 'waiting' if the network hasn't answered after two minutes.
export async function outcome({ provider }, hash) {
  for (const end = Date.now() + 120_000; Date.now() < end; ) {
    await new Promise((done) => setTimeout(done, 1500));
    const receipt = await provider.request({ method: 'eth_getTransactionReceipt', params: [hash] }).catch(() => null);
    if (receipt) return Number(receipt.status) === 1 ? 'done' : 'failed';
  }
  return 'waiting';
}

// Reads an answer that arrives one line at a time.
export async function follow(url, onStep) {
  const res = await fetch(url, { signal: AbortSignal.timeout(170_000) });
  if (!res.ok) throw new Stopped((await res.json()).error);
  let rest = '';
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    rest += value ?? '';
    const lines = rest.split('\n');
    rest = done ? '' : lines.pop();
    for (const line of lines.filter(Boolean)) {
      const data = JSON.parse(line);
      if (data.error) throw new Stopped(data.error);
      if (data.result) return data.result;
      onStep(data);
    }
    if (done) throw new Error('The answer was cut short');
  }
}
export const progress = ({ step, done, of }) =>
  step === 'finding' ? 'Finding when this wallet was active…' : step === 'reading' ? `Reading its history: ${done} of ${of}` : 'Asking each contract what still stands…';
export const make = (tag, className, ...content) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.append(...content);
  return el;
};
export const outside = (path, text, className = '') => {
  const a = make('a', className, text);
  a.href = `${EXPLORER}/${path}`;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
};
