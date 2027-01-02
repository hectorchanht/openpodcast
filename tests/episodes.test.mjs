// The Secret, episodes 6-10: scripts, generated page, voice tool and player. No network, no paid call:
// the voice tool runs against a stub connector in a copy of the repo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (f, dir = root) => fs.readFileSync(path.join(dir, f), 'utf8');
const show = JSON.parse(read('episodes/the-secret.json'));
const py = (dir, args, env = {}) => spawnSync('python3', args, { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });

test('episodes 6-10 are complete in both languages, with every voice labelled and every source known', () => {
  assert.deepEqual(show.episodes.map((e) => e.n), [6, 7, 8, 9, 10]);
  for (const e of show.episodes) {
    assert.ok(e.title.zh && e.title.en && e.sources.length);
    for (const k of e.sources) assert.match(show.sources[k].url, /^https:\/\//);
    for (const s of e.segments) {
      assert.ok(s.zh && s.en, `episode ${e.n}`);
      assert.doesNotMatch(s.zh + s.en, /\d/, 'numbers are written the way they are spoken');
      if (s.by === 'book') {
        assert.match(s.zh, /^本書話/, 'a listener hears whose claim it is');
        assert.match(s.en, /^The book says/, 'a listener hears whose claim it is');
      }
    }
    assert.ok(e.segments.some((s) => s.by === 'book') && e.segments.some((s) => s.by === 'evidence'));
  }
});

test('the committed pages are what the build makes from the data', () => {
  const r = py(root, ['scripts/build.py', '--check']);
  assert.equal(r.status, 0, r.stderr);
});

// The two editions: what the voice is asked for, where the files go, and how the page marks the take.
const EDITIONS = {
  zh: { voice: ['speech-02-hd', 'Cantonese_PlayfulMan', 'Chinese,Yue', 'word'], file: (n) => `/audio/the-secret-${String(n).padStart(2, '0')}.mp3`, timing: 'episodes/the-secret.timing.json', say: 'yue-Hant' },
  en: { voice: ['speech-02-hd', 'English_expressive_narrator', 'English', 'word'], file: (n) => `/audio/the-secret-${String(n).padStart(2, '0')}-en.mp3`, timing: 'episodes/the-secret.en.timing.json', say: 'en' },
};
const says = (page, lang) => [...page.matchAll(new RegExp(`<p class="say" lang="${EDITIONS[lang].say}">(.*?)</p>`, 'g'))].map((m) => m[1]);
const script = (lang) => show.episodes.flatMap((e) => e.segments.map((x) => x[lang]));
const plain = (h) => h.replace(/<[^>]+>/g, '').replaceAll('&amp;', '&').replaceAll('&quot;', '"').replaceAll('&#x27;', "'");

for (const [lang, ed] of Object.entries(EDITIONS)) {
  test(`${lang}: the page says a recording exists exactly when the file is there and published`, () => {
    const page = read('the-secret.html'), routes = JSON.parse(read('_routes.json')).exclude;
    for (const e of show.episodes) {
      const f = ed.file(e.n), has = fs.existsSync(root + f);
      assert.equal(page.includes(`src="${f}"`), has, f);
      assert.equal(routes.includes(f), has, f);
    }
  });
}

test('page head: canonical, share card, published scripts', () => {
  const page = read('the-secret.html'), routes = JSON.parse(read('_routes.json')).exclude;
  assert.ok(page.includes('<link rel="canonical" href="https://openpodcast.dawnstudio.app/the-secret">'));
  const og = fs.readFileSync(root + 'og-the-secret.png');
  assert.deepEqual([og.readUInt32BE(16), og.readUInt32BE(20)], [1200, 630]);
  for (const p of ['/the-secret', '/og-the-secret.png', '/lang.js', '/player.js']) assert.ok(routes.includes(p), p);
  const ld = JSON.parse(page.match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  assert.equal(ld.episode.length, 5);
  assert.ok(read('index.html').includes('href="/the-secret"'));
});

// A copy of the repo plus a stub connector that "speaks" the text it is given, one word per two characters.
function studio(mutate = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openpodcast-'));
  for (const f of ['episodes', 'scripts', 'the-secret.html', 'index.html', '_routes.json', 'README.md', 'README.en.md']) fs.cpSync(root + f, path.join(dir, f), { recursive: true });
  fs.rmSync(path.join(dir, 'episodes/the-secret.timing.json'), { force: true });
  fs.rmSync(path.join(dir, 'episodes/the-secret.en.timing.json'), { force: true });
  const built = py(dir, ['scripts/build.py']);
  assert.equal(built.status, 0, built.stderr);
  const stub = path.join(dir, 'mmx');
  fs.writeFileSync(stub, `#!/usr/bin/env python3
import json, sys, pathlib, re
d = pathlib.Path(${JSON.stringify(dir)})
body = json.load(open(sys.argv[3])); assert sys.argv[1:3] == ['POST', '/v1/t2a_v2']
with open(d / 'calls.jsonl', 'a') as f: f.write(json.dumps(body) + '\\n')
text = body['text']
${mutate}
t, segs = 0, []
for part in re.split(r'(?<=[。？.?])', text):
    ws = []
    for w in re.findall(r'[A-Za-z]+(?:[’-][A-Za-z]+)*|\\w{1,2}|[^\\w\\s]', part):
        ws.append({'word': w, 'time_begin': t, 'time_end': t + 200.4}); t += 250
    segs.append({'text': part, 'timestamped_words': ws})
sub = d / 'sub.json'; sub.write_text(json.dumps(segs))
print(json.dumps({'base_resp': {'status_code': 0}, 'data': {'audio': b'mp3'.hex(), 'subtitle_file': sub.as_uri()}, 'extra_info': {'audio_length': t}}))
`, { mode: 0o755 });
  return { dir, calls: () => read('calls.jsonl', dir).trim().split('\n').map((l) => JSON.parse(l)), voice: (...a) => py(dir, ['scripts/voice.py', 'episodes/the-secret.json', ...a], { MMX_API: stub }) };
}

for (const [lang, ed] of Object.entries(EDITIONS)) {
  test(`${lang}: the voice tool records with the edition's voice, times every word, and refuses a changed script`, (t) => {
    const s = studio();
    t.after(() => fs.rmSync(s.dir, { recursive: true }));
    let r = s.voice('--lang', lang, '--only', '6');
    assert.equal(r.status, 0, r.stderr);
    assert.match(read('README.en.md', s.dir), lang === 'zh' ? /1 of 5 recorded in Cantonese and 0 of 5 in English/ : /0 of 5 recorded in Cantonese and 1 of 5 in English/);
    r = s.voice('--lang', lang);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(s.calls().length, 5, 'an episode already recorded is not paid for again');
    for (const b of s.calls()) assert.deepEqual([b.model, b.voice_setting.voice_id, b.language_boost, b.subtitle_type], ed.voice);
    assert.deepEqual(s.calls().map((b) => b.text).sort(), show.episodes.map((e) => e.segments.map((x) => x[lang]).join('\n')).sort());
    assert.deepEqual(Object.keys(JSON.parse(read(ed.timing, s.dir))), ['6', '7', '8', '9', '10']);
    const page = read('the-secret.html', s.dir), said = says(page, lang), routes = JSON.parse(read('_routes.json', s.dir)).exclude;
    assert.deepEqual(said.map(plain), script(lang), 'word marks do not change the script');
    for (const h of said) assert.doesNotMatch(h.replace(/<b [^>]*>.*?<\/b>/g, ''), /[\p{L}\p{N}]/u, 'every spoken character has a time');
    for (const e of show.episodes) assert.ok(page.includes(`src="${ed.file(e.n)}"`) && routes.includes(ed.file(e.n)), ed.file(e.n));
    const edited = JSON.parse(read('episodes/the-secret.json', s.dir));
    edited.episodes[0].segments[0][lang] += ' OK.';
    fs.writeFileSync(path.join(s.dir, 'episodes/the-secret.json'), JSON.stringify(edited));
    r = py(s.dir, ['scripts/build.py']);
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /rewritten after it was recorded/);
  });

  test(`${lang}: a take that skips a word is refused: nothing is published and the exit code is 1`, (t) => {
    const s = studio("text = text.replace('本書', '書', 1).replace('book ', '', 1)");
    t.after(() => fs.rmSync(s.dir, { recursive: true }));
    const r = s.voice('--lang', lang, '--only', '6');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /words differ from the script/);
    assert.ok(!fs.existsSync(path.join(s.dir, ed.file(6))));
    assert.doesNotMatch(read('the-secret.html', s.dir), /<audio /);
    s.voice('--lang', lang, '--only', '6');
    assert.equal(s.calls().length, 1, 'a refused take is kept in work/, not bought twice');
  });
}

