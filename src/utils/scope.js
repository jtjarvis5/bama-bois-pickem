import { FIRST_BOWL_WEEK } from './weekLabel.js';

// Standings and stats can look at the whole season or just bowl season
// (weeks 16+). Bowls-only lets someone who joined late, like a member back for
// bowls, be compared fairly without a pile of zeros from earlier weeks.

export const SCOPES = { season: 'Full season', bowls: 'Bowls only' };

export function scopeSeason(seasonPicks = [], gamesByWeek = {}, scope = 'season') {
  if (scope !== 'bowls') return { seasonPicks, gamesByWeek };
  const inScope = (w) => Number(w) >= FIRST_BOWL_WEEK;
  const games = {};
  Object.keys(gamesByWeek).forEach((w) => { if (inScope(w)) games[w] = gamesByWeek[w]; });
  return {
    seasonPicks: seasonPicks.filter((p) => inScope(p.week)),
    gamesByWeek: games,
  };
}
