// What a reader does on the pages: switch language (lang.js) and play an episode (player.js).
// Both real scripts run against a small fake DOM; no network, no browser.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const run = (file, w) => { w.window = w; vm.runInNewContext(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'), w); return w; };
const PAGE = 'https://openpodcast.dawnstudio.app/the-secret';

// An element with attributes and listeners; fire() calls the listeners.
function element(attrs = {}, extra = {}) {
  const on = {}, classes = new Set();
  return {
    attrs, getAttribute: (k) => attrs[k] ?? null, setAttribute: (k, v) => { attrs[k] = v; },
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    addEventListener: (type, f) => { (on[type] ||= []).push(f); }, fire: (type, ev) => (on[type] || []).forEach((f) => f(ev)), ...extra,
  };
}
// location and history that move together, as in a browser.
function address(href) {
  const location = { href, get search() { return new URL(this.href).search; }, get hash() { return new URL(this.href).hash; } };
  return { location, history: { replaceState: (_, __, to) => { location.href = new URL(to, location.href).href; } } };
}

function langPage({ href = PAGE, stored = null, links = [], blocked = false } = {}) {
  const store = { 'dawn-lang': stored };
  const guard = (f) => (...a) => { if (blocked) throw new Error('blocked'); return f(...a); };
  const buttons = ['en', 'zh'].map((l) => element({ 'data-lang': l })), anchors = links.map((h) => element({ href: h }));
  const w = run('lang.js', {
    URL, URLSearchParams, ...address(href),
    localStorage: { getItem: guard((k) => store[k]), setItem: guard((k, v) => { store[k] = v; }) },
    document: { documentElement: {}, querySelectorAll: (q) => ({ '[data-lang]': buttons, 'a[href]': anchors })[q] },
  });
  return { w, store, pressed: () => buttons.map((b) => b.attrs['aria-pressed']), hrefs: () => anchors.map((a) => a.attrs.href), press: (l) => buttons.find((b) => b.attrs['data-lang'] === l).fire('click') };
}

test('language: unknown values fall back, and an inherited object key is not a language', () => {
  const { pick } = langPage().w.OpenPodcastLang;
  assert.equal(pick('?lang=fr', 'zh'), 'zh');
  assert.equal(pick('?lang=toString', 'constructor'), 'en');
});

test('language: links to Dawn sites carry it; other sites, lookalikes, mail and in-page jumps are untouched', () => {
  const { carry } = langPage().w.OpenPodcastLang;
  const to = (h) => carry(h, 'zh', PAGE);
  assert.equal(to('/'), 'https://openpodcast.dawnstudio.app/?lang=zh');
  assert.equal(to('/the-secret?a=1&lang=en#ep7'), `${PAGE}?a=1&lang=zh#ep7`);
  assert.equal(to('https://dawnstudio.app/apps'), 'https://dawnstudio.app/apps?lang=zh');
  assert.equal(to('https://openbook.dawnstudio.app/'), 'https://openbook.dawnstudio.app/?lang=zh');
  for (const h of ['#ep7', '', 'mailto:a@example.com', 'https://example.com/x', 'https://evildawnstudio.app/', 'https://dawnstudio.app.example.com/', 'http://[bad']) assert.equal(to(h), h);
});

test('language: pressing a button stores it, marks it, moves every link and the address, and calls the page', () => {
  const p = langPage({ href: `${PAGE}#ep7`, links: ['/', 'https://example.com/'] }), applied = [];
  p.w.OpenPodcastLang.start((l) => applied.push(l));
  assert.deepEqual(p.pressed(), ['true', 'false']);
  p.press('zh');
  assert.equal(p.store['dawn-lang'], 'zh');
  assert.equal(p.w.document.documentElement.lang, 'zh-Hant');
  assert.deepEqual(p.pressed(), ['false', 'true']);
  assert.equal(p.w.location.href, `${PAGE}?lang=zh#ep7`);
  assert.deepEqual(p.hrefs(), ['https://openpodcast.dawnstudio.app/?lang=zh', 'https://example.com/']);
  p.press('en');
  assert.deepEqual(p.hrefs(), ['https://openpodcast.dawnstudio.app/?lang=en', 'https://example.com/']);
  assert.deepEqual(applied, ['en', 'zh', 'en']);
});

test('language: ?lang= is remembered, a bad one is not, and blocked storage still switches', () => {
  assert.equal(langPage({ href: `${PAGE}?lang=zh` }).store['dawn-lang'], 'zh');
  assert.equal(langPage({ href: `${PAGE}?lang=fr`, stored: 'zh' }).store['dawn-lang'], 'zh');
  const p = langPage({ blocked: true });
  p.w.OpenPodcastLang.start();
  p.press('zh');
  assert.equal(p.w.document.documentElement.lang, 'zh-Hant');
  assert.equal(p.w.location.search, '?lang=zh');
});

