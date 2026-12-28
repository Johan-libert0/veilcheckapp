// Makes the code a project needs to show its badge or widget.
const $ = (id) => document.getElementById(id);
const isAddress = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
const apps = fetch('/api/scores').then((r) => r.json()).then((d) => new Set(d.apps.map((a) => a.address.toLowerCase()))).catch(() => new Set());

$('badge-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('submit').disabled) return;
  const address = $('address').value.trim();
  $('form-msg').textContent = '';
  if (!isAddress(address)) {
    $('form-msg').textContent = 'This doesn’t look like a full contract address. It should have 42 characters and start with 0x.';
    $('address').focus();
    return;
  }
  $('submit').disabled = true;
  $('submit-label').textContent = 'Checking…';
  $('made').hidden = true;
  try {
    const picture = `/badge.svg?address=${address}`;
    const res = await fetch(picture, { cache: 'reload', signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error((await res.json()).error);
    const about = /aria-label="([^"]*)"/.exec(await res.text())[1];
    if (about.includes('No token found')) {
      $('form-msg').textContent = 'We found no token at that address on any network we check. Make sure you copied the address of the token itself.';
      return;
    }
    const to = location.origin + ((await apps).has(address.toLowerCase()) ? '/scores#apps-title' : `/token/${address.toLowerCase()}`);
    const src = location.origin + picture;
    $('preview').src = picture;
    $('preview').alt = new DOMParser().parseFromString(about, 'text/html').body.textContent;
    $('html').value = `<a href="${to}"><img src="${src}" width="300" height="72" alt="VeilCheck key check"></a>`;
    $('markdown').value = `[![VeilCheck key check](${src})](${to})`;
    const widget = `/widget/${address.toLowerCase()}`;
    $('widget').src = widget;
    $('frame').value = `<iframe src="${location.origin}${widget}" title="VeilCheck key check" width="340" height="206" loading="lazy" style="border:0;max-width:100%"></iframe>`;
    $('made-note').textContent = about.includes('Not checked yet') ? 'The first check is still running. Both will show the result once it’s done.' : 'This is how they look now. Copy the code for the one you want.';
    $('made').hidden = false;
    $('made').focus({ preventScroll: true });
    $('made').scrollIntoView({ block: 'nearest' });
  } catch {
    $('form-msg').textContent = 'The badge couldn’t be made. Give it a moment, then try again.';
  } finally {
    $('submit').disabled = false;
    $('submit-label').textContent = 'Make badge';
  }
});

for (const button of document.querySelectorAll('[data-copy-from]')) button.addEventListener('click', async () => {
  const box = $(button.dataset.copyFrom);
  try {
    await navigator.clipboard.writeText(box.value);
    button.textContent = 'Copied';
  } catch {
    box.focus();
    box.select();
    button.textContent = 'Press Ctrl+C';
  }
  setTimeout(() => (button.textContent = 'Copy'), 2000);
});

// Sent here from a project's row: /badge#0x…
function open() {
  const address = location.hash.slice(1);
  if (!isAddress(address) || $('submit').disabled) return;
  $('address').value = address;
  $('badge-form').requestSubmit();
}
addEventListener('hashchange', open);
open();