test('each reader gets their own recording; before the English one exists, both get the Cantonese edition', (t) => {
  const s = studio();
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  const now = () => read('the-secret.html', s.dir);
  assert.equal(s.voice().status, 0);
  assert.ok(s.calls().every((b) => b.language_boost === 'Chinese,Yue'), 'without --lang only Cantonese is paid for');
  assert.equal((now().match(/<div class="take">/g) || []).length, 5, 'one shared take per episode');
  assert.equal((now().match(/class="gloss"/g) || []).length, script('en').length, 'with its translation');
  assert.match(read('index.html', s.dir), /id="status">Episodes 6–10 of The Secret are out in Cantonese,.*the English recordings are not made yet/);
  assert.match(read('index.html', s.dir), /<li>Done: The Secret[^<]*<\/li><li>Now: the same episodes in English/);
  assert.match(now(), /Five short Cantonese episodes/);

  assert.equal(s.voice('--lang', 'en').status, 0);
  assert.doesNotMatch(now(), /class="state waiting"|class="gloss"|<div class="take">/);
  const takes = [...now().matchAll(/<div class="take" lang="([^"]+)">(.*?)<\/details>/gs)];
  assert.deepEqual(takes.map((m) => m[1]), Array(5).fill(['zh-Hant', 'en']).flat());
  for (const [, reader, body] of takes) {
    const lang = reader === 'en' ? 'en' : 'zh';
    assert.match(body, lang === 'en' ? /src="[^"]+-en\.mp3"/ : /src="[^"]+-\d\d\.mp3"/);
    assert.ok(says(body, lang).length && !says(body, lang === 'en' ? 'zh' : 'en').length, 'the transcript is the one that is spoken');
  }
  const ld = JSON.parse(now().match(/<script type="application\/ld\+json">(.*?)<\/script>/)[1]);
  assert.deepEqual(ld.episode[0].associatedMedia.map((m) => m.inLanguage), ['yue-Hant', 'en']);
  for (const [f, want] of [['index.html', /id="status">Episodes 6–10 of The Secret are out in Cantonese and English/], ['index.html', /<li>Done: the same episodes in English/],
    ['README.md', /廣東話同英文錄音/], ['the-secret.html', /in Cantonese and English: ask/]]) assert.match(read(f, s.dir), want);
});

