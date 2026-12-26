/**
 * KSCW pending results — played games whose official result has not synced yet.
 *
 * A game stays `scheduled` (with a 0:0 placeholder score) until the Swiss Volley /
 * ProBasket sync writes the result, which can lag the final whistle by a day or
 * more. The result lists used to filter on `completed` only, so a game played
 * yesterday was in neither list. They now include past `scheduled` games (same
 * rule as wiedisync's Results tab), and fill in the score the hall's LedBox
 * scoreboard recorded when there is one.
 *
 * The live score is PROVISIONAL: only `scheduled` games are looked up here, so the
 * moment the sync marks a game `completed` its official score wins and this file
 * no longer touches it.
 *
 * A `live_history` row (public read, see live.js) the board could tie to its fixture
 * carries `game_id` = the game's `games.id` (wiedisync migration 425), with team A =
 * home. That match wins. Older rows, and matches the board could not tie to a game, are
 * matched by Europe/Zurich date + both team names, either orientation, as before.
 */
(function () {
  'use strict';

  var DIRECTUS_URL = window.__KSCW_DIRECTUS || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'https://directus-dev.kscw.ch' : 'https://directus.kscw.ch');

  function zurichDate(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-CA', { timeZone: 'Europe/Zurich' });
  }

  function zurichHour(iso) {
    return parseInt(new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/Zurich', hour: '2-digit', hour12: false }), 10);
  }

  function nextDay(ymd) {
    var d = new Date(ymd + 'T12:00:00Z');
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
  }

  // Swiss Volley writes "KSC Wiedikon H1", the board "KSC WIEDIKON H1" / "KSCW H1".
  function norm(name) {
    return String(name || '').toLowerCase().replace(/\s+/g, ' ').trim().replace(/^kscw\b/, 'ksc wiedikon');
  }

  function sameTeam(gameName, row, side) {
    var g = norm(gameName);
    if (!g) return false;
    return g === norm(row['team_' + side + '_name']) || g === norm(row['team_' + side + '_short']);
  }

  function num(v) {
    var n = typeof v === 'string' ? Number(v) : v;
    return typeof n === 'number' && isFinite(n) ? n : 0;
  }

  /** live_history rows finished on or after `sinceDate` (YYYY-MM-DD), newest first. Never rejects. */
  // Calls for the same date within LIVE_TTL_MS share one request (the team page asked
  // twice at load: upcoming games and standings). Staleness window: 10 s.
  var LIVE_TTL_MS = 10000;
  var liveCache = {};
  function loadLive(sinceDate) {
    var hit = liveCache[sinceDate];
    if (hit && Date.now() - hit.at < LIVE_TTL_MS) return hit.p;
    var p = fetchLive(sinceDate);
    liveCache[sinceDate] = { at: Date.now(), p: p };
    return p;
  }

  function fetchLive(sinceDate) {
    var filter = { finished_at: { _gte: sinceDate } };
    var url = DIRECTUS_URL + '/items/live_history?limit=200&sort=-finished_at'
      + '&fields=game_id,sport,team_a_name,team_a_short,team_b_name,team_b_short,points_a,points_b,sets_won_a,sets_won_b,set_results,finished_at'
      + '&filter=' + encodeURIComponent(JSON.stringify(filter));
    return fetch(url)
      .then(function (r) { return r.ok ? r.json() : { data: [] }; })
      .then(function (j) { return (j && j.data) || []; })
      .catch(function () { return []; });
  }

  function oriented(r, game, straight) {
    var basketball = r.sport === 'basketball' || game.sport === 'basketball';
    var a = basketball ? num(r.points_a) : num(r.sets_won_a);
    var b = basketball ? num(r.points_b) : num(r.sets_won_b);
    var sets = basketball || !Array.isArray(r.set_results) ? [] : r.set_results.map(function (s) {
      return straight ? { home: num(s && s.a), away: num(s && s.b) } : { home: num(s && s.b), away: num(s && s.a) };
    });
    return straight ? { home: a, away: b, sets: sets } : { home: b, away: a, sets: sets };
  }

  /**
   * The board's score for a game, oriented home/away, or null.
   * `game`: { date: 'YYYY-MM-DD', homeTeam, awayTeam, sport, ids? } — `ids` = the game's
   * `games.id`s (a derby merged on the home page has two).
   * Returns { home, away, sets: [{ home, away }] }.
   */
  function liveScore(game, rows) {
    if (!game || !rows || !rows.length) return null;
    var ids = (game.ids || []).filter(function (x) { return x != null && x !== ''; }).map(String);
    if (ids.length) {
      for (var k = 0; k < rows.length; k++) {
        if (rows[k].game_id != null && ids.indexOf(String(rows[k].game_id)) >= 0) return oriented(rows[k], game, true);
      }
    }
    if (!game.date) return null;
    var day = String(game.date).slice(0, 10);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r.finished_at) continue;
      // A row tied to ANOTHER game is that game's, whatever its names say.
      if (r.game_id != null && ids.length) continue;
      var fin = zurichDate(r.finished_at);
      // A late game can finish after midnight.
      if (fin !== day && !(fin === nextDay(day) && zurichHour(r.finished_at) < 4)) continue;
      var straight = sameTeam(game.homeTeam, r, 'a') && sameTeam(game.awayTeam, r, 'b');
      var swapped = sameTeam(game.homeTeam, r, 'b') && sameTeam(game.awayTeam, r, 'a');
      if (!straight && !swapped) continue;
      return oriented(r, game, straight);
    }
    return null;
  }

  /**
   * Whether a game with no official result is listed as played. A past date always is
   * (the old rule); today only once the board has its result, so an upcoming or
   * still-running game stays in Upcoming.
   */
  function listedAsPlayed(date, scored, today) {
    return String(date || '').slice(0, 10) < today || !!scored;
  }

  window.KSCWPendingResults = { loadLive: loadLive, liveScore: liveScore, listedAsPlayed: listedAsPlayed };
})();
