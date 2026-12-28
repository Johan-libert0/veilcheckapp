// The landing page: six scenes held in place while you scroll, the veil that lifts off the key, and the feature tabs.
import { drawVeil } from './veil.js';
import { fold } from './fold.js';

/* ---- Links to parts of the old home page still work ---- */
const { hash } = location;
const MOVED = { '#bulk': '/bulk', '#how': '/how', '#score': '/how#score', '#questions': '/how#questions', '#wallet-check': '/app', '#check': '/app#check', '#more': '/app#more' };
if (/^#wallet=0x[0-9a-fA-F]{40}$/.test(hash)) location.replace(`/app${hash}`);
else if (Object.hasOwn(MOVED, hash)) location.replace(MOVED[hash]);

const $ = (id) => document.getElementById(id);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const smooth = (from, to, value) => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ---- Scenes ---- */
const stage = $('top');
const pin = stage.querySelector('.pin');
const scenes = [...stage.querySelectorAll('.scene')];
const last = scenes.length - 1;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let live = false; // the scenes are held in place
let view = { width: 0, height: 0, top: 0, step: 1 };
let at = 0; // where the page is drawn, in scenes. It follows the scroll with a short, smooth delay
let speed = 0;
let frame = 0;
let then = 0;
let shown = -1;
const mouse = { x: 0, y: 0, toX: 0, toY: 0 };

// A scene rests for part of its share of the scroll, then hands over to the next.
const rest = (v) => Math.floor(v) + smooth(0.24, 0.76, v - Math.floor(v));
const target = () => clamp((scrollY - view.top) / view.step, 0, last);

// Holding the scenes only works if each one fits on the screen, so very short screens and very large text get plain sections.
function measure() {
  stage.classList.add('live');
  const fits = !calm.matches && scenes.every((scene) => scene.firstElementChild.offsetHeight <= pin.clientHeight - (pin.clientWidth < 960 ? 150 : 96));
  stage.classList.toggle('live', fits);
  view = { width: pin.clientWidth, height: pin.clientHeight, top: stage.getBoundingClientRect().top + scrollY, step: (stage.offsetHeight - pin.clientHeight) / last || 1 };
  if (fits !== live) {
    live = fits;
    at = target();
    shown = -1;
    if (!live) {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const scene of scenes) scene.removeAttribute('style');
    }
  }
  if (live) {
    drawVeil.resize($('veil'), view.width, view.height);
    wake();
  }
}

function draw(now) {
  frame = 0;
  const gap = Math.min((now - then) / 1000, 0.05);
  const goal = target();
  const from = at;
  at = Math.abs(goal - at) > 2.5 ? goal : at + (goal - at) * (1 - Math.exp(-gap * 8));
  if (Math.abs(goal - at) < 0.0004) at = goal;
  speed += ((gap ? Math.abs(at - from) / gap : 0) - speed) * Math.min(1, gap * 6);
  mouse.x += (mouse.toX - mouse.x) * Math.min(1, gap * 4);
  mouse.y += (mouse.toY - mouse.y) * Math.min(1, gap * 4);
  then = now;

  const place = rest(at);
  scenes.forEach((scene, i) => {
    const away = place - i;
    const opacity = 1 - smooth(0.12, 0.42, Math.abs(away));
    scene.style.opacity = opacity;
    scene.style.transform = `translate3d(0,${(-away * Math.min(view.height * 0.42, 340)).toFixed(1)}px,0)`;
    scene.style.pointerEvents = opacity > 0.6 ? 'auto' : 'none';
  });
  const name = $('ghost');
  name.style.transform = `translate3d(${(mouse.x * 1.2).toFixed(2)}vw,0,0)`;
  name.style.opacity = 1 - smooth(2.7, 3.4, place);
  drawVeil(now / 1000, place, speed, mouse);

  const nearest = Math.round(place);
  if (nearest !== shown) {
    shown = nearest;
    scenes.forEach((scene, i) => scene.toggleAttribute('data-now', i === nearest));
    scenes[nearest].dispatchEvent(new Event('shown'));
  }
  wake(at === goal && speed < 0.02);
}