// Two episodes, each recorded in both languages, three words at 0, 250 and 500 ms. Only the reader's edition is laid out.
function playerPage({ hash = '', selection = '' } = {}) {
  const frames = [], html = { lang: 'en' }, eps = {}, audios = [], w = {};
  for (const id of ['ep6', 'ep7']) {
    const ep = eps[id] = { id, scrolled: 0, scrollIntoView() { this.scrolled++; } };
    ep.takes = ['zh-Hant', 'en'].map((lang) => {
      const fail = { hidden: true }, details = { open: false };
      const words = [0, 250, 500].map((ms) => { const b = element({}, { dataset: { t: String(ms) } }); b.closest = () => b; return b; });
      const shown = () => (html.lang === lang ? [{}] : []);
      const take = element({}, { lang, words, fail, details, getClientRects: shown, querySelectorAll: () => words });
      const audio = take.audio = element({}, {
        currentTime: 0, paused: true, ended: false, getClientRects: shown, closest: (q) => (q === '.ep' ? ep : take),
        play() { this.paused = false; this.fire('play'); }, pause() { this.paused = true; },
      });
      take.querySelector = (q) => ({ '.fail': fail, details, audio })[q];
      audios.push(audio);
      return take;
    });
    ep.querySelectorAll = () => ep.takes;
    ep.querySelector = (q) => (q === '.take[lang]' ? ep.takes[0] : null);
  }
  let langChanged;
  const target = element();
  Object.assign(w, {
    URL, ...address(PAGE + hash), addEventListener: target.addEventListener, getSelection: () => selection,
    requestAnimationFrame: (f) => frames.push(f), MutationObserver: class { constructor(f) { langChanged = f; } observe() {} },
    document: { documentElement: html, querySelectorAll: () => audios, getElementById: (id) => eps[id] ?? null },
  });
  run('player.js', w);
  const [zh, en] = eps.ep7.takes;
  return {
    w, eps, zh, en, frames, frame: () => frames.splice(0).forEach((f) => f()), lit: (t) => t.words.map((b) => b.classList.contains('on')),
    setLang: (l) => { html.lang = l; langChanged(); }, hash: (h) => { w.location.href = PAGE + h; target.fire('hashchange'); },
  };
}

test('player: one word is lit, it follows the voice and a seek, and the frame loop stops on pause', () => {
  const p = playerPage(), { audio } = p.en;
  audio.play();
  assert.deepEqual(p.lit(p.en), [true, false, false]);
  audio.currentTime = 0.3; p.frame();
  assert.deepEqual(p.lit(p.en), [false, true, false]);
  audio.pause(); p.frame();
  assert.equal(p.frames.length, 0);
  audio.currentTime = 0.6; audio.fire('seeked');
  assert.deepEqual(p.lit(p.en), [false, false, true]);
});

test('player: starting one recording stops the others', () => {
  const p = playerPage(), other = p.eps.ep6.takes[1].audio;
  other.play(); p.en.audio.play();
  assert.deepEqual([other.paused, p.en.audio.paused], [true, false]);
});

test('player: a word plays from its moment and the address names it; selecting text does not', () => {
  const p = playerPage();
  p.en.fire('click', { target: p.en.words[2] });
  assert.deepEqual([p.en.audio.currentTime, p.en.audio.paused], [0.5, false]);
  assert.equal(p.w.location.href, `${PAGE}?lang=en#ep7-0`);
  const q = playerPage({ selection: 'copied words' });
  q.en.fire('click', { target: q.en.words[2] });
  assert.ok(q.en.audio.paused);
  p.en.fire('click', { target: { closest: () => null } });
  assert.equal(p.en.audio.currentTime, 0.5);
});

test('player: a recording that does not load says so, in its own edition only', () => {
  const p = playerPage();
  p.en.audio.fire('error');
  assert.deepEqual([p.en.fail.hidden, p.zh.fail.hidden], [false, true]);
});

test('player: a link opens the script at the moment, in the edition on screen; an unknown episode does nothing', () => {
  const p = playerPage({ hash: '#ep7-35' });
  assert.deepEqual([p.en.details.open, p.en.audio.currentTime, p.eps.ep7.scrolled], [true, 35, 1]);
  assert.deepEqual([p.zh.details.open, p.zh.audio.currentTime], [false, 0]);
  p.hash('#ep99-5');
  p.hash('#ep6');
  assert.deepEqual([p.eps.ep6.scrolled, p.eps.ep6.takes[1].details.open, p.eps.ep7.scrolled], [1, true, 1]);
});

test('player: switching language stops the hidden voice and drops its time from the address', () => {
  const p = playerPage({ hash: '#ep7-35' });
  p.en.audio.play();
  p.setLang('en');
  assert.equal(p.en.audio.paused, false, 'the same language again changes nothing');
  p.setLang('zh-Hant');
  assert.ok(p.en.audio.paused);
  assert.equal(p.w.location.hash, '#ep7');
});
