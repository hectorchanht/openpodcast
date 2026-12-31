// What the site publishes besides its scripts: head metadata, icons, robots, sitemap, manifest, 404 page.
// Run: node --test 'tests/*.test.mjs'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f) => fs.readFileSync(root + f, 'utf8');
const html = read('index.html');
const markup = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/g, '').replace(/<!--[\s\S]*?-->/g, '');
const notFound = read('404.html');
const manifest = JSON.parse(read('site.webmanifest'));
const published = JSON.parse(read('_routes.json')).exclude;
const HOME = `https://${JSON.parse(read('dawn-publish.json')).host}/`;

const attrs = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
const tags = (doc, name) => [...doc.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'g'))].map((m) => attrs(m[0]));
const meta = (key) => {
  const hits = tags(markup, 'meta').filter((m) => m.name === key || m.property === key);
  assert.equal(hits.length, 1, `one <meta> ${key}`);
  return hits[0].content;
};
const pngSize = (path) => {
  const b = fs.readFileSync(root + path);
  assert.equal(b.toString('latin1', 1, 4), 'PNG', path);
  return `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`;
};

test('canonical, og:url, sitemap and robots all name the host the site is published on', () => {
  const canonical = tags(markup, 'link').filter((l) => l.rel === 'canonical').map((l) => l.href);
  assert.deepEqual(canonical, [HOME]);
  assert.equal(meta('og:url'), HOME);
  assert.deepEqual([...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), [HOME, `${HOME}the-secret`]);
  assert.match(read('robots.txt'), new RegExp(`^Sitemap: ${HOME}sitemap\\.xml$`, 'm'));
});

test('search engines may index the home page', () => {
  assert.doesNotMatch(read('robots.txt'), /^Disallow:\s*\S/m);
  assert.ok(!tags(markup, 'meta').some((m) => m.name === 'robots' && /noindex/i.test(m.content)));
});

test('title, description and share cards are present and agree', () => {
  const title = markup.match(/<title>(.*?)<\/title>/)[1];
  assert.match(title, /OpenPodcast/);
  assert.ok(meta('description').length >= 50);
  for (const p of ['og', 'twitter']) {
    assert.equal(meta(`${p}:title`), title);
    assert.equal(meta(`${p}:description`), meta('description'));
    assert.equal(meta(`${p}:image`), `${HOME}og.png`);
  }
  assert.equal(`${meta('og:image:width')}x${meta('og:image:height')}`, pngSize('og.png'));
});

test('every same-site file the page or the manifest asks for is published', () => {
  const asked = [
    ...['link', 'a'].flatMap((t) => tags(markup, t).map((a) => a.href)),
    ...['img', 'script'].flatMap((t) => tags(html, t).map((a) => a.src)),
    ...manifest.icons.map((i) => i.src), manifest.start_url, meta('og:image'),
  ].filter(Boolean).map((u) => new URL(u, HOME)).filter((u) => u.origin + '/' === HOME).map((u) => u.pathname);
  assert.ok(asked.includes('/site.webmanifest') && asked.includes('/icon-192.png'));
  for (const p of asked) assert.ok(published.includes(p), `${p} would answer 404: not on the allowlist`);
});

test('icons have the pixel size they declare', () => {
  for (const i of manifest.icons) assert.equal(pngSize(i.src.slice(1)), i.sizes, i.src);
  for (const l of tags(markup, 'link').filter((x) => x.type === 'image/png')) assert.equal(pngSize(l.href.slice(1)), l.sizes, l.href);
  assert.equal(pngSize('apple-touch-icon.png'), '180x180');
});

test('the real page has what the language toggle script needs', () => {
  const buttons = tags(markup, 'button').filter((b) => b['data-lang']);
  assert.deepEqual(buttons.map((b) => [b['data-lang'], b['aria-pressed']]), [['en', 'true'], ['zh', 'false']]);
  assert.equal(tags(markup, 'html')[0].lang, 'en');
  for (const id of ['promise', 'status', 'sections'])
    assert.equal(markup.split(`id="${id}"`).length - 1, 1, `one element with id ${id}`);
});

test('the 404 page works without its shared script and stays out of search', () => {
  assert.ok(tags(notFound, 'meta').some((m) => m.name === 'robots' && /noindex/.test(m.content)));
  assert.match(notFound, /<h1>[^<]*not here[^<]*找不到/);
  assert.ok(tags(notFound, 'a').some((a) => a.href === '/'));
  const [script] = tags(notFound, 'script');
  assert.equal(script.src, 'https://dawnstudio.app/lib/dawn-404/v1/dawn-404.js');
  assert.equal(script['data-product'], 'openpodcast');
});
