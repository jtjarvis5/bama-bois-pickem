import { parseActionNetwork, teamMatches, matchSplitsToGames, actionNetworkUrl } from '../api/action-network.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};

// Fixture mirroring the live board 2026-12-09: Navy @ Army, spread
// home 72% bets / 77% money, total over 77% bets / 56% money.
const raw = {
  games: [{
    id: 290431, away_team_id: 278, home_team_id: 319, start_time: '2026-12-12T20:00:00.000Z',
    teams: [
      { id: 278, full_name: 'Navy Midshipmen', display_name: 'Navy', location: 'Navy', abbr: 'NAVY' },
      { id: 319, full_name: 'Army Black Knights', display_name: 'Army', location: 'Army', abbr: 'ARMY' },
    ],
    markets: { 15: { event: {
      spread: [
        { side: 'home', value: 2.5, bet_info: { tickets: { percent: 72 }, money: { percent: 77 } } },
        { side: 'away', value: -2.5, bet_info: { tickets: { percent: 28 }, money: { percent: 23 } } },
      ],
      total: [
        { side: 'over', value: 37.5, bet_info: { tickets: { percent: 77 }, money: { percent: 56 } } },
        { side: 'under', value: 37.5, bet_info: { tickets: { percent: 23 }, money: { percent: 44 } } },
      ],
      moneyline: [
        { side: 'home', value: 0, bet_info: { tickets: { percent: 60 }, money: { percent: 43 } } },
        { side: 'away', value: 0, bet_info: { tickets: { percent: 40 }, money: { percent: 57 } } },
      ],
    } } },
  }, {
    // No splits published yet: every market 0/0.
    id: 310341, away_team_id: 1, home_team_id: 2, start_time: '2026-12-15T22:30:00.000Z',
    teams: [
      { id: 1, full_name: 'Kennesaw State Owls', display_name: 'Kennesaw State', location: 'Kennesaw State', abbr: 'KENN' },
      { id: 2, full_name: 'Tulsa Golden Hurricane', display_name: 'Tulsa', location: 'Tulsa', abbr: 'TLSA' },
    ],
    markets: { 15: { event: {
      spread: [
        { side: 'home', value: -6.5, bet_info: { tickets: { percent: 0 }, money: { percent: 0 } } },
        { side: 'away', value: 6.5, bet_info: { tickets: { percent: 0 }, money: { percent: 0 } } },
      ],
      total: [
        { side: 'over', value: 53.5, bet_info: { tickets: { percent: 62 }, money: { percent: 66 } } },
        { side: 'under', value: 53.5, bet_info: { tickets: { percent: 38 }, money: { percent: 34 } } },
      ],
    } } },
  }],
};

// A live game where the books pulled one side: half-market, treated as no data.
const half = parseActionNetwork({ games: [{ id: 9, away_team_id: 1, home_team_id: 2, start_time: '2026-12-13T21:25:00.000Z',
  teams: [{ id: 1, full_name: 'A Team' }, { id: 2, full_name: 'B Team' }],
  markets: { 15: { event: { spread: [
    { side: 'home', value: -13.5, bet_info: { tickets: { percent: 0 }, money: { percent: 0 } } },
    { side: 'away', value: 5, bet_info: { tickets: { percent: 36 }, money: { percent: 42 } } }] } } } }] });
eq('one empty side makes the whole market no data', half[0].spread, null);

const splits = parseActionNetwork(raw);
eq('parses spread/total/moneyline percents', [splits[0].spread.home.money, splits[0].spread.away.bets, splits[0].total.over.money, splits[0].moneyline.away.money], [77, 28, 56, 57]);
eq('0/0 spread is no data, real total survives', [splits[1].spread, splits[1].total.over.money], [null, 66]);
eq('empty board parses to empty list', parseActionNetwork({ games: [] }), []);
eq('garbage parses to empty list', parseActionNetwork({}), []);

eq('team match: school name is a prefix of the full name', teamMatches('Army', { full_name: 'Army Black Knights', display_name: 'Army' }), true);
eq('team match: Navy', teamMatches('Navy', { full_name: 'Navy Midshipmen', display_name: 'Navy' }), true);
eq('team match: multi-word school', teamMatches('Kennesaw State', { full_name: 'Kennesaw State Owls', display_name: 'Kennesaw State' }), true);
eq('team match: Miami (FL)', teamMatches('Miami', { full_name: 'Miami (FL) Hurricanes', display_name: 'Miami (FL)' }), true);
eq('team match: wrong team does not match', teamMatches('Alabama', { full_name: 'Army Black Knights', display_name: 'Army' }), false);

const cfbd = [
  { id: 101, awayTeam: 'Navy', homeTeam: 'Army', startDate: '2026-12-12T20:00:00.000Z' },
  { id: 102, awayTeam: 'Kennesaw State', homeTeam: 'Tulsa', startDate: '2026-12-15T22:30:00.000Z' },
  { id: 103, awayTeam: 'Alabama', homeTeam: 'Georgia', startDate: '2026-12-12T20:00:00.000Z' },
];
const matched = matchSplitsToGames(splits, cfbd);
eq('matches by team + kickoff', Object.keys(matched).sort(), ['101', '102']);
eq('matched split keeps its percents', matched['101'].spread.home.money, 77);
eq('no match for a game not on the board', matched['103'], undefined);
eq('kickoff more than 24h off does not match', matchSplitsToGames(splits, [{ id: 201, awayTeam: 'Navy', homeTeam: 'Army', startDate: '2026-12-20T20:00:00.000Z' }]), {});

eq('url carries consensus book, season and week', actionNetworkUrl({ season: 2026, week: 15 }).includes('bookIds=15') && actionNetworkUrl({ season: 2026, week: 15 }).includes('season=2026'), true);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
