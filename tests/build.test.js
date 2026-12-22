// Run with: node tests/build.test.js   (no dependencies)
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const script = path.join(root, 'scripts', 'build.js');

function build(env, outName) {
  const out = path.join(root, outName);
  const cleanEnv = Object.assign({}, process.env);
  delete cleanEnv.HASHMARKS_DATA_URL;
  const res = spawnSync(process.execPath, [script, '--out', outName], {
    cwd: root,
    env: Object.assign(cleanEnv, env),
    encoding: 'utf8'
  });
  return { res, out };
}

function configOf(out) {
  const text = fs.readFileSync(path.join(out, 'config.js'), 'utf8');
  const sandbox = { window: {} };
  new Function('window', text)(sandbox.window);
  return sandbox.window.HashmarksConfig;
}

const made = [];
function track(out) { made.push(out); return out; }

try {
  // 1. no variable: viewer falls back to data/bookmarks.json next to itself
  let r = build({}, 'dist-test-a');
  track(r.out);
  assert.strictEqual(r.res.status, 0, r.res.stderr);
  assert.deepStrictEqual(configOf(r.out), {});
  ['index.html', 'convert.html', 'config.js', 'assets/js/app.js', 'assets/js/convert-core.js', 'assets/css/styles.css', 'data/bookmarks.json.example']
    .forEach((f) => assert.ok(fs.existsSync(path.join(r.out, f)), 'missing ' + f));
  assert.ok(!fs.existsSync(path.join(r.out, 'tests')), 'tests must not be deployed');
  assert.ok(!fs.existsSync(path.join(r.out, 'scripts')), 'scripts must not be deployed');

  // 2. variable set: written to config.js, only the host is logged
  const secret = 'https://files.example.com/alias/s3cr3tpath/bookmarks.json';
  r = build({ HASHMARKS_DATA_URL: '  ' + secret + '\n' }, 'dist-test-b');
  track(r.out);
  assert.strictEqual(r.res.status, 0, r.res.stderr);
  assert.deepStrictEqual(configOf(r.out), { dataUrl: secret });
  assert.ok(r.res.stdout.indexOf('files.example.com') !== -1);
  assert.ok(r.res.stdout.indexOf('s3cr3tpath') === -1, 'full URL must not be logged');

  // 3. invalid values fail the build
  r = build({ HASHMARKS_DATA_URL: 'not a url' }, 'dist-test-c');
  track(r.out);
  assert.notStrictEqual(r.res.status, 0);
  r = build({ HASHMARKS_DATA_URL: 'ftp://example.com/x.json' }, 'dist-test-d');
  track(r.out);
  assert.notStrictEqual(r.res.status, 0);

  // 4. refuses to write outside the repository
  const outside = spawnSync(process.execPath, [script, '--out', path.join(os.tmpdir(), 'hashmarks-out')], { cwd: root, encoding: 'utf8' });
  assert.notStrictEqual(outside.status, 0);
  const rootOut = spawnSync(process.execPath, [script, '--out', '.'], { cwd: root, encoding: 'utf8' });
  assert.notStrictEqual(rootOut.status, 0);
  assert.ok(fs.existsSync(path.join(root, 'index.html')), 'repo root must be untouched');

  console.log('Build tests passed');
} finally {
  made.forEach((d) => fs.rmSync(d, { recursive: true, force: true }));
}
