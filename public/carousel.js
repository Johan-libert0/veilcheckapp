// Six or more boxes stand in a slowly turning ring. Based on CircularCarousel from React Bits (licence-circular-carousel.txt).
// The boxes stay a normal list with normal text. Without this file, or with less motion asked for, they are laid out in rows.
const GAP = 25;
const TILT = -5; // degrees: seen from slightly above
const SPEED = 14; // degrees a second
const MOMENTUM = 0.6;
const PARALLAX = 0.3;
const STRETCH = 0.5;
const FADE = 0.55; // how far the back of the ring sinks into the page
const SPRING = 118;
const RISE = 1400; // ms
const RAD = Math.PI / 180;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const wrap = (degrees) => ((((degrees + 180) % 360) + 360) % 360) - 180;

export function carousel(list) {
  const cards = [...list.children];
  const step = 360 / cards.length;
  list.classList.add('carousel');
  list.closest('.part>.wrap')?.classList.add('stacked');
  list.tabIndex = 0;
  list.setAttribute('role', 'list');
  list.setAttribute('aria-label', `${list.closest('section')?.querySelector('h2')?.textContent || 'Boxes'}. Use the left and right arrow keys to turn.`);

  let radius = 0;
  let drop = 0;
  let angle = 0;
  let velocity = 0;
  let target = null; // an angle to settle at
  let press = null;
  let dragging = false;
  let hover = false;
  let held = false; // touched or focused: it stays still until something else is touched or focused
  let holdUntil = 0;
  let dropClick = false;
  let settle = 0;
  let rise = null; // when the boxes began to rise into place
  let visible = false;
  let frame = 0;
  let then = 0;
  const look = { x: 0, y: 0, yaw: 0, pitch: 0 };
  const nearest = (a) => Math.round(a / step) * step;
  const perPixel = () => 180 / (Math.PI * radius);

  function measure() {
    // Square cards: the smallest square that holds the longest text
    list.style.setProperty('--card', 'auto');
    let tall = 0;
    let size = 180;
    do {
      size += 10;
      list.style.setProperty('--size', `${size}px`);
      tall = Math.max(...cards.map((card) => card.offsetHeight));
    } while (tall > size && size < 290);
    tall = Math.max(tall, size);
    list.style.setProperty('--card', `${tall}px`);
    radius = (cards[0].offsetWidth + GAP) / (2 * Math.sin(Math.PI / cards.length));
    const room = tall + 2 * radius * Math.sin(-TILT * RAD) + 48;
    list.style.setProperty('--room', `${Math.ceil(room)}px`);
    drop = room * 0.55 + tall;
    wake();
  }

  function move(dt, now) {
    const rising = rise === null || now - rise < RISE;
    const cruise = hover || held || dragging || now < holdUntil || rising ? 0 : -SPEED;
    if (rising) velocity = 0;
    else if (dragging);
    else if (target !== null) {
      for (let left = dt; left > 0; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        velocity += (SPRING * (target - angle) - 2 * Math.sqrt(SPRING) * velocity) * h;
        angle += velocity * h;
      }
      if (Math.abs(target - angle) < 0.004 && Math.abs(velocity) < 0.03) [angle, velocity, target] = [target, 0, null];
    } else {
      velocity += (cruise - velocity) * (1 - Math.exp(-dt / (0.18 + MOMENTUM * 1.5)));
      angle += velocity * dt;
      if (!cruise && Math.abs(velocity) < 15 && Math.abs(nearest(angle) - angle) > 0.004) target = nearest(angle); // a held ring always shows one box straight on
    }
    const ease = 1 - Math.exp(-dt / 0.35);
    const [yaw, pitch] = hover ? [look.x * PARALLAX * 9, -look.y * PARALLAX * 6] : [0, 0];
    look.yaw += (yaw - look.yaw) * ease;
    look.pitch += (pitch - look.pitch) * ease;
    return rising || cruise || dragging || target !== null || now < holdUntil || Math.abs(velocity) > 0.01 || Math.abs(yaw - look.yaw) + Math.abs(pitch - look.pitch) > 0.01;
  }

  function draw(now) {
    frame = 0;
    const busy = move(then ? Math.min((now - then) / 1000, 0.05) : 1 / 60, now);
    then = now;
    const out = radius * (1 + STRETCH * 0.12 * Math.min(1, Math.abs(velocity) / 420));
    cards.forEach((card, i) => {
      const turn = wrap(i * step + angle);
      const facing = Math.cos(turn * RAD);
      const p = rise === null ? 0 : clamp((now - rise - (Math.abs(turn) / 180) * 480) / 900, 0, 1);
      const lift = (1 - p) ** 5 * drop;
      card.style.transform = `translate3d(-50%,-50%,${(-out).toFixed(2)}px) rotateX(${(TILT + look.pitch).toFixed(3)}deg) rotateY(${(look.yaw + turn).toFixed(3)}deg) translate3d(0,${lift.toFixed(2)}px,${out.toFixed(2)}px)`;
      card.style.zIndex = Math.round(facing * 100) + 100;
      card.style.setProperty('--depth', (FADE * ((1 - facing) / 2) ** 1.25).toFixed(3));
      card.toggleAttribute('data-back', facing < 0);
    });
    if (busy && visible && !document.hidden) frame = requestAnimationFrame(draw);
    else then = 0;
  }
  function wake() {
    if (visible && !document.hidden) frame ||= requestAnimationFrame(draw);
  }

  // Bring one box to the front, the short way round.
  function show(i) {
    target = -i * step + 360 * Math.round((angle + i * step) / 360);
    holdUntil = performance.now() + 2800;
    wake();
  }
  function stepBy(n) {
    target = (target ?? nearest(angle)) - n * step;
    holdUntil = performance.now() + 2800;
    wake();
  }

  list.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'mouse') hover = true;
    wake();
  });
  list.addEventListener('pointerleave', () => {
    hover = false;
    wake();
  });
  list.addEventListener('pointerdown', (e) => {
    dropClick = false;
    if (e.button !== 0) return;
    if (e.pointerType !== 'mouse') held = true;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, from: angle, moved: false, start: 0, path: [[performance.now(), angle]] };
    wake();
  });
  list.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse') {
      const box = list.getBoundingClientRect();
      look.x = clamp(((e.clientX - box.left) / box.width) * 2 - 1, -1, 1);
      look.y = clamp(((e.clientY - box.top) / box.height) * 2 - 1, -1, 1);
      wake();
    }
    if (press?.id !== e.pointerId) return;
    const along = e.clientX - press.x;
    if (!press.moved) {
      if (Math.abs(along) < 5) return;
      if (e.pointerType !== 'mouse' && Math.abs(e.clientY - press.y) > Math.abs(along) * 1.2) return void (press = null);
      Object.assign(press, { moved: true, start: along });
      [dragging, target, velocity] = [true, null, 0];
      list.toggleAttribute('data-dragging', true);
      list.setPointerCapture(e.pointerId);
    }
    angle = press.from + (along - press.start) * perPixel();
    const now = performance.now();
    press.path.push([now, angle]);
    while (press.path.length > 2 && now - press.path[0][0] > 110) press.path.shift();
    wake();
  });
  const release = (e) => {
    if (press?.id !== e.pointerId) return;
    const { moved, path } = press;
    press = null;
    if (!moved) return;
    dragging = false;
    dropClick = true;
    list.removeAttribute('data-dragging');
    const span = (path.at(-1)[0] - path[0][0]) / 1000;
    velocity = span > 0.008 ? clamp((path.at(-1)[1] - path[0][1]) / span, -1400, 1400) : 0;
    target = nearest(angle + velocity * (0.18 + MOMENTUM * 1.5) * 0.55);
    wake();
  };
  list.addEventListener('pointerup', release);
  list.addEventListener('pointercancel', release);
  list.addEventListener('click', (e) => {
    if (dropClick) return void (dropClick = false);
    const i = cards.findIndex((card) => card.contains(e.target));
    if (i >= 0) show(i);
  });
  document.addEventListener('pointerdown', (e) => {
    if (list.contains(e.target)) return;
    held = false;
    wake();
  });
  list.addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return; // an ordinary scroll moves the page
    e.preventDefault();
    target = null;
    angle -= e.deltaX * perPixel();
    holdUntil = performance.now() + 1600;
    clearTimeout(settle);
    settle = setTimeout(() => {
      target = nearest(angle);
      wake();
    }, 140);
    wake();
  }, { passive: false });
  list.addEventListener('focusin', (e) => {
    if (e.target.matches(':focus-visible')) held = true;
    const i = cards.findIndex((card) => card.contains(e.target));
    if (i >= 0) show(i);
  });
  list.addEventListener('focusout', () => {
    held = false;
    wake();
  });
  list.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') stepBy(1);
    else if (e.key === 'ArrowLeft') stepBy(-1);
    else if (e.key === 'Home') show(0);
    else if (e.key === 'End') show(cards.length - 1);
    else return;
    e.preventDefault();
  });

  document.addEventListener('visibilitychange', wake);
  new IntersectionObserver((entries) => {
    visible = entries.at(-1).isIntersecting;
    if (visible && entries.at(-1).intersectionRatio > 0.2) rise ??= performance.now();
    wake();
  }, { threshold: [0, 0.25] }).observe(list);
  let width = 0;
  new ResizeObserver(() => {
    if (list.clientWidth === width) return;
    width = list.clientWidth;
    measure();
  }).observe(list);
  document.fonts.ready.then(measure);
  measure();
}
