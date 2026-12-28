import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';

// US dollars per million tokens. Unlisted models are charged at the top rate here, so the cap stays safe.
const PRICES = {
  'claude-opus-5-5': { in: 4, out: 20 },
  'claude-sonnet-5-5': { in: 2, out: 10 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5 },
};
const TOP = { in: 10, out: 50 };
const MAX_TOKENS = 2000;
const MAX_INPUT = 2000; // generous ceiling for our short prompt plus one question

const SYSTEM = `You explain results from VeilCheck, a website that checks whether a crypto wallet's public key has been revealed on-chain, and what that could mean if large quantum computers are ever built.

Readers are ordinary crypto users, often not native English speakers. Write in plain, calm English: two to four short paragraphs, under 150 words, no markdown, headings or lists.

Facts to rely on:
- Sending a transaction from a normal wallet reveals its public key permanently. The same key covers every EVM network.
- No publicly known quantum computer can break these wallets today, and nobody knows when one will.
- A fresh address that has never sent anything hides its key until its first send. Signing messages in apps can reveal a key too, and VeilCheck cannot see that.
- The score is 60 for a seen key plus up to 40 for the value behind it, or 5 when no sighting was found. It measures future quantum exposure only, not scams or stolen seed phrases.

Use the check result you are given and do not invent numbers. If some data is missing, say so. Never urge haste, predict prices, recommend a product or coin, or ask for a seed phrase or private key. If the reader's question is not about wallet security, quantum computing or this result, say briefly that you can only help with those.`;

export class AiUnavailable extends Error {}

const today = () => new Date().toISOString().slice(0, 10);

export function factsFrom(result) {
  // The address is deliberately left out: the AI provider does not need it.
  return {
    status: result.status,
    score: result.score,
    approximate_value_usd: result.usd,
    value_incomplete: result.valuePartial,
    networks: result.chains.map((c) => (c.ok ? { name: c.name, key_seen_here: c.seen, transactions_sent: c.sent } : { name: c.name, answered: false })),
  };
}

export function createExplainer({ db, model, dailyUsd, client = new Anthropic({ timeout: 40_000, maxRetries: 1 }) }) {
  const price = PRICES[model] ?? TOP;
  const worstCase = (MAX_INPUT * TOP.in + MAX_TOKENS * TOP.out) / 1e6;
  // Haiku has no server-side fallback; the others re-run a wrongly declined request on another model.
  const fallback = model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

  return async function explain(result, question = '') {
    const facts = JSON.stringify(factsFrom(result));
    const key = question ? null : createHash('sha256').update(`${model}\n${SYSTEM}\n${facts}`).digest('hex');
    const saved = key && db.cached(key);
    if (saved) return saved;

    // Hold the worst-case cost before calling, so simultaneous visitors cannot overshoot the cap.
    const day = today();
    if (db.spentOn(day) + worstCase > dailyUsd) {
      throw new AiUnavailable('That’s all the AI can answer for today. It starts again at midnight UTC.');
    }
    db.addSpend(day, worstCase);

    let response;
    try {
      response = await client.beta.messages.create({
        model,
        max_tokens: MAX_TOKENS,
        output_config: { effort: 'low' },
        system: SYSTEM,
        messages: [
          {
            role: 'user',
            content: `Check result:\n${facts}\n\n${question ? `The reader asks:\n${question}` : 'Explain this result to the reader, and what (if anything) they should do.'}`,
          },
        ],
        ...fallback,
      });
    } catch (err) {
      // A rejected request costs nothing. After a timeout we can't know, so the hold stays.
      if (err instanceof Anthropic.APIError && err.status) db.addSpend(day, -worstCase);
      if (err instanceof Anthropic.AuthenticationError) console.error('AI: the API key was rejected. Check ANTHROPIC_API_KEY.');
      else if (err instanceof Anthropic.RateLimitError) console.error('AI: rate limited by the provider.');
      else if (err instanceof Anthropic.APIError) console.error(`AI: request failed (${err.status ?? 'no connection'}): ${err.message}`);
      else console.error('AI:', err.message);
      throw new AiUnavailable('The AI can’t answer at the moment. You still have your full result above.');
    }

    // Settle to the real cost. If a fallback model stepped in, keep the full hold.
    if (response.model === model) {
      const cost = (response.usage.input_tokens * price.in + response.usage.output_tokens * price.out) / 1e6;
      db.addSpend(day, cost - worstCase);
    }

    const text = response.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
    if (response.stop_reason === 'refusal' || !text) throw new AiUnavailable('The AI had no answer for that. Try putting your question another way.');
    if (response.stop_reason === 'max_tokens') return `${text}…`;
    if (key) db.cache(key, text);
    return text;
  };
}
