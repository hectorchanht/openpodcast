#!/usr/bin/env python3
"""Build the generated parts of the site from episodes/*.json.   python3 scripts/build.py [--check]

STATUS, ROADMAP, the episode list, the transcripts, the structured data, the README status lines and the
audio entries of the publish allowlist all come from what is really recorded, so none of them can
drift from the others. Everything outside the build:* markers is edited by hand. --check changes
nothing and exits 1 when a file is out of date.
"""
import hashlib
import html
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from voice import check_words, script_text, spoken  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HOST = "https://openpodcast.dawnstudio.app"
BY = {"dawn": ("Dawn", "Dawn"), "book": ("The book says", "本書話"),
      "evidence": ("The evidence says", "證據話"), "reader": ("A reader’s supplement", "讀者補充")}
esc = html.escape


def load():
    show = json.loads((ROOT / "episodes/the-secret.json").read_text(encoding="utf-8"))
    f = ROOT / "episodes/the-secret.timing.json"
    timing = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    for ep in show["episodes"]:
        t = timing.get(str(ep["n"]))
        ep["audio"] = None
        if not t:
            continue
        name = f"{show['slug']}-{ep['n']:02d}.mp3"
        text = script_text(ep)
        if t["text_md5"] != hashlib.md5(text.encode()).hexdigest():
            sys.exit(f"build: episode {ep['n']} was rewritten after it was recorded; run scripts/voice.py again")
        if hashlib.md5((ROOT / "audio" / name).read_bytes()).hexdigest() != t["audio_md5"]:
            sys.exit(f"build: audio/{name} is not the recording the word times belong to")
        check_words(t["words"], text)
        ep["audio"] = {**t, "path": f"/audio/{name}"}
    return show


def clock(ms):
    s = round(ms / 1000)
    return f"{s // 60}:{s % 60:02d}"


def pair(en, zh, tag="span"):
    return f'<{tag} lang="en">{en}</{tag}><{tag} lang="zh-Hant">{zh}</{tag}>'


def timed(segments, words):
    """Each segment's text with every spoken word in a <b data-t="start ms">; punctuation stays outside."""
    todo = [list(w) for w in words]
    out = []
    for s in segments:
        h, text, i = "", s["zh"], 0
        while i < len(text):
            if not spoken(text[i]):
                h += esc(text[i])
                i += 1
                continue
            word, start, _ = todo.pop(0)
            j = i
            while spoken(text[i:j]) != word:
                j += 1
            h += f'<b data-t="{start}">{esc(text[i:j])}</b>'
            i = j
        out.append(h)
    return out


def episode(show, ep):
    a = ep["audio"]
    zh = timed(ep["segments"], a["words"]) if a else [esc(s["zh"]) for s in ep["segments"]]
    if a:
        top = (f'<p class="state out">{pair("Recorded in Cantonese, " + clock(a["ms"]), "廣東話錄音，" + clock(a["ms"]))}</p>\n'
               f'<audio controls preload="none" src="{a["path"]}" aria-label="第 {ep["n"]} 集 {esc(ep["title"]["zh"])}"></audio>\n<p class="fail" role="alert" hidden>{pair("The recording did not load. Check your connection and reload the page.", "錄音載入唔到。睇下網絡，再重新載入呢頁。")}</p>')
    else:
        top = f'<p class="state waiting">{pair("Script ready, recording not made yet", "稿已寫好，錄音未做")}</p>'
    lines = "\n".join(
        f'<div class="line" data-by="{s["by"]}"><h3>{pair(*BY[s["by"]])}</h3><p class="say" lang="yue-Hant">{z}</p><p class="gloss" lang="en">{esc(s["en"])}</p></div>'
        for s, z in zip(ep["segments"], zh))
    refs = "".join(f'<li>{esc(show["sources"][k]["text"])} <a href="{show["sources"][k]["url"]}">{esc(show["sources"][k]["url"].split("//")[1])}</a></li>' for k in ep["sources"])
    return (f'<article class="ep" id="ep{ep["n"]}">\n<h2><span class="n">{ep["n"]}</span> {pair(esc(ep["title"]["en"]), esc(ep["title"]["zh"]))}</h2>\n{top}\n'
            f'<details class="script"{" open" if ep is show["episodes"][0] else ""}><summary>{pair("Read the script", "睇稿")}</summary>\n{lines}\n'
            f'<h3 class="src">{pair("Sources", "資料來源")}</h3><ul class="refs">{refs}</ul></details>\n</article>')


