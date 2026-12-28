---
title: Roadmap
description: What VeilCheck can do now, what we're working towards next, and what might follow.
updated: 27 December 2026
---

Everything in the first list is working now, with a link to where you can try it. The second list holds plans that aren't live, arranged in the order we mean to build them. The third is about the VeilCheck token.

## Live features

You'll find VeilCheck at https://veilcheck.xyz, which is open to everyone. On X, we're [@VeilCheckApp](https://x.com/VeilCheckApp). If another address or account uses our name, it isn't ours.

### Wallet check
State: Live
Link: [Check a wallet](/app)
What it does: Shows whether Robinhood Chain, Ethereum, Base, Arbitrum, Unichain or Linea has already revealed a wallet's public key.
How it works: Once you enter a public address, VeilCheck contacts all six networks together and asks how many transactions it has sent, since sending one is what reveals the key. You'll see each network ticked off as its answer comes in. When one doesn't answer, your result tells you.
What you can do with it: Learn whether your key is hidden or already public, which network revealed it, and what your next steps are. There's no need for an account.

### What changed
State: Live
Link: [See the changes](/changes)
What it does: Lists new owners, keys seen for the first time and new scores among Robinhood Chain projects and large wallets.
How it works: Each regular check is compared with the one before. We only compare complete answers, so a gap is never reported as a change.
What you can do with it: Follow it on the page, as a feed or through the API.

### Names
State: Live
Link: [Check a name](/app)
What it does: Lets you enter a .eth name in place of a wallet address.
How it works: Our server looks up the name on Ethereum, and you see the address before the result. It must be made of plain letters, numbers and dashes.
What you can do with it: Check a wallet without copying a long address.

### Bitcoin check
State: Live
Link: [Check a Bitcoin address](/bitcoin)
What it does: Shows whether a Bitcoin address has already revealed its public key.
How it works: VeilCheck reads the address's type and whether it has ever spent. For the most common types, it also looks at the other addresses made from the same key.
What you can do with it: Find out which of your addresses are fine for long-term savings. It checks one address at a time, not a whole wallet.

### Key alerts
State: Live
Link: [Start watching](/watch)
What it does: Tells you when a watched key is seen for the first time, or when who controls a token changes.
How it works: Your list stays in your browser. If you turn alerts on, our server looks about every half hour and sends your browser a notification.
What you can do with it: Notice when a wallet you thought was quiet sends something. Anyone can watch one address. Alerts can be late, so don't rely on them alone.

### Token proof
State: Live
Link: [See the token proof](/proof)
What it does: Shows what we've published about the VeilCheck token beside what the network shows, and says what isn't settled.
How it works: We edit our side by hand. Once there's a token, our server reads its supply, control and our wallets from the network.
What you can do with it: Check our claims for yourself.

### Stats
State: Live
Link: [See the numbers](/stats)
What it does: Shows how many checks, signed reports, API requests, badges and alerts there have been.
How it works: Our server adds one to a number each time, with nothing about who it was.
What you can do with it: See how much VeilCheck is really used.

### Approvals
State: Live
Link: [See your approvals](/approvals)
What it does: Lists who can still spend a wallet's tokens on Robinhood Chain, and lets you cancel each one.
How it works: VeilCheck searches the parts of your history when the wallet was active, then asks each contract what still stands. Cancelling is a transaction that you approve in your own wallet.
What you can do with it: Close permissions you no longer use, and spot ones given to a personal wallet, which are often scams. Some permissions given with a signed message can be missed.

### Safer send
State: Live
Link: [Check an address](/send)
What it does: Looks for typing mistakes, contracts, unused addresses and lookalikes before you send on Robinhood Chain.
How it works: VeilCheck reads the address, then compares it with the ones your wallet has sent tokens to. After that, you can send ETH or a known token from your own wallet.
What you can do with it: Catch common mistakes while there's still time. A clean result isn't a promise, because nobody can tell who owns an address.

### Bulk checks
State: Live
Link: [Check many wallets](/bulk)
What it does: Looks up as many as 20 wallets together and gathers all the results in a single signed report.
How it works: Enter the addresses with one on each line. You'll see every result the moment that wallet is done. We sign the report just like a single one, and it can be checked on the verify page.
What you can do with it: Keep an eye on several wallets without having to check each one separately. <!-- before launch -->Anyone can use it once a day for free. Running more checks a day is a planned holder perk.<!-- end --><!-- after launch -->Only VeilCheck holders can use it.<!-- end -->

### Token Quantum Check
State: Live
Link: [Check a token](/token)
What it does: Tells you who controls a token, and whether the public key that gives them control has been seen yet.
How it works: Enter a token's contract address. VeilCheck locates it on Robinhood Chain, Ethereum, Base, Arbitrum, Unichain or Linea, reads the public records of who is in control, and traces them back to a wallet where possible. When it can't tell, you'll know.
What you can do with it: Find out whether a token relies on an exposed key, look into the controlling wallet for yourself, share the picture or save a signed report. Don't treat it as a safety rating, as it doesn't look for scams.

### Project scores
State: Live
Link: [See the scores](/scores)
What it does: Scores well-known Robinhood Chain tokens and apps by how exposed the keys in control of them are.
How it works: Every six hours, VeilCheck puts each project through the Token Quantum Check and turns the result into a score out of 100. The page is a selection of projects that passed fixed rules for size and use, and new tokens that pass are added once a day. When there isn't enough on record, there's no score.
What you can do with it: See how projects compare, then open the full check for any token. Don't treat it as a safety rating. A place on it can't be bought.

### Project badge and widget
State: Live
Link: [Get the badge](/badge)
What it does: Shows a token's latest key check on the project's own website, as a small picture or a larger widget with the score.
How it works: Enter the token's address and copy the code. Both come from our server, so the project can't edit the result, and pressing either opens the full check.
What you can do with it: Let visitors see who could control your token and whether that key has been seen. It shows a result, good or bad, and isn't approval from VeilCheck.

### Move to safety
State: Live
Link: [Open the guide](/move)
What it does: Guides you through moving long-term savings to an address whose key hasn't been seen.
How it works: VeilCheck checks your old address, your new one, and whether a small test arrived while the new key stayed hidden. You send everything from your own wallet.
What you can do with it: Lower one future risk for savings you won't touch for years. VeilCheck can't move money, and never asks for a seed phrase or signature here.

### Public API
State: Live
Link: [Read the API page](/api)
What it does: Lets other apps use our wallet checks, token checks and project scores.
How it works: An app asks for an address and gets the result as JSON. It's free within a limit for each internet address, with no account.
What you can do with it: Show a key check inside your own wallet, explorer or bot.

### Robinhood Chain Exposure
State: Live
Link: [See the latest count](/chain-exposure)
What it does: Tells you the amount of money held in large Robinhood Chain wallets whose public keys are already out in the open.
How it works: VeilCheck has a fixed list of ordinary wallets, each with $10,000 or more on Robinhood Chain on 25 December 2026. It checks them once a day and totals what they hold on Robinhood Chain. Should any wallet be impossible to read in full, it saves nothing and makes another attempt later.
What you can do with it: Watch how the total moves each day, run your own check on any listed wallet, and share or save the picture.

### Quantum Exposure Index
State: Live
Link: [See the latest count](/exposure)
What it does: Tells you the amount of money held in large exchange wallets whose public keys are already out in the open.
How it works: VeilCheck puts 189 published exchange wallets through its wallet check once a day, then totals the results. Should any wallet be impossible to read in full, it saves nothing and makes another attempt later.
What you can do with it: Watch how the total moves each day, see how the wallets of each exchange are set up, run your own check on any listed wallet, and share or save the picture.

### Quantum exposure score
State: Live
Link: [How the score adds up](/how#score)
What it does: Sums up a check as a single number out of 100, showing how much a wallet might interest a quantum attacker in future.
How it works: You get 60 points for a seen key, and up to 40 more depending on the value behind it, which covers ETH and the main tokens on each network. Wallets with no sighting get 5. We don't score smart contracts, since they have no key of their own.
What you can do with it: See how your wallets compare, and choose which long-term savings need your attention first. Scams and stolen seed phrases aren't part of the score.

### Wallet connect
State: Live
Link: [Open the wallet check](/app)
What it does: Enters your own address for you, with no copying and pasting.
How it works: Every page of the app has a **Connect wallet** button at the top. Press it and pick your browser wallet. Your public address is the only thing VeilCheck requests. You're never asked to sign a message or send a transaction when you connect.
What you can do with it: Check the wallet you use without pasting a thing, then disconnect any time.

### Signed reports
State: Live
Link: [Verify a report](/verify)
What it does: Saves your result as a file that can be proven genuine, with a page where anyone can check it.
How it works: Our server signs your result using ML-DSA-65 and SLH-DSA, a pair of NIST signature standards built to resist quantum computers. Through OpenTimestamps, it also sends the report's fingerprint to be recorded on Bitcoin, which normally takes a few hours. On the verify page, your browser checks both signatures and the Bitcoin record is looked up, all without uploading the file.
What you can do with it: Have a dated record of your check, or pass it to someone who can confirm that it came from VeilCheck and hasn't been edited. It isn't proof of who owns the wallet.

<!-- after launch -->
### Holder perks
State: Live since token launch day
Link: [Use your perks](/rewards)
What it does: Gives VeilCheck holders more key alerts, higher API limits, bulk wallet checks and a vote on project decisions.
How it works: Connect a wallet holding {{minimum}} worth of {{symbol}} or more, then sign a free message, which moves no money. VeilCheck looks up the wallet's balance. You're only asked for the message when the wallet's key has been seen already.
What you can do with it: Watch {{watchHolder}} addresses, make {{apiPerMinute}} API checks a minute, use {{bulkPerDay}} a day, and have your say whenever a vote is open.

<!-- end -->
### Shareable result images
State: Live
Link: [Check a wallet](/app)
What it does: Makes a picture of your result for you to save and post.
How it works: Once your score has counted up, you'll see a result card showing the score, the date, a shortened address and the result from each network. It's drawn by your browser, and you can download it with **Save image**. To open a post with the text filled in, use **Share on X**.
What you can do with it: Let others see your score, with no screenshot needed and without giving away your full address.

## Upcoming features

None of these are live. For each one, you'll see who it's meant for, what you can expect, and what must be true before we move it to the first list.

### AI answers
For: Anyone who wants their result explained
State: Planned, not live
What it will do: Give you a short answer in plain English when you ask about your result.
How it will work: Under your result there'll be a box for a question of up to 300 characters, or you can leave it empty to have the result explained. Your result is visible to the AI, with its score and approximate value, but your wallet address isn't. Every visitor can have a limited number of answers a day. We've written the code, but it's turned off and we haven't tried it with the real AI service.
The problem it solves: Quantum computers and public keys aren't easy to follow, and "what does this mean for me?" isn't something a score can answer alone.
What to expect: A brief explanation of the result you got. The AI may get things wrong. It won't recommend coins, predict prices or ask you for a seed phrase.
Live when: You can see the AI box under a result on this site, visitors who ask a question get an answer that fits their result, and the Docs explain what the AI provider receives.

<!-- before launch -->
### Holder perks
For: People who hold the VeilCheck token
State: Planned, not live
Link: [See the planned perks](/rewards)
What it will do: Let holders watch 25 addresses, make 120 API checks a minute, run 15 bulk checks a day and vote on which project we check next.
How it will work: Holders connect a wallet and sign a free message, which moves no money. VeilCheck then looks at whether the wallet has 0.015 ETH worth of the VeilCheck token or more. How many tokens that is depends on the price. You're only asked for the message when the wallet's key has been seen already, which means signing exposes nothing new. The more tokens a wallet holds, the more its vote counts.
The problem it solves: People with lots of wallets to look after need more than one alert and one bulk check a day, busy apps need more than the free API limit, and what we build should be partly up to holders.
What to expect: Single wallet checks, the score and signed reports remain free for all. Anyone can still run one bulk check a day.
What changed: On 25 December 2026 we added browser alerts and higher API limits to the plan.
The first vote: Which network VeilCheck should add next. It opens when perks go live, and stays open for 14 days.
Not decided yet: When it starts.
Live when: This site shows the minimum, and all four perks work for a wallet that meets it but not for one that falls short.

<!-- end -->
### Telegram bot
For: People and groups on Telegram
State: Planned, not live
What it will do: Check an address inside a chat, and tell the chat when something it watches changes.
How it will work: You send the bot an address or a .eth name. In a group, only admins can choose what's watched. We've written the code, but it's turned off.
What to expect: The same checks as this site. The bot will never ask for a seed phrase, a private key or a payment.
Live when: The Key alerts page shows the bot's name, and it answers there.

### Community rewards
For: People who help the project
State: Planned, not live
What it will do: Give rewards to people who create guides, translate the site or report bugs.
How it will work: A person will look at every entry, and the more serious a bug is, the more it will earn.
Not decided yet: How big the community pool will be.
Live when: This site shows the rules, and we've paid the first reward.

### Paid API access
For: Apps that need more checks and don't want to hold a token
State: Planned, not live
What it will do: Let an app pay for more checks a minute than the free API gives.
The problem it solves: A busy wallet or explorer would reach the free limit quickly. Higher limits for holders are part of Holder perks.
Not decided yet: The limits, the price, and whether an app would pay with the VeilCheck token.
Live when: The API page shows how to pay, and an app has done it.

### More networks
For: Everyone
State: Coming soon, not live
What it will do: Add to the six networks that we read today.
The problem it solves: Many networks share the same address and key. If a key was revealed somewhere we don't read, it may appear unseen here. The more networks we cover, the more you can rely on that result.
Not decided yet: Which networks to add, and the order they'll come in.
Live when: The new network is read by a wallet check on this site, and appears in the Docs.

### More tokens
For: Everyone
State: Coming soon, not live
What it will do: Include more tokens when we calculate the value behind a key.
The problem it solves: At the moment, ETH and a few large tokens are all we count. If most of a wallet is in something else, its score may come out too low.
Not decided yet: Which tokens to add, and where we'd get their prices.
Live when: Wallet results show the new tokens, the score includes them, and they appear in the Docs.

## VeilCheck token

<!-- before launch -->
Everything here is a plan. We haven't settled the details, and they may change. The [token proof page](/proof) shows what is settled.

### The token
State: Planned, not live
What it could do: Unlock the holder perks explained under Upcoming features, including votes such as which project we check next.
The network: Robinhood Chain.
Not decided yet: When it will come, and the rest of the details.
Staying safe: This site is where details will appear first. We'll never message you with an offer of tokens or an early price.

<!-- end -->
<!-- after launch -->
### The token
State: Live
Link: [Holder perks](/rewards)
Official contract address: `{{address}}`
What it does: Gives wallets with {{minimum}} worth of {{symbol}} or more access to bulk wallet checks and holder voting.
Staying safe: Before trusting any token, match it against the address above. We'll never be the first to message you with an offer of tokens.

<!-- end -->
## Updates and rules

This page is edited by hand whenever something changes. You'll find the date of the last edit at the top.

| Label | What it means |
|---|---|
| **Live** | We've built it, it works, and you can see that for yourself on this site. |
| **In progress** | We're busy with it, whether that's the design or the building. It isn't ready to use. |
| **Planned** | We mean to build it, but it isn't ready to use. |
| **Coming soon** | We've agreed to add it, but still have details to settle. It isn't ready to use. |
| **Intended** | We want to do it, but haven't finished the details. |

- **Live means verified.** We only call a feature live once it's built and anyone is able to confirm that it works.
- **One test per plan.** Everything under "Live when" has to be true before an upcoming feature joins the live list. Having the code finished doesn't count.
- **Order, not dates.** Plans appear in the order we mean to build them, with no promised dates. To see when each change went live, read the [changelog](/changelog).
- **Ideas stay separate.** Future plans join the upcoming list once we're able to say what they'll do, who they're for and how you can tell they're done.
- **Changes stay visible.** When we change an upcoming feature or drop it, this page will say so and explain why.
