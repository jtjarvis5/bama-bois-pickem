import { isLinePending, lineMove } from '../src/utils/lineStatus';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const base = { homeAbbr: 'ALA', status: 'UPCOMING', homeSpread: -7, awaySpread: 7, overUnder: 50 };
eq('real line is not pending', isLinePending(base), false);
eq('no line is pending', isLinePending({ ...base, homeSpread: 0, awaySpread: 0, overUnder: null }), true);
eq('total only is not pending', isLinePending({ ...base, homeSpread: 0, awaySpread: 0 }), false);
eq('final game is never pending', isLinePending({ status: 'FINAL', homeSpread: 0, awaySpread: 0, overUnder: null }), false);
eq('no open line, no move', lineMove(base), null);
eq('small move ignored', lineMove({ ...base, openHomeSpread: -6, openOverUnder: 49 }), null);
eq('big spread move flagged', lineMove({ ...base, homeSpread: -10.5, awaySpread: 10.5, openHomeSpread: -7, openOverUnder: 50 })?.text,
  'Line moved since it opened: ALA -7 → -10.5');
eq('big total move flagged', lineMove({ ...base, overUnder: 44, openHomeSpread: -7, openOverUnder: 50 })?.text,
  'Line moved since it opened: O/U 50 → 44');
eq('final game has no move note', lineMove({ ...base, status: 'FINAL', openHomeSpread: -1 }), null);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
