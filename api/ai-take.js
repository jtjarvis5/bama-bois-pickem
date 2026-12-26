// Gemini's weekly take: a trash-talking recap written by the Gemini bot player.
//
// Runs from the hourly job. For each league-week where Gemini played, every game is final
// and no take exists yet, it builds the normal recap text (the same numbers as the Stats tab,
// via the bundled src/utils/recap.js) and asks Gemini to roast the group with it. Saved once
// per league-week (the database refuses a second one). Members see it on the standings page;
// the admin can copy it from the Recap tab.
//
// Privacy: this sends member first names, weekly points and results to Google. On the free
// tier Google may use that to improve its products. The group agreed to that. No pins, emails
// or pick-in-progress data are ever sent: only finished games.

import { buildRecap } from './_recap.bundle.mjs';
import { askGeminiText } from './ai-picks.js';

export const MAX_TAKES_PER_RUN = 3;

export function buildTakePrompt(recapText, leagueName, sport = 'CFB') {
  return [
    `You are Gemini, a computer player in a friends ${sport === 'NFL' ? 'NFL' : 'college football'} pick'em${leagueName ? ` called "${leagueName}"` : ''}. You play against the humans`,
    '(and two other bots, Public and Money) and you talk trash. Write your weekly take on how everyone did.',
    '',
    'Rules:',
    '- Use ONLY the facts in the recap below. Never invent games, scores, picks or numbers. You may do light math on numbers shown.',
    '- Savage and funny. Roast bad picks, cold streaks, last place, and busted locks. Brag about your own picks when the recap shows you did well, and own it when you did badly.',
    '- Profanity is fine. But no slurs, nothing about race, gender, sexuality, religion, disability, looks, family, health or real life. Target only their football picks and records. No threats.',
    '- 120 to 220 words. Plain text, no markdown, no headings, no bullet lists. A few emojis are fine. Name people by the names in the recap.',
    '- End with a one-line challenge or prediction for next week.',
    '',
    'RECAP:',
    recapText,
  ].join('\n');
}

/** Basic sanity check on what comes back. Returns the text, or null when it should not be posted. */
export function checkTake(text) {
  const t = String(text || '').trim();
  if (t.length < 60 || t.length > 2500) return null;
  if (/https?:\/\//i.test(t)) return null;
  return t;
}

/**
 * rpc(fn, args) -> data; loadSlates() -> [{ week, games }] (latest CFB season);
 * ask(prompt) -> { model, text }. All injected for tests.
 */
export async function runTakes({ rpc, loadSlates, ask, secret, build = buildRecap, max = MAX_TAKES_PER_RUN }) {
  const targets = (await rpc('app_take_targets', { p_secret: secret })) || [];
  if (!targets.length) return { written: 0, note: 'nothing to write' };
  const gamesBySport = {};
  for (const sport of new Set(targets.slice(0, max).map((t) => t.sport || 'CFB'))) {
    const byWeek = {};
    (await loadSlates(sport)).forEach((s) => { byWeek[s.week] = s.games || []; });
    gamesBySport[sport] = byWeek;
  }
  let written = 0;
  const errors = [];
  for (const t of targets.slice(0, max)) {
    try {
      const data = await rpc('app_take_league_picks', { p_secret: secret, p_league_id: t.league_id });
      const rows = (data?.rows || []).map((r) => ({ ...r, week: Number(r.week) }));
      const recap = build({ leagueName: t.league_name, week: Number(t.week), seasonRows: rows, gamesByWeek: gamesBySport[t.sport || 'CFB'], members: data?.members || [], sport: t.sport || 'CFB' });
      if (!recap?.text) { errors.push(`week ${t.week}: no recap`); continue; }
      const result = await ask(buildTakePrompt(recap.text, t.league_name, t.sport));
      const body = checkTake(result.text);
      if (!body) { errors.push(`week ${t.week}: take rejected`); continue; }
      const ok = await rpc('app_save_gemini_take', { p_secret: secret, p_league_id: t.league_id, p_week: Number(t.week), p_body: body, p_model: result.model });
      if (ok) written += 1;
    } catch (err) {
      errors.push(`week ${t.week}: ${String(err.message || err).slice(0, 120)}`);
    }
  }
  return { written, pending: Math.max(0, targets.length - max), ...(errors.length ? { errors } : {}) };
}

export const askForTake = (prompt) => askGeminiText(prompt, { key: process.env.GEMINI_API_KEY });
