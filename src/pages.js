// Turns docs.md, roadmap.md and changelog.md in content/ into pages. Edit those files and reload to update the site.
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { marked } from 'marked';
import { config, ROOT } from './config.js';

const escape = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// The site has two top bars. The app's holds the checks and the wallet; every other page has the floating one, with a Launch App button.
const TABS = [
  ['/app', 'Wallet'],
  ['/token', 'Token'],
  ['/bitcoin', 'Bitcoin'],
  ['/bulk', 'Bulk'],
  ['/approvals', 'Approvals'],
  ['/send', 'Send'],
  ['/watch', 'Alerts'],
  ['/verify', 'Verify'],
];
// Only what people look for first. Everything else is under More and in the footer.
const NAV = [
  ['/how', 'How it works'],
  ['/scores', 'Project scores'],
  ['/#security', 'Security'],
  ['/docs', 'Docs'],
];
const APP = new Set([...TABS.map(([href]) => href), '/move', '/badge']); // these use the connected wallet, or are tools
export const isApp = (pathname) => APP.has(pathname);
const links = (pages, pathname) => pages.map(([href, label]) => `<a href="${href}"${href === pathname ? ' aria-current="page"' : ''}>${label}</a>`).join('');

// The links in the top bar: plain words.
const words = (pages, pathname) => pages.map(([href, label]) => `<a class="word" href="${href}"${href === pathname ? ' aria-current="page"' : ''}>${label}</a>`).join('');

const FOOTER = {
  Product: [['/app', 'Wallet check'], ['/bitcoin', 'Bitcoin check'], ['/bulk', 'Bulk check'], ['/token', 'Token check'], ['/approvals', 'Approvals'], ['/send', 'Safer send'], ['/watch', 'Key alerts'], ['/move', 'Move to safety'], ['/verify', 'Verify']],
  Learn: [['/how', 'How it works'], ['/docs', 'Docs'], ['/#faq', 'FAQ'], ['/api', 'API'], ['/terminal', 'Terminal'], ['/roadmap', 'Roadmap'], ['/changelog', 'Changelog'], ['/stats', 'Stats'], ['/security', 'Security'], ['/terms', 'Terms']],
  More: [['/scores', 'Project scores'], ['/changes', 'What changed'], ['/chain-exposure', 'Chain exposure'], ['/exposure', 'Exchanges'], ['/badge', 'Badge']],
};
// Every page that has no link of its own in the top bar, taken from the footer's lists so that none can be forgotten.
const MORE = Object.entries(FOOTER).map(([title, pages]) => [title, pages.filter(([href]) => !NAV.some(([shown]) => shown === href))]);
const more = (pathname) => `<details class="more"><summary class="word"${MORE.some(([, pages]) => pages.some(([href]) => href === pathname)) ? ' aria-current="true"' : ''}>More</summary>
      <div class="more-box">${MORE.map(([title, pages]) => `<div><p>${title}</p>${links(pages.map(([href, label]) => [href, href === '/security' ? 'Report a problem' : label]), pathname)}</div>`).join('')}</div></details>`;

export const footerNav = (pathname) => `<div class="foot">
        <div class="foot-about"><a class="foot-name" id="foot-name" href="/">VeilCheck</a>
          <p>Find out how exposed your Robinhood Chain wallet may be to future quantum computers.</p>
          <a class="button go" href="/app">Launch App</a>
          <div class="foot-social"><a class="button foot-x" href="https://github.com/Johan-libert0/veilcheckapp" target="_blank" rel="noopener noreferrer" aria-label="VeilCheck’s code on GitHub"><svg viewBox="0 0 24 24" width="19" height="19" fill="currentColor" aria-hidden="true"><path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg></a></div></div>
        ${Object.entries(FOOTER).map(([title, pages]) => `<nav aria-label="${title}"><h2>${title}</h2><ul>${pages.map((page) => `<li>${links([page], pathname)}</li>`).join('')}</ul></nav>`).join('')}
      </div>`;

export function topBar(pathname) {
  const brand = '<a class="brand" href="/"><img src="/favicon.svg" alt="" width="30" height="30"><span id="name">VeilCheck</span></a>';
  if (!isApp(pathname)) {
    return `<header class="top">
    ${brand}
    <div class="joined"><nav class="pages" id="nav" aria-label="Main">${words(NAV, pathname)}${more(pathname)}</nav>
    <button type="button" class="menu" id="menu" aria-expanded="false" aria-controls="nav" aria-label="Menu"><span class="burger" aria-hidden="true"></span></button>
    <a class="button go" href="/app">Launch App</a></div>
  </header>`;
  }
  return `<header class="top">
    ${brand}
    <div class="joined"><nav class="pages" id="nav" aria-label="Checks">${words(TABS, pathname)}</nav>
    <div class="account" id="account">
      <span id="connect-button"><button type="button" class="go" id="connect" aria-expanded="false" aria-controls="wallet-box"><span id="connect-label">Connect<span class="wide"> wallet</span></span></button></span>
      <div class="wallet-box" id="wallet-box" role="status" hidden></div>
    </div></div>
  </header>`;
}

