// Draws the latest daily count for two pages: the Quantum Exposure Index (exchange wallets) and Robinhood Chain Exposure (large wallets there).
const $ = (id) => document.getElementById(id);
const PARTS = [
  ['seen', 'Key seen'],
  ['unseen', 'Key unseen'],
  ['contract', 'Smart contract'],
];
const CHAIN = location.pathname === '/chain-exposure';
const PAGE = CHAIN
  ? { api: '/api/chain-exposure', path: '/chain-exposure', name: 'Robinhood Chain Exposure', wallets: 'large Robinhood Chain wallets', by: 'Robinhood Chain Exposure by VeilCheck', file: 'chain-exposure', small: 'ETH and main tokens held on Robinhood Chain.' }
  : { api: '/api/exposure', path: '/exposure', name: 'Quantum Exposure Index', wallets: 'exchange wallets', by: 'the VeilCheck Quantum Exposure Index', file: 'exposure-index', small: 'ETH and main tokens on four networks.' };
const FIRST = 20; // wallets shown before "Show all"
const isLocal = /^(localhost|127\.|\[)/.test(location.hostname);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
let data = null;

function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  node.className = className;
  return node;
}

function money(usd) {
  if (usd >= 999.5e6) return `$${(usd / 1e9).toFixed(1)}B`;
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(1)}M`;
  return `$${Math.round(usd).toLocaleString('en-US')}`;
}
const sum = (group) => PARTS.reduce((n, [id]) => n + group[id].usd, 0);
function share(part, whole) {
  const percent = whole ? (part / whole) * 100 : 0;
  if (percent > 0 && percent < 1) return 'under 1%';
  return percent < 100 && percent > 99 ? 'over 99%' : `${Math.round(percent)}%`;
}
const date = (day, options = { day: 'numeric', month: 'long', year: 'numeric' }) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { ...options, timeZone: 'UTC' });

/* ---- The small box that follows the pointer. Everything in it is also on the page or in a table ---- */
function showTip(x, y, title, rows) {
  const tip = $('tip');
  tip.replaceChildren(el('p', title), ...rows.map(([id, value, name]) => {
    const line = el('div');
    line.append(el('i', '', id), el('strong', value), el('span', name));
    return line;
  }));
  tip.hidden = false;
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - width - 8))}px`;
  tip.style.top = `${y - height - 14 > 8 ? y - height - 14 : y + 18}px`;
}
const hideTip = () => ($('tip').hidden = true);
addEventListener('scroll', hideTip, { passive: true });

const parts = (group) => PARTS.filter(([id]) => group[id].usd > 0);

// One bar split into parts. `inside` prints each share on its part when there's room.
function fillBar(bar, name, group, inside) {
  const total = sum(group);
  bar.replaceChildren(...parts(group).map(([id]) => {
    const block = el('i', '', id);
    block.style.flexGrow = group[id].usd / total;
    if (inside) block.append(el('span', share(group[id].usd, total)));
    return block;
  }));
  const rows = parts(group).map(([id, label]) => [id, money(group[id].usd), `${label}, ${share(group[id].usd, total)}`]);
  bar.setAttribute('aria-label', `${name}: ${rows.map(([, value, label]) => `${label}, ${value}`).join('; ')}`);
  bar.tabIndex = 0;
  bar.onpointermove = bar.onpointerdown = (e) => showTip(e.clientX, e.clientY, name, rows);
  bar.onpointerleave = bar.onblur = hideTip;
  bar.onfocus = () => {
    if (!bar.matches(':focus-visible')) return;
    const box = bar.getBoundingClientRect();
    showTip(box.left, box.top, name, rows);
  };
}

