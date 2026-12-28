// The stats page: totals only, straight from our server's counters.
const $ = (id) => document.getElementById(id);
const day = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

function row(name, about, n) {
  const tr = document.createElement('tr');
  const th = Object.assign(document.createElement('th'), { scope: 'row', textContent: name });
  th.append(Object.assign(document.createElement('span'), { textContent: about }));
  tr.append(th, Object.assign(document.createElement('td'), { textContent: n.toLocaleString('en-US'), className: 'points-cell' }));
  return tr;
}
const since = (c) => (c ? `Since ${day(c.since)}` : 'None so far');

async function load() {
  try {
    const res = await fetch('/api/stats', { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error();
    const s = await res.json();
    $('numbers').tBodies[0].replaceChildren(
      row('Checks finished', `Wallets, tokens and Bitcoin addresses. Since ${day(s.checks.since)}`, s.checks.total),
      row('Reports signed', since(s.reports), s.reports?.total ?? 0),
      row('API requests', since(s.api), s.api?.total ?? 0),
      row('Tokens showing our badge', 'On other websites, in the last 30 days', s.badges),
      row('Browsers with alerts on', 'Right now', s.alerts),
      row('Projects scored', 'Right now', s.projects),
    );
    $('numbers').hidden = false;
    $('summary').textContent = 'Counted by our own server, up to this moment.';
  } catch {
    $('summary').textContent = 'The numbers didn’t load. We’ll try again in a moment…';
    setTimeout(load, 10_000);
  }
}
load();
