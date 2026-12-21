// The "Gemini" bot player. Run from the hourly reminder job: for every game
// that kicks off in the next 48 hours, has a betting line, and the bot has not
// picked yet, ask Gemini and save its picks. The first time in a week (locks not set yet) it
// picks every remaining game on the slate at once so its locks are chosen from the whole week. Picks are made before kickoff and
// can never change afterwards (the database refuses started games and
// already-picked ones), so the bot can't pick with hindsight.
//
// Uses the same shared secret as the push job (PUSH_SECRET) to call the
// bot-only database functions app_bot_state / app_bot_save_picks.

import { MIN_LOCK_GAMES } from './lock-rule.js';
import { describeGames, buildPrompt, cleanPicks, askGemini } from './ai-picks.js';

export const BOT_WINDOW_HOURS = 48;
const SPORTS = ['CFB', 'NFL'];

const hasLine = (g) => Boolean(g.homeSpread || g.awaySpread || g.overUnder != null);

/**
 * rpc(fn, args) -> data; loadSlates() -> [{ week, games }] (latest season, CFB);
 * ask(prompt) -> { model, picks } . All injected so this is testable.
 */
export async function runBot({ rpc, loadSlates, ask, secret, now = Date.now(), windowHours = BOT_WINDOW_HOURS }) {
  const state = await rpc('app_bot_state', { p_secret: secret });
  const leagues = (state?.leagues || []).filter((l) => SPORTS.includes(l.sport));
  if (!leagues.length) return { asked: 0, saved: 0, note: 'no bot leagues' };

  const slatesBySport = {};
  for (const sport of new Set(leagues.map((l) => l.sport))) slatesBySport[sport] = await loadSlates(sport);
  const until = now + windowHours * 3600 * 1000;
  let asked = 0;
  let saved = 0;
  const errors = [];

  for (const league of leagues) {
    for (const slate of slatesBySport[league.sport] || []) {
      const picked = new Set((state.picked?.[`${league.id}:${slate.week}`] || []).map(String));
      const open = (slate.games || []).filter((g) => {
        const ko = new Date(g.startDate).getTime();
        return g.status !== 'FINAL' && hasLine(g) && ko > now && !picked.has(String(g.id));
      });
      let due = open.filter((g) => new Date(g.startDate).getTime() <= until);
      if (!due.length) continue;
      try {
        // Locks: one spread lock and one total lock per week, only on slates big enough for locks
        // (same rule as the app). While a lock is still open, Gemini is shown the WHOLE rest of the
        // slate (every unstarted game with a line, not just the next 48 hours) and picks all of it,
        // so it locks its best games of the week instead of whatever happens to kick off first.
        const had = state.locks?.[`${league.id}:${slate.week}`] || {};
        const locksOn = (slate.games || []).length >= MIN_LOCK_GAMES;
        const needLocks = locksOn ? { spread: !had.spread, total: !had.total } : {};
        if (needLocks.spread || needLocks.total) due = open;
        const result = await ask(buildPrompt(describeGames(due), { needLocks, sport: league.sport }));
        const picks = cleanPicks(result.picks, due);
        asked += due.length;
        if (!picks.length) continue;
        const body = Object.fromEntries(picks.map((p) => [p.id, {
          ...(p.spread ? { spread: p.spread } : {}), ...(p.total ? { total: p.total } : {}),
          ...(needLocks.spread && p.spreadLock ? { spreadLock: true } : {}),
          ...(needLocks.total && p.totalLock ? { totalLock: true } : {}),
        }]));
        saved += Number(await rpc('app_bot_save_picks', { p_secret: secret, p_league_id: league.id, p_week: slate.week, p_picks: body })) || 0;
      } catch (err) {
        errors.push(`week ${slate.week}: ${String(err.message || err).slice(0, 120)}`);
      }
    }
  }
  return { asked, saved, ...(errors.length ? { errors } : {}) };
}

/** Latest-season slates for a sport (CFB by default) straight from the saved game cache. */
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
  return rows.filter((x) => x.year === latest).map((x) => ({ week: x.week, games: x.games || [] }));
}

export const askForBot = (prompt) => askGemini(prompt, { key: process.env.GEMINI_API_KEY });
