import { isBot } from '../utils/bots';

// Small "BOT" label next to a bot player's name.
export default function BotTag({ name }) {
  if (!isBot(name)) return null;
  return (
    <span title="Computer player (Google Gemini). Picks before kickoff, never changes them."
      className="ml-1.5 align-middle text-[10px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded-full bg-ink/10 text-muted">
      Bot
    </span>
  );
}
