// A white star circles the outline of every main button, on the site and in the app, and of those in the curtain. Hovering or tabbing to a button sends it
// round one quick lap, and a press sends two lights out from the point pressed.
// Based on StarBorder from React Bits (licence: /licence-star-border.txt), in plain JavaScript.
const BUTTONS = 'button[type=submit],button.go,.button.go,#sign-in,.stage .button:not([href="/how"])'; // every button in the curtain but "How it works"
const DURATION = 4; // seconds for one lap
const TRAIL = 0.3; // length of the trail, as a share of the lap
const THICKNESS = 1;
const GLOW = 0.6;
const BLEED = 48; // room around the button for the glow
const LAP = 0.9; // seconds for the quick lap
const PULSE = 0.65; // seconds a press lasts

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = (value, total) => ((value % total) + total) % total;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2);
const white = (alpha) => `rgba(255,255,255,${clamp(alpha, 0, 1).toFixed(3)})`;

/* ---- The outline: four straight sides and four corners, clockwise from the top left ---- */
function outline(width, height, radius) {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const arc = (Math.PI * r) / 2;
  const across = Math.max(0, width - 2 * r);
  const down = Math.max(0, height - 2 * r);
  const sides = [
    { length: across, x: r, y: 0, dx: 1, dy: 0 },
    { length: arc, x: width - r, y: r, angle: -Math.PI / 2 },
    { length: down, x: width, y: r, dx: 0, dy: 1 },
    { length: arc, x: width - r, y: height - r, angle: 0 },
    { length: across, x: width - r, y: height, dx: -1, dy: 0 },
    { length: arc, x: r, y: height - r, angle: Math.PI / 2 },
    { length: down, x: 0, y: height - r, dx: 0, dy: -1 },
    { length: arc, x: r, y: r, angle: Math.PI },
  ];
  return { r, sides, width, height, total: Math.max(1, 2 * (across + down) + 4 * arc) };
}
const on = (shape, side, s) => {
  if (side.angle === undefined) return [side.x + side.dx * s, side.y + side.dy * s];
  const angle = side.angle + s / shape.r;
  return [side.x + Math.cos(angle) * shape.r, side.y + Math.sin(angle) * shape.r];
};
function pointAt(shape, distance) {
  let s = wrap(distance, shape.total);
  for (const side of shape.sides) {
    if (side.length > 0 && s <= side.length) return on(shape, side, s);
    s -= side.length;
  }
  return on(shape, shape.sides.find((side) => side.length > 0), 0);
}
// How far round the outline the point nearest to (x, y) is
function nearest(shape, x, y) {
  let best = Infinity;
  let found = 0;
  let before = 0;
  for (const side of shape.sides) {
    if (side.length > 0) {
      let s;
      if (side.angle === undefined) s = clamp((x - side.x) * side.dx + (y - side.y) * side.dy, 0, side.length);
      else {
        let angle = wrap(Math.atan2(y - side.y, x - side.x) - side.angle, Math.PI * 2);
        if (angle > Math.PI / 2) angle = angle > Math.PI * 1.25 ? 0 : Math.PI / 2;
        s = angle * shape.r;
      }
      const [px, py] = on(shape, side, s);
      const far = (x - px) ** 2 + (y - py) ** 2;
      if (far < best) [best, found] = [far, before + s];
    }
    before += side.length;
  }
  return found;
}

