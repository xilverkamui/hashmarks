/*
 * convert-core.js - turn Chrome bookmarks into hashmarks JSON.
 *
 * Runs in the browser (convert.html) and in Node (tests/core.test.js).
 * No dependencies.
 *
 * Title convention:
 *   "Plotly Documentation #data #viz #c-work"
 *     #c-<name>  -> category (prefix configurable, default "c-")
 *     #<name>    -> tag
 *   Both are removed from the display title and lower-cased.
 *   A hashtag only counts when it starts a word and begins with a letter,
 *   so "C#" and "#1" are left alone.
 *
 * Inputs understood:
 *   - Chrome "Export bookmarks" HTML file (Netscape format; also Raindrop's export)
 *   - Chrome's local "Bookmarks" file (JSON, desktop only)
 *
 * Every input is reduced to items: { title, url, created (ISO|null), path: [folder names] }.
 */
(function (root) {
  'use strict';

  var VERSION = 1;
  var DEFAULT_OPTIONS = {
    raindropFolders: ['Raindrop'],
    categoryPrefix: 'c-',
    categoryAsTag: false,
    dropQueryParams: ['fbclid', 'gclid', 'mc_cid', 'mc_eid']
  };

  // ------------------------------------------------------------------ dates

  function isoFromMs(ms) {
    if (typeof ms !== 'number' || !isFinite(ms)) return null;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  // Chrome JSON: microseconds since 1601-01-01 UTC, stored as a string.
  function chromeTimeToIso(value) {
    var us = Number(value);
    if (!isFinite(us) || us <= 0) return null;
    var WEBKIT_TO_UNIX_MS = 11644473600000;
    return isoFromMs(us / 1000 - WEBKIT_TO_UNIX_MS);
  }

  // HTML export: ADD_DATE in Unix seconds.
  function unixSecondsToIso(value) {
    var s = Number(value);
    if (!isFinite(s) || s <= 0) return null;
    return isoFromMs(s * 1000);
  }

  // ------------------------------------------------------------ input parsing

  function walkChrome(node, path, out) {
    var children = node.children || [];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      if (child.type === 'folder') {
        walkChrome(child, path.concat([child.name || '']), out);
      } else if (child.type === 'url') {
        out.push({
          title: child.name || '',
          url: child.url || '',
          created: chromeTimeToIso(child.date_added),
          path: path
        });
      }
    }
  }

  function parseChromeJson(data) {
    var items = [];
    var roots = (data && data.roots) || {};
    Object.keys(roots).forEach(function (key) {
      var rootNode = roots[key];
      if (rootNode && typeof rootNode === 'object' && rootNode.children) {
        walkChrome(rootNode, [rootNode.name || ''], items);
      }
    });
    return items;
  }

  var NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, body) {
      if (body.charAt(0) === '#') {
        var code = body.charAt(1).toLowerCase() === 'x' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
        try { return String.fromCodePoint(code); } catch (e) { return m; }
      }
      var named = NAMED_ENTITIES[body.toLowerCase()];
      return named === undefined ? m : named;
    });
  }

  function parseAttributes(text) {
    var attrs = {};
    var re = /([A-Za-z_][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      attrs[m[1].toLowerCase()] = decodeEntities(m[2] !== undefined ? m[2] : m[3]);
    }
    return attrs;
  }

  function plainText(html) {
    return decodeEntities(html.replace(/<[^>]*>/g, '')).replace(/\s+/g, ' ').trim();
  }

  // Netscape bookmark format. Instead of a DOM parser (the format is not valid
  // HTML), scan <DL>, </DL>, <H3> and <A> tokens and track folder depth.
  function parseNetscapeHtml(text) {
    var items = [];
    var stack = [];
    var pendingFolder = null;
    var re = /<DL\b[^>]*>|<\/DL\s*>|<H3\b[^>]*>([\s\S]*?)<\/H3\s*>|<A\b([^>]*)>([\s\S]*?)<\/A\s*>/gi;
    var m;
    while ((m = re.exec(text)) !== null) {
      var token = m[0].toLowerCase();
      if (token.indexOf('<dl') === 0) {
        stack.push(pendingFolder);
        pendingFolder = null;
      } else if (token.indexOf('</dl') === 0) {
        stack.pop();
      } else if (token.indexOf('<h3') === 0) {
        pendingFolder = plainText(m[1]);
      } else {
        var attrs = parseAttributes(m[2]);
        if (!attrs.href) continue;
        items.push({
          title: plainText(m[3]),
          url: attrs.href,
          created: unixSecondsToIso(attrs.add_date),
          path: stack.filter(function (name) { return name !== null; })
        });
      }
    }
    return items;
  }

  // Accepts the text of either file type.
  function parseBookmarksText(text) {
    var trimmed = text.replace(/^\uFEFF/, '').trim();
    if (trimmed.charAt(0) === '{') return parseChromeJson(JSON.parse(trimmed));
    return parseNetscapeHtml(trimmed);
  }

  // ---------------------------------------------------------------- titles

  function escapeRegExp(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function cleanName(s) {
    return s.normalize('NFC').toLowerCase().replace(/[-_]+$/, '');
  }

  function unique(list) {
    var seen = {};
    var out = [];
    list.forEach(function (x) {
      if (x && !seen[x]) { seen[x] = true; out.push(x); }
    });
    return out;
  }

  function parseTitle(raw, categoryPrefix) {
    var text = (raw || '').normalize('NFC');
    var categories = [];
    var tags = [];
    var catRe = new RegExp('(^|\\s)#' + escapeRegExp(categoryPrefix) + '([\\p{L}\\p{N}_][\\p{L}\\p{N}_-]*)', 'giu');
    var tagRe = /(^|\s)#(\p{L}[\p{L}\p{N}_-]*)/gu;
    text = text.replace(catRe, function (m, pre, name) { categories.push(cleanName(name)); return pre; });
    text = text.replace(tagRe, function (m, pre, name) { tags.push(cleanName(name)); return pre; });
    return {
      title: text.replace(/\s+/g, ' ').trim(),
      categories: unique(categories),
      tags: unique(tags)
    };
  }

  // ------------------------------------------------------------------ URLs

  // Returns { key, domain } or null when the URL is not http(s).
  function normalizeUrl(rawUrl, dropParams) {
    var u;
    try { u = new URL(String(rawUrl).trim()); } catch (e) { return null; }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    var host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!host) return null;
    var domain = host;
    if (u.port) host += ':' + u.port; // URL drops default ports itself
    var path = u.pathname || '/';
    if (path.length > 1) path = path.replace(/\/+$/, '') || '/';
    var drop = {};
    (dropParams || []).forEach(function (p) { drop[p.toLowerCase()] = true; });
    var pairs = [];
    u.searchParams.forEach(function (value, name) {
      var lower = name.toLowerCase();
      if (lower.indexOf('utm_') === 0 || drop[lower]) return;
      pairs.push([name, value]);
    });
    pairs.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0; });
    var query = pairs.map(function (p) { return encodeURIComponent(p[0]) + '=' + encodeURIComponent(p[1]); }).join('&');
    return {
      key: u.protocol + '//' + host + path + (query ? '?' + query : ''),
      domain: domain
    };
  }

  // Small non-cryptographic hash (cyrb53) so ids are stable and need no async crypto.
  function hashKey(str) {
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  // --------------------------------------------------------------- convert

  function convert(items, userOptions) {
    var opt = {};
    Object.keys(DEFAULT_OPTIONS).forEach(function (k) { opt[k] = DEFAULT_OPTIONS[k]; });
    Object.keys(userOptions || {}).forEach(function (k) { if (userOptions[k] !== undefined) opt[k] = userOptions[k]; });

    var raindropNames = opt.raindropFolders.map(function (n) { return n.toLowerCase(); });
    var stats = { read: items.length, skipped: 0, merged: 0, fromRaindrop: 0 };

    var prepared = [];
    items.forEach(function (item) {
      var norm = normalizeUrl(item.url, opt.dropQueryParams);
      if (!norm) { stats.skipped++; return; }
      var isRaindrop = item.path.some(function (p) { return raindropNames.indexOf(p.toLowerCase()) !== -1; });
      if (isRaindrop) stats.fromRaindrop++;
      var parsed = parseTitle(item.title, opt.categoryPrefix);
      prepared.push({
        key: norm.key,
        url: String(item.url).trim(),
        domain: norm.domain,
        title: parsed.title || norm.domain,
        created: item.created,
        categories: parsed.categories,
        tags: parsed.tags,
        source: isRaindrop ? 'raindrop' : 'chrome'
      });
    });

    // Chrome entries first so their title and URL win when duplicates merge.
    var ordered = prepared.filter(function (b) { return b.source === 'chrome'; })
      .concat(prepared.filter(function (b) { return b.source === 'raindrop'; }));

    var byKey = {};
    var list = [];
    ordered.forEach(function (b) {
      var entry = byKey[b.key];
      if (!entry) {
        entry = {
          id: 'b_' + hashKey(b.key),
          title: b.title,
          url: b.url,
          domain: b.domain,
          created: b.created,
          categories: b.categories.slice(),
          tags: b.tags.slice(),
          sources: [b.source]
        };
        byKey[b.key] = entry;
        list.push(entry);
        return;
      }
      stats.merged++;
      entry.categories = unique(entry.categories.concat(b.categories));
      entry.tags = unique(entry.tags.concat(b.tags));
      entry.sources = unique(entry.sources.concat([b.source]));
      if (b.created && (!entry.created || b.created < entry.created)) entry.created = b.created;
    });

    list.forEach(function (b) {
      if (opt.categoryAsTag) b.tags = unique(b.tags.concat(b.categories));
      b.categories.sort();
      b.tags.sort();
    });

    // Newest first; undated last; ties by title.
    list.sort(function (a, b) {
      if (a.created !== b.created) {
        if (!a.created) return 1;
        if (!b.created) return -1;
        return a.created < b.created ? 1 : -1;
      }
      return a.title.toLowerCase() < b.title.toLowerCase() ? -1 : a.title.toLowerCase() > b.title.toLowerCase() ? 1 : 0;
    });

    function count(field) {
      var counts = {};
      list.forEach(function (b) {
        b[field].forEach(function (name) { counts[name] = (counts[name] || 0) + 1; });
      });
      var sorted = {};
      Object.keys(counts)
        .sort(function (a, b) { return counts[b] - counts[a] || (a < b ? -1 : a > b ? 1 : 0); })
        .forEach(function (name) { sorted[name] = counts[name]; });
      return sorted;
    }

    return {
      result: {
        version: VERSION,
        generated_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        categories: count('categories'),
        tags: count('tags'),
        bookmarks: list
      },
      stats: stats
    };
  }

  var api = {
    DEFAULT_OPTIONS: DEFAULT_OPTIONS,
    parseBookmarksText: parseBookmarksText,
    parseChromeJson: parseChromeJson,
    parseNetscapeHtml: parseNetscapeHtml,
    parseTitle: parseTitle,
    normalizeUrl: normalizeUrl,
    chromeTimeToIso: chromeTimeToIso,
    convert: convert
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HashmarksConvert = api;
})(typeof window !== 'undefined' ? window : this);