def jsonld(show):
    org = {"@type": "Organization", "name": "Dawn Studio", "url": "https://dawnstudio.app/"}
    eps = []
    for ep in show["episodes"]:
        e = {"@type": "PodcastEpisode", "@id": f"{HOST}/the-secret#ep{ep['n']}", "url": f"{HOST}/the-secret#ep{ep['n']}",
             "episodeNumber": ep["n"], "name": ep["title"]["zh"], "alternateName": ep["title"]["en"], "inLanguage": "yue-Hant"}
        if ep["audio"]:
            a = ep["audio"]
            e["associatedMedia"] = {"@type": "AudioObject", "contentUrl": HOST + a["path"], "encodingFormat": "audio/mpeg",
                                    "duration": f"PT{round(a['ms'] / 1000)}S", "contentSize": str(a["bytes"])}
        eps.append(e)
    d = {"@context": "https://schema.org", "@type": "PodcastSeason", "@id": f"{HOST}/the-secret", "url": f"{HOST}/the-secret",
         "name": "《秘密》The Secret, episodes 6–10", "inLanguage": "yue-Hant", "isAccessibleForFree": True, "datePublished": show["date"],
         "publisher": org, "partOfSeries": {"@type": "PodcastSeries", "name": "OpenPodcast", "url": HOST + "/"},
         "about": {"@type": "Book", "name": "The Secret", "author": {"@type": "Person", "name": "Rhonda Byrne"}}, "episode": eps}
    return '<script type="application/ld+json">' + json.dumps(d, ensure_ascii=False).replace("</", "<\\/") + "</script>"


def status(show):
    n, total = sum(1 for e in show["episodes"] if e["audio"]), len(show["episodes"])
    if n == total:
        return ("Episodes 6–10 of The Secret are out in Cantonese, with transcripts that follow the voice word by word",
                "《秘密》第 6 至 10 集已經出街：廣東話錄音，逐字跟住把聲嘅稿")
    if n:
        return (f"The Secret, episodes 6–10: all five scripts are out, {n} of {total} recorded in Cantonese",
                f"《秘密》第 6 至 10 集：五集稿已經出街，廣東話錄音做咗 {n} 集，共 {total} 集")
    return ("The Secret, episodes 6–10: all five scripts are out to read; the Cantonese recordings are not made yet",
            "《秘密》第 6 至 10 集：五集稿已經出街，可以睇；廣東話錄音未做")


def roadmap(show, lang):
    done = all(e["audio"] for e in show["episodes"])
    en = [("Done: " if done else "Now: ") + "The Secret, episodes 6–10 in Cantonese, each word timed to the voice.",
          "Next: the same episodes in English, from the same scripts.",
          "Then: every new OpenBook book as a listenable edition."]
    zh = [("完成：" if done else "而家：") + "《秘密》第 6 至 10 集廣東話版，逐字對準把聲。",
          "下一步：同一批稿，做英文版。",
          "之後：OpenBook 每本新書都有可以聽嘅版本。"]
    return "<ol>" + "".join(f"<li>{x}</li>" for x in (en if lang == "en" else zh)) + "</ol>"


def region(text, name, body):
    pat = re.compile(rf"(<!--build:{name}-->).*?(<!--/build:{name}-->)", re.S)
    if len(pat.findall(text)) != 1:
        sys.exit(f"build: expected one build:{name} region")
    return pat.sub(lambda m: m[1] + body + m[2], text)


def outputs(show):
    read = lambda f: (ROOT / f).read_text(encoding="utf-8")
    st = status(show)
    page = region(read("the-secret.html"), "episodes", "\n" + "\n".join(episode(show, e) for e in show["episodes"]) + "\n")
    page = region(page, "jsonld", jsonld(show))

    home = read("index.html")
    m = re.search(r"const I=(\{.*\});", home)
    copy = json.loads(m[1])
    for lang, s in zip(("en", "zh"), st):
        copy[lang]["status"] = s
        copy[lang]["sections"], n = re.subn(r"(<h2>ROADMAP[^<]*</h2>).*?(</section>)", lambda x: x[1] + roadmap(show, lang) + x[2], copy[lang]["sections"], flags=re.S)
        assert n == 1, "one ROADMAP card"
    home = home[:m.start(1)] + json.dumps(copy, ensure_ascii=False).replace("</", "<\\/") + home[m.end(1):]
    home = re.sub(r'(<strong id="status">).*?(</strong>)', lambda x: x[1] + st[0] + x[2], home)
    home = re.sub(r'(<div id="sections">).*?(</div>\n<!--dawn-chrome:footer-->)', lambda x: x[1] + copy["en"]["sections"] + x[2], home, flags=re.S)

    routes = json.loads(read("_routes.json"))
    routes["exclude"] = sorted({r for r in routes["exclude"] if not r.startswith("/audio/")} | {e["audio"]["path"] for e in show["episodes"] if e["audio"]})
    return {
        "the-secret.html": page, "index.html": home, "_routes.json": json.dumps(routes, indent=2) + "\n",
        "README.en.md": re.sub(r"(?m)^Status: .*$", lambda _: f"Status: {st[0]}.", read("README.en.md")),
        "README.md": re.sub(r"(?m)^狀態：.*$", lambda _: f"狀態：{st[1]}。", read("README.md")),
    }


def main():
    stale = [(f, t) for f, t in outputs(load()).items() if (ROOT / f).read_text(encoding="utf-8") != t]
    if "--check" in sys.argv:
        if stale:
            sys.exit("build: out of date: " + ", ".join(f for f, _ in stale) + " — run python3 scripts/build.py")
    else:
        for f, t in stale:
            (ROOT / f).write_text(t, encoding="utf-8")
    print("build: OK" + ("" if "--check" in sys.argv else f", {len(stale)} file(s) written"))


if __name__ == "__main__":
    main()
