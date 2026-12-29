# The roadmap is a placeholder and the smoke check passes it

Severity: medium. Source: `.planning/audits/drift-2026-12-29.md` D5, checked at `3a3bce7`.

## Evidence
The ROADMAP card (`index.html:72`) says only "Roadmap — founding brief in preparation", unchanged since the first landing `f275088`. The smoke check looks only for the word (`.smoke/check-site.py`, `ROADMAP_RE`), so it reports PASS. The END GOAL card says the proof "already shipped on day one: five Cantonese episodes", with no link, while Status says "first release in preparation". The Chinese status also differs: README.md:7 has 創始階段, the page has 創建中.

## Do
Write real roadmap steps in both languages, link the five episodes or reword the claim, and use one status wording. Upstream in dawn-test-kit: fail a roadmap whose text is only "in preparation".
