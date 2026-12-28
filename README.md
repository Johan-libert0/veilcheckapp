# VeilCheck

Checks whether a wallet's public key has been revealed on Robinhood Chain, Ethereum, Base, Arbitrum, Unichain or Linea, and scores its future exposure to quantum computers.

## Run it

Needs Node.js 22.13 or newer.

```
npm install
npm start
```

Open http://localhost:3000. The terminal shows which features are on.

## Turn on AI

Copy `.env.example` to `.env`, fill in the values, then restart.

- **AI explanations:** set `ANTHROPIC_API_KEY`. `AI_DAILY_USD` limits spending per day.

## Put it online

Use a host that runs Node.js or Docker and gives you a **persistent disk**. A `Dockerfile` is included.

1. Mount the disk at `/data` (or set `DATA_DIR`). It holds the daily counts, AI spending record and signing key.
2. Set `NODE_ENV=production`. The site then uses https://veilcheck.xyz as its address; set `SITE_URL` to use another one.
3. Set `TRUST_PROXY=1` if the host puts one proxy in front of your app, as most do. Without it, all visitors share one rate limit. Don't set it when there is no proxy, or visitors can dodge the limit.
4. Without Docker, also set `HOST=0.0.0.0`.
5. Point the health check at `/healthz`.

**On Render:** choose New, then Blueprint, and pick this repository. `render.yaml` fills in the settings. The free plan has no persistent disk, so the Exposure Index count, the stats and people's key alerts are lost whenever it restarts, unless you set up the outside backup. Alerts come back when each person opens `/watch` again. Use it for testing only.

The server must stay running for the daily counts to work. Hosts that put free apps to sleep will pause them.

**Back up `data/signing.key` and keep it private.** If it is lost, old reports can no longer be verified. If it leaks, someone else can sign reports as you.

## Before the token launches

Run `npm run launch-check`. It lists what isn't settled yet: storage, the signing key, and every detail on the token proof page. Add a contract address to see how our own check rates it, first with a test copy:

```
npm run launch-check -- 0x…
```

The best result, a score of 5, needs a contract with an `owner()` function whose ownership has been given up, whose code can't be replaced and where nobody can create more tokens. Without an `owner()` function the result is "Can't tell".

**Permanent storage on Render** is a paid plan. `render.yaml` says which lines to change. The outside backup below is the free way.

## Free outside backup

For a host that erases its files on every restart. Off until it's set up.

1. Make a free Redis database at https://upstash.com and open its REST API details.
2. At your host, set `VEILCHECK_BACKUP_URL` to its address and `VEILCHECK_BACKUP_TOKEN` to its token (not the read-only one). `SIGNING_SEED` must be set as well.
3. Restart. The log should say `Backup: on`.

The database is encrypted, then sent every ten minutes when something changed, and once more when the server stops. After a restart it's put back before the site opens. A crash can lose the last ten minutes, and so can a new deploy.

If the last copy can't be read, the log says `Backup: OFF` and nothing is sent until the next restart, so a good copy is never replaced by an empty one. Changing `SIGNING_SEED` has the same effect: the old copy can't be opened any more. To start again, empty the Redis database.

## Telegram bot and posts

Both are off until their keys are set. `.env.example` lists the settings.

- **Bot:** make a new bot with @BotFather and set `VEILCHECK_BOT_TOKEN`. Run it in one place only, because Telegram gives each message to a single server.
- **Channel:** set `VEILCHECK_CHANNEL`, and make the bot an admin there.
- **X:** set the four `VEILCHECK_X_` keys. New changes are then posted by themselves, at most three every five minutes and never more than a day late.

## Holder perks

Key alerts, API keys, bulk checks and voting for holders are built, and stay off until the token's details are filled in.

**To try them:** run `npm run rehearsal` and open http://localhost:3001/rewards. It uses a pretend token, so you can sign in with your own wallet and try it.

**To switch them on:**

1. The live site already uses the official token, whose address is in `src/config.js`. On your own computer, set `HOLDER_TOKEN` in `.env`. The rest is already decided: a minimum of 0.015 ETH worth, 15 bulk checks a day, votes counted by tokens. `.env.example` shows how to change them.
2. Restart the server. It should say `Holder perks: LIVE`. If something is missing or wrong, it says what, and the perks stay off.
3. Open `/rewards`, compare the contract address with the real one, and sign in with a wallet that holds enough and one that doesn't.

The website's wording, the Docs and the Roadmap change by themselves. From then on, bulk checks are for holders only.

Fill in `content/token-proof.json` too, so that `/proof` shows the supply, your wallets, unlock dates and the liquidity lock. Leave anything that isn't settled as `null`: the page then says "Not set yet". Every value is text in quotes. A wallet's `address` must be a full 0x address, and the lock's `link` must start with https.

The first vote is already written, and opens by itself when perks go live. It uses `"opens": "launch"` with `"days": 14` in place of the two dates. Without a persistent disk or the outside backup, a restart erases its votes and opens it again, so set up one of them first.

Add a question to `content/votes.json` whenever you want one. No restart is needed.

**A vote** looks like this. Times are in UTC. Once a vote opens, its wording and dates are locked. Separate two votes with a comma.

```json
[
  {
    "id": "next-network",
    "question": "Which network should VeilCheck add next?",
    "details": "Optional: one or two sentences that help people choose.",
    "options": ["First choice", "Second choice"],
    "opens": "2027-01-10T12:00Z",
    "closes": "2027-01-17T12:00Z"
  }
]
```

