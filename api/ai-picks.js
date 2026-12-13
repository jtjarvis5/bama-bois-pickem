// AI bot picks (dry run): asks Google's Gemini API to pick every game on a
// week's slate and returns the picks. Nothing is saved yet.
//
// Only public game data is sent (teams, rankings, records, line, weather), never
// anyone's picks: free-tier Gemini content may be used by Google to improve its
// products. The key is GEMINI_API_KEY (Vercel env, not VITE_). The model is
// GEMINI_MODEL, default gemini-4-hydrogen, falling back to gemini-3.5-flash.
//
// GET /api/ai-picks?week=16   (CFB). Responses are cached at the edge for an
// hour so repeat visits don't spend free-tier quota.

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const PRIMARY_MODEL = () => process.env.GEMINI_MODEL || 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.5-flash';

const hasLine = (g) => Boolean(g.homeSpread || g.awaySpread || g.overUnder != null);
const rankText = (rank, record) => [rank ? `#${rank}` : null, record ? `(${record})` : null].filter(Boolean).join(' ');

/** One line per pickable game. Games with no line yet are left out. */
export function describeGames(games = [], { includeStarted = false } = {}) {
  return games
    .filter((g) => (includeStarted || g.status !== 'FINAL') && hasLine(g))
    .map((g) => {
      const bits = [
        `id ${g.id}: ${g.awayTeam} ${rankText(g.awayRank, g.awayRecord)} at ${g.homeTeam} ${rankText(g.homeRank, g.homeRecord)}`.replace(/\s+/g, ' '),
        `line: ${g.homeAbbr || g.homeTeam} ${g.homeSpread > 0 ? '+' : ''}${g.homeSpread}${g.overUnder != null ? `, total ${g.overUnder}` : ', no total'}`,
      ];
      if (g.openHomeSpread != null && g.openHomeSpread !== g.homeSpread) bits.push(`opened ${g.openHomeSpread}`);
      if (g.weather && !g.weather.dome) bits.push(`weather ${g.weather.temp}F, wind ${g.weather.wind} mph, rain ${g.weather.precip}%`);
      if (g.note) bits.push(`note: ${g.note}`);
      return bits.join(' | ');
    });
}

/**
 * needLocks: { spread, total } booleans. When true, Gemini also marks its single most
 * confident spread pick / total pick as the week's lock (a lock pays a bonus when it wins).
 */
export function buildPrompt(lines, { needLocks = {}, sport = 'CFB' } = {}) {
  const league = sport === 'NFL' ? 'NFL' : 'college football';
  const lockRules = [];
  if (needLocks.spread) lockRules.push('Set "spreadLock": true on exactly ONE game: your most confident spread pick. A lock pays a bonus if it wins, so choose carefully.');
  if (needLocks.total) lockRules.push('Set "totalLock": true on exactly ONE game that has a total: your most confident over/under pick.');
  return [
    `You are a ${league} handicapper in a friends pick'em. For each game below, pick the side against the spread`,
    '("home" or "away", judged against the home spread shown) and the total ("over" or "under").',
    'The home spread is the number added to the home score. Judge value against the line, not who wins outright.',
    'Use only the information given. Answer with JSON only: an array with one object per game id.',
    ...lockRules,
    '',
    ...lines,
  ].join('\n');
}

/** Keeps only valid picks for known game ids: one per game, valid sides, total only if the game has one. */
export function cleanPicks(raw, games, { includeStarted = false } = {}) {
  const byId = new Map(games.map((g) => [String(g.id), g]));
  const seen = new Set();
  const picks = [];
  let spreadLocked = false;
  let totalLocked = false;
  (Array.isArray(raw) ? raw : []).forEach((p) => {
    const id = String(p?.id);
    const g = byId.get(id);
    if (!g || seen.has(id) || (!includeStarted && g.status === 'FINAL') || !hasLine(g)) return;
    const spread = p.spread === 'home' || p.spread === 'away' ? p.spread : null;
    const total = g.overUnder != null && (p.total === 'over' || p.total === 'under') ? p.total : null;
    if (!spread && !total) return;
    seen.add(id);
    // At most one of each lock per batch; a lock needs a pick on that market.
    const spreadLock = spread && p.spreadLock === true && !spreadLocked;
    const totalLock = total && p.totalLock === true && !totalLocked;
    if (spreadLock) spreadLocked = true;
    if (totalLock) totalLocked = true;
    picks.push({
      id, game: `${g.awayTeam} @ ${g.homeTeam}`,
      ...(spread ? { spread } : {}), ...(total ? { total } : {}),
      ...(spreadLock ? { spreadLock: true } : {}), ...(totalLock ? { totalLock: true } : {}),
    });
  });
  return picks;
}

