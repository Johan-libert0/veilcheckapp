// The changes page: what our regular checks noticed, newest first. Other pages use `changeList` for a single project.
export function changeList(changes, tag = 'h3') {
  return changes.map((c) => {
    const li = document.createElement('li');
    const at = document.createElement('time');
    at.dateTime = c.at;
    at.textContent = new Date(c.at).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const title = document.createElement(tag);
    const link = Object.assign(document.createElement('a'), { href: c.page, textContent: c.title });
    title.append(link);
    const text = Object.assign(document.createElement('p'), { textContent: c.text });
    li.dataset.kind = c.kind;
    li.append(at, title, text);
    return li;
  });
}

const list = document.getElementById('changes');
if (list) {
  const $ = (id) => document.getElementById(id);
  let last;
  const load = async () => {
    $('older').disabled = true;
    try {
      const res = await fetch(`/api/changes${last ? `?before=${last}` : ''}`, { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error();
      const { changes } = await res.json();
      list.append(...changeList(changes));
      last = changes.at(-1)?.id ?? last;
      $('older').hidden = changes.length < 30;
      $('state').hidden = Boolean(last);
      $('state').textContent = 'Nothing has changed since we started keeping this list. New changes will show up here on their own.';
    } catch {
      $('state').hidden = false;
      $('state').textContent = 'The list didn’t load. We’ll try again in a moment…';
      setTimeout(load, 10_000);
    }
    $('older').disabled = false;
  };
  $('older').addEventListener('click', load);
  load();
}