## Put the terminal version on npm

The terminal version already runs with `npx https://veilcheck.xyz/veilcheck.tgz`. Publishing it makes that `npx veilcheck`, and stops anyone else from taking the name.

1. **Make the account.** Go to https://www.npmjs.com/signup and choose a username, an email address and a new password. npm shows the email address to everyone who downloads the package, so use one made for VeilCheck, not a personal one.
2. **Confirm the email.** npm won't let you publish until you do.
3. **Turn on two-factor authentication.** It's in your account settings on npm, and publishing needs it. Keep the recovery codes somewhere safe and offline. Logging in with one stops you from publishing for 72 hours.
4. **Log in.** In a terminal, run `npm login` and finish in the browser page it opens.
5. **Publish.** Go into the `cli` folder and run `npm publish`. Approve it when npm asks.
6. **Check it.** From another folder, run `npx veilcheck --help`.

In PowerShell, use `npm.cmd` and `npx.cmd` if it says that running scripts is disabled.

**Don't write `npx veilcheck` on the site or on X before step 6 works.** Until then the name belongs to nobody, and whoever takes it decides what that line runs.

**To publish a change,** raise the `version` in `cli/package.json`, then do step 5 again. npm never accepts the same version twice.

## Update the Docs, Roadmap or Changelog

Edit `content/docs.md`, `content/roadmap.md` or `content/changelog.md`, change the `updated` date, save, and reload the page. Text between `<!-- before launch -->` and `<!-- end -->` disappears once holder perks are on, and `<!-- after launch -->` text replaces it. Each `##` line starts a new section.

In the roadmap, each `###` line starts an entry, with one `Label: text` line for each point. `For`, `State` and `Link` appear beside the name. Move an entry to "Live features" only when everything under its "Live when" line is true.

Add to the changelog each time something visitors can see goes live, under a `## ` line with that day's date, newest first.

## Where things are

| File | Job |
|---|---|
| `server.js` | Web server, limits and routes |
| `src/checker.js` | Reads the networks, works out the score |
| `src/signer.js`, `src/sign-worker.js`, `src/verify.js` | Signed reports (ML-DSA-65 and SLH-DSA). Run `npm run build` after changing `verify.js` |
| `src/anchor.js` | Records report fingerprints on Bitcoin through OpenTimestamps |
| `src/explain.js` | AI explanations and the daily spending limit |
| `src/tokencheck.js` | The Token Quantum Check: finds who controls a token |
| `src/activity.js` | Finds when a wallet was active on Robinhood Chain and reads those parts of its history |
| `src/approvals.js` | Who can still spend a wallet's tokens |
| `src/send-check.js` | What to know about an address before sending to it |
| `src/calls.js` | Asks many contracts a question each in one request |
| `src/bitcoin.js` | The Bitcoin check: reads addresses and whether they have spent |
| `src/watch.js`, `src/push.js` | Key alerts: looking every half hour, and sending browser notifications |
| `src/api-keys.js` | API keys for holders |
| `src/cli.js`, `cli/` | The terminal version, and the archive npx downloads |
| `src/proof.js`, `content/token-proof.json` | The token proof page, and the details we publish on it |
| `src/exposure.js` | The Quantum Exposure Index: one count a day |
| `src/exposure-wallets.json` | The exchange wallets it counts. If you change the list, change its `listed` date too, so old and new counts aren't compared |
| `src/large-wallets.json` | The large wallets that Robinhood Chain Exposure counts, using the same code. Change its `listed` date if you change the list |
| `src/project-scores.js`, `src/project-scores.json` | Project scores: which tokens and apps, and checking them every six hours |
| `src/token-score.js` | The points behind a project score. Keep the table in `content/docs.md` the same |
| `src/changes.js` | Notices when control, a key or a score changes, and words it for `/changes`, the feed and posts |
| `src/discover.js` | Adds new Robinhood Chain tokens to the project scores once a day |
| `src/names.js` | Looks up .eth names |
| `src/cards.js`, `src/fonts/` | Draws the pictures for shared links to a token, a result or a daily count |
| `src/telegram.js`, `src/post.js` | The Telegram bot, and posting changes to X and Telegram |
| `src/launch-check.js` | Lists what is left to do before the token launches |
| `src/badge.js`, `src/widget.js`, `public/widget.css` | The badge and the larger widget that projects show on their own sites |
| `src/backup.js` | Keeps an encrypted copy of the database outside this server |
| `src/token.js`, `src/signin.js`, `src/votes.js` | Holder perks: reading balances, signing in, voting |
| `src/stage.js` | Switches the wording when holder perks go on |
| `content/votes.json` | The questions holders vote on |
| `src/db.js` | SQLite database |
| `public/` | The website |
| `content/` | The text of the Docs and Roadmap pages |
| `src/pages.js` | Builds those pages, and the links in the top bar and the footer |
| `public/index.html`, `public/landing.js`, `public/veil.js`, `public/curtain.js` | The landing page: its scenes, the key, and the linen curtain that lifts off it |
| `public/reveal.js`, `public/control-map.js`, `public/trend.js` | The curtain on a result, the map of who controls a token, and scores over time |
| `public/404.html` | The page for a wrong link |
| `public/app.html`, `public/app.js` | The app's wallet check, at `/app` |

`npm test` runs the tests. Run `npm run build` after changing `src/verify.js`, then restart.
