// Statistics count up from 0 whenever they come into view. The real text never changes: while a number counts, it is transparent
// and the counting is drawn over it. So the layout can't move, and screen readers always get the true value.
const STATS = [
  '.counts dd', '.points td', '.points-cell', '#checked', '#summary', // home page, how it works, project scores, stats
  '#figure', '.figure-text', '#whole span', '#legend strong', '#legend .dim', '#counted', '#split .value', '#exchange-rows td', '#wallet-rows td', '#day-rows td', // exposure
  '#r-chains td', '#r-score-why', '.token-name>#r-score', '.token-notes li', '.token-box .soft', '#bulk-rows td', // results
].join();
const SKIP = 'count-up,th,a,button,.addr,.sr,code,svg';
const TIME = 1800; // milliseconds
const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December';
const NUMBER = /(?<![\w.,:…/-])[$+]?\d[\d,]*(?:\.\d+)?(?:%|[KMBT]\b)?(?![\w:…/]|[.,]\d)/g;
const NOT_A_COUNT = new RegExp(`(?:(?:${MONTH}) |out of |/ |less than |more than )$`); // years, and the 100 in "out of 100"
const DATE = new RegExp(`^ (?:${MONTH})`);

const items = new Map(); // element -> { write, seen, inView, start }
const running = new Set();
let frame = 0;

const seen = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const item = items.get(target);
    if (!item) continue;
    if (!target.isConnected) {
      seen.unobserve(target);
      items.delete(target);
      running.delete(item);
      continue;
    }
    item.inView = isIntersecting;
    check(item);
  }
});

// Every scene under the curtain is always on the screen, but only one can be seen.
const isShown = ({ el, inView }) => {
  const scene = inView && el.closest('.live .scene');
  return inView && (!scene || scene.hasAttribute('data-now'));
};
function check(item) {
  const now = isShown(item);
  if (now === item.shown) return;
  item.shown = now;
  if (now) {
    const veiled = item.el.closest('[style*="opacity(0)"],[style*="mist-"]'); // still coming in through the mist (fade.js)
    item.start = performance.now() + (veiled ? 500 : 0);
    running.add(item);
    frame ||= requestAnimationFrame(draw);
  } else {
    running.delete(item);
    item.el.dataset.show = item.at(0);
  }
}
function draw(now) {
  frame = 0;
  for (const item of running) {
    const t = Math.min(Math.max((now - item.start) / TIME, 0), 1);
    if (t === 1) {
      delete item.el.dataset.show; // the real text
      running.delete(item);
      continue;
    }
    const text = item.at(1 - (1 - t) ** 3);
    if (text !== item.el.dataset.show) item.el.dataset.show = text;
  }
  if (running.size) frame = requestAnimationFrame(draw);
}

// Writes any share of a number just as its final text is written: $117.5M starts at $0.0M
function writer(text) {
  const [, before, digits, after] = text.match(/^([$+]?)([\d,.]+)(.*)$/);
  const final = Number(digits.replaceAll(',', ''));
  const places = digits.split('.')[1]?.length ?? 0;
  const style = { minimumFractionDigits: places, maximumFractionDigits: places, useGrouping: digits.includes(',') };
  return final && ((share) => before + (final * share).toLocaleString('en-US', style) + after);
}

function prepare(node, done) {
  const text = node.data;
  let from = 0;
  const parts = [];
  for (const match of text.matchAll(NUMBER)) {
    const end = match.index + match[0].length;
    if (NOT_A_COUNT.test(text.slice(0, match.index)) || DATE.test(text.slice(end))) continue;
    const at = writer(match[0]);
    if (!at) continue; // it is 0
    const el = document.createElement('count-up');
    el.textContent = match[0];
    if (!done) el.dataset.show = at(0);
    parts.push(text.slice(from, match.index), el);
    from = end;
    items.set(el, { el, at, inView: done, shown: done, start: 0 });
  }
  if (!parts.length) return;
  node.replaceWith(...parts.filter((part) => part !== ''), ...(from < text.length ? [text.slice(from)] : []));
  parts.forEach((part) => part.nodeType && seen.observe(part));
}
function find(root, done = false) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) if (/\d/.test(walker.currentNode.data) && !walker.currentNode.parentElement.closest(SKIP)) nodes.push(walker.currentNode);
  nodes.forEach((node) => prepare(node, done));
}

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
// For a number that has just been counted by its own page. It counts again the next time it comes into view.
export const counted = (el) => calm || find(el, true);

const main = document.querySelector('main');
if (main && !calm) {
  const scan = (root) => {
    const inside = root.closest(STATS);
    if (inside) find(inside);
    else root.querySelectorAll(STATS).forEach((el) => find(el));
  };
  scan(main);
  // Results and daily counts arrive later
  new MutationObserver((changes) => {
    for (const root of new Set(changes.map((change) => change.target))) if (root.isConnected && root.nodeType === 1) scan(root);
  }).observe(main, { childList: true, subtree: true });
  const scenes = new MutationObserver(() => items.forEach(check));
  document.querySelectorAll('.scene').forEach((scene) => scenes.observe(scene, { attributes: true, attributeFilter: ['data-now'] }));
  // On paper, and when coming back with the Back button
  addEventListener('beforeprint', () => items.forEach(({ el }) => delete el.dataset.show));
  addEventListener('pageshow', (e) => e.persisted && items.forEach((item) => {
    item.shown = false;
    check(item);
  }));
}
