// Draws the pictures that show up when a link to one result is shared. X and other apps only accept real pictures (PNG), so an SVG is turned into one here.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderAsync } from '@resvg/resvg-js';
import { plainName } from './changes.js';

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const font = { fontFiles: ['ibm-plex-mono-400', 'ibm-plex-mono-500', 'geist-sans-700'].map((name) => file(`./fonts/${name}.ttf`)), loadSystemFonts: false, defaultFontFamily: 'IBM Plex Mono' };
const logo = readFileSync(file('../public/logo.svg'), 'utf8').replace(/^<svg[^>]*>|<\/svg>\s*$/g, '');
const RED = '#eb9279';
const AMBER = '#dcb76f';
const WHITE = '#ffffff';
const FILLS = { seen: '#dd7f63', unseen: '#e0d0a4', contract: '#7b7b78' }; // the same as in styles.css

const RESULTS = {
  seen: ['Controlling key seen', RED],
  maybe: ['Seen key may have control', AMBER],
  contract: ['Run by a contract', WHITE],
  unseen: ['Controlling key unseen', WHITE],
  none: ['Control given up', WHITE],
  unclear: ['Can’t tell who has control', WHITE],
  missing: ['No token found', WHITE],
  waiting: ['Not checked yet', WHITE],
};

const safe = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const latin = (text) => String(text).replace(/[^\u0020-\u007e\u00a0-\u00ff–—‘’“”…]/g, '').trim(); // what the fonts can draw
const MONO = 0.6; // every letter of IBM Plex Mono is this wide
function mono(text, x, y, size, { color = WHITE, bold = false, end = false, room = 1080 } = {}) {
  const fits = Math.min(size, room / (MONO * Math.max([...text].length, 1)));
  return `<text x="${x}" y="${y}" font-family="IBM Plex Mono${bold ? ' Medium' : ''}" font-weight="${bold ? 500 : 400}" font-size="${fits.toFixed(1)}" fill="${color}"${end ? ' text-anchor="end"' : ''}>${safe(text)}</text>`;
}
const big = (text, x, y, size, color = WHITE) => `<text x="${x}" y="${y}" font-family="Geist" font-weight="700" font-size="${size}" letter-spacing="${-size * 0.035}" fill="${color}">${safe(text)}</text>`;
const rule = (y) => `<rect x="60" y="${y}" width="1080" height="2" fill="#fff" fill-opacity=".25"/>`;
const day = (at) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const money = (usd) => (usd >= 999.5e6 ? `$${(usd / 1e9).toFixed(1)}B` : usd >= 1e6 ? `$${(usd / 1e6).toFixed(1)}M` : `$${Math.round(usd).toLocaleString('en-US')}`);
const meter = (score, y, color) => `<rect x="60" y="${y}" width="1080" height="12" rx="6" fill="#fff" fill-opacity=".25"/>${score === null ? '' : `<rect x="60" y="${y}" width="${Math.max(12, 10.8 * score)}" height="12" rx="6" fill="${color}"/>`}`;

function frame(title, body, note, host) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630"><rect width="1200" height="630" fill="#22211e"/>
<g transform="translate(90 72) scale(.6)">${logo}</g>${mono('VeilCheck', 136, 86, 40, { bold: true })}${mono(title, 1140, 85, 28, { end: true, room: 700 })}${rule(126)}${body}${rule(542)}${mono(note, 60, 590, 23, { room: 780 })}${mono(host, 1140, 590, 23, { end: true, room: 280 })}</svg>`;
  return renderAsync(svg, { font, fitTo: { mode: 'original' } }).then((image) => image.asPng()); // on another thread, so visitors never wait for it
}

export function tokenCard({ address, symbol, name, status, score = null, checkedAt }, host) {
  const [label, color] = RESULTS[status] ?? RESULTS.waiting;
  const title = latin(plainName(symbol, address)) || `${address.slice(0, 6)}…${address.slice(-4)}`;
  const under = latin(name && name !== symbol ? plainName(name, address) : '');
  const size = Math.min(120, 620 / (0.62 * [...title].length));
  return frame(
    'Token Quantum Check',
    `${big(title, 58, 268, size)}${mono([under, `${address.slice(0, 6)}…${address.slice(-4)}`].filter(Boolean).join('  '), 60, 320, 28, { room: 660 })}
${score === null ? mono('No score', 1140, 262, 48, { bold: true, end: true, room: 380 }) : `<text x="1140" y="268" text-anchor="end" font-family="IBM Plex Mono Medium" font-weight="500" font-size="128" fill="${color}">${score}</text>${mono('out of 100', 1140, 320, 28, { end: true })}`}
${meter(score, 366, color)}${mono(label, 60, 456, 52, { bold: true, color })}${mono(checkedAt ? `Checked ${day(checkedAt)}. A lower score is better.` : 'Open the page to check it now.', 60, 504, 27)}`,
    'One future risk. Not a safety rating.',
    host,
  );
}

export function resultCard({ status, score, at }, host) {
  const seen = status === 'seen';
  const color = seen ? RED : WHITE;
  return frame(
    'Wallet report',
    `${mono('Quantum exposure score', 60, 186, 28)}${mono(String(score), 54, 340, 160, { bold: true, color })}${mono('/ 100', 54 + String(score).length * 96 + 22, 340, 44)}
${big(seen ? 'Key seen' : 'Key unseen', 600, 262, 84, color)}${mono(`Checked ${day(at)}`, 602, 320, 28, { room: 530 })}
${meter(score, 396, color)}${mono('Is your wallet’s key already public?', 60, 490, 44, { bold: true })}`,
    'Covers future quantum exposure only.',
    host,
  );
}

export function countCard({ name, wallets, totals, at }, host) {
  const parts = Object.keys(FILLS).filter((id) => totals[id].usd > 0);
  const total = parts.reduce((sum, id) => sum + totals[id].usd, 0) || 1;
  const room = 1080 - (parts.length - 1) * 4;
  let left = 60;
  const bar = parts.map((id) => {
    const width = (totals[id].usd / total) * room;
    const block = `<rect x="${left.toFixed(1)}" y="372" width="${width.toFixed(1)}" height="40" rx="${Math.min(6, width / 2).toFixed(1)}" fill="${FILLS[id]}"/>`;
    left += width + 4;
    return block;
  }).join('');
  const names = { seen: 'Key seen', unseen: 'Key unseen', contract: 'Smart contract' };
  const legend = parts.map((id, i) => `<rect x="${60 + i * 370}" y="446" width="22" height="22" rx="5" fill="${FILLS[id]}"/>${mono(names[id], 96 + i * 370, 466, 26)}${mono(money(totals[id].usd), 96 + i * 370, 506, 28, { bold: true })}`).join('');
  return frame(
    name,
    `${mono('Held behind keys already seen', 60, 182, 28)}${big(money(totals.seen.usd), 58, 316, 136)}${mono(`of ${money(total)} in`, 700, 268, 28)}${mono(`${wallets} large wallets`, 700, 310, 28)}${bar}${legend}`,
    `Counted ${day(at)}.`,
    host,
  );
}
