import { weekLabel, isBowlWeek } from '../src/utils/weekLabel';
import { buildRecap } from '../src/utils/recap';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
eq('college week 16 is Bowls 1', [weekLabel(16), weekLabel(16, 'CFB'), isBowlWeek(16)], ['Bowls 1', 'Bowls 1', true]);
eq('NFL weeks 16-18 are just weeks', [16, 17, 18].map((w) => weekLabel(w, 'NFL')), ['Week 16', 'Week 17', 'Week 18']);
eq('NFL has no bowl weeks', isBowlWeek(16, 'NFL'), false);

const games = [{ id: 1, status: 'FINAL', homeTeam: 'H', awayTeam: 'A', homeSpread: -3, awaySpread: 3, overUnder: 40, homeScore: 30, awayScore: 10, winningSpreadTeam: 'H', winningTotal: 'under', startDate: '2026-12-27T18:00:00Z' }];
const args = { leagueName: 'L', week: 16, gamesByWeek: { 16: games }, members: ['Jack'], seasonRows: [{ user_name: 'Jack', week: 16, picks: { 1: { spread: 'home' } } }] };
const nfl = buildRecap({ ...args, sport: 'NFL' }).text;
eq('NFL recap never says bowl', [nfl.includes('Week 16 recap'), /bowl/i.test(nfl)], [true, false]);
eq('college recap still does', buildRecap(args).text.includes('Bowls 1 recap'), true);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
