import { runBot } from '../api/ai-bot.js';
import { buildPrompt, cleanPicks } from '../api/ai-picks.js';
import { runTakes, buildTakePrompt, checkTake } from '../api/ai-take.js';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const now = Date.parse('2026-12-10T12:00:00Z');
const hrs = (h) => new Date(now + h * 3600e3).toISOString();
const g = (id, h) => ({ id, awayTeam: `A${id}`, homeTeam: `H${id}`, homeAbbr: `H${id}`, homeSpread: -3, awaySpread: 3, overUnder: 50, status: 'UPCOMING', startDate: hrs(h) });

// --- prompt and cleaning ---
eq('no lock text when locks are not needed', buildPrompt(['x']).includes('Lock'), false);
eq('lock text when needed', [buildPrompt(['x'], { needLocks: { spread: true } }).includes('spreadLock'), buildPrompt(['x'], { needLocks: { spread: true } }).includes('totalLock')], [true, false]);
const games = [g(1, 5), g(2, 6)];
const cleaned = cleanPicks([
  { id: '1', spread: 'home', total: 'over', spreadLock: true, totalLock: true },
  { id: '2', spread: 'away', total: 'under', spreadLock: true, totalLock: true },
], games);
eq('only one of each lock survives, first wins', cleaned.map((p) => [p.id, !!p.spreadLock, !!p.totalLock]), [['1', true, true], ['2', false, false]]);
eq('a lock needs a pick on that market', cleanPicks([{ id: '1', spread: 'home', totalLock: true }], games)[0].totalLock, undefined);

// --- bot saves locks only on the first batch of a big-enough slate ---
const slate = (n) => [{ week: 15, games: Array.from({ length: n }, (_, i) => g(i + 1, 5 + i)) }];
const runBotWith = async (state, slates, ask) => {
  const saves = []; const prompts = [];
  await runBot({ secret: 's', now, rpc: async (fn, a) => { if (fn === 'app_bot_state') return state; saves.push(a); return 1; }, loadSlates: async () => slates,
    ask: async (p) => { prompts.push(p); return ask(p); } });
  return { saves, prompts };
};
const lockAsk = async () => ({ model: 'm', picks: [{ id: '1', spread: 'home', total: 'over', spreadLock: true, totalLock: true }, { id: '2', spread: 'away', total: 'under' }] });
let r = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: {} }, slate(6), lockAsk);
eq('first batch: locks saved', r.saves[0].p_picks['1'], { spread: 'home', total: 'over', spreadLock: true, totalLock: true });
eq('first batch: prompt asks for locks', r.prompts[0].includes('spreadLock') && r.prompts[0].includes('totalLock'), true);
r = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: { '1:15': { spread: true, total: true } } }, slate(6), lockAsk);
eq('week already locked: no lock asked or saved', [r.prompts[0].includes('Lock'), r.saves[0].p_picks['1']], [false, { spread: 'home', total: 'over' }]);
r = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: {} }, slate(3), lockAsk);
eq('under 4 games: no locks', [r.prompts[0].includes('Lock'), r.saves[0].p_picks['1']], [false, { spread: 'home', total: 'over' }]);
r = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: { '1:15': { spread: true, total: false } } }, slate(6), lockAsk);
eq('only the missing lock is requested', [r.prompts[0].includes('spreadLock'), r.prompts[0].includes('totalLock'), r.saves[0].p_picks['1'].totalLock, r.saves[0].p_picks['1'].spreadLock], [false, true, true, undefined]);

