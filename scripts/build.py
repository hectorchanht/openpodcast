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
from voice import LANGS, audio_name, check_words, load_timing, script_text, spoken  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
HOST = "https://openpodcast.dawnstudio.app"
BY = {"dawn": ("Dawn", "Dawn"), "book": ("The book says", "本書話"),
      "evidence": ("The evidence says", "證據話"), "reader": ("A reader’s supplement", "讀者補充")}
TAG = {"zh": "yue-Hant", "en": "en"}
esc = html.escape


def load():
    show = json.loads((ROOT / "episodes/the-secret.json").read_text(encoding="utf-8"))
    for ep in show["episodes"]:
        ep["audio"] = {}
    for lang in LANGS:
        timing = load_timing(show, lang)
        for ep in show["episodes"]:
            t = timing.get(str(ep["n"]))
            if not t:
                continue
            name, text = audio_name(show, ep, lang), script_text(ep, lang)
            if t["text_md5"] != hashlib.md5(text.encode()).hexdigest():
                sys.exit(f"build: episode {ep['n']} ({lang}) was rewritten after it was recorded; run scripts/voice.py --lang {lang} again")
            if hashlib.md5((ROOT / "audio" / name).read_bytes()).hexdigest() != t["audio_md5"]:
                sys.exit(f"build: audio/{name} is not the recording the word times belong to")
            check_words(t["words"], text)
            ep["audio"][lang] = {**t, "path": f"/audio/{name}"}
    return show


def clock(ms):
    s = round(ms / 1000)
    return f"{s // 60}:{s % 60:02d}"


def pair(en, zh, tag="span"):
    return f'<{tag} lang="en">{en}</{tag}><{tag} lang="zh-Hant">{zh}</{tag}>'


def timed(segments, words, lang):
    """Each segment's text with every spoken word in a <b data-t="start ms">; punctuation stays outside."""
    todo = [list(w) for w in words]
    out = []
    for s in segments:
        h, text, i = "", s[lang], 0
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


def recorded(lang, ms):
    return pair("Recorded in " + ("Cantonese, " if lang == "zh" else "English, ") + clock(ms),
                ("廣東話錄音，" if lang == "zh" else "英文錄音，") + clock(ms))


def take(ep, lang, reader, refs, is_open):
    """One recording (or its absence) with the transcript that matches it. `reader` limits it to one page language."""
    a = ep["audio"].get(lang)
    said = timed(ep["segments"], a["words"], lang) if a else [esc(s[lang]) for s in ep["segments"]]
    if a:
        label = f'第 {ep["n"]} 集 {ep["title"]["zh"]}' if lang == "zh" else f'Episode {ep["n"]}: {ep["title"]["en"]}'
        top = (f'<p class="state out">{recorded(lang, a["ms"])}</p>\n'
               f'<audio controls preload="none" src="{a["path"]}" aria-label="{esc(label)}"></audio>\n<p class="fail" role="alert" hidden>{pair("The recording did not load. Check your connection and reload the page.", "錄音載入唔到。睇下網絡，再重新載入呢頁。")}</p>')
    else:
        top = f'<p class="state waiting">{pair("Script ready, recording not made yet", "稿已寫好，錄音未做")}</p>'
    # English under Cantonese is the translation, for the English reader who has no English recording yet.
    lines = "\n".join(
        f'<div class="line" data-by="{s["by"]}"><h3>{pair(*BY[s["by"]])}</h3><p class="say" lang="{"yue-Hant" if lang == "zh" else "en"}">{x}</p>'
        + (f'<p class="gloss" lang="en">{esc(s["en"])}</p>' if lang == "zh" and not reader else "") + '</div>'
        for s, x in zip(ep["segments"], said))
    return (f'<div class="take"{f' lang="{reader}"' if reader else ""}>\n{top}\n'
            f'<details class="script"{" open" if is_open else ""}><summary>{pair("Read the script", "睇稿")}</summary>\n{lines}\n'
            f'<h3 class="src">{pair("Sources", "資料來源")}</h3><ul class="refs">{refs}</ul></details>\n</div>')


def episode(show, ep):
    """Every reader gets their own language's recording; until the English one exists, both get the Cantonese edition."""
    refs = "".join(f'<li>{esc(show["sources"][k]["text"])} <a href="{show["sources"][k]["url"]}">{esc(show["sources"][k]["url"].split("//")[1])}</a></li>' for k in ep["sources"])
    first = ep is show["episodes"][0]
    takes = [("zh", "zh-Hant"), ("en", "en")] if "en" in ep["audio"] else [("zh", None)]
    return (f'<article class="ep" id="ep{ep["n"]}">\n<h2><span class="n">{ep["n"]}</span> {pair(esc(ep["title"]["en"]), esc(ep["title"]["zh"]))}</h2>\n'
            + "\n".join(take(ep, lang, reader, refs, first) for lang, reader in takes) + "\n</article>")


