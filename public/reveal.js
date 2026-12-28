// The moment a result arrives: the home page's curtain is drawn off the key when it has been seen, and stays closed when it hasn't.
import { createCurtain } from './curtain.js';

// How far the curtain ends up drawn aside, and whether there is a key behind it.
const ENDS = {
  open: { aside: 1, key: 1 },
  half: { aside: 0.62, key: 0.75 },
  closed: { aside: 0, key: 1 },
  empty: { aside: 1, key: 0 }, // control was given up, so there's no key to find
};
const TIME = 2600; // milliseconds
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ease = (t) => t * t * (3 - 2 * t);

let curtain; // made once, for the first result
const key = new Image();

export function createReveal(box) {
  const canvas = box.appendChild(document.createElement('canvas'));
  const c = canvas.getContext('2d');
  let end = null;
  let start = 0;
  let frame = 0;
  let inView = false;

  function draw(now) {
    frame = 0;
    const width = box.clientWidth;
    const height = box.clientHeight;
    if (!end || !width) return;
    if (inView && !start && key.complete) start = now + 350;
    const t = calm ? 1 : start ? Math.min(Math.max((now - start) / TIME, 0), 1) : 0;
    // A closed curtain gives a little, as if someone had tried to look behind it, and falls back.
    const aside = end.aside ? end.aside * ease(t) : Math.sin(Math.PI * ease(t)) * 0.16;
    const sharp = Math.min(devicePixelRatio || 1, 2);
    const [across, down] = [Math.round(width * sharp), Math.round(height * sharp)];
    if (canvas.width !== across || canvas.height !== down) Object.assign(canvas, { width: across, height: down });
    c.setTransform(sharp, 0, 0, sharp, 0, 0);
    c.clearRect(0, 0, width, height);
    const size = Math.min(height * 1.7, width * 0.62);
    const picture = (light) => {
      if (!key.naturalWidth || !light) return;
      c.save();
      c.globalAlpha = light;
      c.translate(width * 0.67, height * 0.52);
      c.rotate(-0.12 + Math.sin(now / 1600) * (calm ? 0 : 0.012));
      c.drawImage(key, -size / 2, -size / 4, size, size / 2);
      c.restore();
    };
    c.shadowColor = 'rgb(0 0 0/.7)';
    c.shadowBlur = 22 * sharp;
    c.shadowOffsetX = 8 * sharp;
    c.shadowOffsetY = 12 * sharp;
    picture(end.key);
    c.shadowColor = 'transparent';
    curtain.draw({ width, height, across, down, aside, time: calm ? 0 : now / 1000, sway: 0.45 });
    c.drawImage(curtain.canvas, 0, 0, width, height);
    if (end.aside < 1) picture(end.key * 0.13 * (1 - end.aside)); // a hint of the key through the cloth
    if (inView && !calm) frame = requestAnimationFrame(draw);
  }
  const wake = () => end && !frame && (frame = requestAnimationFrame(draw));
  new IntersectionObserver((entries) => {
    inView = entries.at(-1).isIntersecting;
    if (inView) wake();
  }, { threshold: 0.35 }).observe(box);
  new ResizeObserver(wake).observe(box);
  key.addEventListener('load', wake);

  return {
    // `state` is one of ENDS. Anything else means there's nothing to show.
    show(state) {
      if (ENDS[state] && curtain === undefined) curtain = createCurtain();
      end = curtain && !curtain.lost ? (ENDS[state] ?? null) : null;
      box.hidden = !end;
      if (!end) return;
      if (!key.src) key.src = '/key.webp';
      start = 0;
      wake();
    },
    hide() {
      end = null;
      box.hidden = true;
    },
  };
}
