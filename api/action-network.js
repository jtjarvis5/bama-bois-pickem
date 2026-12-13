// Action Network public betting splits, the feed for the Public and Money bots.
//
// Why this file exists: the Gemini bot (api/ai-bot.js) picks on rank /
// record / line alone, and api/ai-splits.js asked Gemini + Google Search
// to *find* splits, which hallucinates and can't be graded. This is the
// opposite: one structured JSON feed, no LLM anywhere in the decision.
//
//   GET https://api.actionnetwork.com/web/v2/scoreboard/publicbetting/ncaaf
//       ?bookIds=15&periods=event&week=<week>&season=<season>
//
// Book 15 is Action Network's consensus line. Each side carries
//   bet_info: { tickets: { percent }, money: { percent } }
// under markets["15"].event.{spread,total,moneyline}.
//
// Verified live 2026-12-09 (bowl board, week 15 in Action Network's
// numbering): 41 games, but only 6 had non-zero *spread* splits, 10 had
// total splits and 15 had moneyline splits. Splits fill in closer to
// kickoff, and small bowl games may never get them. So a missing split is
// a normal outcome, not an error: the money bot skips that game this hour
// and tries again on the next hourly run (see api/money-bot.js).
//
// Two quirks baked in here, both observed live:
//  1. In the postseason the `week` param is ignored: every week value
//     returns the same current board (41 bowl games). So this module never
//     filters by week. The caller matches by team + kickoff date instead.
//  2. A market with no splits yet reports 0% bets / 0% money on *both*
//     sides. That is "no data", not "0% of the money". parseActionNetwork
//     turns a 0/0 market into null.
//
// This is an unofficial, undocumented endpoint: no key, no SLA, it can
// change or break. That is acceptable here because the bot is for
// comparison against the humans, not for an edge, and every failure just
// means "no money pick this hour". Poll it at most hourly, like the
// push-reminders job already does.

export const ACTION_NETWORK_BASE =
  'https://api.actionnetwork.com/web/v2/scoreboard/publicbetting/ncaaf';

const AN_SPORT = { CFB: 'ncaaf', NFL: 'nfl' };

export function actionNetworkUrl({ season, week, sport = 'CFB' }) {
  const qs = new URLSearchParams({
    bookIds: '15',
    periods: 'event',
    season: String(season),
    ...(week != null ? { week: String(week) } : {}),
  });
  return `${ACTION_NETWORK_BASE.replace(/ncaaf$/, AN_SPORT[sport] || 'ncaaf')}?${qs}`;
}

const pct = (v) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null);

/** One market (spread / total / moneyline) -> { side: { bets, money } } or null when both sides are 0/0 (no data yet). */
function parseMarket(outcomes = []) {
  const bySide = {};
  for (const o of outcomes) {
    if (!o || typeof o.side !== 'string') continue;
    bySide[o.side] = {
      bets: pct(o.bet_info?.tickets?.percent),
      money: pct(o.bet_info?.money?.percent),
      value: typeof o.value === 'number' ? o.value : null,
    };
  }
  const sides = Object.values(bySide);
  if (!sides.length) return null;
  // 0% / 0% on every side means "not published yet", not a real split.
  // Same if just one side reads 0/0: books pull a market once a game is underway, leaving
  // one side with numbers and the other empty. That is a half-market, never a real split.
  if (sides.some((s) => (s.bets ?? 0) === 0 && (s.money ?? 0) === 0)) return null;
  return bySide;
}

/**
 * Raw Action Network board -> one normalized split per game.
 * {
 *   actionNetworkId, awayTeam, homeTeam, startTime,
 *   spread: { home: {bets,money,value}, away: {...} } | null,
 *   total:  { over: {...}, under: {...} } | null,
 *   moneyline: { home: {...}, away: {...} } | null,
 * }
 * Team names are Action Network full names ("Army Black Knights");
 * matchSplitsToGames() is what maps them onto CFBD names ("Army").
 */
