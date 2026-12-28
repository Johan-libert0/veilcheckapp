// On every page: the token's copy button, and the small loader shown during a check.
const $ = (id) => document.getElementById(id);

/* ---- The token's contract address copies itself when pressed ---- */
for (const ca of document.querySelectorAll('[data-copy]')) {
  const say = ca.querySelector('.say');
  let timer;
  ca.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(ca.dataset.copy);
      say.textContent = 'Copied';
    } catch {
      location.href = '/rewards'; // copying is blocked, so show the full address instead
    }
    clearTimeout(timer);
    timer = setTimeout(() => (say.textContent = 'Copy'), 2000);
  });
}

/* ---- The loader: always the real state of the request, with the real time it took ---- */
const loader = $('loader');
if (loader) {
  const WORDS = { working: 'Checking', done: 'Done in', error: 'Failed after' };
  const dots = document.createElement('span');
  dots.className = 'dots';
  dots.append(...Array.from({ length: 9 }, () => document.createElement('i')));
  const [word, time, spoken] = ['span', 'span', 'span'].map((tag) => document.createElement(tag));
  time.className = 'time';
  spoken.className = 'sr';
  spoken.setAttribute('role', 'status');
  for (const part of [dots, word, time]) part.setAttribute('aria-hidden', 'true');
  let started = 0;
  let timer;
  const seconds = () => ((performance.now() - started) / 1000).toFixed(1);
  // app.js and token.js run the check, and report each change of state here.
  document.addEventListener('lookup', ({ detail: state }) => {
    if (!loader.childElementCount) loader.append(dots, word, time, spoken);
    clearInterval(timer);
    if (state === 'working') {
      started = performance.now();
      timer = setInterval(() => (time.textContent = `${seconds()}s`), 100);
    }
    loader.dataset.state = state;
    word.textContent = WORDS[state];
    time.textContent = `${seconds()}s`;
    spoken.textContent = state === 'working' ? 'Checking, in progress' : `${WORDS[state]} ${seconds()} seconds`;
  });
}
