// The publish gate (functions/_middleware.js): default-deny, so repo-only files must answer 404.
// Run: node --test 'tests/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => fs.readFileSync(root + f, 'utf8');
const routes = JSON.parse(read('_routes.json'));

// Pages' bundler accepts bare JSON imports, Node does not: inline the JSON, keep the rest verbatim.
async function load(config = JSON.parse(read('dawn-publish.json'))) {
  let src = read('functions/_middleware.js');
  for (const [line, value] of [
    ["import routes from '../_routes.json';", `const routes = ${JSON.stringify(routes)};`],
    ["import config from '../dawn-publish.json';", `const config = ${JSON.stringify(config)};`],
  ]) {
    assert.ok(src.includes(line), `middleware no longer has: ${line}`);
    src = src.replace(line, () => value);
  }
  return import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));
}

const { isPublic, onRequest } = await load();

async function ask(path, { method = 'GET', handler = onRequest } = {}) {
  const asked = [];
  let served = false;
  const res = await handler({
    request: new Request('https://site.test' + path, { method }),
    env: { ASSETS: { fetch: async (u) => { asked.push(new URL(u).pathname); return new Response('NOT FOUND PAGE'); } } },
    next: async () => { served = true; return new Response('ASSET'); },
  });
  return { res, served, asked };
}

const urlOf = (f) => '/' + f.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, '');
const tracked = execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).trim().split('\n');

test('every route reaches the gate, and every allowlisted path is a real file', () => {
  assert.deepEqual(routes.include, ['/*']);
  const urls = tracked.map(urlOf);
  for (const p of routes.exclude) assert.ok(urls.includes(p), `${p} has no file behind it`);
});

test('every tracked file off the allowlist answers 404 without being served', async () => {
  const hidden = tracked.filter((f) => !routes.exclude.includes(urlOf(f)));
  assert.ok(hidden.includes('README.md') && hidden.includes('.smoke/check-site.py'));
  for (const f of hidden) {
    const { res, served } = await ask('/' + f);
    assert.equal(res.status, 404, f);
    assert.equal(served, false, f);
  }
});

test('published paths and the spellings Pages redirects are passed through', async () => {
  for (const p of ['/', '/index.html', '/index', '/404', '/404.html', '/404/', '/og.png', '/robots.txt', '/?utm=x']) {
    const { res, served } = await ask(p);
    assert.equal(res.status, 200, p);
    assert.equal(served, true, p);
  }
});

test('near misses of a published path stay private', () => {
  for (const p of ['/og.png.bak', '/OG.png', '/sitemap', '/favicon', '/index.html.bak', '/a/index.html', '/%6fg.png'])
    assert.equal(isPublic(p), false, p);
});

test('a blocked path returns the site 404 page with safe headers', async () => {
  const { res, asked } = await ask('/README.md?x=1');
  assert.deepEqual(asked, ['/404']);
  assert.equal(await res.text(), 'NOT FOUND PAGE');
  assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('HEAD on a blocked path is a 404 with no body', async () => {
  const { res } = await ask('/README.md', { method: 'HEAD' });
  assert.equal(res.status, 404);
  assert.equal(res.body, null);
});

test('config.functions opens exact and wildcard paths only', async () => {
  const { onRequest: handler } = await load({ functions: ['/api/*', '/hook'] });
  for (const [p, open] of [['/api/x', true], ['/hook', true], ['/apix', false], ['/hook/x', false]])
    assert.equal((await ask(p, { handler })).served, open, p);
});