function showHeadline() {
  const { totals, history } = data;
  const total = sum(totals);
  const count = data.wallets.length;
  $('figure').textContent = money(totals.seen.usd); // count.js counts it up
  $('figure-text').textContent = `is held behind keys that are already public. That’s ${share(totals.seen.usd, total)} of the ${money(total)} in the ${count} ${PAGE.wallets} we track.`;
  fillBar($('whole'), 'All the wallets we track', totals, true);
  $('legend').replaceChildren(...PARTS.filter(([id]) => !CHAIN || totals[id].wallets).map(([id, label]) => {
    const li = el('li');
    li.append(el('i', '', id), el('span', label), el('strong', money(totals[id].usd)), el('span', `${totals[id].wallets} wallets`, 'dim'));
    return li;
  }));
  const before = history.at(-2);
  const change = before && totals.seen.usd - before.usd;
  const since = !before ? '' : Math.abs(change) < 50_000 ? ` Little has changed since ${date(before.day)}.` : ` ${change > 0 ? 'Up' : 'Down'} ${money(Math.abs(change))} since ${date(before.day)}.`;
  $('counted').textContent = `Counted ${date(data.day)}.${since} The dollar value also follows the prices of ETH and Bitcoin.`;

  const text = `${money(totals.seen.usd)} in ${CHAIN ? PAGE.wallets : 'large exchange wallets'} is held behind public keys already seen on-chain. That's ${share(totals.seen.usd, total)} of the ${money(total)} tracked by ${PAGE.by}.`;
  const url = isLocal ? '' : `&url=${encodeURIComponent(location.origin + PAGE.path)}`;
  $('share-index').href = `https://x.com/intent/post?text=${encodeURIComponent(text)}${url}`;
}

function showExchanges() {
  if (CHAIN) return; // nobody is named there
  $('split').replaceChildren(...data.exchanges.map((group) => {
    const li = el('li');
    const bar = el('div', '', 'bar-split');
    bar.setAttribute('role', 'img');
    fillBar(bar, group.name, group, false);
    li.append(el('span', group.name, 'name'), bar, el('span', money(sum(group)), 'value'));
    return li;
  }));
  $('exchange-rows').replaceChildren(...data.exchanges.map((group) => {
    const tr = el('tr');
    const name = el('th', group.name);
    name.scope = 'row';
    tr.append(name, ...PARTS.map(([id]) => el('td', group[id].wallets ? money(group[id].usd) : '–')), el('td', money(sum(group))));
    return tr;
  }));
}

let showAll = false;
function showWallets() {
  const rows = showAll ? data.wallets : data.wallets.slice(0, FIRST);
  $('wallet-rows').replaceChildren(...rows.map(({ exchange, address, status, usd }, i) => {
    const tr = el('tr');
    const name = el('th', CHAIN ? i + 1 : exchange);
    name.scope = 'row';
    const wallet = el('td');
    const link = el('a', short(address), 'addr');
    link.href = `/app#wallet=${address}`;
    link.title = address;
    link.setAttribute('aria-label', `Check ${exchange} wallet ${short(address)}`);
    wallet.append(link);
    tr.append(name, wallet, el('td', PARTS.find(([id]) => id === status)[1], status === 'seen' ? 'is-seen' : ''), el('td', money(usd)));
    return tr;
  }));
  $('more').hidden = data.wallets.length <= FIRST;
  $('more').textContent = showAll ? `Show the largest ${FIRST}` : `Show all ${data.wallets.length}`;
}
$('more').addEventListener('click', () => {
  showAll = !showAll;
  showWallets();
  if (!showAll) $('wallets').scrollIntoView();
});

