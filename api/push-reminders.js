// Reminder job: nudges members who still have unpicked games kicking off soon
// (default: within the next 5 hours; override with ?hours=N, 1-96). Meant to be
// called hourly by a free scheduler such as cron-job.org with the header
//   Authorization: Bearer <CRON_SECRET>
// A device is nudged at most once per 6 hours. Bowl stages also get one early
// "picks are open" nudge per device the day before the stage's first kickoff.
// The same call also lets the Gemini bot player pick upcoming games (api/ai-bot.js). See sql/06_push.sql.
//
// Environment variables (Vercel > Settings > Environment Variables):
//   PUSH_SECRET         same long string you put in sql/06_push.sql
//   VAPID_PUBLIC_KEY    from `npx web-push generate-vapid-keys`
//   VAPID_PRIVATE_KEY   from the same command (keep private)
//   VAPID_SUBJECT       mailto:you@example.com
//   CRON_SECRET         any long random string; the scheduler sends it as a Bearer token
//   SUPABASE_URL / SUPABASE_ANON_KEY   optional: fall back to the VITE_ ones the site already has
//   PUSH_TIMEZONE       optional, default America/Chicago
//   PUSH_WINDOW_HOURS   optional, default 5

import { runBot, loadCfbSlates, askForBot } from './ai-bot.js';
import { runTakes, askForTake } from './ai-take.js';
import { runMoneyBot, loadCfbSlates as loadMoneySlates, loadActionNetworkSplits } from './money-bot.js';

const TZ = () => process.env.PUSH_TIMEZONE || 'America/Chicago';

export function buildMessage(row) {
  const n = row.missing;
  const when = new Date(row.next_kickoff).toLocaleString('en-US', {
    timeZone: TZ(), weekday: 'short', hour: 'numeric', minute: '2-digit',
  });
  return {
    title: `Picks due${row.leagues ? ` — ${row.leagues}` : ''}`,
    body: `${n} game${n === 1 ? ' still needs' : 's still need'} your pick. First kickoff ${when}.`,
    url: '/',
  };
}

const FIRST_BOWL_WEEK = 16;
const stageName = (week) => (week >= FIRST_BOWL_WEEK ? `Bowls ${week - FIRST_BOWL_WEEK + 1}` : `Week ${week}`);

/** The "a new stage is about to start" nudge, sent the day before its first kickoff. */
export function buildEarlyMessage(row) {
  const when = new Date(row.next_kickoff).toLocaleString('en-US', {
    timeZone: TZ(), weekday: 'short', hour: 'numeric', minute: '2-digit',
  });
  const name = stageName(row.week);
  const m = row.missing;
  const t = row.total;
  return {
    title: `${name} picks are open${row.leagues ? ` — ${row.leagues}` : ''}`,
    body: m === t
      ? `${t} games to pick. First kickoff ${when}.`
      : `${m} of ${t} games still need your pick. First kickoff ${when}.`,
    url: '/',
  };
}

/**
 * Early reminders: once per device per bowl stage, the day before the stage's
 * first kickoff (the database only returns rows between 8am and 9pm Central).
 */
export async function runEarlyReminders({ rpc, send, secret, hours = 40 }) {
  const rows = (await rpc('app_push_early_targets', { p_secret: secret, p_hours: hours })) || [];
  const sentByStage = {};
  const dead = [];
  let failed = 0;
  for (const row of rows) {
    try {
      await send(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(buildEarlyMessage(row)),
      );
      (sentByStage[row.stage_key] ||= []).push(row.endpoint);
    } catch (err) {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) dead.push(row.endpoint);
      else failed += 1;
    }
  }
  let sent = 0;
  for (const [key, endpoints] of Object.entries(sentByStage)) {
    await rpc('app_push_mark_early', { p_secret: secret, p_endpoints: endpoints, p_key: key });
    sent += endpoints.length;
  }
  if (dead.length) await rpc('app_push_prune', { p_secret: secret, p_endpoints: dead });
  return { targets: rows.length, sent, pruned: dead.length, failed };
}

