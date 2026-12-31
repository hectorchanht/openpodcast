// index.html inline scripts: the language toggle and the analytics client, run against a tiny fake DOM.
// Nothing leaves the machine: sendBeacon and fetch are fakes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
const find = (needle) => {
  const hits = scripts.filter((s) => s.includes(needle));
  assert.equal(hits.length, 1, `one inline script with ${needle}`);
  return hits[0];
};
const toggleSrc = find('const I=');
const analyticsSrc = find('window.DA =');
const copy = vm.runInNewContext(toggleSrc.split('\n')[0].replace('const I=', '(').replace(/;\s*$/, ')'));

test('both languages carry the same non-empty copy keys and section count', () => {
  assert.deepEqual(Object.keys(copy.en).sort(), Object.keys(copy.zh).sort());
  for (const l of ['en', 'zh']) for (const [k, v] of Object.entries(copy[l])) assert.ok(v.trim(), `${l}.${k}`);
  const cards = (s) => s.match(/<section\b/g).length;
  assert.equal(cards(copy.en.sections), cards(copy.zh.sections));
});

test('first paint equals the EN copy, so EN -> 繁中 -> EN returns the same page', () => {
  assert.ok(html.includes(`id="promise">${copy.en.promise}</p>`));
  assert.ok(html.includes(`id="status">${copy.en.status}</strong>`));
  assert.ok(html.includes(`<div id="sections">${copy.en.sections}</div>`));
});

test('choosing a language swaps the copy, on the real lang.js', () => {
  const langSrc = fs.readFileSync(new URL('../lang.js', import.meta.url), 'utf8');
  for (const [search, stored, lang, l] of [['', null, 'en', 'en'], ['', 'zh', 'zh-Hant', 'zh'], ['?lang=en', 'zh', 'en', 'en'], ['?lang=zh', null, 'zh-Hant', 'zh']]) {
    const els = { promise: {}, status: {}, listen: {}, sections: {} };
    const w = {
      document: { querySelectorAll: () => [], getElementById: (id) => els[id], documentElement: {} },
      location: { search, href: 'https://openpodcast.dawnstudio.app/' + search }, localStorage: { getItem: () => stored, setItem() {} }, URL, URLSearchParams,
    };
    w.window = w;
    vm.runInNewContext(langSrc, w);
    vm.runInNewContext(toggleSrc, w);
    for (const id of ['promise', 'status', 'listen']) assert.equal(els[id].textContent, copy[l][id]);
    assert.equal(els.sections.innerHTML, copy[l].sections);
    assert.equal(w.document.documentElement.lang, lang);
  }
});

function browser({ storage = {}, dnt = null, beacon = true, storageThrows = false, width = 390, query = '', noUuid = false } = {}) {
  const on = {}, sent = [], fetched = [], ticks = [];
  const listen = (type, f) => { (on[type] ||= []).push(f); };
  const guard = (f) => (...a) => { if (storageThrows) throw new Error('blocked'); return f(...a); };
  const document = { documentElement: { lang: 'en' }, visibilityState: 'visible', addEventListener: listen };
  const g = {
    document, URL, console,
    location: { pathname: '/', search: query, href: 'https://openpodcast.dawnstudio.app/' + query, host: 'openpodcast.dawnstudio.app' },
    navigator: { doNotTrack: dnt, sendBeacon: (_, b) => { if (beacon) sent.push(JSON.parse(b.text)); return beacon; } },
    localStorage: {
      getItem: guard((k) => storage[k] ?? null),
      setItem: guard((k, v) => { storage[k] = v; }),
      removeItem: guard((k) => { delete storage[k]; }),
    },
    crypto: noUuid ? {} : { randomUUID: () => 'uuid-1' },
    Blob: class { constructor(parts) { this.text = parts.join(''); } },
    fetch: async (url, o) => { fetched.push({ url, body: JSON.parse(o.body) }); },
    setInterval: (f) => ticks.push(f), clearInterval: () => {},
    innerWidth: width, addEventListener: listen,
  };
  g.window = g;
  vm.runInNewContext(analyticsSrc, g);
  const names = () => sent.flatMap((p) => p.batch.map((e) => e.event));
  return { g, storage, sent, fetched, names, tick: () => ticks.forEach((f) => f()), fire: (t, ev) => (on[t] || []).forEach((f) => f(ev)) };
}

test('a first visit sends session_start and pageview with the product slug', () => {
  const b = browser();
  b.tick();
  assert.deepEqual(b.names(), ['session_start', 'pageview']);
  const { distinct_id, properties } = b.sent[0].batch[1];
  assert.equal(distinct_id, 'uuid-1');
  assert.equal(b.storage['dawn-anon-id'], 'uuid-1');
  assert.equal(properties.game, 'openpodcast');
  assert.equal(properties.product_type, 'site');
  assert.equal(properties.page, '/');
  assert.equal(properties.platform, 'mobile');
  assert.equal(properties.is_returning, false);
});

