// The Public / Money rule: pure, deterministic, no LLM.
//
// The character is "always pick where the money is", for comparison
// against the humans, not for an edge. So the rule is deliberately
// simple and always follows the money side, even on a weak gap:
//
//   spread: side with the higher money% (tickets% breaks a tie)
//   total:  side (over/under) with the higher money%
//
// Confidence is only a label, it never changes the pick:
//   sharpGap = money% - bets% on the picked side
//   gap >= 10 -> "strong"   (fewer, bigger bets on this side)
//   gap >= 5  -> "lean"
//   otherwise -> "follow"   (still the money side, just not a sharp gap)
//
// Fallbacks, in order, when a market has no splits yet (common: live
// check 2026-12-09 found spread splits on only 6 of 41 bowl games):
//   1. Spread/total splits from Action Network.
//   2. Line movement vs the opening line saved on the CFBD game
//      (openHomeSpread / openOverUnder): a line that moved >= 0.5 toward
//      a side is money moving that side. Total: moved >= 1 point.
//   3. Nothing. pickMoney() returns null, the bot skips the game this
//      hour and the hourly job retries it later. It never guesses from
//      rank, record or weather, or it stops being a money bot.
//
// The return value is also the audit trail: { spread, total, reason,
// confidence, spreadGap, totalGap, source }. The hourly job logs it, so
// anyone can check after the fact what the bot saw when it picked.

const hasNum = (n) => typeof n === 'number' && Number.isFinite(n);

/** Pick the higher-money side of a two-way market. Returns { side, money, bets, gap } or null. */
// basis 'money': follow the higher money%, bets% breaks a tie.
// basis 'bets' : follow the higher bets% (tickets), money% breaks a tie.
function moneySide(a, b, basis = 'money') {
  const main = basis === 'bets' ? 'bets' : 'money';
  const alt = main === 'bets' ? 'money' : 'bets';
  if (!a || !b || !hasNum(a[main]) || !hasNum(b[main])) return null;
  if (a[main] === b[main]) {
    // Tie: use the other number, then give up (null) rather than coin-flip.
    if (!hasNum(a[alt]) || !hasNum(b[alt]) || a[alt] === b[alt]) return null;
    return a[alt] > b[alt] ? { side: 'a', ...a } : { side: 'b', ...b };
  }
  return a[main] > b[main] ? { side: 'a', ...a } : { side: 'b', ...b };
}

function confidenceFor(gap) {
  if (gap == null) return 'follow';
  if (gap >= 10) return 'strong';
  if (gap >= 5) return 'lean';
  return 'follow';
}

function fmtPct(n) {
  return hasNum(n) ? `${n}%` : 'n/a';
}

/**
 * pickMoney(game, split) -> { spread, total, reason, confidence, spreadGap, totalGap, source } | null
 * game is a CFBD game from games_cache (homeSpread, awaySpread, overUnder,
 * openHomeSpread, openOverUnder). split is one parseActionNetwork() entry
 * matched by matchSplitsToGames(), or null.
 */
export function pickMoney(game, split, { basis = 'money', lineMove = true } = {}) {
  if (!game) return null;
  const out = { spread: null, total: null, reason: null, confidence: 'follow', spreadGap: null, totalGap: null, source: null };
  const reasons = [];

  // --- spread: splits first, line movement second -----------------------
  const s = split?.spread
    ? moneySide(
        { ...split.spread.home, side: 'home' },
        { ...split.spread.away, side: 'away' },
        basis,
      )
    : null;
  if (s) {
    const picked = s.side === 'home' ? split.spread.home : split.spread.away;
    const other = s.side === 'home' ? split.spread.away : split.spread.home;
    out.spread = s.side;
    out.spreadGap = (picked.money ?? 0) - (picked.bets ?? 0); // money minus bets on the picked side
    out.source = 'action-network';
    const team = s.side === 'home' ? game.homeTeam : game.awayTeam;
    reasons.push(
      `spread ${team} ${fmtPct(picked.bets)} bets / ${fmtPct(picked.money)} money (other side ${fmtPct(other.bets)} bets / ${fmtPct(other.money)} money)`,
    );
  } else if (lineMove && hasNum(game.openHomeSpread) && hasNum(game.homeSpread) && game.homeSpread !== game.openHomeSpread) {
    // Home spread fell (e.g. -3 -> -4): money on home. Rose: money on away.
    const move = game.openHomeSpread - game.homeSpread;
    if (Math.abs(move) >= 0.5) {
      out.spread = move > 0 ? 'home' : 'away';
      out.source = 'line-move';
      const team = out.spread === 'home' ? game.homeTeam : game.awayTeam;
      reasons.push(`spread ${team} (line moved ${game.openHomeSpread} to ${game.homeSpread}, no splits yet)`);
    }
  }

  // --- total: splits first, line movement second ------------------------
  const t = split?.total
    ? moneySide(
        { ...split.total.over, side: 'over' },
        { ...split.total.under, side: 'under' },
        basis,
      )
    : null;
  if (t) {
    const picked = t.side === 'over' ? split.total.over : split.total.under;
    const other = t.side === 'over' ? split.total.under : split.total.over;
    out.total = t.side;
    out.totalGap = (picked.money ?? 0) - (picked.bets ?? 0);
    out.source = out.source || 'action-network';
    reasons.push(
      `total ${t.side} ${fmtPct(picked.bets)} bets / ${fmtPct(picked.money)} money (other side ${fmtPct(other.bets)} bets / ${fmtPct(other.money)} money)`,
    );
  } else if (lineMove && hasNum(game.openOverUnder) && hasNum(game.overUnder) && game.overUnder !== game.openOverUnder) {
    const move = game.overUnder - game.openOverUnder;
    if (Math.abs(move) >= 1) {
      out.total = move > 0 ? 'over' : 'under';
      out.source = out.source || 'line-move';
      reasons.push(`total ${out.total} (total moved ${game.openOverUnder} to ${game.overUnder}, no splits yet)`);
    }
  }

  if (!out.spread && !out.total) return null;
  out.confidence = confidenceFor(
    out.spreadGap != null && out.totalGap != null
      ? Math.max(out.spreadGap, out.totalGap)
      : (out.spreadGap ?? out.totalGap),
  );
  const label = basis === 'bets'
    ? 'Following the public (most bets)'
    : out.confidence === 'strong' ? 'Big money' : out.confidence === 'lean' ? 'Leaning money' : 'Following the money';
  out.reason = `${label}: ${reasons.join('; ')}. Source: ${out.source === 'action-network' ? 'Action Network consensus splits' : 'line movement (no splits published yet)'}.`;
  return out;
}
