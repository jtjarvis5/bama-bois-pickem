import { kickoffLabel } from '../src/utils/kickoff';
let failed = 0;
const eq = (name, got, want) => {
  const ok = got === want;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
eq('afternoon bowl in Central', kickoffLabel('2026-12-19T17:00:00.000Z'), 'Sat, Dec 19, 11:00 AM');
eq('late game stays on its Central date', kickoffLabel('2027-01-01T00:30:00.000Z'), 'Thu, Dec 31, 6:30 PM');
eq('bad date is empty', kickoffLabel('nope'), '');
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
