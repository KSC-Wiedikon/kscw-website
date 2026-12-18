/**
 * KSCW "Live now" pill — a small fixed link to /live that appears on every page
 * while a match is published live: the hall scoreboard, or a game scored from a
 * phone in wiedisync (channel `game-<id>`). Port of wiedisync's LiveNowBanner
 * (src/modules/live/liveNow.ts — keep the two rules the same).
 *
 *  - Polls every 30 s, not 3 s: "is something live?" changes once or twice an
 *    evening. The 3 s cadence belongs to /live itself, where the score is the content.
 *  - Fixed-position and created only when live, so it never shifts the layout (CLS)
 *    and costs nothing on a normal day.
 *  - 'final' is not live: a finished match left on the board all evening would
 *    otherwise keep advertising itself. Nor is a row nobody wrote for 20 minutes
 *    (a board switched off mid-match).
 *  - A board that knows the fixture writes the match twice: its own row and the
 *    game's (`source: 'board:<channel>'`). The board's own row is then skipped.
 *  - The link opens that row's channel. Wording stays unattached to a fixture.
 */
(function () {
  'use strict';

  var path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/live' || path === '/admin') return;

  var DIRECTUS_URL = window.__KSCW_DIRECTUS || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'https://directus-dev.kscw.ch' : 'https://directus.kscw.ch');
  var POLL_MS = 30000;
  var STALE_MS = 20 * 60 * 1000;
  // A board writes once when a game is loaded, then nothing until the first point.
  var SOON_MS = 3 * 60 * 60 * 1000;
  var URL_ = DIRECTUS_URL + '/items/live_scores?limit=20&filter[status][_in]=live,idle&sort=-date_updated'
    + '&fields=channel,status,team_a_name,team_b_name,team_a_short,team_b_short,points_a,points_b,sets_won_a,sets_won_b,date_updated,ts,source,set_results';

  // Directus only stamps date_updated on an update, so a row created once and never
  // written again goes by its ts. Read as "just now", the board's one stray point kept
  // a game row live all evening (wiedisync liveNow.ts writtenMs).
  function updatedMs(r) {
    var t = r.date_updated ? new Date(r.date_updated).getTime() : Number(r.ts);
    return isFinite(t) && t > 0 ? t : NaN;
  }

  /** The one live row to show, or null (same rules as wiedisync's pickLiveNow). */
  function pick(rows, now) {
    var live = (rows || []).filter(function (r) { return isFresh(r, now); });
    var mirrored = {};
    live.forEach(function (r) {
      var src = String(r.source || '');
      if (src.indexOf('board:') === 0) mirrored[src.slice(6)] = true;
    });
    var kept = live.filter(function (r) { return !mirrored[r.channel]; });
    kept.sort(function (x, y) { return (updatedMs(y) || 0) - (updatedMs(x) || 0); });
    return kept[0] || null;
  }

  function hrefFor(channel) {
    return !channel || channel === 'kscw' ? '/live' : '/live?channel=' + encodeURIComponent(channel);
  }

  var pill = null;

  function tr(key, fallback) {
    var v = window.i18n && typeof window.i18n.t === 'function' ? window.i18n.t(key) : key;
    return v && v !== key ? v : fallback;
  }

  function span(cls, key, fallback) {
    var el = document.createElement('span');
    el.className = cls;
    if (key) { el.setAttribute('data-i18n', key); el.textContent = tr(key, fallback); }
    return el;
  }

  function show(row) {
    if (!pill) {
      pill = document.createElement('a');
      pill.href = '/live';
      pill.className = 'live-now-pill';
      var badge = span('live-now-badge');
      badge.appendChild(span('live-dot'));
      badge.appendChild(span('', 'liveStatusLive', 'Live'));
      pill.appendChild(badge);
      pill.appendChild(span('live-now-headline'));
      pill.appendChild(span('live-now-cta', 'liveWatch', 'Ansehen'));
      document.body.appendChild(pill);
    }
    pill.href = hrefFor(row.channel);
    var headline = ((row.team_a_short || '') + ' ' + (Number(row.points_a) || 0) + ' : '
      + (Number(row.points_b) || 0) + ' ' + (row.team_b_short || '')).trim();
    pill.querySelector('.live-now-headline').textContent = headline;
  }

  function hide() {
    if (pill) { pill.remove(); pill = null; }
  }

  // ── Running score in game-list rows ──
  // A board that knows the fixture writes the game's own row (`game-<id>`); every
  // game table row carries its games.id(s) in data-game-ids (index.astro, team-page.js).
  // Those rows then show the score and link to /live, instead of sitting there
  // as "upcoming" for the whole match.
  function isFresh(r, now) {
    if (!r || r.status !== 'live') return false;
    // Nothing to watch yet: a set-up board or a warm-up, at 0:0 with no finished set.
    if (!Number(r.points_a) && !Number(r.points_b) && !(Array.isArray(r.set_results) && r.set_results.length)) return false;
    var t = updatedMs(r);
    return !isFinite(t) || now - t <= STALE_MS;
  }

  // A game loaded on a board (both names, 0:0, no set yet): "starting soon" in its list row.
  // The board marks the game's own row idle until play starts, so idle counts here, never for the pill.
  function isSoon(r, now) {
    if (!r || (r.status !== 'live' && r.status !== 'idle')) return false;
    if (!r.team_a_name || !r.team_b_name) return false;
    if (Number(r.points_a) || Number(r.points_b) || (Array.isArray(r.set_results) && r.set_results.length)) return false;
    var t = updatedMs(r);
    return isFinite(t) && now - t <= SOON_MS;
  }

  function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9äöüéèà]/g, ''); }

  /** { gameId: row } for game rows live right now. */
  function liveGames(rows, now) {
    var out = {};
    (rows || []).forEach(function (r) {
      var m = /^game-(\d+)$/.exec(String(r && r.channel || ''));
      if (m && (isFresh(r, now) || isSoon(r, now))) out[m[1]] = r;
    });
    return out;
  }

  /** The row's score oriented home/away: { sets: [home, away], points: [home, away] }. */
  function oriented(r, game) {
    var home = norm(game && game.homeTeam), away = norm(game && game.awayTeam);
    var a = norm(r.team_a_name), b = norm(r.team_b_name);
    var swapped = !!home && (b === home || a === away);
    var sets = [Number(r.sets_won_a) || 0, Number(r.sets_won_b) || 0];
    var pts = [Number(r.points_a) || 0, Number(r.points_b) || 0];
    return swapped ? { sets: sets.reverse(), points: pts.reverse() } : { sets: sets, points: pts };
  }

  var live = {};
  var fedOf = {}; // games.id → federation game number, for team pages (data-fed-ids)

  // Only while something is live and the page has team-page rows: one small lookup.
  function loadFedIds() {
    var missing = Object.keys(live).filter(function (id) { return !(id in fedOf); });
    if (!missing.length || !document.querySelector('tr[data-fed-ids]')) return Promise.resolve();
    var filter = encodeURIComponent(JSON.stringify({ id: { _in: missing } }));
    return fetch(DIRECTUS_URL + '/items/games?fields=id,game_id&limit=20&filter=' + filter)
      .then(function (r) { return r.ok ? r.json() : { data: [] }; })
      .then(function (j) {
        missing.forEach(function (id) { fedOf[id] = null; });
        ((j && j.data) || []).forEach(function (g) { fedOf[String(g.id)] = g.game_id ? String(g.game_id) : null; });
      })
      .catch(function () {});
  }

  /** The live games.id for a table row, or null. */
  function liveIdFor(tr) {
    var ids = (tr.dataset.gameIds || '').split(',');
    for (var k = 0; k < ids.length; k++) if (ids[k] && live[ids[k]]) return ids[k];
    var fed = tr.dataset.fedIds;
    if (fed) for (var id in live) if (fedOf[id] && fedOf[id] === fed) return id;
    return null;
  }

  function decorate() {
    var trs = document.querySelectorAll('tr[data-game-ids], tr[data-fed-ids]');
    for (var i = 0; i < trs.length; i++) {
      var tr = trs[i];
      var cell = tr.querySelector('.gt-score');
      var old = tr.querySelector('.gt-live');
      var id = liveIdFor(tr);
      if (!id || !cell) {
        if (old) { old.remove(); tr.classList.remove('gt-row-live'); }
        continue;
      }
      var soon = isSoon(live[id], Date.now());
      var s = oriented(live[id], tr._gameData);
      var key = id + '|' + (soon ? 'soon' : s.sets.join(':') + '|' + s.points.join(':'));
      if (old && old.dataset.key === key) continue; // unchanged: no DOM write, so the observer stays quiet
      var a = old || document.createElement('a');
      if (!old) {
        a.className = 'gt-live';
        // the row itself opens the game modal; this link goes to /live instead
        a.addEventListener('click', function (e) { e.stopPropagation(); });
        cell.appendChild(a);
        tr.classList.add('gt-row-live');
      }
      a.dataset.key = key;
      a.href = hrefFor('game-' + id);
      a.textContent = '';
      a.classList.toggle('gt-live-soon', soon);
      if (soon) {
        a.appendChild(span('gt-live-sets', 'liveStartingSoon', 'Startet bald'));
        a.setAttribute('aria-label', tr('liveStartingSoon', 'Startet bald'));
        continue;
      }
      a.appendChild(span('live-dot'));
      a.appendChild(span('gt-live-sets')).textContent = s.sets[0] + ':' + s.sets[1];
      a.appendChild(span('gt-live-points')).textContent = s.points[0] + ':' + s.points[1];
      a.setAttribute('aria-label', tr('liveStatusLive', 'Live') + ' ' + s.sets[0] + ':' + s.sets[1] + ', ' + s.points[0] + ':' + s.points[1]);
    }
  }

  function poll() {
    if (document.visibilityState === 'hidden') return;
    fetch(URL_, { cache: 'no-store' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (j) {
        var rows = j && j.data;
        var row = pick(rows, Date.now());
        if (row) show(row); else hide();
        live = liveGames(rows, Date.now());
        decorate();
        return loadFedIds().then(decorate);
      })
      // Best-effort: a network blip or missing permission just means no pill.
      .catch(function () { hide(); live = {}; decorate(); });
  }

  // Game tables render after their own fetch; decorate them when they appear.
  if (window.MutationObserver) {
    var queued = false;
    new MutationObserver(function () {
      if (queued || !Object.keys(live).length) return;
      queued = true;
      setTimeout(function () { queued = false; decorate(); loadFedIds().then(decorate); }, 50);
    }).observe(document.documentElement, { childList: true, subtree: true });
  }

  // For the unit test (tests/unit/live-now.test.ts); harmless on the page.
  window.KSCWLiveNow = { pick: pick, isSoon: isSoon, hrefFor: hrefFor, liveGames: liveGames, oriented: oriented };

  poll();
  setInterval(poll, POLL_MS);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') poll();
  });
})();
