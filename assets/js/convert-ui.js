/*
 * convert-ui.js - the converter page (convert.html).
 * Reads bookmark files locally, runs HashmarksConvert, offers bookmarks.json for download.
 */
(function () {
  'use strict';

  var core = window.HashmarksConvert;
  var STORE_KEY = 'hashmarks.convert.options';
  var sources = []; // { name, items }
  var lastResult = null;

  function $(id) { return document.getElementById(id); }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  // ------------------------------------------------------------------ options

  function loadOptions() {
    try {
      var saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
      if (typeof saved.folder === 'string') $('opt-folder').value = saved.folder;
      if (typeof saved.prefix === 'string') $('opt-prefix').value = saved.prefix;
      if (typeof saved.catTag === 'boolean') $('opt-cat-tag').checked = saved.catTag;
    } catch (e) { /* storage unavailable: defaults are fine */ }
  }

  function saveOptions() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        folder: $('opt-folder').value,
        prefix: $('opt-prefix').value,
        catTag: $('opt-cat-tag').checked
      }));
    } catch (e) { /* ignore */ }
  }

  function readOptions() {
    var folders = $('opt-folder').value.split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    return {
      raindropFolders: folders,
      categoryPrefix: $('opt-prefix').value.trim() || 'c-',
      categoryAsTag: $('opt-cat-tag').checked
    };
  }

  // ------------------------------------------------------------------- render

  function stat(label, value) {
    var li = el('li');
    li.appendChild(el('span', null, label));
    li.appendChild(el('b', null, String(value)));
    return li;
  }

  function chips(box, entries, prefix) {
    clear(box);
    if (!entries.length) { box.appendChild(el('span', 'muted', 'Tidak ada')); return; }
    entries.forEach(function (e) {
      var chip = el('span', 'chip');
      chip.appendChild(el('span', 'chip-label', prefix + e[0]));
      if (e[1] !== null) chip.appendChild(el('span', 'chip-count', String(e[1])));
      box.appendChild(chip);
    });
  }

  function render(out) {
    var result = out.result;
    var stats = out.stats;
    var noCategory = result.bookmarks.filter(function (b) { return !b.categories.length; }).length;
    var rare = Object.keys(result.tags).filter(function (t) { return result.tags[t] === 1; });

    var ul = $('stats');
    clear(ul);
    ul.appendChild(stat('File dibaca', sources.length));
    ul.appendChild(stat('Bookmark dibaca', stats.read + ' (' + stats.fromRaindrop + ' dari folder Raindrop)'));
    ul.appendChild(stat('Dilewati (bukan http/https)', stats.skipped));
    ul.appendChild(stat('Duplikat digabung', stats.merged));
    ul.appendChild(stat('Bookmark unik', result.bookmarks.length));
    ul.appendChild(stat('Tanpa kategori', noCategory));
    ul.appendChild(stat('Kategori / tag', Object.keys(result.categories).length + ' / ' + Object.keys(result.tags).length));

    chips($('cat-list'), Object.keys(result.categories).map(function (k) { return [k, result.categories[k]]; }), '');
    chips($('tag-list'), Object.keys(result.tags).map(function (k) { return [k, result.tags[k]]; }), '#');
    chips($('rare-list'), rare.map(function (k) { return [k, null]; }), '#');

    var preview = $('preview');
    clear(preview);
    result.bookmarks.slice(0, 8).forEach(function (b) {
      var li = el('li');
      var card = el('div', 'card');
      card.appendChild(el('span', 'card-title', b.title));
      card.appendChild(el('span', 'card-meta', b.domain + (b.created ? ' \u00b7 ' + b.created.slice(0, 10) : '') + ' \u00b7 ' + b.sources.join(', ')));
      var labels = el('span', 'card-labels');
      b.categories.forEach(function (c) { labels.appendChild(el('span', 'label label-category', c)); });
      b.tags.forEach(function (t) { labels.appendChild(el('span', 'label', '#' + t)); });
      card.appendChild(labels);
      li.appendChild(card);
      preview.appendChild(li);
    });

    $('result').classList.remove('hidden');
    $('details').classList.remove('hidden');
  }

  function run() {
    var message = $('message');
    message.className = 'muted';
    if (!sources.length) {
      message.textContent = '';
      $('result').classList.add('hidden');
      $('details').classList.add('hidden');
      lastResult = null;
      return;
    }
    var items = [];
    sources.forEach(function (s) { items = items.concat(s.items); });
    try {
      var out = core.convert(items, readOptions());
      lastResult = out.result;
      message.textContent = '';
      render(out);
    } catch (e) {
      message.className = 'error';
      message.textContent = 'Gagal mengonversi: ' + e.message;
    }
  }

  // -------------------------------------------------------------------- files

  function readFile(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.onerror = function () { reject(new Error('Tidak bisa membaca ' + file.name)); };
      reader.readAsText(file);
    });
  }

  function addFiles(fileList) {
    var files = Array.prototype.slice.call(fileList);
    if (!files.length) return;
    var message = $('message');
    message.className = 'muted';
    message.textContent = 'Membaca file…';
    Promise.all(files.map(function (file) {
      return readFile(file).then(function (text) {
        var items = core.parseBookmarksText(text);
        if (!items.length) throw new Error(file.name + ': tidak ada bookmark yang ditemukan');
        return { name: file.name, items: items };
      });
    })).then(function (parsed) {
      sources = parsed;
      run();
    }).catch(function (e) {
      sources = [];
      run();
      message.className = 'error';
      message.textContent = e.message;
    });
  }

  function download() {
    if (!lastResult) return;
    var blob = new Blob([JSON.stringify(lastResult, null, 2) + '\n'], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = 'bookmarks.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  // ------------------------------------------------------------------- wiring

  loadOptions();
  ['opt-folder', 'opt-prefix', 'opt-cat-tag'].forEach(function (id) {
    $(id).addEventListener('input', function () { saveOptions(); run(); });
    $(id).addEventListener('change', function () { saveOptions(); run(); });
  });
  $('files').addEventListener('change', function () { addFiles(this.files); });
  $('download').addEventListener('click', download);

  var drop = $('drop');
  ['dragenter', 'dragover'].forEach(function (name) {
    drop.addEventListener(name, function (e) { e.preventDefault(); drop.classList.add('over'); });
  });
  ['dragleave', 'drop'].forEach(function (name) {
    drop.addEventListener(name, function (e) { e.preventDefault(); drop.classList.remove('over'); });
  });
  drop.addEventListener('drop', function (e) { addFiles(e.dataTransfer.files); });
})();
