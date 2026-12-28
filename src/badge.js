// The badge that projects put on their own sites: a small picture of the latest result.
import { readFileSync } from 'node:fs';

export const LABELS = {
  seen: ['Controlling key seen', '#eb9279'],
  maybe: ['Seen key may have control', '#dcb76f'],
  contract: ['Run by a contract', '#ffffff'],
  unseen: ['Controlling key unseen', '#ffffff'],
  none: ['Control given up', '#ffffff'],
  unclear: ['Can’t tell who has control', '#ffffff'],
  missing: ['No token found', '#ffffff'],
  waiting: ['Not checked yet', '#ffffff'],
};
const logo = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8').replace(/^<svg[^>]*>|<\/svg>\s*$/g, '');
const safe = (text) => String(text).replace(/[^\p{L}\p{N}\p{P}\p{S} ]/gu, '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const cut = (text, most) => ([...text].length > most ? `${[...text].slice(0, most - 1).join('')}…` : text);

export function drawBadge({ symbol = '', status, score = null, checkedAt }) {
  const [label, color] = LABELS[status] ?? LABELS.waiting;
  const name = safe(cut(symbol || 'Token', 14));
  const day = checkedAt ? new Date(checkedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '';
  const under = [score === null ? '' : `Exposure ${score}/100`, day].filter(Boolean).join(' · ') || 'Open to check it';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="72" viewBox="0 0 300 72" role="img" aria-label="VeilCheck key check for ${name}: ${label}. ${under}">
<rect x=".5" y=".5" width="299" height="71" rx="12" fill="#14130f" stroke="#a8966c"/>
<g transform="translate(36 36) scale(.44)">${logo}</g>
<g font-family="IBM Plex Mono,Consolas,Menlo,DejaVu Sans Mono,monospace"><text x="68" y="22" font-size="10" fill="#ffffff">VeilCheck key check: ${name}</text>
<text x="68" y="42" font-size="14" font-weight="bold" fill="${color}">${label}</text>
<text x="68" y="60" font-size="11" fill="#ffffff">${under}</text></g></svg>`;
}
