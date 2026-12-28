// The larger version of the badge: a small page that projects show inside their own site.
import { LABELS } from './badge.js';
import { plainName } from './changes.js';

// Shown in place of the score when there isn't one.
const WHY = {
  contract: 'Control ends at a contract that we can’t read any further.',
  unclear: 'There’s no standard record of who controls it.',
  missing: 'There’s no token at this address on the networks we check.',
  waiting: 'The first check is still running.',
};
const day = (at, month = 'long') => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month, year: 'numeric', timeZone: 'UTC' });

// The score over time, drawn like public/trend.js: always from 0 to 100, and level until the next check.
function line(days) {
  const [width, height, edge] = [120, 34, 4];
  const time = days.map(([d]) => Date.parse(d));
  const x = (i) => (edge + ((time[i] - time[0]) / (time.at(-1) - time[0])) * (width - 2 * edge)).toFixed(1);
  const y = (i) => (edge + (1 - days[i][1] / 100) * (height - 2 * edge)).toFixed(1);
  const path = days.map((_, i) => (i ? `H${x(i)}V${y(i)}` : `M${x(0)} ${y(0)}`)).join('');
  const last = days.length - 1;
  return `<svg class="line" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="Score ${days[0][1]} on ${day(time[0])}, and ${days[last][1]} on ${day(time[last])}"><path d="${path}"/><circle cx="${x(last)}" cy="${y(last)}" r="3"/></svg>`;
}

// `result` is what the badge shows. `link` is the page with the full check.
export function drawWidget(result, { address, link }) {
  const status = LABELS[result.status] ? result.status : 'waiting';
  const waiting = status === 'waiting';
  const name = plainName(result.symbol, address);
  const score = result.score ?? null;
  const days = result.days ?? [];
  const number = score === null ? `<p class="why">${WHY[status] ?? ''}</p>` : `<p class="score"><b>${score}</b><span>/100</span></p>`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${name}: VeilCheck key check</title>
  <meta name="robots" content="noindex">${waiting ? '\n  <meta http-equiv="refresh" content="20">' : ''}
  <link rel="stylesheet" href="/widget.css">
</head>
<body>
  <a class="card ${status}" href="${link}" target="_blank" rel="noopener">
    <p class="top"><img src="/favicon.svg" width="18" height="18" alt=""><span>VeilCheck key check</span></p>
    <h1>${name}</h1>
    <p class="result">${LABELS[status][0]}</p>
    <div class="middle">${number}${days.length > 1 && score !== null ? line(days) : ''}</div>
    ${score === null ? '' : `<div class="bar" aria-hidden="true"><i style="width:${score}%"></i></div>`}
    <p class="foot"><span>${score === null ? 'Not a safety rating' : 'Exposure: lower is better'}</span><span>${result.checkedAt ? day(result.checkedAt, 'short') : ''}</span></p>
  </a>
</body>
</html>
`;
}
