// src/utils/scoring.js
function lockBonusValue(weekGames = []) {
  if (weekGames.length < MIN_LOCK_GAMES) return 0;
  return Math.max(1, Math.round(weekGames.length / 8));
}
var MIN_LOCK_GAMES = 4;
function hasSpreadLock(pick) {
  return Boolean(pick?.spreadLock ?? pick?.isLock);
}
function hasTotalLock(pick) {
  return Boolean(pick?.totalLock);
}
function gradeSpread(pick, game) {
  if (!pick?.spread || !game || game.status !== "FINAL") return null;
  const homeMargin = game.homeScore - game.awayScore;
  const spreadCovered = pick.spread === "home" ? homeMargin + game.homeSpread : -homeMargin + game.awaySpread;
  if (spreadCovered > 0) return "win";
  if (spreadCovered < 0) return "loss";
  return "push";
}
function gradeTotal(pick, game) {
  if (!pick?.total || !game || game.status !== "FINAL" || game.overUnder == null) return null;
  const totalPts = game.homeScore + game.awayScore;
  if (totalPts === game.overUnder) return "push";
  const hit = pick.total === "over" && totalPts > game.overUnder || pick.total === "under" && totalPts < game.overUnder;
  return hit ? "win" : "loss";
}

// src/utils/leaderboard.js
function calculateSeasonStandings(seasonPicks = [], gamesByWeek = {}, membersList = []) {
  const memberStats = {};
  membersList.forEach((member) => {
    memberStats[member] = {
      userName: member,
      wins: 0,
      losses: 0,
      pushes: 0,
      lockBonuses: 0,
      totalPoints: 0
    };
  });
  seasonPicks.forEach((p) => {
    if (p.user_name && !memberStats[p.user_name]) {
      memberStats[p.user_name] = {
        userName: p.user_name,
        wins: 0,
        losses: 0,
        pushes: 0,
        lockBonuses: 0,
        totalPoints: 0
      };
    }
  });
  seasonPicks.forEach((userRecord) => {
    const { user_name, week, picks } = userRecord;
    const stats = memberStats[user_name];
    if (!stats || !picks) return;
    const weekGames = gamesByWeek[week] || [];
    const bonusValue = lockBonusValue(weekGames);
    Object.keys(picks).forEach((gameId) => {
      const userPick = picks[gameId];
      const game = weekGames.find((g) => g.id.toString() === gameId.toString());
      if (!game || game.status !== "FINAL") return;
      if (userPick.spread) {
        const homeMargin = game.homeScore - game.awayScore;
        const spreadCovered = userPick.spread === "home" ? homeMargin + game.homeSpread : -homeMargin + game.awaySpread;
        if (spreadCovered > 0) {
          stats.wins += 1;
          stats.totalPoints += 1;
          if (bonusValue > 0 && hasSpreadLock(userPick)) {
            stats.lockBonuses += 1;
            stats.totalPoints += bonusValue;
          }
        } else if (spreadCovered < 0) {
          stats.losses += 1;
        } else {
          stats.pushes += 1;
        }
      }
      if (userPick.total && game.overUnder != null) {
        const totalPoints = game.homeScore + game.awayScore;
        if (userPick.total === "over" && totalPoints > game.overUnder || userPick.total === "under" && totalPoints < game.overUnder) {
          stats.wins += 1;
          stats.totalPoints += 1;
          if (bonusValue > 0 && hasTotalLock(userPick)) {
            stats.lockBonuses += 1;
            stats.totalPoints += bonusValue;
          }
        } else if (totalPoints === game.overUnder) {
          stats.pushes += 1;
        } else {
          stats.losses += 1;
        }
      }
    });
  });
  return Object.values(memberStats).sort(
    (a, b) => b.totalPoints - a.totalPoints || b.wins - a.wins
  );
}

