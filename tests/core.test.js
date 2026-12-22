// Run with: node tests/core.test.js   (no dependencies)
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const core = require('../assets/js/convert-core.js');

const fixture = (name) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8');

// ---- parseTitle ---------------------------------------------------------
(function titles() {
  let r = core.parseTitle('Plotly Documentation #data #viz #c-work', 'c-');
  assert.deepStrictEqual(r, { title: 'Plotly Documentation', categories: ['work'], tags: ['data', 'viz'] });

  r = core.parseTitle('Top 10 #1 picks #C-Entertainment', 'c-');
  assert.strictEqual(r.title, 'Top 10 #1 picks');
  assert.deepStrictEqual(r.categories, ['entertainment']);
  assert.deepStrictEqual(r.tags, []);

  r = core.parseTitle('C# in Depth #dev', 'c-');
  assert.strictEqual(r.title, 'C# in Depth');
  assert.deepStrictEqual(r.tags, ['dev']);

  r = core.parseTitle('#Belajar #c-edukasi Resep Rendang', 'c-');
  assert.strictEqual(r.title, 'Resep Rendang');
  assert.deepStrictEqual(r.categories, ['edukasi']);
  assert.deepStrictEqual(r.tags, ['belajar']);

  r = core.parseTitle('Café guide #café #CAFÉ', 'c-');
  assert.deepStrictEqual(r.tags, ['café']);

  r = core.parseTitle('Custom prefix #k-musik #x', 'k-');
  assert.deepStrictEqual(r.categories, ['musik']);
  assert.deepStrictEqual(r.tags, ['x']);
})();

// ---- normalizeUrl -------------------------------------------------------
(function urls() {
  const n = (u) => core.normalizeUrl(u, ['fbclid']);
  assert.strictEqual(n('https://www.Example.com/a/?utm_source=x&b=2&a=1#frag').key, 'https://example.com/a?a=1&b=2');
  assert.strictEqual(n('https://example.com').key, n('https://example.com/').key);
  assert.strictEqual(n('https://example.com/p?fbclid=abc').key, 'https://example.com/p');
  assert.strictEqual(n('https://example.com:443/').key, 'https://example.com/');
  assert.strictEqual(n('https://example.com:8080/').key, 'https://example.com:8080/');
  assert.strictEqual(n('https://www.khanacademy.org/').domain, 'khanacademy.org');
  assert.strictEqual(n('javascript:alert(1)'), null);
  assert.strictEqual(n('chrome://settings'), null);
  assert.strictEqual(n('not a url'), null);
})();

// ---- dates --------------------------------------------------------------
assert.strictEqual(core.chromeTimeToIso('0'), null);
assert.strictEqual(core.chromeTimeToIso('13370000000000000'), '2024-09-05T08:53:20Z'); // 1725526400 s since Unix epoch
assert.strictEqual(core.chromeTimeToIso(String((Date.UTC(2024, 4, 10, 10) + 11644473600000) * 1000)), '2024-05-10T10:00:00Z');

// ---- full conversion, both input formats --------------------------------
function check(label, items) {
  const { result, stats } = core.convert(items);
  const by = {};
  result.bookmarks.forEach((b) => { by[b.domain] = b; });

  assert.strictEqual(result.version, 1, label);
  assert.strictEqual(result.bookmarks.length, 7, label + ' unique count');
  assert.strictEqual(stats.read, 9, label);
  assert.strictEqual(stats.skipped, 1, label);
  assert.strictEqual(stats.merged, 1, label);
  assert.strictEqual(stats.fromRaindrop, 3, label);

  const plotly = by['plotly.com'];
  assert.strictEqual(plotly.title, 'Plotly Documentation', label);
  assert.strictEqual(plotly.url, 'https://plotly.com/', label + ' chrome URL wins');
  assert.deepStrictEqual(plotly.categories, ['education', 'work'], label);
  assert.deepStrictEqual(plotly.tags, ['charts', 'data', 'viz'], label);
  assert.deepStrictEqual(plotly.sources, ['chrome', 'raindrop'], label);
  assert.strictEqual(plotly.created, '2024-03-01T00:00:00Z', label + ' earliest date wins');

  const top10 = by['example.org'];
  assert.strictEqual(top10.title, 'Top 10 #1 picks', label);
  assert.deepStrictEqual(top10.categories, ['entertainment'], label);
  assert.deepStrictEqual(top10.tags, [], label);

  assert.strictEqual(by['csharpindepth.com'].title, 'C# in Depth', label);
  assert.strictEqual(by['netflix.com'].title, 'netflix.com', label + ' title falls back to domain');
  assert.strictEqual(by['example.com'].created, null, label);
  assert.strictEqual(result.bookmarks[result.bookmarks.length - 1].domain, 'example.com', label + ' undated last');
  assert.strictEqual(result.bookmarks[0].domain, 'netflix.com', label + ' newest first');

  assert.deepStrictEqual(result.categories, { education: 2, entertainment: 2, work: 2 }, label);
  assert.ok(!('c-entertainment' in result.tags), label);
  assert.ok(result.bookmarks.every((b) => /^b_[0-9a-z]+$/.test(b.id)), label);
  return result;
}

const fromJson = check('chrome-json', core.parseBookmarksText(fixture('chrome-Bookmarks.json')));
const fromHtml = check('html-export', core.parseBookmarksText(fixture('chrome-export.html')));
assert.deepStrictEqual(fromJson.bookmarks, fromHtml.bookmarks, 'both formats give identical bookmarks');
assert.deepStrictEqual(fromJson.tags, fromHtml.tags);

// ---- options ------------------------------------------------------------
const asTag = core.convert(core.parseBookmarksText(fixture('chrome-export.html')), { categoryAsTag: true }).result;
assert.ok(asTag.tags.work === 2 && asTag.tags.education === 2, 'categoryAsTag adds categories to tags');

const noRaindrop = core.convert(core.parseBookmarksText(fixture('chrome-export.html')), { raindropFolders: ['Nothing'] });
assert.strictEqual(noRaindrop.stats.fromRaindrop, 0);
assert.ok(noRaindrop.result.bookmarks.every((b) => b.sources.length === 1 && b.sources[0] === 'chrome'));

// ---- ids are stable across runs -----------------------------------------
const again = core.convert(core.parseBookmarksText(fixture('chrome-export.html'))).result;
assert.deepStrictEqual(again.bookmarks.map((b) => b.id), fromHtml.bookmarks.map((b) => b.id));

console.log('All tests passed');
