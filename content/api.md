---
title: API
description: Use VeilCheck's wallet checks, Bitcoin checks, token checks and project scores in your own app.
updated: 26 December 2026
---

Your app can ask VeilCheck the same questions as this site, for free. There's no account, and you don't need a key. Every answer is JSON, and any website is allowed to read it.

## Check a wallet

```
GET https://veilcheck.xyz/api/v1/wallet?address=0x…
```

You can use a .eth name as the address too. The answer holds the address it leads to.

| Field | What it holds |
|---|---|
| `status` | `seen`, `unseen`, `contract` or `unfinished` |
| `score` | 5 to 100, or `null` when there's nothing to score. Lower is better |
| `keySeenOn` | The networks where we saw the key: `robinhood`, `ethereum`, `base`, `arbitrum`, `unichain`, `linea` |
| `notAnswered` | Networks that didn't answer |
| `complete` | `false` if a network, balance or price is missing |
| `approximateUsd` | The value we counted, in US dollars |
| `checkedAt` | When the check was made |
| `page` | The same check on this site |

## Check a Bitcoin address

```
GET https://veilcheck.xyz/api/v1/bitcoin?address=bc1…
```

| Field | What it holds |
|---|---|
| `type` | `legacy`, `segwit`, `script` or `taproot` |
| `status` | `seen`, `unseen` or `unfinished` |
| `score` | 5 to 100, or `null` when the check isn't finished. Lower is better |
| `keySeenAt` | Other addresses made from the same key that have spent |
| `complete` | `false` if a record or the price is missing |
| `approximateUsd` | The value of the bitcoin at this address, in US dollars |
| `checkedAt`, `page` | The same as for a wallet |

## Check a token

```
GET https://veilcheck.xyz/api/v1/token?address=0x…
```

`found` is `token`, `contract`, `nothing` or `unfinished`. For a token, `networks` has one entry for each network it's on, the most exposed first.

| Field | What it holds |
|---|---|
| `status` | `seen`, `maybe`, `unseen`, `contract`, `none`, `unclear` or `unfinished`. The [Docs](/docs#token-quantum-check) explain each result |
| `score` | 5 to 100, or `null` when there isn't enough on record |
| `control` | Who holds power over the token, which powers, and the state of each key |
| `codeCanChange` | Whether the code can be replaced |
| `mayHaveMoreControl` | `true` when someone else may have control that we couldn't read |

## Project scores

```
GET https://veilcheck.xyz/api/v1/scores
```

This returns every token and app on the [scores page](/scores), with its `type`, `status`, `score` and `checkedAt`. We refresh it every six hours.

## Changes

```
GET https://veilcheck.xyz/api/v1/changes
```

This returns the latest 50 entries from the [changes page](/changes), newest first. The same list is a feed at `https://veilcheck.xyz/changes.xml`.

| Field | What it holds |
|---|---|
| `id` | A number that goes up with each change |
| `kind` | `control`, `key`, `given-up`, `score`, `new` or `wallet` |
| `address` | The project or wallet it's about |
| `title`, `text` | The change in words |
| `at` | When we noticed it, which can be hours after it happened |
| `page` | Where to see it on this site |

## The badge and widget

```
https://veilcheck.xyz/badge.svg?address=0x…
https://veilcheck.xyz/widget/0x…
```

The badge is an SVG picture, 300 by 72. The widget is a small page to show in an iframe, 340 by 206. The [badge page](/badge) writes the code for both.

## Limits

- **Wallets and Bitcoin addresses:** 20 checks a minute from one internet address.
- **Tokens:** 10 checks a minute from one internet address.
- **Too many:** you'll get status 429 and an `error` message. Wait a minute, then carry on.
- **No answer:** status 502 or 503 means the networks are down or we're busy. Please don't treat that as "unseen".

The site shares these limits.

<!-- before launch -->
Higher limits are a [planned holder perk](/rewards). They aren't live yet.
<!-- end -->
<!-- after launch -->
**Higher limits for holders:** make a key on the [Holders Rewards page](/rewards) and send it with each request. It allows {{apiPerMinute}} wallet or Bitcoin checks a minute, and half as many token checks.

```
Authorization: Bearer vc_…
```

- **Keep it private.** Use it from your own server, never in a web page. A new key replaces the old one.
- **It lasts 90 days,** for as long as the wallet holds {{minimum}} worth of {{symbol}} or more.
- **Status 401** means the key is wrong, replaced or too old. **Status 403** means the wallet no longer holds enough.
<!-- end -->

## Please be fair to your users

- **Don't call it a safety rating.** It looks at one future risk, not scams or code faults.
- **Show the date.** A key that's unseen now can be seen a minute later.
- **Say where it came from.** A link to VeilCheck lets people check for themselves.
- **No promises.** The service can be slow or offline at times. If we have to change a field, we'll make a new version and leave this one as it is.
