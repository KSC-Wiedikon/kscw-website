/**
 * Game Detail Modal — public website version of Wiedisync's GameDetailModal.
 * Shows: teams, score, sets, date/time, venue + Google Maps link.
 * No auth, no participation, no scorer duties.
 *
 * Usage: call showGameModal(game, locale) where game is a KSCW.games[] object.
 */
(function () {
  'use strict';

  var overlay = null;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }

  function createChipSpan(game) {
    var chip = el('span', 'chip');
    if (game.teamColor) {
      chip.style.background = game.teamColor;
      chip.style.color = '#fff';
      chip.textContent = game.teamShort || game.teamName || '';
    } else {
      chip.style.background = 'var(--border)';
      chip.style.color = 'var(--text-secondary)';
      chip.textContent = game.teamShort || game.teamName || '';
    }
    return chip;
  }

  // ── Cup games ─────────────────────────────────────────────────────────
  // `games` carries no competition-type field; the only marker a cup fixture
  // has is its league string ("Züri Cup — 1/8-Final, Spiel 4", "Mobiliar
  // Volley Cup — Tour 2, Spiel 26"). Word-bounded so a league that merely
  // contains the letters (e.g. a club name) doesn't match.
  var CUP_RE = /\b(cup|pokal|coupe)\b/i;

  function isCupGame(game) {
    return !!game && CUP_RE.test(game.league || '');
  }

  // Lucide "trophy" (vendored 0.577.0). Built here rather than via
  // `<i data-lucide>`: game rows are created after lucide.createIcons() has
  // already run, so the placeholder would never be replaced.
  var TROPHY_PATHS = [
    'M10 14.66v1.626a2 2 0 0 1-.976 1.696A5 5 0 0 0 7 21.978',
    'M14 14.66v1.626a2 2 0 0 0 .976 1.696A5 5 0 0 1 17 21.978',
    'M18 9h1.5a1 1 0 0 0 0-5H18',
    'M4 22h16',
    'M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z',
    'M6 9H4.5a1 1 0 0 1 0-5H6'
  ];

  /**
   * Trophy marker for cup fixtures.
   * @param {string|null} label competition name for the tooltip / screen
   *   readers; pass null where the surrounding text already names it.
   */
  function createCupIcon(label) {
    var ns = 'http://www.w3.org/2000/svg';
    var span = el('span', 'game-cup-icon');
    if (label) {
      span.title = label;
      span.setAttribute('role', 'img');
      span.setAttribute('aria-label', label);
    } else {
      span.setAttribute('aria-hidden', 'true');
    }
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    for (var i = 0; i < TROPHY_PATHS.length; i++) {
      var p = document.createElementNS(ns, 'path');
      p.setAttribute('d', TROPHY_PATHS[i]);
      svg.appendChild(p);
    }
    span.appendChild(svg);
    return span;
  }

  // Shared with the game tables (homepage + team pages), which are rendered
  // by their own scripts but load this one first.
  window.KSCWGameIcons = { isCupGame: isCupGame, createCupIcon: createCupIcon };

  function infoRow(label, value) {
    var row = el('div', 'gm-row');
    row.appendChild(el('span', 'gm-label', label));
    if (typeof value === 'string') {
      row.appendChild(el('span', 'gm-value', value));
    } else {
      var v = el('span', 'gm-value');
      v.appendChild(value);
      row.appendChild(v);
    }
    return row;
  }

  // Close button SVG built via DOM (no innerHTML needed)
  function createCloseSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('width', '20');
    svg.setAttribute('height', '20');
    svg.setAttribute('viewBox', '0 0 20 20');
    svg.setAttribute('fill', 'currentColor');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('fill-rule', 'evenodd');
    path.setAttribute('clip-rule', 'evenodd');
    path.setAttribute('d', 'M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z');
    svg.appendChild(path);
    return svg;
  }

  function close() {
    liveGen++;
    if (liveTimer) { clearInterval(liveTimer); liveTimer = null; }
    if (overlay && overlay.parentNode) {
      overlay.parentNode.removeChild(overlay);
      overlay = null;
      document.body.style.overflow = '';
    }
  }

  // ── Running score on the open modal ─────────────────────────────────────
  // The hall board writes its live row as game-<games.id> on every point; live-now.js
  // decides freshness and orientation (same rules as the pill and the list rows). The
  // modal polls that row while open, and once after the game when the board's result
  // is in live_history (pending-results.js) but the sync has not made it official.
  var LIVE_POLL_MS = 30000;
  var LIVE_FIELDS = 'channel,status,team_a_name,team_b_name,team_a_short,team_b_short,points_a,points_b,sets_won_a,sets_won_b,date_updated,ts,source,set_results';
  var liveTimer = null;
  var liveGen = 0; // bumped by close(): a late response for an old modal is dropped
  var dbIdCache = {}; // federation key → games.id

  function zurichToday() { return new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Zurich' }); }

  function normTeam(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9äöüéèà]/g, ''); }

  // Same test as live-now.js oriented(): the board may list the home side as team B.
  function boardSwapped(row, game) {
    var home = normTeam(game.homeTeam);
    return !!home && (normTeam(row.team_b_name) === home || normTeam(row.team_a_name) === normTeam(game.awayTeam));
  }

  // games.id: the homepage passes it as `id`; team pages pass the federation key only.
  function dbIdOf(game) {
    if ('gameId' in game) return Promise.resolve(game.id ? String(game.id) : null);
    var fed = String(game.id || '');
    if (!fed) return Promise.resolve(null);
    if (fed in dbIdCache) return Promise.resolve(dbIdCache[fed]);
    return fetch(DIRECTUS_URL + '/items/games?limit=1&fields=id&filter[game_id][_eq]=' + encodeURIComponent(fed))
      .then(function (r) { return r.ok ? r.json() : { data: [] }; })
      .then(function (j) {
        var id = j.data && j.data[0] ? String(j.data[0].id) : null;
        dbIdCache[fed] = id;
        return id;
      })
      .catch(function () { return null; });
  }

  // Text for one score line: sets won, finished set scores, current set points — all home:away.
  function scoreText(sets, finished, points) {
    var out = sets[0] + ':' + sets[1];
    if (finished.length) out += '  (' + finished.join(', ') + ')';
    if (points) out += '  ' + points[0] + ':' + points[1];
    return out;
  }

  function paintLive(box, text, tag, id, isDE) {
    box.textContent = '';
    if (!text) return;
    var t = el('span', tag === 'live' ? 'gm-live-tag is-live' : 'gm-live-tag', tag === 'live' ? 'Live' : (isDE ? 'Provisorisch' : 'Provisional'));
    box.appendChild(t);
    box.appendChild(document.createTextNode(' ' + text + ' '));
    if (id) {
      var a = el('a', '', isDE ? 'Live-Ticker' : 'Live ticker');
      a.href = '/live?channel=game-' + encodeURIComponent(id);
      box.appendChild(a);
    }
  }

  function startLive(game, box, isDE) {
    var day = String(game.date || '').slice(0, 10);
    if (!day || game.status === 'completed' || game.status === 'postponed' || game.status === 'cancelled') return;
    if (game.sport === 'basketball' || game.teamSport === 'basketball') return; // volleyball sets only
    var gen = ++liveGen;
    var today = zurichToday();
    var historyDone = !!game.provisional; // the modal already shows a provisional score
    dbIdOf(game).then(function (id) {
      if (!id || gen !== liveGen) return;

      function fromHistory() {
        if (historyDone || !window.KSCWPendingResults) return;
        historyDone = true;
        window.KSCWPendingResults.loadLive(day).then(function (rows) {
          if (gen !== liveGen) return;
          var s = window.KSCWPendingResults.liveScore({ ids: [id], date: day, homeTeam: game.homeTeam, awayTeam: game.awayTeam, sport: game.sport }, rows);
          if (!s) return;
          var fin = (s.sets || []).map(function (x) { return x.home + ':' + x.away; });
          paintLive(box, scoreText([s.home, s.away], fin, null), 'provisional', null, isDE);
        });
      }

      function tick() {
        if (gen !== liveGen) return;
        fetch(DIRECTUS_URL + '/items/live_scores?limit=1&filter[channel][_eq]=game-' + id + '&fields=' + LIVE_FIELDS)
          .then(function (r) { return r.ok ? r.json() : { data: [] }; })
          .then(function (j) {
            if (gen !== liveGen) return;
            var row = (j.data || [])[0];
            var fresh = row && window.KSCWLiveNow ? window.KSCWLiveNow.liveGames([row], Date.now())[id] : null;
            var played = fresh && (Number(fresh.points_a) || Number(fresh.points_b) || (fresh.set_results || []).length);
            if (played) {
              var o = window.KSCWLiveNow.oriented(fresh, game);
              var swapped = boardSwapped(fresh, game);
              var fin = (fresh.set_results || []).map(function (s) {
                var a = Number(s && s.a) || 0, b = Number(s && s.b) || 0;
                return swapped ? b + ':' + a : a + ':' + b;
              });
              paintLive(box, scoreText(o.sets, fin, o.points), 'live', id, isDE);
              return;
            }
            paintLive(box, '', null, null, isDE);
            fromHistory();
          })
          .catch(function () { /* no live line — the modal is unchanged */ });
      }

      tick();
      if (day === today) liveTimer = setInterval(tick, LIVE_POLL_MS);
    });
  }

  // ── Video recordings on game rows (wiedisync migration 375) ─────────────
  // Only links a coach toggled "Show on website" are ever served; member-only ones
  // stay in wiedisync. One batched request per table, cached per game key, so a
  // tab/language re-render does not refetch.
  var DIRECTUS_URL = window.__KSCW_DIRECTUS || ((window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
    ? 'https://directus-dev.kscw.ch' : 'https://directus.kscw.ch');
  var recordingCache = {}; // key → [{ url, title }] ([] = fetched, none)

  function recordingKey(game) {
    // team pages carry only the federation key in `id`; the homepage has both.
    var key = game && (game.gameId || game.id);
    key = key == null ? '' : String(key);
    return /^(\d+|(vb|bb)_[A-Za-z0-9_-]+)$/.test(key) ? key : null;
  }

  function createVideoSvg() {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '18');
    svg.setAttribute('height', '18');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true');
    var p = document.createElementNS(ns, 'path');
    p.setAttribute('d', 'm16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5');
    var r = document.createElementNS(ns, 'rect');
    r.setAttribute('x', '2'); r.setAttribute('y', '6');
    r.setAttribute('width', '14'); r.setAttribute('height', '12'); r.setAttribute('rx', '2');
    svg.appendChild(p);
    svg.appendChild(r);
    return svg;
  }

  // A website link on a game not played yet is its livestream (see livestreams.js):
  // the row is highlighted and the icon reads as a stream badge rather than a replay.
  // Judged by date, not status/score: team-page rows carry status 'completed' and a
  // 0 score for every fixture (their feed has a score field on unplayed games too).
  //
  // A game that is already played (completed, or carrying a provisional hall
  // scoreboard score) is not upcoming even when it is dated today — it showed a
  // "Livestream" pill under Recent Results (audit 2026-09-28, F-51). Team-page
  // rows now carry the real status too (F-12), so this gate holds there as well.
  function isUpcoming(game) {
    if (!game || game.status === 'cancelled' || !game.date) return false;
    if (game.status === 'completed' || game.provisional) return false;
    var today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Zurich' });
    return String(game.date).slice(0, 10) >= today;
  }

  // Own cell at the right end of the row (grid column before the score), not in
  // the date cell: tucked beside the date it was easy to miss.
  function addVideoIcons(tr, list) {
    if (tr.querySelector('.gt-rec')) return;
    var cell = document.createElement('td');
    cell.className = 'gt-rec';
    var scoreCell = tr.querySelector('.gt-score');
    tr.insertBefore(cell, scoreCell || null);
    var isDE = (document.documentElement.lang || 'de') !== 'en';
    var stream = isUpcoming(tr._gameData);
    if (stream) tr.classList.add('gt-row-stream');
    list.forEach(function (r, i) {
      // https only — the server enforces it too; never hand an href anything else.
      if (!r || typeof r.url !== 'string' || !/^https:\/\//i.test(r.url)) return;
      var a = document.createElement('a');
      a.className = stream ? 'gt-video gt-video--stream' : 'gt-video';
      a.href = r.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      var base = stream ? 'Livestream' : 'Video';
      var label = r.title || (list.length > 1 ? base + ' ' + (i + 1) : base);
      a.title = label;
      a.setAttribute('aria-label', label + (isDE ? ' (neues Fenster)' : ' (new window)'));
      // The row itself opens the game modal — the icon must not.
      a.addEventListener('click', function (e) { e.stopPropagation(); });
      if (stream && i === 0) {
        var dot = document.createElement('span');
        dot.className = 'live-dot';
        a.appendChild(dot);
      }
      a.appendChild(createVideoSvg());
      var text = document.createElement('span');
      text.className = 'gt-video-label';
      text.textContent = list.length > 1 ? String(i + 1) : base;
      a.appendChild(text);
      cell.appendChild(a);
    });
  }

  function decorateRecordings(root) {
    if (!root) return;
    var rows = Array.prototype.slice.call(root.querySelectorAll('tr')).filter(function (tr) {
      return tr._gameData && recordingKey(tr._gameData);
    });
    if (!rows.length) return;
    var apply = function () {
      rows.forEach(function (tr) {
        var list = recordingCache[recordingKey(tr._gameData)];
        if (list && list.length) addVideoIcons(tr, list);
      });
    };
    var missing = [];
    rows.forEach(function (tr) {
      var k = recordingKey(tr._gameData);
      if (!(k in recordingCache) && missing.indexOf(k) === -1) missing.push(k);
    });
    if (!missing.length) { apply(); return; }
    var chunks = [];
    for (var i = 0; i < missing.length; i += 300) chunks.push(missing.slice(i, i + 300));
    Promise.all(chunks.map(function (keys) {
      return fetch(DIRECTUS_URL + '/kscw/public/game-recordings?games=' + encodeURIComponent(keys.join(',')))
        .then(function (r) { return r.ok ? r.json() : { data: {} }; })
        .then(function (res) {
          var data = (res && res.data) || {};
          keys.forEach(function (k) { recordingCache[k] = Array.isArray(data[k]) ? data[k] : []; });
        });
    }))
      .then(apply)
      .catch(function () { /* no icons — the table is unaffected */ });
  }

  window.KSCWRecordings = { decorate: decorateRecordings };

  window.showGameModal = function (game, locale) {
    if (overlay) close();

    // Default to the live document language when no locale is passed, so the
    // modal matches the active UI language even if a caller omits the param.
    if (!locale) locale = document.documentElement.lang || 'de';
    var isDE = locale !== 'en';

    document.body.style.overflow = 'hidden';
    overlay = el('div', 'game-modal-overlay');
    overlay.addEventListener('click', function (e) {
      if (e.target === overlay) close();
    });

    var modal = el('div', 'game-modal');
    overlay.appendChild(modal);

    // ── Header: league badge + team chip + close btn
    var header = el('div', 'gm-header');
    var left = el('div');
    left.style.display = 'flex';
    left.style.alignItems = 'center';
    left.style.gap = '0.5rem';
    if (game.league) {
      var leagueBadge = el('span', 'badge', game.league);
      if (isCupGame(game)) {
        leagueBadge.classList.add('badge-cup');
        // Decorative: the badge text already spells out the competition.
        leagueBadge.insertBefore(createCupIcon(null), leagueBadge.firstChild);
      }
      left.appendChild(leagueBadge);
    }
    left.appendChild(createChipSpan(game));
    header.appendChild(left);

    var closeBtn = el('button', 'gm-close');
    closeBtn.appendChild(createCloseSvg());
    closeBtn.addEventListener('click', close);
    header.appendChild(closeBtn);
    modal.appendChild(header);

    // ── Score section
    var scoreSection = el('div', 'gm-score-section');
    var teamsRow = el('div', 'gm-teams-row');

    var homeEl = el('div', 'gm-team-name home-side', game.homeTeam);
    if (game.type === 'home') homeEl.classList.add('kscw');
    teamsRow.appendChild(homeEl);

    var center = el('div', 'gm-score-center');
    if ((game.status === 'completed' || game.provisional) && (game.score || (game.homeScore != null && game.awayScore != null))) {
      var homeS = game.homeScore || 0;
      var awayS = game.awayScore || 0;
      var isHome = game.type === 'home' || game.isHome;
      var isWin = isHome ? homeS > awayS : awayS > homeS;
      var isLoss = isHome ? homeS < awayS : awayS < homeS;
      var isBasketballTie = homeS === awayS && (game.sport === 'basketball' || game.teamSport === 'basketball');
      var homeSpan = el('span', '', String(homeS));
      var awaySpan = el('span', '', String(awayS));
      if (isBasketballTie) {
        homeSpan.style.color = 'var(--kscw-gold)';
        awaySpan.style.color = 'var(--kscw-gold)';
      } else {
        homeSpan.style.color = (game.type === 'home' || game.isHome)
          ? (isWin ? 'var(--success)' : isLoss ? 'var(--danger)' : 'var(--text)')
          : 'var(--text-muted)';
        awaySpan.style.color = (game.type === 'away' || !game.isHome)
          ? (isWin ? 'var(--success)' : isLoss ? 'var(--danger)' : 'var(--text)')
          : 'var(--text-muted)';
      }
      center.appendChild(homeSpan);
      center.appendChild(el('span', 'colon', ':'));
      center.appendChild(awaySpan);
    } else {
      center.appendChild(el('span', 'gm-vs', 'vs'));
    }
    teamsRow.appendChild(center);

    var awayEl = el('div', 'gm-team-name', game.awayTeam);
    if (game.type === 'away') awayEl.classList.add('kscw');
    teamsRow.appendChild(awayEl);
    scoreSection.appendChild(teamsRow);

    // Running / provisional score from the hall board (filled in by startLive).
    var liveBox = el('div', 'gm-live');
    scoreSection.appendChild(liveBox);
    startLive(game, liveBox, isDE);

    // Sets breakdown
    if (game.setsJson && game.setsJson.length > 0) {
      var table = el('table', 'gm-sets');
      var thead = el('thead');
      var hrow = el('tr');
      hrow.appendChild(el('th', '', ''));
      for (var si = 0; si < game.setsJson.length; si++) {
        hrow.appendChild(el('th', '', (isDE ? 'Satz ' : 'Set ') + (si + 1)));
      }
      thead.appendChild(hrow);
      table.appendChild(thead);

      var tbody = el('tbody');
      var homeRow = el('tr');
      homeRow.appendChild(el('td', '', isDE ? 'Heim' : 'Home'));
      var awayRow = el('tr');
      awayRow.appendChild(el('td', '', isDE ? 'Ausw.' : 'Away'));
      for (var sj = 0; sj < game.setsJson.length; sj++) {
        var s = game.setsJson[sj];
        var sh = s.home || 0;
        var sa = s.away || 0;
        var kscwWonSet = (sh > sa) === (game.type === 'home');
        homeRow.appendChild(el('td', kscwWonSet ? 'set-won' : 'set-lost', String(sh)));
        awayRow.appendChild(el('td', kscwWonSet ? 'set-won' : 'set-lost', String(sa)));
      }
      tbody.appendChild(homeRow);
      tbody.appendChild(awayRow);
      table.appendChild(tbody);
      scoreSection.appendChild(table);
    }

    modal.appendChild(scoreSection);

    // ── Game Info section
    var info = el('div', 'gm-section');
    info.appendChild(el('div', 'gm-section-title', isDE ? 'Spielinfo' : 'Game Info'));
    var dateLocale = isDE ? 'de-CH' : 'en-GB';
    var dateStr = game.date ? (game.date.length > 10 ? game.date.slice(0, 10) : game.date) : '';
    var dateLong = dateStr ? new Date(dateStr + 'T12:00:00').toLocaleDateString(dateLocale, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }) : '\u2013';
    info.appendChild(infoRow(isDE ? 'Datum' : 'Date', dateLong));
    info.appendChild(infoRow(isDE ? 'Anpfiff' : 'Kickoff', game.time ? game.time.slice(0, 5) : '\u2013'));
    var gameIsHome = game.type === 'home' || game.isHome;
    info.appendChild(infoRow(isDE ? 'Typ' : 'Type', gameIsHome ? (isDE ? 'Heimspiel' : 'Home') : (isDE ? 'Ausw\u00e4rtsspiel' : 'Away')));
    // Official game number = the federation key without its vb_/bb_ prefix. The
    // homepage passes the Directus row id as `id` and the federation key as
    // `gameId`; team pages pass only the federation key, as `id`. Tournament
    // (bpt_) and manual rows have no official number, so nothing is shown.
    var gameNo = String(('gameId' in game ? game.gameId : game.id) || '').replace(/^(vb|bb)_/, '');
    if (/^\d+$/.test(gameNo)) {
      info.appendChild(infoRow(isDE ? 'Spielnr.' : 'Game #', gameNo));
    }
    if (game.season) {
      info.appendChild(infoRow(isDE ? 'Saison' : 'Season', game.season));
    }
    modal.appendChild(info);

    // ── Officials section (referees, scorers, BB officials)
    var hasOfficials = (game.referees && game.referees.length) || game.scorerTeam || game.scorerName || game.bbOfficials;
    if (hasOfficials) {
      var officials = el('div', 'gm-section');
      officials.appendChild(el('div', 'gm-section-title', isDE ? 'Offizielle' : 'Officials'));

      // Referees — one row per referee labeled 1SR / 2SR (volleyball convention)
      if (game.referees && game.referees.length) {
        var srLabels = ['1SR', '2SR', '3SR'];
        for (var ri = 0; ri < game.referees.length; ri++) {
          var r = game.referees[ri];
          var refName = [r.first_name, r.last_name].filter(Boolean).join(' ');
          officials.appendChild(infoRow(srLabels[ri] || ('SR ' + (ri + 1)), refName));
        }
      }

      // Scorer — show named scorer when assigned, otherwise the duty team
      if (game.scorerName || game.scorerTeam) {
        var scorerLabel = isDE ? 'Schreiber' : 'Scorer';
        var scorerVal = game.scorerName
          ? (game.scorerTeam ? game.scorerName + ' (' + game.scorerTeam + ')' : game.scorerName)
          : game.scorerTeam;
        officials.appendChild(infoRow(scorerLabel, scorerVal));
      }

      // Basketball officials
      if (game.bbOfficials) {
        if (game.bbOfficials.scorer) {
          officials.appendChild(infoRow('Scorer', game.bbOfficials.scorer));
        }
        if (game.bbOfficials.timekeeper) {
          officials.appendChild(infoRow('Timekeeper', game.bbOfficials.timekeeper));
        }
        if (game.bbOfficials.shot_clock) {
          officials.appendChild(infoRow('24s Official', game.bbOfficials.shot_clock));
        }
      }

      modal.appendChild(officials);
    }

    // ── Venue section
    var hallData = game.hall;
    if (hallData && (hallData.name || hallData.address)) {
      var venue = el('div', 'gm-section');
      venue.appendChild(el('div', 'gm-section-title', isDE ? 'Spielort' : 'Venue'));
      if (hallData.name) {
        venue.appendChild(infoRow(isDE ? 'Halle' : 'Hall', hallData.name));
      }
      var addr = [hallData.address, hallData.city].filter(Boolean).join(', ');
      if (addr) {
        venue.appendChild(infoRow(isDE ? 'Adresse' : 'Address', addr));
      }
      // Hall maps_url is Directus data we did not author: vet it through the
      // shared scheme guard (loaded by BaseLayout) before it reaches an href.
      // Fails closed — no guard, no link (audit 2026-09-28, PR-5).
      var rawMapsUrl = hallData.mapsUrl || hallData.maps_url;
      var mapsUrl = rawMapsUrl && typeof window.kscwSafeHref === 'function'
        ? window.kscwSafeHref(rawMapsUrl) : '';
      if (mapsUrl) {
        var mapsLink = el('a', 'gm-link', 'Google Maps \u2197');
        mapsLink.href = mapsUrl;
        mapsLink.target = '_blank';
        mapsLink.rel = 'noopener noreferrer';
        venue.appendChild(infoRow(isDE ? 'Karte' : 'Map', mapsLink));
      }
      modal.appendChild(venue);
    }

    document.body.appendChild(overlay);

    // Escape key
    function onKey(e) {
      if (e.key === 'Escape') {
        close();
        document.removeEventListener('keydown', onKey);
      }
    }
    document.addEventListener('keydown', onKey);
  };
})();
