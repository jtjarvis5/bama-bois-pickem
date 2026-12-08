import { scopeSeason } from '../src/utils/scope';
import { calculateSeasonStandings } from '../src/utils/leaderboard';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const g = (id, over = false) => ({ id, status: 'FINAL', homeScore: 30, awayScore: 10, homeSpread: -3, awaySpread: 3, overUnder: 40 });
const gamesByWeek = { 5: [g(1), g(2), g(3), g(4)], 16: [g(11), g(12), g(13), g(14)] };
const picks = [
  { user_name: 'Old', week: '5', picks: { 1: { spread: 'home' }, 2: { spread: 'home' } } },
  { user_name: 'Matt', week: '16', picks: { 11: { spread: 'home' } } },
  { user_name: 'Old', week: '16', picks: { 11: { spread: 'away' } } },
];
const all = scopeSeason(picks, gamesByWeek, 'season');
eq('season scope is untouched', [all.seasonPicks.length, Object.keys(all.gamesByWeek)], [3, ['5', '16']]);
const b = scopeSeason(picks, gamesByWeek, 'bowls');
eq('bowls scope keeps weeks 16+', [b.seasonPicks.length, Object.keys(b.gamesByWeek)], [2, ['16']]);
const pts = (sc) => Object.fromEntries(calculateSeasonStandings(sc.seasonPicks, sc.gamesByWeek, ['Old', 'Matt']).map((s) => [s.userName, s.totalPoints]));
eq('season: Old leads from regular-season weeks', [pts(all).Old, pts(all).Matt], [2, 1]);
eq('bowls only: Matt ahead of Old', [pts(b).Matt, pts(b).Old], [1, 0]);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
