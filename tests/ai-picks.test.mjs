import { describeGames, buildPrompt, cleanPicks, askGemini } from '../api/ai-picks.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const games = [
  { id: 1, awayTeam: 'Iowa', homeTeam: 'Tennessee', homeAbbr: 'TENN', homeSpread: -4, awaySpread: 4, overUnder: 37, homeRank: 9, status: 'UPCOMING' },
  { id: 2, awayTeam: 'Boise State', homeTeam: 'Texas', homeAbbr: 'TEX', homeSpread: -21, awaySpread: 21, overUnder: null, status: 'UPCOMING' },
  { id: 3, awayTeam: 'A', homeTeam: 'B', homeSpread: 0, awaySpread: 0, overUnder: null, status: 'UPCOMING' },
  { id: 4, awayTeam: 'C', homeTeam: 'D', homeSpread: -3, awaySpread: 3, overUnder: 40, status: 'FINAL' },
];
const lines = describeGames(games);
eq('no-line and final games are left out', lines.length, 2);
eq('line text', lines[0].includes('line: TENN -4, total 37') && lines[1].includes('no total'), true);
eq('prompt carries the games', buildPrompt(lines).includes('id 1: Iowa'), true);

const cleaned = cleanPicks([
  { id: '1', spread: 'home', total: 'over' },
  { id: '1', spread: 'away', total: 'under' },     // duplicate id
  { id: '2', spread: 'away', total: 'over' },      // no total line: total dropped
  { id: '3', spread: 'home' },                     // no line
  { id: '4', spread: 'home' },                     // final
  { id: '99', spread: 'home' },                    // unknown game
  { id: '1', spread: 'sideways' },
], games);
eq('only valid picks survive', cleaned.map((p) => [p.id, p.spread, p.total ?? null]), [['1', 'home', 'over'], ['2', 'away', null]]);
eq('garbage input is an empty list', cleanPicks({ nope: true }, games), []);

// model fallback
const calls = [];
const fetchImpl = async (url) => {
  calls.push(url);
  if (url.includes('gemini-4-hydrogen')) return { ok: false, status: 404, text: async () => 'model not found' };
  return { ok: true, status: 200, text: async () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '[{"id":"1","spread":"home","total":"over"}]' }] } }], usageMetadata: { totalTokenCount: 5 } }) };
};
const r = await askGemini('p', { key: 'k', fetchImpl });
eq('falls back to the second model on 404', [r.model, calls.length, r.picks.length], ['gemini-3.5-flash', 2, 1]);
const bad = async () => ({ ok: false, status: 429, text: async () => 'quota' });
let msg = '';
try { await askGemini('p', { key: 'k', fetchImpl: bad }); } catch (e) { msg = e.message; }
eq('rate limit is not retried on another model', msg.startsWith('Gemini gemini-4-hydrogen HTTP 429'), true);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
