// The Public and Money bot players: follow the crowd (bets) and follow the money.
//
// Same shape as the Gemini bot (api/ai-bot.js) and run from the same
// hourly reminder job: same 48-hour window, same leagues, same "picks
// lock at kickoff, never change" database rules. No LLM: the picks come
// straight from Action Network consensus splits (api/money-picks.js).
//
// A game with no signal yet is skipped this hour, not guessed; the hourly
// job runs again and splits usually appear closer to kickoff.
// The database side is app_money_bot_state / app_money_bot_save_picks
// (migration signal_bots_public_and_money), which accept any non-Gemini bot.

import { fetchActionNetwork, matchSplitsToGames } from './action-network.js';
import { pickMoney } from './money-picks.js';

// Two signal bots share one feed and one run. Public follows the share of
// bets (what most people are betting); Money follows the share of money
// (bigger bets). Public never uses line movement: it has no signal, no pick.
export const SIGNAL_BOTS = [
  { name: 'Public', basis: 'bets', lineMove: false },
  { name: 'Money', basis: 'money', lineMove: true },
];
export const BOT_NAME = 'Money';
export const MONEY_BOT_WINDOW_HOURS = 48;

const hasLine = (g) => Boolean(g.homeSpread || g.awaySpread || g.overUnder != null);

/**
 * rpc(fn, args) -> data; loadSlates() -> [{ week, games }];
 * loadSplits({ season }) -> [parsed splits]. All injected so this is testable.
 */
const SPORTS = ['CFB', 'NFL'];

export async function runMoneyBot({
  rpc, loadSlates, loadSplits, secret, now = Date.now(), windowHours = MONEY_BOT_WINDOW_HOURS, bots = SIGNAL_BOTS,
} = {}) {
  // Games and splits are loaded once per sport (on first use), then each bot decides.
  const until = now + windowHours * 3600 * 1000;
  const slateCache = {};
  const splitCache = {};
  let splitsError = null;
  let splitsMatched = 0;
  const slatesFor = async (sport) => (slateCache[sport] ||= await loadSlates(sport));
  const splitsFor = async (sport) => {
    if (splitCache[sport]) return splitCache[sport];
    const slates = await slatesFor(sport);
    const season = slates.length ? Math.max(...slates.map((s) => s.year || 0).filter(Boolean)) : new Date().getFullYear();
    let splits = [];
    try {
      if (sport === 'NFL') {
        // NFL splits follow the real week number: one request per week that has a game about to start.
        const weeks = slates
          .filter((s) => (s.games || []).some((g) => { const ko = new Date(g.startDate).getTime(); return g.status !== 'FINAL' && ko > now && ko <= until; }))
          .map((s) => s.week);
        for (const week of weeks) splits.push(...(await loadSplits({ season, sport, week })));
      } else {
        splits = await loadSplits({ season, sport });
      }
    } catch (err) {
      // Action Network is unofficial and can break. Money falls back to line movement;
      // Public (no line movement) simply makes no picks.
      splitsError = String(err.message || err).slice(0, 160);
      // eslint-disable-next-line no-console
      console.warn('Signal bots: Action Network fetch failed:', splitsError);
    }
    const matched = matchSplitsToGames(splits, slates.flatMap((s) => s.games || []));
    splitsMatched += Object.keys(matched).length;
    return (splitCache[sport] = matched);
  };

  const results = {};
  for (const bot of bots) {
    try {
      results[bot.name] = await runOneBot({ bot, rpc, slatesFor, splitsFor, secret, now, until });
    } catch (err) {
      results[bot.name] = { bot: bot.name, error: String(err.message || err).slice(0, 160) };
    }
  }
  return { bots: results, splitsMatched, ...(splitsError ? { splitsError } : {}) };
}

async function runOneBot({ bot, rpc, slatesFor, splitsFor, secret, now, until }) {
  const state = await rpc('app_money_bot_state', { p_secret: secret, p_bot_name: bot.name });
  const leagues = (state?.leagues || []).filter((l) => SPORTS.includes(l.sport));
  if (!leagues.length) return { bot: bot.name, asked: 0, saved: 0, skipped: 0, note: 'not in any league' };

  let asked = 0;
  let saved = 0;
  let skipped = 0;
  const picks = [];
  const errors = [];

  for (const league of leagues) {
    const slates = await slatesFor(league.sport);
    const byGame = await splitsFor(league.sport);
    for (const slate of slates) {
      const picked = new Set((state.picked?.[`${league.id}:${slate.week}`] || []).map(String));
      const due = (slate.games || []).filter((g) => {
        const ko = new Date(g.startDate).getTime();
        return g.status !== 'FINAL' && hasLine(g) && ko > now && ko <= until && !picked.has(String(g.id));
      });
      const body = {};
      for (const game of due) {
        asked += 1;
        const pick = pickMoney(game, byGame[String(game.id)] || null, { basis: bot.basis, lineMove: bot.lineMove });
        if (!pick) { skipped += 1; continue; }
        body[game.id] = {
          ...(pick.spread ? { spread: pick.spread } : {}),
          ...(pick.total ? { total: pick.total } : {}),
        };
        picks.push({
          leagueId: league.id, week: slate.week, gameId: game.id,
          game: `${game.awayTeam} @ ${game.homeTeam}`,
          spread: pick.spread, total: pick.total,
          confidence: pick.confidence, source: pick.source, reason: pick.reason,
        });
      }
      if (!Object.keys(body).length) continue;
      try {
        saved += Number(await rpc('app_money_bot_save_picks', {
          p_secret: secret, p_bot_name: bot.name, p_league_id: league.id, p_week: slate.week, p_picks: body,
        })) || 0;
      } catch (err) {
        errors.push(`week ${slate.week}: ${String(err.message || err).slice(0, 120)}`);
      }
    }
  }
  return { bot: bot.name, asked, saved, skipped, picks, ...(errors.length ? { errors } : {}) };
}

/** Latest-season CFB slates straight from the saved game cache (same as ai-bot.js). */
export async function loadCfbSlates(sport = 'CFB') {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase URL / anon key are not set');
  const r = await fetch(`${url}/rest/v1/games_cache?sport=eq.${sport}&select=week,year,games&order=year.desc`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  if (!r.ok) throw new Error(`games lookup failed (${r.status})`);
  const rows = await r.json();
  const latest = rows.length ? Math.max(...rows.map((x) => x.year)) : null;
  return rows.filter((x) => x.year === latest).map((x) => ({ week: x.week, year: x.year, games: x.games || [] }));
}

export const loadActionNetworkSplits = ({ season, sport, week }) => fetchActionNetwork({ season, sport, week });
