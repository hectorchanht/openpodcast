# The repo has no working notes

Severity: low. Source: `.planning/audits/drift-2026-12-29.md` D7, checked at `3a3bce7`.

## Evidence
There is no CLAUDE.md, and README.md and README.en.md are 7 lines each. Rules a change must follow are spread over file headers: run `dawn-publish sync` after adding a file (`dawn-publish.yml:3`), edit `dawn-chrome.json` and not the header markup (`dawn-chrome.json:2`), never edit `.smoke/check-site.py`, `functions/_middleware.js` or `404.html`. The test command is only in `tests/middleware.test.mjs:2`. The first-paint English copy and the `I.en` table (`index.html:70-72`, `:82`) must be changed together. A push to `main` deploys to production.

## Do
Add a short CLAUDE.md with these rules and the check commands.
