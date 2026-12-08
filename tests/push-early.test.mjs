import { buildEarlyMessage, runEarlyReminders } from '../api/push-reminders.js';
let failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : ` (got ${JSON.stringify(got)}, want ${JSON.stringify(want)})`}`);
  if (!ok) failed += 1;
};
const row = (o = {}) => ({ endpoint: 'e1', p256dh: 'p', auth: 'a', leagues: 'Bama Bois', week: 17, stage_key: 'CFB-2026-17',
  missing: 16, total: 16, next_kickoff: '2026-12-21T16:00:00Z', ...o });

eq('title names the bowl stage', buildEarlyMessage(row()).title, 'Bowls 2 picks are open — Bama Bois');
eq('nothing picked yet', buildEarlyMessage(row()).body, '16 games to pick. First kickoff Mon 10:00 AM.');
eq('partly picked', buildEarlyMessage(row({ missing: 5 })).body, '5 of 16 games still need your pick. First kickoff Mon 10:00 AM.');

const calls = [];
const rpc = async (fn, args) => {
  calls.push([fn, args]);
  if (fn === 'app_push_early_targets') return [row(), row({ endpoint: 'dead' }), row({ endpoint: 'bad' }), row({ endpoint: 'e2', week: 18, stage_key: 'CFB-2026-18' })];
  return null;
};
const send = async (sub) => {
  if (sub.endpoint === 'dead') throw Object.assign(new Error('gone'), { statusCode: 410 });
  if (sub.endpoint === 'bad') throw new Error('boom');
};
const res = await runEarlyReminders({ rpc, send, secret: 's' });
eq('counts', res, { targets: 4, sent: 2, pruned: 1, failed: 1 });
const marks = calls.filter(([f]) => f === 'app_push_mark_early').map(([, a]) => [a.p_key, a.p_endpoints]);
eq('each stage marked with only its sent devices', marks, [['CFB-2026-17', ['e1']], ['CFB-2026-18', ['e2']]]);
eq('dead device pruned', calls.some(([f, a]) => f === 'app_push_prune' && a.p_endpoints[0] === 'dead'), true);
console.log(failed ? `${failed} FAILED` : 'ALL PASS');
process.exit(failed ? 1 : 0);