// src/utils/insights.js
var emptyRecord = () => ({ wins: 0, losses: 0, pushes: 0 });
function addResult(rec, result) {
  if (result === "win") rec.wins += 1;
  else if (result === "loss") rec.losses += 1;
  else if (result === "push") rec.pushes += 1;
}
var MIN_CROWD = 3;
function crowdSide(countA, countB, sideA, sideB) {
  if (countA + countB < MIN_CROWD) return null;
  if (countA > countB) return sideA;
  if (countB > countA) return sideB;
  return null;
}
function buildPickEvents(seasonPicks = [], gamesByWeek = {}, members = []) {
  const memberSet = new Set(members);
  const rowsByWeek = {};
  seasonPicks.forEach((row) => {
    if (!row?.picks || !memberSet.has(row.user_name)) return;
    (rowsByWeek[row.week] ||= []).push(row);
  });
  const events = [];
  Object.entries(rowsByWeek).forEach(([weekKey, rows]) => {
    const week = Number(weekKey);
    const weekGames = gamesByWeek[week] || [];
    const bonus = lockBonusValue(weekGames);
    const gameById = new Map(weekGames.map((g) => [String(g.id), g]));
    const tally = {};
    rows.forEach((row) => {
      Object.entries(row.picks).forEach(([gameId, pick]) => {
        const t = tally[gameId] ||= { home: 0, away: 0, over: 0, under: 0 };
        if (pick?.spread === "home" || pick?.spread === "away") t[pick.spread] += 1;
        if (pick?.total === "over" || pick?.total === "under") t[pick.total] += 1;
      });
    });
    rows.forEach((row) => {
      Object.entries(row.picks).forEach(([gameId, pick]) => {
        const game = gameById.get(String(gameId));
        if (!game || game.status !== "FINAL" || !pick) return;
        const t = tally[gameId];
        const spreadResult = gradeSpread(pick, game);
        if (spreadResult) {
          const line = pick.spread === "home" ? game.homeSpread : game.awaySpread;
          const majority = crowdSide(t.home, t.away, "home", "away");
          const isLock = bonus > 0 && hasSpreadLock(pick);
          events.push({
            member: row.user_name,
            week,
            gameId: String(gameId),
            kind: "spread",
            side: pick.spread,
            result: spreadResult,
            isLock,
            points: spreadResult === "win" ? 1 + (isLock ? bonus : 0) : 0,
            startDate: game.startDate,
            role: line > 0 ? "dog" : line < 0 ? "fav" : "even",
            crowd: majority == null ? null : majority === pick.spread ? "with" : "against"
          });
        }
        const totalResult = gradeTotal(pick, game);
        if (totalResult) {
          const majority = crowdSide(t.over, t.under, "over", "under");
          const isLock = bonus > 0 && hasTotalLock(pick);
          events.push({
            member: row.user_name,
            week,
            gameId: String(gameId),
            kind: "total",
            side: pick.total,
            result: totalResult,
            isLock,
            points: totalResult === "win" ? 1 + (isLock ? bonus : 0) : 0,
            startDate: game.startDate,
            role: null,
            crowd: majority == null ? null : majority === pick.total ? "with" : "against"
          });
        }
      });
    });
  });
  return events;
}
function chronological(a, b) {
  return new Date(a.startDate) - new Date(b.startDate) || Number(a.gameId) - Number(b.gameId) || (a.kind === b.kind ? 0 : a.kind === "spread" ? -1 : 1);
}
function summarizeMembers(events = [], members = []) {
  const out = {};
  members.forEach((m) => {
    out[m] = {
      points: 0,
      spread: emptyRecord(),
      total: emptyRecord(),
      lock: emptyRecord(),
      nonLock: emptyRecord(),
      lockBonusPoints: 0,
      dog: emptyRecord(),
      fav: emptyRecord(),
      overs: 0,
      unders: 0,
      withCrowd: emptyRecord(),
      againstCrowd: emptyRecord(),
      currentStreak: { type: null, length: 0 },
      longestWinStreak: 0
    };
  });
  const sorted = [...events].sort(chronological);
  const runs = {};
  sorted.forEach((e) => {
    const s = out[e.member];
    if (!s) return;
    s.points += e.points;
    addResult(e.kind === "spread" ? s.spread : s.total, e.result);
    addResult(e.isLock ? s.lock : s.nonLock, e.result);
    if (e.isLock && e.result === "win") s.lockBonusPoints += e.points - 1;
    if (e.kind === "spread") {
      if (e.role === "dog") addResult(s.dog, e.result);
      else if (e.role === "fav") addResult(s.fav, e.result);
    } else if (e.side === "over") s.overs += 1;
    else if (e.side === "under") s.unders += 1;
    if (e.crowd === "with") addResult(s.withCrowd, e.result);
    else if (e.crowd === "against") addResult(s.againstCrowd, e.result);
    if (e.result === "win" || e.result === "loss") {
      const run = runs[e.member] ||= { type: null, length: 0, bestWin: 0 };
      if (run.type === e.result) run.length += 1;
      else {
        run.type = e.result;
        run.length = 1;
      }
      if (run.type === "win") run.bestWin = Math.max(run.bestWin, run.length);
      s.currentStreak = { type: run.type, length: run.length };
      s.longestWinStreak = run.bestWin;
    }
  });
  return out;
}
function rankMembers(standings = []) {
  const out = {};
  standings.forEach((s) => {
    const better = standings.filter((o) => o.totalPoints > s.totalPoints).length;
    const same = standings.filter((o) => o.totalPoints === s.totalPoints).length;
    out[s.userName] = { rank: better + 1, tied: same > 1, points: s.totalPoints };
  });
  return out;
}