test('--dry names what is missing and calls nothing', (t) => {
  const s = studio();
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  const r = s.voice('--dry', '--lang', 'zh', '--lang', 'en');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.match(/would voice \d+ characters/g).length, 10);
  for (const f of ['calls.jsonl', 'work', 'audio']) assert.ok(!fs.existsSync(path.join(s.dir, f)), f);
});

test('a connector that fails or answers without audio publishes nothing and can be tried again', (t) => {
  for (const [mutate, why] of [
    ["sys.exit('connector down')", /mmx-api exit 1: connector down/],
    ["print(json.dumps({'base_resp': {'status_code': 1008, 'status_msg': 'no balance'}})); sys.exit()", /no audio from MiniMax: .*no balance/],
  ]) {
    const s = studio(mutate);
    t.after(() => fs.rmSync(s.dir, { recursive: true }));
    const r = s.voice('--only', '6');
    assert.equal(r.status, 1);
    assert.match(r.stderr, why);
    for (const f of ['work', 'audio', EDITIONS.zh.timing]) assert.ok(!fs.existsSync(path.join(s.dir, f)), f);
    s.voice('--only', '6');
    assert.equal(s.calls().length, 2, 'a failed call is not kept as if it were a take');
  }
});

test('a paid take whose word times did not download is finished on the next run, not bought again', (t) => {
  const s = studio("import atexit; atexit.register(lambda: (d / 'sub.json').rename(d / 'late.json'))");
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  assert.equal(s.voice('--only', '6').status, 1);
  assert.ok(!fs.existsSync(path.join(s.dir, EDITIONS.zh.file(6))));
  fs.renameSync(path.join(s.dir, 'late.json'), path.join(s.dir, 'sub.json'));
  const r = s.voice('--only', '6');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.calls().length, 1);
  assert.ok(fs.existsSync(path.join(s.dir, EDITIONS.zh.file(6))));
});

