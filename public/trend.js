// A project's score over time, as a small line for a table or a larger one for its own page. `days` is a list of [day, score].
const svg = (tag, attributes, text) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text) node.textContent = text;
  return node;
};
const date = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export function trend(days, { width, height, large = false }) {
  const [left, right, top, bottom] = large ? [6, 44, 14, 30] : [3, 5, 4, 4];
  const time = days.map(([day]) => Date.parse(day));
  const x = (i) => left + ((time[i] - time[0]) / (time.at(-1) - time[0])) * (width - left - right);
  const y = (score) => top + (1 - score / 100) * (height - top - bottom); // always 0 to 100, so a small change never looks like a big one
  const chart = svg('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: large ? 'trend large' : 'trend', role: 'img' });
  const [first, last] = [days[0], days.at(-1)];
  chart.setAttribute('aria-label', `Score ${first[1]} on ${date(first[0])}, and ${last[1]} on ${date(last[0])}`);
  if (large) for (const score of [0, 50, 100]) chart.append(svg('line', { x1: left, x2: width - right, y1: y(score), y2: y(score), class: 'grid' }), svg('text', { x: width - right + 10, y: y(score) + 4 }, String(score)));
  const path = days.map(([, score], i) => (i ? `H${x(i).toFixed(1)}V${y(score).toFixed(1)}` : `M${x(0)} ${y(score).toFixed(1)}`)).join(''); // a score holds until the next check
  chart.append(svg('path', { d: path, class: 'stroke', pathLength: 1 }), svg('circle', { cx: x(days.length - 1), cy: y(last[1]), r: large ? 5 : 2.5, class: 'dot' }));
  if (large) {
    chart.append(svg('text', { x: left, y: height - 6 }, date(first[0])), svg('text', { x: width - right, y: height - 6, 'text-anchor': 'end' }, date(last[0])));
    days.forEach(([day, score], i) => {
      const from = i ? (x(i - 1) + x(i)) / 2 : 0;
      const to = i < days.length - 1 ? (x(i) + x(i + 1)) / 2 : width;
      const spot = svg('rect', { x: from, y: 0, width: to - from, height, fill: 'transparent' });
      spot.append(svg('title', {}, `${date(day)}: ${score}`));
      chart.append(spot);
    });
  }
  return chart;
}