// The roadmap's entries: a "### Name" line, then one "Label: text" line for each point.
// For, State and Link go beside the name. Every other label is shown with its text.
const FIELD = /^([A-Z][\w ,']{1,40}): +(.+)$/m;
function entry(source) {
  const fields = [...source.matchAll(new RegExp(FIELD, 'gm'))].map(([, label, text]) => ({ label, html: marked.parseInline(text.trim()) }));
  const beside = Object.fromEntries(fields.filter((f) => ['For', 'State', 'Link'].includes(f.label)).map((f) => [f.label, f.html]));
  return { title: /^### (.+)/.exec(source)[1].trim(), beside, points: fields.filter((f) => !(f.label in beside)) };
}

function renderEntries(entries, numbered) {
  if (!entries.length) return '';
  const items = entries.map(
    ({ title, beside, points }, i) => `<li>
      <div class="entry-head"><h3>${numbered ? `<span class="number">${i + 1}.</span> ` : ''}<span>${escape(title)}</span></h3>
        ${beside.For ? `<p>For: ${beside.For}</p>` : ''}${beside.State ? `<p class="state">${beside.State}</p>` : ''}${beside.Link ?? ''}</div>
      <dl class="entry-body">${points.map((f) => `<div><dt>${escape(f.label)}</dt><dd>${f.html}</dd></div>`).join('')}</dl>
    </li>`,
  );
  return numbered ? `<ol class="entries">${items.join('')}</ol>` : `<ul class="entries">${items.join('')}</ul>`;
}

// Splits "key: value" lines between --- marks from the text below them.
export function parse(source) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n([\s\S]*)$/.exec(source);
  if (!match) throw new Error('The file must start with a --- block holding title, description and updated.');
  const meta = Object.fromEntries(
    match[1].split(/\r?\n/).filter(Boolean).map((line) => {
      const i = line.indexOf(':');
      return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
    }),
  );
  const sections = [];
  let intro = '';
  for (const part of match[2].split(/^(?=## )/m)) {
    const heading = /^## (.+)/.exec(part);
    if (!heading) intro += marked.parse(part);
    else {
      const title = heading[1].trim();
      const [text, ...entries] = part.slice(heading[0].length).split(/^(?=### )/m);
      const isList = entries.length > 0 && entries.every((e) => FIELD.test(e));
      sections.push({ title, id: slug(title), html: marked.parse(isList ? text : text + entries.join('')), entries: isList ? entries.map(entry) : [] });
    }
  }
  return { meta, intro, sections };
}

const load = async (name) => parse(await readFile(join(ROOT, 'content', `${name}.md`), 'utf8'));

export async function renderPage(name) {
  const { meta, intro, sections } = await load(name);
  const body = sections
    .map((s) => `<section id="${s.id}"><h2>${escape(s.title)}</h2><div class="prose">${s.html}</div>${renderEntries(s.entries, s.id === 'upcoming-features')}</section>`)
    .join('\n');

  // Docs and Roadmap are long, so they start with links to their sections.
  const contents = ['changelog', 'api', 'security'].includes(name) ? '' : `<nav class="contents" aria-label="On this page">${sections.map((s) => `<a href="#${s.id}">${escape(s.title)}</a>`).join('')}</nav>`;

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escape(meta.title)} | VeilCheck</title>
  <meta name="description" content="${escape(meta.description)}">
  <meta name="theme-color" content="#181817">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="/styles.css">
  <!-- preview -->
</head>
<body>
  <a class="skip" href="#content">Skip to the content</a>
  <!-- top bar -->
  <div class="page">
  <main id="content">
    <div class="head wrap"><h1>${escape(meta.title)}</h1><div class="prose">${intro}<p class="note">Updated ${escape(meta.updated)}</p></div></div>
    <div class="panel"><div class="wrap">
    ${contents}
    <div class="doc-body">${body}</div>
    </div></div>
  </main>
  <footer>
    <div class="wrap">
      <p>VeilCheck works from public records. Treat it as information, not as financial or security advice.</p>
      <!-- pages -->
    </div>
  </footer>
  </div>
  <script type="module" src="/site.js"></script>
</body>
</html>
`;
}
