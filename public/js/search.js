/* ================================================================
   KSC Wiedikon — Site search (client-side, bilingual)
   Loads a small page index + both language dictionaries, so a query
   in German OR English finds the right page. Results are shown in the
   active language. No dependencies.
   ================================================================ */
(function () {
  'use strict';

  var overlay = document.getElementById('site-search');
  if (!overlay) return;

  var input = overlay.querySelector('[data-search-input]');
  var resultsEl = overlay.querySelector('[data-search-results]');
  var openBtns = document.querySelectorAll('[data-search-open]');
  var closeBtn = overlay.querySelector('[data-search-close]');

  var index = null;      // [{ url, titleKey, descKey, section }]
  var dicts = null;      // { de: {...}, en: {...} }
  var loading = false;
  var activeIdx = -1;    // keyboard-highlighted result

  function lang() {
    return (window.i18n && window.i18n.getLang && window.i18n.getLang()) ||
      document.documentElement.lang || 'de';
  }
  // Active-language labels come from the i18n engine, so a Seitentexte override
  // shows here exactly as it does on the page itself (audit 2026-09-28, F-54).
  // The locally fetched dictionaries are only the fallback — and the bilingual
  // haystack, which needs BOTH languages at once.
  function tr(key) {
    if (!key) return '';
    if (window.i18n && typeof window.i18n.t === 'function') {
      var live = window.i18n.t(key);
      if (live && live !== key) return live;
    }
    var d = dicts || {};
    var l = lang();
    return (d[l] && d[l][key]) || (d.de && d.de[key]) || key;
  }

  // Lazily fetch the index + both dictionaries on first open.
  function ensureData() {
    if (index || loading) return Promise.resolve();
    loading = true;
    // Same content-hashed URLs the engine uses (BaseLayout → window.__I18N_V).
    // Unversioned, these were a separate cache entry that could serve a
    // four-hour-old dictionary after a deploy (F-54) — and a second download of
    // a file the engine already has.
    function dictUrl(l) {
      var v = (window.__I18N_V && window.__I18N_V[l]) || '';
      return '/js/i18n/' + l + '.json' + (v ? '?v=' + v : '');
    }
    return Promise.all([
      fetch('/search-index.json').then(function (r) { return r.json(); }),
      fetch(dictUrl('de')).then(function (r) { return r.json(); }),
      fetch(dictUrl('en')).then(function (r) { return r.json(); })
    ]).then(function (res) {
      index = res[0];
      dicts = { de: res[1], en: res[2] };
      // Precompute a lowercase bilingual haystack per entry.
      //
      // ⚠ This used to read ONLY dicts[...][titleKey|descKey], which quietly made the
      // index un-extendable: a team page's title is "D1" — a data value, not a
      // dictionary key — so every lookup returned undefined, the haystack came out
      // EMPTY and the entry matched nothing, while still RENDERING fine in the results
      // list because tr() falls back to the key itself. Adding team entries without
      // this change would have looked correct and done nothing.
      //
      // Entries may therefore now carry literal `title` / `desc` strings (used by the
      // build-generated team entries) and a `keywords` string for terms a visitor
      // types but the page copy never says — "probetraining", "kosten", "beitrag".
      for (var i = 0; i < index.length; i++) {
        var e = index[i];
        var parts = [
          dicts.de[e.titleKey], dicts.en[e.titleKey],
          dicts.de[e.descKey], dicts.en[e.descKey],
          e.title, e.desc, e.keywords
        ];
        e._hay = parts.filter(Boolean).join('  ').toLowerCase();
      }
      loading = false;
    }).catch(function () { loading = false; });
  }

  // Forgiving match: case, accents and umlauts are ignored (zurich finds Zürich).
  function fold(str) {
    return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  function search(q) {
    q = fold((q || '').trim());
    if (!index) return [];
    if (!q) return index.slice();
    // AND across whitespace-separated terms, matched on the bilingual haystack.
    var terms = q.split(/\s+/);
    return index.filter(function (e) {
      for (var i = 0; i < terms.length; i++) {
        if (e._hay.indexOf(terms[i]) === -1) return false;
      }
      return true;
    });
  }

  function render(list) {
    activeIdx = -1;
    resultsEl.textContent = '';
    if (!list.length) {
      var empty = document.createElement('p');
      empty.className = 'search-empty';
      empty.textContent = tr('searchNoResults');
      resultsEl.appendChild(empty);
      return;
    }
    var frag = document.createDocumentFragment();
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      var a = document.createElement('a');
      a.className = 'search-result';
      a.href = e.url;
      a.setAttribute('role', 'option');
      var title = document.createElement('span');
      title.className = 'search-result-title';
      // A literal title wins over a key lookup — team entries have no dictionary key.
      title.textContent = (e.title || tr(e.titleKey)).replace(/\s+—\s+KSC Wiedikon$/, '');
      a.appendChild(title);
      if (e.section) {
        var sec = document.createElement('span');
        sec.className = 'search-result-section';
        sec.textContent = tr(e.section);
        a.appendChild(sec);
      }
      frag.appendChild(a);
    }
    resultsEl.appendChild(frag);
  }

  function update() { render(search(input.value)); }

  function open() {
    ensureData().then(function () {
      overlay.classList.add('open');
      overlay.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
      input.value = '';
      render(search(''));
      setTimeout(function () { input.focus(); }, 30);
    });
  }
  function close() {
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  // Keyboard navigation within the results list.
  function moveActive(delta) {
    var items = resultsEl.querySelectorAll('.search-result');
    if (!items.length) return;
    activeIdx = (activeIdx + delta + items.length) % items.length;
    for (var i = 0; i < items.length; i++) items[i].classList.toggle('active', i === activeIdx);
    items[activeIdx].scrollIntoView({ block: 'nearest' });
  }

  openBtns.forEach(function (b) { b.addEventListener('click', open); });
  if (closeBtn) closeBtn.addEventListener('click', close);
  overlay.addEventListener('click', function (e) { if (e.target === overlay) close(); });
  input.addEventListener('input', update);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveActive(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
    else if (e.key === 'Enter') {
      var items = resultsEl.querySelectorAll('.search-result');
      if (activeIdx >= 0 && items[activeIdx]) { window.location.href = items[activeIdx].href; }
      else if (items.length === 1) { window.location.href = items[0].href; }
    }
  });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && overlay.classList.contains('open')) close();
    // Cmd/Ctrl+K opens search from anywhere.
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); open(); }
  });

  // Keep results in the active language when the toggle switches mid-search.
  document.addEventListener('langChanged', function () {
    if (overlay.classList.contains('open')) update();
  });
})();
