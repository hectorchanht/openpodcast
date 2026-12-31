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
      assert.doesNotMatch(s.zh, /\d/, 'numbers are written the way they are spoken');
      if (s.by === 'book') assert.match(s.zh, /^本書話/, 'a listener hears whose claim it is');
    }
    assert.ok(e.segments.some((s) => s.by === 'book') && e.segments.some((s) => s.by === 'evidence'));
  }
});

test('the committed pages are what the build makes from the data', () => {
  const r = py(root, ['scripts/build.py', '--check']);
  assert.equal(r.status, 0, r.stderr);
});

test('the page says a recording exists exactly when the file is there and published', () => {
  const page = read('the-secret.html'), routes = JSON.parse(read('_routes.json')).exclude;
  for (const e of show.episodes) {
    const f = `/audio/the-secret-${String(e.n).padStart(2, '0')}.mp3`, has = fs.existsSync(root + f);
    assert.equal(page.includes(`src="${f}"`), has, f);
    assert.equal(routes.includes(f), has, f);
  }
  assert.equal((page.match(/class="state waiting"/g) || []).length + (page.match(/<audio /g) || []).length, 5);
});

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
for part in re.split(r'(?<=[。？])', text):
    ws = []
    for w in re.findall(r'\\w{1,2}|[^\\w\\s]', part):
        ws.append({'word': w, 'time_begin': t, 'time_end': t + 200.4}); t += 250
    segs.append({'text': part, 'timestamped_words': ws})
sub = d / 'sub.json'; sub.write_text(json.dumps(segs))
print(json.dumps({'base_resp': {'status_code': 0}, 'data': {'audio': b'mp3'.hex(), 'subtitle_file': sub.as_uri()}, 'extra_info': {'audio_length': t}}))
`, { mode: 0o755 });
  return { dir, calls: () => read('calls.jsonl', dir).trim().split('\n').map((l) => JSON.parse(l)), voice: (...a) => py(dir, ['scripts/voice.py', 'episodes/the-secret.json', ...a], { MMX_API: stub }) };
}

test('the voice tool records with the approved voice, times every character, and turns the page and STATUS over', (t) => {
  const s = studio();
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  let r = s.voice('--only', '6');
  assert.equal(r.status, 0, r.stderr);
  assert.match(read('README.en.md', s.dir), /1 of 5 recorded/);
  r = s.voice();
  assert.equal(r.status, 0, r.stderr);
  assert.equal(s.calls().length, 5, 'an episode already recorded is not paid for again');
  for (const b of s.calls()) {
    assert.deepEqual([b.model, b.voice_setting.voice_id, b.language_boost, b.subtitle_type], ['speech-02-hd', 'Cantonese_PlayfulMan', 'Chinese,Yue', 'word']);
  }
  const page = read('the-secret.html', s.dir);
  assert.equal((page.match(/<audio /g) || []).length, 5);
  assert.doesNotMatch(page, /class="state waiting"/);
  const said = [...page.matchAll(/<p class="say"[^>]*>(.*?)<\/p>/g)].map((m) => m[1]);
  const want = show.episodes.flatMap((e) => e.segments.map((x) => x.zh));
  assert.deepEqual(said.map((h) => h.replace(/<[^>]+>/g, '')), want, 'word marks do not change the script');
  for (const h of said) assert.doesNotMatch(h.replace(/<b [^>]*>.*?<\/b>/g, ''), /[\p{L}\p{N}]/u, 'every spoken character has a time');
  assert.match(read('index.html', s.dir), /id="status">Episodes 6–10 of The Secret are out in Cantonese/);
  assert.ok(JSON.parse(read('_routes.json', s.dir)).exclude.includes('/audio/the-secret-10.mp3'));
  const edited = JSON.parse(read('episodes/the-secret.json', s.dir));
  edited.episodes[0].segments[0].zh += '好。';
  fs.writeFileSync(path.join(s.dir, 'episodes/the-secret.json'), JSON.stringify(edited));
  r = py(s.dir, ['scripts/build.py']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /rewritten after it was recorded/);
});

test('a take that skips a word is refused: nothing is published and the exit code is 1', (t) => {
  const s = studio("text = text.replace('本書', '書', 1)");
  t.after(() => fs.rmSync(s.dir, { recursive: true }));
  const r = s.voice('--only', '6');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /words differ from the script/);
  assert.ok(!fs.existsSync(path.join(s.dir, 'audio/the-secret-06.mp3')));
  assert.doesNotMatch(read('the-secret.html', s.dir), /<audio /);
  s.voice('--only', '6');
  assert.equal(s.calls().length, 1, 'a refused take is kept in work/, not bought twice');
});

test('player: a link to a moment is read, and the word under the voice is found', () => {
  const w = {}; w.window = w;
  vm.runInNewContext(read('player.js'), w);
  const { place, wordAt } = w.OpenPodcastPlayer;
  assert.deepEqual({ ...place('#ep7-35') }, { ep: 'ep7', at: 35 });
  assert.deepEqual({ ...place('#ep7') }, { ep: 'ep7', at: 0 });
  assert.equal(place('#top'), null);
  assert.deepEqual([-1, 0, 249, 250, 9999].map((ms) => wordAt([0, 250, 500], ms)), [-1, 0, 0, 1, 2]);
});
