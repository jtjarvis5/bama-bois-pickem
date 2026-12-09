// Bot players (computer-controlled members). They show in standings and the
// "Who picked who" chart, labeled, so the group can see how it stacks up. They
// are left out of stats, awards, recaps, the Combined page and admin lists.
export const BOT_NAMES = ['Gemini'];
export const isBot = (name) => BOT_NAMES.includes(name);
export const humansOnly = (names = []) => names.filter((n) => !isBot(n));
