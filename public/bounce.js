// Three to five boxes: square cards that bounce in, lie fanned over each other, and spread apart around the one you point at.
// BounceCards from React Bits (licence-bounce-cards.txt), for cards that hold text. On a narrow screen one card is always in front;
// a tap, a swipe or the arrow keys bring the next one. Without this file they are ordinary boxes.
const PATTERN = [1, 0.5, -0.3, -1, 0.2];
const ROTATION = 10; // degrees
const PUSH = 0.8; // of the card's size
const HOVER_SCALE = 1.06;
const BOUNCINESS = 0.6;
const DELAY = 0.5; // seconds
const STAGGER = 0.06;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export function bounce(list) {
  const cards = [...list.children].map((el, i) => ({ el, x: 0, y: 0, turn: ROTATION * PATTERN[i], scale: calm.matches ? 1 : 0, vx: 0, vy: 0, vt: 0, vs: 0 }));
  const middle = (cards.length - 1) / 2;
  const scene = list.closest('.scene'); // held under the curtain, where every scene is in the same place
  const waiting = () => scene?.closest('.live') && !scene.hasAttribute('data-now');
  let [size, tall, spread, push, width] = [0, 0, 0, 0, 0];
  let deck = false; // too narrow to see every card, so one is always in front
  let active = -1;
  let born = Infinity;
  let frame = 0;
  let then = 0;
  list.classList.add('fan');
  list.closest('.part>.wrap')?.classList.add('stacked');

  // The smallest square that holds the longest text.
  function measure() {
    const room = list.clientWidth;
    if (!room || room === width) return;
    width = room;
    const most = Math.min(300, room * 0.72);
    list.style.setProperty('--tall', 'auto');
    for (size = Math.min(180, most); ; size = Math.min(size + 10, most)) {
      spread = Math.min(size * 0.82, (room - size * 1.18) / (cards.length - 1));
      deck = spread < size * 0.66;
      list.style.setProperty('--size', `${size}px`);
      list.style.setProperty('--cover', `${deck ? 0 : Math.round(size * 1.09 - spread)}px`); // the part of each card that lies under the next, which is tilted
      tall = Math.max(...cards.map(({ el }) => el.offsetHeight));
      if (tall <= size || size >= most) break;
    }
    tall = Math.max(tall, size);
    list.style.setProperty('--tall', `${tall}px`);
    list.style.height = `${Math.ceil(tall * 0.985 + size * 0.174 + 20)}px`; // room for a card turned by 10 degrees
    const side = list.getBoundingClientRect().left + (room - spread * (cards.length - 1) - size) / 2 - 10;
    push = deck ? size * PUSH : Math.min(size * 1.225 - spread, Math.max(side, size - spread + 8)); // as in the original, with a small gap beside the card
    list.tabIndex = deck ? 0 : -1;
    choose(deck ? Math.max(active, 0) : -1);
    dispatchEvent(new Event('fitted')); // the scenes on the landing page need to know their height
    wake();
  }

  const spring = (card, value, speed, target, stiffness, damping, dt) => {
    card[speed] += ((target - card[value]) * stiffness - card[speed] * damping) * dt;
    card[value] += card[speed] * dt;
    return Math.abs(card[speed]) + Math.abs(target - card[value]);
  };
  function draw(now) {
    frame = 0;
    const gap = Math.min(1 / 30, Math.max(1 / 240, (now - then) / 1000));
    then = now;
    const steps = Math.ceil(gap * 240);
    const dt = gap / steps;
    const slide = 2 * (calm.matches ? 1 : 0.72) * Math.sqrt(210);
    const pop = 2 * (1 - 0.85 * BOUNCINESS) * Math.sqrt(170);
    let moving = 0;
    cards.forEach((card, i) => {
      const here = calm.matches || now >= born + (DELAY + STAGGER * i) * 1000;
      let [x, y, turn, scale] = [deck ? 0 : (i - middle) * spread, 0, ROTATION * PATTERN[i], here ? 1 : 0];
      if (active >= 0 && here) {
        if (i === active) [y, turn, scale] = [-size * 0.04, 0, deck ? 1 : HOVER_SCALE];
        else x += Math.sign(i - active) * push;
      }
      let left = 0;
      for (let k = 0; k < steps; k++) {
        left = spring(card, 'x', 'vx', x, 210, slide, dt) + spring(card, 'y', 'vy', y, 210, slide, dt) + spring(card, 'turn', 'vt', turn, 210, slide, dt);
        if (calm.matches) [card.scale, card.vs] = [scale, 0];
        else left += spring(card, 'scale', 'vs', scale, 170, pop, dt) * 100;
      }
      moving += left + (here || born === Infinity ? 0 : 1);
      card.el.style.transform = `translate(-50%,-50%) translate3d(${card.x.toFixed(2)}px,${card.y.toFixed(2)}px,0) rotate(${card.turn.toFixed(3)}deg) scale(${Math.max(0, card.scale).toFixed(4)})`;
    });
    if (moving > 0.05) frame = requestAnimationFrame(draw);
  }
  function wake() {
    if (frame) return;
    then = performance.now();
    frame = requestAnimationFrame(draw);
  }
  function choose(i) {
    active = i;
    cards.forEach(({ el }, n) => {
      el.style.zIndex = n === i ? cards.length + 1 : deck ? cards.length - Math.abs(n - i) : n + 1;
      el.toggleAttribute('data-active', n === i);
    });
    wake();
  }

  // The card under the pointer, judged by where the cards lie at rest, so a moving card never slips away from the pointer.
  function pick(e) {
    const box = list.getBoundingClientRect();
    const px = e.clientX - box.left - box.width / 2;
    const py = e.clientY - box.top - box.height / 2;
    const away = (i) => Math.abs(px - (i - middle) * spread);
    const best = cards.reduce((near, _, i) => (away(i) < away(near) ? i : near), 0);
    if (Math.abs(py) > tall / 2 + 12 || away(best) > size / 2 + 12) return -1;
    return active >= 0 && active !== best && away(active) - away(best) < 6 ? active : best;
  }
  const indexOf = (target) => cards.findIndex(({ el }) => el.contains(target));

  list.addEventListener('pointermove', (e) => {
    if (deck || e.pointerType === 'touch') return;
    const next = pick(e);
    if (next !== active) choose(next);
  });
  list.addEventListener('pointerleave', (e) => !deck && e.pointerType !== 'touch' && active >= 0 && choose(-1));
  let from = null;
  list.addEventListener('pointerdown', (e) => {
    const i = deck ? indexOf(e.target) : pick(e);
    from = { x: e.clientX, i: active, new: i >= 0 && i !== active };
    if (i >= 0 && i !== active) choose(i);
  });
  addEventListener('pointerup', (e) => {
    if (!from || !deck) return;
    const along = e.clientX - from.x;
    if (Math.abs(along) < 30) return;
    from.new = true;
    choose(Math.min(cards.length - 1, Math.max(0, from.i - Math.sign(along))));
  });
  document.addEventListener('pointerdown', (e) => !deck && active >= 0 && !list.contains(e.target) && choose(-1));
  list.addEventListener('click', (e) => {
    const i = indexOf(e.target);
    if (i < 0) return;
    if (from?.new && (deck || e.pointerType === 'touch')) e.preventDefault(); // the first tap brings a card forward, the next one follows its link
    if (!calm.matches) cards[i].vs -= 2.2;
    wake();
  }, true);
  list.addEventListener('focusin', (e) => {
    const i = indexOf(e.target);
    if (i >= 0 && e.target.matches(':focus-visible')) choose(i);
  });
  list.addEventListener('focusout', () => deck || choose(-1));
  list.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by || !deck) return;
    e.preventDefault();
    choose(Math.min(cards.length - 1, Math.max(0, active + by)));
  });

  // They bounce in when they are first scrolled to.
  const popIn = (sooner = 0) => {
    if (born === Infinity) born = performance.now() - sooner;
    wake();
  };
  let near = false;
  new IntersectionObserver((entries) => {
    near = entries.at(-1).isIntersecting;
    if (near && !waiting()) popIn();
  }, { threshold: 0.15 }).observe(list);
  scene?.addEventListener('shown', () => popIn(300));
  if (scene) addEventListener('resize', () => setTimeout(() => near && !waiting() && popIn(), 200)); // the scenes may have become ordinary sections
  new ResizeObserver(measure).observe(list);
  document.fonts.ready.then(() => {
    width = 0;
    measure();
  });
  measure();
}
