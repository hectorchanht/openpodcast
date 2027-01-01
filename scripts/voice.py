#!/usr/bin/env python3
"""Voice every episode that has no recording yet, then rebuild the site pages.

    python3 scripts/voice.py episodes/the-secret.json [--lang zh|en] [--only 6] [--dry]

--lang picks the edition: zh (Cantonese, the default) or en. Repeat it to voice both.

Runs where the MiniMax connector is (the Muse VM). MMX_API overrides the connector path.
Each edition's voice is in the show file under "voices".
Word times come from the engine itself (subtitle_type "word"). A recording is kept only when its
words are exactly the script's words; otherwise the run stops with exit 1 and publishes nothing for
that episode. The raw reply stays in work/ and is used again on the next run, so no take is paid twice.

Writes audio/<slug>-<nn>.mp3 and episodes/<slug>.timing.json (Cantonese), audio/<slug>-<nn>-en.mp3 and
episodes/<slug>.en.timing.json (English), then runs scripts/build.py.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MMX = os.environ.get("MMX_API", os.path.expanduser("~/workspace/custom-connectors/custom.minimax/bin/mmx-api"))


LANGS = ("zh", "en")


def script_text(ep, lang):
    return "\n".join(s[lang] for s in ep["segments"])


def audio_name(show, ep, lang):
    return f"{show['slug']}-{ep['n']:02d}{'' if lang == 'zh' else '-' + lang}.mp3"


def timing_file(show, lang):
    return ROOT / "episodes" / f"{show['slug']}{'' if lang == 'zh' else '.' + lang}.timing.json"


def load_timing(show, lang):
    f = timing_file(show, lang)
    return json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}


def md5(b):
    return hashlib.md5(b).hexdigest()


def spoken(text):
    """The characters a voice says: letters, digits and Han, without punctuation or space."""
    return "".join(c for c in text if unicodedata.category(c)[0] in "LN")


def words_of(subtitle):
    """[[word, start_ms, end_ms]] from the engine's subtitle file, wherever it nests timestamped_words."""
    out = []

    def walk(x):
        if isinstance(x, list):
            for y in x:
                walk(y)
        elif isinstance(x, dict):
            if isinstance(x.get("timestamped_words"), list):
                for w in x["timestamped_words"]:
                    if spoken(w["word"]):
                        out.append([spoken(w["word"]), round(w["time_begin"]), round(w["time_end"])])
            else:
                for y in x.values():
                    walk(y)

    walk(subtitle)
    return out


def check_words(words, text):
    """Raise unless the words spell the script and their times only move forward."""
    said, want = "".join(w[0] for w in words), spoken(text)
    if said != want:
        at = next((i for i, (a, b) in enumerate(zip(said, want)) if a != b), min(len(said), len(want)))
        raise ValueError(f"the recording's words differ from the script at character {at}: "
                         f"said …{said[max(0, at - 6):at + 6]}…, script …{want[max(0, at - 6):at + 6]}…")
    last = 0
    for w, a, b in words:
        if a < last or b < a:
            raise ValueError(f"word times go backwards at {w!r} ({a}–{b} ms after {last} ms)")
        last = a


def request_body(voice, text):
    return {
        "model": voice["model"], "text": text, "stream": False,
        "language_boost": voice["language_boost"],
        "voice_setting": {"voice_id": voice["voice_id"], "speed": 1.0, "vol": 1.0, "pitch": 0},
        "audio_setting": {"sample_rate": 32000, "bitrate": 128000, "format": "mp3", "channel": 1},
        "subtitle_enable": True, "subtitle_type": "word",
    }


def call(body):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as f:
        json.dump(body, f, ensure_ascii=False)
    try:
        r = subprocess.run([MMX, "POST", "/v1/t2a_v2", f.name], stdin=subprocess.DEVNULL, capture_output=True, text=True)
    finally:
        os.unlink(f.name)
    if r.returncode:
        raise RuntimeError(f"mmx-api exit {r.returncode}: {r.stderr.strip()[:300]}")
    return json.loads(r.stdout)


def fetch_json(url):
    with urllib.request.urlopen(url, timeout=60) as r:
        return json.load(r)


def take(voice, text, raw):
    """(mp3 bytes, words, duration ms). `raw` caches the paid reply together with its subtitle file."""
    if raw.exists():
        d = json.loads(raw.read_text(encoding="utf-8"))
    else:
        reply = call(request_body(voice, text))
        code = (reply.get("base_resp") or {}).get("status_code")
        if code != 0 or not (reply.get("data") or {}).get("audio"):
            raise RuntimeError(f"no audio from MiniMax: {reply.get('base_resp')}")
        d = {"reply": reply, "subtitle": None}
        raw.parent.mkdir(exist_ok=True)
        raw.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    if d["subtitle"] is None:
        url = d["reply"]["data"].get("subtitle_file")
        if not url:
            raise RuntimeError("the reply has no subtitle_file; word times are missing")
        d["subtitle"] = fetch_json(url)
        raw.write_text(json.dumps(d, ensure_ascii=False), encoding="utf-8")
    words = words_of(d["subtitle"])
    check_words(words, text)
    return bytes.fromhex(d["reply"]["data"]["audio"]), words, d["reply"]["extra_info"]["audio_length"]


def voice_edition(show, lang, only, dry):
    """Voice what `lang` still lacks. Returns how many episodes failed."""
    timing, failed = load_timing(show, lang), 0
    for ep in show["episodes"]:
        text, key, name = script_text(ep, lang), str(ep["n"]), audio_name(show, ep, lang)
        have = timing.get(key)
        if only and ep["n"] not in only:
            continue
        if have and have["text_md5"] == md5(text.encode()) and (ROOT / "audio" / name).exists():
            print(f"episode {key} {lang}: already voiced")
            continue
        if dry:
            print(f"episode {key} {lang}: would voice {len(text)} characters")
            continue
        voice = show["voices"][lang]
        raw = ROOT / "work" / f"{show['slug']}-{key}-{md5(json.dumps(request_body(voice, text)).encode())[:8]}.json"
        try:
            mp3, words, ms = take(voice, text, raw)
        except (RuntimeError, ValueError, OSError, KeyError) as e:
            print(f"episode {key} {lang}: FAILED — {type(e).__name__}: {e}", file=sys.stderr)
            failed += 1
            continue
        (ROOT / "audio").mkdir(exist_ok=True)
        (ROOT / "audio" / name).write_bytes(mp3)
        timing[key] = {"text_md5": md5(text.encode()), "audio_md5": md5(mp3), "bytes": len(mp3), "ms": round(ms), "words": words}
        timing_file(show, lang).write_text(json.dumps(timing, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
        print(f"episode {key} {lang}: {name}, {ms / 1000:.1f} s, {len(words)} words")
    return failed


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("show")
    ap.add_argument("--lang", choices=LANGS, action="append", help="edition to voice; default zh")
    ap.add_argument("--only", type=int, action="append")
    ap.add_argument("--dry", action="store_true", help="say what would be voiced; call nothing")
    a = ap.parse_args()
    show = json.loads(Path(a.show).read_text(encoding="utf-8"))
    failed = sum(voice_edition(show, lang, a.only, a.dry) for lang in dict.fromkeys(a.lang or ["zh"]))
    if not a.dry:
        failed += subprocess.run([sys.executable, str(ROOT / "scripts" / "build.py")]).returncode
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
