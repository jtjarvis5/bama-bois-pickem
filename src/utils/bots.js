// Bot players (computer-controlled members). They show in standings and the
// "Who picked who" chart, labeled, so the group can see how it stacks up. They
// are left out of stats, awards, recaps, the Combined page and admin lists.
export const BOT_NAMES = ['Gemini', 'Public', 'Money'];
export const BOT_INFO = {
  Gemini: {
    description: 'Computer player (Google Gemini). Picks before kickoff, never changes them.',
  },
  Public: {
    description: 'Computer player (Public). Always picks the side most bettors are on (highest share of bets on Action Network consensus splits). No splits, no pick. Picks before kickoff, never changes them.',
  },
  Money: {
    description: 'Computer player (Money). Always picks the side with the most money on it (Action Network consensus splits), falling back to line movement when no splits are published yet. Picks before kickoff, never changes them.',
  },
};
export const botDescription = (name) => BOT_INFO[name]?.description || 'Computer player. Picks before kickoff, never changes them.';
export const isBot = (name) => BOT_NAMES.includes(name);
export const humansOnly = (names = []) => names.filter((n) => !isBot(n));
