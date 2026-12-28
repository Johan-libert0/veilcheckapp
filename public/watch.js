// Key alerts. The list lives in this browser. It's only stored on our server while alerts are on.
import { toAddress, whyNot } from './names.js';
import { RESULTS } from './token-results.js';

const $ = (id) => document.getElementById(id);
const SAVED = 'veilcheck-watch';
const short = (a) => `${a.slice(0, 8)}…${a.slice(-6)}`;
const OFFLINE = 'The server couldn’t be reached. Check that you’re online, then try again.';
const canAlert = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
let settings = null; // { key, limit, holderLimit, live }
let subscription = null;
let busy = false;

function read() {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED));
    return Array.isArray(list) ? list.filter((i) => typeof i?.address === 'string' && typeof i.kind === 'string') : [];
  } catch {
    return [];
  }
}
let list = read(); // { kind, address, state, was, at }: `was` is the state before a change that hasn't been marked as read
const save = () => {
  try {
    localStorage.setItem(SAVED, JSON.stringify(list));
  } catch {
    $('form-msg').textContent = 'Your browser wouldn’t save the list. It may be blocking storage for this site.';
  }
};

class Refused extends Error {}
async function ask(path, body) {
  const res = await fetch(path, { signal: AbortSignal.timeout(90_000), ...(body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  const data = await res.json();
  if (!res.ok) throw new Refused(data.error);
  return data;
}
const explain = (err) => (err instanceof Refused ? err.message : OFFLINE);

/* ---- The list ---- */
const KIND = { wallet: 'Wallet', token: 'Token', bitcoin: 'Bitcoin address' };
function words(kind, state) {
  if (!state) return ['Not checked yet', 'plain'];
  const [name] = state.split(':');
  if (kind === 'token') return RESULTS[name] ?? ['Can’t tell', 'plain'];
  return { seen: ['Key seen', 'alarm'], unseen: ['Key unseen', 'good'], contract: ['Smart contract', 'plain'] }[name] ?? ['Can’t tell', 'plain'];
}
function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}
function change(item) {
  if (item.kind === 'token' && words('token', item.was)[0] === words('token', item.state)[0]) return 'Changed: who controls this token, or one of their keys, isn’t the same as before.';
  return `Changed: this was “${words(item.kind, item.was)[0]}” before.`;
}
const page = ({ kind, address }) => (kind === 'token' ? `/token/${address}` : kind === 'bitcoin' ? `/bitcoin#${address}` : `/app#wallet=${address}`);

function show() {
  $('list').replaceChildren(...list.map((item, i) => {
    const li = el('li');
    const [label, tone] = words(item.kind, item.state);
    const state = el('strong', label);
    state.dataset.tone = tone;
    const about = el('div');
    const address = el('span', short(item.address), 'addr');
    address.title = item.address;
    about.append(el('span', `${KIND[item.kind]} `), address, el('br'), state);
    if (item.was) about.append(el('p', change(item), 'changed'));
    if (item.at) about.append(el('p', `Checked ${new Date(item.at).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}`, 'note'));
    if (settings && i >= settings.limit) about.append(el('p', 'Paused, because it’s over the number you can watch.', 'note'));
    const buttons = el('div', '', 'actions');
    const open = el('a', 'Open check', 'button');
    open.href = page(item);
    const remove = el('button', 'Remove');
    remove.setAttribute('aria-label', `Stop watching ${short(item.address)}`);
    remove.disabled = busy;
    remove.addEventListener('click', () => {
      list = list.filter((x) => x !== item);
      save();
      show();
      sync();
    });
    if (item.was) {
      const read = el('button', 'Mark as read');
      read.addEventListener('click', () => {
        delete item.was;
        save();
        show();
      });
      buttons.append(read);
    }
    buttons.append(open, remove);
    li.append(about, buttons);
    return li;
  }));
  $('empty').hidden = list.length > 0;
  $('again').hidden = !list.length;
  $('again').disabled = $('submit').disabled = busy;
  $('again').textContent = busy ? 'Checking…' : 'Check now';
  $('alerts').hidden = !canAlert || (!list.length && !subscription);
  $('alerts').textContent = subscription ? 'Turn off alerts' : 'Turn on alerts';
}

const active = () => list.slice(0, settings?.limit ?? 1);
async function check() {
  if (busy || !list.length) return;
  busy = true;
  $('form-msg').textContent = '';
  show();
  try {
    const { items } = await ask('/api/watch', { items: active().map(({ kind, address }) => ({ kind, address })) });
    let missed = 0;
    for (const fresh of items) {
      const mine = list.find((i) => i.kind === fresh.kind && i.address === fresh.address);
      if (!mine) continue;
      if (!fresh.state) missed++;
      else {
        if (mine.state && mine.state !== fresh.state) mine.was ??= mine.state;
        Object.assign(mine, { state: fresh.state, at: Date.now() });
      }
    }
    save();
    if (missed) $('form-msg').textContent = `${missed === 1 ? 'One address' : `${missed} addresses`} couldn’t be checked right now. Try again in a minute.`;
  } catch (err) {
    $('form-msg').textContent = explain(err);
  }
  busy = false;
  show();
  await sync();
}
$('again').addEventListener('click', check);

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (busy) return;
  let input = $('address').value.trim();
  try {
    $('address').value = input = await toAddress(input);
  } catch (err) {
    $('form-msg').textContent = whyNot(err);
    return;
  }
  const evm = /^0x[0-9a-fA-F]{40}$/.test(input);
  const problem =
    !evm && !/^(bc1|1|3)[a-zA-Z0-9]{24,87}$/i.test(input) ? 'This doesn’t look like a full address. It should start with 0x, 1, 3 or bc1, or be a .eth name.'
    : settings && list.length >= settings.limit ? `You can watch ${settings.limit === 1 ? 'one address' : `${settings.limit} addresses`} at the moment. Remove one to make room.`
    : '';
  $('form-msg').textContent = problem;
  if (problem) return $('address').focus();
  const item = evm ? { kind: $('form').elements.kind.value, address: input.toLowerCase() } : { kind: 'bitcoin', address: /^bc1/i.test(input) ? input.toLowerCase() : input };
  if (list.some((i) => i.kind === item.kind && i.address === item.address)) return void ($('form-msg').textContent = 'You’re already watching that one.');
  busy = true;
  show();
  try {
    // Ask about it first, so a mistyped address never joins the list.
    const { items } = await ask('/api/watch', { items: [item] });
    list.push({ ...item, state: items[0].state, at: items[0].state ? Date.now() : undefined });
    save();
    $('address').value = '';
  } catch (err) {
    $('form-msg').textContent = explain(err);
  }
  busy = false;
  show();
  await sync();
});

