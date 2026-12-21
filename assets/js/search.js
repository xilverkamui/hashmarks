/*
 * search.js - filtering and facet counts for the viewer.
 * Plain ES5 so it also runs in older TV browsers. No dependencies.
 *
 * state = { category: string|'' , tags: [string], q: string }
 */
(function (root) {
  'use strict';

  function lower(s) { return String(s || '').toLowerCase(); }

  function terms(q) {
    return lower(q).split(/\s+/).filter(function (t) { return t; });
  }

  function haystack(b) {
    return lower([b.title, b.domain, b.categories.join(' '), b.tags.join(' ')].join(' '));
  }

  function matches(b, state, ignore) {
    var i;
    if (ignore !== 'category' && state.category && b.categories.indexOf(state.category) === -1) return false;
    if (ignore !== 'tags') {
      for (i = 0; i < state.tags.length; i++) {
        if (b.tags.indexOf(state.tags[i]) === -1) return false;
      }
    }
    var t = terms(state.q);
    if (t.length) {
      var hay = haystack(b);
      for (i = 0; i < t.length; i++) {
        if (hay.indexOf(t[i]) === -1) return false;
      }
    }
    return true;
  }

  function filter(bookmarks, state) {
    return bookmarks.filter(function (b) { return matches(b, state, null); });
  }

  function countBy(list, field) {
    var counts = {};
    list.forEach(function (b) {
      b[field].forEach(function (name) { counts[name] = (counts[name] || 0) + 1; });
    });
    return Object.keys(counts)
      .map(function (name) { return { name: name, count: counts[name] }; })
      .sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0); });
  }

  // Category counts ignore the selected category (so other categories stay visible);
  // tag counts reflect the current result set (so only useful tags are offered).
  function facets(bookmarks, state) {
    var forCategories = bookmarks.filter(function (b) { return matches(b, state, 'category'); });
    var forTags = filter(bookmarks, state);
    return {
      categoryTotal: forCategories.length,
      categories: countBy(forCategories, 'categories'),
      tags: countBy(forTags, 'tags'),
      results: forTags
    };
  }

  var api = { filter: filter, facets: facets };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HashmarksSearch = api;
})(typeof window !== 'undefined' ? window : this);
