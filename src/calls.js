// Asks many contracts on Robinhood Chain one question each, in a single request (Multicall3).
import { rpc } from './checker.js';
import { CHAIN } from './activity.js';

const MULTICALL = '0xca11bde05977b3631167028862be2a173976ca11';
const PART = 120; // questions in one request
export const word = (value) => BigInt(value).toString(16).padStart(64, '0');
export const wordAt = (data, i) => BigInt(`0x${data.slice(2 + i * 64, 66 + i * 64) || 0}`);

function pack(calls) {
  const bodies = calls.map(({ to, data }) => {
    const bytes = data.slice(2);
    return word(to) + word(1) + word(96) + word(bytes.length / 2) + bytes.padEnd(Math.ceil(bytes.length / 64) * 64, '0');
  });
  let at = calls.length * 32;
  const places = bodies.map((b) => {
    const place = word(at);
    at += b.length / 2;
    return place;
  });
  return `0x82ad56cb${word(32)}${word(calls.length)}${places.join('')}${bodies.join('')}`;
}
function unpack(data, count) {
  const hex = data.slice(2);
  const num = (at) => Number(BigInt(`0x${hex.slice(at * 2, at * 2 + 64)}`));
  const list = num(0) + 32;
  return Array.from({ length: count }, (_, i) => {
    const item = list + num(list + i * 32);
    const bytes = item + num(item + 32);
    const size = num(bytes);
    return num(item) === 1 && size ? `0x${hex.slice((bytes + 32) * 2, (bytes + 32 + size) * 2)}` : null;
  });
}

// One answer for each question: its data, or null when the contract refused or returned nothing.
export async function askAll(calls, { read = (tx) => rpc(CHAIN.rpcs, 'eth_call', [tx, 'latest']) } = {}) {
  const out = [];
  for (let i = 0; i < calls.length; i += PART) {
    const part = calls.slice(i, i + PART);
    out.push(...unpack(await read({ to: MULTICALL, data: pack(part) }), part.length));
  }
  return out;
}

// A token's name or symbol: normally text, sometimes 32 plain bytes. Anyone can put anything there, so it's cut short and cleaned.
export function words(data, most = 24) {
  if (!data) return '';
  const hex = data.slice(2);
  let bytes = hex;
  if (hex.length >= 128 && BigInt(`0x${hex.slice(0, 64)}`) === 32n) bytes = hex.slice(128, 128 + Math.min(Number(BigInt(`0x${hex.slice(64, 128)}`)), 200) * 2);
  return Buffer.from(bytes, 'hex').toString('utf8').replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '').replace(/\s+/g, ' ').trim().slice(0, most);
}

// 1234567 with 6 decimals is "1.23". Tiny amounts are never shown as 0.
export function amountText(raw, decimals) {
  if (raw === 0n) return '0';
  const unit = 10n ** BigInt(decimals);
  const whole = raw / unit;
  const part = Number(raw % unit) / Number(unit);
  if (whole === 0n && part < 0.0001) return '<0.0001';
  const digits = whole === 0n ? 4 : 2;
  const cut = Math.floor(part * 10 ** digits) / 10 ** digits;
  return whole.toLocaleString('en-US') + (cut ? cut.toFixed(digits).slice(1).replace(/0+$/, '') : '');
}