def jsonld(show):
    org = {"@type": "Organization", "name": "Dawn Studio", "url": "https://dawnstudio.app/"}
    eps = []
    for ep in show["episodes"]:
        e = {"@type": "PodcastEpisode", "@id": f"{HOST}/the-secret#ep{ep['n']}", "url": f"{HOST}/the-secret#ep{ep['n']}",
             "episodeNumber": ep["n"], "name": ep["title"]["zh"], "alternateName": ep["title"]["en"], "inLanguage": "yue-Hant"}
        media = [{"@type": "AudioObject", "contentUrl": HOST + a["path"], "encodingFormat": "audio/mpeg", "inLanguage": TAG[lang],
                  "duration": f"PT{round(a['ms'] / 1000)}S", "contentSize": str(a["bytes"])} for lang, a in ep["audio"].items()]
        if media:
            e["associatedMedia"] = media
            e["inLanguage"] = [m["inLanguage"] for m in media]
        eps.append(e)
    d = {"@context": "https://schema.org", "@type": "PodcastSeason", "@id": f"{HOST}/the-secret", "url": f"{HOST}/the-secret",
         "name": "《秘密》The Secret, episodes 6–10", "inLanguage": ["yue-Hant", "en"] if count(show, "en") else "yue-Hant", "isAccessibleForFree": True, "datePublished": show["date"],
         "publisher": org, "partOfSeries": {"@type": "PodcastSeries", "name": "OpenPodcast", "url": HOST + "/"},
         "about": {"@type": "Book", "name": "The Secret", "author": {"@type": "Person", "name": "Rhonda Byrne"}}, "episode": eps}
    return '<script type="application/ld+json">' + json.dumps(d, ensure_ascii=False).replace("</", "<\\/") + "</script>"


def count(show, lang):
    return sum(1 for e in show["episodes"] if lang in e["audio"])


def status(show):
    zh, en, total = count(show, "zh"), count(show, "en"), len(show["episodes"])
    if zh == en == total:
        return ("Episodes 6–10 of The Secret are out in Cantonese and English, with transcripts that follow the voice word by word",
                "《秘密》第 6 至 10 集已經出街：廣東話同英文錄音，逐字跟住把聲嘅稿")
    if zh == total:
        return ("Episodes 6–10 of The Secret are out in Cantonese, with transcripts that follow the voice word by word; "
                + (f"{en} of {total} recorded in English" if en else "the English recordings are not made yet"),
                "《秘密》第 6 至 10 集已經出街：廣東話錄音，逐字跟住把聲嘅稿；" + (f"英文錄音做咗 {en} 集，共 {total} 集" if en else "英文錄音未做"))
    if zh or en:
        return (f"The Secret, episodes 6–10: all five scripts are out, {zh} of {total} recorded in Cantonese and {en} of {total} in English",
                f"《秘密》第 6 至 10 集：五集稿已經出街，共 {total} 集，廣東話錄音做咗 {zh} 集，英文錄音做咗 {en} 集")
    return ("The Secret, episodes 6–10: all five scripts are out to read; the Cantonese and English recordings are not made yet",
            "《秘密》第 6 至 10 集：五集稿已經出街，可以睇；廣東話同英文錄音未做")


def roadmap(show, lang):
    total = len(show["episodes"])
    zh_done, en_done = count(show, "zh") == total, count(show, "en") == total
    step = {"en": ("Done: ", "Now: ", "Next: ", "Then: "), "zh": ("完成：", "而家：", "下一步：", "之後：")}[lang]
    done, now, after, later = step
    first = done if zh_done else now
    second = done if en_done else now if zh_done else after
    third = now if zh_done and en_done else later
    en = ["The Secret, episodes 6–10 in Cantonese, each word timed to the voice.",
          "the same episodes in English, from the same scripts.",
          "every new OpenBook book as a listenable edition."]
    zh = ["《秘密》第 6 至 10 集廣東話版，逐字對準把聲。", "同一批稿，做英文版。", "OpenBook 每本新書都有可以聽嘅版本。"]
    return "<ol>" + "".join(f"<li>{s}{x}</li>" for s, x in zip((first, second, third), en if lang == "en" else zh)) + "</ol>"


def intro(show):
    """(meta description, hero line): they name English only once all of it can be heard."""
    both = count(show, "en") == len(show["episodes"])
    desc = ("Five short episodes on The Secret, in Cantonese and English" if both else "Five short Cantonese episodes on The Secret")
    desc += (": ask, believe, receive, gratitude, and the part that needs care. The book's claims beside the evidence, with the full script"
             + (" in both languages." if both else " and an English translation."))
    en = f"Five short episodes in Cantonese{' and English' if both else ''}. Each one takes a step from the book, sets the evidence beside it, and ends with one thing to do."
    zh = f"五集短節目，用廣東話{'同英文' if both else ''}講。每集拆本書一步，旁邊擺住證據，最後俾你一件今日就做得到嘅事。"
    return desc, f'<p class="promise" lang="en">{en}</p><p class="promise" lang="zh-Hant">{zh}</p>'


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
    desc, promise = intro(show)
    page = region(page, "promise", promise)
    page, n = re.subn(r'(<meta (?:name|property)="(?:og:|twitter:)?description" content=")[^"]*', lambda m: m[1] + desc, page)
    assert n == 3, "three descriptions"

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
    routes["exclude"] = sorted({r for r in routes["exclude"] if not r.startswith("/audio/")} | {a["path"] for e in show["episodes"] for a in e["audio"].values()})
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