/* ---- One button ---- */
function star(button) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  canvas.className = 'star-light';
  canvas.setAttribute('aria-hidden', 'true');
  button.classList.add('star');
  button.prepend(canvas);
  // Some scripts replace a button's words, which takes the canvas out with them
  new MutationObserver(() => canvas.parentNode === button || button.prepend(canvas)).observe(button, { childList: true });

  const it = { seen: false, stale: true, shown: true, looks: 0 };
  const pulses = [];
  let shape;
  let dpr = 1;
  let phase = 0;
  let velocity = 0;
  let lap = -1;
  let flash = 0;
  let reveal = 0;

  function measure() {
    it.stale = false;
    const { offsetWidth: width, offsetHeight: height } = button;
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round((width + BLEED * 2) * dpr));
    canvas.height = Math.max(1, Math.round((height + BLEED * 2) * dpr));
    shape = width > 2 && height > 2
      ? outline(width - THICKNESS, height - THICKNESS, parseFloat(getComputedStyle(button).borderTopLeftRadius) - THICKNESS / 2)
      : null;
  }
  function trail(head, length, way, strength, tip = true) {
    if (length < 0.5 || strength <= 0) return;
    const steps = clamp(Math.ceil(length / 2), 2, 90);
    let from = pointAt(shape, head);
    for (let i = 1; i <= steps; i++) {
      const to = pointAt(shape, head - way * length * (i / steps));
      const fade = (1 - (i - 0.5) / steps) ** 2 * strength;
      ctx.lineCap = tip && i === 1 ? 'round' : 'butt';
      ctx.beginPath();
      ctx.moveTo(...from);
      ctx.lineTo(...to);
      ctx.lineWidth = 2 + 6 * GLOW;
      ctx.strokeStyle = white(fade * 0.2 * GLOW);
      ctx.stroke();
      ctx.lineWidth = THICKNESS;
      ctx.strokeStyle = white(fade);
      ctx.stroke();
      from = to;
    }
  }
  function bloom(at, strength) {
    const [x, y] = pointAt(shape, at);
    const reach = 12 + 40 * GLOW;
    const light = ctx.createRadialGradient(x, y, 0, x, y, reach);
    const most = 0.4 * GLOW * strength;
    for (const [stop, share] of [[0, 1], [0.2, 0.4], [0.5, 0.1], [1, 0]]) light.addColorStop(stop, white(most * share));
    ctx.fillStyle = light;
    ctx.fillRect(x - reach, y - reach, reach * 2, reach * 2);
  }
  function draw(motion) {
    const { total } = shape;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const offset = (BLEED + THICKNESS / 2) * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, offset, offset);
    ctx.globalCompositeOperation = 'lighter';
    if (flash > 0.015) {
      ctx.lineWidth = THICKNESS + 2 * GLOW;
      ctx.strokeStyle = white(flash * 0.32);
      ctx.beginPath();
      ctx.roundRect(0, 0, shape.width, shape.height, shape.r);
      ctx.stroke();
    }
    const strength = reveal * (1 + 0.6 * flash);
    trail(phase, Math.min(motion * TRAIL * DURATION, total * 0.6), 1, Math.min(1, strength));
    // Standing still, it is a short light fading both ways
    const still = clamp(1 - motion / ((total / DURATION) * 0.6), 0, 1) * Math.min(1, strength);
    if (still > 0.01) for (const way of [1, -1]) trail(phase, (10 + 14 * GLOW + THICKNESS * 2) * still, way, still, false);
    for (const pulse of pulses) {
      const fade = (1 - pulse.age / PULSE) ** 2;
      const travel = (total / 2) * (1 - (1 - Math.min(1, pulse.age / 0.5)) ** 2);
      for (const way of [1, -1]) {
        trail(pulse.from + way * travel, Math.min(travel, total * 0.16), way, fade);
        bloom(pulse.from + way * travel, fade * 0.8);
      }
    }
    bloom(phase, Math.min(1.3, strength));
  }
  // Moves on by dt seconds. Returns false once there is nothing left to move.
  it.step = (dt) => {
    if (it.stale) measure();
    if (!shape) return false;
    // Scenes behind the curtain are on the page but can't be seen: no drawing for those
    if (it.looks++ % 15 === 0) it.shown = button.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true;
    if (!it.shown) return true;
    const cruise = calm ? 0 : shape.total / DURATION;
    reveal += (1 - reveal) * (1 - Math.exp(-dt / 0.16));
    flash *= Math.exp(-dt / 0.22);
    velocity += (cruise - velocity) * (1 - Math.exp(-dt / 0.45));
    let extra = 0;
    if (lap >= 0) {
      const before = ease(Math.min(1, lap / LAP));
      lap += dt;
      extra = (ease(Math.min(1, lap / LAP)) - before) * shape.total;
      if (lap >= LAP) lap = -1;
    }
    phase = wrap(phase + velocity * dt + extra, shape.total);
    for (const pulse of pulses) pulse.age += dt;
    while (pulses[0]?.age >= PULSE) pulses.shift();
    draw(velocity + extra / dt);
    return !calm || pulses.length > 0 || flash > 0.01 || reveal < 0.998;
  };

  const quickLap = () => {
    if (lap < 0 && !calm) lap = 0;
  };
  const press = (from) => {
    pulses.push({ from, age: 0 });
    if (pulses.length > 4) pulses.shift();
    flash = 1;
    wake(it);
  };
  button.addEventListener('pointerenter', quickLap);
  button.addEventListener('focus', () => button.matches(':focus-visible') && quickLap());
  button.addEventListener('pointerdown', (e) => {
    if (!shape || (e.button !== 0 && e.pointerType === 'mouse')) return;
    const box = button.getBoundingClientRect();
    press(nearest(shape, ((e.clientX - box.left) * button.offsetWidth) / box.width, ((e.clientY - box.top) * button.offsetHeight) / box.height));
  });
  button.addEventListener('click', (e) => e.detail === 0 && press(phase)); // pressed with the keyboard
  return it;
}

/* ---- One clock for all of them. It stops when no button is on screen. ---- */
const moving = new Set();
let clock = 0;
let last = 0;
function frame(now) {
  const dt = clamp((now - last) / 1000, 0.001, 0.05);
  last = now;
  for (const it of moving) if (!it.seen || !it.step(dt)) moving.delete(it);
  clock = moving.size ? requestAnimationFrame(frame) : 0;
}
function wake(it) {
  if (!it.seen) return;
  moving.add(it);
  if (clock) return;
  last = performance.now();
  clock = requestAnimationFrame(frame);
}

const stars = new Map();
const sizes = new ResizeObserver((changes) => {
  for (const { target } of changes) {
    const it = stars.get(target);
    it.stale = true;
    wake(it);
  }
});
const view = new IntersectionObserver((changes) => {
  for (const { target, isIntersecting } of changes) {
    const it = stars.get(target);
    it.seen = isIntersecting;
    wake(it);
  }
});
for (const button of document.querySelectorAll(BUTTONS)) {
  const it = star(button);
  if (!it) continue;
  stars.set(button, it);
  sizes.observe(button, { box: 'border-box' });
  view.observe(button);
}