/* ---- The map: a circle for every wallet, sized by what it holds and coloured by its key ---- */
let packed = null;
// Largest first, each one is moved out along a spiral until it has room.
function pack(rows, wide) {
  const most = rows[0]?.usd || 1;
  const placed = [];
  for (const row of rows) {
    const r = Math.max(4, 100 * Math.sqrt(row.usd / most));
    for (let turn = 0; ; turn += Math.max(0.03, 2.2 / (8 + turn * 1.4))) {
      const x = Math.cos(turn) * turn * 1.4 * wide;
      const y = Math.sin(turn) * turn * 1.4;
      if (placed.some((p) => (p.x - x) ** 2 + (p.y - y) ** 2 < (p.r + r + 2.5) ** 2)) continue;
      placed.push({ ...row, x, y, r });
      break;
    }
  }
  return placed;
}
function drawMap() {
  const box = $('bubbles');
  const width = box.clientWidth;
  const wide = width < 560 ? 1 : 1.9;
  if (packed?.data !== data || packed.wide !== wide) packed = { data, wide, all: pack(data.wallets, wide) };
  const { all } = packed;
  const edge = (side, sign) => Math.max(...all.map((p) => sign * p[side] + p.r)) + 8;
  const [left, right, top, bottom] = [edge('x', -1), edge('x', 1), edge('y', -1), edge('y', 1)];
  const scale = width / (left + right);
  const map = svg('svg', { viewBox: `${-left} ${-top} ${left + right} ${top + bottom}`, role: 'img' });
  map.setAttribute('aria-label', `A circle for each of the ${all.length} ${PAGE.wallets}. ${PARTS.filter(([id]) => data.totals[id].wallets).map(([id, label]) => `${label}: ${data.totals[id].wallets}`).join('. ')}. The list of largest wallets has the details.`);
  const stripes = svg('pattern', { id: 'stripes', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' });
  stripes.append(svg('rect', { width: 8, height: 8, fill: '#7b7b78' }), svg('rect', { width: 4, height: 8, fill: '#666663' }));
  map.append(stripes);
  all.forEach((p, i) => {
    const circle = svg('circle', { cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: p.r.toFixed(1), class: p.status, style: `--n:${Math.min(i, 60)}` });
    map.append(circle);
    p.node = circle;
    if (p.r * scale > 30) {
      const label = svg('text', { x: p.x.toFixed(1), y: p.y.toFixed(1), 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': (12 / scale).toFixed(2), class: p.status });
      label.textContent = money(p.usd);
      map.append(label);
    }
  });
  let chosen = null;
  const choose = (p) => {
    if (chosen === p) return;
    chosen?.node.classList.remove('on');
    chosen = p;
    p?.node.classList.add('on');
    map.style.cursor = p ? 'pointer' : '';
  };
  // The nearest circle, so that small ones are easy to hit.
  const near = (e) => {
    const area = map.getBoundingClientRect();
    const [x, y] = [(e.clientX - area.left) / scale - left, (e.clientY - area.top) / scale - top];
    const best = all.map((p) => [Math.hypot(p.x - x, p.y - y) - p.r, p]).reduce((a, b) => (b[0] < a[0] ? b : a));
    return best[0] < 8 / scale ? best[1] : null;
  };
  map.onpointermove = map.onpointerdown = (e) => {
    choose(near(e));
    if (chosen) showTip(e.clientX, e.clientY, CHAIN ? short(chosen.address) : `${chosen.exchange} ${short(chosen.address)}`, [[chosen.status, money(chosen.usd), PARTS.find(([id]) => id === chosen.status)[1]]]);
    else hideTip();
  };
  map.onpointerleave = () => (choose(null), hideTip());
  map.onclick = (e) => {
    const p = near(e);
    if (p) location.href = `/app#wallet=${p.address}`;
  };
  box.replaceChildren(map);
  $('map-legend').replaceChildren(...PARTS.filter(([id]) => data.totals[id].wallets).map(([id, label]) => {
    const li = el('li');
    li.append(el('i', '', id), el('span', label), el('strong', data.totals[id].wallets));
    return li;
  }));
}

/* ---- The line over time ---- */
const svg = (tag, attributes) => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
};

function drawLine() {
  const days = data.history;
  const box = $('line');
  const several = days.length > 1;
  $('time-text').textContent = several
    ? 'How the money behind seen keys changes between daily counts.'
    : `We made the first count on ${date(days[0].day)}. Once there are two days to compare, you’ll see a line here.`;
  box.hidden = $('day-numbers').hidden = !several;
  if (!several) return;

  $('day-rows').replaceChildren(...[...days].reverse().map((d) => {
    const tr = el('tr');
    const name = el('th', date(d.day));
    name.scope = 'row';
    tr.append(name, el('td', money(d.usd)));
    return tr;
  }));

  const width = box.clientWidth;
  const height = 260;
  const [left, right, top, bottom] = [52, 64, 16, 28]; // room for the labels
  const highest = Math.max(...days.map((d) => d.usd));
  const rough = highest / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough); // clean numbers on the scale
  const ceiling = step * Math.ceil(highest / step);
  const time = (d) => Date.parse(d.day);
  const [from, to] = [time(days[0]), time(days.at(-1))];
  const x = (d) => left + ((time(d) - from) / (to - from)) * (width - left - right); // a missed day leaves a longer gap
  const y = (usd) => height - bottom - (usd / ceiling) * (height - top - bottom);

  const chart = svg('svg', { width, height, role: 'img', tabindex: 0, 'aria-label': `Money behind seen keys went from ${money(days[0].usd)} on ${date(days[0].day)} to ${money(days.at(-1).usd)} on ${date(days.at(-1).day)}.` });
  const label = (text, attributes) => {
    const node = svg('text', attributes);
    node.textContent = text;
    return node;
  };
  for (let usd = 0; usd <= ceiling + step / 2; usd += step) {
    chart.append(svg('line', { x1: left, x2: width - right, y1: y(usd), y2: y(usd), class: 'grid' }));
    chart.append(label(usd ? (ceiling >= 1e9 ? `$${+(usd / 1e9).toFixed(2)}B` : `$${+(usd / 1e6).toFixed(1)}M`) : '$0', { x: left - 10, y: y(usd) + 4, 'text-anchor': 'end' }));
  }
  const path = days.map((d, i) => `${i ? 'L' : 'M'}${x(d).toFixed(1)} ${y(d.usd).toFixed(1)}`).join('');
  const last = days.at(-1);
  const shortDate = { day: 'numeric', month: 'short' };
  const cross = svg('line', { y1: top, y2: height - bottom, class: 'cross', visibility: 'hidden' });
  const dot = svg('circle', { r: 5, class: 'dot', cx: x(last), cy: y(last.usd) });
  chart.append(
    svg('path', { d: `${path}L${x(last)} ${y(0)}L${left} ${y(0)}Z`, class: 'area' }),
    cross,
    svg('path', { d: path, class: 'stroke' }),
    dot,
    label(money(last.usd), { x: x(last) + 11, y: y(last.usd) + 4, class: 'end' }),
    label(date(days[0].day, shortDate), { x: left, y: height - 6 }),
    label(date(last.day, shortDate), { x: width - right, y: height - 6, 'text-anchor': 'end' }),
  );

  let chosen = days.length - 1;
  const point = (i) => {
    chosen = i;
    const d = days[i];
    cross.setAttribute('x1', x(d));
    cross.setAttribute('x2', x(d));
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(d));
    dot.setAttribute('cy', y(d.usd));
    const frame = chart.getBoundingClientRect();
    showTip(frame.left + x(d), frame.top + y(d.usd), date(d.day), [['seen', money(d.usd), 'Behind seen keys']]);
  };
  const leave = () => {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('cx', x(last));
    dot.setAttribute('cy', y(last.usd));
    hideTip();
  };
  chart.addEventListener('pointermove', (e) => {
    const at = e.clientX - chart.getBoundingClientRect().left;
    point(days.reduce((best, d, i) => (Math.abs(x(d) - at) < Math.abs(x(days[best]) - at) ? i : best), 0));
  });
  chart.addEventListener('pointerleave', leave);
  chart.addEventListener('blur', leave);
  chart.addEventListener('focus', () => chart.matches(':focus-visible') && point(days.length - 1));
  chart.addEventListener('keydown', (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!move) return;
    e.preventDefault();
    point(Math.max(0, Math.min(days.length - 1, chosen + move)));
  });
  box.replaceChildren(chart);
}

