import { pickMoney } from '../api/money-picks.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};

// Live numbers 2026-12-09: Navy @ Army, Army home 72% bets / 77% money,
// total over 77% bets / 56% money.
const armyGame = { id: 1, awayTeam: 'Navy', homeTeam: 'Army', homeSpread: 2.5, awaySpread: -2.5, overUnder: 37.5 };
const armySplit = {
  spread: { home: { bets: 72, money: 77, value: 2.5 }, away: { bets: 28, money: 23, value: -2.5 } },
  total: { over: { bets: 77, money: 56, value: 37.5 }, under: { bets: 23, money: 44, value: 37.5 } },
};
let p = pickMoney(armyGame, armySplit);
eq('picks the higher-money side on spread and total', [p.spread, p.total], ['home', 'over']);
eq('gap is money minus bets on the picked side', [p.spreadGap, p.totalGap], [5, -21]);
eq('gap 5 is a lean, reason names the numbers', [p.confidence, p.reason.includes('72% bets / 77% money'), p.source], ['lean', true, 'action-network']);

// Iowa @ Tennessee live: home 52% bets / 85% money -> strong.
const tenn = pickMoney(
  { id: 2, awayTeam: 'Iowa', homeTeam: 'Tennessee', homeSpread: -4, awaySpread: 4, overUnder: 50 },
  { spread: { home: { bets: 52, money: 85 }, away: { bets: 48, money: 15 } }, total: null },
);
eq('money minus bets of 33 is strong', [tenn.spread, tenn.confidence, tenn.total], ['home', 'strong', null]);

// No splits, line moved home -3 -> -4: money on home.
p = pickMoney({ id: 3, awayTeam: 'A', homeTeam: 'B', homeSpread: -4, awaySpread: 4, overUnder: 50, openHomeSpread: -3, openOverUnder: 50 }, null);
eq('line-move fallback picks the side the line moved toward', [p.spread, p.source], ['home', 'line-move']);
// No splits, line moved the total up: money on over.
p = pickMoney({ id: 4, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: 52, openHomeSpread: -3, openOverUnder: 50 }, null);
eq('total line-move fallback', [p.spread, p.total], [null, 'over']);
// No splits, no move: no pick, never a guess.
eq('no signal means no pick', pickMoney({ id: 5, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: 50, openHomeSpread: -3, openOverUnder: 50 }, null), null);
eq('no split and no opening line means no pick', pickMoney({ id: 6, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: 50 }, null), null);
// Tiny move (< 0.5 spread / < 1 total) is not a signal.
eq('tiny line move is ignored', pickMoney({ id: 7, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: 50.5, openHomeSpread: -3, openOverUnder: 50 }, null), null);
// Money tie, bets break it.
p = pickMoney({ id: 8, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: null },
  { spread: { home: { bets: 60, money: 50 }, away: { bets: 40, money: 50 } }, total: null });
eq('money tie falls back to bets', p.spread, 'home');
// Public basis follows bets, not money; and never line movement.
p = pickMoney(armyGame, armySplit, { basis: 'bets', lineMove: false });
eq('bets basis: spread home (72 bets), total over (77 bets)', [p.spread, p.total], ['home', 'over']);
p = pickMoney({ id: 9, awayTeam: 'A', homeTeam: 'B', homeSpread: -3, awaySpread: 3, overUnder: 50 },
  { spread: { home: { bets: 40, money: 70 }, away: { bets: 60, money: 30 } }, total: null }, { basis: 'bets', lineMove: false });
eq('bets basis disagrees with money basis', p.spread, 'away');
eq('public with no splits and a line move makes no pick', pickMoney({ id: 3, awayTeam: 'A', homeTeam: 'B', homeSpread: -4, awaySpread: 4, overUnder: 50, openHomeSpread: -3, openOverUnder: 50 }, null, { basis: 'bets', lineMove: false }), null);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
