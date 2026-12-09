import { buildSplitsPrompt, parseSplits } from '../api/ai-splits.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
eq('prompt lists games and forbids guessing', (() => {
  const p = buildSplitsPrompt([{ awayTeam: 'Iowa', homeTeam: 'Tennessee', startDate: '2026-12-19T17:00:00Z', homeSpread: -4 }]);
  return [p.includes('Iowa at Tennessee (2026-12-19)'), p.includes('Never estimate or invent')];
})(), [true, true]);
eq('parses a fenced answer, drops out-of-range numbers', parseSplits('```json\n[{"game":"A at B","homeBetsPct":62,"awayBetsPct":38,"homeMoneyPct":140,"source":"Action Network"}]\n```'),
  [{ game: 'A at B', homeBetsPct: 62, awayBetsPct: 38, homeMoneyPct: null, source: 'Action Network' }]);
eq('nulls stay null', parseSplits('[{"game":"A at B","homeBetsPct":null,"awayBetsPct":null,"homeMoneyPct":null,"source":null}]')[0].source, null);
eq('no JSON is an empty list', parseSplits('Sorry, I could not find that.'), []);
eq('broken JSON is an empty list', parseSplits('[{"game": '), []);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
