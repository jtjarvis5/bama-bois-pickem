// Betting-line state for a game card.
//
// Bowl lines post gradually, so a card can exist before its line does. A game
// with no spread and no total is "pending": it can't be picked yet. Lines also
// move a lot in bowl season (opt-outs, injuries), so the card says when the
// line has moved well away from where it opened.

const hasNum = (n) => typeof n === 'number' && Number.isFinite(n);

export const SPREAD_MOVE_ALERT = 2.5;
export const TOTAL_MOVE_ALERT = 3;

/** True when a game has neither a spread nor a total yet (and is not over). */
export function isLinePending(game) {
  if (!game || game.status === 'FINAL') return false;
  const noSpread = !game.homeSpread && !game.awaySpread;
  return noSpread && game.overUnder == null;
}

const fmt = (n) => (n > 0 ? `+${n}` : String(n));

/**
 * { text } when the line has moved enough to flag, otherwise null.
 * Uses the opening line saved with the game (openHomeSpread / openOverUnder).
 */
export function lineMove(game) {
  if (!game || game.status === 'FINAL') return null;
  const parts = [];
  if (hasNum(game.openHomeSpread) && game.openHomeSpread !== 0 && game.homeSpread
      && Math.abs(game.homeSpread - game.openHomeSpread) >= SPREAD_MOVE_ALERT) {
    parts.push(`${game.homeAbbr} ${fmt(game.openHomeSpread)} → ${fmt(game.homeSpread)}`);
  }
  if (hasNum(game.openOverUnder) && hasNum(game.overUnder)
      && Math.abs(game.overUnder - game.openOverUnder) >= TOTAL_MOVE_ALERT) {
    parts.push(`O/U ${game.openOverUnder} → ${game.overUnder}`);
  }
  return parts.length ? { text: `Line moved since it opened: ${parts.join(' · ')}` } : null;
}