// Full speed while something moves. A resting veil only sways slowly, so it is drawn about 24 times a second.
let slow = 0;
function wake(resting = false) {
  if (!live || document.hidden || !onScreen) return;
  if (resting) {
    clearTimeout(slow);
    slow = setTimeout(() => (frame ||= requestAnimationFrame(draw)), 40);
  } else frame ||= requestAnimationFrame(draw);
}
let onScreen = true;
new IntersectionObserver((entries) => {
  onScreen = entries.at(-1).isIntersecting;
  wake();
}).observe(stage);
addEventListener('scroll', () => wake(), { passive: true });
document.addEventListener('visibilitychange', () => wake());
if (matchMedia('(hover: hover)').matches) {
  addEventListener('pointermove', (e) => {
    mouse.toX = e.clientX / innerWidth - 0.5;
    mouse.toY = e.clientY / innerHeight - 0.5;
  }, { passive: true });
}

const goTo = (i) => scrollTo({ top: view.top + clamp(i, 0, last) * view.step, behavior: 'smooth' });
// Moving through the links with the keyboard brings their scene along.
scenes.forEach((scene, i) => scene.addEventListener('focusin', () => {
  pin.scrollTop = 0;
  if (live && i !== shown) goTo(i);
}));

/* ---- Today's count from Robinhood Chain Exposure ---- */
const money = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : `$${Math.round(n / 1e3)}K`);
fetch('/api/chain-exposure')
  .then((r) => r.json())
  .then((data) => {
    if (!data.ready) return; // the sentence under the heading stays instead
    $('n-usd').textContent = money(data.totals.seen.usd || 0);
    $('n-seen').textContent = data.totals.seen.wallets;
    $('n-unseen').textContent = data.totals.unseen.wallets;
    const day = new Date(`${data.day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
    $('counted').textContent = `Counted ${day}, across the large wallets on our list.`;
    $('counts').hidden = false;
    if (live) measure(); // the scene is taller now
  })
  .catch(() => {});

/* ---- Feature tabs. Without JavaScript every feature is simply listed ---- */
const box = $('tabs');
const features = [...document.querySelectorAll('.feature')];
const tabs = features.map((feature) => {
  const tab = document.createElement('button');
  tab.type = 'button';
  tab.id = feature.id.replace('f-', 'tab-');
  tab.textContent = feature.querySelector('h3').textContent;
  tab.setAttribute('role', 'tab');
  tab.setAttribute('aria-controls', feature.id);
  feature.setAttribute('role', 'tabpanel');
  feature.setAttribute('aria-labelledby', tab.id);
  return tab;
});
function pick(i, focus) {
  tabs.forEach((tab, n) => {
    tab.setAttribute('aria-selected', n === i);
    tab.tabIndex = n === i ? 0 : -1;
    features[n].hidden = n !== i;
  });
  if (focus) tabs[i].focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => pick(i));
  tab.addEventListener('keydown', (e) => {
    const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    pick((to + tabs.length) % tabs.length, true);
  });
});
box.append(...tabs);
box.hidden = false;
box.parentElement.classList.add('tabbed');
pick(0);

/* ---- Start ---- */
calm.addEventListener('change', measure);
new ResizeObserver(measure).observe(pin);
document.fonts.ready.then(measure);
addEventListener('fitted', () => measure()); // the boxes in a scene have been laid out again
measure();
// The page grew after the browser jumped to a part of it.
const part = hash && !MOVED[hash] && $(hash.slice(1));
if (part) live && scenes.includes(part) ? goTo(scenes.indexOf(part)) : part.scrollIntoView();

/* ---- The headings unfold. The two small labels in the first scene stay as they are ---- */
fold([...document.querySelectorAll('main :is(h1,h2)')].filter((heading) => !heading.closest('.aside')));
