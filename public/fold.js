// Headings on the home page unfold letter by letter, like creased paper opening flat, and the letters near the mouse fold back a little.
// FoldText from React Bits (licence-fold-text.txt): paper, by letter, hinged at the top. Without this file they are ordinary headings.
const ANGLE = 92; // degrees
const DURATION = 0.65; // seconds
const STAGGER = 0.045;
const CREASE = 0.55;
const RADIUS = 140; // pixels around the mouse
const REFOLD = 45; // degrees
const open = (t) => 1 - (1 - t) ** 4; // power3.out
const close = (t) => t ** 3; // power2.in
const clamp = (v) => Math.min(Math.max(v, 0), 1);

const all = [];
const moving = new Set();
let frame = 0;
let then = 0;

function split(heading) {
  const spoken = Object.assign(document.createElement('span'), { className: 'sr', textContent: heading.textContent });
  const seen = document.createElement('span');
  seen.setAttribute('aria-hidden', 'true');
  seen.append(...heading.childNodes);
  const walker = document.createTreeWalker(seen, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  const letters = [];
  for (const node of nodes) {
    node.replaceWith(...node.data.split(/(\s+)/).filter(Boolean).map((part) => {
      if (/^\s/.test(part)) return part;
      const word = Object.assign(document.createElement('span'), { className: 'fold-word' });
      for (const char of part) {
        const box = document.createElement('span');
        const letter = Object.assign(document.createElement('span'), { className: 'fold-letter', textContent: char });
        letter.dataset.char = char;
        box.append(letter);
        word.append(box);
        letters.push({ el: letter, near: 0, aim: 0 });
      }
      return word;
    }));
  }
  heading.replaceChildren(spoken, seen);
  heading.classList.add('folds');
  return letters;
}

// A letter lies flat, with nothing left on it to slow the page down, unless it is folding.
function place({ el }, progress, tilt) {
  const flat = progress > 0.999 && tilt < 0.05;
  el.toggleAttribute('data-fold', !flat);
  el.style.transform = flat ? '' : `rotateX(${(-((1 - progress) * ANGLE + tilt)).toFixed(2)}deg)`;
  el.style.opacity = flat ? '' : clamp(progress).toFixed(3);
  if (flat) el.style.removeProperty('--crease');
  else el.style.setProperty('--crease', (CREASE * clamp(1 - progress + tilt / 90)).toFixed(3));
}

function draw(now) {
  frame = 0;
  const step = Math.min(now - (then || now), 64) / 1000;
  then = now;
  for (const item of moving) {
    let busy = false;
    item.letters.forEach((letter, i) => {
      let progress = item.start === null ? 0 : 1;
      if (item.start) {
        const t = (now - item.start) / 1000 - i * STAGGER;
        const fold = item.wave ? DURATION * 0.75 : 0; // the first heading is already showing, so each letter closes before it opens
        progress = t < fold ? (item.wave ? 1 - close(clamp(t / fold)) : 0) : open(clamp((t - fold) / DURATION));
        if (t < fold + DURATION) busy = true;
      }
      letter.near += (letter.aim - letter.near) * (1 - Math.exp(-(letter.aim > letter.near ? 14 : 6) * step));
      if (Math.abs(letter.aim - letter.near) > 0.001) busy = true;
      else letter.near = letter.aim;
      place(letter, progress, letter.near * REFOLD);
    });
    if (!busy) {
      if (item.start) item.start = 0; // open for good
      moving.delete(item);
    }
  }
  if (moving.size) frame = requestAnimationFrame(draw);
  else then = 0;
}
function move(item) {
  moving.add(item);
  frame ||= requestAnimationFrame(draw);
}

// Under the curtain, a heading can be seen while its scene is the current one.
const isHidden = ({ scene }) => scene?.closest('.live') && !scene.hasAttribute('data-now');
function start(item) {
  if (item.start !== null || !item.inView || isHidden(item)) return;
  item.start = performance.now();
  move(item);
}

let mouse = null;
let asked = false;
function aim() {
  asked = false;
  for (const item of all) {
    if (item.start === null || (!item.inView && !item.scene)) continue;
    const box = item.heading.getBoundingClientRect();
    const near = mouse && !isHidden(item) && mouse.x > box.left - RADIUS && mouse.x < box.right + RADIUS && mouse.y > box.top - RADIUS && mouse.y < box.bottom + RADIUS;
    if (!near && !item.aimed) continue;
    if (near && item.width !== box.width) {
      item.width = box.width;
      for (const letter of item.letters) {
        const at = letter.el.parentElement.getBoundingClientRect();
        [letter.x, letter.y] = [at.left - box.left + at.width / 2, at.top - box.top + at.height / 2];
      }
    }
    for (const letter of item.letters) {
      const far = near ? Math.hypot(box.left + letter.x - mouse.x, box.top + letter.y - mouse.y) / RADIUS : 1;
      letter.aim = far < 1 ? 1 - far * far * (3 - 2 * far) : 0;
    }
    item.aimed = near;
    move(item);
  }
}
const ask = () => {
  if (!asked) requestAnimationFrame(aim);
  asked = true;
};

export function fold(headings) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const inView = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting, boundingClientRect } of entries) {
      const item = all.find(({ heading }) => heading === target);
      item.inView = isIntersecting || boundingClientRect.top < 0;
      start(item);
    }
  }, { rootMargin: '0px 0px -18% 0px' });
  headings.forEach((heading, i) => {
    const item = { heading, scene: heading.closest('.scene'), letters: split(heading), start: null, inView: false, wave: i === 0 };
    all.push(item);
    if (!item.wave) item.letters.forEach((letter) => place(letter, 0, 0));
    item.scene?.addEventListener('shown', () => {
      item.inView = true;
      start(item);
    });
    inView.observe(heading);
  });
  addEventListener('beforeprint', () => all.forEach((item) => {
    item.start = 0;
    item.letters.forEach((letter) => place(letter, 1, 0));
  }));
  if (!matchMedia('(hover: hover)').matches) return;
  addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    mouse = { x: e.clientX, y: e.clientY };
    ask();
  }, { passive: true });
  addEventListener('scroll', () => mouse && ask(), { passive: true });
  document.documentElement.addEventListener('pointerleave', () => {
    mouse = null;
    ask();
  });
}
