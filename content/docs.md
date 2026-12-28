---
title: Docs
description: How VeilCheck reads wallets, calculates scores and signs reports.
updated: 28 December 2026
---

This page explains how VeilCheck works, along with what it can and can't tell you. We made it for people who use Robinhood Chain, and it reads Ethereum, Base, Arbitrum, Unichain and Linea as well. It isn't run or endorsed by Robinhood.

## Getting started

1. Copy the public address of your wallet. It has 42 characters, beginning with `0x`. A .eth name works too, if it's made of plain letters, numbers and dashes.
2. Open the [wallet check](/app), paste it in and press **Check wallet**.
3. You'll see your result, your score and what you can do next.

To have your address filled in for you, press **Connect wallet** at the top of the app. This is optional, and your public address is all it shares. You're never asked to sign a message or send a transaction when you connect. <!-- before launch -->No check needs a signature. [Cancelling an approval](#approvals) and [sending](#safer-send) are transactions, and you approve each one in your own wallet. The [holder perks](#holder-access) we're planning would.<!-- end --><!-- after launch -->A signature is only needed for [holder perks](#holder-access).<!-- end -->

We will never ask for your seed phrase or private key. Any site or message that does so in VeilCheck's name is a scam.

## What "seen" means

Think of your address as a scrambled fingerprint of your public key. That fingerprint is all the blockchain shows until you send something.

When you make your first transaction, the public key itself is revealed, and there's no way to hide it again. One day, a large and reliable quantum computer might take a public key and work out the private key in control of your money. No machine known to the public is able to do that today, and when one will be is anyone's guess.

| Result | Meaning |
|---|---|
| **Key seen** | This wallet has signed on one or more of the networks we check. |
| **Key unseen** | None of those networks showed us a sighting. |
| **Smart contract** | There's code at this address, and it has no key of its own. |
| **Unfinished** | One of the networks didn't answer, and we'd rather not guess. |

## Networks and tokens

| Network | Tokens counted |
|---|---|
| Robinhood Chain | ETH, USDG, USDe, WETH, cbBTC |
| Ethereum | ETH, USDC, USDT, DAI, WETH, WBTC |
| Base | ETH, USDC, WETH, cbBTC |
| Arbitrum | ETH, USDC, USDT, WETH, WBTC |
| Unichain | ETH, USDC, WETH |
| Linea | ETH, USDC, WETH |

One key controls the same address on all six, which is why a sighting on any of them counts for the rest. We get ETH and Bitcoin prices from Chainlink. Each stablecoin counts as $1, while Bitcoin tokens are valued at the Bitcoin price.

## The score

| What we find | Points |
|---|---|
| Key seen on at least one network | 60 |
| At least $1 behind a seen key | +10 |
| At least $250 | +20 |
| At least $2,500 | +30 |
| At least $25,000 | +40 |
| Key not seen in any place we checked | 5 altogether |

Because we count only the highest value step that applies, no wallet can score more than 100. Future quantum exposure is the one thing this score measures. Scams, risky approvals and stolen seed phrases aren't part of it, and they're bigger dangers today.

## Bitcoin check

The [Bitcoin check](/bitcoin) looks at one Bitcoin address. Its key is seen once the address has spent something, or straight away for Taproot addresses, which contain the key itself.

| Address | When its key is revealed |
|---|---|
| **Starts with 1, or a short bc1q** | The first time it spends. We also look at the other common addresses made from the same key. |
| **Starts with 3, or a long bc1q** | The first time it spends, which reveals its rules and normally the keys inside them. |
| **Starts with bc1p (Taproot)** | From the start, because the key is part of the address. |

The score uses the same points as a wallet. Only the bitcoin at the address you enter is counted. We can't see keys revealed through signed messages, a shared xpub or other coins. Signed reports don't cover Bitcoin addresses yet.

## Key alerts

[Key alerts](/watch) tell you when a watched key is seen for the first time, or when who controls a token changes. Anyone can watch one address.<!-- before launch --> Watching up to 25 is a planned holder perk.<!-- end --><!-- after launch --> Holders can watch {{watchHolder}} after [signing in](/rewards).<!-- end -->

Your list stays in your browser, and is checked each time you open the page. If you turn on alerts, our server also looks about every half hour and sends your browser a notification. Alerts can be late or lost, so open the page now and then as well.

## Token Quantum Check

There's one question behind the [token check](/token): might a quantum computer seize control of this token one day? Enter the token's contract address, and VeilCheck searches for it on the same six networks.

Most tokens keep standard records of who is in control, and those are what it reads. They cover the owner, anyone who can create tokens, pause transfers or block wallets, and anyone who can replace the code. Where possible, it traces each of them back to a wallet and looks at whether that wallet's key has been seen.

| Result | Meaning |
|---|---|
| **Controlling key seen** | One or more keys with power over the token are already public. |
| **Seen key may have control** | There's a seen key behind another contract, but we can't tell exactly which actions it's allowed to take. |
| **Controlling key unseen** | We know who is in control, and haven't seen their key. |
| **Run by a contract** | The trail stops at a contract that we couldn't trace back to a wallet. |
| **Control given up** | The owner is an address that nobody has a key for, and we found no one else in control. |
| **Can't tell** | There's no complete, standard record of who controls the token. |
| **Unfinished** | One of the networks didn't answer, and we'd rather not guess. |

With a shared wallet, several people have to sign. It counts as exposed when we've seen the keys of enough signers to approve something.

Don't treat this as a safety rating. Scams, hidden fees and whether you should buy a token are outside what it checks. Some tokens also follow rules we don't recognise, which means a good result is no guarantee. Token names are easy to copy, so match the address against the project's official one every time.

## Project scores

Every six hours, the [scores page](/scores) puts popular Robinhood Chain tokens and apps through the token check, then turns each result into a number. Lower is better.

| What we find | Points |
|---|---|
| Control given up | 5 altogether |
| Controlling key not seen | 10 altogether |
| A seen key may have control | 40 altogether |
| Controlling key seen | 60 |
| That key can change the code | +15 |
| It can create tokens | +10 |
| It's the owner or an admin | +10 |
| It can pause transfers, block wallets or set fees | +5 |

When control ends at a contract, or isn't fully on record, there's no score. Each power counts once, so nothing can score more than 100. The name of a power doesn't tell us how strong it is: one project's owner can replace everything, while another's can only set a fee.

**Tokens:** a selection of Robinhood Chain tokens that had 1,000 holders or more, at least $500,000 in trading pools, and at least $10,000 traded in a day on 25 December 2026. We got the figures from GeckoTerminal. Not every token that passed is on the page.

**Apps:** lending apps and exchanges with at least $1 million on Robinhood Chain on the same day, from DefiLlama. We check the main contract named in DefiLlama's public code. An app can have other contracts that we don't check. Some apps, including Lighter, Arcus, Fables and Longbow, aren't included because we couldn't confirm their main contract.

**New tokens:** once a day, we look at the Robinhood Chain pools traded most and add tokens that pass the same rule. They show the date they were added. We leave out a token when its symbol is already on the page, because it's most likely a copy, and we may leave out others.

**Trend:** we keep one score a day. The line and the weekly change appear once there are scores from two days.

No one paid for a place, and we don't recommend a project by listing it. When a check can't be finished, you'll see the last one that was, along with its date.

## What changed

The [changes page](/changes) lists what our regular checks noticed: control that moved, a controlling key seen for the first time, control that was given up, a new score, or a large wallet from our daily counts whose key was first seen. You can follow it as a [feed](/changes.xml) or through the [API](/api#changes).

We only compare two complete answers. If a network didn't answer in full, we wait, so a gap is never reported as a change. A change can take six hours to show up, or a day for a large wallet.

## Badge

Any token can show its latest result with [the badge](/badge), or with a larger widget that adds the score and how it has changed. Both come from our server, so a project can't edit them. Pressing either opens the full check. We look again about every six hours while people are viewing it.

They show a result, not approval. If you see one, press it and make sure it opens this site.

## Moving savings

[Move to safety](/move) is a guide for moving long-term savings to an address whose key hasn't been seen. It checks your old address and your new one, then whether a small test arrived while the new key stayed hidden. You send everything from your own wallet, and VeilCheck can't move money.

A new address only helps for as long as it stays quiet. The first time it sends or signs, its key is revealed as well.

## API

Other apps can use the wallet check, the Bitcoin check, the token check and the project scores for free. The [API page](/api) lists the addresses, fields and limits.

## Terminal

The same checks run in a terminal with one line. The [terminal guide](/terminal) has the commands.

## Approvals

To trade or lend a token, you first give an app permission to move it. That permission is called an approval, and it stays open until you cancel it or it's used up. The [approvals page](/approvals) lists the ones still open on Robinhood Chain.

**How we find them:** we work out when your wallet was active, then search those parts of its history for approvals. Then we ask each contract what still stands today, so anything already cancelled is left out. We cover tokens, single NFTs, whole collections and Permit2, a shared contract that many exchanges use.

**Cancelling:** press **Cancel access** and your own wallet shows you a transaction that sets the permission to zero. It costs a small network fee in ETH and moves none of your tokens. Afterwards we ask the contract again, and only call it cancelled if the contract agrees.

**What we can miss:**

- Permissions given with a signed message that somebody else sent in, unless your wallet also sent something around the same time.
- The older part of a very busy wallet's history. The page tells you how far back it read.
- Every network other than Robinhood Chain.

## Safer send

The [send page](/send) looks at an address before you send to it on Robinhood Chain.

| What we find | What happens |
|---|---|
| **A typing mistake** | Capital and small letters in an address work as a check. If they don't match, we stop you. |
| **A token's own contract, or an address nobody can use** | Money sent there is normally gone, so we stop you. |
| **A lookalike** | It starts and ends like your own address, or one you've sent tokens to, but the middle differs. We stop you. |
| **Another contract** | It may be an exchange, an app or a shared wallet. We warn you. |
| **Never used** | It has no activity or ETH on the six networks we read. We warn you. |
| **Your own key is unseen** | Sending would put it on record for good. We warn you. |

With a wallet connected, you can then send ETH or a token we know by its address. Your own wallet shows you the transfer, and nothing moves until you agree. We don't know who owns an address and don't keep a list of scammers, so a clean result isn't a promise. Your past sends of plain ETH aren't part of the lookalike check.

## Bulk checks

The [bulk check](/bulk) takes up to 20 addresses, one on each line. You'll see each result as soon as that wallet is done, and can then save a single signed report covering all of them.

<!-- before launch -->
Anyone can run one bulk check a day, with a new day starting at midnight UTC. If some wallets couldn't be finished, that check isn't counted. Running more of them each day is a [planned holder perk](/roadmap#upcoming-features). Checking one wallet at a time will remain free.

We apply the limit to each internet connection, which means people using the same one share a single daily check.
<!-- end -->
<!-- after launch -->
Only VeilCheck holders can run bulk checks, after [signing in](/rewards). Every wallet gets {{bulkPerDay}} a day, with a new day starting at midnight UTC. If some wallets couldn't be finished, that check isn't counted. Anyone can check one wallet at a time for free.
<!-- end -->

## Robinhood Chain Exposure

Once a day, after midnight UTC, [Robinhood Chain Exposure](/chain-exposure) totals the money held in large Robinhood Chain wallets whose public keys are already out in the open.

| Question | Answer |
|---|---|
| **Which wallets?** | 133 ordinary wallets with $10,000 or more on Robinhood Chain on 25 December 2026. We looked at every wallet that sent or received at least $1,000 of USDG or WETH in one transfer during the day before. |
| **Who owns them?** | That's unknown to us, and we don't guess. |
| **What is counted?** | The ETH, WETH, USDG, USDe and cbBTC they hold on Robinhood Chain. We don't include money on other networks or in apps. |
| **When is a key seen?** | Once the wallet has sent something on any one of the [six networks](#networks-and-tokens). |
| **What is left out?** | Addresses that nobody has a key for, and smart contracts, since they have no key of their own. |

We keep the same list of wallets, which makes it possible to compare one day with another. Wallets that grew large after that date aren't included.

## Quantum Exposure Index

The [index](/exposure) totals the money held in large exchange wallets whose public keys are already out in the open. Once a day, after midnight UTC, it takes a fixed list of wallets and runs the wallet check on each one.

| Question | Answer |
|---|---|
| **Which wallets?** | 189 wallets that were listed as belonging to eight exchanges and each held $1 million or more on 16 December 2026. |
| **Who says they own them?** | [DefiLlama's public lists](https://github.com/DefiLlama/DefiLlama-Adapters), along with lists published by Binance and Bitstamp. We haven't confirmed for ourselves who owns them. |
| **What is counted?** | The [networks and tokens](#networks-and-tokens) listed above. We leave out Bitcoin and other networks. |
| **What if a network doesn't answer?** | Partial counts are never saved. You'll keep seeing the last full count and its date, while we try again every 30 minutes. |

ETH and Bitcoin prices also move the total, so a higher figure doesn't always mean that more keys were revealed. Any wallet in use will normally have a seen key, which is why the index isn't a ranking of the safest exchanges.

## Holder access

<!-- before launch -->
Holder perks are a plan for now and aren't live. Below is how we've designed them to work, though we may still change the details. The token is planned for Robinhood Chain, and you'd have to hold 0.015 ETH worth of it or more.
<!-- end -->
<!-- after launch -->
You can use holder perks now. They require {{minimum}} worth of {{symbol}} or more. The contract's official address is `{{address}}`.
<!-- end -->

**How we work out the minimum:** every few minutes we take the token's price from GeckoTerminal, or from DEX Screener when GeckoTerminal doesn't answer, and set it against the price of ETH. As that price moves, so does the number of tokens you need. Keeping a little extra helps, because a lower price may mean you need more tokens to keep your perks. When neither service has a price, holder perks are on hold until one of them does.

Signing in takes two steps: connect your wallet on the [Holders Rewards page](/rewards), then sign a free message. The message is plain text. It costs no fee, moves no money and gives nobody permission to spend your tokens. You stay signed in for up to a day. Reject any request in our name that wants a new token approval, or a transaction you didn't start yourself.

| Your wallet | What happens |
|---|---|
| **Key already seen** | You're asked to sign the free message. Since your key is public already, this exposes nothing new. |
| **Key still unseen** | You won't be asked, since a signature could expose your key. If you'd like to use holder perks, keep your tokens in a wallet that has sent a transaction before. |
| **Smart contract wallet** | These can't be used for holder sign-in yet. |

Anyone can look up token balances, so VeilCheck reads yours whenever you use a perk.

- **Bulk wallet checks:** one signed report covering up to 20 wallets. Holders can run 15 bulk checks a day.
- **Key alerts:** holders can watch 25 wallets and tokens, where everyone else can watch one.
- **API limits:** holders can make a key for 120 wallet checks a minute. The [API page](/api#limits) has the details.
- **Holder voting:** until a vote closes, you're free to change your choice. We then read every balance again at a single moment, and leave out votes from wallets that no longer hold enough at that day's price. This prevents the same tokens from being used through several wallets. You'll see the results once voting has closed. The more tokens a wallet holds at the count, the more its vote counts.

## Signed reports

To save a small file of any result, press **Signed report**. Inside are two kinds of proof.

**Two signatures.** We sign every report with ML-DSA-65 and SLH-DSA, a pair of NIST signature standards built to resist quantum computers. Because each works in its own way, one would still hold if the other were ever broken. A report only passes when both match.

**A Bitcoin record.** The report's fingerprint goes to [OpenTimestamps](https://opentimestamps.org), a free public service that combines lots of fingerprints in a single Bitcoin transaction. Expect this to take a few hours. Once it's done, the verify page gives you the Bitcoin block and its date, as proof that the report already existed at that time. You can then save a copy that includes the finished proof.

Nobody can work out your address or result from the fingerprint. When the service doesn't answer, your report is still signed, but it has no Bitcoin record.

By dropping the file on the [verify page](/verify), anyone can confirm that it came from VeilCheck and hasn't been edited. What a report shows is what we found at the time. It isn't proof of who owns the wallet.

## Privacy

- **Names:** when you enter a .eth name, our server looks it up on Ethereum. We remember it for a few minutes.
- **Shared results:** a link to a wallet result holds the score, the result and the date, but never the address.
- **Checks, bulk checks and signed reports:** the addresses you check aren't saved. A result stays in our server's memory for a minute or two, and public network providers can see every address we look up.
- **Bitcoin records:** downloading a report sends its fingerprint to OpenTimestamps, but never the address or result. Verifying one makes our server look up that fingerprint on your behalf.
- **Token checks:** these aren't saved either. Each result stays in our server's memory for a few minutes, and public network providers can see the addresses we look up.
- **Moving guide:** both addresses you enter are looked up like any other check, and we don't save them or that they belong together.
- **Bitcoin checks:** these aren't saved. The public explorers we use (blockstream.info, btcscan.org and mempool.space) can see the addresses we look up.
- **Key alerts:** your list stays in your browser. If you turn alerts on, we store the list, your browser's notification address and, for holders, the wallet you signed in with. Turning alerts off deletes them, and so does 90 days without a visit. The notification itself is empty, so the company that delivers it doesn't learn what you watch.
- **API keys:** we store when a holder last made a key, together with the wallet's address. We don't store the key.
- **Badges and API:** the latest results of tokens stay in memory so that badges load quickly. Addresses sent through the API are treated like any other check.
- **Counting use:** we count finished checks, signed reports and API requests, and nothing about who made them or which address they were for. We also note which tokens have a badge or widget on other websites. The totals are on the [stats page](/stats).
- **Backups:** when an outside backup is switched on, a copy of our database is encrypted on our server and kept with a storage company, which can't read it. Something you delete, such as key alerts, leaves the backup when the next copy replaces it, usually within ten minutes.
- **Daily limit:** so that we can offer one bulk check a day, our server holds your internet address (IP) in memory until a new day starts. It never goes into our database.
- **Approvals and sending:** these aren't saved. Your wallet's Robinhood Chain history stays in our server's memory for up to 30 minutes, and public network providers can see the addresses we look up. We don't record what you cancel or send, but like every transaction, it's public on the network.
- **Connecting a wallet:** your browser keeps a note of the wallet you chose until you disconnect. Its address is sent to our server when you check it, and when you open the send page, so we can show what it holds.
- **Holder perks:** we keep your sign-in in our server's memory for up to a day, and your browser holds a cookie. When you vote, your choice and your wallet's address are stored. How each person voted is never published.

## Limits

- Wallet checks cover six networks, and Bitcoin has its own check. Your key might have been exposed on one that we don't cover.
- A key can be revealed by signing a message in an app, which leaves no transaction behind. That isn't visible to us.
- VeilCheck can't move or recover your funds. Cancelling an approval or sending happens in your own wallet, and only when you agree to it there.