/** rpc(fn, args) -> data; send(subscription, payloadString) -> promise. Both injected so this is testable. */
export async function runReminders({ rpc, send, secret, hours = 5 }) {
  const rows = (await rpc('app_push_targets', { p_secret: secret, p_hours: hours })) || [];
  const sent = [];
  const dead = [];
  let failed = 0;
  for (const row of rows) {
    try {
      await send(
        { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
        JSON.stringify(buildMessage(row)),
      );
      sent.push(row.endpoint);
    } catch (err) {
      if (err && (err.statusCode === 404 || err.statusCode === 410)) dead.push(row.endpoint);
      else failed += 1;
    }
  }
  if (sent.length) await rpc('app_push_mark_sent', { p_secret: secret, p_endpoints: sent });
  if (dead.length) await rpc('app_push_prune', { p_secret: secret, p_endpoints: dead });
  return { targets: rows.length, sent: sent.length, pruned: dead.length, failed };
}

async function supabaseRpc(fn, args) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !key) throw new Error('Supabase URL / anon key are not set');
  const r = await fetch(`${url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', apikey: key, Authorization: `Bearer ${key}` },
    body: JSON.stringify(args),
  });
  const body = await r.text();
  if (!r.ok) throw new Error(`${fn} failed (${r.status}): ${body.slice(0, 200)}`);
  return body ? JSON.parse(body) : null;
}

export default async function handler(req, res) {
  const cron = process.env.CRON_SECRET;
  if (!cron) return res.status(500).json({ error: 'CRON_SECRET is not set' });
  if (req.headers.authorization !== `Bearer ${cron}`) return res.status(401).json({ error: 'unauthorized' });

  const { PUSH_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } = process.env;
  if (!PUSH_SECRET || !VAPID_PUBLIC_KEY || !VAPID_PRIVATE_KEY || !VAPID_SUBJECT) {
    return res.status(500).json({ error: 'PUSH_SECRET and the VAPID_* variables must all be set' });
  }
  try {
    const { default: webpush } = await import('web-push');
    webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);
    const asked = Number(new URL(req.url || '/', 'http://x').searchParams.get('hours'));
    const hours = Number.isFinite(asked) && asked >= 1 && asked <= 96 ? Math.floor(asked) : Number(process.env.PUSH_WINDOW_HOURS) || 5;
    const send = (sub, payload) => webpush.sendNotification(sub, payload, { TTL: 6 * 3600 });
    const result = await runReminders({ hours, rpc: supabaseRpc, send, secret: PUSH_SECRET });
    // Imminent reminders first; a device that just got one is skipped by the
    // early run (shared cooldown) and picked up on a later hourly call.
    let early = { targets: 0, sent: 0, pruned: 0, failed: 0 };
    try {
      early = await runEarlyReminders({ rpc: supabaseRpc, send, secret: PUSH_SECRET });
    } catch (err) {
      early = { error: String(err.message || err).slice(0, 200) };
    }
    // The Gemini bot player picks games that are about to start (never breaks reminders).
    let bot = null;
    if (process.env.GEMINI_API_KEY) {
      try {
        bot = await runBot({ rpc: supabaseRpc, loadSlates: loadCfbSlates, ask: askForBot, secret: PUSH_SECRET });
      } catch (err) {
        bot = { error: String(err.message || err).slice(0, 200) };
      }
    }
    // The Public and Money bots: same hourly run, same 48h window, picks where
    // the money is from Action Network splits (no LLM, no key needed).
    // Needs sql/07_money_bot.sql run once in Supabase first; until then
    // it fails cleanly here and reminders still go out.
    let moneyBot = null;
    try {
      moneyBot = await runMoneyBot({
        rpc: supabaseRpc, loadSlates: loadMoneySlates, loadSplits: loadActionNetworkSplits, secret: PUSH_SECRET,
      });
    } catch (err) {
      moneyBot = { error: String(err.message || err).slice(0, 200) };
    }
    // Gemini's trash-talk weekly take (once a week is final). Never breaks reminders.
    let take = null;
    if (process.env.GEMINI_API_KEY) {
      try {
        take = await runTakes({ rpc: supabaseRpc, loadSlates: loadCfbSlates, ask: askForTake, secret: PUSH_SECRET });
      } catch (err) {
        take = { error: String(err.message || err).slice(0, 200) };
      }
    }
    return res.status(200).json({ ...result, early, bot, moneyBot, take });
  } catch (err) {
    return res.status(500).json({ error: String(err.message || err).slice(0, 300) });
  }
}
