// The Telegram bot: checks an address, and tells a chat when something it watches changes.
// It asks Telegram for new messages, so it needs no public address of its own. Off until VEILCHECK_BOT_TOKEN is set.
import { RESULTS } from '../public/token-results.js';

const HELP = `I check whether a public key is already on record, as VeilCheck’s website does.

/check followed by a wallet, token, Bitcoin address or .eth name
/watch followed by an address, to be told when its key is first seen or control changes
/list shows what this chat is watching
/stop ends all alerts in this chat

I will never ask for a seed phrase, a private key or a payment. No publicly known computer can use a seen key today.`;
const short = (a) => `${a.slice(0, 6)}…${a.slice(-4)}`;
const WALLET = { seen: 'Key seen', unseen: 'Key unseen', contract: 'Smart contract' };
export const stateWords = ({ kind, state }) => {
  const [name] = String(state ?? '').split(':');
  return (kind === 'token' ? RESULTS[name]?.[0] : WALLET[name]) ?? 'Not checked yet';
};

// `actions` does the real work: check(text, chat) and watch(text, chat) give an answer, list(chat) and stop(chat) too.
// An error with `told` set holds words meant for the visitor.
export function createTelegram({ token, actions, site, fetchFn = fetch, log = console, retryMs = 15_000 }) {
  let stopping = false;
  let name = '';
  const stopped = new AbortController();

  async function call(method, body, seconds = 15) {
    const res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.any([stopped.signal, AbortSignal.timeout(seconds * 1000)]),
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw Object.assign(new Error(`Telegram answered ${data.error_code ?? res.status}`), { code: data.error_code ?? res.status });
    return data.result;
  }
  const send = (chat, text) => call('sendMessage', { chat_id: chat, text, link_preview_options: { is_disabled: true } });

  // In a group, only its admins decide what is watched.
  async function mayChange({ chat, from, sender_chat: as }) {
    if (chat.type === 'private' || as?.id === chat.id) return true;
    const { status } = await call('getChatMember', { chat_id: chat.id, user_id: from?.id });
    return status === 'creator' || status === 'administrator';
  }

  async function answer(message) {
    const [, command, to, rest] = /^\/([a-z]+)(?:@(\w+))?(?:\s+([\s\S]*))?$/i.exec(message.text?.trim() ?? '') ?? [];
    const chat = message.chat.id;
    if (!command || (to && to.toLowerCase() !== name.toLowerCase())) return null;
    const words = (rest ?? '').trim().split(/\s+/)[0];
    switch (command.toLowerCase()) {
      case 'start':
      case 'help':
        return HELP;
      case 'check':
        return words ? actions.check(words, chat) : 'Add an address after /check.';
      case 'watch':
        if (!words) return 'Add an address after /watch.';
        return (await mayChange(message)) ? actions.watch(words, chat) : 'Only an admin of this group can change what it watches.';
      case 'list':
        return actions.list(chat);
      case 'stop':
        return (await mayChange(message)) ? actions.stop(chat) : 'Only an admin of this group can change what it watches.';
      default:
        return message.chat.type === 'private' ? HELP : null;
    }
  }
  async function handle(message) {
    try {
      const text = await answer(message).catch((err) => {
        if (!err.told) log.error(`  Telegram bot: ${err.message}`);
        return err.told ? err.message : 'That didn’t work. Give it a moment, then try again.';
      });
      if (text) await send(message.chat.id, text);
    } catch (err) {
      if (!stopping) log.error(`  Telegram bot: ${err.message}`);
    }
  }

  async function run() {
    let offset = 0;
    while (!stopping) {
      try {
        if (!name) {
          name = (await call('getMe', {})).username;
          log.log(`  Telegram bot: on (@${name})`);
        }
        const updates = await call('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] }, 65);
        for (const { update_id: id, message } of updates) {
          offset = id + 1;
          if (message && Date.now() / 1000 - message.date < 600) handle(message); // not waited for, so one slow check doesn't hold up the rest
        }
      } catch (err) {
        if (stopping) return;
        log.error(`  Telegram bot: ${err.message}. Trying again soon.`);
        await new Promise((done) => setTimeout(done, retryMs).unref());
      }
    }
  }
  return {
    name: () => name, // empty until Telegram has answered
    send,
    answer,
    // 'gone' when the chat has blocked or removed the bot.
    async alert(chat, items) {
      const lines = items.map((i) => {
        const page = i.kind === 'token' ? `/token/${i.address}` : i.kind === 'bitcoin' ? `/bitcoin#${i.address}` : `/app#wallet=${i.address}`;
        return `${short(i.address)} changed.\nBefore: ${stateWords({ kind: i.kind, state: i.was })}\nNow: ${stateWords(i)}\n${site}${page}`;
      });
      try {
        await send(chat, lines.join('\n\n'));
        return 'sent';
      } catch (err) {
        if (err.code === 403 || err.code === 400) return 'gone';
        throw err;
      }
    },
    start: () => void run(),
    stop() {
      stopping = true;
      stopped.abort();
    },
  };
}
