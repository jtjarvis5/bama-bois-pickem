// Public read endpoint for the money bot's reasoning, for the UI and
// for debugging. No picks, no auth, no keys: it fetches the Action
// Network board, matches it onto the week's CFBD slate from games_cache,
// and returns the splits the bots saw (or would see).
//
// GET /api/money-splits?week=16   (CFB, edge-cached for an hour)
// Response: { week, season, games: [{ id, awayTeam, homeTeam, startDate,
//   spread: { home: {bets,money}, away: {...} } | null,
//   total: { over: {...}, under: {...} } | null, source }] }
//
// This is *current* splits, not the splits at pick time: splits move,
// so a game the bots picked yesterday may show slightly different numbers
// today. The pick-time reason lives in the hourly job's response
// (api/push-reminders.js -> bot.money.picks[].reason). Label it that way
// in the UI; do not present these numbers as what the bots saw when it picked.

import { fetchActionNetwork, matchSplitsToGames } from './action-network.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'GET only' }); }
  const q = new URL(req.url || '/', 'http://x').searchParams;
  const week = Number(q.get('week'));
  const sport = q.get('sport') === 'NFL' ? 'NFL' : 'CFB';
  if (!Number.isInteger(week) || week < 0 || week > 22) return res.status(400).json({ error: 'week must be 0-22' });
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) return res.status(500).json({ error: 'Supabase URL / anon key are not set' });
  try {
    const r = await fetch(`${url}/rest/v1/games_cache?sport=eq.${sport}&week=eq.${week}&select=games,year&order=year.desc&limit=1`, {
      headers: { apikey: anon, Authorization: `Bearer ${anon}` },
    });
    if (!r.ok) throw new Error(`games lookup failed (${r.status})`);
    const rows = await r.json();
    const games = rows[0]?.games || [];
    const season = rows[0]?.year || new Date().getFullYear();
    const splits = await fetchActionNetwork({ season, week: sport === 'NFL' ? week : undefined, sport });
    const byGame = matchSplitsToGames(splits, games);
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=600');
    return res.status(200).json({
      week, season, source: 'action-network',
      games: games.map((g) => {
        const s = byGame[String(g.id)];
        return {
          id: g.id, awayTeam: g.awayTeam, homeTeam: g.homeTeam, startDate: g.startDate,
          spread: s?.spread || null, total: s?.total || null,
        };
      }),
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: String(err.message || err).slice(0, 300) });
  }
}
