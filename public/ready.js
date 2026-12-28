// Makes the browser read the styles before the first frame. Without this, Chrome can miss that pages here change with a transition.
getComputedStyle(document.documentElement).color;

// The parts that come in through mist (fade.js) start hidden. If that file doesn't arrive, the styles show them after three seconds.
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) document.documentElement.classList.add('misty');

// The menu on small screens. It is here, and not in site.js, so that it opens while the rest of the page is still loading.
// The bar isn't on the page yet when this runs, so the whole document listens.
(() => {
  const isOpen = () => document.getElementById('menu')?.getAttribute('aria-expanded') === 'true';
  const open = (state) => {
    const menu = document.getElementById('menu');
    if (!menu) return; // the app's pages have no menu
    menu.setAttribute('aria-expanded', state);
    document.getElementById('nav').classList.toggle('open', state);
  };
  // The list under More closes when a page is picked, or on a click anywhere else.
  const more = () => document.querySelector('.more[open]');
  document.addEventListener('click', ({ target }) => {
    if (more() && !(target.closest('.more') && !target.closest('.more a'))) more().open = false;
    if (target.closest('#menu')) open(!isOpen());
    else if (isOpen() && (!target.closest('.top') || target.closest('#nav a'))) open(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (more()) {
      const { firstElementChild } = more();
      more().open = false;
      return firstElementChild.focus();
    }
    if (!isOpen()) return;
    open(false);
    document.getElementById('menu').focus();
  });
})();

// Shades the back of the top bar once the page scrolls under it. On the home page that is after the curtain, which stays still behind it.
(() => {
  const check = () => {
    const stage = document.querySelector('.stage.live');
    const under = stage ? stage.getBoundingClientRect().bottom < 110 : scrollY > 8;
    document.querySelector('.top')?.classList.toggle('past', under);
  };
  addEventListener('scroll', check, { passive: true });
  addEventListener('resize', check);
  addEventListener('load', check);
})();
