// Groups of boxes, on every page: three to five are a fan of cards, six or more a turning ring. One or two stay as they are.
import { bounce } from './bounce.js';
import { carousel } from './carousel.js';
import { fade } from './fade.js';
import './count.js';
import './star.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
for (const list of document.querySelectorAll('.rows, .tiles')) {
  const count = list.children.length;
  if (count > 5) calm || carousel(list);
  else if (count > 2) bounce(list);
}
// Once every other script has set its part of the page up
if (document.readyState === 'complete') fade();
else addEventListener('DOMContentLoaded', fade, { once: true });