test('word times that run backwards are refused', () => {
  const check = (words) => py(root, ['-c', `import sys; sys.path.insert(0, 'scripts'); from voice import check_words; check_words(${JSON.stringify(words)}, 'a b')`]);
  assert.equal(check([['a', 0, 200], ['b', 200, 400]]).status, 0);
  for (const words of [[['a', 500, 600], ['b', 100, 200]], [['a', 0, 200], ['b', 300, 250]]]) assert.match(check(words).stderr, /word times go backwards at 'b'/);
});

test('the build refuses a swapped recording, and --check reports a hand edit without touching it', (t) => {
  const s = studio();
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  const build = (...a) => py(s.dir, ['scripts/build.py', ...a]);
  const readme = path.join(s.dir, 'README.en.md'), good = fs.readFileSync(readme, 'utf8');
  const edited = good.replace(/^Status: .*$/m, 'Status: all done.');
  assert.notEqual(edited, good);
  fs.writeFileSync(readme, edited);
  const r = build('--check');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /out of date: README\.en\.md/);
  assert.equal(fs.readFileSync(readme, 'utf8'), edited);
  assert.equal(build().status, 0);
  assert.equal(fs.readFileSync(readme, 'utf8'), good);

  assert.equal(s.voice('--only', '6').status, 0);
  fs.writeFileSync(path.join(s.dir, EDITIONS.zh.file(6)), 'another take');
  const swapped = build();
  assert.equal(swapped.status, 1);
  assert.match(swapped.stderr, /is not the recording the word times belong to/);
});

test('player: a link to a moment is read, and the word under the voice is found', () => {
  const w = { URL }; w.window = w;
  vm.runInNewContext(read('player.js'), w);
  const { place, wordAt, moment } = w.OpenPodcastPlayer;
  assert.deepEqual({ ...place('#ep7-35') }, { ep: 'ep7', at: 35 });
  assert.deepEqual({ ...place('#ep7') }, { ep: 'ep7', at: 0 });
  assert.equal(place('#top'), null);
  assert.equal(moment('https://x.test/the-secret?lang=zh#ep6', 'en', 'ep7', 35900), 'https://x.test/the-secret?lang=en#ep7-35', 'a time belongs to one edition');
  assert.equal(moment('https://x.test/the-secret', '', 'ep7', 0), 'https://x.test/the-secret#ep7-0');
  assert.deepEqual([-1, 0, 249, 250, 9999].map((ms) => wordAt([0, 250, 500], ms)), [-1, 0, 0, 1, 2]);
});