export function parseActionNetwork(raw) {
  const games = Array.isArray(raw?.games) ? raw.games : [];
  return games
    .map((g) => {
      const teams = {};
      (g.teams || []).forEach((t) => { teams[t.id] = t; });
      const away = teams[g.away_team_id] || {};
      const home = teams[g.home_team_id] || {};
      const event = g.markets?.['15']?.event || {};
      const spread = parseMarket(event.spread);
      const total = parseMarket(event.total);
      const moneyline = parseMarket(event.moneyline);
      return {
        actionNetworkId: g.id,
        awayTeam: away.full_name || away.display_name || null,
        homeTeam: home.full_name || home.display_name || null,
        awayDisplay: away.display_name || null,
        homeDisplay: home.display_name || null,
        startTime: g.start_time || null,
        spread: spread?.home && spread?.away ? { home: spread.home, away: spread.away } : null,
        total: total?.over && total?.under ? { over: total.over, under: total.under } : null,
        moneyline: moneyline?.home && moneyline?.away ? { home: moneyline.home, away: moneyline.away } : null,
      };
    })
    .filter((s) => s.awayTeam && s.homeTeam && s.startTime);
}

/** Fetch the current board and parse it. Season is e.g. 2026. Week is passed through but ignored by AN in the postseason. */
export async function fetchActionNetwork({ season, week, sport = 'CFB', fetchImpl = fetch } = {}) {
  const url = actionNetworkUrl({ season, week, sport });
  const r = await fetchImpl(url, { headers: { 'User-Agent': 'bama-bois-pickem/1.0 (private friends pick-em; hourly, read-only)' } });
  const text = await r.text();
  if (!r.ok) throw new Error(`Action Network HTTP ${r.status}: ${text.slice(0, 200)}`);
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('Action Network returned non-JSON');
  }
  return parseActionNetwork(json);
}

// --- matching Action Network teams to CFBD teams -------------------------

export function normalizeTeamName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\(.*?\)/g, ' ') // "Miami (FL)" -> "Miami"
    .replace(/&/g, ' and ')
    .replace(/\bst\.?\b/g, 'saint')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function teamKeys(anTeam) {
  return [anTeam.full_name, anTeam.display_name, anTeam.location, anTeam.abbr]
    .filter(Boolean)
    .map(normalizeTeamName)
    .filter(Boolean);
}

/**
 * Does a CFBD school name ("Army", "Kennesaw State", "Miami") match one
 * Action Network team object? CFBD uses the school name, AN uses
 * "Army Black Knights" / "Kennesaw State Owls", so a prefix / token-subset
 * match is the right test, not exact equality.
 */
export function teamMatches(cfbdName, anTeam) {
  const cfbd = normalizeTeamName(cfbdName);
  if (!cfbd) return false;
  return teamKeys(anTeam).some((key) => {
    if (!key) return false;
    if (key === cfbd) return true;
    if (key.startsWith(`${cfbd} `)) return true; // "army black knights"
    if (cfbd.startsWith(`${key} `)) return true;
    const cfbdTokens = cfbd.split(' ');
    const keyTokens = key.split(' ');
    return cfbdTokens.every((t) => keyTokens.includes(t)); // "kennesaw state" in "kennesaw state owls"
  });
}

/**
 * Match normalized splits onto CFBD games (the objects in games_cache).
 * Returns { [cfbdGameId]: split }. A game matches when both teams match
 * and kickoff is within 24h (usually the exact same timestamp). Unmatched
 * games simply get no entry: no split, no money pick.
 */
export function matchSplitsToGames(splits = [], games = []) {
  const out = {};
  for (const game of games) {
    const ko = new Date(game.startDate).getTime();
    let best = null;
    let bestDiff = Infinity;
    for (const split of splits) {
      const sKo = new Date(split.startTime).getTime();
      if (!Number.isFinite(ko) || !Number.isFinite(sKo)) continue;
      const diff = Math.abs(sKo - ko);
      if (diff > 24 * 3600 * 1000) continue;
      // split.awayTeam / homeTeam are full names; teamMatches handles the mascot suffix.
      const awayOk = teamMatches(game.awayTeam, { full_name: split.awayTeam, display_name: split.awayDisplay });
      const homeOk = teamMatches(game.homeTeam, { full_name: split.homeTeam, display_name: split.homeDisplay });
      if (!awayOk || !homeOk) continue;
      if (diff < bestDiff) { best = split; bestDiff = diff; }
    }
    if (best) out[String(game.id)] = best;
  }
  return out;
}
