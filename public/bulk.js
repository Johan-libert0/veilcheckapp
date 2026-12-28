// The bulk check: many wallets, one signed report.
import { isName, toAddress, whyNot } from './names.js';
import { reportNote } from './report-note.js';
const $ = (id) => document.getElementById(id);
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const STATUS = { seen: 'Key seen', unseen: 'Key unseen', contract: 'Smart contract', unknown: 'Unfinished' };
class Refused extends Error {}
let report = null;

function cell(tag, text, className = '') {
  const el = document.createElement(tag);
  el.textContent = text;
  el.className = className;
  return el;
}

function row({ address, status, score }) {
  const tr = document.createElement('tr');
  const name = cell('th', short(address), 'addr');
  name.scope = 'row';
  name.title = address;
  tr.append(name, cell('td', STATUS[status], status === 'seen' ? 'is-seen' : ''), cell('td', score ?? '–'));
  return tr;
}

// Reads the answer a line at a time: one line per wallet, then the signed report.
async function run(addresses) {
  const res = await fetch('/api/bulk', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ addresses }),
  });
  if (!res.ok) throw new Refused((await res.json()).error);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const rows = [];
  let buffer = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) throw new Error('The check stopped early.');
    buffer += value;
    const lines = buffer.split('\n');
    buffer = lines.pop();
    for (const data of lines.map((l) => JSON.parse(l))) {
      if (data.error) throw new Refused(data.error);
      if (data.report) return data;
      rows[data.index] = row(data);
      $('bulk-rows').replaceChildren(...rows.filter(Boolean)); // in the order they were pasted
      $('bulk-results').hidden = false;
      $('bulk-progress').textContent = `${rows.filter(Boolean).length} out of ${data.total} wallets checked`;
    }
  }
}

$('bulk-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('bulk-submit').disabled) return;
  $('bulk-msg').textContent = '';
  let addresses = $('bulk-addresses').value.trim();
  if (!addresses) {
    $('bulk-msg').textContent = 'Enter at least one wallet address.';
    $('bulk-addresses').focus();
    return;
  }
  if (addresses.split(/[\s,;]+/).some(isName)) {
    $('bulk-submit').disabled = true;
    $('bulk-progress').textContent = 'Looking up names…';
    try {
      const found = [];
      for (const part of addresses.split(/[\s,;]+/).slice(0, 40)) found.push(await toAddress(part));
      $('bulk-addresses').value = addresses = found.join('\n');
    } catch (err) {
      $('bulk-progress').textContent = '';
      $('bulk-msg').textContent = whyNot(err);
      return;
    } finally {
      $('bulk-submit').disabled = false;
    }
  }
  report = null;
  $('bulk-results').hidden = $('bulk-download').hidden = true;
  $('bulk-rows').replaceChildren();
  $('bulk-progress').textContent = 'Checking…';
  $('bulk-submit').disabled = true;
  $('bulk-label').textContent = 'Checking…';
  try {
    const { report: signed, unfinished } = await run(addresses);
    report = signed;
    $('bulk-download').hidden = false;
    $('bulk-progress').textContent = unfinished
      ? `A network didn’t answer, so ${unfinished} couldn’t be finished. Today’s check hasn’t been used up, and you can try again.`
      : 'Finished. Save the report before leaving this page.';
  } catch (err) {
    $('bulk-progress').textContent = '';
    $('bulk-msg').textContent = err instanceof Refused ? err.message : 'We lost the connection before the check was finished. Give it a moment, then try again.';
  } finally {
    $('bulk-submit').disabled = false;
    $('bulk-label').textContent = 'Check wallets';
  }
});

$('bulk-download').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }));
  a.download = `veilcheck-bulk-report-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  reportNote($('bulk-progress'), report);
});
