---
title: Terminal
description: Run VeilCheck in your own terminal with one line.
updated: 28 December 2026
---

VeilCheck also runs in a terminal, on Windows, Mac and Linux. There's no account, and nothing to set up.

## Start it

You need [Node.js](https://nodejs.org) 18 or newer. Then run this:

```
npx https://veilcheck.xyz/veilcheck.tgz
```

The first time, npx asks if it may install it. Type `y`, and a short menu opens. Pick a number, then give it a public address.

On Windows, if PowerShell says that running scripts is disabled, type `npx.cmd` instead of `npx`.

## Go straight to an answer

Put a command and an address after the same line:

```
npx https://veilcheck.xyz/veilcheck.tgz approvals 0x…
```

| Command | What it tells you |
|---|---|
| `wallet 0x…` | Whether the wallet's key has been seen, and its score. A .eth name works too |
| `approvals 0x…` | Who can still spend the wallet's tokens on Robinhood Chain, and how much |
| `send 0x…` | Whether anything is wrong with an address before you pay it |
| `token 0x…` | Who holds power over a token, and whether their key is public |
| `bitcoin bc1…` | Whether the key behind a Bitcoin address has been seen |
| `scores` | Every project on the [scores page](/scores) |

Two options go with them:

- **`--from 0x…`** goes with `send`. Add your own public address, and the one you're paying is compared with those you've sent tokens to before.
- **`--json`** prints the answer as JSON, for your own scripts.

A script can also read how it ended. It ends with 0 when it worked, 1 when it couldn't finish, and 2 when `send` says not to pay the address.

## What it can and can't do

- **It only reads.** It can't connect to a wallet, sign anything or move money. To cancel an approval, open the [Approvals page](/approvals).
- **It never needs a secret.** If you type something that looks like a private key or a seed phrase, it stops and sends nothing. Your terminal may still remember what you typed, so clear its history.
- **It asks this site.** The address you check is sent to veilcheck.xyz, the same as when you use the app, and the [same limits](/docs#limits) apply.
- **You can read it first.** It's [one file](/veilcheck.mjs), with nothing else to install.

Only run it from veilcheck.xyz. A copy from anywhere else isn't ours.