test('a returning visitor keeps the id and reports days since the last visit', () => {
  const b = browser({ storage: { 'dawn-anon-id': 'old', 'dawn-last-visit': String(Date.now() - 3 * 86400000 - 1000) } });
  b.tick();
  const ev = b.sent[0].batch.find((e) => e.event === 'return_visit');
  assert.equal(ev.distinct_id, 'old');
  assert.equal(ev.properties.days_since_last, 3);
});

test('Do Not Track and a stored opt-out send nothing and store no id', () => {
  for (const opts of [{ dnt: '1' }, { storage: { 'dawn-analytics-off': '1' } }]) {
    const b = browser(opts);
    b.g.DA.track('x');
    b.tick(); b.fire('pagehide');
    assert.deepEqual(b.sent, []);
    assert.deepEqual(b.fetched, []);
    assert.equal(b.storage['dawn-anon-id'], undefined);
  }
});

test('setOptOut(true) stops tracking and deletes the anonymous id', () => {
  const b = browser();
  b.g.DA.setOptOut(true);
  assert.equal(b.names().at(-1), 'analytics_optout');
  assert.equal(b.storage['dawn-anon-id'], undefined);
  assert.equal(b.storage['dawn-analytics-off'], '1');
  const n = b.names().length;
  b.g.DA.track('x'); b.tick();
  assert.equal(b.names().length, n);
});

test('blocked localStorage does not break the page', () => {
  const b = browser({ storageThrows: true });
  b.tick();
  assert.deepEqual(b.names(), ['session_start', 'pageview']);
});

test('a refused beacon falls back to fetch', () => {
  const b = browser({ beacon: false });
  b.tick();
  assert.equal(b.fetched.length, 1);
  assert.match(b.fetched[0].url, /\/batch\/$/);
});

test('clicks: outbound links are tracked, same-host links are not', () => {
  const b = browser();
  const link = (href) => ({ target: { getAttribute: () => null, parentNode: null, closest: () => ({ href }) } });
  b.fire('click', link('https://openpodcast.dawnstudio.app/x'));
  b.fire('click', link('https://dawnstudio.app/apps'));
  b.tick();
  const out = b.sent[0].batch.filter((e) => e.event === 'outbound');
  assert.deepEqual(out.map((e) => e.properties.dest), ['dawnstudio.app']);
});

test('hiding the tab flushes the queue', () => {
  const b = browser();
  b.g.document.visibilityState = 'hidden';
  b.fire('visibilitychange');
  assert.deepEqual(b.names(), ['session_start', 'pageview']);
});

test('a click inside a data-cta element is tracked once, with its id', () => {
  const b = browser();
  const cta = { getAttribute: (k) => (k === 'data-cta' ? 'listen' : null), parentNode: b.g.document };
  b.fire('click', { target: { getAttribute: () => null, parentNode: cta, closest: () => null } });
  b.tick();
  const hits = b.sent[0].batch.filter((e) => e.event === 'cta_click');
  assert.deepEqual(hits.map((e) => e.properties.cta_id), ['listen']);
});

test('the page query string and the path of an outbound link never leave the browser', () => {
  const b = browser({ query: '?email=secret-query' });
  b.fire('click', { target: { getAttribute: () => null, parentNode: null, closest: () => ({ href: 'https://dawnstudio.app/secret-path' }) } });
  b.tick();
  assert.deepEqual(b.names(), ['session_start', 'pageview', 'outbound']);
  assert.doesNotMatch(JSON.stringify(b.sent), /secret/);
});

test('ten queued events are sent at once, without waiting for the timer, and only once', () => {
  const b = browser();
  for (let i = 0; i < 7; i++) b.g.DA.track('x');
  assert.equal(b.sent.length, 0);
  b.g.DA.track('x');
  assert.equal(b.names().length, 10);
  b.tick();
  assert.equal(b.names().length, 10);
});

test('setOptOut(false) clears the stored flag, so the next visit is counted again', () => {
  const storage = { 'dawn-analytics-off': '1' };
  const off = browser({ storage });
  off.g.DA.setOptOut(false);
  off.tick();
  assert.deepEqual(off.names(), []);
  const next = browser({ storage });
  next.tick();
  assert.deepEqual(next.names(), ['session_start', 'pageview']);
});

test('platform follows the window width', () => {
  for (const [width, platform] of [[640, 'mobile'], [641, 'tablet'], [1024, 'tablet'], [1025, 'desktop']]) {
    const b = browser({ width });
    b.tick();
    assert.equal(b.sent[0].batch[0].properties.platform, platform, String(width));
  }
});

test('without crypto.randomUUID the anonymous id is still a random v4 uuid', () => {
  const ids = [0, 1].map(() => { const b = browser({ noUuid: true }); b.tick(); return b.sent[0].batch[0].distinct_id; });
  for (const id of ids) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(ids[0], ids[1]);
});

// KNOWN BUG, not fixed here: endSession() sets state.enabled = false and then calls flush(), which
// returns early when !state.enabled. Drop `todo` once the shared analytics module is fixed.
test('leaving the page sends session_end and whatever is still queued', { todo: 'endSession disables analytics before flush()' }, () => {
  const b = browser();
  b.fire('pagehide');
  assert.deepEqual(b.names(), ['session_start', 'pageview', 'session_end']);
});
