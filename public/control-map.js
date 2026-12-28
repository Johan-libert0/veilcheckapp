// Draws who controls a token: lines run from the token, through any contracts, to the wallets at the end.
// Everything in it is in the table below it too.
const NODE = { width: 138, height: 66 }; // two columns fit on a phone
const GAP = { x: 38, y: 16 };
const MOST = 10; // rows
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const KINDS = { wallet: 'Wallet', shared: 'Shared wallet', contract: 'Contract', nobody: 'Nobody' };
const KEYS = { seen: 'Key seen', unseen: 'Key unseen', contract: 'No own key', none: 'Nobody’s key', unknown: 'Unfinished' };

const make = (tag, attributes = {}, text = '') => {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
};
const toneOf = (h) => (h.status !== 'seen' ? 'plain' : h.sure === false ? 'warn' : 'alarm');

export function controlMap(network, title) {
  const holders = network.holders.slice(0, MOST);
  if (!holders.length) return null;
  const depth = Math.max(...holders.map((h) => h.through.length)) + 1;
  const nodes = new Map(); // "column address" -> node
  const links = new Map();
  const add = (column, address, row, about) => {
    const id = `${column} ${address}`;
    if (!nodes.has(id)) nodes.set(id, { column, address, rows: [], ...about });
    nodes.get(id).rows.push(row);
    return id;
  };
  holders.forEach((h, row) => {
    let last = add(0, 'token', row, { lines: [title, network.name], tone: 'token' });
    const tone = toneOf(h);
    const join = (next) => {
      const id = `${last}>${next}`;
      if (!links.has(id) || tone === 'alarm') links.set(id, { from: last, to: next, tone });
      last = next;
    };
    h.through.forEach((address, i) => join(add(i + 1, address, row, { lines: ['Contract', short(address)], tone: 'plain' })));
    const lines = h.kind === 'shared' ? [KINDS.shared, `${h.seen} of ${h.total} seen`] : [KINDS[h.kind], short(h.address), KEYS[h.status]];
    join(add(depth, `${h.address} ${row}`, row, { lines, tone, signers: h.signers }));
  });

  const width = (depth + 1) * NODE.width + depth * GAP.x + 4;
  const height = holders.length * NODE.height + (holders.length - 1) * GAP.y + 4;
  const place = (n) => {
    n.x = 2 + n.column * (NODE.width + GAP.x);
    n.y = 2 + (n.rows.reduce((sum, r) => sum + r, 0) / n.rows.length) * (NODE.height + GAP.y);
  };
  nodes.forEach(place);
  const seen = network.holders.filter((h) => h.status === 'seen').length;
  const map = make('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'control-map', role: 'img' });
  map.setAttribute('aria-label', `Map of who controls ${title}: ${network.holders.length === 1 ? 'one holder' : `${network.holders.length} holders`} of power, ${seen} with a seen key. The table below has the details.`);

  for (const { from, to, tone } of links.values()) {
    const [a, b] = [nodes.get(from), nodes.get(to)];
    const [x1, y1, x2, y2] = [a.x + NODE.width, a.y + NODE.height / 2, b.x, b.y + NODE.height / 2];
    const bend = GAP.x / 2;
    const d = `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
    map.append(make('path', { d, pathLength: 1, class: 'link', 'data-tone': tone, style: `--at:${a.column}` }));
    if (tone === 'alarm') map.append(make('path', { d, pathLength: 1, class: 'spark', style: `--at:${a.column}` })); // power flows from the key to the token
  }
  for (const n of nodes.values()) {
    const group = make('g', { class: 'node', 'data-tone': n.tone, style: `--at:${n.column}` });
    group.append(make('rect', { x: n.x, y: n.y, width: NODE.width, height: NODE.height, rx: 14 }));
    const step = n.lines.length === 3 ? 17 : 19;
    const top = n.y + NODE.height / 2 - ((n.lines.length - 1 + (n.signers ? 0.9 : 0)) * step) / 2 + 4.5;
    n.lines.forEach((line, i) => group.append(make('text', { x: n.x + 14, y: top + i * step, class: i ? '' : 'name' }, line.length > 16 ? `${line.slice(0, 15)}…` : line)));
    n.signers?.slice(0, 12).forEach((s, i) => group.append(make('circle', { cx: n.x + 18 + i * 10.5, cy: top + n.lines.length * step - 6, r: 3.5, class: s.status === 'seen' ? 'signer seen' : 'signer' })));
    map.append(group);
  }
  const box = document.createElement('div');
  box.className = 'map-box';
  box.tabIndex = 0; // it can scroll sideways on small screens
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Control map');
  box.append(map);
  return box;
}
