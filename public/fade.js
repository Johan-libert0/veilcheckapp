// On every page, each section's parts fade in through mist, one after another, when they first come into view.
// FadeContent from React Bits (licence-fade-content.txt), with effect "mist". Without this file, or with reduced motion, everything is simply there.
const DURATION = 1.8; // seconds
const STAGGER = 0.1;
const THRESHOLD = 0.1; // how far up the screen a section must come, as a share of its height
const EDGE = 0.35;
const BLUR = 10;
const ease = (t) => 1 - (1 - t) ** 3; // power2.out
const LEVELS = Array.from({ length: 33 }, (_, i) => 1 / (1 + Math.exp(-10.8 * (i / 32 - 0.5))));
const clamp = (v) => Math.min(Math.max(v, 0), 1);
const smoothstep = (from, to, v) => {
  const t = clamp((v - from) / (to - from));
  return t * t * (3 - 2 * t);
};

let count = 0;
function mist(el) {
  const box = el.getBoundingClientRect();
  const node = (name, attrs, parent) => {
    const child = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) child.setAttribute(key, value);
    parent.append(child);
    return child;
  };
  const svg = node('svg', { width: 0, height: 0, 'aria-hidden': 'true', class: 'mist' }, document.body);
  const id = `mist-${(count += 1)}`;
  const filter = node('filter', { id, x: '-10%', y: '-10%', width: '120%', height: '120%', 'color-interpolation-filters': 'sRGB' }, svg);
  const frequency = Math.min(Math.max(4 / Math.sqrt(Math.max(box.width * box.height, 1)), 0.004), 0.02);
  node('feTurbulence', { type: 'fractalNoise', baseFrequency: frequency, numOctaves: 3, seed: Math.floor(Math.random() * 1000), result: 'noise' }, filter);
  node('feColorMatrix', { in: 'noise', type: 'matrix', values: '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1.43 0 0 0 -0.21' }, filter);
  const curve = node('feFuncA', { type: 'table' }, node('feComponentTransfer', { result: 'mask' }, filter));
  node('feComposite', { in: 'SourceGraphic', in2: 'mask', operator: 'in' }, filter);
  return {
    draw(progress) {
      const front = progress * (1 + 2 * EDGE) - EDGE;
      curve.setAttribute('tableValues', LEVELS.map((level) => (1 - smoothstep(front - EDGE, front + EDGE, level)).toFixed(3)).join(' '));
      el.style.filter = `url(#${id}) blur(${(BLUR * (1 - progress)).toFixed(2)}px)`;
    },
    remove: () => svg.remove(),
  };
}

let waiting = []; // { el, section }
let playing = []; // { el, start, mask }
const started = new Set();
let frame = 0;
let then = 0;
let slow = 0;
let plain = false; // this device can't draw mist smoothly, so the parts just fade

function finish(item) {
  item.mask?.remove();
  item.el.style.filter = '';
}
function draw(now) {
  frame = 0;
  if (then && !plain) {
    slow = Math.max(0, slow + (now - then > 60 ? 1 : -0.5));
    plain = slow >= 6;
  }
  then = now;
  playing = playing.filter((item) => {
    const t = (now - item.start) / 1000 / DURATION;
    if (t >= 1) return finish(item);
    if (t <= 0) return true;
    const progress = ease(t);
    if (plain) {
      item.mask?.remove();
      item.mask = null;
      item.el.style.filter = `opacity(${progress.toFixed(3)})`;
    } else {
      item.mask ??= mist(item.el);
      item.mask.draw(progress);
    }
    return true;
  });
  if (playing.length) frame = requestAnimationFrame(draw);
  else then = 0;
}

// A section starts when its top is a tenth of the way up the screen. Parts of it that are still further down wait until they can be seen.
let next = 0;
function look() {
  if (!waiting.length) return;
  const now = performance.now();
  const atEnd = scrollY >= document.documentElement.scrollHeight - innerHeight - 2;
  waiting = waiting.filter((item) => {
    const box = item.el.getBoundingClientRect();
    if (!box.height || box.bottom < 0) return finish(item); // hidden for now, or already passed
    if (!started.has(item.section)) {
      if (!atEnd && item.section.getBoundingClientRect().top > innerHeight * (1 - THRESHOLD)) return true;
      started.add(item.section);
    }
    if (box.top > innerHeight) return true;
    next = Math.min(Math.max(next + STAGGER * 1000, now), now + 600); // never a long queue after a fast scroll
    playing.push({ el: item.el, start: next });
    return false;
  });
  if (playing.length && !frame) frame = requestAnimationFrame(draw);
}
function showAll() {
  for (const item of [...waiting, ...playing]) finish(item);
  waiting = [];
  playing = [];
}

const SECTIONS = '.token-start>.wrap,.token-result>.wrap,.result>.wrap,.verify,#outcome,#rewards,.site .head,.part>.wrap,.doc-body>section,.end';
const GROUPS = '.prose,.check,.guide,.app .head,#t-networks,#headline'; // their own parts come in one by one
const OWN_WAY = '.reveal,.bubbles,.fan,.carousel,.folds,.outcome,dialog'; // cards, the home page's headings, and a score that counts up beside its falling card
const partsOf = (parent) => [...parent.children].flatMap((el) => (el.matches(GROUPS) ? partsOf(el) : el.matches(OWN_WAY) ? [] : [el]));

function hold(section, onlyIn = section) {
  started.delete(section);
  for (const el of partsOf(section)) {
    if (!onlyIn.contains(el) || !el.getBoundingClientRect().height || el.style.filter) continue;
    el.style.filter = 'opacity(0)';
    waiting.push({ el, section });
  }
}

// ready.js hides these parts before the first frame, so that nothing shows, vanishes and comes back.
export function fade() {
  const page = document.documentElement;
  const late = !page.classList.contains('misty') || performance.now() > 2900; // the styles have already given up waiting for this file
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (!late) document.querySelectorAll(SECTIONS).forEach((section) => hold(section));
  page.classList.remove('misty');
  addEventListener('scroll', look, { passive: true });
  addEventListener('resize', look);
  addEventListener('beforeprint', showAll);
  // Reached with the keyboard or tapped: show it at once
  addEventListener('focusin', (e) => {
    const held = [...waiting, ...playing].filter(({ el }) => el.contains(e.target));
    held.forEach(finish);
    waiting = waiting.filter((item) => !held.includes(item));
    playing = playing.filter((item) => !held.includes(item));
  });
  // Results and daily counts appear later
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (target.hidden || !target.matches('section,table,#headline,#details,#made')) continue;
      const inside = [...target.querySelectorAll(SECTIONS)];
      if (target.matches(SECTIONS)) inside.push(target);
      if (inside.length) inside.forEach((section) => hold(section));
      else if (target.parentElement.closest(SECTIONS)) hold(target.parentElement.closest(SECTIONS), target);
    }
    look();
  }).observe(document.querySelector('main'), { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  look();
}
