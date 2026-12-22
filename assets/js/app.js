/*
 * app.js - the bookmark viewer (index.html).
 * Plain ES5 for old TV browsers. All data is written with textContent, never innerHTML.
 *
 * Data: data/bookmarks.json (made with convert.html). If it is missing, the
 * committed sample data/bookmarks.json.example is shown with a notice.
 * Filter state lives in the URL hash (#c=work&t=data,viz&q=text) so the
 * Back button returns to the same view after opening a bookmark.
 */
(function () {
  'use strict';

  var PAGE_SIZE = 60;
  var TOP_TAGS = 12;
  var MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  var data = null;
  var isDemo = false;
  var state = { category: '', tags: [], q: '' };
  var showAllTags = false;
  var limit = PAGE_SIZE;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined && text !== null) node.textContent = text;
    return node;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  // ----------------------------------------------------------- URL hash state

  function readHash() {
    var next = { category: '', tags: [], q: '' };
    var hash = window.location.hash.replace(/^#/, '');
    hash.split('&').forEach(function (part) {
      if (!part) return;
      var i = part.indexOf('=');
      var key = i === -1 ? part : part.slice(0, i);
      var raw = i === -1 ? '' : part.slice(i + 1);
      var value;
      try { value = decodeURIComponent(raw.replace(/\+/g, ' ')); } catch (e) { value = ''; }
      if (key === 'c') next.category = value;
      else if (key === 't') next.tags = value.split(',').filter(function (t) { return t; });
      else if (key === 'q') next.q = value;
    });
    return next;
  }

  function writeHash() {
    var parts = [];
    if (state.category) parts.push('c=' + encodeURIComponent(state.category));
    if (state.tags.length) parts.push('t=' + state.tags.map(encodeURIComponent).join(','));
    if (state.q) parts.push('q=' + encodeURIComponent(state.q));
    var hash = parts.length ? '#' + parts.join('&') : '';
    var url = window.location.pathname + window.location.search + hash;
    if (window.history && window.history.replaceState) window.history.replaceState(null, '', url);
  }

  // ------------------------------------------------------------------ helpers

  function formatDate(iso) {
    if (!iso) return '';
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
    if (!m) return '';
    return parseInt(m[3], 10) + ' ' + MONTHS[parseInt(m[2], 10) - 1] + ' ' + m[1];
  }

  function safeHref(url) {
    return /^https?:\/\//i.test(url) ? url : '#';
  }

  function setState(change) {
    for (var key in change) {
      if (Object.prototype.hasOwnProperty.call(change, key)) state[key] = change[key];
    }
    limit = PAGE_SIZE;
    writeHash();
    render();
  }

  // ------------------------------------------------------------------- render

  function chip(label, count, active, onClick) {
    var b = el('button', 'chip' + (active ? ' active' : ''));
    b.type = 'button';
    b.setAttribute('aria-pressed', active ? 'true' : 'false');
    b.appendChild(el('span', 'chip-label', label));
    if (count !== null && count !== undefined) b.appendChild(el('span', 'chip-count', String(count)));
    b.onclick = onClick;
    return b;
  }

  function renderCategories(facets) {
    var box = $('categories');
    clear(box);
    box.appendChild(chip('Semua', facets.categoryTotal, !state.category, function () { setState({ category: '' }); }));
    var seen = false;
    facets.categories.forEach(function (c) {
      if (c.name === state.category) seen = true;
      box.appendChild(chip(c.name, c.count, c.name === state.category, function () {
        setState({ category: c.name === state.category ? '' : c.name });
      }));
    });
    if (state.category && !seen) {
      box.appendChild(chip(state.category, 0, true, function () { setState({ category: '' }); }));
    }
  }

  function renderTags(facets) {
    var box = $('tags');
    var more = $('more-tags');
    clear(box);

    var available = facets.tags.slice();
    // Selected tags are always shown, even when they have no remaining results.
    state.tags.forEach(function (t) {
      var found = available.some(function (x) { return x.name === t; });
      if (!found) available.push({ name: t, count: 0 });
    });
    var selected = available.filter(function (x) { return state.tags.indexOf(x.name) !== -1; });
    var others = available.filter(function (x) { return state.tags.indexOf(x.name) === -1; });
    var visibleOthers = showAllTags ? others : others.slice(0, Math.max(0, TOP_TAGS - selected.length));

    selected.concat(visibleOthers).forEach(function (t) {
      var active = state.tags.indexOf(t.name) !== -1;
      box.appendChild(chip('#' + t.name, t.count, active, function () {
        var next = state.tags.slice();
        var i = next.indexOf(t.name);
        if (i === -1) next.push(t.name); else next.splice(i, 1);
        setState({ tags: next });
      }));
    });

    var hidden = others.length - visibleOthers.length;
    if (hidden > 0 || showAllTags && others.length > TOP_TAGS) {
      more.hidden = false;
      more.textContent = showAllTags ? 'Tag lebih sedikit' : 'Tag lainnya (+' + hidden + ')';
    } else {
      more.hidden = true;
    }
    $('tags-section').hidden = available.length === 0;
  }

  function renderList(results) {
    var list = $('list');
    clear(list);
    var shown = results.slice(0, limit);
    shown.forEach(function (b) {
      var li = el('li');
      var a = el('a', 'card');
      a.href = safeHref(b.url);
      a.rel = 'noopener noreferrer';
      a.appendChild(el('span', 'card-title', b.title));
      var meta = b.domain;
      var date = formatDate(b.created);
      if (date) meta += ' \u00b7 ' + date;
      a.appendChild(el('span', 'card-meta', meta));
      if (b.categories.length || b.tags.length) {
        var labels = el('span', 'card-labels');
        b.categories.forEach(function (c) { labels.appendChild(el('span', 'label label-category', c)); });
        b.tags.forEach(function (t) { labels.appendChild(el('span', 'label', '#' + t)); });
        a.appendChild(labels);
      }
      li.appendChild(a);
      list.appendChild(li);
    });

    var moreBtn = $('more');
    var remaining = results.length - shown.length;
    moreBtn.hidden = remaining <= 0;
    if (remaining > 0) moreBtn.textContent = 'Tampilkan lebih banyak (' + remaining + ')';
  }

  function render() {
    if (!data) return;
    var facets = window.HashmarksSearch.facets(data.bookmarks, state);
    renderCategories(facets);
    renderTags(facets);
    renderList(facets.results);

    var status = $('status');
    if (!facets.results.length) {
      status.textContent = 'Tidak ada bookmark yang cocok.';
    } else {
      status.textContent = 'Menampilkan ' + Math.min(limit, facets.results.length) + ' dari ' + facets.results.length + ' bookmark';
    }
    var anyFilter = state.category || state.tags.length || state.q;
    $('reset').hidden = !anyFilter;
    if ($('q').value !== state.q) $('q').value = state.q;
  }

  // --------------------------------------------------------------------- data

  function validate(json) {
    if (!json || !Array.isArray(json.bookmarks)) throw new Error('Format JSON tidak dikenali');
    json.bookmarks.forEach(function (b) {
      b.categories = Array.isArray(b.categories) ? b.categories : [];
      b.tags = Array.isArray(b.tags) ? b.tags : [];
      b.title = b.title || b.domain || b.url || '';
      b.domain = b.domain || '';
    });
    return json;
  }

  function setData(json, demo, keepHash) {
    data = validate(json);
    isDemo = !!demo;
    $('demo').hidden = !isDemo;
    var parts = [data.bookmarks.length + ' bookmark'];
    if (data.generated_at) parts.push('diperbarui ' + formatDate(data.generated_at));
    $('summary').textContent = parts.join(' \u00b7 ');
    state = keepHash ? readHash() : { category: '', tags: [], q: '' };
    limit = PAGE_SIZE;
    if (!keepHash) writeHash();
    render();
  }

  function showError(message) {
    $('status').textContent = message;
    $('summary').textContent = '';
  }

  function fetchJson(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (res) {
      if (!res.ok) throw new Error(url + ': HTTP ' + res.status);
      return res.json();
    });
  }

  function hostOf(url) {
    var a = document.createElement('a');
    a.href = url;
    return a.hostname || url;
  }

  function load() {
    // config.js (written by scripts/build.js) may point to data hosted elsewhere.
    var config = window.HashmarksConfig || {};
    if (config.dataUrl) {
      fetchJson(config.dataUrl)
        .then(function (json) { setData(json, false, true); })
        .catch(function () {
          showError('Tidak bisa memuat data dari ' + hostOf(config.dataUrl) + '. Periksa alamatnya, dan pastikan server data mengirim header CORS (Access-Control-Allow-Origin).');
        });
      return;
    }
    fetchJson('data/bookmarks.json')
      .then(function (json) { setData(json, false, true); })
      .catch(function () {
        return fetchJson('data/bookmarks.json.example')
          .then(function (json) { setData(json, true, true); });
      })
      .catch(function () {
        showError('Data bookmark tidak ditemukan. Buat bookmarks.json lewat convert.html, atau muat file JSON di bagian bawah halaman.');
      });
  }

  // ------------------------------------------------------------------- wiring

  function init() {
    var search = $('q');
    var timer = null;
    search.oninput = function () {
      if (timer) clearTimeout(timer);
      timer = setTimeout(function () { setState({ q: search.value.replace(/^\s+/, '') }); }, 150);
    };
    $('reset').onclick = function () { setState({ category: '', tags: [], q: '' }); search.value = ''; };
    $('more').onclick = function () { limit += PAGE_SIZE; render(); };
    $('more-tags').onclick = function () { showAllTags = !showAllTags; render(); };
    $('file').onchange = function () {
      var file = this.files && this.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        try { setData(JSON.parse(reader.result), false, false); }
        catch (e) { showError('File JSON tidak valid: ' + e.message); }
      };
      reader.readAsText(file);
    };
    window.onhashchange = function () {
      var next = readHash();
      if (next.category !== state.category || next.tags.join() !== state.tags.join() || next.q !== state.q) {
        state = next;
        limit = PAGE_SIZE;
        render();
      }
    };
    load();
  }

  init();
})();