/* ---- The picture to save and post ---- */
const logo = new Image();
logo.src = '/logo.svg';

async function drawImage() {
  await Promise.all([document.fonts.load('400 28px "IBM Plex Mono"'), document.fonts.load('500 90px "IBM Plex Mono"'), logo.decode().catch(() => {})]);
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 675;
  const c = canvas.getContext('2d');
  const { totals } = data;
  const total = sum(totals);
  const [text, soft, dim, line] = ['#fff', '#fff', '#fff', '#ffffff40'];
  const colors = { seen: '#dd7f63', unseen: '#e0d0a4', contract: '#7b7b78' }; // the same as in styles.css
  const write = (words, left, top, font, color, spacing = 0, align = 'left') => {
    c.font = font;
    c.fillStyle = color;
    c.letterSpacing = `${spacing}px`;
    c.textAlign = align;
    c.fillText(words, left, top);
    return c.measureText(words).width;
  };
  const block = (left, top, width, height, radius, color) => {
    c.fillStyle = color;
    c.beginPath();
    c.roundRect(left, top, width, height, radius);
    c.fill();
  };

  c.fillStyle = '#22211e';
  c.fillRect(0, 0, 1200, 675);
  if (logo.naturalWidth) c.drawImage(logo, 60, 46, 60, 60);
  write('VeilCheck', 136, 90, '500 40px "IBM Plex Mono"', text, -1);
  write(PAGE.name, 1140, 89, '400 28px "IBM Plex Mono"', soft, 0, 'right');
  block(60, 136, 1080, 2, 0, line);

  write('Behind keys already seen', 60, 188, '400 28px "IBM Plex Mono"', soft);
  write(money(totals.seen.usd), 58, 334, '500 128px "IBM Plex Mono"', text, -3);
  write(share(totals.seen.usd, total), 640, 268, '500 64px "IBM Plex Mono"', text, -1);
  write(`of ${money(total)} in`, 640, 316, '400 28px "IBM Plex Mono"', soft);
  write(`${data.wallets.length} ${PAGE.wallets}`, 640, 358, '400 24px "IBM Plex Mono"', soft);

  const shown = parts(totals);
  const room = 1080 - (shown.length - 1) * 4;
  let left = 60;
  for (const [id] of shown) {
    const width = (totals[id].usd / total) * room;
    block(left, 408, width, 40, 6, colors[id]);
    left += width + 4;
  }
  PARTS.filter(([id]) => !CHAIN || totals[id].wallets).forEach(([id, label], i) => {
    const at = 60 + i * 375;
    block(at, 488, 22, 22, 5, colors[id]);
    write(label, at + 36, 509, '400 26px "IBM Plex Mono"', soft);
    write(money(totals[id].usd), at + 36, 550, '500 28px "IBM Plex Mono"', text);
  });

  block(60, 586, 1080, 2, 0, line);
  write(`Counted ${date(data.day)}. ${PAGE.small}`, 60, 632, '400 20px "IBM Plex Mono"', dim);
  if (!isLocal) write(location.host, 1140, 632, '400 20px "IBM Plex Mono"', soft, 0, 'right');
  return canvas;
}