/* ---- Alerts ---- */
async function sync() {
  if (!subscription) return;
  try {
    await ask('/api/watch/alerts', { endpoint: subscription.endpoint, items: active().map(({ kind, address, state }) => ({ kind, address, state })) });
    $('alerts-msg').textContent = list.length ? 'Alerts are on in this browser.' : 'Alerts are on, but your list is empty.';
  } catch (err) {
    $('alerts-msg').textContent = `Your alerts weren’t updated. ${explain(err)}`;
  }
}
const bytes = (text) => Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

$('alerts').addEventListener('click', async () => {
  $('alerts').disabled = true;
  $('alerts-msg').textContent = subscription ? 'Turning alerts off…' : 'Turning alerts on. Your browser may ask you to allow them…';
  try {
    if (subscription) {
      const { endpoint } = subscription;
      await subscription.unsubscribe();
      subscription = null;
      await ask('/api/watch/stop', { endpoint });
      $('alerts-msg').textContent = 'Alerts are off, and our server has deleted its copy of your list.';
    } else if ((await Notification.requestPermission()) !== 'granted') {
      $('alerts-msg').textContent = 'Your browser is blocking notifications from this site. Allow them in its settings, then try again.';
    } else {
      settings ??= await ask('/api/watch');
      await navigator.serviceWorker.register('/sw.js');
      const worker = await navigator.serviceWorker.ready;
      subscription = await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(settings.key) });
      await sync();
    }
  } catch (err) {
    $('alerts-msg').textContent = err instanceof Refused ? err.message : 'Your browser couldn’t change its alerts. Try again, or use another browser.';
  }
  $('alerts').disabled = false;
  show();
});

async function start() {
  show();
  if (!canAlert) $('alerts-msg').textContent = 'This browser can’t receive alerts, but you can still check your list here.';
  try {
    settings = await ask('/api/watch');
    const count = settings.limit === 1 ? 'one address' : `${settings.limit} addresses`;
    $('limit').textContent = `You can watch ${count}.`;
    if (settings.limit < settings.holderLimit) {
      const link = Object.assign(el('a', settings.live ? 'sign in' : 'planned holder perk'), { href: '/rewards' });
      $('limit').append(...(settings.live ? [` Holders can watch ${settings.holderLimit}, after they `, link, '.'] : [` Watching up to ${settings.holderLimit} is a `, link, '.']));
    }
    if (settings.telegram) {
      const bot = Object.assign(el('a', `@${settings.telegram}`), { href: `https://t.me/${settings.telegram}`, target: '_blank', rel: 'noopener noreferrer' });
      $('limit').append(' Prefer Telegram? Our bot is ', bot, '.');
    }
  } catch (err) {
    $('limit').textContent = explain(err);
  }
  if (canAlert) {
    const worker = await navigator.serviceWorker.getRegistration('/sw.js').catch(() => undefined);
    subscription = (await worker?.pushManager.getSubscription().catch(() => null)) ?? null;
    // A subscription made with an older key would never receive anything.
    const old = subscription?.options.applicationServerKey;
    if (old && settings && btoa(String.fromCharCode(...new Uint8Array(old))) !== btoa(String.fromCharCode(...bytes(settings.key)))) {
      await subscription.unsubscribe();
      subscription = null;
      $('alerts-msg').textContent = 'Your alerts need to be turned on again.';
    }
    navigator.serviceWorker.addEventListener('message', check);
  }
  const given = location.hash.slice(1);
  if (/^(0x[0-9a-fA-F]{40}|(bc1|1|3)[a-zA-Z0-9]{24,87})$/i.test(given)) $('address').value = given;
  await check();
  show();
}
start();
