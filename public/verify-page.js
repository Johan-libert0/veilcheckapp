import { findRecord, verifyReport } from './vendor/verify.js';

const $ = (id) => document.getElementById(id);
const keyPromise = fetch('/api/key').then((r) => (r.ok ? r.json() : Promise.reject()));
keyPromise.then((k) => ($('key-id').textContent = k.keyId)).catch(() => ($('key-id').textContent = 'unavailable'));

const STATUS = { seen: 'Key seen', unseen: 'Key unseen', contract: 'Smart contract', unknown: 'Unfinished' };
const TOKEN = { seen: 'Controlling key seen', maybe: 'Seen key may have control', unfinished: 'Unfinished', contract: 'Run by a contract', unseen: 'Controlling key unseen', none: 'Control given up', unclear: 'Can’t tell' };
const outOf = (w) => (w.score === null ? '' : `, ${w.score} out of 100`);
const PROBLEM = {
  format: ['This file isn’t a VeilCheck report', 'Select the .json file that the “Signed report” button gave you.'],
  key: ['A different key signed this', 'The key this site uses now isn’t the one that signed this report, so we’re unable to confirm it.'],
  signature: ['This report can’t be trusted', 'One of the signatures doesn’t match. Either the file was altered after we signed it, or it never came from VeilCheck.'],
};

function show(good, title, text, rows = []) {
  const heading = Object.assign(document.createElement('span'), { textContent: title });
  $('o-title').replaceChildren(heading);
  $('o-title').className = good ? 'good' : 'bad';
  $('o-text').textContent = text;
  $('o-details').replaceChildren(
    ...rows.map(([term, value]) => {
      const row = document.createElement('div');
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = term;
      dd.textContent = value;
      row.append(dt, dd);
      return row;
    }),
  );
  $('o-record').hidden = $('save-proof').hidden = true;
  $('outcome').hidden = false;
}

/* ---- The Bitcoin record ---- */
async function ask(path) {
  const res = await fetch(path, { signal: AbortSignal.timeout(25_000) });
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
const RECORD = {
  none: ['None', 'There’s no Bitcoin record for this report. It may be an older one, or the record service may not have answered when it was made. The signatures are still valid.'],
  waiting: ['Waiting', 'This was sent to be recorded on Bitcoin, which normally takes a few hours. Hold on to the file and bring it back here later.'],
  unreachable: ['Couldn’t check', 'The Bitcoin record couldn’t be reached just now. That doesn’t affect the signatures above, which are good. Give it a minute, then try again.'],
  wrong: ['Doesn’t match', 'This file’s Bitcoin record belongs to something other than this report, so you can’t rely on its date. The signatures above are still good.'],
};

let latest = 0;
let complete = null;
async function showRecord(file, signatures) {
  const mine = ++latest;
  const row = (term, value) => {
    const box = document.createElement('div');
    const dd = document.createElement('dd');
    box.append(Object.assign(document.createElement('dt'), { textContent: term }), dd);
    dd.textContent = value;
    $('o-details').append(box);
    return dd;
  };
  row('Signed with', signatures.map((s) => s.replace('-SHA2-128f', '')).join(' and '));
  const value = row('Bitcoin record', 'Looking…');
  const found = await findRecord(file, {
    look: async (calendar, commitment) => (await ask(`/api/record?calendar=${encodeURIComponent(calendar)}&commitment=${commitment}`)).proof,
    block: (height) => ask(`/api/block?height=${height}`),
  });
  if (mine !== latest) return; // another file was chosen meanwhile
  if (found.state === 'confirmed') {
    value.textContent = `Block ${found.height.toLocaleString('en')}, ${new Date(found.time * 1000).toLocaleString()}`;
    $('o-record').textContent = 'That Bitcoin block contains a fingerprint of this report, which shows the report already existed at that time.';
    complete = { ...file, timestamps: found.proofs };
    $('save-proof').hidden = JSON.stringify(found.proofs) === JSON.stringify(file.timestamps);
  } else [value.textContent, $('o-record').textContent] = RECORD[found.state];
  $('o-record').hidden = false;
}

$('save-proof').addEventListener('click', () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(complete, null, 2)], { type: 'application/json' }));
  a.download = 'veilcheck-report-with-proof.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
});

async function check(file) {
  if (!file) return;
  latest++;
  let parsed = null;
  if (file.size < 100_000) {
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      /* handled below as a format problem */
    }
  }
  let key;
  try {
    key = await keyPromise;
  } catch {
    return show(false, 'Our signing key didn’t load', 'Check that you’re online, then reload the page.');
  }
  const { valid, reason, report, signatures } = verifyReport(parsed, key);
  if (!valid) return show(false, ...PROBLEM[reason]);
  describe(report);
  showRecord(parsed, signatures);
}

function describe(report) {
  if (report.type === 'bulk') {
    return show(true, 'This is a genuine report', 'It was signed by VeilCheck and hasn’t been changed since.', [
      ['Checked', new Date(report.checkedAt).toLocaleString()],
      ['Wallets', report.wallets.length],
      ...report.wallets.map((w) => [w.address, `${STATUS[w.status] ?? w.status}${outOf(w)}`]),
    ]);
  }
  if (report.type === 'token') {
    return show(true, 'This is a genuine report', 'It was signed by VeilCheck and hasn’t been changed since. The report looks at future quantum exposure only, so don’t treat it as a safety rating.', [
      ['Token address', report.address],
      ['Checked', new Date(report.checkedAt).toLocaleString()],
      ...report.networks.map((n) => [`${n.symbol || n.token || 'Unnamed token'} on ${n.name}`, TOKEN[n.result] ?? n.result]),
    ]);
  }
  show(true, 'This is a genuine report', 'It was signed by VeilCheck and hasn’t been changed since.', [
    ['Wallet', report.address],
    ['Result', STATUS[report.status] ?? report.status],
    ['Score', report.score === null ? 'None' : `${report.score} out of 100`],
    ['Checked', new Date(report.checkedAt).toLocaleString()],
  ]);
}

$('file').addEventListener('change', (e) => {
  check(e.target.files[0]);
  e.target.value = '';
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') check(e.dataTransfer.files[0]);
  });
}
