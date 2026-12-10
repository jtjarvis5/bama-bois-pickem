// EXPERIMENT (dry run): can Gemini + Google Search find public betting splits?
// Asks gemini-2.5-flash (search grounding is free only on 2.5 Flash / Flash-Lite,
// up to 500 requests a day) for the share of bets on each side of the spread for
// a week's games, with the web sources it used. Search grounding on the free tier
// was listed for 2.5 Flash / Flash-Lite only; ?model= tries others. Returns the raw answer so the
// numbers can be judged before anything builds on them. Nothing is saved.
//
// GET /api/ai-splits?week=16  (edge-cached for an hour)

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MODEL = () => process.env.GEMINI_SPLITS_MODEL || 'gemini-3.5-flash-lite';
// ?model= lets the experiment try each model; only these are accepted.
const ALLOWED = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.5-flash', 'gemini-4-hydrogen', 'gemini-3.5-flash'];

export function buildSplitsPrompt(games) {
  const list = games.map((g) => `- ${g.awayTeam} at ${g.homeTeam} (${g.startDate.slice(0, 10)}), home spread ${g.homeSpread}`).join('\n');
  return [
    'Use Google Search to find PUBLIC BETTING SPLITS for these college football games: the percent of bets (tickets)',
    'and, if shown, percent of money on each side of the point spread. Take numbers only from a betting-splits page you',
    'actually found (for example Action Network, SportsBettingDime, Covers, VSiN, DraftKings Network).',
    'If a number is not on a page you found, use null. Never estimate or invent numbers.',
    'Reply with JSON only, in the form:',
    '[{"game":"Away at Home","homeBetsPct":number|null,"awayBetsPct":number|null,"homeMoneyPct":number|null,"source":"site name or null"}]',
    '',
    list,
  ].join('\n');
}

/** Pulls the JSON array out of a grounded text answer (grounded answers can't be forced to JSON mode). */
export function parseSplits(text) {
  const m = String(text || '').match(/\[[\s\S]*\]/);
  if (!m) return [];
  try {
    const arr = JSON.parse(m[0]);
    const pct = (v) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null);
    return (Array.isArray(arr) ? arr : []).map((x) => ({
      game: String(x?.game || ''), homeBetsPct: pct(x?.homeBetsPct), awayBetsPct: pct(x?.awayBetsPct),
      homeMoneyPct: pct(x?.homeMoneyPct), source: x?.source ? String(x.source) : null,
    }));
  } catch { return []; }
}

export default async function handler(req, res) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY is not set' });
  const q = new URL(req.url || '/', 'http://x').searchParams;
  if (q.get('list')) {
    const lr = await fetch(`${GEMINI}?pageSize=200`, { headers: { 'x-goog-api-key': key } });
    const lj = await lr.json().catch(() => ({}));
    return res.status(lr.status).json({ models: (lj.models || []).map((m) => m.name.replace('models/', '')) , error: lj.error });
  }
  const week = Number(q.get('week'));
  const MODEL = () => (/^gemini-[a-z0-9.-]+$/.test(q.get('model') || '') ? q.get('model') : DEFAULT_MODEL());
  if (!Number.isInteger(week) || week < 0 || week > 22) return res.status(400).json({ error: 'week must be 0-22' });
  try {
    const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
    const gr = await fetch(`${url}/rest/v1/games_cache?sport=eq.CFB&week=eq.${week}&select=games&order=year.desc&limit=1`, { headers: { apikey: anon, Authorization: `Bearer ${anon}` } });
    const games = ((await gr.json())[0]?.games || []).filter((g) => g.status !== 'FINAL' && (g.homeSpread || g.awaySpread)).slice(0, 12);
    if (!games.length) return res.status(200).json({ week, splits: [], note: 'no games with a line' });

    const r = await fetch(`${GEMINI}/${MODEL()}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: buildSplitsPrompt(games) }] }], tools: [{ google_search: {} }] }),
    });
    const body = await r.text();
    if (!r.ok) throw new Error(`Gemini ${MODEL()} HTTP ${r.status}: ${body.slice(0, 200)}`);
    const json = JSON.parse(body);
    const cand = json.candidates?.[0];
    const text = (cand?.content?.parts || []).map((p) => p.text || '').join('');
    const sources = (cand?.groundingMetadata?.groundingChunks || []).map((c) => ({ title: c.web?.title, uri: c.web?.uri })).filter((s) => s.uri);
    res.setHeader('Cache-Control', 'public, s-maxage=3600');
    return res.status(200).json({
      week, model: MODEL(), asked: games.length, splits: parseSplits(text), searches: cand?.groundingMetadata?.webSearchQueries || [], sources, rawText: text.slice(0, 3000),
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: String(err.message || err).slice(0, 300) });
  }
}