// --- locks are chosen from the whole slate, not only the next 48 hours ---
{
  const week = [{ week: 15, games: [g(1, 5), g(2, 6), g(3, 90), g(4, 120), g(5, 150), { ...g(6, -3) }, { ...g(7, 100), homeSpread: 0, awaySpread: 0, overUnder: null }] }];
  const ids = (p) => [...p.matchAll(/id (\d+):/g)].map((m) => m[1]);
  let x = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: {} }, week,
    async () => ({ model: 'm', picks: [{ id: '4', spread: 'home', total: 'over', spreadLock: true, totalLock: true }] }));
  eq('locks open: prompt has every unstarted game with a line', ids(x.prompts[0]), ['1', '2', '3', '4', '5']);
  eq('a lock can land on a game days away', x.saves[0].p_picks['4'], { spread: 'home', total: 'over', spreadLock: true, totalLock: true });
  x = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: { '1:15': { spread: true, total: true } } }, week, lockAsk);
  eq('locks set: back to the 48h window', ids(x.prompts[0]), ['1', '2']);
  x = await runBotWith({ leagues: [{ id: 1, sport: 'CFB' }], picked: {}, locks: {} }, [{ week: 16, games: [g(1, 90), g(2, 100), g(3, 110), g(4, 120)] }], lockAsk);
  eq('a week with nothing inside 48h is left alone', x.prompts.length, 0);
}

// --- NFL league: NFL slate, NFL wording ---
{
  const asked = [];
  const sports = [];
  await runBot({ secret: 's', now,
    rpc: async (fn, a) => (fn === 'app_bot_state' ? { leagues: [{ id: 7, sport: 'NFL' }], picked: {}, locks: {} } : (asked.push(a), 1)),
    loadSlates: async (sport) => { sports.push(sport); return slate(6); },
    ask: async (p) => { asked.push(p); return { model: 'm', picks: [{ id: '1', spread: 'home' }] }; } });
  eq('NFL league loads NFL slates and says NFL in the prompt', [sports, asked[0].includes('NFL handicapper'), asked[1].p_league_id], [['NFL'], true, 7]);
}

// --- the weekly take ---
eq('take check rejects links and tiny text', [checkTake('ok'), checkTake('x'.repeat(80) + ' https://a.b')], [null, null]);
eq('take check keeps real text', checkTake(' ' + 'Nick, that lock was a crime. '.repeat(4) + ' ').length > 60, true);
eq('prompt carries the recap and the rules', [buildTakePrompt('RECAP BODY', 'Bama Bois').includes('RECAP BODY'), buildTakePrompt('x').includes('no slurs') || buildTakePrompt('x').includes('slurs')], [true, true]);
const calls = [];
const rpcT = async (fn, a) => {
  calls.push([fn, a]);
  if (fn === 'app_take_targets') return [{ league_id: 1, week: 15, league_name: 'Bama Bois' }, { league_id: 1, week: 16, league_name: 'Bama Bois' }];
  if (fn === 'app_take_league_picks') return { members: ['Jack', 'Gemini'], rows: [{ user_name: 'Jack', week: '15', picks: {} }] };
  return true;
};
const out = await runTakes({
  secret: 's', rpc: rpcT, loadSlates: async () => [{ week: 15, games: [] }],
  build: ({ week }) => (week === 15 ? { text: 'recap week 15' } : null),
  ask: async () => ({ model: 'm', text: 'Jack, your picks smell like a locker room. '.repeat(3) }),
});
eq('writes the week with a recap and skips the one without', [out.written, out.errors], [1, ['week 16: no recap']]);
eq('saves through the secret RPC', calls.filter(([f]) => f === 'app_save_gemini_take').map(([, a]) => [a.p_league_id, a.p_week, a.p_model]), [[1, 15, 'm']]);
eq('take prompt says NFL for NFL leagues', [buildTakePrompt('x', 'L', 'NFL').includes('NFL pick'), buildTakePrompt('x', 'L').includes('college football pick')], [true, true]);
eq('nothing to do is quiet', (await runTakes({ secret: 's', rpc: async () => [], loadSlates: async () => [], ask: async () => ({}) })).note, 'nothing to write');

// --- the committed recap bundle must match src/utils/recap.js ---
execSync('esbuild src/utils/recap.js --bundle --format=esm --platform=node --outfile=/tmp/_recap.check.mjs --log-level=error');
eq('api/_recap.bundle.mjs is up to date (run npm run build:recap)', readFileSync('/tmp/_recap.check.mjs', 'utf8') === readFileSync('api/_recap.bundle.mjs', 'utf8'), true);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