// src/utils/weekLabel.js
var FIRST_BOWL_WEEK = 16;
var isBowlWeek = (w, sport = "CFB") => sport !== "NFL" && Number(w) >= FIRST_BOWL_WEEK;
function weekLabel(w, sport = "CFB") {
  const n = Number(w);
  return isBowlWeek(n, sport) ? `Bowls ${n - FIRST_BOWL_WEEK + 1}` : `Week ${n}`;
}

// src/utils/badges.js
var MIN_STREAK = 3;
function streakTag(summary) {
  const s = summary?.currentStreak;
  if (!s || s.length < MIN_STREAK) return "";
  return s.type === "win" ? `W${s.length}` : s.type === "loss" ? `L${s.length}` : "";
}

// src/utils/recap.js
var sideLabel = (game, ev) => {
  if (!game) return `Game ${ev.gameId}`;
  if (ev.kind === "total") return `${ev.side === "over" ? "Over" : "Under"} ${game.overUnder} (${game.awayAbbr || game.awayTeam} @ ${game.homeAbbr || game.homeTeam})`;
  const home = ev.side === "home";
  const line = home ? game.homeSpread : game.awaySpread;
  const shown = line > 0 ? `+${line}` : `${line}`;
  return `${home ? game.homeTeam : game.awayTeam} ${shown}`;
};
var names = (list) => list.join(", ");
function buildRecap({ leagueName, week, seasonRows = [], gamesByWeek = {}, members = [], sport = "CFB" }) {
  const games = gamesByWeek[week] || [];
  const byId = {};
  games.forEach((g) => {
    byId[String(g.id)] = g;
  });
  const finalGames = games.filter((g) => g.status === "FINAL").length;
  const events = buildPickEvents(seasonRows, gamesByWeek, members).filter((e) => e.week === week);
  if (events.length === 0) return null;
  const stat = {};
  members.forEach((m) => {
    stat[m] = { points: 0, wins: 0, losses: 0 };
  });
  events.forEach((e) => {
    const s = stat[e.member];
    s.points += e.points;
    if (e.result === "win") s.wins += 1;
    if (e.result === "loss") s.losses += 1;
  });
  const board = members.map((m) => ({ member: m, ...stat[m] })).filter((s) => s.wins + s.losses > 0 || s.points > 0).sort((a, b) => b.points - a.points || b.wins - a.wins || a.member.localeCompare(b.member));
  if (board.length === 0) return null;
  const lines = [];
  lines.push(`\u{1F3C8} ${leagueName ? `${leagueName} \u2014 ` : ""}${weekLabel(week, sport)} recap${finalGames < games.length ? ` (${finalGames}/${games.length} games final)` : ""}`);
  const top = board[0].points;
  const winners = board.filter((s) => s.points === top).map((s) => s.member);
  lines.push(`\u{1F3C6} ${isBowlWeek(week, sport) ? "Bowl week" : "Week"} ${winners.length > 1 ? "winners" : "winner"}: ${names(winners)} (${top} pt${top === 1 ? "" : "s"})`);
  const ranks = rankMembers(board.map((s) => ({ userName: s.member, totalPoints: s.points, wins: s.wins, losses: s.losses })));
  lines.push("", "This week:");
  board.forEach((s) => {
    const r = ranks[s.member];
    lines.push(`${r.tied ? "T" : ""}${r.rank}. ${s.member} \u2014 ${s.points} pt${s.points === 1 ? "" : "s"} (${s.wins}-${s.losses})`);
  });
  const lockWins = events.filter((e) => e.isLock && e.result === "win");
  const lockLosses = events.filter((e) => e.isLock && e.result === "loss");
  if (lockWins.length || lockLosses.length) {
    lines.push("", "Locks:");
    lockWins.forEach((e) => lines.push(`\u2705 ${e.member}: ${sideLabel(byId[String(e.gameId)], e)}`));
    lockLosses.forEach((e) => lines.push(`\u274C ${e.member}: ${sideLabel(byId[String(e.gameId)], e)}`));
  }
  const brave = events.filter((e) => e.crowd === "against" && e.result === "win" && !e.isLock);
  if (brave.length) {
    lines.push("", "Won against the crowd:");
    brave.slice(0, 5).forEach((e) => lines.push(`\u{1F4AA} ${e.member}: ${sideLabel(byId[String(e.gameId)], e)}`));
  }
  const pct = (w, l) => w + l > 0 ? `${Math.round(w / (w + l) * 100)}%` : null;
  const tally = (kind) => events.filter((e) => e.kind === kind).reduce(
    (a, e) => ({ w: a.w + (e.result === "win" ? 1 : 0), l: a.l + (e.result === "loss" ? 1 : 0) }),
    { w: 0, l: 0 }
  );
  const sp = tally("spread");
  const tt = tally("total");
  const rates = [pct(sp.w, sp.l) && `${pct(sp.w, sp.l)} on spreads`, pct(tt.w, tt.l) && `${pct(tt.w, tt.l)} on totals`].filter(Boolean);
  if (rates.length) lines.push("", `\u{1F4CA} The league went ${rates.join(" and ")}`);
  const MIN_PICKS = 4;
  const perfect = board.filter((s) => s.losses === 0 && s.wins >= MIN_PICKS);
  if (perfect.length) lines.push(`\u{1F3AF} Perfect ${isBowlWeek(week, sport) ? "bowl week" : "week"}: ${perfect.map((s) => `${s.member} (${s.wins}-0)`).join(", ")}`);
  const enough = board.filter((s) => s.wins + s.losses >= MIN_PICKS);
  if (enough.length > 1 && finalGames === games.length) {
    const low = Math.min(...enough.map((s) => s.points));
    if (low < top) lines.push(`\u{1F976} Rough week: ${enough.filter((s) => s.points === low).map((s) => `${s.member} (${s.wins}-${s.losses})`).join(", ")}`);
  }
  const upTo = buildPickEvents(seasonRows, gamesByWeek, members).filter((e) => e.week <= week);
  const sums = summarizeMembers(upTo, members);
  const hot = members.filter((m) => streakTag(sums[m]).startsWith("W")).sort((a, b) => sums[b].currentStreak.length - sums[a].currentStreak.length);
  const cold = members.filter((m) => streakTag(sums[m]).startsWith("L")).sort((a, b) => sums[b].currentStreak.length - sums[a].currentStreak.length);
  if (hot.length) lines.push(`\u{1F525} Hot: ${hot.map((m) => `${m} (${sums[m].currentStreak.length} straight)`).join(", ")}`);
  if (cold.length) lines.push(`\u{1F9CA} Cold: ${cold.map((m) => `${m} (${sums[m].currentStreak.length} misses)`).join(", ")}`);
  const burned = [];
  const groups = {};
  events.forEach((e) => {
    if (e.crowd === "with") (groups[`${e.gameId}:${e.kind}`] ||= []).push(e);
  });
  Object.values(groups).forEach((g) => {
    if (g.length >= 3 && g.every((e) => e.result === "loss")) burned.push(g);
  });
  if (burned.length) {
    lines.push("", "The crowd got burned:");
    burned.slice(0, 3).forEach((g) => lines.push(`\u{1F480} ${sideLabel(byId[String(g[0].gameId)], g[0])} (${g.length} of you were on it)`));
  }
  const now = calculateSeasonStandings(seasonRows, gamesByWeek, members).filter((s) => members.includes(s.userName));
  const before = calculateSeasonStandings(
    seasonRows.filter((r) => Number(r.week) < week),
    gamesByWeek,
    members
  ).filter((s) => members.includes(s.userName));
  const rankNow = rankMembers(now);
  const rankBefore = rankMembers(before);
  const hadBefore = before.some((s) => s.totalPoints > 0 || s.wins + s.losses > 0);
  lines.push("", "Season standings:");
  now.slice(0, 8).forEach((s) => {
    const rn = rankNow[s.userName];
    let move = "";
    if (hadBefore) {
      const d = rankBefore[s.userName].rank - rn.rank;
      move = d > 0 ? ` \u25B2${d}` : d < 0 ? ` \u25BC${-d}` : "";
    }
    lines.push(`${rn.tied ? "T" : ""}${rn.rank}. ${s.userName} \u2014 ${s.totalPoints}${move}`);
  });
  if (now.length > 8) lines.push(`\u2026and ${now.length - 8} more in the app`);
  return { text: lines.join("\n"), finalGames, totalGames: games.length };
}
export {
  buildRecap
};