const SCHEMA = {
  type: 'ARRAY',
  items: {
    type: 'OBJECT',
    properties: {
      id: { type: 'STRING' },
      spread: { type: 'STRING', enum: ['home', 'away'] },
      total: { type: 'STRING', enum: ['over', 'under'] },
      spreadLock: { type: 'BOOLEAN' },
      totalLock: { type: 'BOOLEAN' },
    },
    required: ['id', 'spread'],
  },
};

async function callModel(model, prompt, key, fetchImpl, withThinking) {
  const body = {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: SCHEMA,
      ...(withThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
    },
  };
  const r = await fetchImpl(`${GEMINI}/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  if (!r.ok) {
    const err = new Error(`Gemini ${model} HTTP ${r.status}: ${text.slice(0, 200)}`);
    err.status = r.status;
    throw err;
  }
  const json = JSON.parse(text);
  const out = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '[]';
  return { picks: JSON.parse(out), usage: json.usageMetadata || null };
}

/** Primary model first; if it is unknown or unavailable to this key, one try on the fallback. */
export async function askGemini(prompt, { key, fetchImpl = fetch } = {}) {
  const primary = PRIMARY_MODEL();
  try {
    return { model: primary, ...(await callModel(primary, prompt, key, fetchImpl, true)) };
  } catch (err) {
    if (![400, 403, 404].includes(err.status) || primary === FALLBACK_MODEL) throw err;
    return { model: FALLBACK_MODEL, fellBackBecause: err.message, ...(await callModel(FALLBACK_MODEL, prompt, key, fetchImpl, false)) };
  }
}

/** Free-text answer (the weekly take). Same primary/fallback model rules as askGemini, no JSON schema. */
export async function askGeminiText(prompt, { key, fetchImpl = fetch } = {}) {
  const call = async (model, withThinking) => {
    const r = await fetchImpl(`${GEMINI}/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: { temperature: 1, ...(withThinking ? { thinkingConfig: { thinkingLevel: 'low' } } : {}) },
      }),
    });
    const body = await r.text();
    if (!r.ok) { const err = new Error(`Gemini ${model} HTTP ${r.status}: ${body.slice(0, 200)}`); err.status = r.status; throw err; }
    const json = JSON.parse(body);
    const text = json?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim() || '';
    return { model, text };
  };
  const primary = PRIMARY_MODEL();
  try {
    return await call(primary, true);
  } catch (err) {
    if (![400, 403, 404].includes(err.status) || primary === FALLBACK_MODEL) throw err;
    return call(FALLBACK_MODEL, false);
  }
}

async function loadWeek(week, sport = 'CFB') {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error('Supabase URL / anon key are not set');
  const r = await fetch(`${url}/rest/v1/games_cache?sport=eq.${sport}&week=eq.${week}&select=games,year&order=year.desc&limit=1`, {
    headers: { apikey: anon, Authorization: `Bearer ${anon}` },
  });
  if (!r.ok) throw new Error(`games lookup failed (${r.status})`);
  const rows = await r.json();
  return rows[0]?.games || [];
}

export default async function handler(req, res) {
  if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return res.status(405).json({ error: 'GET only' }); }
  const key = process.env.GEMINI_API_KEY;
  if (!key) return res.status(500).json({ error: 'GEMINI_API_KEY is not set' });
  const q = new URL(req.url || '/', 'http://x').searchParams;
  const week = Number(q.get('week'));
  const sport = q.get('sport') === 'NFL' ? 'NFL' : 'CFB';
  // backfill=1&date=YYYY-MM-DD: one-off admin catch-up for games already played that day.
  // Only teams, records, line and weather are sent, never scores. The caller saves the
  // picks through the admin audit trail, labeled as late.
  const backfill = q.get('backfill') === '1';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(q.get('date') || '') ? q.get('date') : null;
  if (!Number.isInteger(week) || week < 0 || week > 22) return res.status(400).json({ error: 'week must be 0-22' });
  try {
    let games = await loadWeek(week, sport);
    if (backfill && date) games = games.filter((g) => String(g.startDate || '').startsWith(date));
    const lines = describeGames(games, { includeStarted: backfill });
    if (!lines.length) { res.setHeader('Cache-Control', 'no-store'); return res.status(200).json({ week, picks: [], note: 'no games with a line yet' }); }
    const needLocks = backfill && games.length >= 4 ? { spread: true, total: true } : {};
    const result = await askGemini(buildPrompt(lines, { sport, needLocks }), { key });
    const picks = cleanPicks(result.picks, games, { includeStarted: backfill });
    res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=600');
    return res.status(200).json({
      week, sport, model: result.model, fellBackBecause: result.fellBackBecause, asked: lines.length, picks, usage: result.usage,
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: String(err.message || err).slice(0, 300) });
  }
}
