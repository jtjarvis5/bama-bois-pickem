import { runBot } from '../api/ai-bot.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const now = Date.parse('2026-12-10T12:00:00Z');
const hrs = (h) => new Date(now + h * 3600e3).toISOString();
const g = (id, h, extra = {}) => ({ id, awayTeam: `A${id}`, homeTeam: `H${id}`, homeAbbr: `H${id}`, homeSpread: -3, awaySpread: 3, overUnder: 50, status: 'UPCOMING', startDate: hrs(h), ...extra });
const slates = [
  { week: 15, games: [g(1, 20), g(2, 30), g(3, 72), g(4, 10, { homeSpread: 0, awaySpread: 0, overUnder: null }), g(5, 5, { status: 'FINAL' }), g(6, -2)] },
  { week: 16, games: [g(11, 100)] },
];
// The window rules apply once a week's locks are set (before that Gemini sees the whole slate,
// covered in gemini-locks-take.test.mjs).
const LOCKED = { '1:15': { spread: true, total: true }, '1:16': { spread: true, total: true } };
const run = async (state, askImpl) => {
  const saves = [];
  const prompts = [];
  const out = await runBot({
    secret: 's', now,
    rpc: async (fn, args) => { if (fn === 'app_bot_state') return { locks: LOCKED, ...state }; saves.push(args); return Object.keys(args.p_picks).length; },
    loadSlates: async () => slates,
    ask: async (prompt) => { prompts.push(prompt); return askImpl(prompt); },
  });
  return { out, saves, prompts };
};
const allPick = async (prompt) => ({ model: 'm', picks: [...prompt.matchAll(/id (\d+):/g)].map((m) => ({ id: m[1], spread: 'home', total: 'over' })) });

let r = await run({ leagues: [{ id: 1, sport: 'CFB' }], picked: {} }, allPick);
eq('only games inside 48h with a line, not final, not started', r.saves.map((s) => Object.keys(s.p_picks)), [['1', '2']]);
eq('one league-week call', [r.out.asked, r.out.saved, r.saves[0].p_week, r.saves[0].p_league_id], [2, 2, 15, 1]);
eq('prompt holds only the due games', [r.prompts[0].includes('id 1:'), r.prompts[0].includes('id 3:'), r.prompts[0].includes('id 4:')], [true, false, false]);

r = await run({ leagues: [{ id: 1, sport: 'CFB' }], picked: { '1:15': ['1', '2'] } }, allPick);
eq('already-picked games are not asked again', [r.prompts.length, r.out.saved], [0, 0]);

r = await run({ leagues: [{ id: 1, sport: 'CFB' }], picked: { '1:15': ['1'] } }, allPick);
eq('only the unpicked one is asked', Object.keys(r.saves[0].p_picks), ['2']);

r = await run({ leagues: [], picked: {} }, allPick);
eq('no bot league, nothing happens', r.out.note, 'no bot leagues');

r = await run({ leagues: [{ id: 1, sport: 'CFB' }], picked: {} }, async () => { throw new Error('429 quota'); });
eq('a Gemini failure is reported, not thrown', [r.out.saved, r.out.errors?.[0]], [0, 'week 15: 429 quota']);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