$('save-index').addEventListener('click', async () => {
  const { day } = data;
  (await drawImage()).toBlob((blob) => {
    const a = el('a');
    a.href = URL.createObjectURL(blob);
    a.download = `veilcheck-${PAGE.file}-${day}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  });
});

/* ---- Loading ---- */
async function load() {
  let next;
  try {
    const res = await fetch(PAGE.api, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    next = await res.json();
  } catch {
    $('waiting').textContent = 'The count didn’t load. We’ll try again in a moment…';
    setTimeout(load, 10_000);
    return;
  }
  if (!next.ready) {
    $('waiting').textContent = next.counting
      ? 'We’re running the first count now. Expect it to take a few minutes. This page updates on its own.'
      : 'Some networks didn’t answer, so we don’t have a count yet. VeilCheck will make another attempt soon.';
    setTimeout(load, next.counting ? 5000 : 60_000);
    return;
  }
  data = next;
  $('waiting').hidden = true;
  $('headline').hidden = $('details').hidden = false;
  showHeadline();
  showExchanges();
  showWallets();
  drawMap();
  drawLine();
  let width = $('line').clientWidth;
  new ResizeObserver(() => {
    if (Math.abs($('line').clientWidth - width) < 1) return;
    width = $('line').clientWidth;
    drawLine();
    drawMap();
  }).observe($('line'));
  // The sections appear after loading, so go to the one that was asked for.
  if (location.hash.length > 1 && location.hash !== '#today') document.getElementById(location.hash.slice(1))?.scrollIntoView({ behavior: 'instant' });
}
load();
