import { runMoneyBot } from '../api/money-bot.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const now = Date.parse('2026-12-10T12:00:00Z');
const hrs = (h) => new Date(now + h * 3600e3).toISOString();
const g = (id, h, extra = {}) => ({ id, awayTeam: `A${id}`, homeTeam: `H${id}`, homeAbbr: `H${id}`, homeSpread: -3, awaySpread: 3, overUnder: 50, status: 'UPCOMING', startDate: hrs(h), openHomeSpread: -3, openOverUnder: 50, ...extra });
// Game 1 has splits (home money 77 vs away 23). Game 2 has no splits and
// no line move, so it is skipped this hour. Game 3 moved -3 -> -4.
const slates = [{ week: 15, year: 2026, games: [g(1, 20), g(2, 30), g(3, 10, { homeSpread: -4, awaySpread: 4 }), g(4, 72), g(5, 5, { status: 'FINAL' })] }];
const splits = [
  { awayTeam: 'A1', homeTeam: 'H1', startTime: hrs(20),
    spread: { home: { bets: 72, money: 77 }, away: { bets: 28, money: 23 } },
    total: { over: { bets: 77, money: 56 }, under: { bets: 23, money: 44 } } },
  // Game 2: public on away (60% bets) but the money is on home (70%).
  { awayTeam: 'A2', homeTeam: 'H2', startTime: hrs(30),
    spread: { home: { bets: 40, money: 70 }, away: { bets: 60, money: 30 } }, total: null },
];
const run = async (state, loadSplitsImpl = async () => splits) => {
  const saves = [];
  const out = await runMoneyBot({
    secret: 's', now,
    rpc: async (fn, args) => {
      if (fn === 'app_money_bot_state') return state;
      saves.push(args);
      return Object.keys(args.p_picks).length;
    },
    loadSlates: async () => slates,
    loadSplits: loadSplitsImpl,
  });
  return { out, saves };
};
const saved = (r, bot) => r.saves.filter((x) => x.p_bot_name === bot).map((x) => x.p_picks)[0] || {};
const st = { leagues: [{ id: 1, sport: 'CFB' }], picked: {} };

let r = await run(st);
eq('both bots ran', Object.keys(r.out.bots).sort(), ['Money', 'Public']);
eq('Money: splits game, split-disagreement game (home money) and line-move game', Object.keys(saved(r, 'Money')).sort(), ['1', '2', '3']);
eq('Public: only games with splits (never line movement)', Object.keys(saved(r, 'Public')).sort(), ['1', '2']);
eq('Public follows bets, Money follows money on game 2', [saved(r, 'Public')['2'].spread, saved(r, 'Money')['2'].spread], ['away', 'home']);
eq('both follow game 1 spread home, total over', [saved(r, 'Public')['1'], saved(r, 'Money')['1']], [{ spread: 'home', total: 'over' }, { spread: 'home', total: 'over' }]);
eq('Public reason mentions the public', r.out.bots.Public.picks[0].reason.startsWith('Following the public'), true);
eq('saves use each bot name', [...new Set(r.saves.map((x) => x.p_bot_name))].sort(), ['Money', 'Public']);

r = await run({ leagues: [{ id: 1, sport: 'CFB' }], picked: { '1:15': ['1', '2', '3'] } });
eq('already-picked games are not asked again', [r.out.bots.Money.saved, r.out.bots.Public.saved], [0, 0]);

r = await run({ leagues: [], picked: {} });
eq('bot in no league does nothing', r.out.bots.Public.note, 'not in any league');

r = await run(st, async () => { throw new Error('AN 502'); });
eq('splits outage: Money falls back to line movement, Public stays quiet', [Object.keys(saved(r, 'Money')), Object.keys(saved(r, 'Public'))], [['3'], []]);
eq('outage is reported', typeof r.out.splitsError, 'string');
// --- NFL: league sport drives the slates, the splits request (with the real week) and the prompt
{
  const calls = [];
  const nflGames = [g(21, 10), g(22, 60)];
  const out = await runMoneyBot({
    secret: 's', now,
    rpc: async (fn, a) => {
      if (fn === 'app_money_bot_state') return { leagues: [{ id: 7, sport: 'NFL' }], picked: {} };
      calls.push(a); return Object.keys(a.p_picks).length;
    },
    loadSlates: async (sport) => (sport === 'NFL' ? [{ week: 15, year: 2026, games: nflGames }] : []),
    loadSplits: async (args) => { calls.push(['splits', args]); return [{
      awayTeam: 'A21', homeTeam: 'H21', startTime: hrs(10),
      spread: { home: { bets: 30, money: 40 }, away: { bets: 70, money: 60 } }, total: null }]; },
  });
  const splitCall = calls.find((c) => c[0] === 'splits')[1];
  eq('NFL: splits requested for the NFL week', [splitCall.sport, splitCall.week, splitCall.season], ['NFL', 15, 2026]);
  eq('NFL: both bots pick the away side in league 7', [out.bots.Public.saved, out.bots.Money.saved], [1, 1]);
  eq('NFL: saves go to league 7', [...new Set(calls.filter((c) => c.p_league_id).map((c) => c.p_league_id))], [7]);
}
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
