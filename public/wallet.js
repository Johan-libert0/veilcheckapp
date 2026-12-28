// The "Connect wallet" button. It only asks the wallet for its public address:
// connecting never asks for a signature or a transaction, because either could reveal the public key.
// Cancelling an approval and sending (approvals.js and send.js) do ask for a transaction, one at a time, when their button is pressed.
// Holder sign-in is separate (holder.js). It asks for a signed message, but only if the key has already been seen.
const $ = (id) => document.getElementById(id);
const button = $('connect');
const box = $('wallet-box');
const face = $('connect-label'); // the words on the button
const label = [...face.childNodes];
const SAVED = 'veilcheck-wallet';
const found = new Map(); // id -> { name, icon, provider }
let current = null; // { address, provider }
export const wallet = () => current;

// "0xd8dA…6045", or "0x…6045" on phones, where the .wide part is hidden.
function shortAddress(a) {
  const middle = document.createElement('span');
  middle.className = 'wide';
  middle.textContent = a.slice(2, 6);
  return ['0x', middle, `…${a.slice(-4)}`];
}
const isAddress = (a) => typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a);

// Wallet extensions announce themselves when asked (EIP-6963). Older ones only set window.ethereum.
addEventListener('eip6963:announceProvider', ({ detail }) => {
  if (!detail?.info?.rdns || !detail.provider) return;
  found.set(detail.info.rdns, { name: detail.info.name, icon: detail.info.icon, provider: detail.provider });
  if (recall() === detail.info.rdns) reconnect(detail.info.rdns);
});
dispatchEvent(new Event('eip6963:requestProvider'));
setTimeout(() => {
  if (!found.size && window.ethereum) found.set('browser', { name: 'Browser wallet', provider: window.ethereum });
  if (recall() === 'browser') reconnect('browser');
}, 300);

function recall() {
  try {
    return localStorage.getItem(SAVED);
  } catch {
    return null; // storage is blocked
  }
}
function remember(id) {
  try {
    if (id) localStorage.setItem(SAVED, id);
    else localStorage.removeItem(SAVED);
  } catch {
    /* storage is blocked, so the visitor connects again next time */
  }
}

function setWallet(next) {
  current = next;
  face.replaceChildren(...(next ? shortAddress(next.address) : label));
  button.classList.toggle('connected', Boolean(next));
  if (next) document.documentElement.dataset.wallet = next.address;
  else delete document.documentElement.dataset.wallet;
  document.dispatchEvent(new CustomEvent('wallet', { detail: next?.address ?? null }));
}

const watched = new WeakSet();
function use(id, accounts) {
  const { provider } = found.get(id);
  if (!isAddress(accounts?.[0])) return false;
  setWallet({ address: accounts[0], provider });
  remember(id);
  if (!watched.has(provider)) {
    watched.add(provider);
    provider.on?.('accountsChanged', ([address]) => {
      if (current?.provider !== provider) return;
      close();
      if (isAddress(address)) setWallet({ address, provider });
      else {
        remember(null);
        setWallet(null);
      }
    });
  }
  return true;
}

// Asks quietly, without opening the wallet, whether this site is still connected.
async function reconnect(id) {
  if (current || !found.has(id)) return;
  try {
    use(id, await found.get(id).provider.request({ method: 'eth_accounts' }));
  } catch {
    /* the visitor can connect again by hand */
  }
}

async function connect(id) {
  const wallet = found.get(id);
  show(text(`Open ${wallet.name} and approve the connection.`));
  try {
    if (!use(id, await wallet.provider.request({ method: 'eth_requestAccounts' }))) throw new Error('no address');
    close();
  } catch (err) {
    show(
      text(
        err?.code === 4001
          ? 'You cancelled, so nothing was connected.'
          : err?.code === -32002
            ? `There’s already a request waiting in ${wallet.name}. Open it to finish.`
            : `We couldn’t connect to ${wallet.name}. Make sure it’s unlocked, then try again.`,
      ),
    );
  }
}

async function disconnect() {
  const { provider } = current;
  remember(null);
  setWallet(null);
  close();
  button.focus();
  try {
    await provider.request({ method: 'wallet_revokePermissions', params: [{ eth_accounts: {} }] });
  } catch {
    /* some wallets can't do this; the site has forgotten the address either way */
  }
}

/* ---- The small box under the button ---- */
function text(value) {
  const p = document.createElement('p');
  p.textContent = value;
  return p;
}
function choice(label, onClick, icon) {
  const b = document.createElement('button');
  b.type = 'button';
  if (icon?.startsWith('data:image/')) {
    const img = new Image(22, 22);
    img.src = icon;
    img.alt = '';
    b.append(img);
  }
  b.append(label);
  b.addEventListener('click', onClick);
  return b;
}
function show(...content) {
  box.replaceChildren(...content);
  box.hidden = false;
  button.setAttribute('aria-expanded', 'true');
}
function close() {
  box.hidden = true;
  button.setAttribute('aria-expanded', 'false');
}

function checkMine() {
  close();
  if ($('wallet-check')) document.dispatchEvent(new Event('check-wallet'));
  else location.href = '/app#check';
}

button.addEventListener('click', () => {
  if (!box.hidden) return close();
  if (current) {
    const address = text(current.address);
    address.className = 'addr';
    return show(address, choice('Check this wallet', checkMine), choice('Disconnect', disconnect));
  }
  const wallets = [...found];
  if (wallets.length === 1) return connect(wallets[0][0]);
  if (wallets.length) return show(text('Pick a wallet'), ...wallets.map(([id, w]) => choice(w.name, () => connect(id), w.icon)));
  show(
    text('This browser doesn’t seem to have a wallet.'),
    text('If you’re on a computer, install a wallet extension and reload. If you’re on a phone, use the browser inside your wallet app to open this site. Pasting an address works too.'),
  );
});
document.addEventListener('click', (e) => {
  if (!box.hidden && !e.composedPath().includes($('account'))) close();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !box.hidden) {
    close();
    button.focus();
  }
});

