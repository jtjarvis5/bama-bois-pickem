import { lockBonusValue, locksEnabled } from '../src/utils/scoring';
import { calculateSeasonStandings } from '../src/utils/leaderboard';

let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const n = (k) => Array.from({ length: k }, (_, i) => ({ id: i + 1 }));

eq('0 games -> no lock', lockBonusValue(n(0)), 0);
eq('1 game (Army-Navy) -> no lock', lockBonusValue(n(1)), 0);
eq('3 games -> no lock', lockBonusValue(n(3)), 0);
eq('4 games -> +1', lockBonusValue(n(4)), 1);
eq('10 games unchanged', lockBonusValue(n(10)), 1);
eq('16 games unchanged', lockBonusValue(n(16)), 2);
eq('locksEnabled', [locksEnabled(n(3)), locksEnabled(n(4))], [false, true]);

// A lock on a one-game week earns the win point only, no bonus and no lock count.
const game = { id: 1, status: 'FINAL', homeScore: 20, awayScore: 10, homeSpread: -3, awaySpread: 3, overUnder: 40 };
const standings = calculateSeasonStandings(
  [{ user_name: 'A', week: '15', picks: { 1: { spread: 'home', spreadLock: true } } }],
  { 15: [game] },
  ['A'],
);
const a = standings.find((s) => s.userName === 'A' || s.name === 'A' || s.user_name === 'A');
eq('one-game week lock = 1 point, 0 lock bonuses', [a?.totalPoints, a?.lockBonuses], [1, 0]);

console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
