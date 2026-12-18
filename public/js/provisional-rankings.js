/**
 * KSCW provisional ranking — the league table as it reads with finished-but-unofficial
 * KSCW games counted in. Port of wiedisync's src/utils/gameResult.ts
 * `applyProvisionalToRankings` (same points, same re-rank), so both sites agree.
 *
 * Only a provisional result counts: a `completed` game is already in the rankings
 * collection, and a postponed / cancelled one was not played. Callers pass games
 * with `provisional_home_score` / `provisional_away_score` / `provisional_sets_json`
 * filled from the hall board (pending-results.js), and the ranking rows of the same
 * league. Points: a clear win (3:0 / 3:1) 3/0, a narrow one (3:2) 2/1.
 */
(function () {
  'use strict';

  // Cup / non-standings competitions never move the table.
  var NON_STANDINGS_LEAGUE = /^Group \d+$|Cup|Turnier|Pokal|Final|Runde \d|Spiel \d|Tour \d/i;
  var CUP_ROUND = /Cup|Pokal|Turnier/i;

  function normName(s) {
    return String(s == null ? '' : s)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function quotient(won, lost) {
    if (lost > 0) return won / lost;
    return won > 0 ? Infinity : 0;
  }

  /** One row per played game: a derby has two games rows sharing a game_id. Keeps the first. */
  function dedupe(games) {
    var seen = {};
    return games.filter(function (g) {
      if (g.game_id == null || g.game_id === '') return true;
      var k = String(g.game_id);
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    });
  }

  /** Rows copied, with the provisional games counted in. Unchanged copies when none applies. */
  function apply(rows, games) {
    var copies = (rows || []).map(function (r) { return Object.assign({}, r); });
    var byLeague = {};
    copies.forEach(function (r) {
      (byLeague[r.league] = byLeague[r.league] || []).push(r);
    });

    var touched = {};
    dedupe(games || []).forEach(function (g) {
      if (NON_STANDINGS_LEAGUE.test(g.league || '') || CUP_ROUND.test(g.round || '')) return;
      if (g.status === 'completed' || g.status === 'postponed' || g.status === 'cancelled') return;
      if (g.provisional_home_score == null || g.provisional_away_score == null) return;
      var home = Number(g.provisional_home_score);
      var away = Number(g.provisional_away_score);
      if (home === away) return;

      // Only the table of the game's own league, with BOTH teams in it.
      var list = byLeague[g.league] || [];
      var hName = normName(g.home_team);
      var aName = normName(g.away_team);
      var h = null, a = null;
      list.forEach(function (r) {
        var n = normName(r.team_name);
        if (!h && n === hName) h = r;
        if (!a && n === aName) a = r;
      });
      if (!h || !a || h === a) return;

      var sets = Array.isArray(g.provisional_sets_json) ? g.provisional_sets_json : [];
      var homeWon = home > away;
      var winner = homeWon ? h : a;
      var loser = homeWon ? a : h;
      var winSets = Math.max(home, away);
      var loseSets = Math.min(home, away);
      var narrow = loseSets === winSets - 1 && winSets >= 2;
      var ballsHome = sets.reduce(function (s, x) { return s + num(x && x.home); }, 0);
      var ballsAway = sets.reduce(function (s, x) { return s + num(x && x.away); }, 0);

      [[h, true], [a, false]].forEach(function (pair) {
        var row = pair[0], isHome = pair[1];
        row.played = num(row.played) + 1;
        row.sets_won = num(row.sets_won) + (isHome ? home : away);
        row.sets_lost = num(row.sets_lost) + (isHome ? away : home);
        row.points_won = num(row.points_won) + (isHome ? ballsHome : ballsAway);
        row.points_lost = num(row.points_lost) + (isHome ? ballsAway : ballsHome);
        row.provisional = true;
      });
      winner.won = num(winner.won) + 1;
      winner.points = num(winner.points) + (narrow ? 2 : 3);
      loser.lost = num(loser.lost) + 1;
      loser.points = num(loser.points) + (narrow ? 1 : 0);
      if (narrow) {
        if (typeof winner.wins_narrow === 'number') winner.wins_narrow += 1;
        if (typeof loser.defeats_narrow === 'number') loser.defeats_narrow += 1;
      } else {
        if (typeof winner.wins_clear === 'number') winner.wins_clear += 1;
        if (typeof loser.defeats_clear === 'number') loser.defeats_clear += 1;
      }
      touched[g.league] = true;
    });

    if (!Object.keys(touched).length) return rows.map(function (r) { return Object.assign({}, r); });

    Object.keys(touched).forEach(function (league) {
      var ordered = byLeague[league].slice().sort(function (x, y) {
        // Volleyballreglement Art. 32 Abs. 3: points; wins only with as many games played;
        // set ratio; ball ratio. Head-to-head is not in our data: the official rank stands in.
        return num(y.points) - num(x.points)
          || (num(x.played) === num(y.played) ? num(y.won) - num(x.won) : 0)
          || quotient(num(y.sets_won), num(y.sets_lost)) - quotient(num(x.sets_won), num(x.sets_lost))
          || quotient(num(y.points_won), num(y.points_lost)) - quotient(num(x.points_won), num(x.points_lost))
          || num(x.rank) - num(y.rank);
      });
      ordered.forEach(function (r, i) { r.rank = i + 1; });
    });
    return copies;
  }

  window.KSCWProvisionalRankings = { apply: apply, dedupe: dedupe };
})();
